# 0.16.2 preparation — 2026-12-08

The four public linked packages (shared, SDK, CLI and MCP) move from 0.16.1 to
0.16.2. This is a patch release. The private mock stays at 0.11.0.

## Included changes

- #199 (fixes #197), contributed by @alonso9v9. `buildDecimalNotaCreditoXml`
  and `buildDecimalNotaDebitoXml` now keep the exonerated and non-subject totals
  in `ResumenFactura`. Before, a note over an exonerated invoice lost them, and
  Hacienda rejected it with -105 and -51. Both vendored v4.4 XSD generations
  declare these totals for NC and ND. The output of FE, TE, FEC, FEE and REP is
  unchanged, and the legacy Number builders were never affected.
- #196: lint and formatting move from ESLint and Prettier to Biome. This is
  repository tooling only, and nothing that ships changes.
- #198: `tar` dev-tooling bump.
- The shared package has no code change. It is bumped so that all four packages
  keep one version, which `release:prepare` requires.

Follow-up: `TotalIVADevuelto` has the same gate in the decimal NC/ND summaries
(#200). No rejection has been observed.

## Verification

- `pnpm verify` passed on the version branch:
  - SDK: 1,796 tests passed, 4 live tests skipped.
  - shared 333, CLI 119, MCP 78, private mock 32.
  - Script tests: 221 passed.
  - Packed-consumer checks passed.
- `pnpm test:coverage` passed. The first run timed out under a host load
  average of about 80. The affected packages were re-run on their own and
  passed.
- `pnpm audit --prod`: **0** findings.
- Full `pnpm audit`: 5 development-only findings. None of them ships.
  - Already reported for 0.16.1: ExcelJS → uuid (moderate) and Stryker →
    minimatch (2 moderate).
  - New: ExcelJS → unzipper (high, GHSA-2756-j7rr-9464) and ExcelJS → glob
    (moderate, GHSA-c6wh-w8c3-cv3g). ExcelJS is a root dev dependency used only
    by repository scripts.

## Boundaries

Publication requires the merged main commit, annotated tag `v0.16.2`, workflow
preparation and verified registry artifacts under npm `latest`.
