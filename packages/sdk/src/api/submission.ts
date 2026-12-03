/**
 * Invoice submission (POST /recepcion) and status polling (GET /recepcion/{clave}).
 *
 * Provides typed wrappers over the Hacienda REST API for document
 * submission and status checking.
 *
 * @module api/submission
 */

import type {
  SubmissionRequest,
  SubmissionResponse,
  StatusResponse,
} from "@dojocoding/hacienda-shared";
import { ClaveNumericaSchema, HaciendaStatus } from "@dojocoding/hacienda-shared";

import { ApiError, ValidationError } from "../errors.js";
import { guardSubmissionIdentity } from "../delivery/submission-identity.js";
import type { SubmissionIdentityStore } from "../delivery/submission-identity.js";
import type { HttpClient, HttpResponse } from "./http-client.js";
import { getRejectionDescription } from "./error-codes.js";
import { assertSubmittableRequest } from "./family-support.js";
import { recipientMessageKey, submissionStatusKey } from "./recipient-message.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Parsed status response with decoded response XML. */
export interface ParsedStatusResponse {
  /**
   * 50-digit clave, or `{clave}-{consecutivoReceptor}` for a MensajeReceptor
   * status queried with `consecutivoReceptor`.
   */
  readonly clave: string;
  /** Current processing status. */
  readonly status: HaciendaStatus;
  /** Hacienda response date (ISO 8601). */
  readonly date?: string;
  /** Decoded response XML from Hacienda (if available). */
  readonly responseXml?: string;
  /** Raw status response. */
  readonly raw: StatusResponse;
}

/** Options for {@link getStatus} and {@link reconcileByClave}. */
export interface StatusQueryOptions {
  /** Abort the authentication wait, request and response read. */
  readonly signal?: AbortSignal;
  /**
   * Query a MensajeReceptor: GET `/recepcion/{clave}-{consecutivoReceptor}`,
   * where `clave` is the original document's clave. The response must carry
   * the same composite clave. The original document's own status is never
   * consulted, so it can never stand in for the message's outcome.
   */
  readonly consecutivoReceptor?: string;
}

/** Options for {@link submitDocument}. */
export interface SubmitDocumentOptions {
  /** Abort the authentication wait, request and response read. */
  readonly signal?: AbortSignal;
  /**
   * Opt-in submission-identity guard: binds the clave (for a MensajeReceptor,
   * `{clave}-{consecutivoReceptor}`) to the SHA-256 of the signed bytes before
   * the POST and refuses divergent or repeated sends.
   */
  readonly identityStore?: SubmissionIdentityStore;
  /**
   * Explicitly authorize another POST of the SAME signed bytes for a clave the
   * guard already recorded. Requires `identityStore`. Use only after
   * reconciling by clave; different bytes are refused regardless.
   */
  readonly retrySameBytes?: boolean;
}

// ---------------------------------------------------------------------------
// Submission
// ---------------------------------------------------------------------------

/**
 * Submits a document to Hacienda (POST /recepcion).
 *
 * Sends the signed, Base64-encoded XML document along with metadata
 * to the Hacienda API for processing.
 *
 * With `options.identityStore`, the clave is bound to `sha256(signed bytes)`
 * before any network call: a different digest for a recorded clave, or a
 * second POST of the same digest without `retrySameBytes`, is refused with a
 * {@link SubmissionIdentityError}. Without a store the legacy behavior is kept.
 *
 * A MensajeReceptor needs `request.consecutivoReceptor`, `clave` set to the
 * original document's clave, `emisor` = the original issuer and `receptor` =
 * the message sender; all are checked against the MR XML before any network
 * access. The identity guard keys an MR by `{clave}-{consecutivoReceptor}`, so
 * it never collides with the original document.
 *
 * @param httpClient - The authenticated HTTP client.
 * @param request - The submission request payload.
 * @param options - Cancellation and the optional submission-identity guard.
 * @returns The submission response with status and location.
 * @throws {UnsupportedDocumentFamilyError} Before any network access, for a
 *   REP document (see `docs/support-matrix.md`).
 * @throws {ValidationError} Before any network access, for an MR without a
 *   consistent `consecutivoReceptor` or POST parties, or a
 *   `consecutivoReceptor` on any other document.
 * @throws {SubmissionIdentityError} When the identity guard refuses the POST.
 * @throws {ApiError} On HTTP errors:
 *   - 400: Bad request (malformed payload)
 *   - 401: Unauthorized (invalid token)
 *   - 409: Conflict (duplicate clave)
 *
 * @example
 * ```ts
 * const response = await submitDocument(httpClient, {
 *   clave: "50601...",
 *   fecha: "2025-07-27T10:30:00-06:00",
 *   emisor: { tipoIdentificacion: "02", numeroIdentificacion: "3101234567" },
 *   comprobanteXml: base64SignedXml,
 * });
 * ```
 */
