# @dojocoding/hacienda-shared

## 0.16.3

### Patch Changes

- e30ed25: Version alignment with the linked SDK/CLI/MCP 0.16.3 release.

## 0.16.2

### Patch Changes

- No code changes. The shared package moves to 0.16.2 so that all four public packages keep one release version.

## 0.16.1

### Patch Changes

- No code changes. The shared package moves to 0.16.1 so that all four public packages keep one release version.

## 0.16.0

### Minor Changes

- 66666af: Accept the CIIU4 activity-code format `####.#` everywhere an economic activity code is taken.

  The Registro Único Tributario now issues codes such as `6209.0`. In a live sandbox run on 2026-12-02, Hacienda rejected the six-digit form `620900` with -408 (FE emisor) and -411 (FEC receptor) for a taxpayer registered under `6209.0`, and accepted `6209.0`. FE and the decimal documents already accepted both forms. The exact FEC (`codigoActividadEmisor`, `codigoActividadReceptor`), the exact recipient message and the decimal recipient message accepted only six digits, so an FEC for such a buyer could not be built.
  - New `CodigoActividadSchema` (shared): six digits or `####.#`. All five activity fields now use it.
  - No previously accepted input is rejected.

- 5b9a15f: MensajeReceptor (MR) transport (roadmap P1-1). MR is no longer refused. It is submittable with the new `SubmissionRequest.consecutivoReceptor` and tracked by the composite key `{clave}-{consecutivoReceptor}`. This follows the wire format an exploratory sandbox run observed on 2026-12-03.
  - The SDK checks MR requests against the MR XML before any persistence or network access. `consecutivoReceptor` must be 20 digits, have a 05/06/07 type matching `Mensaje`, and equal `NumeroConsecutivoReceptor`. `clave` must be the original document's clave. The POST `emisor` must be the original issuer and `receptor` the sender. An MR without the consecutive, or a consecutive on any other document, throws `ValidationError`. REP stays refused.
  - `buildSubmissionRequest` builds an MR request from the XML: original `Clave`, `FechaEmisionDoc`, `NumeroCedulaEmisor` as `emisor`, `NumeroCedulaReceptor` as `receptor` and `consecutivoReceptor`. The MR XML has no identification types, so the new `options.identificationTypes` is required for an MR and never inferred. The new `options.consecutivoReceptor` optionally binds the expected consecutive. Both options are refused for other families.
  - `getStatus` and `reconcileByClave` accept `{ consecutivoReceptor }`. They query `GET /recepcion/{clave}-{consecutivoReceptor}` and require that composite in the response. `submitAndWait` polls only the composite. An HTTP 400 POST triggers one status query on it, never a re-POST. The original document's status is never used as the MR outcome. `not_found` stays inconclusive.
  - The submission-identity guard keys an MR by the composite, so an MR and its original FE never collide. `FileSubmissionIdentityStore` accepts composite keys.
  - Persistent `submitAndWait` (`DocumentStore`) refuses MR with a `ValidationError`.
  - New exports: `recipientMessageKey`, `submissionStatusKey`, `isRecipientConsecutive` and the `StatusQueryOptions` type.
  - `getFamilySupport()` reports MR as `submit: "unverified"` with exploratory sandbox evidence. NC and ND are now `allowed`, with their recorded sandbox acceptances (total NC and ND on 2026-12-02, partial NC on 2026-12-03). FE/TE evidence also cites the 2026-12 runner runs. Production behavior is not proven for any family. The MCP family-support resource description reflects this.

## 0.15.0

### Minor Changes

