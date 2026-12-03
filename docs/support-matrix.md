# Document-family support matrix

What this repository can build, validate, sign and submit for each Hacienda
document family, and which real Hacienda evidence exists. Reviewed 2026-12-03
against `main` after 0.16.0.

The machine-readable source is the SDK's `getFamilySupport()`. The CLI prints it
with `hacienda support [--json]`, and the MCP server exposes it as the
`hacienda://reference/family-support` resource. Keep this page and that function
in step.

## Validation status

**Tested and validated.** The SDK's own submission path was accepted by
Hacienda's sandbox (terminal `aceptado`) for FE, TE, NC (total and partial), ND,
FEC and MensajeReceptor (mensaje 1, 2 and 3) on 2026-12-02/03, using a real
sandbox taxpayer, a Hacienda-issued sandbox certificate and the official
endpoints. Every run has an evidence bundle that re-verifies offline. Every
release also passes the offline suite: official 2024 and 2026 v4.4 XSDs, XAdES-EPES
signing, over 2,500 tests and packed-consumer checks.

**Production.** The SDK is used in production by its users
(maintainer-reported). This repository holds no production evidence bundles, so
the "Production evidence" column records what the repository itself can
verify, not whether the family is used in production.

**Not submittable.** REP is refused until its monetary projection is resolved.
FEE is submittable but has no sandbox evidence yet.

Each column is separate evidence: passing input validation, XSD conformance or a
local signature check does not by itself establish Hacienda acceptance.

## Matrix

| Family                            | Codes    | Legacy Number builder | Decimal-text builder | Exact builder (named cases)                                         | XSD conformance¹ | Signing² | Submit      | Sandbox evidence       | Production evidence |
| --------------------------------- | -------- | --------------------- | -------------------- | ------------------------------------------------------------------- | ---------------- | -------- | ----------- | ---------------------- | ------------------- |
| FE Factura Electrónica            | 01       | yes                   | yes                  | ordinary IVA13 (`buildExactFacturaXml`), replacement                | yes              | tested   | allowed     | accepted, SDK 0.12.1³⁷ | none                |
| TE Tiquete Electrónico            | 04       | yes                   | yes                  | `buildExactTiqueteXml`                                              | yes              | tested   | allowed     | accepted, SDK 0.12.1³  | none                |
| NC Nota de Crédito                | 03       | yes                   | yes                  | total and partial                                                   | yes              | tested   | allowed⁶    | accepted, 2026-12-02⁶  | none                |
| ND Nota de Débito                 | 02       | yes                   | yes                  | `buildExactNotaDebitoXml`                                           | yes              | tested   | allowed⁶    | accepted, 2026-12-02⁶  | none                |
| FEC Factura Electrónica de Compra | 08       | yes                   | yes                  | domestic ordinary IVA13, foreign-service IVA13, used personal goods | yes              | tested   | allowed⁴    | accepted, 2026-12-03⁴  | none                |
| FEE Factura de Exportación        | 09       | yes                   | yes                  | none                                                                | yes              | untested | unverified  | none                   | none                |
| REP Recibo Electrónico de Pago    | 10       | yes                   | yes                  | none                                                                | yes              | untested | **refused** | none                   | none                |
| MR Mensaje Receptor               | 05/06/07 | yes                   | yes                  | `buildExactMensajeReceptorXml`                                      | yes              | tested   | allowed⁵    | accepted⁵              | none                |

1. The legacy builder fixtures validate against both vendored official XSD
   generations (2024 and 2026) with native `xmllint`
   (`packages/sdk/src/documents/xsd-conformance.integration.spec.ts`). The exact
   builders have their own native XSD tests. Conformance covers the fixtures, not
   every possible input.
2. The signer (`signXml`, XAdES-EPES) is generic. "tested" means a synthetic
   signed document of that family passes signed-XSD validation in the test suite.
   A synthetic certificate proves XML mechanics, not signer authority.
3. A factura and a tiquete built and signed with SDK 0.12.1 reached a terminal
   `aceptado` in the sandbox. See [sandbox 403 investigation](testing/sandbox-403-debug.md).
