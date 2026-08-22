# Design - Lens Facet

A locked design system for the Facet WebUI. Extend this file when the system grows;
do not invent a new visual language per page.

## Genre

Modern-minimal operational software. The product is a visible and controllable
surface for the Lens runtime, not a marketing site.

## Macrostructure Family

- Primary app: Harness-first Session workbench. New Task and the active Session
  conversation are the first surface; the persistent left rail shows only
  Workspace -> Task -> Session.
- Session inspector: Session runtime, Context, Agents/Subagents, Runs and Calls
  stay beside the active conversation. Agent management never appears as a
  fourth level in the left rail. Workspace Files remain a Workspace concern.
- Control center: Runtime, Tasks, History, Results, Config, Capabilities,
  Integrations and APIs remain bounded secondary pages for full backend
  coverage and diagnosis.
- Operations pages: Instrument Panel. Dense facts first, bounded tables second,
  JSON inspectors last.
- Reference pages: Catalog Table. Search, filters, stable rows, and detail panes.

## Theme

The canonical tokens live in `tokens.css`. Dark appearance is the default;
light appearance is an explicit preference. Signal green is reserved for primary
actions and healthy state, not decoration.

## Typography

- Display: Arial Narrow / Roboto Condensed / Segoe UI, normal style.
- Body: Segoe UI / Noto Sans, normal style.
- Mono: Cascadia Code / SFMono-Regular / Consolas.
- Display tracking is neutral; headings are roman.

## Spacing And Motion

Spacing uses the named 4-point scale in `tokens.css`. Motion is cut by default:
only small opacity/transform feedback such as pending spinners are allowed.
Reduced-motion users receive no essential motion.

## Interaction Rules

- Primary commands are explicit buttons with icons plus text.
- Destructive or high-authority mutations require explicit user action and expose
  server errors without retry loops.
- CAS revisions and idempotency keys must be visible enough for diagnosis.
- Server state comes from queries and SSE invalidation; optimistic writes do not
  replace committed server facts.
- Every control has hover, focus-visible, active, disabled, pending, empty,
  error, and success treatment where the state is meaningful.

## Coverage Principle

All registered backend routes have a named domain page or a bounded route console.
High-frequency runtime capabilities get purpose-built controls. Low-frequency or
advanced HTTP capabilities remain reachable through the API console. The console
is a safety net for contract completeness, not a substitute for usable workflows.
Required routes that the backend has not adopted are labeled as required rather
than silently hidden.
