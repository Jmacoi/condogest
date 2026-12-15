---
name: django-drf-patterns
description: >-
  Audita y diseña arquitectura backend en Django 5 + Django REST Framework multi-tenant:
  aislamiento por condominio, permisos RBAC, prevención de N+1 queries, serializers seguros y transacciones atómicas.
---

# Django + DRF Architecture & Multi-Tenant Patterns

## Cuándo usar esta skill
- Al auditar o crear modelos, serializers, ViewSets, permisos o servicios en `backend/apps/`.
- Al revisar posibles fugas de datos entre condominios (multi-tenancy / IDOR).
- Al optimizar endpoints lentos o corregir errores de concurrencia e integridad.

## Reglas de Auditoría (por prioridad)

### 1. Aislamiento Multi-Tenant (Crítico)
- Todo modelo perteneciente a un condominio debe filtrar **siempre** por el `condominio` activo validado desde la membresía del usuario autenticado (`request.condominio` o queryset filtrado por `condominio_id`).
- Nunca confiar en un `condominio_id` enviado en el body/query sin verificar que el usuario tiene una membresía activa con rol suficiente en ese condominio.
- Al validar relaciones FK en serializers (`inmueble`, `periodo`, `cuenta`, `proveedor`, `empleado`), comprobar explícitamente que el objeto referenciado pertenece al mismo `condominio`.

### 2. Permisos y RBAC (Crítico)
- Separar claramente permisos de lectura vs escritura por rol (`superadmin`, `administrador`, `junta`, `contador`, `propietario`, `inquilino`).
- Los residentes solo pueden ver/modificar recursos propios (sus inmuebles, sus pagos, sus sugerencias, sus reservas); verificar permisos a nivel de objeto (`has_object_permission` o filtro de queryset).
- Acciones financieras sensibles (emitir periodos, aprobar/rechazar pagos, anular gastos, cerrar periodos, registrar egresos) deben exigir rol administrativo explícito y registrar auditoría.

### 3. Separación de Lógica (Service Layer)
- Evitar lógica de negocio compleja en `views.py` o `serializers.py`.
- Centralizar reglas financieras, cálculos y transiciones de estado en módulos de servicio (`services.py`) envueltos en `transaction.atomic()`.

### 4. Rendimiento y ORM (Alto)
- Detectar consultas N+1 en ViewSets y serializers anidados: exigir `select_related()` para `ForeignKey`/`OneToOne` y `prefetch_related()` para `ManyToMany`/reversas.
- Evitar `.all()` sin paginación en tablas que crecen indefinidamente (`pagos`, `auditoria`, `movimientos`, `notificaciones`).
- Usar índices compuestos (`models.Index(fields=["condominio", ...])`) en campos filtrados frecuentemente (`estado`, `fecha`, `periodo`).

### 5. Contratos API y Validación (Medio)
- Validar tipos, rangos y estados en serializers antes de tocar la base de datos.
- Retornar códigos HTTP semánticos (`400`, `403`, `404`, `409` para conflictos de estado, `429` para cooldown/rate-limit) con mensajes claros en español.

## Checklist de Revisión
- [ ] ¿Todos los querysets filtran por condominio activo?
- [ ] ¿Se validan las FK entrantes contra el mismo condominio?
- [ ] ¿Las mutaciones de múltiples tablas usan `transaction.atomic()`?
- [ ] ¿Se eliminaron consultas N+1 en listados y dashboards?
- [ ] ¿Los listados históricos tienen paginación y filtros por fecha/estado?
