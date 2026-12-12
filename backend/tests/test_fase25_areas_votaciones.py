from datetime import date, timedelta
from decimal import Decimal

from django.utils import timezone
import pytest
from rest_framework.test import APIClient

from apps.comunidad.models import VotoResidente
from apps.condominios.models import Condominio, Inmueble, Moneda
from apps.core.models import ProtectedDeleteError
from apps.usuarios.models import MiembroCondominio, Rol, Usuario


@pytest.mark.django_db
def test_reservas_anti_solapamiento_y_solvencia():
    admin = Usuario.objects.create_user(email="f25_adm@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    res_solv = Usuario.objects.create_user(email="f25_solv@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    res_mor = Usuario.objects.create_user(email="f25_mor@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    otro_adm = Usuario.objects.create_user(email="f25_otro@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)

    condo = Condominio.objects.create(nombre="Condo Areas", rif="J-97000001-1", moneda_base=Moneda.USD)
    condo_b = Condominio.objects.create(nombre="Condo Areas B", rif="J-97000002-2", moneda_base=Moneda.USD)

    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=res_solv, condominio=condo, rol=Rol.PROPIETARIO, activo=True)
    MiembroCondominio.objects.create(usuario=res_mor, condominio=condo, rol=Rol.PROPIETARIO, activo=True)
    MiembroCondominio.objects.create(usuario=otro_adm, condominio=condo_b, rol=Rol.ADMINISTRADOR, activo=True)

    inm_solv = Inmueble.objects.create(
        condominio=condo, identificador="Apto 1-A", alicuota="50.00000", propietario=res_solv
    )
    inm_mor = Inmueble.objects.create(
        condominio=condo,
        identificador="Apto 2-B",
        alicuota="50.00000",
        propietario=res_mor,
        deuda_inicial_base=Decimal("80.00"),
    )

    client = APIClient()
    hdr = {"HTTP_X_CONDOMINIO_ID": str(condo.id)}

    # Admin crea Salón de Fiestas con requiere_solvencia=True
    client.force_authenticate(user=admin)
    r_area = client.post(
        "/api/areas-comunes/",
        {
            "nombre": "Salón de Fiestas",
            "capacidad": 50,
            "requiere_solvencia": True,
            "costo_reserva_base": "20.00",
            "horario_inicio": "08:00:00",
            "horario_fin": "22:00:00",
        },
        format="json",
        **hdr,
    )
    assert r_area.status_code == 201, r_area.data
    area_id = r_area.data["id"]

    fecha = str(date.today() + timedelta(days=3))

    # 1. Residente moroso bloqueado -> 400
    client.force_authenticate(user=res_mor)
    r_mor = client.post(
        "/api/reservas/",
        {"area": area_id, "inmueble": str(inm_mor.id), "fecha": fecha, "hora_inicio": "14:00", "hora_fin": "18:00"},
        format="json",
        **hdr,
    )
    assert r_mor.status_code == 400

    # 2. Residente solvente reserva 14:00 - 18:00 -> 201
    client.force_authenticate(user=res_solv)
    r_ok = client.post(
        "/api/reservas/",
        {"area": area_id, "inmueble": str(inm_solv.id), "fecha": fecha, "hora_inicio": "14:00", "hora_fin": "18:00"},
        format="json",
        **hdr,
    )
    assert r_ok.status_code == 201, r_ok.data
    res_id = r_ok.data["id"]

    # 3. Solapamiento 16:00 - 20:00 -> 400
    r_solap = client.post(
        "/api/reservas/",
        {"area": area_id, "inmueble": str(inm_solv.id), "fecha": fecha, "hora_inicio": "16:00", "hora_fin": "20:00"},
        format="json",
        **hdr,
    )
    assert r_solap.status_code == 400

    # 4. Horario contiguo sin solapamiento 18:00 - 21:00 -> 201
    r_ok2 = client.post(
        "/api/reservas/",
        {"area": area_id, "inmueble": str(inm_solv.id), "fecha": fecha, "hora_inicio": "18:00", "hora_fin": "21:00"},
        format="json",
        **hdr,
    )
    assert r_ok2.status_code == 201

    # 5. Admin aprueba reserva; Condo B recibe 404
    client.force_authenticate(user=admin)
    assert client.post(f"/api/reservas/{res_id}/resolver/", {"accion": "aprobar"}, format="json", **hdr).status_code == 200

    client.force_authenticate(user=otro_adm)
    assert (
        client.post(
            f"/api/reservas/{res_id}/resolver/",
            {"accion": "aprobar"},
            format="json",
            HTTP_X_CONDOMINIO_ID=str(condo_b.id),
        ).status_code
        == 404
    )


