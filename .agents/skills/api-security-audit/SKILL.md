---
name: api-security-audit
description: >-
  Audita seguridad de APIs Django/DRF bajo OWASP API Security Top 10:
  IDOR multi-tenant, autenticación JWT, validación de archivos subidos, rate limiting y protección de datos sensibles.
---

# Seguridad de APIs (OWASP API Top 10) — Django / DRF

## Cuándo usar esta skill
- Al auditar endpoints públicos y autenticados, flujos de autenticación/registro/recuperación, subida de archivos (comprobantes, facturas, documentos) o descargas de PDFs/Excel.

## Controles Críticos

### 1. Broken Object Level Authorization (IDOR)
- Verificar en cada endpoint con `<pk>` o `<uuid>` (especialmente descargas de PDFs: avisos, recibos, cartas de solvencia, comprobantes) que el usuario tiene derecho sobre ese objeto específico dentro del condominio activo.

### 2. Autenticación, JWT y Contraseñas
- Revisar expiración de access/refresh tokens, rotación/blacklist al cerrar sesión o cambiar contraseña, y expiración + un solo uso de códigos de verificación de correo y recuperación de contraseña.
- Verificar uso de Argon2 (`argon2-cffi`) y políticas mínimas de contraseña.

### 3. Validación de Archivos Subidos (Comprobantes / Facturas / Excel)
- Validar **tamaño máximo**, **extensión permitida** y **tipo MIME / magic bytes** (no confiar solo en `Content-Type` o extensión del nombre).
- Evitar servir archivos subidos directamente como ejecutables o HTML; usar nombres sanitizados/UUID y almacenamiento protegido.
- En importación Excel (`openpyxl`), limitar número máximo de filas y validar fórmulas peligrosas (CSV/Excel formula injection: celdas que inicien con `=`, `+`, `-`, `@`).

### 4. Rate Limiting y Anti-Abuso
- Exigir throttling en `/login/`, `/registro/`, `/recuperar-password/`, `/verificar-correo/`, `/unirse/` y `/pagos/` (reporte de pagos).
- Proteger enlaces de invitación de residentes (pausable, regenerable y sin enumeración de usuarios/correos).

### 5. Exposición de Datos y Configuración
- Nunca filtrar `password`, hashes, tokens internos o correos/teléfonos de otros vecinos en serializers del portal residente.
- Verificar `DEBUG=False`, `ALLOWED_HOSTS`, `CORS_ALLOWED_ORIGINS`, headers seguros (`HSTS`, `X-Content-Type-Options`) y que ningún secreto esté hardcodeado en el repo.

## Checklist de Auditoría
- [ ] ¿Las descargas de PDFs/comprobantes validan pertenencia al condominio y rol?
- [ ] ¿Los endpoints de auth e invitación tienen rate limiting?
- [ ] ¿Los uploads validan tamaño, tipo real y evitan formula injection en Excel?
- [ ] ¿El portal residente oculta PII de otros propietarios?
