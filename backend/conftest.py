from datetime import date
from decimal import Decimal

import pytest
from django.core.cache import cache

from apps.condominios.models import Condominio, Inmueble
from apps.finanzas.models import Gasto, Periodo, TasaCambio
from apps.usuarios.models import MiembroCondominio, Rol, Usuario

D = Decimal


@pytest.fixture(autouse=True)
def _limpiar_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def condo(db):
    return Condominio.objects.create(
        nombre="Torre Test", rif="J-99", moneda_base="USD", porcentaje_fondo_reserva=D("10.00"), dia_vencimiento=15
    )


@pytest.fixture
def admin(condo):
    u = Usuario.objects.create_user("admin@x.com", "x")
    MiembroCondominio.objects.create(usuario=u, condominio=condo, rol=Rol.ADMINISTRADOR)
    return u


@pytest.fixture
def vecino(condo):
    u = Usuario.objects.create_user("vecino@x.com", "x")
    MiembroCondominio.objects.create(usuario=u, condominio=condo, rol=Rol.PROPIETARIO)
    return u


@pytest.fixture
def tasas(db):
    for moneda, t in (("USD", "36.5000"), ("EUR", "40.0000")):
        TasaCambio.objects.create(fecha=date(2026, 1, 1), moneda=moneda, tasa_ves=t)


@pytest.fixture
def inmuebles(condo, vecino):
    """4 inmuebles de 25% cada uno."""
    return [
        Inmueble.objects.create(condominio=condo, identificador=f"A{n}", alicuota=D("25.00000"), propietario=vecino)
        for n in range(1, 5)
    ]


@pytest.fixture
def nuevo_periodo(condo):
    def _make(mes, gastos=()):
        p = Periodo.objects.create(condominio=condo, anio=2026, mes=mes)
        for monto, reparto, extra in gastos:
            Gasto.objects.create(
                condominio=condo, periodo=p, categoria="Gasto", monto_base=D(monto), tipo_reparto=reparto, **extra
            )
        return p

    return _make
