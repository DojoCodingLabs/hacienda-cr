---
"@dojocoding/hacienda-sdk": patch
---

Verify real Hacienda `MensajeHacienda` responses. Hacienda signs the root
reference with the XPath filter `not(ancestor-or-self::ds:Signature)` followed
by exclusive C14N instead of the enveloped-signature transform, so
`verifyHaciendaResponseXml` (and `verifyDocumentXml`) rejected every real
response as `unsupported-signature`. The signature profile now accepts exactly
that filter (first transform of the root reference, `ds` bound to XMLDSig,
followed by C14N) as enveloped-equivalent and still rejects every other XPath.

Also fixes the verifier's `xpath` import (namespace import → default import,
as the signer already used): with the namespace object, xmldsigjs computed the
wrong node-set for XPath transforms. Checked against 25 real sandbox responses
(19 accepted, 6 rejected) with the pinned Hacienda seal.
