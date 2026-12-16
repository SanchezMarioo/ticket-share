# Dominio Financiero y Motor de Cálculo — TicketShare

Este documento describe la estructura modular, responsabilidades, invariantes matemáticos, contradicciones detectadas y gestión de decisiones pendientes del dominio financiero de **TicketShare**. Todo el núcleo es puro TypeScript + Zod, completamente desacoplado de React, Next.js, Supabase, Clerk o proveedores externos.

---

## 1. Estructura de Carpetas del Dominio

Siguiendo la convención `features/<modulo>/` de [PROJECT_STRUCTURE.md](./PROJECT_STRUCTURE.md):

```text
features/
├── products/
│   ├── schemas/product.schema.ts         # Validación de céntimos enteros, cantidades (<=4 dec) y promociones
│   ├── services/product-valuation.ts     # Conversión exacta a diezmilésimas (BigInt) y valoración neta
│   └── types/product.ts                  # Contratos Cents, Quantity y ProductLineItem (incl. 3x2 y peso)
├── consumptions/
│   ├── schemas/consumption.schema.ts     # Validación de consumos explícitos y estrategias de salida
│   ├── services/consumption-allocation.ts# Regla 6 (tope), Regla 7 (sobrantes), Regla 8/9 (salida configurable)
│   └── types/consumption.ts              # Contratos de consumo y ParticipantExitPolicy configurable
├── participants/
│   └── types/participant-policy.ts       # Discriminador registered/guest/managed + evaluadores de políticas
├── rooms/
│   └── types/room-domain.ts              # Contrato de sala productivo (4 estados, divisa ISO 4217, mutabilidad)
├── tickets/
│   └── types/ticket-domain.ts            # Contrato de ticket y elegibilidad ticket_participants
└── balances/
    ├── schemas/balance.schema.ts         # Esquemas Zod de conceptos, gastos manuales, políticas y entrada de sala
    ├── services/
    │   ├── cent-allocation.ts            # Algoritmo racional Hamilton (Resto Mayor) en BigInt sin floats
    │   ├── amount-calculator.ts          # Porcentajes exactos BigInt y desglose de ítem (explícito + sobrante)
    │   ├── distribution-methods.ts       # Métodos proportional, equal (scope configurable) y manual
    │   ├── additional-concepts.ts        # Conceptos por ticket/globales (orden configurable) y gastos manuales
    │   ├── ticket-balance.ts             # Orquestador y conciliación de balance por ticket
    │   ├── participant-balance.ts        # Agregador de balance completo por participante
    │   └── room-balance.ts               # Orquestador global de sala + invariantes y diagnósticos
    └── types/financial.ts                # Contratos de entrada, políticas configurables y resultados detallados
```

---

## 2. Responsabilidades por Módulo

1. **Productos y cantidades (`features/products/`):** modela precios netos de línea (`totalPriceCents` como verdad contable para ofertas `3x2`, descuentos directos de línea y balanzas), valida cantidades hasta 4 decimales (`NUMERIC(12, 4)`) mediante aritmética escalada en `BigInt` (`10_000n`) y protege reducciones de cantidad frente a consumos ya registrados.
2. **Consumos por participante (`features/consumptions/`):** valida asignaciones explícitas (`self_assigned` / `host_assigned`), prohíbe sobreasignaciones (`SUM <= product.quantity`) y calcula la cantidad sobrante (`leftoverQuantity`) que debe repartirse automáticamente sin crear filas sintéticas ni duplicar consumos.
3. **Reparto de céntimos (`features/balances/services/cent-allocation.ts`):** aplica el método del resto mayor (Hamilton) usando exclusivamente multiplicación/división/módulo en `BigInt` con desempate determinista `(remainder DESC, weight DESC, id ASC)`.
4. **Cálculo de importes (`features/balances/services/amount-calculator.ts`):** calcula importes porcentuales mediante redondeo entero half-up en `BigInt` y divide cada línea de producto en `explicitPoolCents` + `leftoverPoolCents = totalPriceCents - explicitPoolCents` garantizando conservación exacta al céntimo.
5. **Métodos de distribución (`features/balances/services/distribution-methods.ts`):** implementa `proportional`, `equal` (parametrizado por `equalDistributionScope`) y `manual` (verificando suma exacta).
6. **Conceptos adicionales (`features/balances/services/additional-concepts.ts`):** resuelve `tax`, `discount`, `tip` y `other` tanto por ticket como globales (`ticketId = null`), aplicando orden configurable descuento -> propina porcentual y evitando doble contabilización entre tickets; también valida gastos manuales individuales (Regla 10).
7. **Balance por ticket (`features/balances/services/ticket-balance.ts`):** agrega productos, sobrantes, gastos manuales y conceptos de un ticket concreto y calcula su desviación frente a `declaredTotalCents`.
8. **Balance por participante (`features/balances/services/participant-balance.ts`):** consolida todos los tickets más los gastos manuales y conceptos globales asignados a cada persona, acumulando su delta neto de céntimos con signo correcto (los descuentos ajustan en negativo).
9. **Balance global de sala (`features/balances/services/room-balance.ts`):** punto único de entrada puro (`calculateRoomBalance`) que valida la entrada con Zod, ejecuta todo el cálculo multi-ticket + global y verifica `reconciliationDeltaCents`.

---

## 3. Contradicciones Detectadas en el Repositorio

Durante la auditoría previa del repositorio se detectaron tres divergencias documentales/técnicas (sin modificar UI ni código existente fuera del alcance):

