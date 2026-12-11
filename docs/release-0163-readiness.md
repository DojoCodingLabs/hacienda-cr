# 0.16.3 preparation — 2026-12-11

The four public linked packages (shared, SDK, CLI and MCP) move from 0.16.2 to
0.16.3. This is a patch release. The private mock stays at 0.11.0.

## Included changes

- #203: the response verifier now accepts real Hacienda responses. Hacienda
  signs `MensajeHacienda` with an XPath filter,
  `not(ancestor-or-self::ds:Signature)`, followed by a C14N transform on the
  root reference, instead of the enveloped-signature transform. Before, 0.16.2
  rejected every real sandbox response as `unsupported-signature`.
  - The verifier accepts this XPath filter only as the first transform of the
    `URI=""` reference, and only with exactly that expression, the XMLDSig
    namespace bound to `ds`, and a C14N transform after it. Any other XPath
    shape is still rejected. Tests cover 11 rejected near-miss shapes.
  - The default `xpath` import is fixed. The old namespace import caused a
    digest mismatch once the profile was accepted.
  - Tests use a natively signed fixture (openssl and xmllint) in exclusive and
    inclusive C14N variants, and check that tampering is detected.
- The shared, CLI and MCP packages have no code change. They are bumped so all
  four packages keep one version, which `release:prepare` requires.

## Verification

- `pnpm test:coverage` passed.
- Package tests passed:
  - SDK: 1,799 tests passed, 4 live tests skipped.
  - shared 333, CLI 119, MCP 78, private mock 32.
  - Script tests: 221 passed.
- The first `pnpm verify` run had 4 private-mock tests that hit the 5-second
  timeout, and later 1 SDK test (`exact-credit-response.spec.ts`, which generates a test P12), while the shared host's load average was about
  157. Each affected package passed when re-run on its own at lower load.
- `pnpm audit --prod`: **0** findings.
- Full `pnpm audit`: the same 5 development-only findings as 0.16.2 (ExcelJS →
  uuid, unzipper and glob; Stryker → minimatch). None of them ships.

## Boundaries

Publication requires the merged main commit, annotated tag `v0.16.3`, workflow
preparation and verified registry artifacts under npm `latest`.
