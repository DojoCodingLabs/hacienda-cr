# 0.16.0 preparation — 2026-12-03

The four public linked packages (shared, SDK, CLI and MCP) move from 0.15.0 to
0.16.0. Changesets selected four minor bumps and consumed all 4 pending
changesets. The private mock stays at 0.11.0 and is not a release target. No
package reaches 1.0.0.

This is the first release backed by live Hacienda **sandbox** acceptance for
every submittable family. Production acceptance is still not proven.

## Included changes

- #182: activity codes accept the CIIU4 form `####.#` in the exact FEC and both
  recipient-message schemas, through the new shared `CodigoActividadSchema`. The
  sandbox rejected `620900` (-408 and -411) and accepted `6209.0`.
- #187 (roadmap P0-7): `buildSubmissionRequest(signedXml, options)` derives the
  POST body from the signed XML. The CLI submit and the sandbox runner use it.
  For an FEC, the POST `emisor` is the XML Emisor (supplier); the sandbox
  accepted both party orders. The runner's FEC acknowledgement is gone, and FEC
  is `allowed`.
- #188 (roadmap P1-1): MensajeReceptor transport.
  - `SubmissionRequest.consecutivoReceptor` is checked against the MR XML.
  - Status, polling, reconciliation and the identity guard all use
    `{clave}-{consecutivoReceptor}`.
  - The original document's status is never used as the MR outcome.
  - Persistent `DocumentStore` delivery refuses MR.
- #189: MR is `allowed`. Mensaje 1, 2 and 3 were accepted in the sandbox through
  the SDK's own transport.
- #183: transitive `cross-spawn` moves to 7.1.2 (critical GHSA-ghv9-86vm-4v8m,
  reached through `@modelcontextprotocol/sdk`). The change is lockfile-only.
- #186: TypeScript 6 and other dev-tooling updates. The root tsconfig now sets
  `types: ["node"]`. These are dev-only and nothing ships differently.
- Repository only: #179, #180 and #185 cover the roadmap, Dependabot `xpath`
  hold, and sandbox evidence docs.

## Sandbox evidence (2026-12-02/03)

All runs used the project test taxpayer. Evidence bundles are kept privately
and every one verifies as `VALID`.

| Family                                     | Result                                                       |
| ------------------------------------------ | ------------------------------------------------------------ |
| FE, TE, ND, partial NC, total NC           | aceptado                                                     |
| FEC (domestic ordinary, Inscrito supplier) | aceptado with both POST party orders, and through the helper |
| MR mensaje 1, 2 and 3                      | aceptado through `submitAndWait`                             |
| REP                                        | not run: still refused (no monetary projection)              |

The issuer's own documents carry a -37 address warning. The sandbox's copy of
the taxpayer record does not match the current OVi address. The warning does
not block acceptance.

## Migration notes

- **MR is submittable.** It now requires `consecutivoReceptor`, and
  `buildSubmissionRequest` also needs `options.identificationTypes` for an MR.
  Where MR used to throw `UnsupportedDocumentFamilyError`, it now throws
  `ValidationError` when the request is incomplete. For an MR,
  `SubmitAndWaitResult.clave` and `ParsedStatusResponse.clave` are the
  composite key.
- **Custom identity stores** receive the composite key for an MR.
- **CLI submit with a foreign receptor:** an identification longer than 12
  characters is now left out of the POST, which caps the field at 12. It stays
  in the signed XML.
- **Activity codes** may now be `####.#` everywhere. No previously accepted
  input is rejected.

See [MIGRATION.md](../MIGRATION.md).

## Verification

- `pnpm verify` passed on the version branch:
  - SDK: 1,790 tests passed, 4 live tests skipped.
  - shared 333, CLI 119, MCP 78, private mock 32.
  - Script tests: 220 passed.
  - Packed-consumer checks passed: ESM, strict TypeScript, CLI and MCP stdio,
    optional Forge, CLI signing, and the new MR and helper exports.
- `pnpm peers check`: no issues.
- `pnpm test:coverage` passed.
  - SDK `src` (excluding fixtures): 92.67% lines, 84.56% branches. 0.15.0 had
    92.46% and 84.22%.
  - Lines for MCP 97.08%, CLI 51.90%, shared 68.52%, private mock 90.64%.
- `pnpm audit --prod`: **0** findings.
- Full `pnpm audit`: 3 moderate development-only findings. Nothing is
  suppressed, and none of them ships.
  - ExcelJS → uuid (GHSA-w5hq-g745-h8pq)
  - Stryker → minimatch (two paths)
- Live sandbox: see the evidence table above. The helper path (FE and FEC with
  no acknowledgement) and MR through `submitAndWait` were run on the merged
  code.

## Boundaries

This document prepares source. Publication requires all of the following:

- the merged main commit
- annotated tag `v0.16.0`
- workflow preparation
- verified registry artifacts under npm `latest`

Sandbox acceptance is not production acceptance, legal eligibility or
accountant sign-off.
