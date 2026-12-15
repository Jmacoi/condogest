---
name: condogest-product-auditor
description: >-
  Audita la completitud funcional y lógica de negocio de CondoGest (SaaS de administración de condominios):
  detecta huecos en flujos básicos obligatorios y propone funcionalidades de alto valor para administradores y residentes.
---

# Auditor de Dominio y Producto — CondoGest

## Cuándo usar esta skill
- Cuando el usuario pida analizar el funcionamiento interno del programa, identificar qué falta en la lógica básica o proponer funcionalidades nuevas de alto valor.

## Proceso de Auditoría Funcional

1. **Mapear lo existente:** Revisar `backend/apps/` (modelos, servicios, vistas, tareas Celery) y contrastarlo con los flujos reales del día a día de un condominio.
2. **Clasificar hallazgos en 3 niveles:**
   - **P0 — Lógica básica faltante o rota:** Inconsistencias que impiden operar un condominio real sin hojas de cálculo externas o generan errores contables/legales.
   - **P1 — Fricción operativa importante:** Tareas repetitivas que hoy requieren trabajo manual excesivo para la junta/administrador.
   - **P2 — Funciones diferenciadoras de alto valor:** Mejoras que elevan retención, transparencia y recaudación.

## Matriz de Dominio de un Condominio Real (Checklist de Completitud)

### A. Ciclo Mensual de Cobranza (Core)
- [ ] Configuración del condominio: moneda base, fondo de reserva %, días de vencimiento, intereses de mora / pronto pago, cuentas receptoras.
- [ ] Estructura de inmuebles: torres/grupos, alícuotas (validación suma = 100%), propietarios vs inquilinos, deuda inicial / saldo a favor inicial, historial de cambio de propietario.
- [ ] Gastos y Periodos: gastos ordinarios y extraordinarios, gastos por grupo/torre, gastos individuales (multas/reparaciones), gastos recurrentes/plantillas mensuales, edición/anulación antes de emitir, emisión masiva de avisos PDF.
- [ ] Pagos y Conciliación: reporte por residente con comprobante, conversión BCV automática, aprobación/rechazo con motivo, aplicación FIFO, pagos registrados manualmente por el administrador (efectivo/cheque/banco directo), pagos adelantados y abonos parciales, reverso/anulación de pago aprobado por error.

### B. Morosidad y Recuperación
- [ ] Cálculo automático de días de mora y recargos/intereses según política.
- [ ] Recordatorios previos al vencimiento + notificaciones escalonadas de mora (Email / enlace WhatsApp).
- [ ] Convenios o acuerdos de pago en cuotas para morosos (con seguimiento de cumplimiento).
- [ ] Generación automática de Carta de Solvencia (con código/QR de verificación) solo cuando deuda = 0.

### C. Finanzas, Tesorería y Transparencia
- [ ] Cuentas bancarias y caja chica multimoneda, transferencias entre cuentas (con tasa de cambio), conciliación con extracto bancario.
- [ ] Fondo de Reserva: alimentación automática al recaudar o emitir, control de retiros con justificación.
- [ ] Proveedores y Cuentas por Pagar (CxP): vinculación automática entre pago a proveedor → movimiento de tesorería → gasto del periodo.
- [ ] Nómina y personal: pagos recurrentes, recibos de pago, vinculación con gastos/tesorería.
- [ ] Presupuesto anual vs ejecutado y Balance General / Estado de Ingresos y Egresos descargable para asambleas.

### D. Comunidad y Operación Diaria
- [ ] Cartelera de comunicados/anuncios oficiales con notificación a residentes.
- [ ] Reservas de áreas comunes (reglas de solvencia requerida, horarios, aprobación, depósito).
- [ ] Votaciones / consultas en línea (ponderadas por alícuota o 1 voto por unidad, quórum y cierre automático).
- [ ] Tickets de mantenimiento / averías con seguimiento de estados y fotos.
- [ ] Directorio de emergencias / proveedores frecuentes y control de visitas/paquetería (opcional según tipo de condominio).

### E. Operación SaaS y Gobierno
- [ ] Multi-condominio, gestión de equipo/junta con roles granulares y bitácora de auditoría completa.
- [ ] Respaldo/exportación integral de datos del condominio (Excel/ZIP) y cierre de ejercicio anual.

## Formato de Entrega
Al ejecutar una auditoría con esta skill, entregar siempre:
1. **Mapa de lo que ya está cubierto** (con archivos exactos del backend).
2. **Huecos críticos en la lógica básica (P0)** con impacto real y solución concreta.
3. **Mejoras operativas (P1)** y **nuevas funciones recomendadas (P2)** priorizadas por esfuerzo vs valor.
4. **Plan de implementación por fases**.
