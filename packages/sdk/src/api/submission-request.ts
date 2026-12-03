/**
 * Derives the POST /recepcion payload from the signed document itself.
 *
 * This is the single place that decides which XML party goes into the POST
 * `emisor` and `receptor`. The CLI and the sandbox runner use it instead of
 * composing the request by hand.
 *
 * Rule (every submittable comprobante family, FEC included): POST `emisor` = XML
 * `Emisor/Identificacion`; POST `receptor` = XML `Receptor/Identificacion`
 * when present. For FEC the XML Emisor is the supplier and the XML Receptor is
 * the buyer that issues, signs and owns the clave. Controlled sandbox runs on
 * 2026-12-03 accepted an FEC with this mapping and with the reverse one, so the
 * sandbox does not discriminate; production use is maintainer-reported, with no evidence bundle in this repository. See
 * `docs/support-matrix.md` ("FEC POST party mapping").
 *
 * A MensajeReceptor has no Emisor/Receptor elements: its POST uses the
 * original issuer (`NumeroCedulaEmisor`) as `emisor`, the message sender
 * (`NumeroCedulaReceptor`) as `receptor`, the original clave and
 * `consecutivoReceptor`, with caller-supplied identification types.
 *
 * @module api/submission-request
 */

import type { SubmissionRequest } from "@dojocoding/hacienda-shared";
import { ClaveNumericaSchema, IdentificacionSchema } from "@dojocoding/hacienda-shared";
import { XMLParser, XMLValidator } from "fast-xml-parser";

import { ValidationError } from "../errors.js";
import { checkXmlInput } from "../xml/input-limits.js";
import {
  assertSubmittableDocument,
  detectDocumentFamily,
  familyFromDocumentType,
  getFamilySupport,
  type DocumentFamily,
} from "./family-support.js";

/**
 * Longest `numeroIdentificacion` the POST body accepts (Comprobantes
 * Electrónicos API v1: `numeroIdentificacion` ≤ 12 characters, recorded in
 * `docs/support-matrix.md`). Identification types 05/06 allow up to 20
 * characters in the XML (Anexos v4.4, p. 19).
 */
export const MAX_POST_IDENTIFICATION_LENGTH = 12;

/** Options for {@link buildSubmissionRequest}. */
export interface BuildSubmissionRequestOptions {
  /**
   * The clave the caller expects (for example the one its sequence store
   * allocated). Must equal the XML `Clave`; a mismatch throws.
   */
  readonly clave?: string;
  /** Optional `callbackUrl`, copied into the request unchanged. */
  readonly callbackUrl?: string;
  /**
   * MensajeReceptor only: the receiver consecutive the caller expects (for
   * example the one its sequence store allocated). Must equal the XML
   * `NumeroConsecutivoReceptor`; a mismatch throws. Refused for other families.
   */
  readonly consecutivoReceptor?: string;
  /**
   * MensajeReceptor only, and required for it: the identification types
   * (`01`–`06`) of the POST `emisor` (the original issuer, XML
   * `NumeroCedulaEmisor`) and `receptor` (the message sender, XML
   * `NumeroCedulaReceptor`). The MR XML carries only the numbers, and a number
   * does not determine its type (a 10-digit number can be a cédula jurídica
   * `02` or a NITE `04`), so the SDK never infers it. Take the types from the
   * original document's Emisor and Receptor. Each type/number pair is checked
   * with `IdentificacionSchema`. Refused for other families.
   */
  readonly identificationTypes?: {
    readonly emisor: string;
    readonly receptor: string;
  };
}

type PostParty = NonNullable<SubmissionRequest["receptor"]>;

const parser = new XMLParser({
  ignoreAttributes: true,
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: true,
});

function fail(message: string): never {
  throw new ValidationError(`Cannot build submission request: ${message}`);
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (Array.isArray(value)) fail(`${path} appears more than once.`);
  if (typeof value !== "object" || value === null) fail(`${path} is missing.`);
  return value as Record<string, unknown>;
}

function text(value: unknown, path: string): string {
  if (Array.isArray(value)) fail(`${path} appears more than once.`);
  if (typeof value !== "string" || value === "") fail(`${path} is missing.`);
  return value;
}

/** Reads `<Party>/Identificacion/{Tipo,Numero}`; `undefined` when absent. */
function identification(
  root: Record<string, unknown>,
  party: "Emisor" | "Receptor",
): { tipo: string; numero: string } | undefined {
  if (root[party] === undefined) return undefined;
  const element = record(root[party], party);
  if (element.Identificacion === undefined) return undefined;
  const id = record(element.Identificacion, `${party}/Identificacion`);
  const tipo = text(id.Tipo, `${party}/Identificacion/Tipo`);
  const numero = text(id.Numero, `${party}/Identificacion/Numero`);
  if (!/^\d{2}$/.test(tipo)) fail(`${party}/Identificacion/Tipo must be two digits.`);
  return { tipo, numero };
}

