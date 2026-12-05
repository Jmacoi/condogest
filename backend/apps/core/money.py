from decimal import ROUND_DOWN, ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")


class ServicioError(Exception):
    """Error de regla de negocio en la capa de servicios."""


def q2(valor):
    return Decimal(valor).quantize(CENT, rounding=ROUND_HALF_UP)


def repartir(total, pesos):
    """Reparte `total` entre `pesos` en centavos exactos (método del mayor resto).

    Garantiza que sum(resultado) == q2(total), sin errores de redondeo.
    """
    total = q2(total)
    pesos = [Decimal(p) for p in pesos]
    suma = sum(pesos)
    if not pesos or suma <= 0:
        raise ServicioError("No hay pesos válidos para repartir.")
    exactos = [total * p / suma for p in pesos]
    partes = [x.quantize(CENT, rounding=ROUND_DOWN) for x in exactos]
    sobrantes = int((total - sum(partes)) / CENT)
    orden = sorted(range(len(pesos)), key=lambda i: exactos[i] - partes[i], reverse=True)
    for i in orden[:sobrantes]:
        partes[i] += CENT
    return partes
