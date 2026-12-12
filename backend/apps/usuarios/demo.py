import uuid
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from apps.condominios.models import Condominio, GrupoInmueble, Inmueble, Moneda
from apps.finanzas.models import Gasto, Periodo, TasaCambio
from apps.finanzas.services import generar_avisos_periodo
from apps.pagos.models import Pago
from apps.pagos.services import aprobar_pago, reportar_pago
from apps.suscripciones.models import PlanSuscripcion, SuscripcionCondominio
from apps.suscripciones.services import asegurar_planes_default

from .models import MiembroCondominio, Rol, Usuario

DEMO_RESIDENTES = [
    ("demo.residente1@condogest.local", "María Fernández (Demo)"),
    ("demo.residente2@condogest.local", "Carlos Mendoza (Demo)"),
    ("demo.residente3@condogest.local", "Lucía Herrera (Demo)"),
    ("demo.residente4@condogest.local", "Pedro Rojas (Demo)"),
]


def _asegurar_tasas_demo(hoy):
    """Solo crea tasas semilla si la BD aún no tiene ninguna tasa BCV previa, evitando pisar tasas reales."""
    for moneda, valor_default in (
        (TasaCambio.Moneda.USD, Decimal("52.4800")),
        (TasaCambio.Moneda.EUR, Decimal("56.8200")),
    ):
        if not TasaCambio.objects.filter(moneda=moneda, fuente="BCV", fecha__lte=hoy).exists():
            TasaCambio.objects.get_or_create(
                fecha=hoy,
                moneda=moneda,
                fuente="BCV",
                defaults={"tasa_ves": valor_default},
            )


def _asegurar_residentes_demo() -> list[Usuario]:
    residentes = []
    for email, nombre in DEMO_RESIDENTES:
        user, _ = Usuario.objects.get_or_create(
            email=email,
            defaults={"nombre_completo": nombre, "is_active": True},
        )
        if not user.has_usable_password():
            user.set_unusable_password()
            user.save(update_fields=["password"])
        residentes.append(user)
    return residentes


@transaction.atomic
def crear_entorno_demo(usuario: Usuario) -> Condominio:
    """Crea un condominio de demostración aislado y poblado para un usuario recién registrado."""
    hoy = timezone.localdate()
    asegurar_planes_default()
    _asegurar_tasas_demo(hoy)
    residentes = _asegurar_residentes_demo()

    rif_demo = f"DEMO-{uuid.uuid4().hex[:8].upper()}"
    condo = Condominio.objects.create(
        nombre="Residencias Demo (Vista Previa)",
        rif=rif_demo,
        direccion="Av. Principal Demo, Caracas",
        moneda_base=Moneda.USD,
        porcentaje_fondo_reserva=Decimal("10.00"),
        dia_vencimiento=5,
        activo=True,
        es_demo=True,
    )

    MiembroCondominio.objects.create(
        usuario=usuario,
        condominio=condo,
        rol=Rol.ADMINISTRADOR,
        activo=True,
    )

    plan_demo = PlanSuscripcion.objects.get(codigo="comercial")
    SuscripcionCondominio.objects.create(
        condominio=condo,
        plan=plan_demo,
        estado=SuscripcionCondominio.Estado.PRUEBA,
    )

    torre_a = GrupoInmueble.objects.create(
        condominio=condo, nombre="Torre A", tipo=GrupoInmueble.Tipo.TORRE, orden=1
    )
    torre_b = GrupoInmueble.objects.create(
        condominio=condo, nombre="Torre B", tipo=GrupoInmueble.Tipo.TORRE, orden=2
    )

    unidades_spec = [
        (torre_a, "Torre A", "Apto 2-A", "Piso 2", Decimal("25.00000"), residentes[0]),
        (torre_a, "Torre A", "Apto 4-B", "Piso 4", Decimal("25.00000"), residentes[1]),
        (torre_b, "Torre B", "Apto 3-C", "Piso 3", Decimal("25.00000"), residentes[2]),
        (torre_b, "Torre B", "PH-1", "PH", Decimal("25.00000"), residentes[3]),
    ]
    inmuebles = []
    for grupo, torre, ident, piso, alicuota, propietario in unidades_spec:
        inm = Inmueble.objects.create(
            condominio=condo,
            grupo=grupo,
            torre_o_zona=torre,
            identificador=ident,
            piso_o_nivel=piso,
            tipo_unidad=Inmueble.TipoUnidad.APARTAMENTO,
            alicuota=alicuota,
            propietario=propietario,
        )
        inmuebles.append(inm)

    periodo = Periodo.objects.create(
        condominio=condo,
        anio=hoy.year,
        mes=hoy.month,
        estado=Periodo.Estado.BORRADOR,
    )

    Gasto.objects.create(
        condominio=condo,
        periodo=periodo,
        categoria="Mantenimiento Ascensores",
        proveedor="Elevadores Demo C.A.",
        descripcion="Servicio preventivo mensual de ascensores",
        monto_base=Decimal("400.00"),
        tipo_reparto=Gasto.Reparto.ALICUOTA,
    )
    Gasto.objects.create(
        condominio=condo,
        periodo=periodo,
        categoria="Vigilancia y Seguridad",
        proveedor="Seguridad Integral Demo",
        descripcion="Guardia 24/7 y monitoreo",
        monto_base=Decimal("800.00"),
        tipo_reparto=Gasto.Reparto.ALICUOTA,
    )

    generar_avisos_periodo(periodo.id, usuario, notificar=False)

    # 1 pago aprobado (Apto 2-A solvente) y 1 pago pendiente de conciliación (Apto 3-C)
    pago_aprobado = reportar_pago(
        inmueble=inmuebles[0],
        usuario=residentes[0],
        fecha_pago=hoy,
        metodo=Pago.Metodo.ZELLE,
        moneda_original="USD",
        monto_original=Decimal("330.00"),
        referencia=f"DEMO-AP-{uuid.uuid4().hex[:6].upper()}",
    )
    aprobar_pago(pago_aprobado.id, usuario, notificar=False)

    reportar_pago(
        inmueble=inmuebles[2],
        usuario=residentes[2],
        fecha_pago=hoy,
        metodo=Pago.Metodo.PAGO_MOVIL,
        moneda_original="VES",
        monto_original=Decimal("8500.00"),
        referencia=f"DEMO-PV-{uuid.uuid4().hex[:6].upper()}",
    )

    return condo
