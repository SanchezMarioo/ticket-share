# Hoja de Ruta (Roadmap) — TicketShare

Este documento define las fases planificadas para construir TicketShare de forma incremental, ordenada y verificable.

---

## Fase 1: Preparación y Arquitectura _(actual — completada)_

- Auditoría inicial del repositorio y estandarización en `pnpm`.
- Configuración de TypeScript estricto, ESLint, Prettier y scripts de verificación (`lint`, `typecheck`, `format:check`, `check`, `build`).
- Definición de arquitectura modular, estructura escalable de carpetas y configuración base de `shadcn/ui` (`components.json`, `lib/utils.ts`).
- Gestión segura y validación de variables de entorno (`lib/env.ts`, `.env.example`, `.gitignore`).
- Documentación técnica completa (`README.md`, `docs/*.md`, `AGENTS.md`).

---

## Fase 2: Identidad, Base de Datos, Perfil y Dashboard Real _(completada)_

- Integración de **Clerk** para autenticación completa (`/sign-in`, `/sign-up`, `/verify-email`, `/forgot-password`, `/sso-callback`, cierre de sesión) y protección de rutas (`proxy.ts`, `features/auth/`, `lib/auth/`).
- Sincronización JIT (`POST /api/auth/sync`, `ensureCurrentUserSynced()`), webhooks Svix (`/api/webhooks/clerk`) y retención de 30 días tras baja (`pg_cron`).
- Configuración de **Supabase** (clientes de servidor y navegador con Third-Party Auth de Clerk y esquema SQL de 26 tablas + RLS).
- Gestión real de **perfil y preferencias** (`features/profile/`, `public.users`, `public.user_preferences`).
- Transición del workspace a **dashboard real** (`features/dashboard/`, `GET /api/dashboard`): eliminación completa de `DemoWorkspaceProvider` y fixtures simulados; lectura real de salas, participantes, actividad (`room_events`), resumen actual e histórico acumulado (`user_statistics`, `user_currency_statistics`), con estados vacíos y de error honestos.

---

## Fase 3: Salas y Participantes _(núcleo e invitados anónimos completados — solicitudes de acceso pospuestas)_

- Creación real de salas (`/rooms/new` -> RPC `create_room`), entrada pública mediante código, PIN o enlace de invitación (`/rooms/join` y `JoinRoomDialog` -> RPC `resolve_room_entry_public` / `resolve_room_entry` + `attempt_join_room` o `join_room_as_guest`) y vista operativa real de detalle de sala (`/rooms/[roomId]`).
- Acceso de invitados anónimos en salas con `registration_requirement = 'opcional'`: verificación Cloudflare Turnstile, cookie opaca `HttpOnly` (`ts_guest_session`) respaldada por `guest_identities` / `guest_sessions` (migración `20261217000400_guest_access_and_sessions.sql`), autoconfirmación, salida voluntaria y conversión automática a usuario registrado (`convert_guest_to_user`) al iniciar sesión o registrarse con Clerk.
- Gestión real de **participantes** por sala (`features/participants/`): usuarios registrados, invitados (`guest`), alta y edición de participantes `managed`, confirmación de consumos, salida voluntaria/expulsión (`remove_or_leave_participant`), bloqueo/reapertura e invitación privada SHA-256 (`room_invitations`), transferencia de anfitrión (`transfer_room_host`) y escucha Broadcast privada (`room:{roomId}:activity`).
- Control de autorización por pertenencia a la sala en todas las acciones y consultas (incluyendo `/rooms/[roomId]/balance`).
- **Alcance pospuesto explícitamente:** flujo de solicitudes de acceso con aprobación previa.

---

## Fase 4: Tickets, Productos, Consumos y Balances _(completada)_

- Alta manual y con fotografía/PDF de tickets (`features/tickets/`, bucket privado `ticket-photos` con magic bytes y Signed URLs temporales), extracción nativa mediante `services/ocr/deepseek-ocr-provider.ts` (`POST /v1/tools/ocr`) + `services/ai/deepseek-ticket-parser.ts` (`deepseek-flash`), configuración de IVA (`0 %`, `4 %`, `10 %`, `21 %` o personalizado sobre productos sin IVA frente a precios con IVA incluido, migración `20261217000600_ticket_vat_configuration.sql`), revisión manual obligatoria con auditoría en `ticket_revisions` y publicación expresa (`active` / `ready` / `locked`).
- Gestión de **productos** dentro de un ticket (`features/products/`, `save_ticket_review_and_items`, `update_ticket_item_quantity`) con advertencia explícita al editar o eliminar líneas con consumos asignados.
- Registro transaccional y concurrentemente seguro de **consumos** (`upsert_item_consumption` y `guest_upsert_item_consumption` para invitados `ts_guest_session`), con visibilidad estricta de borradores solo para el anfitrión y cálculo dinámico de sobrantes vía `calculateProductItemAllocation`.
- Gestión completa de **conceptos adicionales** por ticket o globales de sala (`features/balances/`, migración `20261217000700_additional_concepts_crud_and_sync.sql`): descuentos, impuestos/IVA, propinas y otros gastos fijos o porcentuales, con repartos `proportional`, `equal` (`all_eligible_active`) y `manual` (`additional_concept_allocations`), orden `discount_then_tip`, prevención de doble imposición de IVA y consulta para participantes e invitados.
- Vista consolidada de **balances provisionales** en `/rooms/[roomId]` (pestaña Balances) y `/rooms/[roomId]/balance` (`features/balances/services/provisional-balance.ts`, `room-balance-server.ts`, `room-provisional-balance-section.tsx`): reparto exacto en céntimos/BigInt por producto, sobrante, IVA, impuestos adicionales, descuentos, propinas, extras y gastos manuales, con conciliación `reconciliationDeltaCents === 0`, soporte completo para invitados (`ts_guest_session`) y participantes `managed`, y actualización en vivo mediante Realtime Broadcast (`room:{roomId}:activity`).
- **Confirmación de participantes y cierre definitivo (Fase 15):** acción «He terminado» para registrados, invitados (`ts_guest_session`) y administrados por el anfitrión; invalidación automática en SQL (`confirmation_invalidated_at`) ante modificaciones de consumos o ítems publicados; panel de progreso para el anfitrión; cierre definitivo irreversible (`finalize_room`) con permiso explícito para finalizar aunque existan pendientes; snapshots inmutables (`room_balance_snapshots`, `participant_balance_snapshots`) e historial persistido de solo lectura (`snapshot-service.ts`, `room-finalized-balance-section.tsx`, `get_guest_room_balance_snapshot`).

---

## Fase 5: Tiempo Real y Notificaciones

- Sincronización en vivo de salas, tickets, consumos y balances con **Supabase Realtime**.
- Sistema de **notificaciones** de actividad relevante para los participantes (`features/notifications/`).

---

## Fase 6: OCR e Inteligencia Artificial

- Integración desacoplada del proveedor de **OCR** (`services/ocr/`, `features/ocr/`) para extraer texto/líneas desde imágenes de tickets.
- Integración de **DeepSeek** (`services/ai/`, `features/ai/`) para estructurar productos, importes y sugerencias de reparto con validación estricta mediante Zod y confirmación del usuario.

---

## Fase 7: Endurecimiento, Calidad y Producción

- Suite de pruebas (unitarias, integración y E2E en flujos críticos).
- Optimización de rendimiento, caché (`use cache` donde aplique) y experiencia móvil responsive.
- Observabilidad, manejo avanzado de errores y preparación para despliegue en producción.
