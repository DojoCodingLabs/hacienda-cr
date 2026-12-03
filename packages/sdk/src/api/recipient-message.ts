/**
 * MensajeReceptor (MR) transport identity.
 *
 * Observed sandbox contract (2026-12-03, `docs/support-matrix.md`, "MensajeReceptor
 * wire format"): an MR is POSTed to `/recepcion` under the ORIGINAL document's
 * clave plus a `consecutivoReceptor`, with `emisor` = the original issuer and
 * `receptor` = the message sender (the original receptor). Its status lives at
 * `GET /recepcion/{clave}-{consecutivoReceptor}`, and that response's `clave`
 * field is the same composite. The original document's status (by bare clave)
 * says nothing about the message and is never used as its outcome.
 *
 * @module api/recipient-message
 */

import { ClaveNumericaSchema } from "@dojocoding/hacienda-shared";

import { ValidationError } from "../errors.js";

/** Mensaje (1 accept, 2 partial, 3 reject) → consecutive document type. */
const MESSAGE_DOCUMENT_TYPE: Readonly<Record<string, string>> = Object.freeze({
  "1": "05",
  "2": "06",
  "3": "07",
});

/**
 * True for a 20-digit receiver consecutive with positive branch, terminal and
 * sequence and a 05/06/07 document type at characters 9–10 (index [8, 10)).
 */
export function isRecipientConsecutive(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{20}$/.test(value) &&
    ["05", "06", "07"].includes(value.slice(8, 10)) &&
    !/^0+$/.test(value.slice(0, 3)) &&
    !/^0+$/.test(value.slice(3, 8)) &&
    !/^0+$/.test(value.slice(10))
  );
}

function assertRecipientConsecutive(value: unknown): asserts value is string {
  if (!isRecipientConsecutive(value))
    throw new ValidationError(
      "consecutivoReceptor must be 20 digits with a 05/06/07 document type at characters 9–10 and positive branch, terminal and sequence.",
    );
}

/**
 * Returns the MR status key `{clave}-{consecutivoReceptor}` after validating
 * both parts. This is the key Hacienda answers on for the message itself; use
 * it for status queries, reconciliation and submission identity.
 *
 * @throws {ValidationError} If the clave or the consecutive is malformed.
 */
export function recipientMessageKey(clave: string, consecutivoReceptor: string): string {
  if (typeof clave !== "string" || !ClaveNumericaSchema.safeParse(clave).success)
    throw new ValidationError("Invalid clave for a recipient message.");
  assertRecipientConsecutive(consecutivoReceptor);
  return `${clave}-${consecutivoReceptor}`;
}

/**
 * The key a submission is tracked by: the clave, or for a MensajeReceptor
 * (a request with `consecutivoReceptor`) the composite
 * `{clave}-{consecutivoReceptor}`.
 *
 * @throws {ValidationError} For a malformed MR clave or consecutive.
 */
export function submissionStatusKey(request: {
  readonly clave: string;
  readonly consecutivoReceptor?: string;
}): string {
  return request.consecutivoReceptor === undefined
    ? request.clave
    : recipientMessageKey(request.clave, request.consecutivoReceptor);
}

/** Text of the single `<name>` element (any prefix), or `undefined` if absent or repeated. */
function singleElement(xml: string, name: string): string | undefined {
  const pattern = new RegExp(
    `<(?:[A-Za-z_][\\w.-]*:)?${name}(?:\\s[^>]*)?>([^<]*)</(?:[A-Za-z_][\\w.-]*:)?${name}\\s*>`,
    "g",
  );
  const matches = [...xml.matchAll(pattern)];
  return matches.length === 1 ? matches[0]?.[1] : undefined;
}

/** Facts {@link assertRecipientMessage} checks against the MR XML. */
export interface RecipientMessageFacts {
  /** Unsigned or signed MensajeReceptor XML. */
  readonly xml: string;
  readonly consecutivoReceptor: unknown;
  /** Request clave; when present it must equal the XML `Clave`. */
  readonly clave?: string;
  /** POST parties; checked only when `requireParties` is set. */
  readonly emisor?: { readonly numeroIdentificacion?: unknown };
  readonly receptor?: { readonly numeroIdentificacion?: unknown };
  readonly requireParties?: boolean;
}

/**
 * Binds a MensajeReceptor submission to its XML: `consecutivoReceptor` must be
 * present, well formed, equal to the XML `NumeroConsecutivoReceptor`, and its
 * document type must match `Mensaje` (1→05, 2→06, 3→07). A request clave must
 * equal the XML `Clave` (the original document). With `requireParties`, the
 * POST `emisor` must be the XML `NumeroCedulaEmisor` (original issuer) and the
 * POST `receptor` must be present and equal `NumeroCedulaReceptor` (the sender).
 *
 * @internal Used by the submission gate in `family-support`.
 * @throws {ValidationError} On any missing or inconsistent fact.
 */
export function assertRecipientMessage(facts: RecipientMessageFacts): void {
  if (facts.consecutivoReceptor === undefined)
    throw new ValidationError(
      "A MensajeReceptor submission requires consecutivoReceptor; its status key is {clave}-{consecutivoReceptor}.",
    );
  assertRecipientConsecutive(facts.consecutivoReceptor);
  const consecutive = facts.consecutivoReceptor;
  const xmlConsecutive = singleElement(facts.xml, "NumeroConsecutivoReceptor");
  if (xmlConsecutive !== consecutive)
    throw new ValidationError(
      "consecutivoReceptor does not match the MensajeReceptor NumeroConsecutivoReceptor.",
    );
  const mensaje = singleElement(facts.xml, "Mensaje");
  const expectedType = mensaje === undefined ? undefined : MESSAGE_DOCUMENT_TYPE[mensaje];
  if (expectedType === undefined || consecutive.slice(8, 10) !== expectedType)
    throw new ValidationError(
      "consecutivoReceptor document type does not match the MensajeReceptor Mensaje (1→05, 2→06, 3→07).",
    );
  const xmlClave = singleElement(facts.xml, "Clave");
  if (xmlClave === undefined || (facts.clave !== undefined && facts.clave !== xmlClave))
    throw new ValidationError(
      "A MensajeReceptor is submitted under the original document's clave, which must equal its XML Clave.",
    );
  if (!facts.requireParties) return;
  const issuer = singleElement(facts.xml, "NumeroCedulaEmisor");
  if (issuer === undefined || facts.emisor?.numeroIdentificacion !== issuer)
    throw new ValidationError(
      "A MensajeReceptor POST emisor must be the original issuer (XML NumeroCedulaEmisor).",
    );
  const sender = singleElement(facts.xml, "NumeroCedulaReceptor");
  if (sender === undefined || facts.receptor?.numeroIdentificacion !== sender)
    throw new ValidationError(
      "A MensajeReceptor POST receptor must be present and be the message sender (XML NumeroCedulaReceptor).",
    );
}
