# Diseño de Arquitectura de Datos — TicketShare

> **Alcance de este documento (Fase 3.1 — Revisión correctiva definitiva):** especificación relacional normalizada, garantías declarativas entre salas, arquitectura híbrida Clerk + Supabase Anonymous Auth, seguridad RLS/Storage/Realtime, control transaccional de concurrencia, modelo monetario exacto y resolución de decisiones arquitectónicas antes de iniciar la Fase 3.2. No incluye ejecución de SQL, migraciones, configuración en proveedores ni cambios en código de aplicación.

---

## 1. Principios Rectores y Cobertura de las 18 Reglas de Negocio

1. **Integridad declarativa entre salas en DDL:** no basta con claves foráneas independientes hacia `id`; todas las tablas subordinadas propagan `room_id` y usan claves foráneas compuestas `(entidad_id, room_id)` para impedir en PostgreSQL cualquier cruce entre salas incluso si un trigger o capa de aplicación fallara.
2. **Exactitud monetaria en enteros (`BIGINT`) y cantidades exactas (`NUMERIC`):** ningún importe utiliza coma flotante. Todos los importes netos residen en céntimos enteros bajo una única divisa ISO 4217 por sala (`rooms.currency`), con reparto determinista por método del resto mayor (Hamilton).
3. **Separación estricta de credenciales y mínimos privilegios:** `pin_hash`, tokens de sesión de invitados, funciones RLS internas (`private` schema) y colas operacionales quedan bloqueados por RLS al cliente. Toda función `SECURITY DEFINER` revoca `EXECUTE` a `PUBLIC` y fija `SET search_path = ''`.
4. **Sin gestión de pagos ni deudas:** TicketShare calcula cuánto corresponde asumir a cada participante según consumo y conceptos asignados, sin liquidaciones, transferencias, saldos pendientes ni wallets.

### Cobertura de las 18 Reglas de Negocio

| #   | Regla de negocio                                                      | Garantía en arquitectura de datos                                                                                                                                     |
| --- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Una sala puede contener varios tickets                                | `rooms (1) -> (N) tickets`.                                                                                                                                           |
| 2   | Solo el anfitrión crea, modifica y elimina tickets                    | RLS y RPCs verificando `is_room_host(room_id)` (`participant_kind = 'registered'` coincidente con `rooms.host_user_id`).                                              |
| 3   | Los participantes solo modifican sus propios consumos                 | RLS/RPC comprobando `participant_id = current_participant_id(room_id)` para miembros `'registered'` o `'guest'`.                                                      |
| 4   | El anfitrión modifica consumos de cualquier participante              | RLS/RPC habilita mutación por `is_room_host(room_id)` (incluidos participantes `'managed'` sin dispositivo).                                                          |
| 5   | Consumos admiten cantidades enteras y fraccionarias                   | `item_consumptions.quantity NUMERIC(12, 4)` (`> 0`) sobre `ticket_items.quantity NUMERIC(12, 4)`.                                                                     |
| 6   | Nunca asignar más cantidad de la disponible                           | RPC con bloqueo `SELECT ... FOR UPDATE` sobre `ticket_items` + trigger agregador verificando `SUM(quantity) <= ticket_items.quantity`.                                |
| 7   | Sobrantes distribuidos automáticamente sin duplicar consumo           | `item_consumptions` almacena solo consumos explícitos; el resto `quantity - SUM(explícito)` se divide dinámicamente entre elegibles activos (y se congela al cierre). |
| 8   | Incorporación a tickets existentes+futuros o solo posteriores         | `room_participants.ticket_participation_scope` + tabla materializada `ticket_participants` + FK compuesta `(ticket_id, participant_id)` en consumos.                  |
| 9   | Al abandonar participante, el anfitrión decide qué hacer con consumos | `left_handling_strategy` + RPC transaccional (`keep_consumptions`, `release_consumptions`, `redistribute_remaining`).                                                 |
| 10  | Gastos manuales creados por anfitrión e importes asignados individual | `manual_expenses` (solo anfitrión) + `manual_expense_allocations` con trigger `DEFERRABLE` exigiendo suma exacta igual a `amount_cents`.                              |
| 11  | Impuestos, descuentos, propinas, otros: proporcional, igual o manual  | `additional_concepts.distribution_method`; en `equal` solo participan miembros con consumo neto > 0 en el ámbito del concepto.                                        |
| 12  | Propinas y porcentuales admiten también importes fijos                | `additional_concepts.input_mode` (`percentage` / `fixed_amount`) + `percentage_value` + `amount_cents`.                                                               |
| 13  | Balances calculados desde consumos y conceptos asignados              | Cálculo dinámico determinista mientras está abierta/bloqueada + snapshot inmutable (`room_balance_snapshots`, `participant_balance_snapshots`) al finalizar.          |
| 14  | Sin gestión de pagos, transferencias, deudas ni liquidaciones         | Sin entidades ni estados financieros de pago/cobro/reembolso.                                                                                                         |
| 15  | Salas bloqueadas y finalizadas son inmutables                         | Políticas RLS + triggers `assert_room_mutable(room_id)` rechazando cualquier `INSERT/UPDATE/DELETE` en hijas si `status IN ('bloqueada', 'finalizada')`.              |
| 16  | Fotografías originales eliminadas a los 30 días                       | `tickets.photo_expires_at` + cron diario invocando Edge Function -> Supabase Storage API `remove()`.                                                                  |
| 17  | Salas finalizadas eliminadas a los 90 días                            | `rooms.finished_at` + cron purgando Storage primero y ejecutando `DELETE FROM rooms` (conservando contadores anónimos en `user_statistics`).                          |
| 18  | Salas no finalizadas eliminadas tras 30 días sin actividad            | `rooms.last_activity_at` + avisos de caducidad al anfitrión (incluye `'bloqueada'` no finalizada) + purga Storage -> `DELETE FROM rooms`.                             |

---

## 2. Catálogo de Enumeraciones y Dominios

| Tipo / Dominio                  | Valores definitivos                                                                  | Notas de compatibilidad y dominio                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| `participant_color_token`       | `'teal'`, `'cobalt'`, `'ochre'`, `'plum'`, `'rose'`, `'cyan'`, `'olive'`, `'indigo'` | Coincide 1:1 con [DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md) y `ParticipantColor` en `features/rooms/types/demo-room.ts`. |
| `room_status`                   | `'abierta'`, `'pendiente_revision'`, `'bloqueada'`, `'finalizada'`                   | Sustituye el alias visual `'en_curso'`/`'completada'` del prototipo Fase 2 (ver sección 3.10).                       |
| `room_access_mode`              | `'abierta'`, `'por_codigo'`, `'solo_invitacion'`                                     | Coincide con `RoomAccessMode`.                                                                                       |
| `room_registration_requirement` | `'opcional'`, `'obligatorio'`                                                        | Controla si la sala admite `participant_kind = 'guest'`.                                                             |
| `participant_kind`              | `'registered'`, `'guest'`, `'managed'`                                               | Distingue cuenta Clerk (`registered`), sesión anónima (`guest`) y participante sin dispositivo (`managed`).          |
| `participant_role`              | `'host'`, `'participant'`                                                            | Restringido: solo `participant_kind = 'registered'` puede ser `'host'`.                                              |
| `participant_status`            | `'active'`, `'left'`, `'removed'`                                                    | Nunca se elimina físicamente un participante con historial mientras viva la sala.                                    |
| `ticket_participation_scope`    | `'all_existing_and_future'`, `'future_only'`                                         | Define generación automática de `ticket_participants`.                                                               |
| `confirmation_status`           | `'pending'`, `'confirmed'`                                                           | Estado de confirmación del consumo del participante.                                                                 |
| `left_handling_strategy`        | `'keep_consumptions'`, `'release_consumptions'`, `'redistribute_remaining'`          | Decisión del anfitrión al registrar salida de miembro.                                                               |
| `conflict_status`               | `'pending_host_review'`, `'merged'`, `'kept_separate'`, `'rejected'`                 | Resolución explícita de colisiones al convertir invitado en usuario registrado.                                      |
| `ticket_status`                 | `'draft'`, `'ocr_processing'`, `'active'`, `'ready'`, `'locked'`                     | Ciclo de vida operativo del ticket.                                                                                  |
| `ocr_status`                    | `'none'`, `'pending'`, `'completed'`, `'failed'`                                     | Estado de extracción OCR/IA.                                                                                         |
| `consumption_source`            | `'self_assigned'`, `'host_assigned'`                                                 | Solo asignaciones explícitas en `item_consumptions`; los sobrantes se calculan aparte sin duplicar filas.            |
| `consumption_status`            | `'active'`, `'frozen'`                                                               | `'frozen'` conserva consumos explícitos de un participante que abandonó la sala con `'keep_consumptions'`.           |
| `concept_type`                  | `'tax'`, `'discount'`, `'tip'`, `'other'`                                            | `'discount'` resta en balance; el resto suma.                                                                        |
| `concept_input_mode`            | `'fixed_amount'`, `'percentage'`                                                     | Admite importe exacto en céntimos o porcentaje (`percentage_value`).                                                 |
| `concept_distribution_method`   | `'proportional'`, `'equal'`, `'manual'`                                              | Regla de reparto de conceptos adicionales.                                                                           |

---

## 3. Especificación Detallada de Tablas (26 Entidades)

### 3.1 Usuarios, Preferencias y Estadísticas Históricas (`users`, `user_preferences`, `user_statistics`, `user_currency_statistics`)

#### `public.users`

| Campo           | Tipo PostgreSQL           | Restricciones                                                       | Propósito                                                                     |
| --------------- | ------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `id`            | `UUID`                    | `PRIMARY KEY DEFAULT gen_random_uuid()`                             | Clave subrogada interna inmutable.                                            |
| `clerk_user_id` | `TEXT`                    | `NOT NULL UNIQUE CHECK (clerk_user_id ~ '^user_[A-Za-z0-9]+$')`     | Identificador `sub` emitido por Clerk (jamás `UUID`).                         |
| `email`         | `TEXT`                    | `NOT NULL`                                                          | Dato privado de cuenta; **jamás expuesto** a co-participantes por RLS.        |
| `display_name`  | `TEXT`                    | `NOT NULL CHECK (char_length(trim(display_name)) BETWEEN 1 AND 80)` | Nombre de perfil.                                                             |
| `short_name`    | `TEXT`                    | `NOT NULL CHECK (char_length(trim(short_name)) BETWEEN 1 AND 24)`   | Etiqueta corta para UI móvil.                                                 |
| `avatar_url`    | `TEXT`                    | `NULL`                                                              | Avatar sincronizado.                                                          |
| `default_color` | `participant_color_token` | `NOT NULL DEFAULT 'cobalt'`                                         | Preferencia de color.                                                         |
| `created_at`    | `TIMESTAMPTZ`             | `NOT NULL DEFAULT now()`                                            | Alta.                                                                         |
| `updated_at`    | `TIMESTAMPTZ`             | `NOT NULL DEFAULT now()`                                            | Última actualización.                                                         |
| `deleted_at`    | `TIMESTAMPTZ`             | `NULL`                                                              | Marca de baja tras evento `user.deleted` de Clerk (inicio retención 30 días). |
| `anonymized_at` | `TIMESTAMPTZ`             | `NULL CHECK (anonymized_at IS NULL OR deleted_at IS NOT NULL)`      | Marca de anonimización efectiva tras vencer los 30 días naturales.            |

- **Índices:** `UNIQUE INDEX idx_users_clerk_active ON public.users (clerk_user_id) WHERE deleted_at IS NULL`, `INDEX idx_users_pending_anonymization ON public.users (deleted_at) WHERE deleted_at IS NOT NULL AND anonymized_at IS NULL`.
- **Política de retención y anonimización (`user.deleted`, Opción C confirmada):**
  - Al recibir un evento `user.deleted` verificado, `public.delete_clerk_user_from_webhook` marca `deleted_at = now()` sin reiniciar la fecha ante entregas duplicadas (`svix_id` en `private.clerk_webhook_events`) ni permitir reactivación por eventos obsoletos (`private.clerk_user_sync_state`) o JIT (`private.current_app_user_id()` filtra `deleted_at IS NULL`).
  - Los datos personales se conservan temporalmente durante **30 días naturales** desde `deleted_at`.
  - Un trabajo diario automático de `pg_cron` (`ticketshare-anonymize-deleted-users`, `15 3 * * *` UTC) invoca `private.anonymize_expired_deleted_users()` (`SECURITY DEFINER`, `SET search_path = ''`, revocado a `PUBLIC`, `anon` y `authenticated`), que bloquea candidatos con `FOR UPDATE OF u SKIP LOCKED` cuando `deleted_at <= now() - interval '30 days'` y `anonymized_at IS NULL`.
  - **Campos anonimizados:** `email` → `'deleted-' || id::text || '@anonymized.invalid'` (único e incontactable), `display_name` → `'Usuario eliminado'`, `short_name` → `'Eliminado'`, `avatar_url` → `NULL`, y `anonymized_at = now()`.
  - **Campos y relaciones preservados:** `id`, `clerk_user_id`, `deleted_at`, `user_preferences`, `user_statistics`, `rooms`, `room_participants`, `tickets`, consumos, balances y snapshots históricos permanecen intactos. Ante fallos parciales o ejecuciones concurrentes, `SKIP LOCKED` + `anonymized_at IS NULL` garantizan idempotencia y reintento seguro en la siguiente ejecución.
  - **Limitación conocida:** en entornos sin la extensión `pg_cron` activa o con el servidor detenido en la ventana diaria (`03:15 UTC`), las filas vencidas permanecen sin anonimizar hasta la siguiente ejecución del cron.

#### `public.user_preferences`

| Campo                        | Tipo PostgreSQL | Restricciones                                                    | Propósito                               |
| ---------------------------- | --------------- | ---------------------------------------------------------------- | --------------------------------------- |
| `user_id`                    | `UUID`          | `PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE`      | Relación `1:1`.                         |
| `default_currency`           | `CHAR(3)`       | `NOT NULL DEFAULT 'EUR' CHECK (default_currency ~ '^[A-Z]{3}$')` | Moneda sugerida al crear sala.          |
| `locale`                     | `TEXT`          | `NOT NULL DEFAULT 'es-ES'`                                       | Preferencia regional de UI.             |
| `notify_room_activity`       | `BOOLEAN`       | `NOT NULL DEFAULT true`                                          | Avisos de tickets y consumos.           |
| `notify_participant_changes` | `BOOLEAN`       | `NOT NULL DEFAULT true`                                          | Avisos de altas/salidas/confirmaciones. |
| `notify_retention_warnings`  | `BOOLEAN`       | `NOT NULL DEFAULT true`                                          | Avisos previos a expiración 30/90 días. |
| `updated_at`                 | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                         | Modificación.                           |

#### `public.user_statistics`

Contadores históricos agregados por usuario, independientes de la eliminación posterior de salas y tickets a los 30/90 días (Decisión 3.4).

