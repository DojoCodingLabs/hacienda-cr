---
"@dojocoding/hacienda-sdk": patch
---

`getFamilySupport()` now reports MensajeReceptor as `allowed`. The SDK's own MR transport (`submitAndWait` with `consecutivoReceptor`) was accepted in the Hacienda sandbox on 2026-12-03 for mensaje 1 (acceptance), mensaje 2 (partial acceptance) and mensaje 3 (rejection), with status read at `{clave}-{consecutivoReceptor}`. Production behavior is not proven.
