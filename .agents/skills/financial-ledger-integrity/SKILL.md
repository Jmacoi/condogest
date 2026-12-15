---
name: financial-ledger-integrity
description: >-
  Audita y diseña lógica contable, precisión Decimal, prorrateo por alícuotas,
  aplicación FIFO de pagos, multimoneda BCV, concurrencia (select_for_update / Idempotency-Key) e inmutabilidad financiera.
---

# Contabilidad, Precisión Financiera y Concurrencia

## Cuándo usar esta skill
- Al revisar o implementar cálculos de gastos, emisión de avisos, pagos, saldos a favor, fondo de reserva, tesorería, nómina o cuentas por pagar.
- Al auditar posibles descuadres de centavos, dobles aprobaciones o condiciones de carrera.

## Invariantes Financieros Obligatorios

### 1. Precisión Numérica (`Decimal`)
- **Prohibido `float`** para montos, tasas de cambio, porcentajes, intereses o alícuotas. Usar exclusivamente `Decimal` con `ROUND_HALF_UP` y cuantización explícita (`Decimal("0.01")`).
- Verificar que la suma de avisos generados en un periodo (prorrateo por alícuota + fondo de reserva) no pierda ni duplique centavos respecto al total de gastos (gestionar residuo de redondeo de forma determinista y documentada).

### 2. Concurrencia e Idempotencia
- Toda operación que lee saldo y luego modifica estado (aprobar pago, aplicar FIFO, emitir periodo, pagar factura de proveedor, retirar del fondo de reserva) debe bloquear filas críticas con `select_for_update()` dentro de `transaction.atomic()`.
- Verificar guardas de transición de estado (ej. un pago ya `aprobado` o `rechazado` no puede aprobarse de nuevo; un periodo `emitido` no puede re-emitirse ni aceptar gastos nuevos).
- Validar `Idempotency-Key` en endpoints de creación/reporte de pagos para evitar duplicados por doble clic o reintentos de red.

### 3. Inmutabilidad y Trazabilidad Contable
- **Nunca borrar físicamente (`DELETE`)** registros financieros emitidos o aprobados (pagos aprobados, avisos emitidos, movimientos de tesorería, nómina pagada). Usar anulación con motivo obligatorio y asiento/movimiento de reverso auditable.
- Todo pago aprobado debe conservar la **tasa BCV exacta aplicada en la fecha del pago** (snapshot inmutable), nunca recalcular montos históricos con la tasa de hoy.

### 4. Aplicación FIFO, Saldo a Favor y Pronto Pago
- Verificar que un pago se distribuya del aviso más antiguo al más reciente (`FIFO`), cubriendo primero recargos/intereses si la política lo dicta o capital según regla configurada.
- Si el pago excede la deuda total, el excedente debe ir a `saldo_a_favor_base` y aplicarse automáticamente (y con trazabilidad) al emitir el siguiente aviso.
- Validar que el descuento por pronto pago o recargo por mora no se aplique dos veces ni genere saldos negativos.

### 5. Conciliación y Cuadre
- La suma de los movimientos activos de cada cuenta bancaria debe cuadrar con su saldo actual.
- El saldo del Fondo de Reserva debe cuadrar con aportes (por emisión o recaudación) menos retiros aprobados.

## Checklist de Auditoría
- [ ] ¿Cero uso de `float` en cálculos de dinero o tasas?
- [ ] ¿`select_for_update()` + `transaction.atomic()` en aprobar/rechazar/emitir/anular?
- [ ] ¿Snapshot de tasa BCV congelado al momento del pago?
- [ ] ¿Sin borrados físicos en registros financieros confirmados?
- [ ] ¿Descuadre de redondeo por alícuotas controlado?