- 3492938: Raise `engines.node` from `>=22` to `>=22.12`. The XAdES signing dependencies (xadesjs/xmldsigjs 3) require Node `^20.19 || >=22.12`, so the declared range now matches what actually runs. The four linked packages move together.
- 49eb3b7: Fix IVA tax code 08 (IVA Régimen de Bienes Usados, factor): its amount is now
  `factorCalculoIVA × subtotal` on every path. This changes the output and the
  validation of documents that use code 08. Documents without code 08 keep their
  bytes.

  Anexos y Estructuras v4.4: p. 37 (Codigo) "Al utilizar el código 08, se debe
  utilizar para el cálculo de factor del IVA por el subtotal"; p. 39
  (FactorCalculoIVA, Decimal 5,4) the factor "Debe expresarse en formato
  decimal" and is validated as present for 08 "caso contario se rechazará";
  p. 42 (Monto) "se obtiene de la multiplicación del factor por el subtotal".
  The 2024 and 2026 v4.4 XSDs declare `Tarifa` and `FactorCalculoIVA`
  `minOccurs="0"`, factor `totalDigits 5`, `fractionDigits 4`.
  - Legacy Number (`calculateTaxAmount`, `calculateLineItemTotals`,
    `createLegacyCalculator` in both rounding modes): `LineItemTaxInput` gains
    `factorCalculoIVA`. Code 08 is taxed on the subtotal (not the base
    imponible), rounded with the calculator's rounder, and the calculated
    `Impuesto` carries `factorCalculoIVA`. Code 08 without a factor now throws
    (it used to compute `tarifa` on the base imponible). Signatures are
    unchanged.
  - Exact `DecimalDocument*`: `subtotal × factor` on scaled integers, HALF_UP to
    5 decimals. `DecimalTaxInputSchema` no longer requires `tarifa` for 08 and
    requires `factorCalculoIVA` instead.
  - `validateFacturaInput` checks the 08 amount against factor × subtotal; a
    `tarifa` on 08 is informational and no longer enters the check.
  - MCP `create_invoice` accepts `factorCalculoIVA` on a tax (required for 08).
  - `ImpuestoSchema.factorCalculoIVA` now enforces the XSD's 4 decimals.
  - Fail closed where the Anexo is silent (open questions in docs/roadmap.md,
    P0-4c): exoneración on code 08 and `factorCalculoIVA` on any code other than
    08 are rejected by the calculators, the exact schema and the validator.

### Patch Changes

- d97da4f: Stop requiring `codigoTarifaIVA` for IVA tax code 08 (IVA Régimen de Bienes
  Usados, factor).

  Anexos y Estructuras v4.4, p. 38, says `CodigoTarifaIVA` "Se convierte en
  obligatorio para los Códigos 01, 07. de la nota 8", and every vendored v4.4 XSD
  (2024 and 2026) declares it `minOccurs="0"`. `validateFacturaInput` and the
  exact `DecimalTaxInputSchema` now require it only for codes 01 and 07, so valid
  used-goods documents are no longer rejected. Code 08 still requires
  `factorCalculoIVA` (p. 39). Codes 01 and 07 without a rate code are still
  rejected.

  The legacy `number` validator's 0.001 comparison tolerance is now an internal,
  named and documented constant (`LEGACY_NUMBER_TOTALS_TOLERANCE`, not exported
  from the package). It is an implementation tolerance
  for binary floats, not a Hacienda rule: the Anexo publishes no numeric
  tolerance. Its value is unchanged, so no previously accepted input is
  rejected. The exact `Decimal*` / `Exact*` paths already compare at 5 decimals
  with no tolerance; new regressions pin that a 0.00001 difference is rejected.

## 0.14.0

### Minor Changes

