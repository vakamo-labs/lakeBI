# ADR-0028: LakeBI section in Ossie nonportable_extensions

Status: accepted (2026-11-30)

## Context
Ossie requires core constructs where possible; extensions must be preserved by other tools.

## Decision
Use core for time dimension (dimension.is_time), descriptions, ai_context, datatype. LakeBI data under vendor_name LakeBI: model erLayout; field format, hidden, folder, geo {layer, match}; metric format. No translations, default visuals or per-value colors.

## Consequences
Models stay valid, portable Ossie; LakeBI-only display data is ignored by other tools.
