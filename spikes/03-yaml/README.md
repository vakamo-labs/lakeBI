# Spike 3 — JS `yaml` (2.9.1) edit preservation for Ossie models

Run: `npm i && node spike.mjs && node splice.mjs`

## Result

| Approach | Comments | Data | Untouched bytes |
|---|---|---|---|
| A. Document API edit → `doc.toString()` | kept | correct | **reformatted**: folded `>` scalars re-wrapped, aligned inline comments collapsed to one space, flow padding changes; no-op round trip is not byte-identical with any `lineWidth` |
| B. Document API to locate nodes, splice changed node's `range` into source text | kept | correct | **identical**; diff shows only edited/added lines |

Gotcha (A): a comment above the first sequence item is attached to the
sequence position, not the item — moving the item leaves the comment behind.
The editor must move `commentBefore` explicitly on reorder.

## Decision for the model editor
- Parse with `parseDocument` (located errors, comments, ranges).
- Scalar edits and appends: splice by node range (B) — minimal diffs, which
  matters because models are versioned files people diff.
- Structural edits (reorder, delete with comments): re-serialize only the
  affected collection with the source indentation; never the whole document.
- Spike passes; no change to ADR-0002.
