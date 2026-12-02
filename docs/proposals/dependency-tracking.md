# Concept: dependency tracking and referential integrity in Lakekeeper

Status: proposal for discussion (2026-12-02). Decisions so far in §8, open problems in §9.
Scope: Lakekeeper backend (catalog server), used first by LakeBI

## 1. Summary
Lakekeeper should know what depends on a table, down to the column, and let owners
agree on what must not break. We propose that the backend:

1. stores LakeBI semantic models and reports as two new catalog object kinds, `ossie`
   and `report`, with their versions in Postgres, so every save goes through the
   server;
2. extracts their references to tables, columns, metrics and other models on save, and
   keeps them in one reference table;
3. checks every schema change, drop and model save against those references:
   - a change that breaks something covered by an **active protection** is refused;
   - every other breaking change goes through, and what it breaks is flagged.

A **protection** is an agreement between the dependent's owner and the owner of what
it uses, for specific columns or metrics and a limited time. The same mechanism
covers Iceberg views. Nothing like this exists in Iceberg today.

## 2. Background
- **LakeBI** is the BI layer in the Lakekeeper console. Queries run in the browser
  (DuckDB-WASM) with the reader's own credentials.
- A **semantic model** is an [Apache Ossie](https://github.com/apache/ossie) YAML file:
  datasets mapped to tables, fields, metrics (e.g. `revenue = SUM(amount)`) and
  relationships.
- A **report** is JSON: pages of visuals, each built from a model's metrics and
  dimensions or from a SQL view.
- In the current LakeBI prototype both are **generic tables**: versioned files in
  object storage, written by the browser directly. Lakekeeper knows their name and
  location, not their content, and generic tables have no endpoint for saving new
  content. No customer data exists in this form yet, so nothing has to be migrated.
- **`lakebi-core`** is a Rust crate (Apache 2.0) that parses, validates and compiles
  Ossie models and reports. The backend can depend on it directly.

## 3. Problem
- An `ALTER TABLE … DROP COLUMN` from Spark or Trino breaks a production report, and
  nobody is warned beforehand.
- "What uses this column?" can only be answered by opening every file in storage.
- The server never sees or validates model and report content; any client with
  write access can store broken content.
- Opening a report needs storage credentials and bucket CORS, just to read a few KB
  of JSON.

## 4. Proposal

### 4.1 Two new object kinds, content in Postgres
**Why:** references can only be trusted if the server computes them, so the server
must see every save. Storing the content in Postgres does that, and also removes
storage credentials and CORS from opening a report.

**Object kinds.** `ossie` (semantic model) and `report` become catalog object kinds
next to tables, views and generic tables: a row in `tabular` with name and namespace,
and their own actions in the authorizers (OpenFGA, Cedar), e.g. `read`, `save`,
`drop`, `request_protection`. They have no storage location.

**Versions** go into a new table:

```sql
object_version (
  tabular_id   uuid  not null references tabular on delete cascade,
  version      int   not null,
  body         text  not null,          -- exact YAML / JSON as saved
  sha256       bytea not null,
  spec_version text  not null,          -- e.g. Ossie '0.3.0.dev0'
  created_by   text  not null,
  created_at   timestamptz not null default now(),
  primary key (tabular_id, version)
)
-- current version: a column on the object row, set in the same transaction
```

- **Text, not JSONB.** Ossie is YAML, and the editor keeps comments and key order.
  Nobody queries inside the content; the references (4.2) answer every integrity
  question.
- **Not fully normalized.** Ossie is still a draft (0.3.0.dev0). Tables per dataset,
  field or metric would need a migration on every spec change.
- **Versions are immutable.** A save inserts version N+1 with a check on the expected
  current version (409 on conflict). Restore = save an old body as a new version.
- Sizes are small (reports a few KB, models up to a few hundred KB).
- **Backup** is the catalog database backup. Portability is Ossie export to a plain
  `.ossie.yaml` file.
- **The server decides.** It validates with its own `lakebi-core`; the UI shows the
  server's error. (What happens with a newer spec version: open problem, §9.)

### 4.2 References: one table, generic paths
On every save, Lakekeeper parses the new version with `lakebi-core` and **replaces**
the object's references in the same transaction. Clients never send references.

```sql
object_ref (
  from_id    uuid not null references tabular on delete cascade,
  from_path  text not null,     -- what inside the dependent uses it
  to_id      uuid not null,     -- table, view or model (no FK, see below)
  to_path    text not null,     -- what inside the target is used
  schema_id  int,               -- target schema checked against (tables only)
  state      text not null default 'ok',   -- 'ok' | 'broken'
  reason     text,
  primary key (from_id, from_path, to_id, to_path)
)
create index on object_ref (to_id, to_path);
```

Example rows for one model and one report:

| from | from_path | to | to_path |
|---|---|---|---|
| model `finance` | `field:orders.amount` | table `orders` | `field:4` (Iceberg field ID, schema 7) |
| model `finance` | `metric:revenue` | model `finance` | `field:orders.amount` |
| report `sales` | `visual:p1/v3` | model `finance` | `metric:revenue` |
| view `big_orders` | `view` | table `orders` | `column:amount` |

What `lakebi-core` must resolve:
- computed fields (`a || b`, `CAST(…)`): the expression is parsed into the columns
  it uses;
- datasets whose `source` is a SQL query: columns are resolved by name against the
  tables in the query;
- nested struct fields: each has its own field ID;
- Iceberg views written by other engines: best-effort, with the dialect stored in the
  view; an unknown dialect gives no references;
- view columns by name, because view column IDs are not stable across view versions
  (to verify).

Rules:
- **Table columns are identified by Iceberg field ID**, so renames don't break
  references.
- **Paths are strings**, so new object kinds need no new tables, and an Ossie spec
  change only changes `lakebi-core`.
- **Only the current version** has references.
- **No foreign key on `to_id`.** A reference must survive a drop as `broken`, and
  field IDs live in Iceberg metadata, not in rows. Integrity is enforced by the check
  (4.4).
- **No locks on save.** Each reference stores the `schema_id` it was checked against.
  A background job recomputes references whose target schema has moved on, so a model
  save racing an `ALTER` is corrected within seconds.

### 4.3 Impact is one recursive query
"If field 4 of `orders` is dropped, what breaks?"

```sql
with recursive hit as (
  select from_id, from_path from object_ref
   where to_id = $table and to_path = 'field:4'
  union
  select r.from_id, r.from_path
    from object_ref r join hit h
      on r.to_id = h.from_id and r.to_path = h.from_path
)
select * from hit;
-- model field orders.amount → metrics revenue, margin → report visuals p1/v3, p2/v1
```

**Visibility:** the impact list is filtered by the caller's rights. Dependents the
caller can't see appear only as a count ("2 dependents you can't see"). This applies
to the "Used by" tab and to refusal messages.

### 4.4 The check
It runs **where the catalog store persists a new schema or removes an object**, not
in individual request handlers, so every path goes through it: commits, staged
replace, `register_table`, drop, purge, recursive namespace drop, warehouse delete.
It also runs when an `ossie` model is **saved** (removing or renaming a metric or
field a report uses).

1. Look up references to the object. **None → continue as today** (the common case;
   one index lookup).
2. Compare old and new by field ID (tables) or by path (models). Keep only changes
   that are **breaking for a reader**, on things references use:

   | Change | Breaking? |
   |---|---|
   | Add column, widen type (int→long, float→double), optional ↔ required, appends, compaction | No |
   | Rename table column | No (field ID unchanged) |
   | Drop column, type change the reader can't read | Yes |
   | Drop table or view, soft-delete included | Yes |
   | Remove or rename a model field or metric | Yes |

3. Any of those covered by an **active protection** (4.5) → **refuse**. A protected
   table or view **can't be dropped** at all; producers swap tables with
   `CREATE OR REPLACE`, which keeps the table UUID and the field IDs of same-named
   columns (to verify per engine).
4. Otherwise → apply the change, set the hit references to `broken` with a reason,
   and emit an event.

The walk only runs when step 2 finds something, and stops at the first active
protection.

A dropped column is never treated as "read as NULL": old files still have values and
new rows would be NULL, so aggregates would be silently wrong.

**Refusal contract.** Iceberg clients retry on 409 (`CommitFailedException`), so a
refusal must use a status they don't retry (400 or 403: open problem, §9), in
Iceberg's error model. The message names visible dependents, counts invisible ones,
and always gives the **protection ID** and the **owner's contact or role**:

> Column `amount` (field 4) of `sales.orders` is protected until 2027-03-01
> (protection `p-7f3a`, 1 dependent you can't see). Contact: finance-bi team.

Refusals arrive at commit time. A long Spark job with schema evolution can be
refused after it has written its data. Pipelines can check
`GET …/tabular/{id}/protections` before they start.

### 4.5 Protections: agreements with a time limit
A protection is an agreement that specific columns or metrics won't break for a
limited time. Both sides control it: the dependent's owner asks, and the owner of
what it uses decides.

```sql
protection (
  id            uuid primary key,
  from_id       uuid not null,            -- the dependent: model / report / view
  to_id         uuid not null,            -- what it uses: table / view / model
  to_paths      text[] not null,          -- only what the dependent uses: 'field:4', 'metric:revenue'
  reason        text,
  requested_by  text not null,  requested_at timestamptz not null,
  decided_by    text,           decided_at   timestamptz,
  state         text not null,            -- requested | active | rejected | expired | revoked | released
  expires_at    timestamptz,
  revoke_effective_at timestamptz         -- end of the notice period
)
```

Examples: a report protects metric `revenue` of model `finance`; model `finance`
protects field 4 of table `orders`.

**Life cycle**
1. **Request.** The dependent's owner asks for protection of what it uses, with a
   duration (e.g. 1, 3, 6 or 12 months) and a reason ("finance close report,
   monthly"). The request checks the target's current schema inside a transaction.
2. **Decision.** Someone with the `protect` right on the target (a new action in
   OpenFGA and Cedar) approves or rejects. Until approved, nothing is blocked.
3. **Active.** Breaking changes to the protected paths are refused (4.4).
4. **Expiry.** Both owners are reminded 30 and 7 days before `expires_at`. Renewal
   needs approval again. On expiry, nothing is blocked any more, but breaks are still
   flagged.
5. **Release.**
   - **Automatically** when the dependent is deleted or no longer uses those paths.
     If the requester's account is gone, the target's owner is told and the
     protection ends at its expiry.
   - **By the target's owner** revoking, with a notice period (e.g. 14 days) so
     downstream has time to migrate. A revoke never takes effect immediately.
   - **In an emergency**, an admin with a `force` right lets one change through. It
     is recorded, and the hit references are marked `broken`.

**Policy per table, model or warehouse**
- auto-approve up to N months, approval required, or no protections (e.g. staging
  tables);
- a maximum duration.

**Notifications.** Lakekeeper sends no mail. The console gets an **inbox**: requests
to decide, protections about to expire, broken dependents. Everything is also an
event, which customers can route to email or chat themselves.

**What the target's owner sees**
- The protections on the object: who, which columns or metrics, until when, why.
- Before a breaking change, which protections block it and until when.

### 4.6 API (sketch)
| Endpoint | Purpose |
|---|---|
| `PUT …/{ossie\|report}/{id}/versions` (expected version in body) | Save a new version; validates, writes references |
| `GET …/{ossie\|report}/{id}` / `…/versions` / `…/versions/{n}` | Read current, list, read one |
| `GET …/tabular/{id}/dependents?path=` | Impact walk, filtered by the caller's rights |
| `GET …/tabular/{id}/dependencies` | What an object uses, with state |
| `POST …/protection` | Request a protection (paths, duration, reason) |
| `POST …/protection/{id}/decision` | Approve or reject (needs `protect` on the target) |
| `POST …/protection/{id}/revoke` / `…/release` / `…/renew` | Life cycle |
| `GET …/tabular/{id}/protections` | Protections on an object, for owners and pipelines |
| `GET …/inbox` | Requests, expiring protections, broken dependents for the caller |
| Events `dependency.broken`, `dependency.refused`, `protection.*` | Alerting and reminders, through the existing event publishing |

Reading a model never grants access to the tables it uses.

## 5. Known hard cases

**Pipelines that drop and recreate tables.** Rename swaps (create `orders_new`, drop
`orders`, rename) give the table a new UUID and new field IDs.
- Protected tables can't be dropped (4.4), so producers must swap with
  `CREATE OR REPLACE`.
- For unprotected references: when a table is created under the name of a referenced
  table that was dropped, the references **re-bind** if the used columns match by name
  and type.

**Broken back to ok.** A re-added column gets a new field ID, so references don't
recover by themselves. They recover when the dependent is saved again, when the
background job finds a matching re-bind, or when a soft-deleted table is undropped.

**Shared tables.** A date dimension used by hundreds of models gets a large walk on a
breaking change to it. The walk runs only after step 2 finds a breaking change on a
used field, and stops at the first active protection. Needs a size estimate.

**Non-console clients.** PyIceberg, Spark and Trino users will meet refusals. They
use Iceberg's error model and are documented, so they don't look like catalog bugs.

## 6. Phasing
1. **Phase 1:** `ossie` and `report` object kinds with versions in Postgres,
   references, impact ("Used by"), flagging of broken dependents, warning in the
   console before a breaking change, inbox for broken dependents, events.
2. **Phase 2:** protections: request, approval, expiry, notice period,
   policy, inbox for requests, and the refusal in the check.

## 7. What users get
- A **Used by** tab on tables, views and models, down to metrics and visuals.
- A warning in the console before a drop or breaking change.
- A banner on broken models and reports naming the change.
- Server-side validation of every saved model and report.
- Reports open without storage credentials or bucket CORS.
- Protections agreed between owners, with an inbox.

## 8. Decisions

| Topic | Decision |
|---|---|
| Storage | `ossie` and `report` are new catalog object kinds; versions as text in Postgres; not generic tables |
| Migration | None; there are no stored models or reports yet |
| Backup | Catalog database backup; no copy in storage |
| Protection scope | Table and view columns, and model fields and metrics |
| Drop of a protected table | Refused; swap with `CREATE OR REPLACE` |
| Breaking | Reader view: dropped column, unreadable type change, drop (incl. soft-delete), removed or renamed model field/metric |
| Race on save | No locks; references carry `schema_id`, background job repairs them |
| Notifications | Console inbox plus events; Lakekeeper sends no mail |
| Refusal message | Visible dependents by name, invisible as a count, plus protection ID and owner contact |
| Phase 0 (extraction from files) | No; start with phase 1 |
| View column renamed | Flag only; never rewrite view SQL |
| Soft-deleted table | Dependents broken right away; undrop restores them |
| `RemoveSchemas` | Allowed; field-ID resolution doesn't need old schemas |

## 9. Open problems (to decide later)

1. **Spec version policy.** The backend pins a `lakebi-core` version. When a model is
   saved with a newer Ossie or report spec version:
   - *refuse*: integrity is always exact, but every LakeBI release that changes the
     spec waits for a backend release;
   - *store, mark references unverified*: LakeBI releases independently; integrity is
     weaker for those objects until the backend catches up.
2. **Refusal status.** 400 or 403. Decide after testing how Spark, Trino and
   PyIceberg show each.
3. **Object kind names.** `ossie` and `report` are the working names; confirm with
   the API naming conventions.
4. **`CREATE OR REPLACE`.** Verify per engine that it keeps the table UUID and the
   field IDs of same-named columns.
5. **View column IDs.** Verify whether they are stable across view versions; if not,
   view references stay by name.
6. **Defaults.** Maximum protection duration, notice period, reminder schedule.
7. **Shared-table performance.** Size estimate for the walk on heavily used tables.

## 10. Not in scope
- Blocking non-breaking changes.
- Pinning models to snapshots or tags (that freezes data; field IDs plus schema-id
  give compatibility without it).
- Lineage for engine jobs (Spark/dbt writes); only catalog objects are tracked.
- Sending email from Lakekeeper.
