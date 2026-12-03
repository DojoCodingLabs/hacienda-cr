/**
 * buildSubmissionRequest: the POST /recepcion payload derived from the signed
 * document (roadmap P0-7). One case per family, plus the refusals and the
 * identification-length boundary.
 */

import { beforeAll, describe, expect, it } from "vitest";

import { buildSubmissionRequest, MAX_POST_IDENTIFICATION_LENGTH } from "./submission-request.js";
import { UnsupportedDocumentFamilyError, ValidationError } from "../errors.js";
import { signXml } from "../signing/signer.js";
import { createTestP12 } from "../__fixtures__/signing.js";
import { exactNcFixture } from "../__fixtures__/exact-nc.js";
import { exactNdFixture } from "../__fixtures__/exact-nd.js";
import { exactNcPartialFixture } from "../__fixtures__/exact-credit-extensions.js";
import { exactTeFixture } from "../__fixtures__/exact-te.js";
import { exactFecFixture } from "../__fixtures__/exact-fec.js";
import { exactFecForeignServiceIva13Fixture } from "../__fixtures__/exact-fec-foreign-service.js";
import {
  MENSAJE_ACEPTACION_TOTAL,
  SIMPLE_FACTURA,
  SIMPLE_FACTURA_EXPORTACION,
  SIMPLE_RECIBO_PAGO,
} from "../__fixtures__/document-fixtures.js";
import { buildExactFacturaXml } from "../documents/exact-fe-builder.js";
import { buildExactTiqueteXml } from "../documents/exact-te-builder.js";
import { buildExactNotaCreditoTotalXml } from "../documents/exact-nc-builder.js";
import { buildExactNotaCreditoPartialXml } from "../documents/exact-nc-partial-builder.js";
import { buildExactNotaDebitoXml } from "../documents/exact-nd-builder.js";
import { buildExactFacturaCompraXml } from "../documents/exact-fec-builder.js";
import { buildExactFacturaCompraForeignServiceIva13Xml } from "../documents/exact-fec-foreign-service-builder.js";
import { buildFacturaXml } from "../documents/factura-builder.js";
import { buildFacturaExportacionXml } from "../documents/factura-exportacion-builder.js";
import { buildReciboPagoXml } from "../documents/recibo-pago-builder.js";
import { buildMensajeReceptorXml } from "../documents/mensaje-receptor-builder.js";
import { buildExactMensajeReceptorXml } from "../documents/exact-recipient-message-builder.js";
import type { ExactRecipientMessageInput } from "@dojocoding/hacienda-shared";
import { assertSubmittableRequest } from "./family-support.js";
import { submissionStatusKey } from "./recipient-message.js";

const PIN = "submission-request";
let p12: Buffer;
beforeAll(() => {
  p12 = createTestP12(PIN);
});

const sign = (xml: string): Promise<string> => signXml(xml, p12, PIN);
const decoded = (base64: string): string => Buffer.from(base64, "base64").toString("utf8");
const party = (id: { tipo: string; numero: string }) => ({
  tipoIdentificacion: id.tipo,
  numeroIdentificacion: id.numero,
});

