# Spike 4 — own canvas: drag / resize / snap under zoom

Run: `npm i && npx playwright install chromium firefox webkit && npx playwright test`
(dev: `npx vite`, open `http://localhost:5199/?mode=fit` | `?mode=transform&z=0.75` | `?mode=zoom&z=1.25`)

## Result: pass
147 tests × 2 repeats green in Chromium, Firefox and WebKit:
modes `transform: scale()` 0.5/0.75/1.25, CSS `zoom` 0.75/1.25, fit-to-width
at 1440×900 and 1280×800. Each: screen→page mapping, guide snap, resize,
minimum size, page clamp, shift multi-select group move, arrow-key nudge.

## Design that came out of it
- **One conversion factor, measured:** page units per screen px =
  `page.w / pageEl.getBoundingClientRect().width`, taken at pointerdown.
  Same code works for transform, CSS zoom and fit; no browser branches.
- Pointer events + `setPointerCapture`; deltas from the pointerdown origin
  (no accumulation drift).
- Snapping in page units; threshold is 6 *screen* px (`6 × factor`) so it feels
  the same at every zoom. Guide (page edges/centre, other visuals'
  edges/centres) beats 8-unit grid. Alt disables snapping.
- **Round to integer page units** on every change — found float drift
  (`40.00000000000003`) otherwise. Schema positions stay integers.
- Geometry is pure TS (`src/geometry.ts`), ~100 lines, unit-testable; moves to
  `@lakebi/ui` as is.
- ~250 lines total for the prototype; no library needed (confirms ADR-0017).

## Not covered (Phase 3 work, not risks)
Touch input, rotation (not planned), undo/redo (comes from JSON Patch),
rubber-band selection, perf with 50+ visuals, nesting inside the console's
Vuetify layout. Playwright's synthetic mouse outside the viewport gives bogus
coordinates in Firefox — tests keep drags inside the viewport.