export async function submitDocument(
  httpClient: HttpClient,
  request: SubmissionRequest,
  options?: SubmitDocumentOptions,
): Promise<SubmissionResponse> {
  assertSubmittableRequest(request);
  options?.signal?.throwIfAborted();
  if (options?.retrySameBytes && !options.identityStore)
    throw new ValidationError("retrySameBytes requires an identityStore.");
  if (options?.identityStore)
    await guardSubmissionIdentity(options.identityStore, request, {
      retrySameBytes: options.retrySameBytes === true,
    });
  options?.signal?.throwIfAborted();
  let response: HttpResponse<SubmissionResponse>;
  try {
    response = await httpClient.post<SubmissionResponse>("/recepcion", request, {
      ...(options?.signal ? { signal: options.signal } : {}),
      skipRetry: true,
    });
  } catch (error) {
    if (error instanceof ApiError) {
      // Enrich the error message for known status codes
      if (error.statusCode === 409) {
        throw new ApiError(
          `Duplicate submission: a document with clave ${submissionStatusKey(request)} has already been submitted.`,
          409,
          error.responseBody,
          error,
        );
      }
      throw error;
    }
    throw error;
  }

  return {
    status: response.status,
    location: response.headers.get("Location") ?? undefined,
  };
}

// ---------------------------------------------------------------------------
// Status polling
// ---------------------------------------------------------------------------

/**
 * Retrieves the processing status of a submitted document (GET /recepcion/{clave}).
 *
 * Queries Hacienda for the current status of a document. The response
 * may include a Base64-encoded response XML with acceptance/rejection details.
 *
 * With `options.consecutivoReceptor`, queries a MensajeReceptor at
 * `/recepcion/{clave}-{consecutivoReceptor}` (both parts validated first) and
 * throws an {@link ApiError} unless the response `clave` is that same
 * composite. Without it, the legacy behavior is unchanged: no identity check.
 *
 * @param httpClient - The authenticated HTTP client.
 * @param clave - The 50-digit clave numerica of the submitted document (for a
 *   MensajeReceptor, the original document's clave).
 * @param options - Cancellation and the MensajeReceptor consecutive.
 * @returns Parsed status response with decoded XML.
 * @throws {ApiError} If the request fails, or an MR response belongs to
 *   another key.
 * @throws {ValidationError} For a malformed MR clave or consecutive.
 *
 * @example
 * ```ts
 * const status = await getStatus(httpClient, "50601...");
 * if (status.status === "aceptado") {
 *   console.log("Document accepted!");
 * }
 * const message = await getStatus(httpClient, originalClave, {
 *   consecutivoReceptor: "00100001050000000001",
 * });
 * ```
 */
export async function getStatus(
  httpClient: HttpClient,
  clave: string,
  options?: StatusQueryOptions,
): Promise<ParsedStatusResponse> {
  const { consecutivoReceptor, ...requestOptions } = options ?? {};
  const key =
    consecutivoReceptor === undefined ? clave : recipientMessageKey(clave, consecutivoReceptor);
  const response = await httpClient.get<StatusResponse>(
    `/recepcion/${key}`,
    options ? requestOptions : undefined,
  );
  const data = response.data;
  if (consecutivoReceptor !== undefined && data?.clave !== key)
    throw new ApiError(
      "Status response clave does not match the requested recipient message key.",
      response.status,
    );

  // Decode the Base64 response XML if present
  let responseXml: string | undefined;
  if (data["respuesta-xml"]) {
    try {
      responseXml = Buffer.from(data["respuesta-xml"], "base64").toString("utf-8");
    } catch {
      // If decoding fails, leave it undefined
      responseXml = undefined;
    }
  }

  return {
    clave: data.clave,
    status: data["ind-estado"],
    date: data.fecha,
    responseXml,
    raw: data,
  };
}