describe("buildSubmissionRequest per family", () => {
  it("FE: emisor = XML Emisor, receptor = XML Receptor, bytes unchanged", async () => {
    const input = exactNcFixture().original;
    const signed = await sign(buildExactFacturaXml(input));
    const request = buildSubmissionRequest(signed, { clave: input.clave });
    expect(Object.keys(request)).toEqual([
      "clave",
      "fecha",
      "emisor",
      "receptor",
      "comprobanteXml",
    ]);
    expect(request.clave).toBe(input.clave);
    expect(request.fecha).toBe(input.fechaEmision);
    expect(request.emisor).toEqual(party(input.emisor.identificacion));
    expect(request.receptor).toEqual(party(input.receptor.identificacion));
    expect(decoded(request.comprobanteXml)).toBe(signed);
    expect(request.comprobanteXml).toBe(Buffer.from(signed).toString("base64"));
  });

  it("TE: no receptor when the XML has none", async () => {
    const input = exactTeFixture();
    const signed = await sign(buildExactTiqueteXml(input));
    const request = buildSubmissionRequest(signed);
    expect(request.clave).toBe(input.clave);
    expect(request.fecha).toBe(input.fechaEmision);
    expect(request.emisor).toEqual(party(input.emisor.identificacion));
    expect("receptor" in request).toBe(false);
    expect(decoded(request.comprobanteXml)).toBe(signed);
  });

  it("NC: parties are the credit note's (the original FE's issuer and buyer)", async () => {
    const input = exactNcFixture();
    const signed = await sign(buildExactNotaCreditoTotalXml(input));
    const request = buildSubmissionRequest(signed, { clave: input.clave });
    expect(request.clave).toBe(input.clave);
    expect(request.fecha).toBe(input.fechaEmision);
    expect(request.emisor).toEqual(party(input.original.emisor.identificacion));
    expect(request.receptor).toEqual(party(input.original.receptor.identificacion));
  });

  it("partial NC: same parties as the total NC", () => {
    const input = exactNcPartialFixture();
    const request = buildSubmissionRequest(buildExactNotaCreditoPartialXml(input), {
      clave: input.clave,
    });
    expect(request.emisor).toEqual(party(input.original.emisor.identificacion));
    expect(request.receptor).toEqual(party(input.original.receptor.identificacion));
  });

  it("ND: parties are the debit note's (the original FE's issuer and buyer)", async () => {
    const input = exactNdFixture();
    const signed = await sign(buildExactNotaDebitoXml(input));
    const request = buildSubmissionRequest(signed, { clave: input.clave });
    expect(request.clave).toBe(input.clave);
    expect(request.fecha).toBe(input.fechaEmision);
    expect(request.emisor).toEqual(party(input.original.emisor.identificacion));
    expect(request.receptor).toEqual(party(input.original.receptor.identificacion));
  });

  it("FEC: emisor = XML Emisor (supplier), receptor = XML Receptor (buyer, clave owner)", async () => {
    const input = exactFecFixture();
    const signed = await sign(buildExactFacturaCompraXml(input));
    const request = buildSubmissionRequest(signed, { clave: input.clave });
    expect(request.clave).toBe(input.clave);
    expect(request.fecha).toBe(input.fechaEmision);
    expect(request.emisor).toEqual(party(input.emisor.identificacion));
    expect(request.receptor).toEqual(party(input.receptor.identificacion));
    // The clave taxpayer segment is the buyer's, not the supplier's.
    expect(request.clave.slice(9, 21)).toBe(input.receptor.identificacion.numero.padStart(12, "0"));
    expect(request.emisor.numeroIdentificacion).not.toBe(input.receptor.identificacion.numero);
  });

  it("FEC with a foreign (type 05) supplier of at most 12 characters keeps it as emisor", () => {
    const input = exactFecForeignServiceIva13Fixture();
    const request = buildSubmissionRequest(buildExactFacturaCompraForeignServiceIva13Xml(input));
    expect(request.emisor).toEqual({
      tipoIdentificacion: "05",
      numeroIdentificacion: "FOREIGN12345",
    });
    expect(request.receptor).toEqual(party(input.receptor.identificacion));
  });

  it("FEE: same rule as the other comprobantes", () => {
    const xml = buildFacturaExportacionXml(SIMPLE_FACTURA_EXPORTACION);
    const request = buildSubmissionRequest(xml);
    expect(request.clave).toBe(SIMPLE_FACTURA_EXPORTACION.clave);
    expect(request.emisor).toEqual(party(SIMPLE_FACTURA_EXPORTACION.emisor.identificacion));
  });

  it("copies a callbackUrl unchanged", () => {
    const xml = buildFacturaXml(SIMPLE_FACTURA);
    const request = buildSubmissionRequest(xml, { callbackUrl: "https://example.test/cb" });
    expect(request.callbackUrl).toBe("https://example.test/cb");
  });
});

