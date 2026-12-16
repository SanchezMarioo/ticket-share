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

## Fase 2: Identidad, Base de Datos y Shell de Aplicación

- Integración de **Clerk** para autenticación y protección de rutas (`proxy.ts`, helpers en `lib/auth/`).
- Configuración de **Supabase** (clientes de servidor y cliente, tipado de base de datos).
- Definición del esquema inicial en Supabase PostgreSQL y políticas de seguridad.
- Instalación de componentes base de **shadcn/ui** y layout responsive principal (navegación, `dashboard` inicial y `profile`).

---

## Fase 3: Salas y Participantes

- Creación, listado, edición y gestión de **salas** (`features/rooms/`).
- Gestión de **participantes** por sala e invitaciones/accesos (`features/participants/`).
- Control de autorización por pertenencia a la sala en todas las acciones y consultas.

---

## Fase 4: Tickets, Productos, Consumos y Balances

- Subida y almacenamiento seguro de tickets en **Supabase Storage** (`features/tickets/`).
- Gestión de **productos** dentro de un ticket (`features/products/`).
- Registro de **consumos** (productos y cantidades consumidas por participante) (`features/consumptions/`).
- Motor puro de cálculo de **balances** y liquidaciones (`features/balances/`), cubierto con pruebas unitarias.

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