| Campo                      | Tipo PostgreSQL | Restricciones                                               | Propósito                                                   |
| -------------------------- | --------------- | ----------------------------------------------------------- | ----------------------------------------------------------- |
| `user_id`                  | `UUID`          | `PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE` | Relación `1:1`.                                             |
| `rooms_hosted_count`       | `INTEGER`       | `NOT NULL DEFAULT 0 CHECK (rooms_hosted_count >= 0)`        | Total de salas creadas como anfitrión.                      |
| `rooms_participated_count` | `INTEGER`       | `NOT NULL DEFAULT 0 CHECK (rooms_participated_count >= 0)`  | Total de salas donde participó (sin duplicar si reingresa). |
| `rooms_finalized_count`    | `INTEGER`       | `NOT NULL DEFAULT 0 CHECK (rooms_finalized_count >= 0)`     | Salas finalizadas en las que participó.                     |
| `tickets_shared_count`     | `INTEGER`       | `NOT NULL DEFAULT 0 CHECK (tickets_shared_count >= 0)`      | Total de tickets cerrados en salas donde participó.         |
| `updated_at`               | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                    | Última actualización transaccional.                         |

#### `public.user_currency_statistics`

Acumula importes históricos por usuario y divisa ISO 4217 sin mezclar monedas distintas (Decisión 3.4 y auditoría monetaria).

| Campo                       | Tipo PostgreSQL | Restricciones                                               | Propósito                                                                   |
| --------------------------- | --------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------- |
| `id`                        | `UUID`          | `PRIMARY KEY DEFAULT gen_random_uuid()`                     | PK subrogada.                                                               |
| `user_id`                   | `UUID`          | `NOT NULL REFERENCES public.users(id) ON DELETE CASCADE`    | Usuario propietario.                                                        |
| `currency`                  | `CHAR(3)`       | `NOT NULL CHECK (currency ~ '^[A-Z]{3}$')`                  | Divisa ISO 4217.                                                            |
| `finalized_rooms_count`     | `INTEGER`       | `NOT NULL DEFAULT 0 CHECK (finalized_rooms_count >= 0)`     | Salas finalizadas en esa divisa.                                            |
| `cumulative_consumed_cents` | `BIGINT`        | `NOT NULL DEFAULT 0 CHECK (cumulative_consumed_cents >= 0)` | Suma numérica de importes asumidos al finalizar salas, sin datos de ticket. |
| `updated_at`                | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                    | Último cierre contabilizado.                                                |

- **Restricciones:** `UNIQUE (user_id, currency)`.

---

### 3.2 Identidades y Sesiones de Invitados (`guest_identities`, `guest_sessions`)

#### `public.guest_identities`

| Campo                   | Tipo PostgreSQL           | Restricciones                                                       | Propósito                                                                |
| ----------------------- | ------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `id`                    | `UUID`                    | `PRIMARY KEY DEFAULT gen_random_uuid()`                             | Identidad lógica del invitado.                                           |
| `supabase_auth_user_id` | `UUID`                    | `NULL UNIQUE`                                                       | Referencia al UUID de `auth.users` (`is_anonymous = true`).              |
| `converted_to_user_id`  | `UUID`                    | `NULL REFERENCES public.users(id) ON DELETE SET NULL`               | Usuario Clerk destino si fue convertido.                                 |
| `display_name`          | `TEXT`                    | `NOT NULL CHECK (char_length(trim(display_name)) BETWEEN 1 AND 80)` | Alias visible.                                                           |
| `short_name`            | `TEXT`                    | `NOT NULL CHECK (char_length(trim(short_name)) BETWEEN 1 AND 24)`   | Nombre corto.                                                            |
| `avatar_color`          | `participant_color_token` | `NOT NULL DEFAULT 'teal'`                                           | Color por defecto.                                                       |
| `converted_at`          | `TIMESTAMPTZ`             | `NULL`                                                              | Momento de conversión atómica.                                           |
| `created_at`            | `TIMESTAMPTZ`             | `NOT NULL DEFAULT now()`                                            | Alta.                                                                    |
| `last_seen_at`          | `TIMESTAMPTZ`             | `NOT NULL DEFAULT now()`                                            | Última actividad para purga de invitados huérfanos (> 30 días sin sala). |

- **Restricción:** `CHECK ((converted_to_user_id IS NULL AND converted_at IS NULL) OR (converted_to_user_id IS NOT NULL AND converted_at IS NOT NULL))`.

#### `public.guest_sessions`

| Campo                 | Tipo PostgreSQL | Restricciones                                                       | Propósito                                                                         |
| --------------------- | --------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `id`                  | `UUID`          | `PRIMARY KEY DEFAULT gen_random_uuid()`                             | ID de sesión.                                                                     |
| `guest_identity_id`   | `UUID`          | `NOT NULL REFERENCES public.guest_identities(id) ON DELETE CASCADE` | Invitado titular.                                                                 |
| `session_token_hash`  | `TEXT`          | `NOT NULL UNIQUE`                                                   | Hash SHA-256 del token almacenado en cookie `httpOnly; Secure; SameSite=Lax`.     |
| `recovery_token_hash` | `TEXT`          | `NULL UNIQUE`                                                       | Hash SHA-256 del código/enlace de recuperación de sesión ante pérdida de cookies. |
| `expires_at`          | `TIMESTAMPTZ`   | `NOT NULL`                                                          | Caducidad máxima (30 días desde última actividad).                                |
| `last_used_at`        | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                            | Última validación en servidor.                                                    |
| `revoked_at`          | `TIMESTAMPTZ`   | `NULL`                                                              | Revocación tras rotación de recuperación, cierre o conversión a cuenta Clerk.     |
| `created_at`          | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                            | Emisión.                                                                          |

- **Índices:** `INDEX idx_guest_sessions_active ON public.guest_sessions (guest_identity_id, expires_at) WHERE revoked_at IS NULL`.

---

### 3.3 Salas, Acceso, Participantes y Conflictos (`rooms`, `room_access_secrets`, `room_invitations`, `room_participants`, `room_identity_conflicts`)

#### `public.rooms`

| Campo                       | Tipo PostgreSQL                 | Restricciones                                                         | Propósito                                                                                                                                                                                                             |
| --------------------------- | ------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                        | `UUID`                          | `PRIMARY KEY DEFAULT gen_random_uuid()`                               | ID interno de sala.                                                                                                                                                                                                   |
| `host_user_id`              | `UUID`                          | `NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT`             | Solo usuarios registrados Clerk pueden crear/alojar salas (Decisión 3.6).                                                                                                                                             |
| `room_code`                 | `TEXT`                          | `NOT NULL UNIQUE CHECK (room_code ~ '^[A-Z0-9-]{6,16}$')`             | Localizador legible público; no otorga acceso por sí solo si hay PIN/enlace.                                                                                                                                          |
| `name`                      | `TEXT`                          | `NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 100)`          | Nombre de la sala.                                                                                                                                                                                                    |
| `description`               | `TEXT`                          | `NULL CHECK (description IS NULL OR char_length(description) <= 500)` | Descripción opcional.                                                                                                                                                                                                 |
| `status`                    | `room_status`                   | `NOT NULL DEFAULT 'abierta'`                                          | `'abierta'`, `'pendiente_revision'`, `'bloqueada'`, `'finalizada'`.                                                                                                                                                   |
| `currency`                  | `CHAR(3)`                       | `NOT NULL DEFAULT 'EUR' CHECK (currency ~ '^[A-Z]{3}$')`              | Divisa única ISO 4217.                                                                                                                                                                                                |
| `access_mode`               | `room_access_mode`              | `NOT NULL DEFAULT 'abierta'`                                          | `'abierta'`, `'por_codigo'`, `'solo_invitacion'`.                                                                                                                                                                     |
| `registration_requirement`  | `room_registration_requirement` | `NOT NULL DEFAULT 'opcional'`                                         | `'opcional'` (admite invitados) u `'obligatorio'` (solo Clerk).                                                                                                                                                       |
| `is_discoverable`           | `BOOLEAN`                       | `NOT NULL DEFAULT false`                                              | Visibilidad al buscar por `room_code`.                                                                                                                                                                                |
| `created_at`                | `TIMESTAMPTZ`                   | `NOT NULL DEFAULT now()`                                              | Creación.                                                                                                                                                                                                             |
| `updated_at`                | `TIMESTAMPTZ`                   | `NOT NULL DEFAULT now()`                                              | Última edición de configuración.                                                                                                                                                                                      |
| `last_activity_at`          | `TIMESTAMPTZ`                   | `NOT NULL DEFAULT now()`                                              | Marca temporal para caducidad de 30 días en salas no finalizadas (Regla 18).                                                                                                                                          |
| `retention_warning_sent_at` | `TIMESTAMPTZ`                   | `NULL`                                                                | Evita duplicar avisos al anfitrión; se envía un único aviso 7 días antes de la purga programada (día 23 para salas no finalizadas con retención de 30 días y día 83 para salas finalizadas con retención de 90 días). |
| `locked_at`                 | `TIMESTAMPTZ`                   | `NULL`                                                                | Timestamp de bloqueo (`status = 'bloqueada'`).                                                                                                                                                                        |
| `finished_at`               | `TIMESTAMPTZ`                   | `NULL`                                                                | Timestamp de finalización (`status = 'finalizada'`, purga a los 90 días).                                                                                                                                             |

- **Restricciones de coherencia:**
  - `UNIQUE (id, host_user_id)` (soporte de integridad con anfitrión).
  - El anfitrión puede transferir el rol exclusivamente a otro participante activo `registered`; nunca a `guest` ni `managed`. La transferencia se ejecuta mediante RPC transaccional que actualiza `rooms.host_user_id` y los roles `room_participants` de forma atómica, conservando un único anfitrión activo. La operación genera `room_events` auditable.
  - `CHECK ((status IN ('bloqueada', 'finalizada') AND locked_at IS NOT NULL) OR (status IN ('abierta', 'pendiente_revision') AND locked_at IS NULL))` (si se bloquea queda `locked_at`; si vuelve a abrir se limpia).
  - `CHECK ((status = 'finalizada' AND finished_at IS NOT NULL) OR (status <> 'finalizada' AND finished_at IS NULL))`.
  - `CHECK (access_mode <> 'solo_invitacion' OR is_discoverable = false)`.
- **Índices:** `INDEX idx_rooms_host ON public.rooms (host_user_id)`, `INDEX idx_rooms_purge_finished ON public.rooms (finished_at) WHERE status = 'finalizada'`, `INDEX idx_rooms_purge_inactive ON public.rooms (last_activity_at) WHERE status <> 'finalizada'`.

#### `public.room_access_secrets`

| Campo                 | Tipo PostgreSQL | Restricciones                                               | Propósito                                                                                                               |
| --------------------- | --------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `room_id`             | `UUID`          | `PRIMARY KEY REFERENCES public.rooms(id) ON DELETE CASCADE` | Relación `1:0..1` aislada contra exposición RLS.                                                                        |
| `pin_hash`            | `TEXT`          | `NOT NULL`                                                  | Hash Argon2id/scrypt del PIN.                                                                                           |
| `failed_pin_attempts` | `INTEGER`       | `NOT NULL DEFAULT 0 CHECK (failed_pin_attempts >= 0)`       | Contador anti fuerza bruta.                                                                                             |
| `pin_locked_until`    | `TIMESTAMPTZ`   | `NULL`                                                      | Bloqueo temporal de 15 minutos al alcanzar 5 intentos fallidos; tras expirar, el contador se reinicia de forma atómica. |
| `pin_updated_at`      | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                    | Última actualización de PIN.                                                                                            |

#### `public.room_invitations`

| Campo                       | Tipo PostgreSQL | Restricciones                                            | Propósito                                      |
| --------------------------- | --------------- | -------------------------------------------------------- | ---------------------------------------------- |
| `id`                        | `UUID`          | `PRIMARY KEY DEFAULT gen_random_uuid()`                  | ID de invitación.                              |
| `room_id`                   | `UUID`          | `NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE` | Sala destino.                                  |
| `created_by_participant_id` | `UUID`          | `NOT NULL`                                               | Participante anfitrión emisor.                 |
| `token_hash`                | `TEXT`          | `NOT NULL UNIQUE`                                        | Hash SHA-256 de token >= 256 bits de entropía. |
| `max_uses`                  | `INTEGER`       | `NULL CHECK (max_uses IS NULL OR max_uses > 0)`          | Límite de usos opcional.                       |
| `uses_count`                | `INTEGER`       | `NOT NULL DEFAULT 0 CHECK (uses_count >= 0)`             | Usos consumidos.                               |
| `expires_at`                | `TIMESTAMPTZ`   | `NULL`                                                   | Expiración opcional.                           |
| `revoked_at`                | `TIMESTAMPTZ`   | `NULL`                                                   | Revocación por anfitrión.                      |
| `created_at`                | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                 | Creación.                                      |

- **Integridad compuesta:** `FOREIGN KEY (created_by_participant_id, room_id) REFERENCES public.room_participants(id, room_id) ON DELETE RESTRICT`, `CHECK (max_uses IS NULL OR uses_count <= max_uses)`.

#### `public.room_participants`

Incluye usuarios registrados (`registered`), invitados (`guest`) y participantes sin dispositivo administrados por el anfitrión (`managed`, Decisión 3.8).

| Campo                         | Tipo PostgreSQL              | Restricciones                                                       | Propósito                                                                |
| ----------------------------- | ---------------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `id`                          | `UUID`                       | `PRIMARY KEY DEFAULT gen_random_uuid()`                             | ID de participación en la sala.                                          |
| `room_id`                     | `UUID`                       | `NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE`            | Sala.                                                                    |
| `participant_kind`            | `participant_kind`           | `NOT NULL`                                                          | `'registered'`, `'guest'` o `'managed'`.                                 |
| `user_id`                     | `UUID`                       | `NULL REFERENCES public.users(id) ON DELETE RESTRICT`               | Relleno obligatorio y exclusivo si `'registered'`.                       |
| `guest_identity_id`           | `UUID`                       | `NULL REFERENCES public.guest_identities(id) ON DELETE RESTRICT`    | Relleno obligatorio y exclusivo si `'guest'`.                            |
| `role`                        | `participant_role`           | `NOT NULL DEFAULT 'participant'`                                    | `'host'` o `'participant'`.                                              |
| `status`                      | `participant_status`         | `NOT NULL DEFAULT 'active'`                                         | `'active'`, `'left'`, `'removed'`.                                       |
| `display_name`                | `TEXT`                       | `NOT NULL CHECK (char_length(trim(display_name)) BETWEEN 1 AND 80)` | Nombre mostrado en la sala (fuente segura sin exponer `users.email`).    |
| `short_name`                  | `TEXT`                       | `NOT NULL CHECK (char_length(trim(short_name)) BETWEEN 1 AND 24)`   | Nombre compacto para chips móviles.                                      |
| `color_token`                 | `participant_color_token`    | `NOT NULL`                                                          | Token de color asignado en la sala.                                      |
| `avatar_url`                  | `TEXT`                       | `NULL`                                                              | Avatar sin filtrar PII de cuenta.                                        |
| `ticket_participation_scope`  | `ticket_participation_scope` | `NOT NULL DEFAULT 'all_existing_and_future'`                        | Regla 8: alcance inicial o posterior en tickets.                         |
| `ticket_scope_effective_from` | `TIMESTAMPTZ`                | `NOT NULL DEFAULT now()`                                            | Marca temporal de entrada para alcance `'future_only'`.                  |
| `confirmation_status`         | `confirmation_status`        | `NOT NULL DEFAULT 'pending'`                                        | Confirmación de consumos completados.                                    |
| `confirmed_at`                | `TIMESTAMPTZ`                | `NULL`                                                              | Fecha de confirmación.                                                   |
| `left_handling_strategy`      | `left_handling_strategy`     | `NULL`                                                              | Decisión del anfitrión (Regla 9) cuando `status IN ('left', 'removed')`. |
| `joined_at`                   | `TIMESTAMPTZ`                | `NOT NULL DEFAULT now()`                                            | Incorporación.                                                           |
| `left_at`                     | `TIMESTAMPTZ`                | `NULL`                                                              | Salida/expulsión.                                                        |

