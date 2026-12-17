# Estructura del Proyecto

## 1. Estructura actual (Fase 1)

```text
ticket-share/
├── app/                      # Next.js App Router (layouts, páginas, estilos globales)
│   ├── favicon.ico
│   ├── globals.css           # Entrada principal de Tailwind CSS v4
│   ├── layout.tsx            # RootLayout (fuentes Geist y metadatos base)
│   └── page.tsx              # Página inicial base
├── components/               # Componentes UI reutilizables (sin lógica de negocio)
│   ├── layout/               # Cabecera, navegación, shell de aplicación (futuro)
│   ├── shared/               # Componentes genéricos reutilizables (futuro)
│   └── ui/                   # Primitivos de shadcn/ui (futuro)
├── docs/                     # Documentación técnica y decisiones de arquitectura
│   ├── ARCHITECTURE.md
│   ├── DEVELOPMENT_RULES.md
│   ├── PROJECT_STRUCTURE.md
│   └── ROADMAP.md
├── features/                 # Módulos funcionales de dominio (vacío hasta Fase 2+)
├── hooks/                    # Hooks reutilizables de React (client-side, futuro)
├── lib/                      # Utilidades transversales y configuración base
│   ├── auth/                 # Helpers de Clerk y sesión verificada
│   ├── constants/            # Constantes globales (futuro)
│   ├── supabase/             # Clientes Supabase server/browser con token Clerk
│   ├── env.ts                # Validación estricta de variables de entorno con Zod
│   ├── formatters.ts         # Formateo puro de divisas, cantidades y fechas relativas
│   └── utils.ts              # Helper `cn()` para Tailwind y shadcn/ui
├── public/                   # Recursos estáticos públicos
├── server/                   # Orquestación o helpers exclusivos de servidor (futuro)
├── services/                 # Adaptadores de servicios externos: OCR, IA (futuro)
├── types/                    # Contratos y tipos TypeScript globales
│   ├── common.ts             # Tipos genéricos (`ActionResult`, `PaginatedResult`)
│   └── index.ts
├── validations/              # Esquemas Zod transversales
│   ├── common.ts             # Esquemas genéricos reutilizables
│   └── index.ts
├── .editorconfig             # Consistencia de indentación y finales de línea
├── .env.example              # Plantilla de variables de entorno (sin secretos)
├── .gitignore                # Exclusiones de Git (mantiene `.env.example` versionado)
├── .prettierignore           # Exclusiones de Prettier
├── .prettierrc               # Reglas de formato consistentes
├── AGENTS.md                 # Instrucciones permanentes para agentes de IA
├── components.json           # Configuración de shadcn/ui
├── eslint.config.mjs         # Configuración Flat de ESLint + Next + Prettier
├── next.config.ts            # Configuración de Next.js 16 (Turbopack, Cache Components)
├── package.json              # Dependencias y scripts del proyecto
├── pnpm-lock.yaml            # Lockfile oficial de pnpm
├── pnpm-workspace.yaml       # Configuración de pnpm
├── README.md                 # Guía rápida de instalación y comandos
└── tsconfig.json             # TypeScript en modo estricto y alias `@/*`
```

---

## 2. Estructura objetivo por módulos (Fases 2+)

Cuando se implementen las funcionalidades de negocio en fases posteriores, `features/` y `services/` crecerán siguiendo esta convención uniforme:

```text
features/
├── ai/                       # Flujos asistidos por IA sobre tickets/productos
├── balances/                 # Cálculo de reparto, conceptos adicionales (descuentos, IVA, propinas, extras) y preparación del cierre de sala
├── consumptions/             # Asignación de productos y cantidades por participante
├── dashboard/                # Resumen de actividad y acceso rápido a salas
├── notifications/            # Notificaciones de sala, cambios y actividad
├── ocr/                      # Flujo de captura/revisión de lectura OCR de tickets
├── participants/             # Invitación, roles y gestión de participantes en salas
├── products/                 # Ítems extraídos o editados dentro de un ticket
├── profile/                  # Perfil y preferencias del usuario autenticado
├── rooms/                    # Creación, configuración y estado de salas
└── tickets/                  # Subida, ciclo de vida y detalle de tickets
```

### Anatomía interna recomendada de cada feature

Cada módulo en `features/<nombre>/` podrá incluir solo las subcarpetas que necesite:

```text
features/<nombre>/
├── actions/                  # Server Actions (validación + auth + llamada a servicio)
├── components/               # UI específica del módulo (RSC por defecto)
├── queries/                  # Consultas de lectura para Server Components
├── repositories/             # Acceso a datos (Supabase PostgreSQL / Storage)
├── schemas/                  # Esquemas de validación Zod del módulo
├── services/                 # Lógica de negocio pura del módulo
└── types/                    # Tipos e interfaces propios del módulo
```

### Servicios externos (`services/`)

```text
services/
├── ai/                       # Cliente/adaptador de DeepSeek Flash (`deepseek-ticket-parser.ts`) para estructurar texto OCR
├── ocr/                      # Cliente nativo de DeepSeek OCR (`deepseek-ocr-provider.ts`, `POST /v1/tools/ocr`)
└── storage/                  # Adaptadores auxiliares de almacenamiento (si aplica)
```

### Rutas actuales y planificadas en `app/`

```text
app/
├── (auth)/                   # Flujos propios de autenticación Clerk (sign-in, sign-up, forgot-password, verify-email)
├── sso-callback/             # Retorno intermedio OAuth (Google / Apple) con sincronización JIT
├── rooms/
│   └── join/                 # Entrada pública a salas (/rooms/join?code=... o ?token=...) previa a exigir login
├── (workspace)/              # Rutas privadas protegidas por proxy.ts (Clerk o ts_guest_session en /rooms/[roomId] y /rooms/[roomId]/balance)
│   ├── dashboard/            # Dashboard real conectado a Supabase (SSR con Suspense + recarga API)
│   └── rooms/                # Rutas reales de salas (new, [roomId], [roomId]/balance con balances provisionales, confirmaciones y snapshots definitivos)
├── api/
│   ├── auth/sync/            # Endpoint POST protegido para sincronización JIT Clerk -> public.users y conversión de invitado
│   ├── dashboard/            # Endpoint GET autenticado para resumen y salas reales del usuario
│   ├── profile/              # Endpoint GET autenticado para perfil, preferencias y estadísticas
│   ├── rooms/[roomId]/tickets/[ticketId]/photo/ # Subida binaria autenticada de fotos/PDFs a bucket privado ticket-photos
│   └── webhooks/clerk/       # Route Handler Svix público para webhooks Clerk
├── globals.css
├── layout.tsx
└── page.tsx                  # Landing editorial estática sin dependencias de workspace simulado
```

### Utilidades de seguridad (`lib/security/`)

- `lib/security/turnstile.ts`: verificación servidor-a-servidor de tokens Cloudflare Turnstile antes de emitir identidades o sesiones de invitado.