1. **[PROJECT_STRUCTURE.md](./PROJECT_STRUCTURE.md#L63) y [ROADMAP.md](./ROADMAP.md#L39) frente a [PRODUCT.md](../PRODUCT.md#L19):** los dos primeros mencionan _"cálculo de saldos, deudas y liquidaciones"_, mientras `PRODUCT.md`, `AGENTS.md` y la Regla 14 prohíben expresamente gestionar deudas, transferencias o liquidaciones. El motor implementado en `features/balances/` calcula únicamente el reparto asumido por cada participante (`totalDueCents`), sin pagos ni deudas entre usuarios.
2. **Prototipo UI (`features/rooms/types/demo-room.ts` y `features/rooms/services/room-preview.ts`) frente a las reglas definitivas de dominio:**
   - `DemoRoom` utiliza estados `en_curso | pendiente_revision | completada` en lugar de `abierta | pendiente_revision | bloqueada | finalizada`.
   - `room-preview.ts` deja importes sin asignar (`unassignedItemsCents`) en lugar de distribuir el sobrante automáticamente (Regla 7), usa multiplicación en coma flotante `Math.round` para cantidades fraccionarias y no incluye ofertas `3x2`, `manual_expenses`, elegibilidad por ticket ni conceptos globales de sala. El prototipo visual se mantiene intacto según las restricciones actuales.
3. **[DATABASE_DESIGN_TICKETSHARE_CLOSED_DECISIONS.md](./DATABASE_DESIGN_TICKETSHARE_CLOSED_DECISIONS.md#L860-L870) frente a la directriz de decisiones abiertas:** ese documento daba por cerradas cinco decisiones operativas (consumo cero en repartos `equal`, transferencia de anfitrión, conservación de asignaciones manuales al liberar consumos, conflictos en salas cerradas y orden descuento -> propina global). Dado que el requisito vigente exige mantenerlas configurables antes de cerrarlas definitivamente, los contratos de TypeScript/Zod aquí creados **no fijan un único comportamiento por código**, sino que exponen políticas explícitas inyectables.

---

## 4. Decisiones Pendientes y Consecuencias Técnicas

| Decisión abierta                                                                | Parámetro configurable diseñado                                                                                     | Consecuencia técnica al cerrarse en fases futuras                                                                                                                                              |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Participantes con consumo `0` en repartos `equal` de conceptos (**confirmada**) | `policy.equalDistributionScope`: `'all_eligible_active'` (fijada por defecto y validada en servicios)               | Confirmada: el reparto `equal` incluye a todos los participantes activos y elegibles del ámbito correspondiente, independientemente de su consumo.                                             |
| Transferencia del rol de anfitrión                                              | `HostTransferPolicy.mode`: `'disabled'` \| `'registered_active_only'` en `participant-policy.ts`                    | Si se habilita, solo requiere exponer la RPC transaccional que intercambia `rooms.host_user_id` y `room_participants.role`; los cálculos financieros no cambian.                               |
| Asignaciones manuales al liberar consumos de un participante que sale           | `ParticipantExitPolicy.manualExpensesOnRelease`: `'preserve_manual_allocations'` \| `'require_manual_reassignment'` | Si se exige reasignación, la salida del participante deberá bloquear el cierre o requerir reajuste en `manual_expense_allocations` antes de finalizar la sala.                                 |
| Resolución de conflictos de identidad en salas bloqueadas o finalizadas         | `ClosedRoomConflictPolicy` (`onLockedRoom`, `onFinalizedRoom`) en `participant-policy.ts`                           | Si solo permite auditoría de identidad en salas cerradas, los snapshots inmutables permanecen intactos; si permitiera recálculo en `'bloqueada'`, el servidor deberá recomputar tras revisión. |
| Orden entre descuento global y propina/recargo porcentual global                | `policy.globalConceptPercentageOrder`: `'discount_then_tip'` \| `'independent_items_subtotal'`                      | Cambia exclusivamente la base sobre la que `resolveAdditionalConceptGroup` calcula porcentajes globales sin alterar la estructura de `additional_concepts`.                                    |

---

## 5. Estado y Justificación de Vitest

- **Estado actual:** `vitest` **no** está instalado en [package.json](../package.json) ni aprobado explícitamente todavía en [AGENTS.md](../AGENTS.md) o [ARCHITECTURE.md](./ARCHITECTURE.md) (donde el stack oficial solo cita ESLint + Prettier en calidad, aunque [ROADMAP.md](./ROADMAP.md#L39) prevé pruebas unitarias sobre `features/balances/` en Fase 4).
- **Decisión aplicada en esta tarea:** respetando [AGENTS.md](../AGENTS.md#L89) (_"Cualquier cambio arquitectónico debe justificarse explícitamente y reflejarse en `docs/ARCHITECTURE.md` si se aprueba"_) y la restricción de no añadir dependencias sin aprobación en la arquitectura, no se ha instalado `vitest` ni añadido suites dependientes de `vitest` al repositorio.
- **Justificación técnica para aprobar su incorporación:** `vitest` aporta ejecución nativa de alias `@/*` de `tsconfig.json`, aislamiento puro sin DOM y validación rápida de invariantes críticos en el motor financiero (redondeo Hamilton, cero coma flotante, ofertas `3x2`, sobrantes y salidas), con impacto nulo en el bundle de producción (`devDependency`). Su adopción formal requiere aprobar la actualización de [ARCHITECTURE.md](./ARCHITECTURE.md) y `package.json`.
