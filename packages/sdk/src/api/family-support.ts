/**
 * Document-family support matrix and the submission gate.
 *
 * The matrix records, per family, what this SDK can build, validate, sign and
 * submit, and which real Hacienda evidence exists. It is the single source for
 * `docs/support-matrix.md`, the CLI `support` output and the MCP
 * `hacienda://reference/family-support` resource.
 *
 * {@link assertSubmittableDocument} refuses REP documents with an
 * {@link UnsupportedDocumentFamilyError} before signing or POST; their XML
 * builders stay available. A MensajeReceptor is submittable only with a
 * `consecutivoReceptor` that matches its XML (see `api/recipient-message`).
 *
 * @module api/family-support
 */

import { UnsupportedDocumentFamilyError, ValidationError } from "../errors.js";
import { assertRecipientMessage } from "./recipient-message.js";

/** Short labels for the electronic document families. */
export type DocumentFamily = "FE" | "TE" | "NC" | "ND" | "FEC" | "FEE" | "REP" | "MR";

/**
 * Submission status of a family.
 *
 * - `allowed`: the SDK submits it and a real sandbox acceptance is recorded.
 * - `unverified`: the SDK submits it, but no real Hacienda acceptance of the
 *   SDK's own submission path is recorded (for MR, only an exploratory run
 *   outside the SDK API).
 *
 * No status implies production acceptance; see `productionEvidence`.
 * - `refused`: the SDK throws {@link UnsupportedDocumentFamilyError}.
 */
export type FamilySubmitStatus = "allowed" | "unverified" | "refused";

/** One row of the support matrix. */
export interface FamilySupport {
  readonly family: DocumentFamily;
  /** Spanish document name. */
  readonly name: string;
  /** Document type codes (clave/consecutive segment). */
  readonly documentTypes: readonly string[];
  /** XML root element. */
  readonly rootElement: string;
  readonly build: {
    /** Legacy Number-based builder (`build*Xml`). */
    readonly legacyNumber: boolean;
    /** Decimal-text builder (`buildDecimal*Xml`). */
    readonly decimalText: boolean;
    /** Exact named-case builders; empty when none exists. */
    readonly exact: readonly string[];
  };
  /** Builder output is checked against the vendored official XSD (native xmllint). */
  readonly xsdConformance: boolean;
  /** Family-specific synthetic signing tests exist (the signer itself is generic XAdES-EPES). */
  readonly signingTested: boolean;
  readonly submit: FamilySubmitStatus;
  /** Real sandbox evidence, or `null` when none is recorded. */
  readonly sandboxEvidence: string | null;
  /** Real production evidence, or `null` when none is recorded. */
  readonly productionEvidence: string | null;
  /** Why submission is refused or unverified, or a caveat on an allowed family. */
  readonly note?: string;
  /** Documentation for this row. */
  readonly docsUrl: string;
}

const DOCS_BASE = "https://github.com/DojoCodingLabs/hacienda-cr/blob/main/docs";
/** Support matrix document. */
export const SUPPORT_MATRIX_URL = `${DOCS_BASE}/support-matrix.md`;
const REP_DOCS = `${DOCS_BASE}/rep-monetary-oracle-research.md`;

const REP_REASON =
  "the exact monetary projection of a real partial payment into the reduced REP line and summary is unresolved; no official worked REP 10 example or written clarification exists.";
const MR_NOTE =
  "Submittable with consecutivoReceptor (checked against the XML NumeroConsecutivoReceptor and Mensaje). Status, polling, reconciliation and the submission-identity guard use the composite key {clave}-{consecutivoReceptor}; the original document's status is never used. Persistent delivery (DocumentStore) refuses MR. Sandbox-verified through the SDK for mensaje 1, 2 and 3; Used in production by SDK users (maintainer-reported); this repository records no production evidence bundle.";
const SANDBOX_MR =
  "Accepted (terminal aceptado) in the Hacienda sandbox on 2026-12-03 through the SDK (submitAndWait with consecutivoReceptor, via scripts/validate-sdk-sandbox.mjs) for mensaje 1 (acceptance), mensaje 2 (partial acceptance) and mensaje 3 (rejection), with private evidence bundles; status read at {clave}-{consecutivoReceptor}. An earlier exploratory run outside the SDK matched. See docs/support-matrix.md.";
