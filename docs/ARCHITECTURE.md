# Arquitectura de TicketShare

## 1. Principios rectores

TicketShare adopta una **arquitectura modular orientada por capacidades (feature-based modular architecture)** sobre Next.js App Router. Sus objetivos principales son:

1. **Separación estricta de responsabilidades:** la UI (React) nunca contiene reglas de cálculo, consultas directas a base de datos ni llamadas directas a APIs externas.
2. **Server-first por defecto:** uso de React Server Components (RSC) para lectura y composición de vistas; Client Components únicamente para interactividad real (formularios interactivos, selectores, suscripciones Realtime, estado efímero de UI).
3. **Módulos cohesivos y archivos pequeños:** evitar archivos monolíticos; cada responsabilidad vive en un módulo acotado y tipado.
4. **Aislamiento de proveedores externos:** Clerk, Supabase, OCR y DeepSeek se consumen a través de adaptadores y contratos propios para minimizar el acoplamiento.
5. **Seguridad desde el diseño:** separación explícita entre entorno público (`NEXT_PUBLIC_*`) y servidor (`lib/env.ts`), validación de entradas con Zod en los límites del sistema y autorización verificada en el servidor.

---

## 2. Capas de la arquitectura

```text
+-------------------------------------------------------------------+
|  1. Capa de Entrega y Enrutamiento (app/)                         |
|     Pages (RSC), Layouts, Route Handlers, Proxy (auth/redirects)  |
+-------------------------------------------------------------------+
                                |
                                v
+-------------------------------------------------------------------+
|  2. Capa de Presentación (components/ + features/*/components/)   |
|     Componentes UI reutilizables (shadcn/ui) y vistas de dominio  |
+-------------------------------------------------------------------+
                                |
                                v
+-------------------------------------------------------------------+
|  3. Capa de Aplicación y Validación (features/*/actions, schemas) |
|     Validación Zod, autorización de sesión, orquestación de casos |
+-------------------------------------------------------------------+
                                |
          +---------------------+---------------------+
          v                                           v
+-----------------------------------+   +---------------------------+
| 4. Dominio / Lógica de Negocio    |   | 5. Acceso a Datos         |
|    (features/*/services, domain)  |   |    (features/*/repos,     |
|    Reglas puras, cálculos, estado |   |     lib/supabase/)          |
+-----------------------------------+   +---------------------------+
                                                      |
                                                      v
                                        +---------------------------+
                                        | 6. Servicios Externos     |
                                        |    (services/ocr,         |
                                        |     services/ai, Clerk)   |
                                        +---------------------------+
```

### Detalle de cada preocupación

- **Interfaz de usuario (`app/`, `features/*/components/`):** páginas, layouts, estados de carga (`loading.tsx`), manejo de errores (`error.tsx`) y vistas específicas de cada módulo.
- **Componentes reutilizables (`components/`):** primitivos de `shadcn/ui` en `components/ui/`, estructura de navegación en `components/layout/` y piezas genéricas reutilizables en `components/shared/`.
- **Lógica de negocio (`features/*/services/` o `domain/`):** funciones puras y servicios de aplicación independientes de React y del transporte HTTP. Por ejemplo, el futuro motor de reparto y balances residirá aquí como lógica pura fácilmente testeable.
- **Acceso a datos (`features/*/repositories/` o `queries/`, `lib/supabase/`):** encapsula consultas y mutaciones contra Supabase PostgreSQL y Supabase Storage, devolviendo tipos del dominio en lugar de filtrar detalles de la base de datos a la UI.
- **Perfil y Dashboard real (`features/profile/`, `features/dashboard/`, `app/api/profile/`, `app/api/dashboard/`):**
  - `features/profile/` gestiona identidad y preferencias reales en `public.users` y `public.user_preferences` (con validación Zod `.strict()` y RLS).
  - `features/dashboard/` carga en servidor (dentro de `<Suspense>` compatible con `cacheComponents: true`) y mediante `GET /api/dashboard` los datos reales del usuario desde `public.users`, `public.user_statistics`, `public.user_currency_statistics`, `public.rooms`, `public.room_participants`, `public.room_events`, `public.notifications` y snapshots finales (`room_balance_snapshots` / `participant_balance_snapshots` exclusivamente en salas `'finalizada'`). Diferencia explícitamente las salas alojadas actualmente (`isCurrentHost`) frente al histórico acumulado (`rooms_hosted_count`), omitiendo importes estimados o porcentajes en salas abiertas hasta implementar el motor completo de tickets y consumos.
