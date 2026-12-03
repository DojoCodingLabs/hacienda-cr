---
"@dojocoding/hacienda-sdk": minor
"@dojocoding/hacienda-cli": patch
---

Add `buildSubmissionRequest(signedXml, options?)`, which derives the POST /recepcion payload from the signed document itself: `clave` and `fecha` from the XML `Clave` and `FechaEmision`, `emisor` from the XML `Emisor/Identificacion`, `receptor` from the XML `Receptor/Identificacion` when present, and `comprobanteXml` as the Base64 of the signed bytes, unchanged.

- One rule for every submittable family, FEC included: for an FEC the XML Emisor (supplier) is the POST `emisor` and the XML Receptor (buyer) the POST `receptor`. Hacienda's sandbox accepted an FEC with this mapping and with the reverse one on 2026-12-03; production behavior is not proven.
- REP and MensajeReceptor are refused with `UnsupportedDocumentFamilyError`.
- `options.clave` must equal the XML `Clave`, and the clave document type must match the root element; otherwise a `ValidationError` is thrown.
- The POST caps `numeroIdentificacion` at 12 characters (`MAX_POST_IDENTIFICATION_LENGTH`). A longer XML Emisor throws; a longer XML Receptor (type 05/06) is omitted, since the POST `receptor` is optional. Nothing is truncated.
- `getFamilySupport()` now reports FEC as `allowed` with sandbox evidence, and its note records that the party mapping is sandbox-verified.
- `hacienda submit` builds its request with the helper. A foreign receptor whose identification is longer than 12 characters is now left out of the POST instead of being sent over the documented limit.
