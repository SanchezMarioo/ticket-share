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
├── balances/                 # Cálculo de saldos, deudas y liquidaciones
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
├── ai/                       # Cliente/adaptador de DeepSeek detrás de interfaz común
├── ocr/                      # Proveedor de OCR desacoplado detrás de interfaz común
└── storage/                  # Adaptadores auxiliares de almacenamiento (si aplica)
```

### Rutas en `app/` (orientativo para fases futuras)

```text
app/
├── (auth)/                   # Rutas públicas de autenticación (sign-in, sign-up)
├── (dashboard)/              # Rutas protegidas (dashboard, rooms, profile, etc.)
├── api/                      # Route Handlers (webhooks Clerk, endpoints específicos)
├── globals.css
├── layout.tsx
└── page.tsx
```
