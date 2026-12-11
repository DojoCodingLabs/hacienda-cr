# @dojocoding/hacienda-cli

## 0.16.3

### Patch Changes

- Updated dependencies [e30ed25]
- Updated dependencies [e30ed25]
  - @dojocoding/hacienda-shared@0.16.3
  - @dojocoding/hacienda-sdk@0.16.3

## 0.16.2

### Patch Changes

- Updated dependencies [e204fbc]
- Updated dependencies
  - @dojocoding/hacienda-sdk@0.16.2
  - @dojocoding/hacienda-shared@0.16.2

## 0.16.1

### Patch Changes

- Updated dependencies [0b1f603]
- Updated dependencies
- Updated dependencies [253e4cf]
  - @dojocoding/hacienda-sdk@0.16.1
  - @dojocoding/hacienda-shared@0.16.1

## 0.16.0

### Patch Changes

- b579ad8: Add `buildSubmissionRequest(signedXml, options?)`, which derives the POST /recepcion payload from the signed document itself: `clave` and `fecha` from the XML `Clave` and `FechaEmision`, `emisor` from the XML `Emisor/Identificacion`, `receptor` from the XML `Receptor/Identificacion` when present, and `comprobanteXml` as the Base64 of the signed bytes, unchanged.
  - One rule for every submittable family, FEC included: for an FEC the XML Emisor (supplier) is the POST `emisor` and the XML Receptor (buyer) the POST `receptor`. Hacienda's sandbox accepted an FEC with this mapping and with the reverse one on 2026-12-03; production behavior is not proven.
  - REP and MensajeReceptor are refused with `UnsupportedDocumentFamilyError`.
  - `options.clave` must equal the XML `Clave`, and the clave document type must match the root element; otherwise a `ValidationError` is thrown.
  - The POST caps `numeroIdentificacion` at 12 characters (`MAX_POST_IDENTIFICATION_LENGTH`). A longer XML Emisor throws; a longer XML Receptor (type 05/06) is omitted, since the POST `receptor` is optional. Nothing is truncated.
  - `getFamilySupport()` now reports FEC as `allowed` with sandbox evidence, and its note records that the party mapping is sandbox-verified.
  - `hacienda submit` builds its request with the helper. A foreign receptor whose identification is longer than 12 characters is now left out of the POST instead of being sent over the documented limit.

- Updated dependencies [66666af]
- Updated dependencies [b579ad8]
- Updated dependencies [d20f28e]
- Updated dependencies [5b9a15f]
  - @dojocoding/hacienda-shared@0.16.0
  - @dojocoding/hacienda-sdk@0.16.0

## 0.15.0

### Minor Changes

- 0126c4c: `hacienda submit` now signs a clave only once and uses the SDK
  submission-identity guard.

  XAdES embeds a signing time, so every earlier `submit` run produced different
  signed bytes under the same clave: a retry after a lost POST was exactly the
  divergent resubmit the guard exists to stop. The first run now stores the
  signed XML and its delivery state (SDK `FileDocumentStore`) and records the
  attempt (`FileSubmissionIdentityStore`) under
  `~/.hacienda-cr/submissions/<environment>/` before the POST. Later runs for the
  same clave never sign again and check local state before authenticating or any
  network call:
  - an already-attempted clave is refused (`SUBMISSION_ALREADY_ATTEMPTED`) until
    you query `hacienda status <clave>` and rerun with the new
    `--retry-same-bytes` flag, which resends the exact stored bytes (no
    certificate or PIN needed);
  - an input that no longer matches the stored document is refused
    (`SUBMISSION_DRAFT_CHANGED`), even with the flag;
  - a clave stored as accepted, rejected or expired is refused (`SUBMISSION_FINAL`).

  First submissions behave as before, except that a contingencia clave (situation
  digit 2) must now carry an `informacionReferencia` with `codigo` `05` and the
  provisional comprobante `numero` (Anexos y Estructuras v4.4, Información de
  Referencia). `--dry-run` writes no state. Claves submitted by earlier CLI
  versions have no local record and are not protected.

