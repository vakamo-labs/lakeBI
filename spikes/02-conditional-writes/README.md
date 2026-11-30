# Spike 2 — conditional writes from the browser

The browser page (`probe.ts`) runs cross-origin to the store, as LakeBI would with
vended credentials: S3 via SigV4 (`aws4fetch`), Azure via a container SAS URL.

Checks per store: create-only PUT (`If-None-Match: *`) for `vN.json`, second
create must fail, ETag readable through CORS, compare-and-swap on
`current.json` (`If-Match`), stale ETag fails, two racing writers → exactly one wins,
`cache: 'no-store'` read returns the winner.

## Results (Chromium, Firefox, WebKit; 5–10 repeats each)

| Store | Result | Notes |
|---|---|---|
| Silo (MinIO fork, RELEASE.2026-09-03) | **pass** | default CORS allows any origin and the If-* headers |
| SeaweedFS 4.56 | **pass** | default CORS exposes ETag |
| Azure Blob (Azurite) | **pass** | duplicate create returns **409** `BlobAlreadyExists`, not 412 (documented Azure behaviour); success is 201; CORS rule required |
| AWS S3 | not run | needs an STS-enabled warehouse/bucket; AWS documents both headers on PutObject |
| GCS | not run | needs a real bucket; emulator results wouldn't be authoritative |
| Ceph RGW | not run | stays on overwrite fallback (ADR-0013) |

## Rules for lakebi-core / the storage layer
- Treat **409 and 412** as "conflict"; 200 and 201 as success.
- Single-part S3 ETags are content MD5s: identical content gives an identical ETag.
  That's harmless for CAS (same bytes), but don't use the ETag as a version id —
  the version is the `vN` in the file name.
- Always `cache: 'no-store'` on pointer reads.
- Production bucket CORS needs: methods GET/PUT/HEAD, request headers
  `authorization, content-type, if-match, if-none-match, x-amz-*` (S3) /
  `x-ms-*` (Azure), exposed header `ETag`. Document in the admin guide.

## Run
```
# containers (throwaway): silo :9400, seaweedfs :9401, azurite :9402
podman run -d --name lakebi-spike-minio -p 9400:9000 -e MINIO_ROOT_USER=... -e MINIO_ROOT_PASSWORD=... docker.io/pgsty/silo:RELEASE.2026-09-03T13-18-01Z server /data
podman run -d --name lakebi-spike-seaweed -p 9401:8333 -v ./s3.json:/etc/s3.json:ro docker.io/chrislusf/seaweedfs:latest server -s3 -s3.config=/etc/s3.json
podman run -d --name lakebi-spike-azurite -p 9402:10000 mcr.microsoft.com/azure-storage/azurite:latest azurite-blob --blobHost 0.0.0.0 --loose
# buckets: PUT http://localhost:940x/lakebi ; Azure: AZURITE_KEY=<Azurite dev key> node azure-setup.mjs → SAS URL
STORES_JSON='[{"name":"silo","endpoint":"http://localhost:9400","bucket":"lakebi","accessKeyId":"..","secretAccessKey":".."},{"name":"azurite","azureSasUrl":"<from azure-setup.mjs>"}]' npx playwright test
```
To run against AWS S3, add `{"name":"aws","endpoint":"https://<bucket-region-endpoint>","bucket":"..","accessKeyId":"..","secretAccessKey":"..","region":".."}` (temporary STS keys need a session token — add `sessionToken` support to `probe.ts` when testing).
