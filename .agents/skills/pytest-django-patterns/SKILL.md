---
name: pytest-django-patterns
description: >-
  Diseña y audita pruebas automatizadas con pytest y pytest-django para flujos críticos de negocio:
  aislamiento multi-tenant, cálculos contables FIFO/alícuotas, permisos por rol y casos borde.
---

# Testing de Lógica de Negocio con Pytest-Django

## Cuándo usar esta skill
- Al auditar cobertura de pruebas en `backend/tests/` o escribir tests para nuevas funcionalidades y correcciones de bugs.

## Estrategia de Pruebas para CondoGest

### 1. Pirámide Pragmática
- **Tests de Servicio (unit/integration):** Probar reglas financieras directamente (prorrateo por alícuota, redondeo, fondo de reserva, aplicación FIFO, saldo a favor, pronto pago, conversión multimoneda BCV).
- **Tests de API (DRF APIClient):** Probar permisos por rol, aislamiento multi-tenant (Usuario de Condo A intentando leer/modificar recursos de Condo B → `403`/`404`) y flujos completos (crear periodo → cargar gastos → emitir → reportar pago → aprobar → generar solvencia).

### 2. Casos Borde Obligatorios
- Suma de alícuotas distinta de 100% (aviso o bloqueo según regla).
- Pago parcial, pago exacto y sobrepago (genera saldo a favor).
- Doble envío de pago con la misma `Idempotency-Key` y doble intento de aprobación.
- Intento de emitir periodo sin gastos o modificar un periodo ya emitido.
- Anulación de gasto, movimiento de tesorería o pago de nómina y su efecto en saldos.
- Residente sin inmuebles o con múltiples inmuebles en distintos condominios.

### 3. Buenas Prácticas con Pytest
- Usar fixtures reutilizables y limpias en `conftest.py` (evitar datos acoplados entre tests).
- Mockear dependencias externas (scraping BCV, SMTP, almacenamiento S3) para que la suite sea rápida y determinista.
- Antes de corregir cualquier bug reportado, escribir un test que reproduzca el fallo primero.

## Checklist de Cobertura
- [ ] ¿Cada endpoint crítico tiene test de aislamiento multi-tenant?
- [ ] ¿Los flujos de dinero tienen tests con `Decimal` exactos y casos borde?
- [ ] ¿Todos los mocks externos evitan llamadas reales de red en tests?
