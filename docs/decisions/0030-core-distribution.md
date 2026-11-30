# ADR-0030: Distribute @lakebi/core as a GitHub dependency

Status: accepted (2026-11-30)

## Context
`console-components` must depend on `@lakebi/core` (ADR-0014). The consoles already
consume `console-components` as a GitHub dependency. npm can't install a package
from a subdirectory of a git repo, and `@lakebi/core` lives in `packages/core`.

## Decision
Same model as console-components, adapted to the monorepo: release-please cuts one
repo-wide version (`vX.Y.Z`), CI attaches the `npm pack` tarball
(`lakebi-core-X.Y.Z.tgz`) to that GitHub release, and console-components depends
on the tarball URL. Local development uses `npm link` to `packages/core`.
No npm org until there is a reason for one.

## Consequences
No build output committed to the repo. Bumping is a URL change in package.json.
Release flow and secrets mirror console-components (`RELEASE_PLEASE_TOKEN`,
`RELEASE_PLEASE_ACTIVATED`); see `.github/workflows/release.yml`.
`@lakebi/ui` follows the same pattern.
