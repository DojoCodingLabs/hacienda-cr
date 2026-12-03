# 0.16.1 preparation — 2026-12-03

The four public linked packages (shared, SDK, CLI and MCP) move from 0.16.0 to
0.16.1. This is a patch release: no API or behavior change. The private mock
stays at 0.11.0 and is not a release target.

## Included changes

- #192: `getFamilySupport()` notes and the docs now say that the SDK is tested
  in the Hacienda sandbox for every submittable family and is used in
  production by its users (maintainer-reported). The repository stores no
  production evidence bundle. They also explain Hacienda observation -37.
- #193 (issue #85): the sandbox runner gains the families `FECX`, `FECU` and
  `FER`. The FEC note in `getFamilySupport()` now records sandbox acceptance
  of the foreign-service (supplier 05) and used-personal-goods (supplier 06)
  FEC cases.
- The shared package has no code change. It is bumped so all four packages
  keep one version, which `release:prepare` requires.

## Sandbox evidence (2026-12-03)

Evidence bundles are kept privately and every one verifies as `VALID`.

| Case                                                | Result             |
| --------------------------------------------------- | ------------------ |
| FEC foreign service IVA13 (supplier 05, ref 16/11)  | aceptado           |
| FEC used personal goods (supplier 06, condition 13) | aceptado           |
| FE replacing a rejected FE (reference 10/16)        | aceptado, -37 only |

REP is still refused; it is tracked in #194.

## Verification

- `pnpm verify` passed on the version branch:
  - SDK: 1,790 tests passed, 4 live tests skipped.
  - shared 333, CLI 119, MCP 78, private mock 32.
  - Script tests: 221 passed.
  - Packed-consumer checks passed.
- `pnpm test:coverage` passed.
- `pnpm audit --prod`: **0** findings.
- Full `pnpm audit`: the same 3 moderate development-only findings as 0.16.0.
  Nothing is suppressed, and none of them ships.
  - ExcelJS → uuid (GHSA-w5hq-g745-h8pq)
  - Stryker → minimatch (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4)

## Boundaries

Publication requires the merged main commit, annotated tag `v0.16.1`, workflow
preparation and verified registry artifacts under npm `latest`. Sandbox
acceptance is not production acceptance, legal eligibility or accountant
sign-off.