/** Whether the POST body can carry this identification without loss. */
function representable(id: { numero: string }): boolean {
  return id.numero.length <= MAX_POST_IDENTIFICATION_LENGTH;
}

function toPostParty(id: { tipo: string; numero: string }): PostParty {
  return {
    tipoIdentificacion: id.tipo as PostParty["tipoIdentificacion"],
    numeroIdentificacion: id.numero,
  };
}

/** POST parties of a standard comprobante (FE, TE, NC, ND, FEC, FEE). */
function comprobanteParties(root: Record<string, unknown>): {
  emisor: PostParty;
  receptor?: PostParty;
} {
  const emisor = identification(root, "Emisor");
  if (!emisor) fail("Emisor/Identificacion is missing.");
  // The POST `emisor` is required: an identification it cannot express is a
  // hard error, never a truncation or a silent swap to another party.
  if (!representable(emisor))
    fail(
      `Emisor/Identificacion/Numero is longer than the ${MAX_POST_IDENTIFICATION_LENGTH} characters the POST emisor accepts.`,
    );
  const receptor = identification(root, "Receptor");
  // The POST `receptor` is optional (TE sends none). A receptor whose number
  // the POST cannot carry (type 05/06, 13–20 characters) is omitted; the full
  // identification stays in the signed XML. See docs/support-matrix.md.
  return {
    emisor: toPostParty(emisor),
    ...(receptor && representable(receptor) ? { receptor: toPostParty(receptor) } : {}),
  };
}

/** One MR POST party: an explicit type plus the XML number, schema-checked. */
function recipientParty(tipo: unknown, numero: string, role: "emisor" | "receptor"): PostParty {
  const parsed = IdentificacionSchema.safeParse({ tipo, numero });
  if (!parsed.success)
    fail(
      `identificationTypes.${role} is not a valid identification type for the MensajeReceptor ${
        role === "emisor" ? "NumeroCedulaEmisor" : "NumeroCedulaReceptor"
      }.`,
    );
  if (!representable({ numero }))
    fail(
      `the MensajeReceptor ${role} number is longer than the ${MAX_POST_IDENTIFICATION_LENGTH} characters the POST accepts.`,
    );
  return toPostParty({ tipo: parsed.data.tipo, numero });
}

/**
 * MensajeReceptor request: posted under the ORIGINAL document's clave with
 * `emisor` = original issuer (`NumeroCedulaEmisor`), `receptor` = the message
 * sender (`NumeroCedulaReceptor`), `fecha` = `FechaEmisionDoc` and
 * `consecutivoReceptor` = `NumeroConsecutivoReceptor`. This is the wire format
 * an exploratory sandbox run accepted on 2026-12-03 (docs/support-matrix.md).
 */
function recipientMessageRequest(
  signedXml: string,
  root: Record<string, unknown>,
  options: BuildSubmissionRequestOptions,
): SubmissionRequest {
  const clave = text(root.Clave, "Clave");
  if (!ClaveNumericaSchema.safeParse(clave).success) fail("the XML Clave is malformed.");
  if (options.clave !== undefined && options.clave !== clave)
    fail("the expected clave does not match the XML Clave.");
  const originalFamily = familyFromDocumentType(clave.slice(29, 31));
  if (!originalFamily || originalFamily === "MR" || originalFamily === "REP")
    fail("a MensajeReceptor Clave must be the original comprobante's clave.");
  const consecutivoReceptor = text(root.NumeroConsecutivoReceptor, "NumeroConsecutivoReceptor");
  if (
    options.consecutivoReceptor !== undefined &&
    options.consecutivoReceptor !== consecutivoReceptor
  )
    fail("the expected consecutivoReceptor does not match the XML NumeroConsecutivoReceptor.");
  // Consecutive format and its 05/06/07 type versus Mensaje.
  assertSubmittableDocument({ xml: signedXml, clave, consecutivoReceptor });
  const fecha = text(root.FechaEmisionDoc, "FechaEmisionDoc");
  const types = options.identificationTypes;
  if (!types)
    fail(
      "a MensajeReceptor carries only NumeroCedulaEmisor and NumeroCedulaReceptor, not their identification types; pass options.identificationTypes { emisor, receptor } from the original document.",
    );
  const emisor = recipientParty(
    types.emisor,
    text(root.NumeroCedulaEmisor, "NumeroCedulaEmisor"),
    "emisor",
  );
  const receptor = recipientParty(
    types.receptor,
    text(root.NumeroCedulaReceptor, "NumeroCedulaReceptor"),
    "receptor",
  );
  return {
    clave,
    fecha,
    emisor,
    receptor,
    consecutivoReceptor,
    comprobanteXml: Buffer.from(signedXml, "utf8").toString("base64"),
    ...(options.callbackUrl !== undefined ? { callbackUrl: options.callbackUrl } : {}),
  };
}