const FEC_NOTE =
  "POST party mapping is sandbox-verified: Hacienda's sandbox accepted an FEC with POST emisor = XML Emisor (supplier) and, separately, with POST emisor = XML Receptor (buyer). buildSubmissionRequest sends the XML Emisor as emisor and the XML Receptor as receptor. The domestic ordinary, foreign-service (supplier 05) and used-personal-goods (supplier 06) cases were all accepted in the sandbox. Used in production by SDK users (maintainer-reported); this repository records no production evidence bundle.";

const SANDBOX_FE_TE =
  "Accepted (terminal aceptado) in the Hacienda sandbox with SDK 0.12.1 (docs/testing/sandbox-403-debug.md) and again via scripts/validate-sdk-sandbox.mjs on 2026-12-02/03 (docs/roadmap.md). Used in production by SDK users (maintainer-reported); this repository records no production evidence bundle.";
const SANDBOX_NC =
  "Total NC accepted (terminal aceptado) in the Hacienda sandbox on 2026-12-02 and partial NC on 2026-12-03, both via scripts/validate-sdk-sandbox.mjs with private evidence bundles; see docs/support-matrix.md and docs/roadmap.md. Used in production by SDK users (maintainer-reported); this repository records no production evidence bundle.";
const SANDBOX_ND =
  "Accepted (terminal aceptado) in the Hacienda sandbox on 2026-12-02 via scripts/validate-sdk-sandbox.mjs with a private evidence bundle; see docs/support-matrix.md. Used in production by SDK users (maintainer-reported); this repository records no production evidence bundle.";
const SANDBOX_FEC =
  "Domestic ordinary FEC accepted (terminal aceptado) in the Hacienda sandbox on 2026-12-03 with both POST party mappings; see docs/support-matrix.md.";

const FAMILY_SUPPORT: readonly FamilySupport[] = Object.freeze(
  (
    [
      {
        family: "FE",
        name: "Factura Electrónica",
        documentTypes: ["01"],
        rootElement: "FacturaElectronica",
        build: {
          legacyNumber: true,
          decimalText: true,
          exact: ["buildExactFacturaXml", "buildExactFacturaReplacementXml"],
        },
        xsdConformance: true,
        signingTested: true,
        submit: "allowed",
        sandboxEvidence: SANDBOX_FE_TE,
        productionEvidence: null,
        docsUrl: SUPPORT_MATRIX_URL,
      },
      {
        family: "TE",
        name: "Tiquete Electrónico",
        documentTypes: ["04"],
        rootElement: "TiqueteElectronico",
        build: { legacyNumber: true, decimalText: true, exact: ["buildExactTiqueteXml"] },
        xsdConformance: true,
        signingTested: true,
        submit: "allowed",
        sandboxEvidence: SANDBOX_FE_TE,
        productionEvidence: null,
        docsUrl: SUPPORT_MATRIX_URL,
      },
      {
        family: "NC",
        name: "Nota de Crédito Electrónica",
        documentTypes: ["03"],
        rootElement: "NotaCreditoElectronica",
        build: {
          legacyNumber: true,
          decimalText: true,
          exact: ["buildExactNotaCreditoTotalXml", "buildExactNotaCreditoPartialXml"],
        },
        xsdConformance: true,
        signingTested: true,
        submit: "allowed",
        sandboxEvidence: SANDBOX_NC,
        productionEvidence: null,
        docsUrl: SUPPORT_MATRIX_URL,
      },
      {
        family: "ND",
        name: "Nota de Débito Electrónica",
        documentTypes: ["02"],
        rootElement: "NotaDebitoElectronica",
        build: { legacyNumber: true, decimalText: true, exact: ["buildExactNotaDebitoXml"] },
        xsdConformance: true,
        signingTested: true,
        submit: "allowed",
        sandboxEvidence: SANDBOX_ND,
        productionEvidence: null,
        docsUrl: SUPPORT_MATRIX_URL,
      },
      {
        family: "FEC",
        name: "Factura Electrónica de Compra",
        documentTypes: ["08"],
        rootElement: "FacturaElectronicaCompra",
        build: {
          legacyNumber: true,
          decimalText: true,
          exact: [
            "buildExactFacturaCompraXml",
            "buildExactFacturaCompraForeignServiceIva13Xml",
            "buildExactFacturaCompraUsedPersonalGoodsNonSubjectXml",
          ],
        },
        xsdConformance: true,
        signingTested: true,
        submit: "allowed",
        sandboxEvidence: SANDBOX_FEC,
        productionEvidence: null,
        note: FEC_NOTE,
        docsUrl: `${SUPPORT_MATRIX_URL}#fec-post-party-mapping`,
      },
      {
        family: "FEE",
        name: "Factura Electrónica de Exportación",
        documentTypes: ["09"],
        rootElement: "FacturaElectronicaExportacion",
        build: { legacyNumber: true, decimalText: true, exact: [] },
        xsdConformance: true,
        signingTested: false,
        submit: "unverified",
        sandboxEvidence: null,
        productionEvidence: null,
        note: "No exact builder and no real Hacienda acceptance is recorded.",
        docsUrl: SUPPORT_MATRIX_URL,
      },
      {
        family: "REP",
        name: "Recibo Electrónico de Pago",
        documentTypes: ["10"],
        rootElement: "ReciboElectronicoPago",
        build: { legacyNumber: true, decimalText: true, exact: [] },
        xsdConformance: true,
        signingTested: false,
        submit: "refused",
        sandboxEvidence: null,
        productionEvidence: null,
        note: `Builders are non-submittable: ${REP_REASON}`,
        docsUrl: REP_DOCS,
      },
      {
        family: "MR",
        name: "Mensaje Receptor",
        documentTypes: ["05", "06", "07"],
        rootElement: "MensajeReceptor",
        build: { legacyNumber: true, decimalText: true, exact: ["buildExactMensajeReceptorXml"] },
        xsdConformance: true,
        signingTested: true,
        submit: "allowed",
        sandboxEvidence: SANDBOX_MR,
        productionEvidence: null,
        note: MR_NOTE,
        docsUrl: `${SUPPORT_MATRIX_URL}#mensajereceptor-transport`,
      },
    ] satisfies FamilySupport[]
  ).map((row) =>
    Object.freeze({
      ...row,
      documentTypes: Object.freeze([...row.documentTypes]),
      build: Object.freeze({ ...row.build, exact: Object.freeze([...row.build.exact]) }),
    }),
  ),
);

