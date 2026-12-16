# Diagrama Entidad-Relación (ERD) — TicketShare

Este documento contiene el modelo entidad-relación definitivo de **TicketShare** para PostgreSQL en Supabase tras la revisión correctiva de la Fase 3.1. Todas las entidades, atributos clave, restricciones compuestas entre salas y cardinalidades coinciden exactamente con [DATABASE_DESIGN.md](./DATABASE_DESIGN.md).

---

## 1. Diagrama Entidad-Relación Completo (26 Entidades)

```mermaid
erDiagram
    USERS {
        uuid id PK
        text clerk_user_id UK
        text email
        text display_name
        text short_name
        text avatar_url
        text default_color
        timestamptz created_at
        timestamptz updated_at
        timestamptz deleted_at
    }

    USER_PREFERENCES {
        uuid user_id PK
        char3 default_currency
        text locale
        boolean notify_room_activity
        boolean notify_participant_changes
        boolean notify_retention_warnings
        timestamptz updated_at
    }

    USER_STATISTICS {
        uuid user_id PK
        integer rooms_hosted_count
        integer rooms_participated_count
        integer rooms_finalized_count
        integer tickets_shared_count
        timestamptz updated_at
    }

    USER_CURRENCY_STATISTICS {
        uuid id PK
        uuid user_id FK
        char3 currency
        integer finalized_rooms_count
        bigint cumulative_consumed_cents
        timestamptz updated_at
    }

    GUEST_IDENTITIES {
        uuid id PK
        uuid supabase_auth_user_id UK
        uuid converted_to_user_id FK
        text display_name
        text short_name
        text avatar_color
        timestamptz converted_at
        timestamptz created_at
        timestamptz last_seen_at
    }

    GUEST_SESSIONS {
        uuid id PK
        uuid guest_identity_id FK
        text session_token_hash UK
        text recovery_token_hash UK
        timestamptz expires_at
        timestamptz last_used_at
        timestamptz revoked_at
        timestamptz created_at
    }

    ROOMS {
        uuid id PK
        uuid host_user_id FK
        text room_code UK
        text name
        text description
        text status
        char3 currency
        text access_mode
        text registration_requirement
        boolean is_discoverable
        timestamptz created_at
        timestamptz updated_at
        timestamptz last_activity_at
        timestamptz retention_warning_sent_at
        timestamptz locked_at
        timestamptz finished_at
    }

    ROOM_ACCESS_SECRETS {
        uuid room_id PK
        text pin_hash
        integer failed_pin_attempts
        timestamptz pin_locked_until
        timestamptz pin_updated_at
    }

    ROOM_INVITATIONS {
        uuid id PK
        uuid room_id FK
        uuid created_by_participant_id FK
        text token_hash UK
        integer max_uses
        integer uses_count
        timestamptz expires_at
        timestamptz revoked_at
        timestamptz created_at
    }

    ROOM_PARTICIPANTS {
        uuid id PK
        uuid room_id FK
        text participant_kind
        uuid user_id FK
        uuid guest_identity_id FK
        text role
        text status
        text display_name
        text short_name
        text color_token
        text avatar_url
        text ticket_participation_scope
        timestamptz ticket_scope_effective_from
        text confirmation_status
        timestamptz confirmed_at
        text left_handling_strategy
        timestamptz joined_at
        timestamptz left_at
    }

    ROOM_IDENTITY_CONFLICTS {
        uuid id PK
        uuid room_id FK
        uuid source_participant_id FK
        uuid target_participant_id FK
        uuid resolved_by_participant_id FK
        text conflict_reason
        text status
        text resolution_action
        jsonb conflict_details
        timestamptz created_at
        timestamptz resolved_at
    }

    TICKETS {
        uuid id PK
        uuid room_id FK
        uuid created_by_participant_id FK
        text title
        text merchant_name
        date ticket_date
        text status
        text photo_storage_path
        text photo_mime_type
        bigint photo_size_bytes
        timestamptz photo_uploaded_at
        timestamptz photo_expires_at
        timestamptz photo_deleted_at
        text ocr_status
        bigint items_subtotal_cents
        bigint declared_total_cents
        timestamptz created_at
        timestamptz updated_at
    }

    TICKET_PARTICIPANTS {
        uuid id PK
        uuid room_id FK
        uuid ticket_id FK
        uuid participant_id FK
        boolean is_eligible
        text inclusion_reason
        timestamptz created_at
    }

    TICKET_OCR_EXTRACTIONS {
        uuid id PK
        uuid room_id FK
        uuid ticket_id FK
        text ocr_provider
        jsonb ocr_raw_payload
        text ai_model
        jsonb ai_structured_payload
        numeric confidence_score
        text status
        text error_message
        timestamptz created_at
    }

    TICKET_REVISIONS {
        uuid id PK
        uuid room_id FK
        uuid ticket_id FK
        uuid edited_by_participant_id FK
        text change_summary
        jsonb before_snapshot
        jsonb after_snapshot
        timestamptz created_at
    }

    TICKET_ITEMS {
        uuid id PK
        uuid room_id FK
        uuid ticket_id FK
        text name
        text category
        text note
        bigint unit_price_cents
        numeric quantity
        text unit_of_measure
        bigint gross_total_cents
        bigint line_discount_cents
        bigint total_price_cents
        text promo_label
        integer display_order
        timestamptz created_at
        timestamptz updated_at
    }

    ITEM_CONSUMPTIONS {
        uuid id PK
        uuid room_id FK
        uuid ticket_id FK
        uuid ticket_item_id FK
        uuid participant_id FK
        uuid updated_by_participant_id FK
        numeric quantity
        text assignment_source
        text allocation_status
        timestamptz created_at
        timestamptz updated_at
    }

    MANUAL_EXPENSES {
        uuid id PK
        uuid room_id FK
        uuid ticket_id FK
        uuid created_by_participant_id FK
        text concept
        bigint amount_cents
        date expense_date
        timestamptz created_at
        timestamptz updated_at
    }

    MANUAL_EXPENSE_ALLOCATIONS {
        uuid id PK
        uuid room_id FK
        uuid manual_expense_id FK
        uuid participant_id FK
        bigint amount_cents
        timestamptz created_at
        timestamptz updated_at
    }

    ADDITIONAL_CONCEPTS {
        uuid id PK
        uuid room_id FK
        uuid ticket_id FK
        uuid created_by_participant_id FK
        text concept_type
        text label
        text input_mode
        numeric percentage_value
        bigint amount_cents
        text distribution_method
        timestamptz created_at
        timestamptz updated_at
    }

    ADDITIONAL_CONCEPT_ALLOCATIONS {
        uuid id PK
        uuid room_id FK
        uuid additional_concept_id FK
        uuid participant_id FK
        bigint base_amount_cents
        integer cent_adjustment_cents
        bigint final_allocated_cents
        boolean is_manual_override
        timestamptz updated_at
    }

    ROOM_BALANCE_SNAPSHOTS {
        uuid id PK
        uuid room_id UK
        uuid finalized_by_participant_id FK
        char3 currency
        bigint room_grand_total_cents
        bigint items_total_cents
        bigint manual_expenses_total_cents
        bigint taxes_total_cents
        bigint tips_total_cents
        bigint others_total_cents
        bigint discounts_total_cents
        integer snapshot_version
        timestamptz created_at
    }

    PARTICIPANT_BALANCE_SNAPSHOTS {
        uuid id PK
        uuid snapshot_id FK
        uuid room_id FK
        uuid participant_id FK
        text participant_name_snapshot
        text participant_color_snapshot
        bigint explicit_items_cents
        bigint leftover_items_cents
        bigint manual_expenses_cents
        bigint taxes_cents
        bigint tips_cents
        bigint others_cents
        bigint discounts_cents
        integer cent_adjustment_cents
        bigint total_due_cents
        jsonb breakdown_payload
        timestamptz created_at
    }

    ROOM_EVENTS {
        uuid id PK
        uuid room_id FK
        uuid actor_participant_id FK
        text actor_type
        text event_type
        text entity_type
        uuid entity_id
        jsonb payload
        timestamptz created_at
    }

    NOTIFICATIONS {
        uuid id PK
        uuid recipient_user_id FK
        uuid recipient_guest_id FK
        uuid room_id FK
        uuid event_id FK
        text notification_type
        text title
        text body
        text action_path
        timestamptz read_at
        timestamptz created_at
    }

    STORAGE_DELETION_QUEUE {
        uuid id PK
        text bucket_id
        text object_path
        text reason
        timestamptz scheduled_for
        integer attempts
        text last_error
        timestamptz processed_at
        timestamptz created_at
    }

    USERS ||--|| USER_PREFERENCES : "tiene preferencias"
    USERS ||--|| USER_STATISTICS : "acumula contadores"
    USERS ||--o{ USER_CURRENCY_STATISTICS : "acumula importes por divisa"
    USERS ||--o{ GUEST_IDENTITIES : "absorbe invitado"
    USERS ||--o{ ROOMS : "aloja como anfitrión registrado"
    USERS ||--o{ ROOM_PARTICIPANTS : "participa registrado"
    USERS ||--o{ NOTIFICATIONS : "recibe notificaciones"

    GUEST_IDENTITIES ||--o{ GUEST_SESSIONS : "mantiene sesiones"
    GUEST_IDENTITIES ||--o{ ROOM_PARTICIPANTS : "participa como invitado"
    GUEST_IDENTITIES ||--o{ NOTIFICATIONS : "recibe notificaciones"

    ROOMS ||--o| ROOM_ACCESS_SECRETS : "aisla hash de PIN"
    ROOMS ||--o{ ROOM_INVITATIONS : "genera enlaces"
    ROOMS ||--|{ ROOM_PARTICIPANTS : "contiene miembros"
    ROOMS ||--o{ ROOM_IDENTITY_CONFLICTS : "registra conflictos"
    ROOMS ||--o{ TICKETS : "agrupa tickets"
    ROOMS ||--o{ TICKET_PARTICIPANTS : "acota elegibilidad"
    ROOMS ||--o{ TICKET_OCR_EXTRACTIONS : "acota OCR"
    ROOMS ||--o{ TICKET_REVISIONS : "acota revisiones"
    ROOMS ||--o{ TICKET_ITEMS : "acota productos"
    ROOMS ||--o{ ITEM_CONSUMPTIONS : "acota consumos"
    ROOMS ||--o{ MANUAL_EXPENSES : "contiene gastos manuales"
    ROOMS ||--o{ MANUAL_EXPENSE_ALLOCATIONS : "acota asignaciones manuales"
    ROOMS ||--o{ ADDITIONAL_CONCEPTS : "contiene conceptos"
    ROOMS ||--o{ ADDITIONAL_CONCEPT_ALLOCATIONS : "acota asignaciones de concepto"
    ROOMS ||--o| ROOM_BALANCE_SNAPSHOTS : "congela balance al finalizar"
    ROOMS ||--o{ PARTICIPANT_BALANCE_SNAPSHOTS : "acota snapshots por miembro"
    ROOMS ||--o{ ROOM_EVENTS : "registra historial"
    ROOMS ||--o{ NOTIFICATIONS : "origina avisos"

    ROOM_PARTICIPANTS ||--o{ ROOM_INVITATIONS : "emite invitaciones"
    ROOM_PARTICIPANTS ||--o{ ROOM_IDENTITY_CONFLICTS : "origen conflicto"
    ROOM_PARTICIPANTS ||--o{ ROOM_IDENTITY_CONFLICTS : "destino conflicto"
    ROOM_PARTICIPANTS ||--o{ ROOM_IDENTITY_CONFLICTS : "resuelve conflicto"
    ROOM_PARTICIPANTS ||--o{ TICKETS : "crea tickets"
    ROOM_PARTICIPANTS ||--o{ TICKET_PARTICIPANTS : "es elegible en"
    ROOM_PARTICIPANTS ||--o{ TICKET_REVISIONS : "edita tickets"
    ROOM_PARTICIPANTS ||--o{ ITEM_CONSUMPTIONS : "consume explícitamente"
    ROOM_PARTICIPANTS ||--o{ ITEM_CONSUMPTIONS : "modifica consumo"
    ROOM_PARTICIPANTS ||--o{ MANUAL_EXPENSES : "crea gasto manual"
    ROOM_PARTICIPANTS ||--o{ MANUAL_EXPENSE_ALLOCATIONS : "asume gasto manual"
    ROOM_PARTICIPANTS ||--o{ ADDITIONAL_CONCEPTS : "crea concepto"
    ROOM_PARTICIPANTS ||--o{ ADDITIONAL_CONCEPT_ALLOCATIONS : "asume concepto manual"
    ROOM_PARTICIPANTS ||--o{ ROOM_BALANCE_SNAPSHOTS : "finaliza sala"
    ROOM_PARTICIPANTS ||--o{ PARTICIPANT_BALANCE_SNAPSHOTS : "congela total individual"
    ROOM_PARTICIPANTS ||--o{ ROOM_EVENTS : "ejecuta evento"

    TICKETS ||--o{ TICKET_PARTICIPANTS : "habilita participantes"
    TICKETS ||--o{ TICKET_OCR_EXTRACTIONS : "conserva OCR e IA"
    TICKETS ||--o{ TICKET_REVISIONS : "registra cambios"
    TICKETS ||--o{ TICKET_ITEMS : "contiene productos"
    TICKETS ||--o{ ITEM_CONSUMPTIONS : "acota consumo al ticket"
    TICKETS ||--o{ MANUAL_EXPENSES : "asocia gasto opcional"
    TICKETS ||--o{ ADDITIONAL_CONCEPTS : "aplica impuesto/propina/dto"

    TICKET_ITEMS ||--o{ ITEM_CONSUMPTIONS : "registra consumo explícito"
    TICKET_PARTICIPANTS ||--o{ ITEM_CONSUMPTIONS : "autoriza consumo elegible"

    MANUAL_EXPENSES ||--|{ MANUAL_EXPENSE_ALLOCATIONS : "asigna individualmente"
    ADDITIONAL_CONCEPTS ||--o{ ADDITIONAL_CONCEPT_ALLOCATIONS : "desglosa asignación manual"

    ROOM_BALANCE_SNAPSHOTS ||--|{ PARTICIPANT_BALANCE_SNAPSHOTS : "detalla por participante"

    ROOM_EVENTS ||--o{ NOTIFICATIONS : "dispara avisos"
```