- **Autenticación y autorización (`lib/auth/`, `features/auth/`, `proxy.ts`):** Clerk gestiona la identidad externa (`/sign-in`, `/sign-up`, `/forgot-password`, `/verify-email`, `/sso-callback`) mediante UI propia integrada en `TicketShell`. `proxy.ts` mantiene públicos `/`, `(auth)`, `/sso-callback`, `/rooms/join` y `/api/webhooks/*`, redirige peticiones sin sesión de `/dashboard` y `/rooms/new` hacia `/sign-in`, y permite acceso a `/rooms/[roomId]` con sesión Clerk o cookie opaca de invitado `ts_guest_session` (validada en servidor contra `guest_sessions`). Adicionalmente, cada página privada verifica en servidor `requireAuthenticatedUser()` (`await auth.protect()` + comprobación/alta JIT en `public.users` mediante `POST /api/auth/sync` o `ensureCurrentUserSynced()`), memoizado por petición con `React.cache`, impidiendo el acceso sin identidad interna activa y evitando llamadas JIT redundantes.
- **Supabase Third-Party Auth (`lib/supabase/`):** `server.ts` sirve a Server Components, Route Handlers y Server Actions y solicita el token Clerk de la sesión verificada en cada llamada; `browser.ts` expone un hook de cliente que obtiene el token con `useAuth()`. Ambos utilizan solo la clave pública de Supabase y nunca una clave `service_role`. `admin.ts` queda restringido a flujos backend sin JWT de usuario (webhooks Svix verificados y resolución/operaciones de sesiones de invitado respaldadas por cookie `HttpOnly` y RPCs `service_role`).
- **Sincronización y retención de identidades (`features/auth/`, `app/api/webhooks/clerk/`):** combina sincronización JIT (`public.sync_current_user` con JWT verificado, más conversión automática de `ts_guest_session` vía `public.convert_guest_to_user`) y webhooks Svix (`/api/webhooks/clerk` con `CLERK_WEBHOOK_SIGNING_SECRET` y deduplicación/ordenación en `private`). Tras `user.deleted`, se marca `deleted_at` (bloqueando el acceso en `private.current_app_user_id()`) y `pg_cron` ejecuta diariamente `private.anonymize_expired_deleted_users()` a los 30 días naturales para anonimizar `email`, `display_name`, `short_name` y `avatar_url` preservando las relaciones históricas.
- **Salas y Participantes (`features/rooms/`, `features/participants/`):**
  - Alta transaccional de salas (`/rooms/new`) mediante `public.create_room`, y entrada segura en `/rooms/join` y `JoinRoomDialog` con pre-resolución pública mínima (`public.resolve_room_entry_public` para visitantes sin sesión o `public.resolve_room_entry` para usuarios autenticados, sin filtrar metadatos ni PIN antes de validar).
  - En salas `obligatorio`, los visitantes sin sesión son redirigidos a `/sign-in?redirect_url=...`; en salas `opcional`, pueden unirse como invitado (`guest`) previa verificación Cloudflare Turnstile (`lib/security/turnstile.ts`) mediante `public.join_room_as_guest`, estableciendo una cookie opaca `HttpOnly` (`ts_guest_session`) cuyo hash SHA-256 se valida en `guest_sessions` (`20261217000400_guest_access_and_sessions.sql`), además de `public.attempt_join_room` para usuarios autenticados.
  - Gestión de participantes en `/rooms/[roomId]` con separación explícita entre `registered`, `guest` (soporte real de visualización, autoconfirmación y salida voluntaria vía RPCs `service_role` autenticadas por cookie `ts_guest_session`) y `managed` (CRUD del anfitrión vía RLS en salas mutables), confirmación propia, salida voluntaria/expulsión (`public.remove_or_leave_participant` con `keep_consumptions`, `release_consumptions`, `redistribute_remaining`), bloqueo/desbloqueo (`lock_room`, `unlock_room`) y transferencia de anfitrión (`transfer_room_host`, permitida en `abierta`, `pendiente_revision` y `bloqueada` y bloqueada únicamente en `finalizada`).
  - Sincronización en vivo para usuarios autenticados mediante el canal Broadcast privado `room:{roomId}:activity` autenticado con el JWT de Clerk (`supabase.realtime.setAuth()`), complementada con `router.refresh()` tras mutaciones sin evento en `room_events` y en modo invitado (sin polling periódico).