- **Restricciones e integridad declarativa:**
  - `UNIQUE (id, room_id)` (clave padre obligatoria para todas las FKs compuestas dentro de la sala).
  - **Restricción ternaria de identidad y autoridad (Decisiones 3.6 y 3.8):**
    ```sql
    CHECK (
      (participant_kind = 'registered' AND user_id IS NOT NULL AND guest_identity_id IS NULL) OR
      (participant_kind = 'guest' AND user_id IS NULL AND guest_identity_id IS NOT NULL AND role = 'participant') OR
      (participant_kind = 'managed' AND user_id IS NULL AND guest_identity_id IS NULL AND role = 'participant')
    )
    ```
  - **Consistencia de salida y confirmación:**
    - `CHECK ((status = 'active' AND left_at IS NULL) OR (status IN ('left', 'removed') AND left_at IS NOT NULL))`
    - `CHECK ((status = 'active' AND left_handling_strategy IS NULL) OR (status IN ('left', 'removed') AND left_handling_strategy IS NOT NULL))`
    - `CHECK ((confirmation_status = 'confirmed' AND confirmed_at IS NOT NULL) OR (confirmation_status = 'pending' AND confirmed_at IS NULL))`
  - **Coherencia con `rooms.host_user_id`:** `UNIQUE INDEX uq_room_single_host ON public.room_participants (room_id) WHERE role = 'host' AND status = 'active'` + `CONSTRAINT TRIGGER ... DEFERRABLE INITIALLY DEFERRED` garantizando que el registro `'host'` activo en `room_participants` corresponde siempre a `rooms.host_user_id`.
- **Índices únicos y RLS:**
  - `UNIQUE INDEX uq_rp_room_user ON public.room_participants (room_id, user_id) WHERE user_id IS NOT NULL`
  - `UNIQUE INDEX uq_rp_room_guest ON public.room_participants (room_id, guest_identity_id) WHERE guest_identity_id IS NOT NULL`
  - `INDEX idx_rp_user_active ON public.room_participants (user_id, room_id) WHERE status = 'active' AND user_id IS NOT NULL`
  - `INDEX idx_rp_guest_active ON public.room_participants (guest_identity_id, room_id) WHERE status = 'active' AND guest_identity_id IS NOT NULL`

#### `public.room_identity_conflicts`

Registra colisiones detectadas cuando una identidad invitado se convierte en usuario Clerk que ya participaba en la misma sala y no pueden fusionarse automáticamente (Decisión 3.7). El anfitrión puede revisar y resolver el conflicto incluso si la sala está bloqueada o finalizada; en salas finalizadas la resolución es exclusivamente de identidad y auditoría, sin alterar consumos, asignaciones financieras, balances ni snapshots inmutables.

| Campo                        | Tipo PostgreSQL   | Restricciones                                                                                                                      | Propósito                                                             |
| ---------------------------- | ----------------- | ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `id`                         | `UUID`            | `PRIMARY KEY DEFAULT gen_random_uuid()`                                                                                            | ID del conflicto.                                                     |
| `room_id`                    | `UUID`            | `NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE`                                                                           | Sala donde ocurrió la colisión.                                       |
| `source_participant_id`      | `UUID`            | `NOT NULL`                                                                                                                         | Fila heredada del invitado.                                           |
| `target_participant_id`      | `UUID`            | `NOT NULL`                                                                                                                         | Fila existente del usuario registrado.                                |
| `resolved_by_participant_id` | `UUID`            | `NULL`                                                                                                                             | Anfitrión que resolvió el conflicto.                                  |
| `conflict_reason`            | `TEXT`            | `NOT NULL CHECK (conflict_reason IN ('room_immutable', 'eligibility_mismatch', 'manual_allocations_conflict', 'status_mismatch'))` | Motivo concreto que impidió fusión automática.                        |
| `status`                     | `conflict_status` | `NOT NULL DEFAULT 'pending_host_review'`                                                                                           | `'pending_host_review'`, `'merged'`, `'kept_separate'`, `'rejected'`. |
| `resolution_action`          | `TEXT`            | `NULL`                                                                                                                             | Descripción auditable de la resolución aplicada.                      |
| `conflict_details`           | `JSONB`           | `NOT NULL DEFAULT '{}'::jsonb`                                                                                                     | Detalle de ítems o asignaciones afectadas.                            |
| `created_at`                 | `TIMESTAMPTZ`     | `NOT NULL DEFAULT now()`                                                                                                           | Detección.                                                            |
| `resolved_at`                | `TIMESTAMPTZ`     | `NULL`                                                                                                                             | Resolución.                                                           |

- **Integridad compuesta entre sala:**
  - `FOREIGN KEY (source_participant_id, room_id) REFERENCES public.room_participants(id, room_id) ON DELETE CASCADE`
  - `FOREIGN KEY (target_participant_id, room_id) REFERENCES public.room_participants(id, room_id) ON DELETE CASCADE`
  - `FOREIGN KEY (resolved_by_participant_id, room_id) REFERENCES public.room_participants(id, room_id) ON DELETE SET NULL (resolved_by_participant_id)` _(Nota: o `ON DELETE RESTRICT` para mantener `room_id` siempre no nulo y consistente; se adopta `ON DELETE RESTRICT` en `resolved_by_participant_id`, ya que los participantes nunca se borran físicamente en vida de la sala)._
  - `CHECK (source_participant_id <> target_participant_id)`.

---

### 3.4 Tickets, Elegibilidad, OCR y Auditoría (`tickets`, `ticket_participants`, `ticket_ocr_extractions`, `ticket_revisions`)

#### `public.tickets`

| Campo                       | Tipo PostgreSQL | Restricciones                                                                                                             | Propósito                                                                          |
| --------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `id`                        | `UUID`          | `PRIMARY KEY DEFAULT gen_random_uuid()`                                                                                   | ID del ticket.                                                                     |
| `room_id`                   | `UUID`          | `NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE`                                                                  | Sala.                                                                              |
| `created_by_participant_id` | `UUID`          | `NOT NULL`                                                                                                                | Anfitrión creador.                                                                 |
| `title`                     | `TEXT`          | `NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 120)`                                                             | Nombre personalizado.                                                              |
| `merchant_name`             | `TEXT`          | `NULL`                                                                                                                    | Comercio.                                                                          |
| `ticket_date`               | `DATE`          | `NULL`                                                                                                                    | Fecha impresa.                                                                     |
| `status`                    | `ticket_status` | `NOT NULL DEFAULT 'active'`                                                                                               | `'draft'`, `'ocr_processing'`, `'active'`, `'ready'`, `'locked'`.                  |
| `photo_storage_path`        | `TEXT`          | `NULL`                                                                                                                    | Ruta en bucket privado `ticket-photos`.                                            |
| `photo_mime_type`           | `TEXT`          | `NULL CHECK (photo_mime_type IS NULL OR photo_mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf'))` | MIME permitido.                                                                    |
| `photo_size_bytes`          | `BIGINT`        | `NULL CHECK (photo_size_bytes IS NULL OR (photo_size_bytes > 0 AND photo_size_bytes <= 15728640))`                        | Tope 15 MiB.                                                                       |
| `photo_uploaded_at`         | `TIMESTAMPTZ`   | `NULL`                                                                                                                    | Subida original.                                                                   |
| `photo_expires_at`          | `TIMESTAMPTZ`   | `NULL`                                                                                                                    | `photo_uploaded_at + interval '30 days'` (Regla 16).                               |
| `photo_deleted_at`          | `TIMESTAMPTZ`   | `NULL`                                                                                                                    | Fecha efectiva de purga en Storage.                                                |
| `ocr_status`                | `ocr_status`    | `NOT NULL DEFAULT 'none'`                                                                                                 | Estado OCR/IA.                                                                     |
| `prices_include_vat`        | `BOOLEAN`       | `NOT NULL DEFAULT true`                                                                                                   | Indica si las líneas incluyen IVA (`true`) o si son base imponible neta (`false`). |
| `items_subtotal_cents`      | `BIGINT`        | `NOT NULL DEFAULT 0 CHECK (items_subtotal_cents >= 0)`                                                                    | Suma mantenida de `ticket_items.total_price_cents`.                                |
| `declared_total_cents`      | `BIGINT`        | `NULL CHECK (declared_total_cents IS NULL OR declared_total_cents >= 0)`                                                  | Total impreso detectado para validar descuadres.                                   |
| `created_at`                | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                                                                                  | Creación.                                                                          |
| `updated_at`                | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                                                                                  | Última edición.                                                                    |

- **Integridad compuesta:** `UNIQUE (id, room_id)`, `FOREIGN KEY (created_by_participant_id, room_id) REFERENCES public.room_participants(id, room_id) ON DELETE RESTRICT`, `CHECK ((photo_storage_path IS NULL) = (photo_uploaded_at IS NULL) OR photo_deleted_at IS NOT NULL)`.
- **Índices:** `INDEX idx_tickets_room_created ON public.tickets (room_id, created_at)`, `INDEX idx_tickets_photo_expiry ON public.tickets (photo_expires_at) WHERE photo_storage_path IS NOT NULL AND photo_deleted_at IS NULL`.

#### `public.ticket_participants`

| Campo              | Tipo PostgreSQL | Restricciones                                                                                                           | Propósito                                                     |
| ------------------ | --------------- | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| `id`               | `UUID`          | `PRIMARY KEY DEFAULT gen_random_uuid()`                                                                                 | PK.                                                           |
| `room_id`          | `UUID`          | `NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE`                                                                | Propagado para integridad compuesta y RLS sin join múltiple.  |
| `ticket_id`        | `UUID`          | `NOT NULL`                                                                                                              | Ticket.                                                       |
| `participant_id`   | `UUID`          | `NOT NULL`                                                                                                              | Participante de la misma sala.                                |
| `is_eligible`      | `BOOLEAN`       | `NOT NULL DEFAULT true`                                                                                                 | Habilitación de visualización, consumo y reparto de sobrante. |
| `inclusion_reason` | `TEXT`          | `NOT NULL DEFAULT 'initial_scope' CHECK (inclusion_reason IN ('initial_scope', 'future_ticket_auto', 'host_override'))` | Origen de la elegibilidad (Regla 8).                          |
| `created_at`       | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                                                                                | Alta.                                                         |

- **Integridad compuesta y unicidad:**
  - `UNIQUE (ticket_id, participant_id)`
  - `FOREIGN KEY (ticket_id, room_id) REFERENCES public.tickets(id, room_id) ON DELETE CASCADE`
  - `FOREIGN KEY (participant_id, room_id) REFERENCES public.room_participants(id, room_id) ON DELETE CASCADE`

#### `public.ticket_ocr_extractions`

| Campo                   | Tipo PostgreSQL | Restricciones                                                                                | Propósito                                  |
| ----------------------- | --------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `id`                    | `UUID`          | `PRIMARY KEY DEFAULT gen_random_uuid()`                                                      | ID de extracción.                          |
| `room_id`               | `UUID`          | `NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE`                                     | Propagado para FK compuesta y RLS directa. |
| `ticket_id`             | `UUID`          | `NOT NULL`                                                                                   | Ticket.                                    |
| `ocr_provider`          | `TEXT`          | `NOT NULL`                                                                                   | Proveedor OCR utilizado.                   |
| `ocr_raw_payload`       | `JSONB`         | `NULL`                                                                                       | Salida cruda del OCR.                      |
| `ai_model`              | `TEXT`          | `NULL`                                                                                       | Modelo DeepSeek empleado.                  |
| `ai_structured_payload` | `JSONB`         | `NULL`                                                                                       | Propuesta validable vía Zod.               |
| `confidence_score`      | `NUMERIC(5, 4)` | `NULL CHECK (confidence_score IS NULL OR (confidence_score >= 0 AND confidence_score <= 1))` | Confianza.                                 |
| `status`                | `ocr_status`    | `NOT NULL`                                                                                   | Estado de la ejecución.                    |
| `error_message`         | `TEXT`          | `NULL`                                                                                       | Error controlado.                          |
| `created_at`            | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                                                     | Fecha de ejecución.                        |

- **Integridad compuesta:** `FOREIGN KEY (ticket_id, room_id) REFERENCES public.tickets(id, room_id) ON DELETE CASCADE`.

#### `public.ticket_revisions`

| Campo                      | Tipo PostgreSQL | Restricciones                                            | Propósito                   |
| -------------------------- | --------------- | -------------------------------------------------------- | --------------------------- |
| `id`                       | `UUID`          | `PRIMARY KEY DEFAULT gen_random_uuid()`                  | ID de revisión.             |
| `room_id`                  | `UUID`          | `NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE` | Sala.                       |
| `ticket_id`                | `UUID`          | `NOT NULL`                                               | Ticket modificado.          |
| `edited_by_participant_id` | `UUID`          | `NOT NULL`                                               | Anfitrión autor del cambio. |
| `change_summary`           | `TEXT`          | `NOT NULL`                                               | Resumen del cambio.         |
| `before_snapshot`          | `JSONB`         | `NOT NULL`                                               | Estado previo.              |
| `after_snapshot`           | `JSONB`         | `NOT NULL`                                               | Estado posterior.           |
| `created_at`               | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                 | Timestamp.                  |

- **Integridad compuesta:** `FOREIGN KEY (ticket_id, room_id) REFERENCES public.tickets(id, room_id) ON DELETE CASCADE`, `FOREIGN KEY (edited_by_participant_id, room_id) REFERENCES public.room_participants(id, room_id) ON DELETE RESTRICT`.

---

### 3.5 Productos y Consumos Explícitos (`ticket_items`, `item_consumptions`)

#### `public.ticket_items`

Soporta productos por unidad, por peso/volumen, descuentos en línea y ofertas tipo `3x2` (Decisión 3.9).

