from datetime import date
from decimal import Decimal

from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.condominios.models import Condominio, Inmueble, Moneda
from apps.finanzas.models import Gasto, Periodo, TasaCambio
from apps.finanzas.services import generar_avisos_periodo
from apps.pagos.models import Pago
from apps.pagos.services import aprobar_pago, reportar_pago
from apps.usuarios.models import MiembroCondominio, Rol, Usuario


class Command(BaseCommand):
    help = "Carga datos de demostración idempotentes para pruebas y desarrollo del frontend."

    def handle(self, *args, **options):
        hoy = timezone.localdate()

        # 1. Tasas BCV del día
        TasaCambio.objects.update_or_create(
            fecha=hoy, moneda="USD", fuente="BCV", defaults={"tasa_ves": Decimal("52.4800")}
        )
        TasaCambio.objects.update_or_create(
            fecha=hoy, moneda="EUR", fuente="BCV", defaults={"tasa_ves": Decimal("56.8200")}
        )
        # También tasa para fecha histórica si hace falta
        TasaCambio.objects.update_or_create(
            fecha=date(2026, 1, 1), moneda="USD", fuente="BCV", defaults={"tasa_ves": Decimal("50.1000")}
        )
        TasaCambio.objects.update_or_create(
            fecha=date(2026, 1, 1), moneda="EUR", fuente="BCV", defaults={"tasa_ves": Decimal("54.2500")}
        )

        # 2. Usuarios
        admin, _ = Usuario.objects.get_or_create(
            email="admin@condo.ve",
            defaults={"nombre_completo": "Carlos Mendoza", "telefono": "+58 412-5550101", "is_staff": True},
        )
        admin.set_password("Admin123!")
        admin.save()

        vecino, _ = Usuario.objects.get_or_create(
            email="vecino@condo.ve",
            defaults={"nombre_completo": "María Fernández", "telefono": "+58 414-5550202"},
        )
        vecino.set_password("Vecino123!")
        vecino.save()

        vecino2, _ = Usuario.objects.get_or_create(
            email="pedro@condo.ve",
            defaults={"nombre_completo": "Pedro Rojas", "telefono": "+58 424-5550303"},
        )
        vecino2.set_password("Vecino123!")
        vecino2.save()

        vecino3, _ = Usuario.objects.get_or_create(
            email="lucia@condo.ve",
            defaults={"nombre_completo": "Lucía Herrera", "telefono": "+58 416-5550404"},
        )
        vecino3.set_password("Vecino123!")
        vecino3.save()

        # 3. Dos condominios (USD y EUR) para probar selector multi-tenant
        c1, _ = Condominio.objects.get_or_create(
            rif="J-30123456-7",
            defaults={
                "nombre": "Residencias El Parque",
                "direccion": "Av. Francisco de Miranda, Chacao, Caracas",
                "moneda_base": Moneda.USD,
                "metodo_calculo": Condominio.Metodo.MIXTO,
                "porcentaje_fondo_reserva": Decimal("10.00"),
                "dia_vencimiento": 5,
            },
        )
        c2, _ = Condominio.objects.get_or_create(
            rif="J-40987654-1",
            defaults={
                "nombre": "Torre Las Mercedes",
                "direccion": "Calle París, Las Mercedes, Caracas",
                "moneda_base": Moneda.EUR,
                "metodo_calculo": Condominio.Metodo.ALICUOTA,
                "porcentaje_fondo_reserva": Decimal("5.00"),
                "dia_vencimiento": 10,
            },
        )

        # Membresías
        MiembroCondominio.objects.get_or_create(usuario=admin, condominio=c1, defaults={"rol": Rol.ADMINISTRADOR})
        MiembroCondominio.objects.get_or_create(usuario=admin, condominio=c2, defaults={"rol": Rol.ADMINISTRADOR})
        MiembroCondominio.objects.get_or_create(usuario=vecino, condominio=c1, defaults={"rol": Rol.PROPIETARIO})
        MiembroCondominio.objects.get_or_create(usuario=vecino2, condominio=c1, defaults={"rol": Rol.PROPIETARIO})
        MiembroCondominio.objects.get_or_create(usuario=vecino3, condominio=c1, defaults={"rol": Rol.PROPIETARIO})
        MiembroCondominio.objects.get_or_create(usuario=vecino, condominio=c2, defaults={"rol": Rol.PROPIETARIO})

        # 4. Inmuebles en c1 (alícuotas suman 100.00000)
        inm_4b, _ = Inmueble.objects.get_or_create(
            condominio=c1, torre_o_zona="Torre A", identificador="Apto 4-B",
            defaults={"alicuota": Decimal("25.00000"), "propietario": vecino},
        )
        inm_2a, _ = Inmueble.objects.get_or_create(
            condominio=c1, torre_o_zona="Torre A", identificador="Apto 2-A",
            defaults={"alicuota": Decimal("25.00000"), "propietario": vecino2},
        )
        inm_3c, _ = Inmueble.objects.get_or_create(
            condominio=c1, torre_o_zona="Torre B", identificador="Apto 3-C",
            defaults={"alicuota": Decimal("25.00000"), "propietario": vecino3},
        )
        inm_ph, _ = Inmueble.objects.get_or_create(
            condominio=c1, torre_o_zona="Torre B", identificador="PH-1",
            defaults={"alicuota": Decimal("25.00000"), "propietario": vecino2},
        )

        # Inmuebles en c2 (alícuotas suman 100.00000)
        Inmueble.objects.get_or_create(
            condominio=c2, torre_o_zona="Norte", identificador="Ofic 101",
            defaults={"alicuota": Decimal("50.00000"), "propietario": vecino},
        )
        Inmueble.objects.get_or_create(
            condominio=c2, torre_o_zona="Sur", identificador="Ofic 102",
            defaults={"alicuota": Decimal("50.00000"), "propietario": admin},
        )

        # 5. Periodo emitido en c1 con avisos y pagos
        mes_ant = hoy.month - 1 if hoy.month > 1 else 12
        anio_ant = hoy.year if hoy.month > 1 else hoy.year - 1
        p1, p1_created = Periodo.objects.get_or_create(condominio=c1, anio=anio_ant, mes=mes_ant)
        if p1_created:
            Gasto.objects.create(
                condominio=c1, periodo=p1, categoria="Mantenimiento Ascensores",
                descripcion="Servicio preventivo mensual de 2 ascensores",
                proveedor="Elevadores Caracas C.A.", monto_base=Decimal("400.00"),
                tipo_reparto=Gasto.Reparto.ALICUOTA,
            )
            Gasto.objects.create(
                condominio=c1, periodo=p1, categoria="Vigilancia Privada",
                descripcion="Turnos 24/7 mes anterior",
                proveedor="Seguridad Integral C.A.", monto_base=Decimal("800.00"),
                tipo_reparto=Gasto.Reparto.CUOTA_FIJA,
            )
            generar_avisos_periodo(p1.id, admin)
            # Pago aprobado para Apto 2-A (solvente)
            pago_ok = reportar_pago(
                inmueble=inm_2a, usuario=vecino2, fecha_pago=hoy,
                metodo=Pago.Metodo.ZELLE, moneda_original="USD", monto_original=Decimal("330.00"),
                referencia="ZLL-998877",
            )
            aprobar_pago(pago_ok.id, admin)
            # Pago por validar para Apto 3-C (para la bandeja de conciliación)
            reportar_pago(
                inmueble=inm_3c, usuario=vecino3, fecha_pago=hoy,
                metodo=Pago.Metodo.PAGO_MOVIL, moneda_original="VES", monto_original=Decimal("8500.00"),
                referencia="PM-445566",
            )

        # Periodo borrador actual en c1
        p2, p2_created = Periodo.objects.get_or_create(condominio=c1, anio=hoy.year, mes=hoy.month)
        if p2_created:
            Gasto.objects.create(
                condominio=c1, periodo=p2, categoria="Electricidad Áreas Comunes",
                descripcion="Factura Corpoelec mes en curso",
                proveedor="Corpoelec", monto_base=Decimal("180.00"),
                tipo_reparto=Gasto.Reparto.ALICUOTA,
            )

        self.stdout.write(self.style.SUCCESS("Datos demo cargados correctamente."))
        self.stdout.write("  Admin:   admin@condo.ve / Admin123!")
        self.stdout.write("  Vecino:  vecino@condo.ve / Vecino123!")

