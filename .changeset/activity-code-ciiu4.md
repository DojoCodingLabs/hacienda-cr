---
"@dojocoding/hacienda-shared": minor
"@dojocoding/hacienda-sdk": patch
---

Accept the CIIU4 activity-code format `####.#` everywhere an economic activity code is taken.

The Registro Único Tributario now issues codes such as `6209.0`. In a live sandbox run on 2026-12-02, Hacienda rejected the six-digit form `620900` with -408 (FE emisor) and -411 (FEC receptor) for a taxpayer registered under `6209.0`, and accepted `6209.0`. FE and the decimal documents already accepted both forms. The exact FEC (`codigoActividadEmisor`, `codigoActividadReceptor`), the exact recipient message and the decimal recipient message accepted only six digits, so an FEC for such a buyer could not be built.

- New `CodigoActividadSchema` (shared): six digits or `####.#`. All five activity fields now use it.
- No previously accepted input is rejected.