| Campo                 | Tipo PostgreSQL | Restricciones                                                                         | Propósito                                                                 |
| --------------------- | --------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `id`                  | `UUID`          | `PRIMARY KEY DEFAULT gen_random_uuid()`                                               | ID del producto.                                                          |
| `room_id`             | `UUID`          | `NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE`                              | Propagado para FKs compuestas y RLS rápida.                               |
| `ticket_id`           | `UUID`          | `NOT NULL`                                                                            | Ticket padre.                                                             |
| `name`                | `TEXT`          | `NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 160)`                          | Nombre del producto.                                                      |
| `category`            | `TEXT`          | `NULL`                                                                                | Categoría opcional.                                                       |
| `note`                | `TEXT`          | `NULL CHECK (note IS NULL OR char_length(note) <= 300)`                               | Nota informativa.                                                         |
| `unit_price_cents`    | `BIGINT`        | `NOT NULL CHECK (unit_price_cents >= 0)`                                              | Precio unitario de referencia en céntimos.                                |
| `quantity`            | `NUMERIC(12,4)` | `NOT NULL CHECK (quantity > 0)`                                                       | Cantidad total comprada (`> 0`).                                          |
| `unit_of_measure`     | `TEXT`          | `NOT NULL DEFAULT 'unit' CHECK (char_length(trim(unit_of_measure)) BETWEEN 1 AND 24)` | Unidad (`unit`, `kg`, `g`, `l`, `portion`).                               |
| `gross_total_cents`   | `BIGINT`        | `NULL CHECK (gross_total_cents IS NULL OR gross_total_cents >= 0)`                    | Importe bruto antes de oferta de línea (opcional, trazabilidad en `3x2`). |
| `line_discount_cents` | `BIGINT`        | `NOT NULL DEFAULT 0 CHECK (line_discount_cents >= 0)`                                 | Descuento aplicado directamente sobre la línea de producto.               |
| `total_price_cents`   | `BIGINT`        | `NOT NULL CHECK (total_price_cents >= 0)`                                             | **Importe neto autoritativo de la línea** en céntimos para todo reparto.  |
| `promo_label`         | `TEXT`          | `NULL CHECK (promo_label IS NULL OR char_length(promo_label) <= 60)`                  | Etiqueta de oferta (`"3x2"`, `"2ª ud. -50%"`, `"Peso balanza"`).          |
| `display_order`       | `INTEGER`       | `NOT NULL DEFAULT 0 CHECK (display_order >= 0)`                                       | Orden del ticket.                                                         |
| `created_at`          | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                                              | Creación.                                                                 |
| `updated_at`          | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                                              | Última edición.                                                           |

- **Integridad compuesta y restricciones:**
  - `UNIQUE (id, room_id)` y `UNIQUE (id, ticket_id)`
  - `FOREIGN KEY (ticket_id, room_id) REFERENCES public.tickets(id, room_id) ON DELETE CASCADE`
  - `CHECK (gross_total_cents IS NULL OR total_price_cents = gross_total_cents - line_discount_cents)` (coherencia exacta si se registra importe bruto+descuento, sin restringir ofertas respecto a `unit_price_cents * quantity`).
- **Índices:** `INDEX idx_ticket_items_order ON public.ticket_items (ticket_id, display_order, id)`.

#### `public.item_consumptions`

Almacena únicamente los consumos **explícitamente asignados** (`self_assigned` o `host_assigned`). La cantidad restante no asignada (`quantity - SUM(item_consumptions.quantity)`) se distribuye automáticamente en el cálculo de balance sin crear filas duplicadas (Decisión 3.2).

| Campo                       | Tipo PostgreSQL      | Restricciones                                            | Propósito                                                                |
| --------------------------- | -------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------ |
| `id`                        | `UUID`               | `PRIMARY KEY DEFAULT gen_random_uuid()`                  | ID de consumo.                                                           |
| `room_id`                   | `UUID`               | `NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE` | Sala (para FKs compuestas y filtro RLS/Realtime).                        |
| `ticket_id`                 | `UUID`               | `NOT NULL`                                               | Ticket (para FK compuesta contra elegibilidad en `ticket_participants`). |
| `ticket_item_id`            | `UUID`               | `NOT NULL`                                               | Producto consumido.                                                      |
| `participant_id`            | `UUID`               | `NOT NULL`                                               | Participante consumidor.                                                 |
| `updated_by_participant_id` | `UUID`               | `NOT NULL`                                               | Participante o anfitrión que realizó el cambio.                          |
| `quantity`                  | `NUMERIC(12, 4)`     | `NOT NULL CHECK (quantity > 0)`                          | Cantidad asignada explícitamente (`> 0`).                                |
| `assignment_source`         | `consumption_source` | `NOT NULL DEFAULT 'self_assigned'`                       | `'self_assigned'` o `'host_assigned'`.                                   |
| `allocation_status`         | `consumption_status` | `NOT NULL DEFAULT 'active'`                              | `'active'` o `'frozen'` (si salió conservando consumo por Regla 9).      |
| `created_at`                | `TIMESTAMPTZ`        | `NOT NULL DEFAULT now()`                                 | Alta.                                                                    |
| `updated_at`                | `TIMESTAMPTZ`        | `NOT NULL DEFAULT now()`                                 | Último ajuste.                                                           |

- **Integridad compuesta y unicidad:**
  - `UNIQUE (ticket_item_id, participant_id)`
  - `FOREIGN KEY (ticket_item_id, room_id) REFERENCES public.ticket_items(id, room_id) ON DELETE CASCADE`
  - `FOREIGN KEY (ticket_item_id, ticket_id) REFERENCES public.ticket_items(id, ticket_id) ON DELETE CASCADE`
  - `FOREIGN KEY (participant_id, room_id) REFERENCES public.room_participants(id, room_id) ON DELETE RESTRICT`
  - `FOREIGN KEY (updated_by_participant_id, room_id) REFERENCES public.room_participants(id, room_id) ON DELETE RESTRICT`
  - `FOREIGN KEY (ticket_id, participant_id) REFERENCES public.ticket_participants(ticket_id, participant_id) ON DELETE RESTRICT` (imposible registrar un consumo sobre un ticket donde el participante no esté vinculado como elegible).
- **Índices:** `INDEX idx_consumptions_item ON public.item_consumptions (ticket_item_id)`, `INDEX idx_consumptions_participant ON public.item_consumptions (participant_id)`.

---

### 3.6 Gastos Manuales y Conceptos Adicionales (`manual_expenses`, `manual_expense_allocations`, `additional_concepts`, `additional_concept_allocations`)

#### `public.manual_expenses`

| Campo                       | Tipo PostgreSQL | Restricciones                                                   | Propósito                                         |
| --------------------------- | --------------- | --------------------------------------------------------------- | ------------------------------------------------- |
| `id`                        | `UUID`          | `PRIMARY KEY DEFAULT gen_random_uuid()`                         | ID del gasto manual.                              |
| `room_id`                   | `UUID`          | `NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE`        | Sala.                                             |
| `ticket_id`                 | `UUID`          | `NULL`                                                          | Ticket opcional (`NULL` = gasto general de sala). |
| `created_by_participant_id` | `UUID`          | `NOT NULL`                                                      | Anfitrión creador (Regla 10).                     |
| `concept`                   | `TEXT`          | `NOT NULL CHECK (char_length(trim(concept)) BETWEEN 1 AND 160)` | Descripción.                                      |
| `amount_cents`              | `BIGINT`        | `NOT NULL CHECK (amount_cents > 0)`                             | Importe total en céntimos.                        |
| `expense_date`              | `DATE`          | `NULL`                                                          | Fecha opcional.                                   |
| `created_at`                | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                        | Creación.                                         |
| `updated_at`                | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                        | Edición.                                          |

- **Integridad compuesta (`MATCH SIMPLE`):**
  - `UNIQUE (id, room_id)`
  - `FOREIGN KEY (ticket_id, room_id) REFERENCES public.tickets(id, room_id) ON DELETE CASCADE` (bajo `MATCH SIMPLE` estándar en PostgreSQL: permite `ticket_id IS NULL`, y cuando no es nulo exige que pertenezca exactamente al mismo `room_id`).
  - `FOREIGN KEY (created_by_participant_id, room_id) REFERENCES public.room_participants(id, room_id) ON DELETE RESTRICT`.

#### `public.manual_expense_allocations`

| Campo               | Tipo PostgreSQL | Restricciones                                            | Propósito                       |
| ------------------- | --------------- | -------------------------------------------------------- | ------------------------------- |
| `id`                | `UUID`          | `PRIMARY KEY DEFAULT gen_random_uuid()`                  | PK.                             |
| `room_id`           | `UUID`          | `NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE` | Sala para FK compuesta.         |
| `manual_expense_id` | `UUID`          | `NOT NULL`                                               | Gasto manual padre.             |
| `participant_id`    | `UUID`          | `NOT NULL`                                               | Participante asignado.          |
| `amount_cents`      | `BIGINT`        | `NOT NULL CHECK (amount_cents >= 0)`                     | Importe individual en céntimos. |
| `created_at`        | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                 | Creación.                       |
| `updated_at`        | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                 | Edición.                        |

- **Integridad compuesta y balanceo exacto:**
  - `UNIQUE (manual_expense_id, participant_id)`
  - `FOREIGN KEY (manual_expense_id, room_id) REFERENCES public.manual_expenses(id, room_id) ON DELETE CASCADE`
  - `FOREIGN KEY (participant_id, room_id) REFERENCES public.room_participants(id, room_id) ON DELETE RESTRICT`
  - `CONSTRAINT TRIGGER trg_check_manual_expense_sum AFTER INSERT OR UPDATE OR DELETE ON public.manual_expense_allocations DEFERRABLE INITIALLY DEFERRED` garantizando al hacer `COMMIT` que `SUM(amount_cents) = manual_expenses.amount_cents`.

#### `public.additional_concepts`

Admite tanto conceptos vinculados a un ticket (`ticket_id IS NOT NULL`) como conceptos globales de toda la sala (`ticket_id IS NULL`) (Decisión 3.9).

| Campo                       | Tipo PostgreSQL               | Restricciones                                                                                  | Propósito                                                                   |
| --------------------------- | ----------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `id`                        | `UUID`                        | `PRIMARY KEY DEFAULT gen_random_uuid()`                                                        | ID del concepto adicional.                                                  |
| `room_id`                   | `UUID`                        | `NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE`                                       | Sala.                                                                       |
| `ticket_id`                 | `UUID`                        | `NULL`                                                                                         | Ticket concreto o `NULL` si es concepto global de sala.                     |
| `created_by_participant_id` | `UUID`                        | `NOT NULL`                                                                                     | Anfitrión creador.                                                          |
| `concept_type`              | `concept_type`                | `NOT NULL`                                                                                     | `'tax'`, `'discount'`, `'tip'`, `'other'`.                                  |
| `label`                     | `TEXT`                        | `NOT NULL CHECK (char_length(trim(label)) BETWEEN 1 AND 120)`                                  | Etiqueta visible.                                                           |
| `input_mode`                | `concept_input_mode`          | `NOT NULL DEFAULT 'fixed_amount'`                                                              | `'fixed_amount'` o `'percentage'`.                                          |
| `percentage_value`          | `NUMERIC(7, 4)`               | `NULL CHECK (percentage_value IS NULL OR (percentage_value >= 0 AND percentage_value <= 100))` | Porcentaje (Regla 12).                                                      |
| `amount_cents`              | `BIGINT`                      | `NOT NULL CHECK (amount_cents >= 0)`                                                           | Importe fijo en céntimos (o importe calculado resultante si es porcentual). |
| `distribution_method`       | `concept_distribution_method` | `NOT NULL DEFAULT 'proportional'`                                                              | `'proportional'`, `'equal'`, `'manual'`.                                    |
| `created_at`                | `TIMESTAMPTZ`                 | `NOT NULL DEFAULT now()`                                                                       | Creación.                                                                   |
| `updated_at`                | `TIMESTAMPTZ`                 | `NOT NULL DEFAULT now()`                                                                       | Modificación.                                                               |

- **Integridad compuesta (`MATCH SIMPLE`):**
  - `UNIQUE (id, room_id)`
  - `FOREIGN KEY (ticket_id, room_id) REFERENCES public.tickets(id, room_id) ON DELETE CASCADE`
  - `FOREIGN KEY (created_by_participant_id, room_id) REFERENCES public.room_participants(id, room_id) ON DELETE RESTRICT`
  - `CHECK ((input_mode = 'fixed_amount' AND percentage_value IS NULL) OR (input_mode = 'percentage' AND percentage_value IS NOT NULL))`.

#### `public.additional_concept_allocations`

Fuente obligatoria cuando `distribution_method = 'manual'`.

| Campo                   | Tipo PostgreSQL | Restricciones                                                       | Propósito                                     |
| ----------------------- | --------------- | ------------------------------------------------------------------- | --------------------------------------------- |
| `id`                    | `UUID`          | `PRIMARY KEY DEFAULT gen_random_uuid()`                             | PK.                                           |
| `room_id`               | `UUID`          | `NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE`            | Sala para FK compuesta.                       |
| `additional_concept_id` | `UUID`          | `NOT NULL`                                                          | Concepto padre.                               |
| `participant_id`        | `UUID`          | `NOT NULL`                                                          | Participante asignado.                        |
| `base_amount_cents`     | `BIGINT`        | `NOT NULL CHECK (base_amount_cents >= 0)`                           | Importe base truncado.                        |
| `cent_adjustment_cents` | `INTEGER`       | `NOT NULL DEFAULT 0 CHECK (cent_adjustment_cents BETWEEN -1 AND 1)` | Delta de redondeo (+1 o 0; signo en balance). |
| `final_allocated_cents` | `BIGINT`        | `NOT NULL CHECK (final_allocated_cents >= 0)`                       | `base_amount_cents + cent_adjustment_cents`.  |
| `is_manual_override`    | `BOOLEAN`       | `NOT NULL DEFAULT false`                                            | Marca si fue entrada manual explícita.        |
| `updated_at`            | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                            | Último ajuste.                                |

- **Integridad compuesta y balanceo exacto:**
  - `UNIQUE (additional_concept_id, participant_id)`
  - `FOREIGN KEY (additional_concept_id, room_id) REFERENCES public.additional_concepts(id, room_id) ON DELETE CASCADE`
  - `FOREIGN KEY (participant_id, room_id) REFERENCES public.room_participants(id, room_id) ON DELETE RESTRICT`
  - `CHECK (final_allocated_cents = base_amount_cents + cent_adjustment_cents)`
  - Trigger `DEFERRABLE INITIALLY DEFERRED` garantizando que cuando `distribution_method = 'manual'`, `SUM(final_allocated_cents) = additional_concepts.amount_cents`.

---

### 3.7 Snapshots Inmutables de Balance al Finalizar (`room_balance_snapshots`, `participant_balance_snapshots`)

Materializados atómicamente en la transacción que pasa una sala a `status = 'finalizada'` (Decisión 3.3).

#### `public.room_balance_snapshots`