/**
 * Extracts a rejection reason from a Hacienda response XML.
 *
 * Parses the decoded `respuesta-xml` to find the rejection code and
 * maps it to a human-readable description.
 *
 * @param responseXml - Decoded XML string from Hacienda's response.
 * @returns A human-readable rejection description, or undefined if not found.
 */
export function extractRejectionReason(responseXml: string): string | undefined {
  // Extract DetalleMensaje from the response XML using regex
  // (avoiding an XML parser dependency for a simple extraction)
  const detalleMatch = /<DetalleMensaje>(.*?)<\/DetalleMensaje>/s.exec(responseXml);
  const codigoMatch = /<Codigo>(\d+)<\/Codigo>/s.exec(responseXml);

  const parts: string[] = [];

  if (codigoMatch?.[1]) {
    const code = codigoMatch[1];
    parts.push(`[Code ${code}] ${getRejectionDescription(code)}`);
  }

  if (detalleMatch?.[1]) {
    parts.push(detalleMatch[1].trim());
  }

  return parts.length > 0 ? parts.join(" — ") : undefined;
}

/**
 * Determines whether a status is terminal (no further polling needed).
 *
 * @param status - The Hacienda processing status.
 * @returns True if the status is terminal (aceptado, rechazado, or error).
 */
export function isTerminalStatus(status: HaciendaStatus): boolean {
  return (
    status === HaciendaStatus.ACEPTADO ||
    status === HaciendaStatus.RECHAZADO ||
    status === HaciendaStatus.ERROR
  );
}

// ---------------------------------------------------------------------------
// Durable delivery recovery
// ---------------------------------------------------------------------------

/**
 * The status endpoint did not find the clave at `observedAt`.
 *
 * This is never proof that the POST never arrived (`conclusive` is always
 * `false`): a just-received document may not be indexed yet, and the answer
 * says nothing about a request still in flight. It is not a permission to
 * resubmit. Re-query with backoff inside a reconciliation window defined by
 * your own policy; the SDK does not define one. Any later resend must carry
 * the SAME signed bytes under the SAME clave. The submission-identity guard
 * enforces that when you pass an `identityStore`, and requires an explicit
 * `retrySameBytes: true` for the resend.
 */
export interface ReconcileNotFound {
  readonly kind: "not_found";
  /** Always `false`: absence from the status endpoint is not conclusive. */
  readonly conclusive: false;
  /** HTTP status of the response that reported the clave as unknown. */
  readonly httpStatus: 404 | 400;
  /**
   * Which recognized response shape was observed: a plain 404, or the
   * sandbox's 400 whose `X-Error-Cause` says the comprobante "no ha sido
   * recibido" (see docs/testing/sandbox-403-debug.md).
   */
  readonly evidence: "http_404" | "x_error_cause_not_received";
  /** When the response was observed (ISO 8601, local clock). */
  readonly observedAt: string;
  /** Redacted `X-Error-Cause` header, when present. */
  readonly errorCause?: string;
}

/**
 * Result of {@link reconcileByClave}.
 *
 * - `found`: Hacienda knows the clave; `status` is its current state.
 * - `not_found`: see {@link ReconcileNotFound}. Inconclusive, and never a
 *   permission to resubmit.
 * - `unknown`: the query failed (5xx, network error, timeout, any other 4xx,
 *   or a 400 that is not the recognized "no ha sido recibido" answer) or the
 *   response did not belong to the clave. Nothing is established; query
 *   again later and do not resubmit.
 */
export type ReconcileResult =
  | { readonly kind: "found"; readonly status: ParsedStatusResponse }
  | ReconcileNotFound
  | { readonly kind: "unknown"; readonly error: Error };

