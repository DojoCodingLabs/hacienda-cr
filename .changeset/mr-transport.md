---
"@dojocoding/hacienda-shared": minor
"@dojocoding/hacienda-sdk": minor
"@dojocoding/hacienda-mcp": patch
---

MensajeReceptor (MR) transport (roadmap P1-1). MR is no longer refused. It is submittable with the new `SubmissionRequest.consecutivoReceptor` and tracked by the composite key `{clave}-{consecutivoReceptor}`. This follows the wire format an exploratory sandbox run observed on 2026-12-03.

- The SDK checks MR requests against the MR XML before any persistence or network access. `consecutivoReceptor` must be 20 digits, have a 05/06/07 type matching `Mensaje`, and equal `NumeroConsecutivoReceptor`. `clave` must be the original document's clave. The POST `emisor` must be the original issuer and `receptor` the sender. An MR without the consecutive, or a consecutive on any other document, throws `ValidationError`. REP stays refused.
- `buildSubmissionRequest` builds an MR request from the XML: original `Clave`, `FechaEmisionDoc`, `NumeroCedulaEmisor` as `emisor`, `NumeroCedulaReceptor` as `receptor` and `consecutivoReceptor`. The MR XML has no identification types, so the new `options.identificationTypes` is required for an MR and never inferred. The new `options.consecutivoReceptor` optionally binds the expected consecutive. Both options are refused for other families.
- `getStatus` and `reconcileByClave` accept `{ consecutivoReceptor }`. They query `GET /recepcion/{clave}-{consecutivoReceptor}` and require that composite in the response. `submitAndWait` polls only the composite. An HTTP 400 POST triggers one status query on it, never a re-POST. The original document's status is never used as the MR outcome. `not_found` stays inconclusive.
- The submission-identity guard keys an MR by the composite, so an MR and its original FE never collide. `FileSubmissionIdentityStore` accepts composite keys.
- Persistent `submitAndWait` (`DocumentStore`) refuses MR with a `ValidationError`.
- New exports: `recipientMessageKey`, `submissionStatusKey`, `isRecipientConsecutive` and the `StatusQueryOptions` type.
- `getFamilySupport()` reports MR as `submit: "unverified"` with exploratory sandbox evidence. NC and ND are now `allowed`, with their recorded sandbox acceptances (total NC and ND on 2026-12-02, partial NC on 2026-12-03). FE/TE evidence also cites the 2026-12 runner runs. Production behavior is not proven for any family. The MCP family-support resource description reflects this.