- **Tickets, Fotografías privadas, DeepSeek OCR + DeepSeek Flash y Consumos (`features/tickets/`, `services/ocr/`, `services/ai/`, `app/api/rooms/[roomId]/tickets/[ticketId]/photo/`):**
  - Migración `20261217000500_tickets_ocr_publication_and_guest_consumptions.sql`: los borradores (`'draft'`, `'ocr_processing'`) son visibles exclusivamente para el anfitrión; los participantes registrados e invitados (`ts_guest_session`) solo acceden a tickets publicados (`'active'`, `'ready'`, `'locked'`) y únicamente pueden registrar o modificar consumos cuando `tickets.status = 'active'` y la sala es mutable.
  - La subida de fotografías/PDFs valida magic bytes reales y tamaño (`<= 15 MiB`) en servidor y escribe en el bucket privado `ticket-photos` bajo `rooms/{room_id}/tickets/{ticket_id}/{asset_uuid}.{ext}`, emitiendo Signed URLs de duración limitada.
  - El flujo OCR utiliza nativamente DeepSeek OCR (`services/ocr/deepseek-ocr-provider.ts` -> `POST /v1/tools/ocr` con `purpose=rich_layout_recognition`, `DEEPSEEK_API_KEY`) y envía el texto reconocido ordenado por página a DeepSeek Flash (`services/ai/deepseek-ticket-parser.ts`, `deepseek-flash`, `DEEPSEEK_BASE_URL`), validando con Zod, detectando extracciones incompletas (`finish_reason = "length"`), convirtiendo importes a céntimos enteros, registrando `ticket_ocr_extractions` y manteniendo el ticket en `'draft'` hasta revisión y publicación expresa del anfitrión (con auditoría en `ticket_revisions`).
  - Migración `20261217000600_ticket_vat_configuration.sql` (`features/tickets/services/ticket-tax.ts`, `ticket-tax-selector.tsx`): persiste `tickets.prices_include_vat` (`BOOLEAN NOT NULL DEFAULT true`) y reutiliza `additional_concepts` (`concept_type = 'tax'`, `input_mode = 'percentage'`, `distribution_method = 'proportional'`) con cálculo determinista servidor-a-servidor en `private.compute_percentage_amount_cents` y sincronización automática ante ediciones de ítems, permitiendo al anfitrión elegir antes de publicar entre precios con IVA incluido o precios sin IVA (`0 %`, `4 %`, `10 %`, `21 %` o personalizado) y repartiendo el IVA proporcionalmente mediante `calculateTicketBalance`.
  - Migración `20261217000700_additional_concepts_crud_and_sync.sql` (`features/balances/`, `upsert_additional_concept`, `delete_additional_concept`, `get_guest_room_additional_concepts`, `private.recompute_room_percentage_concepts`): completa el CRUD transaccional de conceptos adicionales (`tax`, `discount`, `tip`, `other`) en ámbito de sala o ticket con modo fijo o porcentual, repartos `proportional`, `equal` (`all_eligible_active`) y `manual` (`additional_concept_allocations`), sincronización en cascada bajo `discount_then_tip`, vista de solo lectura para participantes e invitados (`ts_guest_session`) y auditoría en `room_events`.
  - Los consumos (`upsert_item_consumption` y `guest_upsert_item_consumption` con bloqueo `FOR UPDATE`) previenen sobreasignación concurrente y delegan el cálculo dinámico del sobrante en el motor puro `calculateProductItemAllocation` (`features/balances/`).
  - **Balances provisionales en vivo (`features/balances/services/provisional-balance.ts`, `room-balance-server.ts`, `room-provisional-balance-section.tsx`):** consolidan por servidor los tickets publicados (`active`, `ready`, `locked`; excluyendo borradores `draft`/`ocr_processing`), consumos explícitos, sobrantes automáticos, IVA, impuestos adicionales, descuentos (`discount_then_tip`), propinas, extras y gastos manuales mediante `calculateRoomBalance`, verificando `reconciliationDeltaCents === 0`. Tanto la pestaña de balances en `/rooms/[roomId]` como `/rooms/[roomId]/balance` están habilitadas para participantes autenticados (RLS + `RoomRealtimeListener` en `room:{roomId}:activity`) e invitados (`ts_guest_session`), sin gestionar pagos/deudas.
  - **Confirmaciones, invalidación automática y cierre financiero definitivo (migraciones `20261217000800` y `20261217000900`):** botón «He terminado» respaldado por RPCs dedicadas (`update_own_confirmation`, `update_managed_participant_confirmation`, `update_guest_own_confirmation`), campo `confirmation_invalidated_at` actualizado atómicamente por triggers cuando varían consumos (`item_consumptions`) o productos publicados (`ticket_items`), guards `SECURITY INVOKER` frente a manipulaciones directas, panel de progreso para el anfitrión y diálogo irreversible de cierre (`finalizeRoomAction` -> `public.finalize_room`). Una vez finalizada la sala, `room_balance_snapshots` y `participant_balance_snapshots` son inmutables a nivel de base de datos, y tanto `/rooms/[roomId]` como `/rooms/[roomId]/balance` (incluidos invitados mediante `get_guest_room_balance_snapshot`) consultan exclusivamente dichos snapshots históricos (`snapshot-service.ts`, `room-finalized-balance-section.tsx`).
  - Verificación explícita de pertenencia también en `/rooms/[roomId]/balance` mostrando `"Sala no encontrada o sin acceso"` ante salas inexistentes o sin permisos.