- 4d12b71: Add additive exact decimal-text document DTOs, calculation and XML builders for all seven v4.4 documents and `MensajeReceptor` in the shared/SDK API. The CLI (draft validation/submission) and MCP (`create_invoice_exact`) exact inputs are Factura Electrónica (01) only. Decimal bounds follow the official XSD (`TarifaExonerada` and the alcohol `Porcentaje` allow 4 digits with 2 decimals) and an IVA `tarifa` must match its `codigoTarifaIVA`. Like the current exact family, line discounts cascade on the remaining base (each strictly smaller than it) and `medioPago` is required unless the sale condition is 02, 08 or 10. CLI drafts saved by 0.13.0 with a numeric `tarifa` keep loading and keep their verbatim XML bytes. Existing `Number` APIs and published bytes remain unchanged; this change does not promote 1.0.
- eb28cd7: Correct two exact-family rules against Anexos v4.4.

  **Discounts cascade on the remaining base.** In every current exact
  calculator (FE, TE, total and partial NC, ND, FEC, FEC foreign service, FE
  replacement and FEC used-personal goods), each line discount now applies to the
  base that remains after the previous discount. Percentages are rounded HALF_UP
  to five decimals; absolute amounts are carried unchanged. Only lines where a
  percentage discount follows another discount change; for them `montoDescuento`,
  `subTotal`, `baseImponible`, tax and totals differ. Example: a line
  of 100 with two 10% discounts was 10.00000 + 10.00000 (subtotal 80.00000,
  total 90.40000) and is now 10.00000 + 9.00000 (subtotal 81.00000, total
  91.53000). Callers that computed `medioPago` from the old rule must recompute
  it, or the payment reconciliation rejects the document. A discount that
  consumes the whole remaining base still throws the same `RangeError`.

  `calculateRetainedExactFe` keeps its frozen historical rule: every percentage
  is computed on the line gross, and the line is rejected with the same
  `RangeError` as before when the sum of the discounts reaches the gross.

  **`medioPago` is conditional.** It is required unless the governing sale
  condition is 02, 08 or 10. When present it still holds 1–4 allocations that
  must equal the invoice total. When it is absent or empty, the calculated summary
  has no `medioPago` and the XML has no `MedioPago` node. The governing condition
  is the document's own for FE, TE, FEC, FEC foreign service and FE replacement,
  the original's for total NC, partial NC and ND, and the literal 13 (never
  exempt) for FEC used-personal goods.

  This is a type-level change. `medioPago` is now optional in `ExactFeInput`,
  `ExactTeInput`, `ExactFecInput`, `ExactFecForeignServiceIva13Input`,
  `ExactNcPartialInput` and `ExactNdInput`, and in the FE they carry (`original`
  of `ExactNcTotalInput`, `ExactNcPartialInput` and `ExactNdInput`; `replacement`
  of `ExactFeReplacementInput`). It is also optional in
  `ExactFeSummarySchema`, so `ExactFeCalculated["resumenFactura"]["medioPago"]`
  and the calculated types derived from it may be `undefined`. Code that reads
  `resumenFactura.medioPago` must handle that case. The FEC used-personal goods
  calculated summary still requires at least one allocation.

  New shared export: `RetainedExactFeCalculatedSchema` (and the
  `RetainedExactFeCalculated` type), which requires the non-empty historical
  allocation of the retained calculator's output. The broad
  `ExactFeCalculatedSchema` decoder still reads historical zero allocations.

- 0b034cc: Refuerza la validación semántica de `InformacionReferencia` (Ítem 1 de `docs/testing/sdk-robustness-audit.md`):
  - `tipoDoc === "99"` requiere `tipoDocOtros` (y viceversa); `codigo === "99"` requiere `codigoOtros` (y viceversa).
  - `ReciboElectronicoPago` admite el motivo de referencia `"17"` (pago de comprobante); otros documentos lo rechazan.
  - La referencia del REP exacto exige `numero` (el XSD del REP exige `Numero`); `RepInformacionReferenciaSchema` y `DecimalRepReferenceSchema` se exportan.
  - IVA `"07"` (cálculo especial) exige `codigoTarifaIVA`; la correspondencia `tarifa` ↔ `codigoTarifaIVA` solo aplica a `"01"`.
  - IVA `"08"` (bienes usados) exige `factorCalculoIVA`.

  Es un endurecimiento de entrada: documentos que antes se aceptaban con `tipoDoc`/`codigo` `"99"` sin su texto `*Otros` (o con `*Otros` sin `"99"`), con `codigo` `"17"` fuera del REP, o con una referencia REP exacta sin `numero`, ahora se rechazan. `codigo` sigue siendo opcional para cualquier `tipoDoc`, y el esquema legado sigue descartando claves desconocidas. En paquetes pre-1.0 esto es un cambio de ruptura (`minor`). Consulta `MIGRATION.md` para los patrones de corrección.

### Patch Changes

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

## 0.13.0

### Patch Changes

- 884f6b8: Document how to override the sandbox reception host.

  Hacienda has not confirmed the `api-sandbox` host and the v4.4 annex still lists the
  old route. If the host changes again, pass your own `envConfig` with a custom
  `apiBaseUrl` (for example `{ ...getEnvironmentConfig(Environment.Sandbox), apiBaseUrl }`)
  to `TokenManager` and `HttpClient` instead of waiting for a release.

- a97627e: Point the sandbox at `api-sandbox.comprobanteselectronicos.go.cr/recepcion/v1`.

  The previous URL fails at the API gateway with 403 `IncompleteSignatureException`
  for any bearer token, so no document could reach the sandbox.

## 0.12.1

### Patch Changes