- 3492938: Raise `engines.node` from `>=22` to `>=22.12`. The XAdES signing dependencies (xadesjs/xmldsigjs 3) require Node `^20.19 || >=22.12`, so the declared range now matches what actually runs. The four linked packages move together.
- ea02791: Declare `2026/v4.4` as the current schema set and stop defaulting `ProveedorSistemas` silently.
  - The vendored schema manifest now declares `currentSet: "2026/v4.4"`, the April 2026 revision of Anexos y Estructuras v4.4 that is mandatory since 2026-11-01 (Hacienda communication `ActualizacionAnexosyEstructurasVersion4.4CEv2.pdf`). `2024/v4.4` stays as the previous set. The SDK already embedded the 2026 XSDs, so runtime validation does not change.
  - SDK: config profiles accept an optional `provider_id` (9–20 letters or digits), the identification of the invoicing-system provider emitted as `ProveedorSistemas`.
  - CLI: `hacienda auth login --provider-id <id>` stores it (re-running login keeps it), `hacienda auth status` shows it, and `hacienda draft --profile <name>` uses it. Without `provider_id`, drafts keep the issuer's identification and print a warning (also returned as `warnings` with `--json`): per the Anexo, that value is correct only for a self-developed or custom-built system. Blank templates use the `<<SYSTEM_PROVIDER_ID>>` placeholder. `hacienda status` explains the clave format correctly (letters allowed only in the taxpayer ID segment).
  - MCP: `create_invoice` and `create_invoice_exact` accept an alphanumeric `proveedorSistemas` of 9–20 characters (previously 9–12 digits only), matching the Anexo's "Permite ingresar números y letras para personas jurídicas", and describe the field as the software provider's identification.

- 3c60672: Refuse REP and MensajeReceptor submission and publish a per-family support matrix.
  - `submitDocument()` and `submitAndWait()` now throw `UnsupportedDocumentFamilyError`
    (code `UNSUPPORTED_FAMILY`, with `family`, `reason` and `docsUrl`) for a
    `ReciboElectronicoPago` or `MensajeReceptor` document, or for a request carrying
    `consecutivoReceptor`, before persistence or any network access. When the XML
    root is not a known Hacienda document, a clave document type of 10 or 05–07 is
    refused instead. REP has no resolved monetary projection; MR has no
    `consecutivoReceptor` in `SubmissionRequest` and no receiver-specific outcome
    oracle. **Migration:** code that submitted REP or MR documents through the SDK
    now fails fast. Their XML builders are unchanged and stay available for source,
    XSD and archive work.
  - New SDK exports: `getFamilySupport()`, `assertSubmittableDocument()`,
    `detectDocumentFamily()`, `familyFromDocumentType()`, `SUPPORT_MATRIX_URL`,
    `UnsupportedDocumentFamilyError`, `HaciendaErrorCode.UNSUPPORTED_FAMILY` and
    the `FamilySupport`, `FamilySubmitStatus`, `DocumentFamily` and
    `SubmittableDocumentFacts` types.
  - CLI: `hacienda submit` refuses REP/MR before reading the certificate or
    signing, and `--json` reports `code`, `family` and `docsUrl`. The new
    `hacienda support [--json]` prints the matrix.
  - MCP: the new `hacienda://reference/family-support` resource exposes the
    matrix. The server still has no signing or submission tool.

  FEC stays submittable but is marked `unverified`: Hacienda's API documentation
  does not settle whether the POST `emisor` is the XML Emisor (supplier) or the
  buyer that issues the FEC. See `docs/support-matrix.md`.

### Patch Changes

