# TicketShare

Aplicación web responsive para repartir gastos entre varias personas según los productos y cantidades consumidas en cada ticket.

> **Estado actual:** Fase 1 (Preparación y Arquitectura). La estructura base, las convenciones, la validación de entorno y la documentación técnica están listas; las funcionalidades de negocio se implementarán en fases posteriores.

---

## Stack tecnológico

| Capa                              | Tecnología                                    | Versión base     |
| --------------------------------- | --------------------------------------------- | ---------------- |
| Framework                         | Next.js (App Router, Turbopack)               | `16.5.2`         |
| UI Runtime                        | React / React DOM                             | `19.3.1`         |
| Lenguaje                          | TypeScript (modo estricto)                    | `^5`             |
| Estilos y componentes             | Tailwind CSS + shadcn/ui (`components.json`)  | `4.3.3`          |
| Validación                        | Zod                                           | `4.6.7`          |
| Base de datos, Storage y Realtime | Supabase _(integración en fases posteriores)_ | —                |
| Autenticación                     | Clerk _(integración en fases posteriores)_    | —                |
| Calidad y formato                 | ESLint + Prettier                             | `^10` / `3.10.3` |

---

## Requisitos previos

- **Node.js:** `20.9+` (probado con `v24.21.0`).
- **Gestor de paquetes:** `pnpm` (`v12.4.1` o compatible). El proyecto está estandarizado sobre `pnpm`.

---

## Instalación y puesta en marcha

1. Instalar dependencias:

   ```bash
   pnpm install
   ```

2. Crear el archivo local de variables de entorno a partir de la plantilla:

   ```bash
   cp .env.example .env.local
   ```

   En esta fase no es necesario rellenar claves reales de Clerk, Supabase ni OCR/IA para compilar o ejecutar el esqueleto inicial.

3. Iniciar el servidor de desarrollo:

   ```bash
   pnpm dev
   ```

4. Abrir [http://localhost:3000](http://localhost:3000) en el navegador.

---

## Scripts disponibles

| Comando             | Descripción                                                             |
| ------------------- | ----------------------------------------------------------------------- |
| `pnpm dev`          | Inicia el servidor de desarrollo de Next.js con Turbopack.              |
| `pnpm build`        | Genera la compilación de producción y ejecuta la verificación de tipos. |
| `pnpm start`        | Inicia la aplicación compilada en modo producción.                      |
| `pnpm lint`         | Ejecuta ESLint sobre todo el repositorio.                               |
| `pnpm typecheck`    | Ejecuta `tsc --noEmit` en modo estricto.                                |
| `pnpm format`       | Formatea el código con Prettier.                                        |
| `pnpm format:check` | Comprueba que el código cumple el formato de Prettier.                  |
| `pnpm check`        | Ejecuta en secuencia `lint`, `typecheck` y `format:check`.              |

---

## Documentación del proyecto

- [Arquitectura general](docs/ARCHITECTURE.md)
- [Estructura de carpetas](docs/PROJECT_STRUCTURE.md)
- [Reglas y convenciones de desarrollo](docs/DEVELOPMENT_RULES.md)
- [Hoja de ruta (Roadmap)](docs/ROADMAP.md)
- [Instrucciones permanentes para agentes de IA](AGENTS.md)