- Normalize malformed XML namespace failures to safe structured signature-verification
  errors, suppress parser diagnostics and keep legacy XML errors generic. Preserve
  explicit pinning and all valid-signature checks. Keep the four public package
  versions aligned. The v0.12.0 publication workflow was cancelled and its tag is
  preserved; this correction uses a new immutable 0.12.1 release identity.

## 0.12.0

Prepared release; its publication workflow was cancelled. Included in 0.12.1.

### Minor Changes

- 40ed072: Add generated catalogs and opt-in bounded decimal schemas while preserving legacy Number APIs.
  Add strict legacy builder XML inversion, pinned EPES document verification, a bounded official
  2026 civil calendar and explicit persistent delivery. Fix the signer Signature Id/Target binding.
  Persist sequence and signed document bytes in one synchronized ledger; never reuse issued numbers.
  The transport simulator stays a private workspace tool. No new fiscal acceptance claims or
  automatic replay after ambiguous submission are introduced.

## 0.11.0

### Minor Changes

- de74384: Complete October 2026 v4.4 compatibility in the legacy Number APIs: accept ten-character alphanumeric legal entity IDs and special three-digit phones; expose specific-tax data with five-decimal alcohol proportions and amount-only ISC calculation; include applicable specific taxes in the IVA base and all net taxes in totals. Carry updated fields through MCP and allow alphanumeric claves in CLI document queries. Preserve existing reference catalogs, public v4.4 field names, foreign-ID handling, and strict exact-API boundaries.

  Recalculate stored mixed-tax totals. Offline XSD validation does not establish live Hacienda acceptance.

## 0.10.0

### Minor Changes

- 7d5891a: Add exact-string ordinary partial NC amount correction and independently valid
  FE replacement with an explicit institutionally rejected FE reference. Preserve
  existing current/retained and Number APIs. Source math/XML does not establish
  acceptance, cumulative credit authority, legal age, cash receipt or live activation.
- e7c4fdc: Add a bounded exact domestic ordinary IVA13 FEC source/calculator/XML API. Preserve actual supplier Emisor and buyer Receptor, buyer-owned 08 identity, mandatory buyer activity and explicit supporting evidence. Derived amounts remain decimal text. Existing FE/TE/ND/NC and legacy behavior remain unchanged; foreign 05 and used-goods 06/condition 13 need separate reviewed source contracts. No publication, supplier qualification, VAT eligibility or app activation is implied.
- a59d968: Add an exact ordinary domestic FE-reference ND amount-increment source contract, independent decimal calculation and genuine ND02 XML builder. Explicit original line/reference binding preserves original facts while calculating only positive incremental amounts. Also align the unreleased exact TE issuer-name minimum with native XSD (five Unicode characters); ND copied issuer/receiver/commercial names enforce their own native Unicode bounds. Existing FE/NC/current/retained and Number APIs remain unchanged. This contributes to the single coherent domestic V1 release tracked in #85; no publication, legal-age eligibility or app activation is implied.
- 6381143: Add source-only exact ordinary domestic TE schemas, calculation and XML building with optional actual receiver. Monetary strings never pass through Number. Existing FE/current/retained and legacy Number APIs remain compatible. No new family activation, retained signing builder or live acceptance is implied; this source slice contributes to the coherent domestic V1 release tracked in issue #85.
- 6297a5b: Add an explicitly selected foreign-service ordinary IVA13 FEC source/calculator/XML
  contract. Preserve actual supplier 05 and foreign address/reference 16/reason 11,
  buyer-owned 08 identity, positive exact allocations and existing family outputs.
  Supplier identity does not establish tax liability, eligibility, creditability or
  acceptance; used-goods06/condition 13 and other regimes remain separately required.
  No publication or app activation is implied.
- 43feefa: Add source-bound exact recipient confirmation for ordinary domestic FE, with
  original full tax/total and buyer-owned message consecutive. Preserve legacy
  Number APIs. Source/native/signature structure does not establish tax entitlement,
  institutional acceptance, legal timing or recipient transport/recovery authority.
- e8fa2ed: Add an explicitly selected exact non-subject personal-used-goods FEC source with
  supplier06, buyer-owned08 identity, condition13, tariff11, ordinary commercial
  discounts and exact positive allocations. This does not infer qualification,
  credit, tax payment, resale treatment, acceptance or transport authority.