- Updated dependencies [3492938]
- Updated dependencies [49eb3b7]
- Updated dependencies [d97da4f]
- Updated dependencies [1560046]
- Updated dependencies [a7be832]
- Updated dependencies [ffa2193]
- Updated dependencies [ea02791]
- Updated dependencies [ffa2193]
- Updated dependencies [3c60672]
- Updated dependencies [3492938]
- Updated dependencies [740a2b7]
  - @dojocoding/hacienda-shared@0.15.0
  - @dojocoding/hacienda-sdk@0.15.0

## 0.14.0

### Minor Changes

- 4d12b71: Add additive exact decimal-text document DTOs, calculation and XML builders for all seven v4.4 documents and `MensajeReceptor` in the shared/SDK API. The CLI (draft validation/submission) and MCP (`create_invoice_exact`) exact inputs are Factura Electrónica (01) only. Decimal bounds follow the official XSD (`TarifaExonerada` and the alcohol `Porcentaje` allow 4 digits with 2 decimals) and an IVA `tarifa` must match its `codigoTarifaIVA`. Like the current exact family, line discounts cascade on the remaining base (each strictly smaller than it) and `medioPago` is required unless the sale condition is 02, 08 or 10. CLI drafts saved by 0.13.0 with a numeric `tarifa` keep loading and keep their verbatim XML bytes. Existing `Number` APIs and published bytes remain unchanged; this change does not promote 1.0.

### Patch Changes

- 8eabd30: Declare `node-forge` as a CLI dependency.

  The SDK now treats `node-forge` as an optional peer, but `hacienda sign` and
  `hacienda submit` load `.p12` certificates through `loadP12`. The CLI therefore
  depends on `node-forge` directly so a default `npm install -g
@dojocoding/hacienda-cli` keeps signing without any extra step.