---

## 2. Resumen de Cardinalidades y Garantías Compuestas

| Relación                                                             | Cardinalidad                | Clave compuesta / Regla de integridad                                                                                                                                |
| -------------------------------------------------------------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users` → `user_preferences` / `user_statistics`                     | `1 : 1`                     | Solo para usuarios registrados Clerk; creados en sincronización/onboarding.                                                                                          |
| `users` → `user_currency_statistics`                                 | `1 : 0..N`                  | `UNIQUE (user_id, currency)`: acumula históricos sin mezclar divisas tras purga de salas.                                                                            |
| `users` → `guest_identities`                                         | `1 : 0..N`                  | Un usuario registrado puede absorber identidades de invitado tras conversión verificada.                                                                             |
| `rooms` → `room_access_secrets`                                      | `1 : 0..1`                  | Obligatoria si `access_mode = 'por_codigo'`. Denegada por RLS a cualquier cliente.                                                                                   |
| `rooms` → `room_participants`                                        | `1 : 1..N`                  | `participant_kind` discrimina `registered` / `guest` / `managed`. Solo `registered` puede tener `role = 'host'`.                                                     |
| `rooms` → `room_identity_conflicts`                                  | `1 : 0..N`                  | Claves foráneas compuestas `(source_participant_id, room_id)` y `(target_participant_id, room_id)` garantizan misma sala.                                            |
| `tickets` ↔ `room_participants` (`ticket_participants`)              | `N : M`                     | Claves compuestas `(ticket_id, room_id)` y `(participant_id, room_id)` impiden mezclar salas distintas.                                                              |
| `ticket_items` → `item_consumptions`                                 | `1 : 0..N`                  | Claves compuestas a `ticket_items(id, ticket_id)`, `ticket_items(id, room_id)`, `room_participants(id, room_id)` y `ticket_participants(ticket_id, participant_id)`. |
| `manual_expenses` → `manual_expense_allocations`                     | `1 : 1..N`                  | Claves compuestas `(manual_expense_id, room_id)` y `(participant_id, room_id)` + trigger diferido `SUM = amount_cents`.                                              |
| `additional_concepts` → `additional_concept_allocations`             | `1 : 0..N`                  | Obligatoria si `distribution_method = 'manual'`; `ticket_id` nullable (`MATCH SIMPLE` con `room_id`).                                                                |
| `rooms` → `room_balance_snapshots` → `participant_balance_snapshots` | `1 : 0..1` → `1 : 1..N`     | Se genera atómicamente al pasar a `'finalizada'`; ambos enlaces garantizan `room_id` coincidente y permanecen inmutables hasta la purga a los 90 días.               |
| `tickets` → `storage_deletion_queue`                                 | Operacional (`desacoplada`) | Cola poblada por triggers/cron para borrar archivos mediante Supabase Storage API `remove()`.                                                                        |

## 3. Reglas operativas confirmadas (sin nuevas entidades)

Las siguientes decisiones complementan las relaciones del ERD y deben respetarse en las RPC y restricciones de negocio:

- Transferencia de anfitrión: solo a un participante activo `registered`. La operación actualiza de forma atómica `rooms.host_user_id` y los roles de `room_participants`, manteniendo un único anfitrión. No se puede transferir a `guest` ni `managed`.
- `release_consumptions`: elimina los consumos explícitos del participante, pero no modifica ni elimina sus filas de `manual_expense_allocations`.
- Reparto `equal` de conceptos adicionales: solo incluye participantes activos y elegibles con consumo neto de productos > 0 en el ámbito del concepto.
- Conceptos globales: cuando coexisten descuento global y propina porcentual global, el descuento se aplica primero y la propina se calcula sobre el importe neto posterior al descuento.
- Conflictos de identidad: el anfitrión puede revisarlos incluso en salas bloqueadas o finalizadas. En salas finalizadas, la resolución no puede modificar datos financieros ni snapshots.
- Seguridad operativa: 5 intentos fallidos de PIN activan bloqueo de 15 minutos; el aviso de purga se envía 7 días antes; las Signed URLs de fotografías caducan a los 15 minutos.