| Campo                         | Tipo PostgreSQL | Restricciones                                                   | Propósito                                                       |
| ----------------------------- | --------------- | --------------------------------------------------------------- | --------------------------------------------------------------- |
| `id`                          | `UUID`          | `PRIMARY KEY DEFAULT gen_random_uuid()`                         | ID del snapshot.                                                |
| `room_id`                     | `UUID`          | `NOT NULL UNIQUE REFERENCES public.rooms(id) ON DELETE CASCADE` | Relación `1:0..1` con la sala finalizada.                       |
| `finalized_by_participant_id` | `UUID`          | `NOT NULL`                                                      | Anfitrión que cerró la sala.                                    |
| `currency`                    | `CHAR(3)`       | `NOT NULL CHECK (currency ~ '^[A-Z]{3}$')`                      | Divisa congelada de la sala.                                    |
| `room_grand_total_cents`      | `BIGINT`        | `NOT NULL CHECK (room_grand_total_cents >= 0)`                  | Suma exacta asumida entre todos los participantes.              |
| `items_total_cents`           | `BIGINT`        | `NOT NULL CHECK (items_total_cents >= 0)`                       | Total neto de productos de todos los tickets.                   |
| `manual_expenses_total_cents` | `BIGINT`        | `NOT NULL CHECK (manual_expenses_total_cents >= 0)`             | Total de gastos manuales.                                       |
| `taxes_total_cents`           | `BIGINT`        | `NOT NULL CHECK (taxes_total_cents >= 0)`                       | Total de impuestos.                                             |
| `tips_total_cents`            | `BIGINT`        | `NOT NULL CHECK (tips_total_cents >= 0)`                        | Total de propinas.                                              |
| `others_total_cents`          | `BIGINT`        | `NOT NULL CHECK (others_total_cents >= 0)`                      | Otros conceptos adicionales positivos.                          |
| `discounts_total_cents`       | `BIGINT`        | `NOT NULL CHECK (discounts_total_cents >= 0)`                   | Total de descuentos aplicados (en positivo; restan al balance). |
| `snapshot_version`            | `INTEGER`       | `NOT NULL DEFAULT 1`                                            | Versión del algoritmo de cálculo registrado.                    |
| `created_at`                  | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                        | Timestamp inmutable del cierre.                                 |

- **Integridad compuesta:** `UNIQUE (id, room_id)`, `FOREIGN KEY (finalized_by_participant_id, room_id) REFERENCES public.room_participants(id, room_id) ON DELETE RESTRICT`, `CHECK (room_grand_total_cents = items_total_cents + manual_expenses_total_cents + taxes_total_cents + tips_total_cents + others_total_cents - discounts_total_cents)`.

#### `public.participant_balance_snapshots`

| Campo                        | Tipo PostgreSQL           | Restricciones                                            | Propósito                                                                 |
| ---------------------------- | ------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------- |
| `id`                         | `UUID`                    | `PRIMARY KEY DEFAULT gen_random_uuid()`                  | PK.                                                                       |
| `snapshot_id`                | `UUID`                    | `NOT NULL`                                               | Snapshot padre.                                                           |
| `room_id`                    | `UUID`                    | `NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE` | Sala para FK compuesta y RLS.                                             |
| `participant_id`             | `UUID`                    | `NOT NULL`                                               | Participante evaluado.                                                    |
| `participant_name_snapshot`  | `TEXT`                    | `NOT NULL`                                               | Nombre congelado al cerrar.                                               |
| `participant_color_snapshot` | `participant_color_token` | `NOT NULL`                                               | Color congelado al cerrar.                                                |
| `explicit_items_cents`       | `BIGINT`                  | `NOT NULL CHECK (explicit_items_cents >= 0)`             | Parte de productos asignados explícitamente.                              |
| `leftover_items_cents`       | `BIGINT`                  | `NOT NULL CHECK (leftover_items_cents >= 0)`             | Parte de sobrantes distribuidos automáticamente (Regla 7).                |
| `manual_expenses_cents`      | `BIGINT`                  | `NOT NULL CHECK (manual_expenses_cents >= 0)`            | Gastos manuales asignados.                                                |
| `taxes_cents`                | `BIGINT`                  | `NOT NULL CHECK (taxes_cents >= 0)`                      | Impuestos prorrateados/asignados (incluye su delta de céntimos).          |
| `tips_cents`                 | `BIGINT`                  | `NOT NULL CHECK (tips_cents >= 0)`                       | Propinas (incluye su delta de céntimos).                                  |
| `others_cents`               | `BIGINT`                  | `NOT NULL CHECK (others_cents >= 0)`                     | Otros conceptos (incluye su delta de céntimos).                           |
| `discounts_cents`            | `BIGINT`                  | `NOT NULL CHECK (discounts_cents >= 0)`                  | Descuentos restados (en positivo).                                        |
| `cent_adjustment_cents`      | `INTEGER`                 | `NOT NULL DEFAULT 0`                                     | Ajuste neto informativo de céntimos aplicado en el redondeo del cierre.   |
| `total_due_cents`            | `BIGINT`                  | `NOT NULL CHECK (total_due_cents >= 0)`                  | Importe final correspondiente a este participante al cierre.              |
| `breakdown_payload`          | `JSONB`                   | `NOT NULL`                                               | Desglose estructurado por ticket y producto para consulta histórica O(1). |
| `created_at`                 | `TIMESTAMPTZ`             | `NOT NULL DEFAULT now()`                                 | Timestamp inmutable.                                                      |

- **Integridad compuesta:**
  - `UNIQUE (snapshot_id, participant_id)`
  - `FOREIGN KEY (snapshot_id, room_id) REFERENCES public.room_balance_snapshots(id, room_id) ON DELETE CASCADE`
  - `FOREIGN KEY (participant_id, room_id) REFERENCES public.room_participants(id, room_id) ON DELETE RESTRICT`
  - `CHECK (total_due_cents = GREATEST(0, explicit_items_cents + leftover_items_cents + manual_expenses_cents + taxes_cents + tips_cents + others_cents - discounts_cents))`.

---

### 3.8 Historial, Notificaciones y Cola de Storage (`room_events`, `notifications`, `storage_deletion_queue`)

#### `public.room_events`

| Campo                  | Tipo PostgreSQL | Restricciones                                                | Propósito                                         |
| ---------------------- | --------------- | ------------------------------------------------------------ | ------------------------------------------------- |
| `id`                   | `UUID`          | `PRIMARY KEY DEFAULT gen_random_uuid()`                      | PK.                                               |
| `room_id`              | `UUID`          | `NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE`     | Sala.                                             |
| `actor_participant_id` | `UUID`          | `NULL`                                                       | Participante actor (`NULL` si evento de sistema). |
| `actor_type`           | `TEXT`          | `NOT NULL CHECK (actor_type IN ('user', 'guest', 'system'))` | Naturaleza del actor.                             |
| `event_type`           | `TEXT`          | `NOT NULL`                                                   | Tipo de evento auditable.                         |
| `entity_type`          | `TEXT`          | `NOT NULL`                                                   | Entidad afectada.                                 |
| `entity_id`            | `UUID`          | `NULL`                                                       | ID afectado.                                      |
| `payload`              | `JSONB`         | `NOT NULL DEFAULT '{}'::jsonb`                               | Metadatos mínimos no sensibles.                   |
| `created_at`           | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                     | Timestamp.                                        |

- **Integridad compuesta:** `FOREIGN KEY (actor_participant_id, room_id) REFERENCES public.room_participants(id, room_id) ON DELETE RESTRICT` (`MATCH SIMPLE`).
- **Índice:** `INDEX idx_room_events_room_time ON public.room_events (room_id, created_at DESC)`.

#### `public.notifications`

| Campo                | Tipo PostgreSQL | Restricciones                                                            | Propósito                                            |
| -------------------- | --------------- | ------------------------------------------------------------------------ | ---------------------------------------------------- |
| `id`                 | `UUID`          | `PRIMARY KEY DEFAULT gen_random_uuid()`                                  | PK.                                                  |
| `recipient_user_id`  | `UUID`          | `NULL REFERENCES public.users(id) ON DELETE CASCADE`                     | Destinatario registrado.                             |
| `recipient_guest_id` | `UUID`          | `NULL REFERENCES public.guest_identities(id) ON DELETE CASCADE`          | Destinatario invitado.                               |
| `room_id`            | `UUID`          | `NULL REFERENCES public.rooms(id) ON DELETE SET NULL`                    | Sala origen (`SET NULL` tras purga 30/90d).          |
| `event_id`           | `UUID`          | `NULL REFERENCES public.room_events(id) ON DELETE SET NULL`              | Evento origen.                                       |
| `notification_type`  | `TEXT`          | `NOT NULL`                                                               | Categoría de aviso.                                  |
| `title`              | `TEXT`          | `NOT NULL`                                                               | Título.                                              |
| `body`               | `TEXT`          | `NOT NULL`                                                               | Descripción.                                         |
| `action_path`        | `TEXT`          | `NULL CHECK (action_path IS NULL OR action_path ~ '^/[A-Za-z0-9_/-]*$')` | Ruta interna relativa validada (anti-open-redirect). |
| `read_at`            | `TIMESTAMPTZ`   | `NULL`                                                                   | Fecha de lectura.                                    |
| `created_at`         | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                                 | Emisión.                                             |

- **Restricciones:** `CHECK (num_nonnulls(recipient_user_id, recipient_guest_id) = 1)`.

#### `public.storage_deletion_queue`

| Campo           | Tipo PostgreSQL | Restricciones                                                                                                                | Propósito                            |
| --------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `id`            | `UUID`          | `PRIMARY KEY DEFAULT gen_random_uuid()`                                                                                      | PK.                                  |
| `bucket_id`     | `TEXT`          | `NOT NULL DEFAULT 'ticket-photos'`                                                                                           | Bucket privado objetivo.             |
| `object_path`   | `TEXT`          | `NOT NULL`                                                                                                                   | Ruta relativa en Storage.            |
| `reason`        | `TEXT`          | `NOT NULL CHECK (reason IN ('photo_30d_ttl', 'room_90d_finished', 'room_30d_inactive', 'ticket_deleted', 'photo_replaced'))` | Motivo de eliminación.               |
| `scheduled_for` | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                                                                                     | Momento habilitado de borrado.       |
| `attempts`      | `INTEGER`       | `NOT NULL DEFAULT 0`                                                                                                         | Reintentos ante error API.           |
| `last_error`    | `TEXT`          | `NULL`                                                                                                                       | Diagnóstico controlado.              |
| `processed_at`  | `TIMESTAMPTZ`   | `NULL`                                                                                                                       | Confirmación Storage API `remove()`. |
| `created_at`    | `TIMESTAMPTZ`   | `NOT NULL DEFAULT now()`                                                                                                     | Encolado.                            |

---

## 4. Resolución Definitiva de las 10 Decisiones Arquitectónicas

### 4.1 Autenticación de invitados (`Clerk` + `Supabase Anonymous Auth`)

Se adopta la arquitectura híbrida oficial **Clerk Third-Party Auth + Supabase Anonymous Sign-Ins**:

1. **Identificación:** cada invitado se representa en `public.guest_identities` (`id`, `supabase_auth_user_id`, `display_name`, `short_name`, `avatar_color`) y en `public.room_participants` con `participant_kind = 'guest'` (`role = 'participant'`).
2. **Autenticación:**
   - El servidor Next.js valida primero que `rooms.registration_requirement = 'opcional'` y verifica el requisito de entrada de la sala (`abierta`, `pin_hash` en `room_access_secrets` o `token_hash` en `room_invitations`).
   - Superado ese control, el cliente inicia sesión anónima en Supabase (`supabase.auth.signInAnonymously()` protegida con Cloudflare Turnstile / hCaptcha y rate-limit de 30 req/h por IP), recibiendo un JWT firmado por Supabase Auth con `role = 'authenticated'`, `sub = <auth.users.id>` e **`"is_anonymous": true`**.
   - Acto seguido, una Server Action / RPC autorizada crea la fila `guest_identities`, vincula `supabase_auth_user_id`, registra `room_participants` y emite cookie `httpOnly; Secure; SameSite=Lax` con token aleatorio cuyo hash SHA-256 vive en `guest_sessions.session_token_hash`.
3. **Mantenimiento de sesión:** el JWT anónimo se refresca automáticamente mediante Supabase Auth; operaciones críticas de servidor (recuperación, conversión a usuario Clerk) validan adicionalmente la cookie `httpOnly` frente a `guest_sessions` (TTL de 30 días renovables).
4. **Acceso a Realtime:** el cliente del invitado entrega su JWT anónimo a `accessToken` / `supabase.realtime.setAuth(token)`. Las políticas RLS sobre `realtime.messages` autorizan exclusivamente los canales privados de las salas/tickets donde el invitado consta en `room_participants` y `ticket_participants`.
5. **Protección del acceso a salas:** un usuario anónimo recién creado en `auth.users` posee **cero permisos de lectura o escritura** sobre salas existentes: no puede crear salas, ni listar salas, ni insertar filas directamente en `room_participants`; el único camino de alta es la RPC/acción de unión tras validar PIN o invitación.
6. **Conversión a usuario registrado:** detallada en la sección 4.7 (`convert_guest_to_user`).
7. **Recuperación de sesión perdida:** al crear la identidad invitado, el usuario puede guardar un **enlace/código de recuperación de alta entropía** (`guest_sessions.recovery_token_hash`). Si borra cookies o cambia de dispositivo, presenta ese código al endpoint de recuperación (limitado por rate-limit + CAPTCHA), que rota `recovery_token_hash`, revoca la sesión anterior, vincula el nuevo `supabase_auth_user_id` anónimo a la misma `guest_identities` y emite nueva cookie `httpOnly`.
8. **Prevención de suplantación:**
   - Los helpers RLS comprueban **tanto el emisor `iss` como `is_anonymous` y el formato de `sub`**: los tokens de Clerk nunca satisfacen `is_guest()` y los tokens anónimos de Supabase nunca satisfacen `is_registered_user()`.
   - `guest_sessions` tiene `SELECT` denegado vía RLS (`false`).
   - Un cron periódico purga cuentas anónimas huérfanas en `auth.users` (`is_anonymous = true` > 30 días sin actividad en `guest_identities` / `room_participants`).

- **Análisis crítico frente a BFF puro:** la opción BFF pura (solo cookies `httpOnly` + `service_role` en Server Actions) evitaría cuentas anónimas en `auth.users` y doble emisor JWT, pero obligaría a construir un proxy WebSocket propio en Next.js para Realtime privado y aumentaría el uso de `service_role`. La arquitectura híbrida mantiene **una única frontera RLS en PostgreSQL** para usuarios Clerk, invitados y Realtime, acotando la complejidad al helper verificador de `iss` y la limpieza de `auth.users` anónimos.

### 4.2 Distribución automática de cantidades sobrantes (Regla 7)

La regla definitiva elimina toda selección manual ordinaria de destinatarios:

1. **Separación en BD (cero duplicidad):** `item_consumptions` almacena **únicamente** cantidades explícitamente asignadas (`assignment_source IN ('self_assigned', 'host_assigned')`). Nunca se escriben filas sintéticas de sobrante mientras la sala está viva, eliminando el riesgo de sumar dos veces explícitos + sobrantes cuando cambia una asignación.
2. **Cálculo del sobrante:** para cada línea `ticket_items`:
   - $\text{assigned\_qty} = \sum \text{item\_consumptions.quantity}$ (`status IN ('active', 'frozen')`). Gracias a la Regla 6, $\text{assigned\_qty} \le \text{ticket\_items.quantity}$ siempre.
   - $\text{leftover\_qty} = \text{ticket\_items.quantity} - \text{assigned\_qty}$.
   - Si el producto está parcialmente asignado, **solo se distribuye $\text{leftover\_qty}$**. Quien consumió explícitamente $q_i$ paga su $q_i$ más su fracción igualitaria del sobrante $\frac{\text{leftover\_qty}}{N}$, sin contar nunca dos veces la porción explícita, cumpliéndose idénticamente $\sum q_i + \sum \text{leftover}_j = \text{ticket\_items.quantity}$.
3. **Quién participa en el reparto del sobrante:** todos los participantes con `room_participants.status = 'active'` y `ticket_participants.is_eligible = true` para ese `ticket_id` (incluidos `registered`, `guest` y `managed`). Si $N = 0$ (p. ej. sala temporalmente sin elegibles activos), el sobrante queda marcado como `unassigned_cents` en la vista previa y no permite finalizar la sala hasta asignar o tener al menos al anfitrión elegible.
4. **Si un participante abandona la sala (Regla 9):**
   - Su fila pasa a `status IN ('left', 'removed')` y `left_handling_strategy` registra la orden del anfitrión:
     - `'keep_consumptions'`: sus consumos explícitos previos pasan a `allocation_status = 'frozen'` (sigue asumiendo lo ya marcado, pero deja de recibir nuevos sobrantes al no ser `'active'`).
     - `'release_consumptions'`: se eliminan sus consumos explícitos (`item_consumptions`), devolviendo esas unidades al conjunto `leftover_qty` del ítem para repartirse automáticamente entre los elegibles activos restantes. Las filas de `manual_expense_allocations` permanecen intactas: liberar consumos de productos nunca elimina ni recalcula gastos manuales previamente asignados.
     - `'redistribute_remaining'`: equivalente operativo a liberar sus consumos pendientes/activos hacia `leftover_qty` (o reasignación transaccional por el anfitrión en caso de fracciones concretas).
   - Al no estar `'active'`, ningún participante saliente absorbe nuevo sobrante automático.
5. **Céntimos sobrantes (exactitud al céntimo):**
   - Primero se asigna el importe entero correspondiente a la suma explícita: `explicit_pool_cents = floor(assigned_qty / total_qty * total_price_cents)` (o exacto con aritmética racional entera `BigInt`), repartido por Hamilton entre los consumidores explícitos.
   - El importe remanente exacto del producto es **`leftover_pool_cents = total_price_cents - explicit_pool_cents`**, repartido a partes iguales entre los $N$ elegibles activos aplicando nuevamente el **método del resto mayor (Hamilton)** con desempate determinista `(residuo_racional DESC, participant_id ASC)`. Así se garantiza algebraicamente que $\sum \text{participantes} = \text{total\_price\_cents}$ sin pérdida ni creación de céntimos.

### 4.3 Persistencia de balances y cierre transaccional (Regla 13)

1. **Mientras la sala está en `'abierta'`, `'pendiente_revision'` o `'bloqueada'`:** el balance se calcula dinámicamente bajo demanda desde las tablas vivas mediante la función pura de `features/balances/` (y consultable en servidor para verificación), reflejando al instante consumos, cambios de elegibilidad, sobrantes y conceptos.
2. **Al pasar a `'finalizada'` (generación del snapshot):** una única RPC atómica `finalize_room(p_room_id)`:
   - Bloquea `public.rooms` con `SELECT ... FOR UPDATE`, verifica `is_room_host(p_room_id)` y estado válido (`<> 'finalizada'`).
   - Verifica que no existan conflictos pendientes en `room_identity_conflicts (status = 'pending_host_review')` ni tickets en `ocr_processing`.
   - Ejecuta el cálculo completo (explícitos + sobrantes automáticos + gastos manuales + conceptos por ticket + conceptos globales + ajustes de céntimos) y verifica que la suma de `participant_balance_snapshots.total_due_cents` iguala exactamente `room_balance_snapshots.room_grand_total_cents`.
   - Inserta `room_balance_snapshots` y `participant_balance_snapshots`, actualiza `rooms.status = 'finalizada'`, `locked_at = COALESCE(locked_at, now())`, `finished_at = now()`, incrementa `user_statistics` / `user_currency_statistics` para los participantes `'registered'`, registra `room_events` y emite Broadcast.
3. **Si falla el proceso de cierre:** PostgreSQL ejecuta `ROLLBACK` completo de la transacción. La sala conserva su estado previo sin snapshots parciales ni estadísticas duplicadas, y el cliente recibe error controlado `ActionResult`.
4. **Consulta histórica:** durante los 90 días previos a la purga, las pantallas de sala finalizada y balance consultan directamente `room_balance_snapshots` y `participant_balance_snapshots` en tiempo `O(1)` sin recalcular sobre ítems.

### 4.4 Estadísticas históricas sin datos personales (Decisión 3.4)

- `public.user_statistics` y `public.user_currency_statistics` se actualizan de manera agregada e idempotente (`rooms_hosted_count`, `rooms_participated_count`, `rooms_finalized_count`, `tickets_shared_count`, y `cumulative_consumed_cents` separado por `currency`).
- Cuando los trabajos cron purgan una sala finalizada a los 90 días o inactiva a los 30 días, la eliminación en cascada borra `rooms`, `tickets`, `ticket_items`, `room_participants`, `room_balance_snapshots` y `room_events`, **sin tocar `user_statistics` ni `user_currency_statistics`**, conservando exclusivamente métricas numéricas agregadas libres de detalles de tickets o terceros.

### 4.5 Política de retención de salas bloqueadas (Decisión 3.5)

- Una sala en estado `'bloqueada'` es inmutable (Regla 15), pero **aún no está finalizada** (aplica la Regla 18 de 30 días sin actividad).
- **Ciclo completo definido:**
  1. Al bloquear (`status = 'bloqueada'`), se sella `locked_at = now()` y `last_activity_at = now()`. Solo acciones de ciclo de vida del anfitrión (`desbloquear` -> `'abierta'`/`'pendiente_revision'`, o `finalizar` -> `'finalizada'`) actualizan `last_activity_at` cuando está bloqueada (las meras lecturas de balance no retrasan indefinidamente la caducidad).
  2. **Aviso al anfitrión:** un job diario comprueba salas no finalizadas (`status <> 'finalizada'`) entre 23 y 29 días sin actividad donde `retention_warning_sent_at IS NULL`, inserta una notificación en `public.notifications` dirigida exclusivamente al `host_user_id` (si `user_preferences.notify_retention_warnings = true`) y marca `retention_warning_sent_at = now()`.
  3. Si el anfitrión finaliza la sala antes del día 30, pasa a `'finalizada'` con su snapshot inmutable y entra en retención de **90 días** (Regla 17).
  4. Si transcurren **30 días sin actividad**, el cron borra las fotografías de Storage vía API (`remove()`) y elimina la sala y todas sus hijas de PostgreSQL.

### 4.6 Creación de salas exclusiva para usuarios registrados (Decisión 3.6)

- `rooms.host_user_id` es `UUID NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT`.
- En `room_participants`, `CHECK` prohíbe explícitamente `role = 'host'` cuando `participant_kind IN ('guest', 'managed')`.
- Los invitados y participantes sin dispositivo pueden participar, consumir y consultar balances dentro de salas con `registration_requirement = 'opcional'`, pero jamás crear salas ni heredar el rol de anfitrión.

### 4.7 Conversión segura de invitado a usuario registrado y colisiones (Decisión 3.7)

La conversión se ejecuta mediante la RPC transaccional `convert_guest_to_user(p_guest_session_secret, p_recovery_secret)`:

1. **Verificación dual obligatoria:** autentica la identidad Clerk destino (`private.current_app_user_id()` no nulo) y valida hash en `guest_sessions` (`revoked_at IS NULL AND expires_at > now()`).
2. **Bloqueo anticolisión:** bloquea `guest_identities` `FOR UPDATE` comprobando `converted_to_user_id IS NULL`.
3. **Recorrido sala por sala de `room_participants` donde `guest_identity_id = v_guest_id`:**
   - **Sin colisión (el usuario Clerk no participa en esa sala):** muta la fila en el sitio a `participant_kind = 'registered'`, `user_id = v_user_id`, `guest_identity_id = NULL`, conservando intactas todas sus FKs hijas (`item_consumptions`, `ticket_participants`, `manual_expense_allocations`, `additional_concept_allocations`) sin duplicar ni perder céntimos.
   - **Con colisión (el usuario Clerk ya tiene otra fila `v_target_rp` en la misma sala):**
     - **Fusión automática permitida únicamente si:** `rooms.status NOT IN ('bloqueada', 'finalizada')`, ambas filas tienen `status = 'active'`, mismo `ticket_participation_scope` y misma elegibilidad efectiva por ticket, y **cero** gastos manuales o asignaciones manuales de conceptos compartidos/solapados que requieran criterio humano. En ese caso, bloquea los `ticket_items` afectados `FOR UPDATE`, suma cantidades equivalentes en `item_consumptions` (`ON CONFLICT (ticket_item_id, participant_id) DO UPDATE SET quantity = ...`, matemáticamente `<= ticket_items.quantity` porque la suma previa ya cumplía Regla 6), mueve `ticket_participants` no duplicados, marca la fila del invitado como reemplazada/eliminada limpiamente dentro de esa sala sin huérfanos y registra evento `guest_merged`.
     - **Si existe cualquier conflicto** (`room_immutable` porque ya cerró/bloqueó, `eligibility_mismatch`, `status_mismatch` como uno `left` y otro `active`, o `manual_allocations_conflict`): **NO fusiona automáticamente**; mantiene la fila invitado como `status = 'left'` (`left_handling_strategy = 'keep_consumptions'`, consumos en `'frozen'`), inserta una fila en **`public.room_identity_conflicts`** (`status = 'pending_host_review'`) y notifica al anfitrión para revisión explícita antes de permitir `finalize_room`.
4. **Cierre de sesión invitado:** sella `guest_identities.converted_to_user_id`, `converted_at = now()`, revoca todas sus `guest_sessions` (`revoked_at = now()`) y reasigna notificaciones no leídas (`recipient_user_id = v_user_id, recipient_guest_id = NULL`).

### 4.8 Participantes sin dispositivo administrados por el anfitrión (Decisión 3.8)

- Modelado como tercer discriminador `participant_kind = 'managed'` dentro de `public.room_participants` (`user_id IS NULL AND guest_identity_id IS NULL AND role = 'participant'`).
- **Aislamiento total de seguridad:**
  - Al tener ambos campos de identidad en `NULL`, ningún helper de autenticación (`current_app_user_id()`, `current_guest_identity_id()`) puede resolver nunca a una fila `'managed'`.
  - No generan filas en `guest_identities` ni `guest_sessions`, no reciben tokens JWT ni de recuperación, no pueden acceder por su cuenta vía API/WebSocket y únicamente el anfitrión (`is_room_host(room_id)`) puede crearlos, editar su nombre/color, gestionar su elegibilidad, modificar sus consumos (Regla 4) o marcar su confirmación.
  - Participan con plena igualdad matemática en el cálculo de consumos, reparto automático de sobrantes, gastos manuales y conceptos adicionales.

### 4.9 Conceptos adicionales globales vs por ticket, ofertas `3x2` y peso (Decisión 3.9)

1. **Ámbito por ticket vs global de sala:**
   - `additional_concepts.ticket_id IS NOT NULL`: se aplica y distribuye **exclusivamente** sobre la base imponible (productos) y participantes elegibles activos de ese `ticket_id`.
   - `additional_concepts.ticket_id IS NULL`: concepto **global de sala** (ej. propina común al viaje, descuento global de grupo o tasa de reserva).
   - **Regla anti doble contabilización entre múltiples tickets:** cuando un concepto global (`ticket_id IS NULL`) usa `input_mode = 'percentage'` o `distribution_method = 'proportional'`, su base de cálculo es **exclusivamente la suma neta de productos consumidos por cada participante en toda la sala** ($\sum_{t \in \text{room}} \text{productos}_{p,t}$). Nunca incluye en su base porcentual ni en los pesos de reparto otros impuestos, propinas o gastos manuales aplicados previamente a nivel de ticket individual, evitando efectos cascada o doble imposición. En `equal`, se divide entre todos los participantes activos y elegibles dentro del ámbito del concepto (ticket o sala), independientemente de que hayan consumido productos.
   - **Orden descuento global → propina porcentual global:** si coexisten ambos conceptos, se aplica primero el descuento global y la propina porcentual se calcula sobre la base neta posterior al descuento. Ejemplo: 100 € − 10 € = 90 €; el 10 % de propina equivale a 9 €.
2. **Ofertas `3x2`, descuentos de línea y productos por peso:**
   - Se elimina la restricción rígida entre `unit_price_cents * quantity` y `total_price_cents`.
   - `ticket_items.total_price_cents` es siempre la **verdad contable neta de la línea**, acompañada opcionalmente por `gross_total_cents`, `line_discount_cents` y `promo_label` (`"3x2"`, `"2ª ud -50%"`, `"Peso exacto"`).
   - El coste de cada unidad o fracción consumida se obtiene prorrateando `total_price_cents * (q_i / quantity)` mediante Hamilton, de modo que en un `3x2` de 3 cervezas de `2,00 €` (`unit_price_cents = 200`, `gross_total_cents = 600`, `line_discount_cents = 200`, `total_price_cents = 400`) cada participante paga exactamente `1,33 €` / `1,34 €` sumando `4,00 €` exactos. Lo mismo aplica a un producto pesado en balanza (`0.3480 kg` a `12,95 €/kg` -> `451` céntimos en ticket).

### 4.10 Alineación nominal con el repositorio actual (Decisión 3.10)

Sin modificar código en esta fase, se establece la tabla de equivalencias obligatoria para la Fase 3.2:

| Área                  | Nombre actual en repositorio                                                                                                 | Nombre definitivo en arquitectura / Fase 3.2                                 | Plan de transición en Fase 3.2                                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Webhook Clerk (`env`) | `CLERK_WEBHOOK_SECRET` en [lib/env.ts](../lib/env.ts#L40) y [.env.example](../.env.example#L13)                              | `CLERK_WEBHOOK_SIGNING_SECRET` (estándar nativo de `@clerk/nextjs/webhooks`) | Adoptar `CLERK_WEBHOOK_SIGNING_SECRET` en `env.ts` y `.env.example` manteniendo lectura de compatibilidad si hiciera falta.             |
| Estado de sala        | `RoomStatus = "en_curso" \| "pendiente_revision" \| "completada"` en [demo-room.ts](../features/rooms/types/demo-room.ts#L4) | `'abierta' \| 'pendiente_revision' \| 'bloqueada' \| 'finalizada'`           | `'en_curso'` pasa a `'abierta'`; `'completada'` se desglosa en `'bloqueada'` (sin cierre definitivo) y `'finalizada'` (snapshot + 90d). |
| Tokens de color       | `"teal" \| "cobalt" \| "ochre" \| "plum" \| "rose" \| "cyan" \| "olive" \| "indigo"` en `demo-room.ts`                       | Mismo enum `participant_color_token`                                         | Compatibilidad 1:1 sin cambios.                                                                                                         |
| Conceptos por ticket  | `taxCents`, `discountCents`, `tipCents` planos en `DemoTicket`                                                               | Tabla normalizada `additional_concepts` (`concept_type`)                     | Los repositorios proyectarán hacia DTOs tipados por tipo de concepto en `features/balances/`.                                           |
| Interceptación HTTP   | `proxy.ts` documentado en [ARCHITECTURE.md](./ARCHITECTURE.md#L88)                                                           | `proxy.ts` (Next.js 16)                                                      | Excluir `/api/webhooks/clerk` y rutas públicas en `proxy.ts`, nunca usar `middleware.ts`.                                               |

---

## 5. Auditoría Técnica Detallada

### 5.1 Auditoría de Integridad Referencial

1. **Aislamiento declarativo intra-sala mediante FKs compuestas:** se añaden índices `UNIQUE (id, room_id)` en `room_participants`, `tickets`, `ticket_items`, `manual_expenses`, `additional_concepts` y `room_balance_snapshots`, propagando `room_id` y declarando FKs compuestas `(hijo_id, room_id)` en `ticket_participants`, `ticket_ocr_extractions`, `ticket_revisions`, `item_consumptions`, `manual_expense_allocations`, `additional_concept_allocations`, `participant_balance_snapshots`, `room_identity_conflicts`, `room_invitations` y `room_events`. Además, `item_consumptions` incorpora FK compuesta `(ticket_id, participant_id) -> ticket_participants(ticket_id, participant_id)` y `(ticket_item_id, ticket_id) -> ticket_items(id, ticket_id)`.
2. **Coherencia `rooms.host_user_id` ↔ `room_participants`:** se corrige la posible divergencia manteniendo `UNIQUE INDEX uq_room_single_host` + `CHECK` impidiendo `role = 'host'` en `guest`/`managed` + `CONSTRAINT TRIGGER DEFERRABLE INITIALLY DEFERRED` validando que el anfitrión activo en `room_participants` coincide exactamente con `rooms.host_user_id`.
3. **Políticas `ON DELETE` corregidas para proteger historial financiero:**
   - Eliminar una `rooms` ejecuta cascada completa hacia sus hijas (requerido por Reglas 17 y 18 tras limpiar Storage).
   - Eliminar `tickets` o `ticket_items` ejecuta cascada sobre consumos/conceptos asociados de ese ticket (solo permitido al anfitrión en sala mutable, encolando foto previa en `storage_deletion_queue`).
   - En `participant_id` de `item_consumptions`, `manual_expense_allocations`, `additional_concept_allocations`, `participant_balance_snapshots`, `tickets.created_by_participant_id`, `manual_expenses.created_by_participant_id`, `additional_concepts.created_by_participant_id` y `room_events.actor_participant_id`, se establece **`ON DELETE RESTRICT`** (excepto al borrar toda la sala por cascada de `room_id`) para impedir borrar participantes físicamente y destruir trazabilidad económica; las salidas operan con `status = 'left' | 'removed'`.

### 5.2 Auditoría de Seguridad, RLS, Storage y Realtime

#### A. Blindaje de Funciones `SECURITY DEFINER`, `search_path` y `EXECUTE`

- Toda función auxiliar utilizada por políticas RLS (`current_app_user_id()`, `current_guest_identity_id()`, `current_participant_id(UUID)`, `is_room_member(UUID)`, `is_room_host(UUID)`, `is_room_mutable(UUID)`, `is_ticket_eligible(UUID)`) residirá en un esquema **`private` NO expuesto en Supabase Data API (PostgREST)**.
- Todas llevarán `SECURITY DEFINER`, `STABLE` (si son solo lectura), `SET search_path = ''`, referencias cualificadas (`public.*`, `pg_catalog.*`) y **`REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon, authenticated`**. Ninguna política ni cliente externo podrá llamarlas directamente vía `/rpc/`.
- Las RPCs públicas de negocio en `public` (p. ej. `upsert_item_consumption`, `join_room`, `convert_guest_to_user`, `finalize_room`) llevarán `REVOKE EXECUTE FROM PUBLIC, anon`, `GRANT EXECUTE ... TO authenticated`, `SET search_path = ''` y validarán explícitamente dentro de su cuerpo la identidad del actor (`auth.jwt()` + `iss`), membresía de sala, rol de anfitrión cuando proceda y mutabilidad de sala.

#### B. Prevención de Confusión de Emisor JWT (`Clerk` vs `Supabase Anonymous Auth`) y Fuga de PII

- Se corrige el riesgo detectado en la versión previa sobre `private.current_actor_claims()` donde no se verificaba el `iss` ni formato de `sub`:
  - `private.current_app_user_id()`: exige `(select auth.jwt() ->> 'iss')` coincidente con el dominio emisor de Clerk configurado, `coalesce((select auth.jwt() ->> 'is_anonymous')::boolean, false) IS FALSE` y formato `^user_[A-Za-z0-9]+$`.
  - `private.current_guest_identity_id()`: exige `(select auth.jwt() ->> 'iss')` coincidente con Supabase Auth (`/auth/v1`), `(select auth.jwt() ->> 'is_anonymous')::boolean IS TRUE` y formato UUID estricto en `sub` antes de castear a `UUID`.
- **Fuga de `email` corregida en `public.users`:** la política `SELECT` de `public.users` queda restringida exclusivamente a `id = (select private.current_app_user_id())`. Los co-participantes leen nombres, colores y avatares únicamente desde `public.room_participants`, que carece de `email` o datos privados de cuenta.
- **Separación de operaciones:** usuarios registrados pueden crear salas y recibir estadísticas; invitados solo operan en salas `opcional` donde hayan superado `join_room`; anfitriones verifican `rooms.host_user_id = current_app_user_id()`; participantes `'managed'` carecen de autenticación.

#### C. Matriz Corregida de RLS por Tabla

Todas las políticas exigen rol `authenticated` (cubriendo JWT de Clerk y JWT anónimo de invitado) salvo denegación total al cliente (`false`), envuelven funciones en `(SELECT ...)` (`InitPlan`) y carecen de reglas genéricas `USING (true)`.

| Tabla                                                                                                    | `SELECT`                                                                                           | `INSERT`                                                                                                                                            | `UPDATE`                                                                                                                             | `DELETE`                                                               |
| -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `users`                                                                                                  | Solo `id = current_app_user_id()` (cero fuga de `email`).                                          | Solo `service_role` (webhook / JIT servidor).                                                                                                       | Solo propia fila (`display_name`, `short_name`, `avatar_url`, `default_color`), nunca `clerk_user_id`.                               | Solo webhook `service_role`.                                           |
| `user_preferences`                                                                                       | `user_id = current_app_user_id()`.                                                                 | Propio usuario / servidor.                                                                                                                          | Propio usuario.                                                                                                                      | Cascada `users`.                                                       |
| `user_statistics`, `user_currency_statistics`                                                            | `user_id = current_app_user_id()`.                                                                 | Solo servidor/RPC (`service_role`).                                                                                                                 | Solo servidor/RPC al finalizar salas.                                                                                                | Cascada `users`.                                                       |
| `guest_identities`                                                                                       | `id = current_guest_identity_id()`.                                                                | Solo flujo servidor/RPC `join_room_as_guest`.                                                                                                       | Solo `id = current_guest_identity_id()` antes de conversión (alias/color).                                                           | Limpieza cron `service_role`.                                          |
| `guest_sessions`, `room_access_secrets`, `storage_deletion_queue`                                        | **Denegado** (`false`).                                                                            | Solo `service_role` / servidor.                                                                                                                     | Solo `service_role` / servidor.                                                                                                      | Solo `service_role` / servidor.                                        |
| `rooms`                                                                                                  | `is_room_member(id)`.                                                                              | Solo usuario registrado (`NOT is_guest` y `host_user_id = current_app_user_id()`).                                                                  | Solo `is_room_host(id)`.                                                                                                             | Solo `is_room_host(id)` o cron `service_role`.                         |
| `room_invitations`                                                                                       | `is_room_host(room_id)`.                                                                           | `is_room_host(room_id)`.                                                                                                                            | `is_room_host(room_id)` (revocar).                                                                                                   | `is_room_host(room_id)`.                                               |
| `room_participants`                                                                                      | `is_room_member(room_id)`.                                                                         | Solo mediante RPC validada (`join_room` o añadir `'managed'` por `is_room_host`).                                                                   | Propio participante (`confirmation_status` o alias si sala mutable) o `is_room_host(room_id)` (estado salida, alcance, `'managed'`). | Prohibido si hay historial (`ON DELETE RESTRICT`); solo salida lógica. |
| `room_identity_conflicts`                                                                                | `is_room_host(room_id)` o participante implicado.                                                  | Solo RPC `convert_guest_to_user`.                                                                                                                   | Solo `is_room_host(room_id)`.                                                                                                        | Cascada `rooms`.                                                       |
| `tickets`, `ticket_items`                                                                                | `is_ticket_eligible(ticket_id)`.                                                                   | `is_room_host(room_id) AND is_room_mutable(room_id)`.                                                                                               | `is_room_host(room_id) AND is_room_mutable(room_id)`.                                                                                | `is_room_host(room_id) AND is_room_mutable(room_id)`.                  |
| `ticket_participants`                                                                                    | `is_room_member(room_id)`.                                                                         | RPC/trigger de alta o `is_room_host(room_id) AND is_room_mutable(room_id)`.                                                                         | `is_room_host(room_id) AND is_room_mutable(room_id)`.                                                                                | Solo `is_room_host` (si sin consumos) o cascada.                       |
| `ticket_ocr_extractions`                                                                                 | Solo `is_room_host(room_id)` (evita exponer payload OCR bruto antes de revisión).                  | Solo `service_role` / backend OCR.                                                                                                                  | Solo `service_role`.                                                                                                                 | Cascada `tickets`.                                                     |
| `ticket_revisions`                                                                                       | `is_ticket_eligible(ticket_id)`.                                                                   | Solo triggers internos / `service_role`.                                                                                                            | **Denegado** (inmutable).                                                                                                            | Cascada `tickets`.                                                     |
| `item_consumptions`                                                                                      | `is_ticket_eligible(ticket_id)`.                                                                   | `is_room_mutable(room_id)` AND `is_ticket_eligible(ticket_id)` AND (`participant_id = current_participant_id(room_id)` OR `is_room_host(room_id)`). | Mismas condiciones (vía RPC `FOR UPDATE`).                                                                                           | Mismas condiciones (vía RPC `FOR UPDATE`).                             |
| `manual_expenses`, `manual_expense_allocations`, `additional_concepts`, `additional_concept_allocations` | `is_room_member(room_id)` y (si `ticket_id IS NOT NULL`) `is_ticket_eligible(ticket_id)`.          | `is_room_host(room_id) AND is_room_mutable(room_id)`.                                                                                               | `is_room_host(room_id) AND is_room_mutable(room_id)`.                                                                                | `is_room_host(room_id) AND is_room_mutable(room_id)`.                  |
| `room_balance_snapshots`, `participant_balance_snapshots`                                                | `is_room_member(room_id)`.                                                                         | Solo RPC `finalize_room`.                                                                                                                           | **Denegado** (inmutable).                                                                                                            | Cascada `rooms` (90 días).                                             |
| `room_events`                                                                                            | `is_room_member(room_id)`.                                                                         | Solo triggers/RPC internos (`private` / `service_role`).                                                                                            | **Denegado**.                                                                                                                        | Cascada `rooms`.                                                       |
| `notifications`                                                                                          | `recipient_user_id = current_app_user_id()` OR `recipient_guest_id = current_guest_identity_id()`. | Solo triggers/`service_role`.                                                                                                                       | Solo propio destinatario (solo `read_at`).                                                                                           | Solo propio destinatario o cron.                                       |

#### D. Storage, Signed URLs y Realtime Privado

- **Storage (`storage.objects`, bucket `ticket-photos`, `public = false`):**
  - Toda ruta sigue `rooms/{room_id}/tickets/{ticket_id}/{asset_uuid}.{ext}`.
  - `INSERT` / `UPDATE` / `DELETE` solo si `private.is_room_host(room_id)` y `private.is_room_mutable(room_id)`.
  - `SELECT` (y emisión de Signed URL desde servidor con TTL exacto de 900 segundos / 15 minutos): solo si `private.is_ticket_eligible(ticket_id)` y `tickets.photo_deleted_at IS NULL`.
  - Nunca se usa `DELETE FROM storage.objects` en SQL; toda purga invoca Storage API `remove()`.
- **Realtime (`realtime.messages`, canales `{ config: { private: true } }`):**
  - El uso de Broadcast con triggers `realtime.broadcast_changes()` restringe la suscripción mediante `realtime.topic()` en RLS de `realtime.messages` (`FOR SELECT TO authenticated`, `realtime.messages.extension = 'broadcast'`):
    - `room:{room_id}:activity`, `room:{room_id}:balances` -> exige `private.is_room_member(room_id)`.
    - `room:{room_id}:ticket:{ticket_id}` -> exige `private.is_ticket_eligible(ticket_id)` (impide recibir eventos en vivo de tickets previos a miembros `future_only`).
    - `room:{room_id}:host` -> exige `private.is_room_host(room_id)`.
    - `identity:{identity_id}:notifications` -> exige coincidencia exacta con `current_app_user_id()` o `current_guest_identity_id()`.

### 5.3 Auditoría de Concurrencia y Estrategia Transaccional

| Escenario concurrente                                                | Mecanismo transaccional obligatorio                                                                                                                                                                                                                                  |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Modificaciones simultáneas y prevención de sobreasignación           | RPC `upsert_item_consumption` bloquea la fila `ticket_items` con `SELECT ... FOR UPDATE`, comprueba sala mutable y elegibilidad, calcula `SUM(quantity)` bajo bloqueo exclusivo de fila y aplica `INSERT/UPDATE/DELETE`.                                             |
| Edición o reducción de `ticket_items.quantity` mientras hay consumos | La RPC del anfitrión bloquea `ticket_items` `FOR UPDATE`: si la nueva `quantity < SUM(item_consumptions.quantity)`, rechaza la reducción con detalle exacto de exceso (o exige ajuste previo del anfitrión) para no romper Regla 6 ni silenciar consumos existentes. |
| Bloqueo o finalización simultánea mientras un miembro asigna consumo | Tanto `upsert_item_consumption` como `lock_room` / `finalize_room` consultan `SELECT status FROM public.rooms WHERE id = ... FOR SHARE / FOR UPDATE`; además el trigger `assert_room_mutable()` revalida estado en el instante de escritura.                         |
| Conversión simultánea de invitado (dos pestañas o colisión)          | `convert_guest_to_user` adquiere `FOR UPDATE` sobre `guest_identities` (`converted_to_user_id IS NULL`) y sobre las filas implicadas en `room_participants` / `ticket_items`.                                                                                        |
| Distribución automática de sobrantes y cierre con snapshot           | Al ser dinámica en vivo sobre datos consistentes y materializada dentro de la transacción `finalize_room` (con `rooms FOR UPDATE`), dos participantes nunca provocan desfase entre sobrante calculado y consumos explícitos en el snapshot final.                    |

### 5.4 Auditoría del Modelo Monetario y Fórmulas Verificadas

1. **Tipos:** todo importe monetario usa `BIGINT` en céntimos enteros; cantidades usan `NUMERIC(12, 4)`; porcentajes usan `NUMERIC(7, 4)`. Cero `FLOAT`/`DOUBLE PRECISION`.
2. **Invariante de línea de producto (con `3x2`, descuentos y peso):**
   - Total neto de línea: `ticket_items.total_price_cents`.
   - Suma explícita asignada del ítem: $\text{explicit\_pool} = \text{round}\left(\frac{\sum q_i}{\text{qty}} \times \text{total\_price\_cents}\right)$ (si $\sum q_i = \text{qty}$, exactamente `total_price_cents`). Cada consumidor explícito recibe su parte por resto mayor (Hamilton).
   - Sobrante del ítem: $\text{leftover\_pool} = \text{total\_price\_cents} - \text{explicit\_pool}$, dividido entre $N$ elegibles activos del ticket también por resto mayor (Hamilton) con desempate determinista `(residuo DESC, participant_id ASC)`.
   - **Resultado garantizado:** $\sum_{\forall p} (\text{explícito}_{p} + \text{sobrante}_{p}) = \text{total\_price\_cents}$ exactamente.
3. **Invariante de conceptos adicionales (sin doble contabilización):**
   - Impuestos (`tax`), propinas (`tip`) y otros (`other`) **suman**; descuentos (`discount`) **restan**.
   - Si `input_mode = 'percentage'`, el monto del concepto se calcula sobre la suma de `ticket_items.total_price_cents` del ticket (si `ticket_id IS NOT NULL`) o de toda la sala (si `ticket_id IS NULL`), **nunca** acumulando impuestos sobre propinas u otros conceptos previos.
   - Si `distribution_method = 'equal'`, el conjunto de reparto incluye a todos los participantes activos y elegibles dentro del ámbito del concepto (ticket o sala), independientemente de su consumo neto de productos.
   - Si `distribution_method = 'proportional'`, los pesos son los subtotales de productos (`explícito + sobrante`) del participante dentro del ámbito correspondiente (ticket o sala). En todos los casos no manuales se aplica Hamilton determinista para garantizar que la suma de asignaciones iguala exactamente `additional_concepts.amount_cents`.
4. **Fórmula de balance final por participante:**
   $$\text{Total}_p = \max\Big(0,\; \sum \text{ProductosExplícitos}_p + \sum \text{SobrantesAuto}_p + \sum \text{GastosManuales}_p + \sum \text{Impuestos}_p + \sum \text{Propinas}_p + \sum \text{Otros}_p - \sum \text{Descuentos}_p\Big)$$
   _(donde cada sumando de producto/concepto incluye ya su `cent_adjustment_cents` determinista, auditado aparte como delta informativo, y `sum(Total_p)` cuadra al céntimo con el total de la sala salvo eventual tope `>= 0` si un descuento manual excediera el consumo de un individuo — regla validada al crear el descuento)._

---

## 6. Cierre Arquitectónico: Entregables de Revisión

### 6.1 Resumen de Decisiones Resueltas

| #    | Decisión                                | Resolución adoptada en esta revisión                                                                                                                                                                                              |
| ---- | --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3.1  | Autenticación de invitados              | Híbrida oficial: Clerk (registrados) + Supabase Anonymous Auth (`is_anonymous = true`) con validación `iss`, cookie `httpOnly`, `recovery_token_hash`, CAPTCHA y limpieza cron.                                                   |
| 3.2  | Distribución de sobrantes (Regla 7)     | Automática entre todos los participantes activos elegibles del ticket (`ticket_participants`); sin selección manual ordinaria ni duplicidad en `item_consumptions`.                                                               |
| 3.3  | Persistencia de balances (Regla 13)     | Cálculo dinámico mientras la sala está abierta/revisión/bloqueada + snapshot inmutable (`room_balance_snapshots` / `participant_balance_snapshots`) al finalizar.                                                                 |
| 3.4  | Estadísticas históricas                 | Conservación indefinida de contadores numéricos (`user_statistics`) e importes por divisa (`user_currency_statistics`) tras purga de 30/90d, sin detalles personales ni de tickets.                                               |
| 3.5  | Retención de salas bloqueadas           | Sujetas a Regla 18 (30 días sin actividad al no estar finalizadas), con aviso idempotente previo al anfitrión (`retention_warning_sent_at`), transición opcional a `'finalizada'` (90d) y purga Storage -> SQL.                   |
| 3.6  | Creación de salas                       | Exclusiva para usuarios registrados vía Clerk (`rooms.host_user_id NOT NULL`). Invitados y `'managed'` no crean salas ni son anfitriones.                                                                                         |
| 3.7  | Conversión de invitados                 | RPC transaccional con prueba dual; fusión automática solo sin conflictos en sala mutable y creación de `room_identity_conflicts` para revisión del anfitrión en caso contrario.                                                   |
| 3.8  | Participantes sin dispositivo           | Discriminador `participant_kind = 'managed'` en `room_participants` sin credenciales ni acceso autónomo, administrado exclusivamente por el anfitrión.                                                                            |
| 3.9  | Conceptos globales y ofertas `3x2`/peso | `additional_concepts` admite ámbito por ticket y global de sala (base neta de productos sin doble cálculo); `ticket_items.total_price_cents` como verdad contable con `gross_total_cents`, `line_discount_cents` y `promo_label`. |
| 3.10 | Alineación nominal                      | Tabla definitiva de migración de `CLERK_WEBHOOK_SECRET` -> `CLERK_WEBHOOK_SIGNING_SECRET`, estados `room_status` y uso obligatorio de `proxy.ts`.                                                                                 |

### 6.2 Decisiones de Producto Cerradas

Las cinco decisiones que estaban pendientes en la revisión anterior han sido confirmadas explícitamente. Se incorporan como reglas vinculantes para la implementación:

1. **Descuento global y propina porcentual global:** primero se aplica el descuento global y después se calcula la propina porcentual global sobre la base neta resultante.
2. **Reparto `equal` (confirmado):** incluye a todos los participantes activos y elegibles del ámbito correspondiente (ticket o sala), independientemente de que hayan consumido productos.
3. **Transferencia de anfitrión y `release_consumptions`:** el anfitrión puede transferir el rol a otro participante activo con cuenta registrada (`participant_kind = 'registered'`) en salas `'abierta'`, `'pendiente_revision'` y `'bloqueada'`; está prohibido en salas `'finalizada'` y no puede transferirse a invitados ni a participantes `'managed'`. `release_consumptions` elimina únicamente consumos explícitos y conserva intactas las asignaciones existentes en `manual_expense_allocations`.
   - En Fase 10 (migración `20261217000300_resolve_room_entry_rpc.sql`) se añade además la RPC `public.resolve_room_entry(TEXT, TEXT)` (`SECURITY DEFINER`, `SET search_path = ''`, solo `authenticated`) para resolver entradas por código descubrible o token SHA-256 sin exponer datos privados ni permitir enumeración de salas restringidas.
4. **Conflictos de identidad en salas bloqueadas/finalizadas:** el anfitrión puede revisar y resolver conflictos incluso tras finalizar la sala. En salas finalizadas, la resolución solo puede corregir el vínculo de identidad y su auditoría; nunca modifica datos financieros ni snapshots.
5. **Parámetros operativos:** 5 intentos fallidos de PIN provocan bloqueo durante 15 minutos; el anfitrión recibe aviso 7 días antes de la purga programada; las Signed URLs de fotografías tienen TTL de 15 minutos (900 segundos).

No quedan decisiones de producto abiertas en esta sección. Los detalles de implementación (RPC, controles de concurrencia, idempotencia, RLS y auditoría) siguen sujetos a validación técnica antes de ejecutar migraciones.

### 6.3 Riesgos Técnicos Detectados y Medidas de Mitigación

| Riesgo                                                            | Severidad | Medida de mitigación integrada en el diseño                                                                                                             |
| ----------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cruce de datos entre salas (FKs independientes sin `room_id`)     | Alta      | FKs compuestas `(id, room_id)` y `(ticket_id, participant_id)` en todas las tablas hijas y relacionales.                                                |
| Abuso/spam de `signInAnonymously()` creando filas en `auth.users` | Alta      | Protección obligatoria con CAPTCHA (Turnstile/hCaptcha), rate-limit por IP y cron periódico eliminando anónimos huérfanos > 30 días.                    |
| Confusión de emisor JWT o escape por `SECURITY DEFINER`           | Crítica   | Verificación estricta de `iss` + `is_anonymous` + formato `sub`, esquema privado `private` no expuesto, `SET search_path = ''` y `REVOKE EXECUTE`.      |
| Fuga de `email` en consulta de participantes de sala              | Alta      | RLS en `public.users` restringida a la propia fila; UI lee perfiles compartidos solo desde `public.room_participants`.                                  |
| Desfase entre `rooms.host_user_id` y `room_participants`          | Media     | `UNIQUE` parcial de host único activo + `CHECK` restringiendo `'host'` a `'registered'` + trigger diferido de sincronización.                           |
| Doble conteo de sobrantes o suma incoherente de `3x2`             | Alta      | Almacenamiento exclusivo de asignaciones explícitas en vivo, cálculo racional con Hamilton sobre `total_price_cents` neto y snapshot atómico al cierre. |
| Desbordamiento de `cumulative_consumed_cents` entre divisas       | Media     | Tabla dedicada `user_currency_statistics` agrupada por `(user_id, currency)`.                                                                           |

### 6.4 Justificación de Cambios Estructurales respecto al Diseño Inicial

- **+4 tablas nuevas (de 22 a 26):**
  1. `user_currency_statistics`: evita sumar céntimos de divisas incompatibles (`EUR`, `USD`, `GBP`) en las estadísticas históricas.
  2. `room_identity_conflicts`: materializa de forma auditable e íntegra las colisiones de conversión de invitado que no pueden fusionarse automáticamente.
  3. `room_balance_snapshots` y `participant_balance_snapshots`: implementan la Decisión 3.3 garantizando lectura histórica O(1) e inmutabilidad tras el cierre.
- **Evolución de columnas clave:**
  - `room_participants.participant_kind` + regla ternaria: soporta participantes `'managed'` sin debilitar la seguridad de sesiones ni permitir hosts anónimos.
  - `ticket_items.gross_total_cents`, `line_discount_cents`, `promo_label`: modela ofertas reales (`3x2`) y pesos sin rechazos por diferencia respecto a `unit_price_cents * quantity`.
  - Eliminación de `'remainder_auto'` en `item_consumptions` y cambio de `ON DELETE CASCADE` a `ON DELETE RESTRICT` sobre `participant_id` en tablas financieras: evita duplicidad de sobrantes y pérdida accidental de historial económico.
  - Propagación de `room_id` y `ticket_id` para claves foráneas compuestas intra-sala.

### 6.5 Lista de Comprobaciones Previas a la Fase 3.2

1. Las decisiones de producto de la sección 6.2 están cerradas; antes de migrar, traducirlas a pruebas SQL/RPC/RLS y verificar invariantes de concurrencia, transferencia de anfitrión y resolución de conflictos.
2. Activar integración oficial **Clerk Third-Party Auth** en Supabase Dashboard (configurando el dominio emisor OIDC de Clerk).
3. Configurar **Supabase Anonymous Sign-Ins** junto con proveedor CAPTCHA (Cloudflare Turnstile o hCaptcha) en _Authentication > Bot and Abuse Protection_.
4. Alinear en `lib/env.ts` y `.env.example` la variable `CLERK_WEBHOOK_SIGNING_SECRET` y preparar el endpoint público `/api/webhooks/clerk` excluido en `proxy.ts`.
5. Verificar en el proyecto Supabase que el esquema `private` **no** figura entre los _Exposed schemas_ de PostgREST, y habilitar extensiones `pg_cron`, `pg_net` y secretos en Supabase Vault para la Edge Function de purga de Storage y salas.
6. Preparar migraciones SQL ordenadas: enumeraciones -> tablas y FKs compuestas -> índices -> esquema `private` y funciones `REVOKE EXECUTE` -> triggers de mutabilidad/concurrencia -> políticas RLS -> Storage bucket + `realtime.messages`.

---

## 7. Documentación Oficial Consultada

1. **Clerk — Supabase Third-Party Auth & Metadata / Webhooks:** `clerk.com/docs` (integración nativa por dominio OIDC sin JWT Templates heredados, distinción entre `privateMetadata`, `publicMetadata` y `unsafeMetadata`, webhooks Svix con `@clerk/nextjs/webhooks` y [`https://clerk.com/docs/guides/sessions/session-tokens`](https://clerk.com/docs/guides/sessions/session-tokens)).
2. **Supabase — Third-Party Auth (Clerk):** [`https://supabase.com/docs/guides/auth/third-party/clerk`](https://supabase.com/docs/guides/auth/third-party/clerk) y `supabase.com/docs/guides/auth/third-party/overview` (`auth.jwt() ->> 'sub'`, columnas `TEXT`, `accessToken`, `role: 'authenticated'`).
3. **Supabase — Anonymous Sign-Ins & Abuse Protection:** `supabase.com/docs/guides/auth/auth-anonymous` (`signInAnonymously()`, claim `is_anonymous`, límite por IP 30 req/h, integración CAPTCHA Turnstile/hCaptcha y limpieza periódica de `auth.users`).
4. **Supabase — Database Functions & RLS Performance:** `supabase.com/docs/guides/database/functions` y `supabase.com/docs/guides/database/postgres/row-level-security` (`SECURITY DEFINER`, `REVOKE EXECUTE ON FUNCTION ... FROM PUBLIC`, esquemas privados no expuestos, `SET search_path = ''` e `InitPlan` con `(select ...)`).
5. **Supabase — Storage Access Control & Object Deletion:** `supabase.com/docs/guides/storage/security/access-control` y guías de `supabase.com/docs/guides/storage` sobre `storage.objects`, Signed URLs y uso obligatorio de Storage API `remove()`.
6. **Supabase — Realtime Authorization & Broadcast from Database:** `supabase.com/docs/guides/realtime/authorization` (`realtime.topic()`, `realtime.messages.extension = 'broadcast'`, canales `{ config: { private: true } }`, `realtime.broadcast_changes()`, `supabase.realtime.setAuth()`).
7. **Supabase — Cron & Edge Functions:** `supabase.com/docs/guides/cron` (`pg_cron`, `pg_net` y Supabase Vault).