- **Validaciones (`validations/`, `features/*/schemas/`):** esquemas Zod compartidos para validar formularios, parámetros de rutas, Server Actions, payloads de API y variables de entorno (`lib/env.ts`).
- **Tipos y contratos (`types/`, `features/*/types/`):** contratos TypeScript estrictos compartidos entre capas (`ActionResult<T>`, DTOs, contratos de proveedores).
- **Servicios externos (`services/`):** adaptadores para OCR, DeepSeek (IA) y otros proveedores externos detrás de interfaces explícitas.

---

## 3. Flujo estándar de datos

### Lectura (Queries)

1. Un **Server Component** en `app/` verifica la sesión mediante el guard de `lib/auth/`.
2. Invoca una función de consulta en `features/<modulo>/queries/` o `services/`.
3. La capa de datos consulta Supabase usando el cliente de servidor (`lib/supabase/`) y valida/mapea la respuesta a tipos del dominio.
4. El Server Component pasa los datos serializables a la UI (y solo a Client Components cuando haya interacción).

### Escritura (Mutations)

1. Un **Client Component** envía datos a una **Server Action** (o **Route Handler** cuando sea un webhook o subida/streaming específico).
2. La Action valida la entrada con el esquema Zod del módulo y verifica autenticación + autorización en servidor.
3. Delega en el servicio de dominio (`features/<modulo>/services/`), que aplica las reglas de negocio y persiste mediante el repositorio.
4. Devuelve un `ActionResult<T>` tipado y revalida la ruta o caché afectada (`revalidatePath` / `revalidateTag` según corresponda).

---

## 4. Particularidades de Next.js 16 en este repositorio

El proyecto utiliza **Next.js 16.5.2** con las siguientes opciones ya activadas en `next.config.ts`:

- **Turbopack** con `@tailwindcss/turbopack` para CSS.
- **`cacheComponents: true` y `partialPrefetching: true`:** los datos son dinámicos por defecto y el cacheo explícito se declara con `use cache` cuando proceda. No se deben usar flags heredados de versiones anteriores (`experimental.ppr`, `runtime = 'edge'` incompatible con Cache Components, etc.).
- **Convención `proxy.ts`:** en Next.js 16, `middleware.ts` ha sido sustituido por `proxy.ts`. Cuando se integre Clerk en fases posteriores, la intercepción de peticiones se implementará siguiendo la convención `proxy.ts`.
- **APIs de request asíncronas:** `params`, `searchParams`, `cookies()` y `headers()` son asíncronos y deben esperarse con `await`.

---

## 5. Escalabilidad de los módulos futuros

La arquitectura permite añadir cada dominio futuro (`dashboard`, `rooms`, `participants`, `tickets`, `products`, `consumptions`, `balances`, `ocr`, `ai`, `notifications`, `profile`) dentro de `features/` de forma incremental, evitando dependencias circulares entre módulos. Cuando dos features necesiten colaborar (por ejemplo, `balances` leyendo `consumptions` y `products`), lo harán a través de contratos públicos explícitos o servicios de aplicación en `server/`.
