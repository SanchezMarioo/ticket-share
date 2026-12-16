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
- **Autenticación y autorización (`lib/auth/`, `proxy.ts`):** Clerk gestiona la identidad del usuario. `proxy.ts` inicializa la sesión sin proteger rutas globalmente; la integración de datos usa `auth()` verificado en servidor. La autorización de negocio se aplicará en guards de Server Components / Server Actions / Route Handlers y políticas de base de datos cuando se implementen esas funcionalidades.
- **Supabase Third-Party Auth (`lib/supabase/`):** `server.ts` sirve a Server Components, Route Handlers y Server Actions y solicita el token Clerk de la sesión verificada en cada llamada; `browser.ts` expone un hook de cliente que obtiene el token con `useAuth()`. Ambos utilizan solo la clave pública de Supabase y nunca una clave `service_role`.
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
