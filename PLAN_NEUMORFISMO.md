# Plan de Migración a Neumorphism (Soft UI) — CondoGest

> **Skill obligatoria:** `.agents/skills/neumorphism-ui/SKILL.md` (tokens en `examples/tokens.css`).
> **Reglas fijas en todas las fases:** fondo unificado `--neu-bg`, `border: none`, doble sombra, estados elevado / hundido / plano, `border-radius >= 16px`, contraste >= 4.5:1, modo claro (`#e0e5ec`) y modo noche (`#292d32`).
> **Regla de cierre por fase:** `npx tsc --noEmit`, `npm run lint` y `npm run build` con 0 errores, revisión visual en modo claro y noche, desktop y móvil (375px), foco por teclado visible. No se avanza de fase sin esto. Cada fase termina con commit + push (Vercel despliega automáticamente).

---

## Fase N1 — Fundación + Pantalla de Inicio de Sesión

**Objetivo:** dejar el sistema de diseño operativo en el frontend y migrar `/login`.

1. **Fundación (se reutiliza en las fases 2 y 3):**
   * Integrar los tokens de `examples/tokens.css` en `frontend/src/app/globals.css` (mismas variables y clases, compatibles con la clase `.dark` del `ThemeProvider` actual).
   * `body` y contenedores raíz con `background: var(--neu-bg)` y texto `--neu-text-primary`.
   * Migrar los componentes base en `src/components/ui/`: `button` (elevado → hundido en `:active`), `card` (elevado), `input` / `select` / `textarea` (hundido), `badge` (plano o elevado pequeño), `dialog` (elevado) y `theme-toggle` (botón neumórfico).
2. **Login (`src/app/(auth)/login/page.tsx`):**
   * Tarjeta central elevada, logo en relieve, inputs hundidos con íconos, botón principal elevado con acento esmeralda, mensaje de error con contraste AA, estado de "despertando servidor" y toggle de tema.

**Cierre N1:** login correcto en ambos temas y 375px; el resto de pantallas sigue funcionando (los componentes base ya migrados no deben romper layouts existentes).

---

## Fase N2 — Portal del Administrador (completo)

**Objetivo:** todo el panel `/(admin)` con el nuevo estilo. Se divide en 3 entregas para poder revisar y desplegar por partes.

### N2-A: Estructura y Dashboard
* `(admin)/layout.tsx`: sidebar elevada con ítem activo hundido, barra superior, selector de condominio hundido, menú móvil.
* `dashboard/page.tsx`: tarjetas KPI elevadas, barras de progreso con track hundido, contenedores de gráficos, estados de carga (skeleton neumórfico).

### N2-B: Datos maestros y análisis
* `estadisticas/page.tsx`: widgets modulares como tarjetas elevadas, modal "Personalizar Widgets", tabla de aging, colores de gráficos legibles sobre `--neu-bg`.
* `inmuebles/page.tsx`: tabla en contenedor elevado, buscador y filtros hundidos, modales (nuevo inmueble, categorías, importar Excel).
* `gastos/page.tsx`: selector de periodos (tarjetas que pasan a hundidas al seleccionarse), tabla de gastos, modales.

### N2-C: Operación, cobranza y configuración
* `conciliacion/page.tsx`: lista + inspector divididos, visor de comprobante, botones aprobar / rechazar.
* `morosidad/page.tsx`: lista de morosos, formulario de política, historial.
* `reportes/page.tsx`: tarjetas de descarga Excel / PDF.
* `plan/page.tsx`: barra de uso, catálogo de planes (plan activo hundido), cuentas bancarias cifradas.

**Cierre N2 (por cada entrega A, B y C):** checks del frente, recorrido de cada pantalla en ambos temas, tablas y gráficos legibles en móvil.

---

## Fase N3 — Portal del Residente

**Objetivo:** `/(residente)` *mobile-first* con el nuevo estilo.

* `(residente)/layout.tsx`: cabecera elevada, selector de condominio, toggle de tema.
* `portal/page.tsx`: tarjeta de saldo pendiente (equivalentes Bs. / EUR-USD), botón "Reportar Pago" con timer anti-duplicados, tarjetas de inmuebles, pestañas Avisos / Pagos (pestaña activa hundida), modal "Reportar Pago" con inputs hundidos y vista previa del equivalente.
* Objetivos táctiles >= 44px, texto >= 16px en móvil.

**Cierre N3:** recorrido completo con los dos roles (`admin@condo.ve` / `vecino@condo.ve`), revisión final de contraste en todo el programa y limpieza de clases `dark:` residuales que ya no apliquen.

---

## Riesgos y decisiones a tener en cuenta

* **Contraste:** el neumorfismo reduce la separación visual; los textos secundarios usan `--neu-text-secondary` (>= 4.5:1) y los estados importantes (moroso, aprobado, rechazado) no dependen solo del color: llevan texto e ícono.
* **Tablas densas:** se mantienen separadores sutiles (sin bordes sólidos en componentes), y filas con fondo plano para no saturar de relieve.
* **Gráficos (Recharts):** colores fijos con buen contraste en ambos fondos; sin sombras dentro del SVG.
* **Rendimiento:** las sombras dobles son baratas, pero se evita animar `box-shadow` en listas largas.
