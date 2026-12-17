# Sunday Blooper Reel

Failball's visual foundation is a warm, editorial clubhouse: chalk and paper,
deep green-black ink, and a penalty-flag amber action. It intentionally uses the
same light palette regardless of the operating system's appearance preference.

## Semantic roles

`src/app/tokens.css` owns the palette. Use role names instead of new hex values:

| Role | Use |
| --- | --- |
| `surface-canvas`, `surface-paper`, `surface-chalk`, `surface-muted` | Page, card, inset, hover |
| `ink`, `ink-secondary`, `ink-muted` | Primary, secondary, supporting text |
| `accent`, `accent-hover`, `accent-ink` | Primary action, hover, links on light surfaces |
| `border-subtle`, `border-control`, `focus-ring` | Structure, input boundary, keyboard focus |
| `status-*-surface`, `status-*-ink` | Paired score/status backgrounds and text |

Amber is a background accent, **not** small text on paper. Primary actions use
ink text on amber. All normal-text pairs are checked at 4.5:1; control boundaries
and focus rings at 3:1 in `tests/design-tokens.test.ts`.

## Shared foundations

`src/components/ui.tsx` provides Button, Card, Input, Badge, and EmptyState.
Equivalent `ui-*` component classes support links and semantic section/list
elements without changing their roles. Tables and form controls inherit shared
base treatments; `ui-modal` and `ui-modal-backdrop` style existing dialog behavior.
Don't replace functional dialog/navigation semantics for styling alone.

Scores use `score` (Geist Mono and tabular numerals); tables use tabular numerals.
Buttons use 44px minimum targets. All controls keep a visible keyboard focus
outline. Color transitions take 140ms; reduced-motion removes transitions and
animations. No pulsing indicators or score animations imply unverified activity.

## Score truth, not just color

| State | Treatment | Meaning |
| --- | --- | --- |
| Scheduled | Neutral, dashed outline | No score yet; do not render as zero |
| Provisional | Amber, solid outline | A score exists but is not final |
| Final | Turf, solid outline | Finalized result |
| Final · Stat-corrected | Deep turf, double outline | A finalized score was corrected |
| Stale · latest score not verified | Crimson, separate warning | Freshness warning, additive to the result state |

Labels stay explicit so color is never the only signal. `scoreStatus` remains
the source of truth; styling must not infer status from score values or time.

## Shell and migration boundary

The global brand bar, league masthead, lifecycle badge, direct inbox entry,
desktop grouped tabs, mobile menu, and dashboard use semantic components.
Navigation routes, labels, permissions, and account actions remain unchanged.
Long league/team/manager names wrap or truncate only within their own container;
tables scroll locally rather than widening the page. Mobile navigation has a
bounded scroll area and 44px links, and remains usable on short screens.

Legacy gray/slate/orange/green/red Tailwind utilities are aliased to the semantic
palette in `globals.css` so existing features stay coherent during D2–D4. New
work should use role names rather than growing those compatibility aliases.