describe("buildSubmissionRequest refusals", () => {
  it("refuses a REP with UnsupportedDocumentFamilyError", () => {
    const error = (() => {
      try {
        buildSubmissionRequest(buildReciboPagoXml(SIMPLE_RECIBO_PAGO));
      } catch (caught) {
        return caught;
      }
    })();
    expect(error).toBeInstanceOf(UnsupportedDocumentFamilyError);
    expect((error as UnsupportedDocumentFamilyError).family).toBe("REP");
  });

  it("requires the MR identification types and never infers them", () => {
    const xml = buildMensajeReceptorXml(MENSAJE_ACEPTACION_TOTAL);
    expect(() => buildSubmissionRequest(xml)).toThrow(/identificationTypes/);
    expect(() => buildSubmissionRequest(xml)).toThrow(ValidationError);
  });

  it("refuses MR-only options on any other family", () => {
    const xml = buildFacturaXml(SIMPLE_FACTURA);
    expect(() =>
      buildSubmissionRequest(xml, { consecutivoReceptor: "00100001050000000001" }),
    ).toThrow(/only to a MensajeReceptor/);
    expect(() =>
      buildSubmissionRequest(xml, { identificationTypes: { emisor: "02", receptor: "02" } }),
    ).toThrow(/only to a MensajeReceptor/);
  });
  it("refuses a clave that differs from the XML Clave", () => {
    const xml = buildFacturaXml(SIMPLE_FACTURA);
    const other =
      SIMPLE_FACTURA.clave.slice(0, 49) + (SIMPLE_FACTURA.clave.endsWith("1") ? "2" : "1");
    expect(() => buildSubmissionRequest(xml, { clave: other })).toThrow(ValidationError);
    expect(() => buildSubmissionRequest(xml, { clave: SIMPLE_FACTURA.clave })).not.toThrow();
  });

  it("refuses a clave whose document type does not match the root", () => {
    const xml = buildFacturaXml(SIMPLE_FACTURA);
    const asTe = SIMPLE_FACTURA.clave.slice(0, 29) + "04" + SIMPLE_FACTURA.clave.slice(31);
    expect(() => buildSubmissionRequest(xml.replace(SIMPLE_FACTURA.clave, asTe))).toThrow(
      /document type/,
    );
  });

  it("refuses unknown roots, malformed XML, DOCTYPE and duplicated fields", () => {
    const xml = buildFacturaXml(SIMPLE_FACTURA);
    expect(() => buildSubmissionRequest("<Otro><Clave>1</Clave></Otro>")).toThrow(ValidationError);
    expect(() => buildSubmissionRequest(xml.slice(0, -10))).toThrow(ValidationError);
    expect(() =>
      buildSubmissionRequest(`<!DOCTYPE x [<!ENTITY e "x">]>${xml.replace(/^<\?xml[^>]*>/, "")}`),
    ).toThrow(ValidationError);
    const duplicated = xml.replace(
      /<FechaEmision>[^<]*<\/FechaEmision>/,
      (match) => `${match}${match}`,
    );
    expect(() => buildSubmissionRequest(duplicated)).toThrow(/more than once/);
    expect(() => buildSubmissionRequest(xml.replace(/<Clave>[^<]*<\/Clave>/, ""))).toThrow(
      /Clave is missing/,
    );
  });
});

describe("buildSubmissionRequest identification length boundary", () => {
  const LONG = "A".repeat(MAX_POST_IDENTIFICATION_LENGTH + 1);

  it("omits a receptor whose number the POST cannot carry (type 05, > 12 characters)", () => {
    const xml = buildFacturaXml({
      ...SIMPLE_FACTURA,
      receptor: { ...SIMPLE_FACTURA.receptor, identificacion: { tipo: "05", numero: LONG } },
    });
    expect(xml).toContain(`<Numero>${LONG}</Numero>`);
    const request = buildSubmissionRequest(xml);
    expect("receptor" in request).toBe(false);
    // Exactly 12 characters is still expressible.
    const twelve = LONG.slice(1);
    const kept = buildSubmissionRequest(
      buildFacturaXml({
        ...SIMPLE_FACTURA,
        receptor: { ...SIMPLE_FACTURA.receptor, identificacion: { tipo: "05", numero: twelve } },
      }),
    );
    expect(kept.receptor).toEqual({ tipoIdentificacion: "05", numeroIdentificacion: twelve });
  });

  it("throws for an emisor the POST cannot carry instead of truncating or swapping parties", () => {
    const input = exactFecForeignServiceIva13Fixture();
    const xml = buildExactFacturaCompraForeignServiceIva13Xml(input).replace(
      "<Numero>FOREIGN12345</Numero>",
      `<Numero>${LONG}</Numero>`,
    );
    expect(() => buildSubmissionRequest(xml)).toThrow(/POST emisor/);
  });
});

