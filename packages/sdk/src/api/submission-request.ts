/**
 * Derives the POST /recepcion payload from the signed document itself.
 *
 * This is the single place that decides which XML party goes into the POST
 * `emisor` and `receptor`. The CLI and the sandbox runner use it instead of
 * composing the request by hand.
 *
 * Rule (every submittable family, FEC included): POST `emisor` = XML
 * `Emisor/Identificacion`; POST `receptor` = XML `Receptor/Identificacion`
 * when present. For FEC the XML Emisor is the supplier and the XML Receptor is
 * the buyer that issues, signs and owns the clave. Controlled sandbox runs on
 * 2026-12-03 accepted an FEC with this mapping and with the reverse one, so the
 * sandbox does not discriminate; production behavior is not proven. See
 * `docs/support-matrix.md` ("FEC POST party mapping").
 *
 * @module api/submission-request
 */

import type { SubmissionRequest } from "@dojocoding/hacienda-shared";
import { ClaveNumericaSchema } from "@dojocoding/hacienda-shared";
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
 * - REP and MensajeReceptor: refused with `UnsupportedDocumentFamilyError`.
 *
 * Identification numbers longer than 12 characters (types 05/06) cannot be
 * expressed in the POST body: such an `emisor` throws a `ValidationError`;
 * such a `receptor` is omitted, since the POST `receptor` is optional.
 *
 * This helper does not validate the XSD or the signature; call
 * `validateDocumentXml(signedXml, { requireSignature: true })` first.
 *
 * @param signedXml - The signed comprobante XML exactly as it will be sent.
 * @param options - Expected clave and optional callback URL.
 * @returns The request to pass to `submitDocument` or `submitAndWait`.
 * @throws {UnsupportedDocumentFamilyError} For a REP or MensajeReceptor.
 * @throws {ValidationError} When the XML is not a bounded, well-formed Hacienda
 *   comprobante, a required field is missing or duplicated, the clave is
 *   malformed, does not match `options.clave` or names another document type,
 *   or the emisor identification exceeds the POST limit.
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
  // REP and MensajeReceptor are refused here with UnsupportedDocumentFamilyError.
  // Extension point: when MensajeReceptor transport lands (roadmap P1-1), lift
  // its refusal and add an "MR" branch to `partiesFor` below (MR POST:
  // original issuer as emisor, the message sender as receptor, plus
  // consecutivoReceptor).
  assertSubmittableDocument({ xml: signedXml });

  const rootName = getFamilySupport().find((row) => row.family === family)?.rootElement;
  const parsed = parser.parse(signedXml) as Record<string, unknown>;
  const root = record(rootName ? parsed[rootName] : undefined, rootName ?? "root");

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

/** Selects the POST parties per family. */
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
      // Unreachable: assertSubmittableDocument refused these families above.
      return fail(`${family} documents are not submittable.`);
  }
}