/** Returns the read-only document-family support matrix. */
export function getFamilySupport(): readonly FamilySupport[] {
  return FAMILY_SUPPORT;
}

const BY_ROOT = new Map(FAMILY_SUPPORT.map((row) => [row.rootElement, row.family]));
const BY_TYPE = new Map(
  FAMILY_SUPPORT.flatMap((row) => row.documentTypes.map((code) => [code, row.family] as const)),
);

/** Maps a two-digit document type code to its family. */
export function familyFromDocumentType(code: string): DocumentFamily | undefined {
  return BY_TYPE.get(code);
}

/**
 * Returns the family of an XML document from its root element, skipping the
 * BOM, XML declaration, processing instructions, comments and DOCTYPE.
 * Returns `undefined` when the root is not a known Hacienda document.
 */
export function detectDocumentFamily(xml: string): DocumentFamily | undefined {
  let i = xml.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (;;) {
    while (i < xml.length && /\s/.test(xml[i] ?? "")) i++;
    let end: number;
    if (xml.startsWith("<?", i)) end = xml.indexOf("?>", i + 2) + 2;
    else if (xml.startsWith("<!--", i)) end = xml.indexOf("-->", i + 4) + 3;
    else if (xml.startsWith("<!", i)) end = xml.indexOf(">", i + 2) + 1;
    else break;
    if (end <= 0) return undefined;
    i = end;
  }
  const match = /^<(?:[A-Za-z_][\w.-]*:)?([A-Za-z_][\w.-]*)/.exec(xml.slice(i, i + 256));
  return match?.[1] ? BY_ROOT.get(match[1]) : undefined;
}

/** Facts used to classify a document before signing or submission. */
export interface SubmittableDocumentFacts {
  /** 50-character clave; its document type segment is checked. */
  readonly clave?: string;
  /** Unsigned or signed XML text; its root element is checked. */
  readonly xml?: string;
  /**
   * Receiver consecutive. Required for, and only allowed with, a
   * MensajeReceptor XML; it must match the XML `NumeroConsecutivoReceptor`
   * and `Mensaje`.
   */
  readonly consecutivoReceptor?: unknown;
}

