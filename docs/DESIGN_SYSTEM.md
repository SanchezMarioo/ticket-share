# Sistema de Diseño e Identidad Visual — TicketShare

> **Concepto rector: "La Mesa & La Comanda"** — Cultura gastronómica contemporánea + diseño editorial suizo + precisión numérica de ticket térmico.

---

## 1. Dirección artística y concepto creativo

TicketShare no es un panel bancario ni un gestor de deudas: es la prolongación digital de compartir una mesa y revisar la cuenta juntos. La nueva identidad rompe con los tonos genéricos de plantilla SaaS combinando tres referentes:

1. **Cultura gastronómica independiente:** cartas impresas, sellos de cocina, comandas numeradas, mesas compartidas y calidez de bistró moderno.
2. **Diseño editorial y suizo:** tipografía expresiva con personalidad en titulares, contrastes fuertes de escala, asimetría intencionada, filetes finos y jerarquías limpias sin abuso de tarjetas idénticas.
3. **El ticket como elemento gráfico identitario:** perforaciones sutiles, líneas discontinuas térmicas (`border-dashed`), muescas laterales de corte, líneas de puntos guía entre producto e importe (`ThermalLeader`) y sellos tipográficos (`ComandaStamp`), aplicados con mesura para dar carácter sin caer en una imitación literal o recargada.

---

## 2. Paleta cromática y tokens (`app/globals.css`)

### Superficies y tintas

| Token                     | Hex       | Rol                                                                          | Justificación                                                                                                  |
| ------------------------- | --------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `--background`            | `#F6F1E7` | **Crema Editorial** (lienzo general)                                         | Aporta calidez de papel de carta y diferencia claramente el entorno de la aplicación.                          |
| `--card` / `--popover`    | `#FFFDF9` | **Papel Comanda** (tickets, filas activas, diálogos)                         | Contraste limpio sobre crema editorial sin blanco clínico; delimitado por borde tinta suave.                   |
| `--secondary` / `--muted` | `#EDE5D6` | **Crema Tostada** (barra lateral, franjas de apoyo, encabezados secundarios) | Permite separar zonas estructurales sin añadir tarjetas con sombra.                                            |
| `--ink`                   | `#1A2744` | **Azul Tinta** (color secundario de contraste y autoridad)                   | Evoca tinta de sello y pluma sobre papel; protagoniza bandas de alto contraste, sellos y acciones secundarias. |
| `--foreground`            | `#151B29` | **Tinta Profunda** (texto principal e importes)                              | Contraste `> 13:1` sobre `#FFFDF9` y `#F6F1E7`.                                                                |
| `--muted-foreground`      | `#525B6E` | **Tinta Suave** (metadatos y subtítulos)                                     | Contraste `> 5.8:1` (WCAG AA).                                                                                 |
| `--border`                | `#DDD3C1` | **Filete Editorial** (bordes finos y separadores)                            | Mantiene el ritmo de cuadrícula sin peso visual excesivo.                                                      |
| `--border-strong`         | `#B8AD99` | **Filete Marcado** (hover y controles interactivos)                          | —                                                                                                              |

### Color principal de marca

| Token              | Hex       | Rol                                         | Contraste                                                                                           |
| ------------------ | --------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `--primary`        | `#D1381F` | **Rojo Tomate / Vermellón Bistrot**         | `~5.05:1` con texto blanco `#FFFFFF` (WCAG AA). Evoca sellos de cocina, sabor y energía compartida. |
| `--primary-hover`  | `#B22B16` | Hover de acciones primarias                 | Refuerza respuesta táctil.                                                                          |
| `--primary-subtle` | `#FCEAE5` | Tinte suave para selecciones y foco de fila | Permite destacar sin saturar.                                                                       |

### Colores semánticos de estado

| Estado                      | Base      | Superficie | Borde     | Uso                                                                      |
| --------------------------- | --------- | ---------- | --------- | ------------------------------------------------------------------------ |
| **Oliva Mesa (`success`)**  | `#2E6B3E` | `#E8F3EB`  | `#B8DBC1` | Producto 100% asignado, participante terminado (`Listo`), sala cuadrada. |
| **Azafrán (`warning`)**     | `#B86B00` | `#FDF3DF`  | `#F2D492` | Unidades pendientes de asignar o sala pendiente de revisión.             |
| **Granate (`destructive`)** | `#B01C2E` | `#FDECEF`  | `#F5BFC6` | Exceso de asignación, errores de formulario o estado de fallo simulado.  |
| **Cobalto (`info`)**        | `#1E4D8C` | `#E8F0FA`  | `#BDD2F0` | Sala en curso o información de cálculo.                                  |

### Paleta identificativa de participantes (8 tintas accesibles)

Todas garantizan `>= 4.9:1` con texto blanco `#FFFFFF` en el avatar:

1. **Tomate** (`#D1381F` / `#FCEAE5`)
2. **Azul Tinta** (`#1A2744` / `#E9EEF7`)
3. **Oliva** (`#2E6B3E` / `#E8F3EB`)
4. **Terracota** (`#9A4D10` / `#FBEEE3`)
5. **Higo** (`#6B2D73` / `#F5ECF7`)
6. **Cerámica** (`#0F6275` / `#E6F4F7`)
7. **Vino** (`#9E1F46` / `#FCEBF0`)
8. **Laurel** (`#4A5522` / `#EFF3E4`)

---

## 3. Sistema tipográfico (3 voces complementarias)

1. **Titulares expresivos (`--font-display`):** **`Bricolage Grotesque`** (`600`, `700`, `800`). Grotesca con carácter editorial, trampas de tinta cálidas y gran presencia en titulares de landing, nombres de sala y cifras protagonistas de balance.
2. **Interfaz y lectura (`--font-sans`):** **`Public Sans`** (`400`, `500`, `600`, `700`). Diseño suizo contemporáneo, alta legibilidad en botones, controles móviles, descripciones y listados densos.
3. **Ticket y datos tabulares (`--font-mono`):** **`IBM Plex Mono`** (`400`, `500`, `600`). Códigos de sala (`TS-4829`), numeraciones de comanda (`N.º 01`), unidades (`×0,5`), precios unitarios, impuestos y subtotales en euros con `font-variant-numeric: tabular-nums`.

---

## 4. Lenguaje gráfico y componentes de marca (`components/brand/`)

- **`TicketShell`:** contenedor en Papel Comanda (`#FFFDF9`) con diente serrado SVG opcional (superior o inferior) y muescas laterales para representar piezas clave de ticket sin saturar el resto de la UI.
- **`TicketDivider`:** separador térmico discontinuo (`border-dashed`) con recortes semicirculares laterales que evocan el troquelado de una cuenta.
- **`ComandaStamp`:** sello tipográfico en `IBM Plex Mono` con doble marco o estilo tampón (`CUADRADO`, `MESA ABIERTA`, `TS-4829`).
- **`ThermalLeader`:** fila de desglose con línea de puntos guía entre concepto e importe para lectura instantánea en tickets y balances.
- **`EditorialTableIllustration`:** ilustraciones vectoriales bicolores propias (sin emojis ni arte genérico 3D) para estados vacíos y narrativa editorial.

---

## 5. Microinteracciones y accesibilidad

- Curva estándar de llegada `cubic-bezier(0.16, 1, 0.3, 1)` (`150–260 ms`) en aperturas de desgloses, cambios de paso y botones táctiles.
- Resaltado discreto (`animate-amount-pop`) cuando cambia un importe o cantidad asignada.
- Respeto explícito a `@media (prefers-reduced-motion: reduce)`: elimina desplazamientos espaciales manteniendo cambios legibles de color y opacidad.
