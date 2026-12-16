# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Grupos de personas (amigos, compañeros, viajeros, comensales) que comparten cenas, comidas, viajes, compras compartidas o eventos y necesitan repartir los importes de uno o varios tickets según lo que cada persona consumió realmente.

## Product Purpose

TicketShare permite crear una sala compartida, incorporar uno o varios tickets, indicar qué productos y cantidades (enteras o fraccionadas) consumió cada participante y consultar el desglose exacto que corresponde asumir a cada persona, incluyendo impuestos, propinas, descuentos y ajustes de céntimos.

## Positioning

"Cada persona paga por lo que realmente consume." No es una aplicación de pagos, transferencias ni gestión de deudas: se centra exclusivamente en la claridad y trazabilidad del reparto producto por producto.

## Operating Context

Uso frecuente desde móvil en la mesa de un restaurante, cafetería o durante un viaje, combinado con consulta detallada y revisión desde tablet y escritorio. La mecánica gira en torno a salas compartidas, códigos de invitación, comandas/tickets con líneas de productos, estados de asignación (`asignadas`, `pendientes`, `listo`) y desgloses transparentes.

## Capabilities and Constraints

- Fase actual (prototipo visual y sistema de marca): datos simulados locales en sesión (`features/rooms/fixtures/mock-rooms.ts`), sin backend, sin autenticación Clerk, sin base de datos Supabase, sin OCR ni IA DeepSeek todavía.
- Pantallas incluidas: Landing pública (`/`), Dashboard (`/dashboard`), Asistente de creación de sala en 4 pasos (`/rooms/new`), Vista principal de sala (`/rooms/[roomId]`) y Vista de balance (`/rooms/[roomId]/balance`).
- Stack obligatorio: Next.js 16.5.2 (App Router), React 19.3.1, TypeScript estricto, Tailwind CSS 4.3.3 y componentes shadcn/ui.

## Brand Commitments

- Nombre de marca: **TicketShare**.
- Concepto visual: combinación de cultura gastronómica, diseño editorial contemporáneo (revistas gastronómicas, carteles modernos, diseño suizo) y tecnología precisa, con el ticket/comanda como elemento identitario (líneas térmicas, separadores discontinuos, numeraciones, etiquetas y totales).
- Tono de voz: directo, cercano, transparente y preciso en español.