describe("buildSubmissionRequest MensajeReceptor", () => {
  const CONSECUTIVE = "00100001050000000001";
  function mrInput(): ExactRecipientMessageInput {
    return {
      caseCode: "MR-domestic-ordinary-fe-iva13-v1",
      original: exactNcFixture().original,
      fechaEmisionDoc: "2026-10-18T13:00:00-06:00",
      numeroConsecutivoReceptor: CONSECUTIVE,
      mensaje: "1",
    };
  }
  const typesOf = (input: ExactRecipientMessageInput) => ({
    emisor: input.original.emisor.identificacion.tipo,
    receptor: input.original.receptor.identificacion.tipo,
  });

  it("posts the original clave, original issuer, sender and consecutivoReceptor", async () => {
    const input = mrInput();
    const signed = await sign(buildExactMensajeReceptorXml(input));
    const request = buildSubmissionRequest(signed, {
      clave: input.original.clave,
      consecutivoReceptor: CONSECUTIVE,
      identificationTypes: typesOf(input),
    });
    expect(Object.keys(request)).toEqual([
      "clave",
      "fecha",
      "emisor",
      "receptor",
      "consecutivoReceptor",
      "comprobanteXml",
    ]);
    expect(request.clave).toBe(input.original.clave);
    expect(request.fecha).toBe(input.fechaEmisionDoc);
    expect(request.emisor).toEqual(party(input.original.emisor.identificacion));
    expect(request.receptor).toEqual(party(input.original.receptor.identificacion));
    expect(request.consecutivoReceptor).toBe(CONSECUTIVE);
    expect(decoded(request.comprobanteXml)).toBe(signed);
    expect(submissionStatusKey(request)).toBe(`${input.original.clave}-${CONSECUTIVE}`);
    // The SDK submit gate accepts what the helper built.
    expect(() => assertSubmittableRequest(request)).not.toThrow();
  });

  it("refuses an expected clave or consecutive that differs from the XML", () => {
    const input = mrInput();
    const xml = buildExactMensajeReceptorXml(input);
    const identificationTypes = typesOf(input);
    expect(() =>
      buildSubmissionRequest(xml, {
        identificationTypes,
        consecutivoReceptor: "00100001050000000002",
      }),
    ).toThrow(/NumeroConsecutivoReceptor/);
    const other = exactNdFixture().original.clave.replace(/.$/, (d) => (d === "1" ? "2" : "1"));
    expect(() => buildSubmissionRequest(xml, { identificationTypes, clave: other })).toThrow(
      /expected clave/,
    );
  });

  it("refuses an identification type that does not fit the XML number", () => {
    const input = mrInput();
    const xml = buildExactMensajeReceptorXml(input);
    // The original issuer is a 10-digit cédula jurídica; 01 requires 9 digits.
    expect(() =>
      buildSubmissionRequest(xml, {
        identificationTypes: { emisor: "01", receptor: typesOf(input).receptor },
      }),
    ).toThrow(/identificationTypes\.emisor/);
    expect(() =>
      buildSubmissionRequest(xml, {
        identificationTypes: { emisor: typesOf(input).emisor, receptor: "99" },
      }),
    ).toThrow(/identificationTypes\.receptor/);
  });

  it("refuses a consecutive whose type does not match Mensaje", () => {
    const input = mrInput();
    const xml = buildExactMensajeReceptorXml(input).replace(
      "<Mensaje>1</Mensaje>",
      "<Mensaje>2</Mensaje>",
    );
    expect(() => buildSubmissionRequest(xml, { identificationTypes: typesOf(input) })).toThrow(
      /Mensaje/,
    );
  });
});