/**
 * Builds the POST /recepcion {@link SubmissionRequest} from a signed document.
 *
 * Every field comes from the XML: `clave` (XML `Clave`), `fecha` (XML
 * `FechaEmision`, verbatim), `emisor` (XML `Emisor/Identificacion`),
 * `receptor` (XML `Receptor/Identificacion`, when present and expressible)
 * and `comprobanteXml` (Base64 of the UTF-8 bytes of `signedXml`, unchanged).
 *
 * Per family:
 * - FE, NC, ND, FEE: `emisor` = issuer; `receptor` = buyer when the XML has one.
 * - TE: `emisor` = issuer; no `receptor` unless the XML carries one.
 * - FEC: `emisor` = XML Emisor (supplier); `receptor` = XML Receptor (buyer,
 *   who issues and signs the FEC and owns its clave). Sandbox-verified on
 *   2026-12-03; Hacienda's sandbox accepted both party orders.
 * - MensajeReceptor: `clave` = XML `Clave` (the ORIGINAL document's clave),
 *   `fecha` = `FechaEmisionDoc`, `emisor` = `NumeroCedulaEmisor` (original
 *   issuer), `receptor` = `NumeroCedulaReceptor` (the message sender) and
 *   `consecutivoReceptor` = `NumeroConsecutivoReceptor`. The MR XML has no
 *   identification types, so `options.identificationTypes` is required; the
 *   SDK never infers a type from a number.
 * - REP: refused with `UnsupportedDocumentFamilyError`.
 *
 * Identification numbers longer than 12 characters (types 05/06) cannot be
 * expressed in the POST body: such an `emisor` throws a `ValidationError`;
 * such a `receptor` is omitted, since the POST `receptor` is optional (for an
 * MR both parties are required, so either throws).
 *
 * This helper does not validate the XSD or the signature; call
 * `validateDocumentXml(signedXml, { requireSignature: true })` first.
 *
 * @param signedXml - The signed comprobante XML exactly as it will be sent.
 * @param options - Expected clave, optional callback URL and, for an MR, the
 *   expected consecutive and the party identification types.
 * @returns The request to pass to `submitDocument` or `submitAndWait`.
 * @throws {UnsupportedDocumentFamilyError} For a REP.
 * @throws {ValidationError} When the XML is not a bounded, well-formed Hacienda
 *   comprobante, a required field is missing or duplicated, the clave is
 *   malformed, does not match `options.clave` or names another document type,
 *   the emisor identification exceeds the POST limit, MR-only options are
 *   given for another family, or an MR is inconsistent or lacks
 *   `identificationTypes`.
 */
export function buildSubmissionRequest(
  signedXml: string,
  options: BuildSubmissionRequestOptions = {},
): SubmissionRequest {
  if (typeof signedXml !== "string") fail("the signed XML must be a string.");
  const limit = checkXmlInput(signedXml);
  if (limit) fail(limit);
  if (XMLValidator.validate(signedXml) !== true) fail("the XML is not well-formed.");

  const family = detectDocumentFamily(signedXml);
  if (!family) fail("the root element is not a known Hacienda comprobante.");
  if (
    family !== "MR" &&
    (options.consecutivoReceptor !== undefined || options.identificationTypes !== undefined)
  )
    fail("consecutivoReceptor and identificationTypes apply only to a MensajeReceptor.");
  // REP is refused here with UnsupportedDocumentFamilyError. An MR is checked
  // below, once its consecutive has been read from the XML.
  if (family !== "MR") assertSubmittableDocument({ xml: signedXml });

  const rootName = getFamilySupport().find((row) => row.family === family)?.rootElement;
  const parsed = parser.parse(signedXml) as Record<string, unknown>;
  const root = record(rootName ? parsed[rootName] : undefined, rootName ?? "root");
  if (family === "MR") return recipientMessageRequest(signedXml, root, options);

  const clave = text(root.Clave, "Clave");
  if (!ClaveNumericaSchema.safeParse(clave).success) fail("the XML Clave is malformed.");
  if (options.clave !== undefined && options.clave !== clave)
    fail("the expected clave does not match the XML Clave.");
  if (familyFromDocumentType(clave.slice(29, 31)) !== family)
    fail(`the clave document type does not belong to a ${family} document.`);
  const fecha = text(root.FechaEmision, "FechaEmision");

  const { emisor, receptor } = partiesFor(family, root);
  return {
    clave,
    fecha,
    emisor,
    ...(receptor ? { receptor } : {}),
    comprobanteXml: Buffer.from(signedXml, "utf8").toString("base64"),
    ...(options.callbackUrl !== undefined ? { callbackUrl: options.callbackUrl } : {}),
  };
}

/** Selects the POST parties per comprobante family. */
function partiesFor(
  family: DocumentFamily,
  root: Record<string, unknown>,
): { emisor: PostParty; receptor?: PostParty } {
  switch (family) {
    case "FE":
    case "TE":
    case "NC":
    case "ND":
    case "FEC":
    case "FEE":
      return comprobanteParties(root);
    case "REP":
    case "MR":
      // Unreachable: REP was refused above and MR has its own request builder.
      return fail(`${family} documents are not handled here.`);
  }
}
