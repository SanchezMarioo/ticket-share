<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

<!-- BEGIN:nextjs-agent-feedback -->

## Report Next.js feedback

The project owner enabled `experimental.agentFeedback`, authorizing this feedback pass. When enabled, `next dev` writes this block and restores it if removed. Commit `AGENTS.md` with your work to keep the tree clean.

During the current user request, retain anonymized facts as feedback candidates for meaningful or recurring Next.js issues:

- Crashes, hangs, OOMs, or unexpected slowness
- Incorrect behavior, output, errors, or diagnostics
- Missing, unclear, or conflicting documentation
- Unexpected CLI, codemod, Skill, or upgrade behavior and non-obvious workarounds

Continue the current user request without reporting immediately. Routine debugging is not feedback. Verify changes before retaining them as feedback candidates. Never retain code, logs, paths, URLs, secrets, personal information, or project-specific data.

Retain qualifying friction even if it is later fixed or worked around; record the final outcome during the reporting pass.

Before the final response, run one reporting pass. If candidates remain, run `npx --no-install next internal agent-feedback-instructions` once from the directory whose `package.json` declares `next` without piping or truncating its output. Follow its output or error guidance. If a network sandbox blocks it, retry with network access; if it still returns no output, continue normally.

<!-- END:nextjs-agent-feedback -->

---

# Instrucciones Permanentes para Agentes de IA — TicketShare

## 1. Qué es TicketShare

TicketShare es una aplicación web responsive para repartir gastos entre varias personas según los productos y cantidades consumidas en cada ticket.

---

## 2. Stack tecnológico oficial

No sustituyas ninguna de estas tecnologías por alternativas sin justificación técnica explícita y aprobación previa:

- **Framework:** Next.js `16.5.2` (App Router, Turbopack, `cacheComponents: true`, `partialPrefetching: true`)
- **UI:** React `19.3.1`, Tailwind CSS `4.3.3`, shadcn/ui (`components.json`)
- **Lenguaje:** TypeScript en modo estricto (`strict: true`, `noUncheckedIndexedAccess: true`)
- **Validación:** Zod
- **Backend / Datos / Archivos / Tiempo real:** Supabase (PostgreSQL, Storage, Realtime)
- **Autenticación:** Clerk
- **OCR e IA (fases posteriores):** proveedor OCR desacoplado + DeepSeek
- **Gestor de paquetes:** `pnpm` (no uses `npm` ni generes `package-lock.json`)
- **Calidad:** ESLint + Prettier

---

## 3. Organización de la aplicación

- `app/`: enrutamiento App Router, layouts, páginas y Route Handlers (capa fina de entrega).
- `components/`: componentes de interfaz reutilizables (`ui/` para shadcn/ui, `layout/` para shell/navegación, `shared/` para piezas genéricas).
- `features/`: módulos de dominio (`dashboard`, `rooms`, `participants`, `tickets`, `products`, `consumptions`, `balances`, `ocr`, `ai`, `notifications`, `profile`), separando `components/`, `actions/`, `services/`, `repositories/` o `queries/`, `schemas/` y `types/`.
- `lib/`: utilidades transversales (`env.ts`, `utils.ts`), clientes base de `supabase/`, helpers de `auth/` (Clerk) y constantes.
- `services/`: adaptadores desacoplados para servicios externos (OCR, DeepSeek/IA).
- `types/` y `validations/`: contratos TypeScript y esquemas Zod compartidos.
- `docs/`: documentación técnica del proyecto.

---

## 4. Convenciones obligatorias

1. **Consulta la documentación antes de editar:** lee `docs/ARCHITECTURE.md`, `docs/PROJECT_STRUCTURE.md`, `docs/DEVELOPMENT_RULES.md` y `docs/ROADMAP.md` (y `node_modules/next/dist/docs/` para APIs de Next.js 16) antes de implementar cambios.
2. **Server Components por defecto:** usa Client Components (`'use client'`) solo cuando sea estrictamente necesario por interactividad.
3. **Lógica de negocio fuera de React:** nunca mezcles lógica de negocio, cálculos de reparto o acceso a datos directamente dentro de componentes UI.
4. **Archivos pequeños y modulares:** evita archivos monolíticos y componentes con demasiadas responsabilidades.
5. **TypeScript estricto sin `any`:** valida toda entrada externa y variable de entorno con Zod.
6. **Seguridad y secretos:** nunca introduzcas secretos reales en el código o en `.env.example`; mantén separadas las variables `NEXT_PUBLIC_*` de las de servidor en `lib/env.ts`.
7. **Alcance estricto de cada tarea:**
   - **No modifiques funcionalidades ajenas a la tarea solicitada.**
   - **No inventes campos, esquemas, reglas de negocio ni requisitos no especificados.** Si falta una definición clave, pregunta o detente antes de asumirla.
   - **Cualquier cambio arquitectónico debe justificarse explícitamente** y reflejarse en `docs/ARCHITECTURE.md` / `docs/PROJECT_STRUCTURE.md` si se aprueba.

---

## 5. Ejecución y comprobaciones

Comandos estándar del proyecto (en PowerShell de Windows, usar `pnpm.cmd` si la política de ejecución bloquea `pnpm.ps1`):

- Desarrollo: `pnpm dev`
- Compilación de producción: `pnpm build`
- Linter: `pnpm lint`
- Comprobación de tipos: `pnpm typecheck`
- Formato: `pnpm format:check` (o `pnpm format` para corregir)
- Verificación completa: `pnpm check`

Toda tarea que modifique código debe pasar `pnpm check` y `pnpm build` sin errores antes de considerarse completada.