- a1e0e1c: Validate current exact FE party names against native Unicode bounds and require
  positive supplied payment allocations (including new exact TE). Preserve the
  separate historical source/math and calculated-output decoding contracts, actual
  0.9 originals and legacy Number APIs. A future reviewed published producer tuple
  must distinguish this stricter current contract from retained 0.9; no release,
  app adoption or fiscal acceptance follows from the source change.

## 0.9.0

### Minor Changes

- 72a7670: Require positive one-to-five-digit credit days for current exact FE conditions 02/10 and reject any explicitly supplied zero term while preserving valid leading-zero lexemes. Preserve the existing REP-only 09/11 exclusion and additionally reject FEC-only 13 in current exact FE inputs, while preserving other valid FE conditions and historical read-only 13 compatibility. Add an explicitly read-only retained exact FE schema/calculator for independently bound historical 0.6–0.8 source facts; it does not provide an XML builder or grant signing/transport authority. Legacy Number APIs are unchanged. CLI/MCP participate in the coordinated linked release; no new adapter endpoint or fiscal activation is introduced.

## 0.8.0

### Minor Changes

- 813e329: Correct the read-only Hacienda history contract across all four packages. Lists consume metadata arrays, combined domestic party filters and observed 200/206 range headers; details return metadata/references rather than promised XML/status. Reject unsupported date/legacy filters before authentication and propagate SDK request cancellation and MCP history-request signals (preexisting shared MCP bootstrap remains internally time-bounded, not caller-cancelled). Preserve wrapper names and exact identifier strings, with an explicit pre-1.0 minor migration for removed fictional total/status/XML fields. No automatic paging, completeness claim, live Hacienda verification or fiscal mutation changes.

## 0.7.0

### Minor Changes

- cf1db1e: Add a strict exact-string total credit note for one ordinary domestic IVA13 FE in CRC/USD. Preserve existing numeric and exact FE contracts. New source-only calculator/builder require a matching original FE reference and an independent NC identity; no partial credit, rejected-document replacement, refund or fiscal acceptance is inferred.

  Compare full ISO fractional-second chronology, require the current annex's 3–180-character reason and reject NC-inapplicable copied sale/party/credit-term facts. The caller must independently enforce the ten-year reference limit using its trusted actual issuance/submission clock; no hidden clock or invented leap-anniversary rule is added.

## 0.6.0

### Minor Changes

- f5db7b8: Add `ExactFeInputSchema`/`ExactFeCalculatedSchema`, string-only monetary/quantity
  schemas and `calculateExactFe`/`buildExactFacturaXml` for explicitly named
  `FE-domestic-ordinary-iva13-v1`. Use scaled BigInt with documented five-decimal
  half-up boundaries and canonical exact XML strings. Preserve legacy Number APIs;
  reject unsupported regimes, coercion, overflow and inconsistent full payment
  allocation. Exclude special transaction02–13, gift/bonus discount01–03 and zero-net/free lines; enforce the declared CABYS service/goods prefix classification without claiming a full catalog lookup. No fiscal activation or CLI/MCP migration is implied.

## 0.5.0

### Minor Changes

- 3d9b0df: Align the reviewed A2 runtime subset with official policy/catalog evidence, without importing the unmerged Money migration. Generated XAdES now contains the exact `/xml-schemas/` policy identifier and SHA256 of the retained official PDF. The signer uses xadesjs' supported precomputed `digestValue`; the previous `hash.value` cast was ignored and hashed the identifier XML instead.

  Release compatibility: signed policy wire bytes change. Exoneration12 (unsupported by the official XSD) and the wrong Ohm homograph are rejected. Use U+2126 for Ohm and the canonical `SERVICIOS_TURISTICOS_ICT` accessor for 06; its historical alias remains deprecated. Corrected0.4.2 document codes and aliases remain intact. Public monetary number DTOs and maintenance identity/rate guards are unchanged.

  Independent libxml2/OpenSSL checks verify reference digests/RSA and reject tampering; packed consumers verify actual policy emission. This does not establish institutional response trust, certificate-chain/revocation status, full exact-decimal DTO integrity or real Hacienda acceptance. See docs/specs/a2-policy-catalog-readiness.md and existing advisory issue #69 before release/activation.

## 0.4.2

### Patch Changes

- b6b25b4: Correct shared fiscal document codes, preserve current official schema provenance, enforce document identity and tax consistency, and use Costa Rica calendar dates in claves. Scope MCP invoice numbering by issuer/environment and invalidate authenticated clients after profile or credential changes. Preserve existing HTTP cancellation and redirect protections, make token deadlines configurable, disable mutation replays by default, and redact diagnostic secrets. Add regression coverage and document actual sandbox reception failures separately from offline test success. Live acceptance of all document families remains a release gate.