4. All three named FEC cases were accepted: domestic ordinary (the POST party
   mapping is sandbox-verified, see [FEC POST party mapping](#fec-post-party-mapping)),
   foreign-service IVA13 and used personal goods (see
   [issue #85 cases](#sandbox-evidence-2026-12-03-issue-85-cases)).
5. Submittable with `consecutivoReceptor`; see
   [MensajeReceptor transport](#mensajereceptor-transport). The wire format was
   accepted in one exploratory sandbox run outside the SDK's gated API
   ([wire format](#mensajereceptor-wire-format-exploratory-sandbox-run-2026-12-03)).
   On 2026-12-03 the SDK's own transport (`submitAndWait` with
   `consecutivoReceptor`, through the sandbox runner) was accepted for mensaje 1,
   2 and 3.
6. Total NC and ND accepted on 2026-12-02, partial NC on 2026-12-03, through
   `scripts/validate-sdk-sandbox.mjs` with private evidence bundles (see
   [sandbox evidence](#sandbox-evidence-2026-12-02) and the
   [roadmap](roadmap.md)).
7. The exact replacement of a rejected FE (`buildExactFacturaReplacementXml`,
   reference 10/16) was accepted on 2026-12-03; see
   [issue #85 cases](#sandbox-evidence-2026-12-03-issue-85-cases).

"Submit: allowed" means the SDK submits the family and a real sandbox acceptance
is recorded. "unverified" means the SDK submits it but no real acceptance of
the SDK's own submission path is recorded. "refused" means the SDK throws before
signing or POST. "Production evidence: none" means no production evidence
bundle is stored in this repository; see [Validation status](#validation-status).

Roadmap item P0-9 refers to "family 09/10 (REP)". Code 09 is the export invoice
(FEE), not REP. FEE is not gated; it is unverified.

## Tax-code caveats

IVA 08 (IVA Régimen de Bienes Usados, factor) is computed as
`factorCalculoIVA × subtotal` (Anexos v4.4, pp. 37, 39, 42) by the legacy
Number calculators, the decimal-text `DecimalDocument*` path, the legacy
validator and MCP `create_invoice`. `Tarifa` and `CodigoTarifaIVA` are optional
for 08. Exoneración on an 08 line is refused on every path because the Anexo
does not define its amount ([roadmap](roadmap.md) P0-4c). No exact builder has
an 08 named case, and no 08 document has sandbox evidence.

## Refused families

The SDK throws `UnsupportedDocumentFamilyError` (code
`HaciendaErrorCode.UNSUPPORTED_FAMILY`, with `family`, `reason` and `docsUrl`)
for REP. The check runs:

- in `submitDocument` and `submitAndWait`, before any persistence or network
  access;
- in `hacienda submit`, before reading the certificate or signing;
- in your own code, via `assertSubmittableDocument({ clave, xml })`, before
  signing.

A document is refused when its XML root is `ReciboElectronicoPago`, or, when
the root is not a known Hacienda document, when its clave document type is 10.

The REP XML builders stay available and are not submittable:
`buildReciboPagoXml` and `buildDecimalReciboPagoXml`. Use them for source, XSD
and archive work only.

### REP

The exact monetary projection of a real partial payment into the reduced REP
line and summary is unresolved. The annex fixes the field meanings, but several
contradictory mappings pass the native XSD, and no official worked REP 10
example or written clarification selects one. The gate lifts only with that
oracle. See [REP monetary oracle research](rep-monetary-oracle-research.md).

## MensajeReceptor transport

MR submission follows the
[wire format observed in the sandbox](#mensajereceptor-wire-format-exploratory-sandbox-run-2026-12-03)
(roadmap P1-1). The earlier
[transport correlation research](mr-transport-correlation-research.md) found no
documented receiver-specific outcome oracle; the sandbox run supplied one, the
composite status key, which this SDK now relies on.

**Request.** `SubmissionRequest.consecutivoReceptor` is required for an MR and
refused on any other document (`ValidationError`). Before any persistence or
network access, the SDK checks against the MR XML that:

- `consecutivoReceptor` is 20 digits with positive branch, terminal and
  sequence, equals `NumeroConsecutivoReceptor`, and its type (characters 9–10)
  matches `Mensaje` (1→05, 2→06, 3→07);
- `clave` is the XML `Clave`, that is, the original document's clave;
- the POST `emisor` is the original issuer (`NumeroCedulaEmisor`) and the POST
  `receptor` is present and is the message sender (`NumeroCedulaReceptor`).

An MR without `consecutivoReceptor`, and a clave of type 05–07 without a
recognisable XML root, are refused with `ValidationError`.

**Building the request.** `buildSubmissionRequest(signedMrXml, { identificationTypes: { emisor, receptor } })`
derives the whole request from the MR XML: `clave` = `Clave` (the original),
`fecha` = `FechaEmisionDoc`, `emisor` = `NumeroCedulaEmisor`, `receptor` =
`NumeroCedulaReceptor` and `consecutivoReceptor` = `NumeroConsecutivoReceptor`.
The MR XML carries the party numbers but not their identification types, and a
number does not determine its type (ten digits can be a cédula jurídica `02` or
a NITE `04`). The SDK therefore never infers a type: `identificationTypes` is
required for an MR (take it from the original document's Emisor and Receptor),
and each type/number pair must pass `IdentificacionSchema`. The optional
`consecutivoReceptor` option must equal the XML value. Both options are refused
for any other family. The sandbox runner passes the types from its MR input's
`original`.

**Outcome.** The MR key is `{clave}-{consecutivoReceptor}`
(`recipientMessageKey`, `submissionStatusKey`).

- `getStatus(http, clave, { consecutivoReceptor })` and
  `reconcileByClave(http, clave, { consecutivoReceptor })` query
  `GET /recepcion/{clave}-{consecutivoReceptor}` and require that composite in
  the response's `clave`. A bare original clave, or another consecutive, is an
  identity mismatch (`ApiError` / `unknown`), never an outcome.
- `submitAndWait` polls the composite only. After an HTTP 400 POST it queries
  the composite once and never re-POSTs. `SubmitAndWaitResult.clave` is the
  composite.
- `not_found` stays inconclusive and is never a permission to resubmit. For an
  MR, a sandbox "no ha sido recibido" cause may name the composite or the
  original clave, but no other consecutive.
- The original document's status is never read for an MR, so its acceptance
  can never be reported as the message's.

**Identity guard.** With an `identityStore`, the MR is keyed by the composite,
so an MR and its original FE never collide, and two MRs for one FE (different
consecutives) are separate. Records and `FileSubmissionIdentityStore` file
names then use the 71-character composite; custom stores must accept it.

**Persistent delivery.** `submitAndWait` with `persist`, `store` or
`resumePending` refuses an MR with `ValidationError`. `StoredDocument` is keyed
and validated by the 50-character clave and derives the situation from it; an
MR shares that clave with its original document and would collide. Use the
non-persistent path, optionally with an `identityStore`, and recover with
`reconcileByClave(clave, { consecutivoReceptor })`.

**Sandbox-verified (2026-12-03).** The SDK's own MR path (`submitAndWait` with
`consecutivoReceptor`, through the sandbox runner) was accepted for mensaje 1
(acceptance), 2 (partial acceptance) and 3 (rejection), and the runner's
`status` command read the composite key. Not yet exercised: the swapped POST
party mapping and callbacks carrying the composite.

## FEC POST party mapping

Status: **sandbox-verified, both mappings accepted; the SDK sends the XML
Emisor.** `buildSubmissionRequest(signedXml)` encodes the rule for every
family, FEC included: POST `emisor` = XML `Emisor/Identificacion`, POST
`receptor` = XML `Receptor/Identificacion` when present. For FEC that is the
supplier as `emisor` and the buyer as `receptor`. Hacienda's sandbox accepted
this mapping and the reverse one (2026-12-03, below), so the sandbox does not
discriminate. Only the
domestic ordinary FEC case was run.

### What the primary sources settle

Sources retrieved 2026-11-26:

- [Anexos y Estructuras v4.4](https://www.hacienda.go.cr/docs/ANEXOS_Y_ESTRUCTURAS_V4.4.pdf),
  99 pages, SHA256
  `6e093226b29b38c5c8de825f70c1b1cb8ed81e2f4a6eb0b3ff52708fc1eb2769`.
- [Reglamento de comprobantes electrónicos 44739-H](https://www.hacienda.go.cr/docs/REGLAMENTO_DE_COMPROBANTES_ELECTRONICOS.pdf),
  SHA256 `32da4200481b6c21522d4ace59e5255e15aae0624be077594dc65195189fe4fc`.
- [Comprobantes Electrónicos API v1](https://www.hacienda.go.cr/docs/ComprobantesElectronicosAPI.html),
  SHA256 `acd185b7e92d58250e835b929e0d3bbc17fe058b5304dc6fd1a1fbcc6f359b0d` on
  this retrieval.

These sources settle three points:

1. **XML Emisor is the supplier; XML Receptor is the buyer.** In the annex,
   Emisor identification type 05 (Extranjero No Domiciliado) is "de uso
   exclusivo" for FEC, and type 06 (No Contribuyente) is allowed only in FEC
   (p. 19). Footnotes 17 and 18 (p. 69) tie both to "los Datos del Emisor de la
   Factura Electrónica de Compra" for purchases from non-domiciled suppliers and
   used goods sold by a non-contributor. Those are the sellers FEC exists for.
2. **The buyer issues, signs and sends the FEC.** The annex says: "En caso de la
   Factura de Compra la misma debe de ser firmada por el Receptor que es quien la
   emite y la envía al validador" (p. 60). The Reglamento defines FEC as the
   "documento electrónico que emite el adquirente" (art. 2, definition 13, PDF p. 7).
3. **The clave taxpayer segment is the buyer's.** The annex says the segment is
   the "número de cédula del emisor" (p. 67). Nota 4.1 (p. 69) gives clave
   formats only for types 01–04, not for 05/06, so a foreign or non-contributor
   supplier cannot fill it. The buyer is the comprobante's legal issuer and owns
   the 08 consecutive. This is an inference, but every source is consistent with
   it. The SDK already enforces it (`validateDocumentIdentity`, type 08), and so
   do the runner's `FAMILY_IDENTITY` and the coherent-reference rehearsal, which
   builds the FEC clave from the buyer.

The P0-7 task brief assumed the reverse ("the XML's Emisor is the buyer"). That
is incorrect: the buyer appears in the XML as Receptor.

### What they leave open

The API documentation's POST body has a required `emisor` and an optional
`receptor`, each `{ tipoIdentificacion (≤2), numeroIdentificacion (≤12) }`. It
defines no FEC-specific mapping, and its one example uses the same
identification for both parties. Nothing says whether `emisor` means the XML
Emisor (supplier) or the comprobante's issuer (buyer, owner of the clave).

One fact points to the buyer. `numeroIdentificacion` is capped at 12
characters, but a type 05 supplier identification can be up to 20 (annex p. 19).
The supplier therefore cannot always be expressed as `emisor`. The same page
still carries legacy v4.2 navigation and predates types 05/06, so the cap may
simply be stale. This is a hint, not a rule.

### Current behavior

- **SDK** (`buildSubmissionRequest`): derives `clave`, `fecha`, `emisor`,
  `receptor` and `comprobanteXml` from the signed XML and refuses REP. For a
  MensajeReceptor it also adds `consecutivoReceptor` (see
  [MensajeReceptor transport](#mensajereceptor-transport)).
  `submitDocument` / `submitAndWait` still send the caller's
  `SubmissionRequest` unchanged.
- **CLI** (`hacienda submit`) and the **sandbox runner**
  (`scripts/validate-sdk-sandbox.mjs`) both build the request with
  `buildSubmissionRequest`. The runner no longer needs an FEC acknowledgement.
- **Coherent-reference rehearsal**: records the registry `emisor` as the buyer.
  It does not POST.

#### Identification numbers the POST cannot carry

The API documentation caps `numeroIdentificacion` at 12 characters, while types
05/06 allow up to 20 in the XML (annex p. 19). `buildSubmissionRequest` never
truncates and never swaps parties:

- an XML **Emisor** longer than 12 characters throws a `ValidationError`, because
  the POST `emisor` is required;
- an XML **Receptor** longer than 12 characters is **omitted** from the POST.
  The API documentation marks `receptor` optional, the SDK's `SubmissionRequest`
  types it as optional, and Hacienda accepted TE submissions with no POST
  `receptor` (SDK 0.12.1 sandbox evidence). The full identification stays in the
  signed XML. No sandbox run has yet exercised an FE with a long foreign
  receptor.

### Sandbox evidence (2026-12-02)

These are controlled runs with the project's sandbox taxpayer, using `scripts/validate-sdk-sandbox.mjs` with the evidence bundles kept private. The FE, a total NC and an ND referencing that FE were **accepted**. The only remaining note was -37, an issuer address that does not match the RUT, which is a warning and not a rejection.

Domestic ordinary FEC (`FEC-domestic-ordinary-iva13-v1`), with a fictitious type-01 supplier:

| Run | POST `emisor`         | Receptor activity | Result                                                                                                                                |
| --- | --------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | XML Emisor (supplier) | `620900`          | rejected: -411 activity invalid; -37 "El emisor tiene condición diferente a 'Inscrito' o no tiene un número de identificación válido" |
| A2  | XML Emisor (supplier) | `6209.0`          | rejected: same -37 only                                                                                                               |
| B   | XML Receptor (buyer)  | `6209.0`          | rejected: same -37 only                                                                                                               |

What these runs establish:

- Swapping the POST `emisor` did not change the outcome. Hacienda validates the **XML Emisor (supplier)** of a domestic FEC against the RUT and requires it to be _Inscrito_. This matches the domestic use of FEC: buying from a registered taxpayer who does not issue e-invoices. A fictitious supplier cannot be accepted, so the POST mapping is still unproven. Closing it needs a run with a real inscribed supplier.
- Activity codes must use the issued CIIU4 form (`6209.0`); `620900` is rejected.

### Sandbox evidence (2026-12-03): mapping settled in sandbox

The supplier in these runs is a real _Inscrito_ taxpayer, a large public institution, with no fiscal effect in sandbox. Hacienda accepted **both** mappings, with no warnings:

| Run | POST `emisor`         | POST `receptor`       | Result       |
| --- | --------------------- | --------------------- | ------------ |
| A   | XML Emisor (supplier) | XML Receptor (buyer)  | **aceptado** |
| B   | XML Receptor (buyer)  | XML Emisor (supplier) | **aceptado** |

The sandbox does not distinguish between the parties in the FEC POST. The earlier rejections came only from the fictitious supplier not being _Inscrito_. The SDK's choice (XML Emisor) is accepted and is now encoded in `buildSubmissionRequest` (roadmap P0-7); the runner's FEC acknowledgement has been removed. Production behavior is not proven by sandbox runs.

### MensajeReceptor wire format (exploratory sandbox run, 2026-12-03)

This run predates the SDK's MR transport (see [MensajeReceptor transport](#mensajereceptor-transport)). One exploratory run, outside the SDK's gated API, built and signed an exact MR (mensaje 1, IVA condition 01) with the SDK builders. It POSTed `{ clave: <original FE clave>, fecha, emisor: <original issuer>, receptor: <MR sender>, consecutivoReceptor, comprobanteXml }` and got **HTTP 202**. Polling `GET /recepcion/{clave}-{consecutivoReceptor}` returned **aceptado**, and the response's `clave` field was the composite `{clave}-{consecutivoReceptor}`. That is the transport contract P1-1 needs:

- a `consecutivoReceptor` field in the request
- a status key made of the clave plus the consecutive
- a response identity check that matches the composite clave

### What remains open

A written Hacienda clarification of the FEC POST `emisor`/`receptor` semantics,
or a supervised production FEC, would establish the production rule. Until
then the SDK keeps the sandbox-accepted XML Emisor mapping.

### Sandbox evidence (2026-12-03): issue #85 cases

Three named exact cases were signed by the SDK and submitted through
`scripts/validate-sdk-sandbox.mjs` (runner families `FECX`, `FECU` and `FER`).
Each private evidence bundle verifies as `VALID`.

| Case                                                                      | Builder                                                 | Result                    |
| ------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------- |
| FEC foreign service, IVA13: supplier type 05, reference 16 / code 11      | `buildExactFacturaCompraForeignServiceIva13Xml`         | **aceptado**, no warnings |
| FEC used personal goods, non-subject: supplier type 06, sale condition 13 | `buildExactFacturaCompraUsedPersonalGoodsNonSubjectXml` | **aceptado**, no warnings |
| FE replacing a rejected FE: reference 10 / code 16 to the rejected clave  | `buildExactFacturaReplacementXml`                       | **aceptado**, -37 only    |

- Neither FEC supplier is registered in the RUT. Unlike the domestic case, the
  sandbox does not require an _Inscrito_ supplier for types 05 and 06.
- The used-goods line needs a goods CABYS code that exists in the catalogue. A
  synthetic code was rejected with -400, and a real one was accepted.
- The replacement referenced an FE that the sandbox had rejected on 2026-12-02.
  Its -37 is the issuer-address observation described below.

These runs show that Hacienda accepts the XML. They do not show that a real
transaction qualifies for these tax treatments; that remains the integrator's
and accountant's decision.

## Hacienda observation -37 (issuer address)

An accepted document can carry the observation **-37**: "los datos
suministrados en provincia, cantón y distrito del 'emisor' no concuerdan con la
información registrada en la Dirección General de Tributación". Hacienda
compares the XML `Emisor/Ubicacion` codes with the issuer's domicile in the
Registro Único Tributario (RUT). The document is still **aceptado**; -37 is an
observation, not a rejection reason.

In the 2026-12 sandbox runs, every document issued by the project's test
taxpayer carried -37. That includes runs whose XML used exactly the province,
canton and district shown in the taxpayer's TRIBU-CR/OVi profile (4-05-02). A
domestic FEC whose XML Emisor was a different registered taxpayer carried no
-37. So the check is on the XML Emisor's address, and what triggers it for this
taxpayer is a data mismatch outside the SDK. The likely causes are a sandbox
registry copy that differs from the live record, or an OVi profile address that
is not the RUT fiscal domicile. Neither can be confirmed from the sandbox.
Integrators who see -37 in production should verify the domicile recorded in
the RUT and send exactly those codes.
