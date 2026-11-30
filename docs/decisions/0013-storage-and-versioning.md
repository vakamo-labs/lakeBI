# ADR-0013: Generic tables, versioned files, current.json pointer

Status: accepted (2026-11-30)

## Context
Lakekeeper generic tables have no update endpoint; properties are frozen.

## Decision
No Lakekeeper change. Content files are immutable vN files plus current.json, written with conditional writes: If-None-Match / If-Match on AWS S3, MinIO, SeaweedFS, Azure; x-goog-if-generation-match on GCS; plain overwrite on Ceph RGW (partial, buggy on versioned buckets) and anything else unsupported. Version info lives inside files.

## Consequences
Needs write_data and bucket CORS that exposes ETag (and x-goog-generation on GCS) and allows the If-* / x-goog-if-generation-match request headers. Reads use cache: 'no-store' to avoid stale ETags. Retention later. Migration to Lakekeeper properties when UpdateGenericTable exists.