- 39dfb47: Raise dependency floors past published security advisories.
  - `node-forge` `^1.4.4` (SDK optional peer, CLI dependency). Forge 1.4.1–1.4.4
    fix the advisories reported against 1.4.0–1.4.2, including GHSA-jc66-7q78-782g
    (PKCS#12 MAC forgery and constant-key PBE with a zero iteration count, which is
    reachable through `loadP12`), GHSA-6qrw-m8cv-hcxf and GHSA-86w9-cpqp-85rv (RSA
    PKCS#1 v1.5 DigestInfo forgery), GHSA-7wch-p9px-956x (PEM decoding ReDoS) and
    GHSA-rhr8-3pm8-cq29 (ASN.1 BIT STRING resource exhaustion). Consumers that call
    `loadP12` or `signXml` must have `node-forge` 1.4.4 or later.
  - `zod` `^4.6.7` in every package (GHSA-mrhx-c7xc-m3w5, memory exhaustion
    while validating oversized constrained collections).
  - `fast-xml-parser` `^5.12.0` in the SDK (GHSA-474x-hrwr-fgx4, quadratic scan of
    unterminated stop-node tags).
  - `@modelcontextprotocol/sdk` `^1.32.2` in the MCP server. The lockfile now resolves
    patched `body-parser`, `hono`, `@hono/node-server`, `qs`, `fast-uri` and
    `ip-address` within the existing transitive ranges; no runtime override is added.

  No API, signing behavior or XML output changes.

- Updated dependencies [4d12b71]
- Updated dependencies [207a71f]
- Updated dependencies [eb28cd7]
- Updated dependencies [207a71f]
- Updated dependencies [207a71f]
- Updated dependencies [0b034cc]
- Updated dependencies [207a71f]
- Updated dependencies [8eabd30]
- Updated dependencies [b82fd93]
- Updated dependencies [2b38188]
- Updated dependencies [b5a1fea]
- Updated dependencies [39dfb47]
- Updated dependencies [207a71f]
- Updated dependencies [446e6a7]
  - @dojocoding/hacienda-shared@0.14.0
  - @dojocoding/hacienda-sdk@0.14.0

## 0.13.0

### Minor Changes

- a2e45f0: Keep `hacienda draft` money in bounded decimal text.

  The interactive draft no longer calculates with `number` or a local `round5`:
  quantities and unit prices are parsed as bounded decimal text, line and tax
  amounts are computed with the SDK's BigInt kernel (5 decimals, HALF_UP), and
  the summary is an exact integer sum. Draft JSON now stores `cantidad` and every
  monetary field as text, so values survive JSON without binary rounding.

  `hacienda submit` and `hacienda validate` detect these drafts and validate them
  with the exact path, including the same XSD check as legacy Number documents.
  Existing Number invoices keep the published schema, validator and XML builder
  unchanged.

### Patch Changes

- Updated dependencies [a2e45f0]
- Updated dependencies [884f6b8]
- Updated dependencies [a97627e]
  - @dojocoding/hacienda-sdk@0.13.0
  - @dojocoding/hacienda-shared@0.13.0

## 0.12.1

### Patch Changes

- Normalize malformed XML namespace failures to safe structured signature-verification
  errors, suppress parser diagnostics and keep legacy XML errors generic. Preserve
  explicit pinning and all valid-signature checks. Keep the four public package
  versions aligned. The v0.12.0 publication workflow was cancelled and its tag is
  preserved; this correction uses a new immutable 0.12.1 release identity.
- Updated dependencies
  - @dojocoding/hacienda-shared@0.12.1
  - @dojocoding/hacienda-sdk@0.12.1

## 0.12.0

Prepared release; its publication workflow was cancelled. Included in 0.12.1.

### Minor Changes

- 40ed072: Add generated catalogs and opt-in bounded decimal schemas while preserving legacy Number APIs.
  Add strict legacy builder XML inversion, pinned EPES document verification, a bounded official
  2026 civil calendar and explicit persistent delivery. Fix the signer Signature Id/Target binding.
  Persist sequence and signed document bytes in one synchronized ledger; never reuse issued numbers.
  The transport simulator stays a private workspace tool. No new fiscal acceptance claims or
  automatic replay after ambiguous submission are introduced.

### Patch Changes

- Updated dependencies [40ed072]
  - @dojocoding/hacienda-shared@0.12.0
  - @dojocoding/hacienda-sdk@0.12.0

## 0.11.0

### Patch Changes

- de74384: Complete October 2026 v4.4 compatibility in the legacy Number APIs: accept ten-character alphanumeric legal entity IDs and special three-digit phones; expose specific-tax data with five-decimal alcohol proportions and amount-only ISC calculation; include applicable specific taxes in the IVA base and all net taxes in totals. Carry updated fields through MCP and allow alphanumeric claves in CLI document queries. Preserve existing reference catalogs, public v4.4 field names, foreign-ID handling, and strict exact-API boundaries.

  Recalculate stored mixed-tax totals. Offline XSD validation does not establish live Hacienda acceptance.

- Updated dependencies [de74384]
  - @dojocoding/hacienda-sdk@0.11.0
  - @dojocoding/hacienda-shared@0.11.0

## 0.10.0

### Patch Changes

- Updated dependencies [7d5891a]
- Updated dependencies [e7c4fdc]
- Updated dependencies [a59d968]
- Updated dependencies [6381143]
- Updated dependencies [6297a5b]
- Updated dependencies [43feefa]
- Updated dependencies [e8fa2ed]
- Updated dependencies [a1e0e1c]
  - @dojocoding/hacienda-shared@0.10.0
  - @dojocoding/hacienda-sdk@0.10.0

## 0.9.0

### Minor Changes

- 72a7670: Require positive one-to-five-digit credit days for current exact FE conditions 02/10 and reject any explicitly supplied zero term while preserving valid leading-zero lexemes. Preserve the existing REP-only 09/11 exclusion and additionally reject FEC-only 13 in current exact FE inputs, while preserving other valid FE conditions and historical read-only 13 compatibility. Add an explicitly read-only retained exact FE schema/calculator for independently bound historical 0.6–0.8 source facts; it does not provide an XML builder or grant signing/transport authority. Legacy Number APIs are unchanged. CLI/MCP participate in the coordinated linked release; no new adapter endpoint or fiscal activation is introduced.

### Patch Changes

- Updated dependencies [72a7670]
  - @dojocoding/hacienda-shared@0.9.0
  - @dojocoding/hacienda-sdk@0.9.0

## 0.8.0

### Minor Changes

- 813e329: Correct the read-only Hacienda history contract across all four packages. Lists consume metadata arrays, combined domestic party filters and observed 200/206 range headers; details return metadata/references rather than promised XML/status. Reject unsupported date/legacy filters before authentication and propagate SDK request cancellation and MCP history-request signals (preexisting shared MCP bootstrap remains internally time-bounded, not caller-cancelled). Preserve wrapper names and exact identifier strings, with an explicit pre-1.0 minor migration for removed fictional total/status/XML fields. No automatic paging, completeness claim, live Hacienda verification or fiscal mutation changes.

### Patch Changes

- Updated dependencies [813e329]
  - @dojocoding/hacienda-shared@0.8.0
  - @dojocoding/hacienda-sdk@0.8.0

## 0.7.0

### Patch Changes

- Updated dependencies [cf1db1e]
  - @dojocoding/hacienda-shared@0.7.0
  - @dojocoding/hacienda-sdk@0.7.0

## 0.6.0

### Patch Changes

- Updated dependencies [f5db7b8]
  - @dojocoding/hacienda-shared@0.6.0
  - @dojocoding/hacienda-sdk@0.6.0

## 0.5.0

### Minor Changes

- 3d9b0df: Align the reviewed A2 runtime subset with official policy/catalog evidence, without importing the unmerged Money migration. Generated XAdES now contains the exact `/xml-schemas/` policy identifier and SHA256 of the retained official PDF. The signer uses xadesjs' supported precomputed `digestValue`; the previous `hash.value` cast was ignored and hashed the identifier XML instead.

  Release compatibility: signed policy wire bytes change. Exoneration12 (unsupported by the official XSD) and the wrong Ohm homograph are rejected. Use U+2126 for Ohm and the canonical `SERVICIOS_TURISTICOS_ICT` accessor for 06; its historical alias remains deprecated. Corrected0.4.2 document codes and aliases remain intact. Public monetary number DTOs and maintenance identity/rate guards are unchanged.

  Independent libxml2/OpenSSL checks verify reference digests/RSA and reject tampering; packed consumers verify actual policy emission. This does not establish institutional response trust, certificate-chain/revocation status, full exact-decimal DTO integrity or real Hacienda acceptance. See docs/specs/a2-policy-catalog-readiness.md and existing advisory issue #69 before release/activation.

### Patch Changes

- Updated dependencies [eab0cef]
- Updated dependencies [3d9b0df]
  - @dojocoding/hacienda-sdk@0.5.0
  - @dojocoding/hacienda-shared@0.5.0

## 0.4.2

### Patch Changes

- b6b25b4: Correct shared fiscal document codes, preserve current official schema provenance, enforce document identity and tax consistency, and use Costa Rica calendar dates in claves. Scope MCP invoice numbering by issuer/environment and invalidate authenticated clients after profile or credential changes. Preserve existing HTTP cancellation and redirect protections, make token deadlines configurable, disable mutation replays by default, and redact diagnostic secrets. Add regression coverage and document actual sandbox reception failures separately from offline test success. Live acceptance of all document families remains a release gate.
- Updated dependencies [b6b25b4]
  - @dojocoding/hacienda-sdk@0.4.2
  - @dojocoding/hacienda-shared@0.4.2

## 0.4.1

### Patch Changes

- 7c800ab: Accept the full IDP username issued by Tico Factura without changing hyphens or the environment domain. SDK credentials support `username` plus `password`, with the existing identification-based format retained as a fallback. CLI login accepts `--username` or `HACIENDA_USERNAME`, saves the username separately from the taxpayer ID, and shared CLI/MCP bootstrap restores it (with an environment override). Profiles may omit a configured signing certificate by using an empty certificate path, allowing login to save successfully.
- Updated dependencies
- Updated dependencies [7c800ab]
- Updated dependencies [682bce8]
  - @dojocoding/hacienda-shared@0.4.1
  - @dojocoding/hacienda-sdk@0.4.1

## 0.4.0

- Declare Node.js 22+ and public package metadata; verify installed TypeScript consumers and ship corrected upgrade documentation.
- Report the package manifest version in CLI/MCP metadata instead of a hardcoded version.

### Minor Changes

- eaf7cff: Validate XML offline against the vendored Hacienda v4.4 schemas before submission.
  Fix discount totals, reconcile summaries with detail, serialize sequence resets
  and increments, and enforce concurrent API rate limits. Return nonzero CLI exit
  codes for rejected submissions. MCP invoice creation requires the actual system
  provider ID and validates generated documents; its JSON schema resource now
  reflects the tool input schema.

### Patch Changes

- 4e89886: Harden cancellation, submission deadlines, response/XML limits, certificate
  readiness, secret-safe diagnostics and retry semantics. Fix standalone MCP ESM
  startup and validate inputs before sequence allocation. Update security-sensitive
  dependencies and add hostile-input, cryptographic, local HTTP lifecycle,
  multiprocess sequence and installed-package regression suites.

  Submission timeout now covers POST and polling; POST/PATCH are not automatically
  retried. HTTP requests default to a 30-second deadline and reject redirects.
  See docs/security-hardening.md for input caps and remaining trust boundaries.

- Updated dependencies [eaf7cff]
- Updated dependencies [4e89886]
  - @dojocoding/hacienda-sdk@0.4.0
  - @dojocoding/hacienda-shared@0.4.0

## 0.3.0

### Minor Changes (BREAKING — pre-1.0)

- Draft wizard and templates produce v4.4-shaped documents (`proveedorSistemas`, `codigoActividadEmisor`, emisor `ubicacion`, payment methods inside `resumenFactura`). Tax-free lines carry the required exempt IVA entry and foreign receivers are collected as ID type 05, so `hacienda draft` output always passes `hacienda submit` validation. Pickers include the v4.4 payment methods (05/06/07) and IVA rates 09–11.

### Patch Changes

- Updated dependencies
  - @dojocoding/hacienda-sdk@0.3.0
  - @dojocoding/hacienda-shared@0.3.0

## 0.2.0

### Minor Changes

- Rename npm scope from `@hacienda-cr` to `@dojocoding` for DojoCoding ecosystem branding. All packages now published under the `@dojocoding` org. No API changes.

### Patch Changes

- Updated dependencies
  - @dojocoding/hacienda-shared@0.2.0
  - @dojocoding/hacienda-sdk@0.2.0

## 0.1.0

### Minor Changes

- Initial public release of hacienda-cr — TypeScript SDK, CLI, and MCP Server for Costa Rica electronic invoicing (Hacienda API v4.4).

  **@dojocoding/hacienda-shared** — Shared types, Zod schemas, and constants for all 7 document types, tax codes, and identification types.

  **@dojocoding/hacienda-sdk** — Core SDK with OAuth2 authentication, 50-digit clave generation/parsing, XML builder, XAdES-EPES digital signing, API client with submission/polling, and document builders for all 7 electronic document types.

  **@dojocoding/hacienda-cli** — `hacienda` CLI binary for login, invoice drafting, validation, signing, submission, status checking, and document listing.

  **@dojocoding/hacienda-mcp** — MCP Server exposing invoice creation, status checking, document retrieval, taxpayer lookup, and reference data as AI-accessible tools and resources.

### Patch Changes

- Updated dependencies
  - @dojocoding/hacienda-shared@0.1.0
  - @dojocoding/hacienda-sdk@0.1.0
