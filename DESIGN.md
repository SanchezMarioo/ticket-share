---
name: TicketShare
description: "La Mesa & La Comanda — Identidad editorial gastronómica con precisión de ticket térmico para repartir gastos por consumo."
colors:
  primary: "#d1381f"
  primary-hover: "#b22b16"
  primary-subtle: "#fceae5"
  ink: "#1a2744"
  ink-soft: "#e9eef7"
  background: "#f6f1e7"
  paper: "#fffdf9"
  secondary: "#ede5d6"
  text-main: "#151b29"
  text-muted: "#525b6e"
  border: "#ddd3c1"
  success: "#2e6b3e"
  warning: "#b86b00"
  destructive: "#b01c2e"
  info: "#1e4d8c"
typography:
  display:
    fontFamily: "Bricolage Grotesque, sans-serif"
    fontWeight: 700
    lineHeight: 1.06
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Public Sans, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.5
  mono:
    fontFamily: "IBM Plex Mono, monospace"
    fontWeight: 500
    fontFeature: "tabular-nums"
rounded:
  sm: "6px"
  md: "10px"
  lg: "14px"
spacing:
  sm: "8px"
  md: "16px"
  lg: "24px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.paper}"
    rounded: "{rounded.md}"
    padding: "10px 20px"
---

# Design System: TicketShare

## Overview

**Creative North Star: "La Mesa & La Comanda"**

TicketShare reinterpreta la cuenta compartida de restaurante y la gráfica editorial contemporánea en una interfaz web rápida y precisa. El lienzo en Crema Editorial (`#f6f1e7`) aloja hojas de Papel Comanda (`#fffdf9`), tintas en Azul Tinta (`#1a2744`) y acentos cálidos en Rojo Tomate (`#d1381f`).

## Colors

- **Rojo Tomate (`#d1381f`):** acciones principales, paso activo, indicadores de consumo propio.
- **Azul Tinta (`#1a2744`):** contraste estructural, bandas editoriales, sellos de comanda y tipografía principal (`#151b29`).
- **Crema Editorial (`#f6f1e7`) & Papel Comanda (`#fffdf9`):** jerarquía clara entre mesa/entorno y ticket activo.

## Typography

Combinación de **Bricolage Grotesque** (titulares y cifras protagonistas), **Public Sans** (interfaz y formularios) e **IBM Plex Mono** (códigos, unidades, importes y leader lines de ticket).

## Layout & Shapes

Composiciones asimétricas (7/5 y 8/4), separación por filetes finos (`#ddd3c1`), divisores térmicos discontinuos con muescas laterales (`TicketDivider`) y bordes serrados reservados exclusivamente para slips de ticket.

## Do's and Don'ts

### Do:

- **Do** mantener todos los importes y cantidades con `tabular-nums` en `IBM Plex Mono` o `font-display` tabular.
- **Do** respetar `@media (prefers-reduced-motion: reduce)` en todas las microinteracciones.

### Don't:

- **Don't** usar gradientes decorativos, glassmorphism o tarjetas idénticas en rejilla para sustituir jerarquía tipográfica.
- **Don't** introducir terminología de pagos o gestión de deudas.
