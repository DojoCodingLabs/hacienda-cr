---
"@dojocoding/hacienda-sdk": patch
---

The decimal credit-note and debit-note builders (`buildDecimalNotaCreditoXml`, `buildDecimalNotaDebitoXml`) now keep the exonerated and non-subject totals (`TotalServExonerado`, `TotalServNoSujeto`, `TotalMercExonerada`, `TotalMercNoSujeta`, `TotalExonerado`, `TotalNoSujeto`) in `ResumenFactura`, as the invoice builder already did. Before, a note over an exonerated invoice lost them and Hacienda rejected it with -105 and -51. The export invoice and the payment receipt, whose XSDs do not declare those totals, are unchanged.
