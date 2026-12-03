/**
 * API module — typed HTTP client, document submission, status polling,
 * and submit-and-wait orchestrator for the Hacienda REST API.
 *
 * @module api
 */

// HTTP client
export { fetchWithTimeout } from "./fetch-with-timeout.js";
export type { FetchWithTimeoutOptions } from "./fetch-with-timeout.js";
export { HttpClient } from "./http-client.js";
export type { HttpClientOptions, RequestOptions, HttpResponse } from "./http-client.js";

// Rate limiter
export { RateLimiter } from "./rate-limiter.js";
export type { RateLimiterOptions } from "./rate-limiter.js";

// Submission & polling
export {
  submitDocument,
  getStatus,
  isTerminalStatus,
  extractRejectionReason,
  reconcileByClave,
} from "./submission.js";
export type {
  ParsedStatusResponse,
  ReconcileResult,
  ReconcileNotFound,
  SubmitDocumentOptions,
  StatusQueryOptions,
} from "./submission.js";

// MensajeReceptor transport identity
export {
  recipientMessageKey,
  submissionStatusKey,
  isRecipientConsecutive,
} from "./recipient-message.js";

// Document-family support matrix and submission gate
export {
  getFamilySupport,
  detectDocumentFamily,
  familyFromDocumentType,
  assertSubmittableDocument,
  SUPPORT_MATRIX_URL,
} from "./family-support.js";
export type {
  DocumentFamily,
  FamilySubmitStatus,
  FamilySupport,
  SubmittableDocumentFacts,
} from "./family-support.js";

// POST payload derived from the signed document
export { buildSubmissionRequest, MAX_POST_IDENTIFICATION_LENGTH } from "./submission-request.js";
export type { BuildSubmissionRequestOptions } from "./submission-request.js";

// Orchestrator
export { submitAndWait } from "./orchestrator.js";
export type { SubmitAndWaitOptions, SubmitAndWaitResult } from "./orchestrator.js";

// Retry
export { withRetry } from "./retry.js";
export type { RetryOptions } from "./retry.js";

// Comprobantes — list and detail
export { listComprobantes, getComprobante } from "./comprobantes.js";
export type { HistoryRequestOptions } from "./comprobantes.js";

// Taxpayer lookup
export { lookupTaxpayer } from "./taxpayer.js";
export type { TaxpayerInfo, LookupTaxpayerOptions } from "./taxpayer.js";

// Callback parsing
export {
  parseCallbackPayload,
  validateCallbackPayload,
  CallbackEnvelopeSchema,
  MAX_CALLBACK_BODY_BYTES,
  MAX_CALLBACK_RESPONSE_XML_BYTES,
} from "./callback.js";
export type { ParsedCallbackPayload, CallbackEnvelope } from "./callback.js";

// Error codes
export {
  HaciendaRejectionCode,
  REJECTION_CODE_DESCRIPTIONS,
  HTTP_STATUS_DESCRIPTIONS,
  getRejectionDescription,
  getHttpStatusDescription,
  isRetryableStatus,
} from "./error-codes.js";
