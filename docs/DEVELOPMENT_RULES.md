# Reglas y Convenciones de Desarrollo

Estas reglas son obligatorias para todo el código nuevo o modificado en TicketShare.

---

## 1. Principios de código y arquitectura

1. **Server Components por defecto:** toda página, layout y componente que no requiera estado local del navegador, efectos o manejadores de eventos debe ser un Server Component.
2. **Minimizar `'use client'`:** coloca `'use client'` únicamente en los componentes hoja interactivos que realmente lo necesiten. Nunca conviertas una página o layout completo en Client Component sin justificación.
3. **Separación UI / Negocio / Datos:**
   - Los componentes React no deben contener lógica de negocio compleja ni llamadas directas a clientes de base de datos o APIs externas.
   - La lógica de negocio debe residir en funciones puras o servicios dentro de `features/*/services/`.
   - El acceso a base de datos y storage debe quedar encapsulado en repositorios/queries.
4. **Archivos pequeños y cohesivos:** divide componentes largos o servicios complejos en módulos claros y reutilizables. Evita duplicar lógica.
5. **Sin invenciones:** no inventes campos de base de datos, reglas de reparto, estados ni requisitos que no hayan sido especificados en la tarea actual.

---

## 2. TypeScript estricto

- `tsconfig.json` mantiene `strict: true`, `noUncheckedIndexedAccess: true`, `noImplicitOverride: true` y `forceConsistentCasingInFileNames: true`.
- **Prohibido usar `any`.** Si un dato proviene de una fuente externa no tipada, usa `unknown` y valídalo con Zod antes de consumirlo.
- Prefiere `import type` para importaciones exclusivas de tipos.
- Utiliza el alias `@/*` para importaciones internas en lugar de rutas relativas profundas (`../../../`).
- Maneja explícitamente valores `undefined` al indexar arrays u objetos (`noUncheckedIndexedAccess`).

---

## 3. Validaciones y manejo de errores

- Toda entrada externa (formularios, Server Actions, Route Handlers, parámetros de búsqueda, respuestas de OCR/IA y variables de entorno) debe validarse con **Zod**.
- Para operaciones de mutación en Server Actions, devuelve resultados tipados mediante `ActionResult<TData, TError>` (`types/common.ts`) en lugar de lanzar errores no controlados para fallos esperados de validación o negocio.
- Nunca expongas mensajes internos de infraestructura, stack traces ni secretos en respuestas enviadas al cliente.

---

## 4. Variables de entorno y seguridad

- **Nunca** incluyas claves reales, tokens ni credenciales en el código fuente, documentación ni `.env.example`.
- Usa `.env.local` (ignorado por Git) para secretos locales. Si añades una variable nueva, actualiza siempre `.env.example` y el esquema correspondiente en `lib/env.ts`.
- Accede a variables mediante `getClientEnv()`, `getServerEnv()`, `requireClientEnv()` o `requireServerEnv()` en `lib/env.ts`.
- **Regla de Next.js para `NEXT_PUBLIC_*`:** solo las variables con prefijo `NEXT_PUBLIC_` están disponibles en el cliente y Next.js las sustituye estáticamente; nunca importes `getServerEnv()` ni variables privadas desde Client Components.
- **Autorización en servidor:** la ocultación en UI nunca sustituye la validación de permisos en el servidor.

---

## 5. Convenciones de estilo y nomenclatura

- **Archivos y carpetas:** `kebab-case` para carpetas y archivos de utilidades/módulos (por ejemplo, `ticket-parser.ts`, `room-balance.ts`); componentes React pueden usar `kebab-case.tsx` (convención recomendada de shadcn/ui, p. ej. `room-card.tsx`) de forma consistente en todo el proyecto.
- **Símbolos:** `PascalCase` para componentes, tipos e interfaces; `camelCase` para funciones, variables y hooks (`use*`); `UPPER_SNAKE_CASE` para constantes globales estáticas.
- **Formato:** Prettier (`.prettierrc`: comillas dobles, punto y coma, ancho 100, indentación de 2 espacios, LF).
- **Linter:** ESLint configurado en `eslint.config.mjs` con `eslint-config-next/core-web-vitals`, `eslint-config-next/typescript` y `eslint-config-prettier`.

---

## 6. Gestor de paquetes y verificación obligatoria

- **Gestor oficial:** `pnpm`. No generes `package-lock.json` ni `yarn.lock`.
- Antes de dar por terminada cualquier tarea de código, ejecuta:

  ```bash
  pnpm check
  pnpm build
  ```

- Cualquier nueva dependencia debe estar justificada por la fase en curso.

---

## 7. Convenciones específicas de Next.js 16

- Consulta `node_modules/next/dist/docs/` ante dudas de API de Next.js 16.
- Usa `await` al acceder a `params`, `searchParams`, `cookies()` y `headers()`.
- Usa `proxy.ts` (y no `middleware.ts`) cuando se implemente lógica previa a la petición.
- Ten en cuenta que `cacheComponents: true` está habilitado en `next.config.ts`.