## 0.4.1

### Patch Changes

- Align the shared package with the coordinated 0.4.1 SDK, CLI, and MCP patch release. No shared schema or runtime behavior changes are included.

## 0.4.0

- Declare Node.js 22+ and public package metadata; verify installed TypeScript consumers and ship corrected upgrade documentation.

### Patch Changes

- 4e89886: Harden cancellation, submission deadlines, response/XML limits, certificate
  readiness, secret-safe diagnostics and retry semantics. Fix standalone MCP ESM
  startup and validate inputs before sequence allocation. Update security-sensitive
  dependencies and add hostile-input, cryptographic, local HTTP lifecycle,
  multiprocess sequence and installed-package regression suites.

  Submission timeout now covers POST and polling; POST/PATCH are not automatically
  retried. HTTP requests default to a 30-second deadline and reject redirects.
  See docs/security-hardening.md for input caps and remaining trust boundaries.

## 0.3.0

### Minor Changes (BREAKING — pre-1.0)

- **Hacienda v4.4 structural compliance.** Types, Zod schemas, and constants now model the official v4.4 "Anexos y Estructuras" exactly (verified against the official XSDs):
  - `codigoActividad` renamed to `codigoActividadEmisor`; new required `proveedorSistemas`; optional `codigoActividadReceptor` and `condicionVentaOtros`.
  - `medioPago` moved from the document root into `resumenFactura.medioPago` — entries of `{ tipoMedioPago, medioPagoOtros?, totalMedioPago }` (up to 4).
  - `Impuesto.codigoTarifa` renamed to `codigoTarifaIVA`; IVA rate codes 09–11 added; `Exoneracion` uses the v4.4 shape (`tarifaExonerada`, coded `nombreInstitucion`, `tipoDocumentoOtros`, `articulo`/`inciso`).
  - `Descuento` requires `codigoDescuento`; `OtroCargo` uses `tipoDocumento`/`identificacionTercero`/`montoCargo`; `InformacionReferencia` gains `tipoDocOtros`/`codigoOtros` with codes from the April 2026 revision (13–16, 17 REP-only, doc types 19–20).
  - `Emisor.ubicacion` required (no `fax`); `Receptor` drops `identificacionExtranjero` in favor of ID type `05` + `otrasSenasExtranjero`; identification types `05`/`06` added.
  - Official catalogs vendored verbatim: 101 units of measure, full ISO-4217 currency list, v4.4 sale conditions (REP-only 09/11 in `REP_SALE_CONDITIONS`).
  - Clave schemas accept an alphanumeric taxpayer segment (April 2026 revision, mandatory 2026-11-01); all other segments stay numeric.
  - Fixed sandbox API base URL (`recepcion-sandbox` path) and production logout URL.
- Catalog schemas are now derived from the constants (`TaxCodeSchema`, `IvaRateCodeSchema`, `PaymentMethodSchema`, `SaleConditionSchema`, `ExonerationTypeSchema`), so catalog additions happen in one place.

See `MIGRATION.md` at the repository root for the 0.2 → 0.3 migration guide.

## 0.2.0

### Minor Changes

- Rename npm scope from `@hacienda-cr` to `@dojocoding` for DojoCoding ecosystem branding. All packages now published under the `@dojocoding` org. No API changes.

## 0.1.0

### Minor Changes

- Initial public release of hacienda-cr — TypeScript SDK, CLI, and MCP Server for Costa Rica electronic invoicing (Hacienda API v4.4).

  **@dojocoding/hacienda-shared** — Shared types, Zod schemas, and constants for all 7 document types, tax codes, and identification types.

  **@dojocoding/hacienda-sdk** — Core SDK with OAuth2 authentication, 50-digit clave generation/parsing, XML builder, XAdES-EPES digital signing, API client with submission/polling, and document builders for all 7 electronic document types.

  **@dojocoding/hacienda-cli** — `hacienda` CLI binary for login, invoice drafting, validation, signing, submission, status checking, and document listing.

  **@dojocoding/hacienda-mcp** — MCP Server exposing invoice creation, status checking, document retrieval, taxpayer lookup, and reference data as AI-accessible tools and resources.