@pytest.mark.django_db
def test_votaciones_unicidad_alicuota_cierre_y_nodelete():
    admin = Usuario.objects.create_user(email="f25_vadm@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    res1 = Usuario.objects.create_user(email="f25_vr1@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    res2 = Usuario.objects.create_user(email="f25_vr2@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)

    condo = Condominio.objects.create(nombre="Condo Votos", rif="J-97000003-3", moneda_base=Moneda.USD)
    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=res1, condominio=condo, rol=Rol.PROPIETARIO, activo=True)
    MiembroCondominio.objects.create(usuario=res2, condominio=condo, rol=Rol.PROPIETARIO, activo=True)

    inm1 = Inmueble.objects.create(condominio=condo, identificador="PH-1", alicuota=Decimal("75.00000"), propietario=res1)
    inm2 = Inmueble.objects.create(condominio=condo, identificador="Apto 1-B", alicuota=Decimal("25.00000"), propietario=res2)

    client = APIClient()
    hdr = {"HTTP_X_CONDOMINIO_ID": str(condo.id)}

    # 1. Crear votación ponderada por alícuota
    client.force_authenticate(user=admin)
    r_vot = client.post(
        "/api/votaciones/",
        {
            "titulo": "Pintura de Fachada",
            "modo_conteo": "por_alicuota",
            "opciones": ["Sí", "No"],
            "fecha_cierre": (timezone.now() + timedelta(days=2)).isoformat(),
        },
        format="json",
        **hdr,
    )
    assert r_vot.status_code == 201, r_vot.data
    vot_id = r_vot.data["id"]

    # 2. PH-1 (75%) vota Sí; doble voto del mismo inmueble -> 400
    client.force_authenticate(user=res1)
    r_v1 = client.post(f"/api/votaciones/{vot_id}/votar/", {"inmueble": str(inm1.id), "opcion": "Sí"}, format="json", **hdr)
    assert r_v1.status_code == 201
    r_dup = client.post(f"/api/votaciones/{vot_id}/votar/", {"inmueble": str(inm1.id), "opcion": "No"}, format="json", **hdr)
    assert r_dup.status_code == 400

    # 3. Apto 1-B (25%) vota No -> ponderación exacta 75.00% vs 25.00%
    client.force_authenticate(user=res2)
    r_v2 = client.post(f"/api/votaciones/{vot_id}/votar/", {"inmueble": str(inm2.id), "opcion": "No"}, format="json", **hdr)
    assert r_v2.status_code == 201
    por_opt = {r["opcion"]: r["porcentaje"] for r in r_v2.data["resultados"]}
    assert por_opt["Sí"] == "75.00"
    assert por_opt["No"] == "25.00"

    # 4. VotoResidente es inmutable (NoDeleteModel)
    voto = VotoResidente.objects.first()
    with pytest.raises(ProtectedDeleteError):
        voto.delete()

    # 5. Votación vencida bloquea nuevos votos -> 400
    client.force_authenticate(user=admin)
    r_old = client.post(
        "/api/votaciones/",
        {
            "titulo": "Votación expirada",
            "modo_conteo": "por_unidad",
            "opciones": ["A", "B"],
            "fecha_cierre": (timezone.now() - timedelta(hours=1)).isoformat(),
        },
        format="json",
        **hdr,
    )
    assert r_old.status_code == 201
    client.force_authenticate(user=res1)
    r_late = client.post(
        f"/api/votaciones/{r_old.data['id']}/votar/",
        {"inmueble": str(inm1.id), "opcion": "A"},
        format="json",
        **hdr,
    )
    assert r_late.status_code == 400