/** A clave token, optionally followed by a MensajeReceptor consecutive. */
const CLAVE_TOKEN = /506\d{6}[A-Za-z0-9]{12}\d{29}(?:-\d{20})?/g;
/** Observed sandbox wording: `El comprobante [...] no ha sido recibido.` */
const NOT_RECEIVED_CAUSE = /^El comprobante\b[\s\S]{0,200}?\bno ha sido recibido\.?$/i;

/**
 * Classifies a status-query error as the "clave not found yet" answer.
 *
 * Recognizes exactly two shapes and fails closed on anything else: a 404, or
 * a 400 whose `X-Error-Cause` matches the observed sandbox text
 * "El comprobante [...] no ha sido recibido." and names no other key.
 *
 * `key` is the queried clave, or `{clave}-{consecutivoReceptor}` for a
 * MensajeReceptor. For an MR, the cause may name the composite or its
 * original clave; it may not name another consecutive. For any other
 * document, a cause naming a composite key is not its answer.
 *
 * @internal Shared by {@link reconcileByClave} and the submit-and-wait poller.
 */
export function classifyNotYetReceived(
  error: unknown,
  key: string,
): Pick<ReconcileNotFound, "httpStatus" | "evidence" | "errorCause"> | undefined {
  if (!(error instanceof ApiError)) return undefined;
  const errorCause = error.errorCause?.trim();
  if (error.statusCode === 404)
    return { httpStatus: 404, evidence: "http_404", ...(errorCause ? { errorCause } : {}) };
  if (error.statusCode !== 400 || !errorCause || !NOT_RECEIVED_CAUSE.test(errorCause))
    return undefined;
  const allowed = new Set([key, key.slice(0, 50)]);
  const named = errorCause.match(CLAVE_TOKEN) ?? [];
  if (named.some((other) => !allowed.has(other))) return undefined;
  return { httpStatus: 400, evidence: "x_error_cause_not_received", errorCause };
}

/**
 * Reconciles a document after an ambiguous submission by querying its
 * status by clave (GET /recepcion/{clave}).
 *
 * This helper never submits a document or allocates a consecutive; it only
 * reads the server-side state of an existing clave. The clave is validated
 * before any network access. Cancellation through `options.signal` is
 * propagated rather than reported as `unknown`. A `not_found` result is
 * inconclusive by contract; see {@link ReconcileNotFound}.
 *
 * For a MensajeReceptor, pass `options.consecutivoReceptor`: the query goes to
 * `/recepcion/{clave}-{consecutivoReceptor}` and is `found` only when the
 * response carries that composite clave. The original document's status is
 * never consulted, and a `not_found` never authorizes another MR POST.
 *
 * @param httpClient - The authenticated HTTP client.
 * @param clave - The 50-character clave (taxpayer segment may be alphanumeric);
 *   for a MensajeReceptor, the original document's clave.
 * @param options - Cancellation and the MensajeReceptor consecutive.
 * @returns A discriminated {@link ReconcileResult}.
 * @throws {ValidationError} If the clave or consecutive is malformed.
 */
export async function reconcileByClave(
  httpClient: HttpClient,
  clave: string,
  options?: StatusQueryOptions,
): Promise<ReconcileResult> {
  if (typeof clave !== "string" || !ClaveNumericaSchema.safeParse(clave).success) {
    throw new ValidationError("Invalid clave for reconciliation.");
  }
  const consecutivoReceptor = options?.consecutivoReceptor;
  const key =
    consecutivoReceptor === undefined ? clave : recipientMessageKey(clave, consecutivoReceptor);
  options?.signal?.throwIfAborted();
  try {
    const status = await getStatus(httpClient, clave, options);
    if (status.clave !== key) {
      return {
        kind: "unknown",
        error: new ApiError("Status response clave does not match the requested clave.", 200),
      };
    }
    return { kind: "found", status };
  } catch (error) {
    if (options?.signal?.aborted) throw error;
    const notFound = classifyNotYetReceived(error, key);
    if (notFound)
      return {
        kind: "not_found",
        conclusive: false,
        observedAt: new Date().toISOString(),
        ...notFound,
      };
    return {
      kind: "unknown",
      error: error instanceof Error ? error : new Error("Status query failed."),
    };
  }
}
