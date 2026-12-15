---
name: celery-reliability
description: >-
  Audita y mejora tareas asíncronas y programadas con Celery y Redis:
  idempotencia, reintentos exponenciales, timeouts, envío masivo de correos y sincronización de tasas BCV.
---

# Celery, Tareas Programadas y Resiliencia

## Cuándo usar esta skill
- Al revisar o crear tareas Celery (`tasks.py`), schedules de Celery Beat (`CELERY_BEAT_SCHEDULE`), envío de correos masivos o sincronización automática de tasas BCV.
- Al diagnosticar tareas duplicadas, correos perdidos o bloqueos de workers.

## Reglas de Confiabilidad

### 1. Idempotencia Estricta
- Toda tarea debe poder ejecutarse más de una vez sin producir efectos duplicados (ej. no enviar el mismo aviso de cobranza 2 veces el mismo día, no duplicar tasa BCV del mismo día).
- Pasar **IDs primarios** (`str(uuid)`) a las tareas, nunca objetos ORM serializados.

### 2. Reintentos y Timeouts
- Configurar `autoretry_for`, `retry_backoff=True`, `retry_jitter=True` y `max_retries` para llamadas externas (scraping/API BCV, SMTP/Resend, S3).
- Definir `soft_time_limit` y `time_limit` para evitar workers colgados indefinidamente.
- Usar `acks_late=True` solo en tareas idempotentes.

### 3. Transacciones y `on_commit`
- Nunca disparar `.delay()` dentro de un bloque `transaction.atomic()` sin `transaction.on_commit(lambda: task.delay(...))`; de lo contrario, el worker puede leer la BD antes del commit o ejecutarse aunque la transacción haga rollback.

### 4. Fan-out y Correo Masivo
- Al notificar a 50+ morosos o emitir avisos a todo el condominio, registrar cada envío en un historial con estado (`pendiente`, `enviado`, `fallido`, `error_detalle`) para permitir reintentar solo los fallidos.
- Aplicar throttling/rate-limit en tareas de email para no saturar el proveedor SMTP.

### 5. Observabilidad y Fallbacks
- Si la fuente automática de tasa BCV falla, registrar alerta clara y mantener la última tasa válida vigente con fecha visible, permitiendo carga manual por el administrador.

## Checklist de Auditoría
- [ ] ¿Se usa `transaction.on_commit` al encolar tareas desde mutaciones?
- [ ] ¿Las tareas externas tienen `retry_backoff`, `max_retries` y `time_limit`?
- [ ] ¿El envío de correos guarda historial de fallos reintentables?
- [ ] ¿Las tareas periódicas de Beat son idempotentes ante reinicios?