/** POST parties checked for a MensajeReceptor request. */
interface SubmissionParties {
  readonly emisor?: { readonly numeroIdentificacion?: unknown };
  readonly receptor?: { readonly numeroIdentificacion?: unknown };
}

const MR_CLAVE_TYPES = new Set(["05", "06", "07"]);

/**
 * Checks a document before signing or submission.
 *
 * - REP (a `ReciboElectronicoPago` root, or a clave document type of 10 when
 *   the root is not a known Hacienda document) throws
 *   {@link UnsupportedDocumentFamilyError}.
 * - A `MensajeReceptor` root requires a `consecutivoReceptor` consistent with
 *   the XML (20 digits, 05/06/07 matching `Mensaje`, equal to
 *   `NumeroConsecutivoReceptor`) and, when a clave is given, equal to the XML
 *   `Clave`. A violation throws `ValidationError`.
 * - A `consecutivoReceptor` with any other document throws `ValidationError`.
 * - A clave document type of 05–07 without a recognisable root throws
 *   `ValidationError`: an MR is posted under the original document's clave.
 *
 * Call it before signing; the SDK submit path calls it again, with the POST
 * parties, before persistence or any network access. Documents whose family
 * cannot be identified are not refused here; XSD and identity validation
 * remain the caller's responsibility.
 */
export function assertSubmittableDocument(facts: SubmittableDocumentFacts): void {
  assertSubmittable(facts);
}

function assertSubmittable(facts: SubmittableDocumentFacts, parties?: SubmissionParties): void {
  // The XML root decides when it is a known Hacienda document (an MR carries the
  // original document's clave, so its clave says nothing about the message).
  // Without a recognisable root, the clave document type decides.
  const fromRoot = typeof facts.xml === "string" ? detectDocumentFamily(facts.xml) : undefined;
  const claveType =
    typeof facts.clave === "string" && facts.clave.length === 50
      ? facts.clave.slice(29, 31)
      : undefined;
  const family = fromRoot ?? (claveType ? familyFromDocumentType(claveType) : undefined);
  if (family === "REP") throw new UnsupportedDocumentFamilyError("REP", REP_REASON, REP_DOCS);
  if (fromRoot === "MR" && typeof facts.xml === "string") {
    assertRecipientMessage({
      xml: facts.xml,
      consecutivoReceptor: facts.consecutivoReceptor,
      ...(typeof facts.clave === "string" ? { clave: facts.clave } : {}),
      ...(parties ? { ...parties, requireParties: true } : {}),
    });
    return;
  }
  if (facts.consecutivoReceptor !== undefined)
    throw new ValidationError("consecutivoReceptor is only allowed with a MensajeReceptor XML.");
  if (fromRoot === undefined && claveType !== undefined && MR_CLAVE_TYPES.has(claveType))
    throw new ValidationError(
      "A clave with document type 05–07 is not submittable: a MensajeReceptor is posted under the original document's clave with consecutivoReceptor.",
    );
}

/**
 * Gate for a POST /recepcion payload: decodes `comprobanteXml` (Base64) and
 * applies {@link assertSubmittableDocument}. For a MensajeReceptor it also
 * requires the POST `emisor` to be the original issuer (XML
 * `NumeroCedulaEmisor`) and `receptor` to be the message sender (XML
 * `NumeroCedulaReceptor`), the mapping observed in the sandbox.
 */
export function assertSubmittableRequest(request: {
  readonly clave?: unknown;
  readonly comprobanteXml?: unknown;
  readonly consecutivoReceptor?: unknown;
  readonly emisor?: unknown;
  readonly receptor?: unknown;
}): void {
  const xml =
    typeof request.comprobanteXml === "string"
      ? Buffer.from(request.comprobanteXml, "base64").toString("utf8")
      : undefined;
  const party = (value: unknown) =>
    typeof value === "object" && value !== null
      ? (value as { readonly numeroIdentificacion?: unknown })
      : undefined;
  assertSubmittable(
    {
      clave: typeof request.clave === "string" ? request.clave : undefined,
      xml,
      consecutivoReceptor: request.consecutivoReceptor,
    },
    { emisor: party(request.emisor), receptor: party(request.receptor) },
  );
}
