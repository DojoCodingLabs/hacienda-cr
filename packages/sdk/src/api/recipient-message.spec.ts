/**
 * MensajeReceptor transport (roadmap P1-1): request validation, composite
 * status key, identity guard, reconciliation and submit-and-wait. Offline only.
 */

import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect, vi } from "vitest";
import { HaciendaStatus } from "@dojocoding/hacienda-shared";
import type { StatusResponse, SubmissionRequest } from "@dojocoding/hacienda-shared";

import {
  isRecipientConsecutive,
  recipientMessageKey,
  submissionStatusKey,
} from "./recipient-message.js";
import { assertSubmittableDocument } from "./family-support.js";
import { getStatus, reconcileByClave, submitDocument } from "./submission.js";
import { submitAndWait } from "./orchestrator.js";
import type { HttpClient } from "./http-client.js";
import { ApiError, ValidationError } from "../errors.js";
import { buildMensajeReceptorXml } from "../documents/mensaje-receptor-builder.js";
import { buildFacturaXml } from "../documents/factura-builder.js";
import { MENSAJE_ACEPTACION_TOTAL, SIMPLE_FACTURA } from "../__fixtures__/document-fixtures.js";
import {
  FileSubmissionIdentityStore,
  SubmissionIdentityError,
} from "../delivery/submission-identity.js";
import { FileDocumentStore } from "../delivery/file-store.js";

const MR = MENSAJE_ACEPTACION_TOTAL;
const CLAVE = MR.clave;
const CONSECUTIVE = MR.numeroConsecutivoReceptor;
const KEY = `${CLAVE}-${CONSECUTIVE}`;
const OTHER_CONSECUTIVE = "00100001050000000002";
const mrXml = buildMensajeReceptorXml(MR);

function mrRequest(overrides: Partial<SubmissionRequest> = {}): SubmissionRequest {
  return {
    clave: CLAVE,
    fecha: "2025-07-27T10:30:00-06:00",
    emisor: { tipoIdentificacion: "02", numeroIdentificacion: MR.numeroCedulaEmisor },
    receptor: { tipoIdentificacion: "02", numeroIdentificacion: MR.numeroCedulaReceptor },
    consecutivoReceptor: CONSECUTIVE,
    comprobanteXml: Buffer.from(mrXml).toString("base64"),
    ...overrides,
  };
}

function ok(data: StatusResponse) {
  return Promise.resolve({ status: 200, headers: new Headers(), data });
}

function client(get: ReturnType<typeof vi.fn>, post?: ReturnType<typeof vi.fn>) {
  const postFn =
    post ?? vi.fn().mockResolvedValue({ status: 202, headers: new Headers(), data: {} });
  return {
    client: { post: postFn, get, request: vi.fn() } as unknown as HttpClient,
    post: postFn,
    get,
  };
}

describe("recipient message key", () => {
  it("validates the 20-digit 05/06/07 consecutive", () => {
    expect(isRecipientConsecutive(CONSECUTIVE)).toBe(true);
    expect(isRecipientConsecutive("00100001060000000001")).toBe(true);
    expect(isRecipientConsecutive("00100001070000000001")).toBe(true);
    for (const bad of [
      "00100001010000000001", // FE type
      "0010000105000000001", // 19 digits
      "001000010500000000011", // 21 digits
      "00000001050000000001", // zero branch
      "00100000050000000001", // zero terminal
      "00100001050000000000", // zero sequence
      "0010000105000000000a",
      1234,
      undefined,
    ])
      expect(isRecipientConsecutive(bad)).toBe(false);
  });

  it("builds the composite key and refuses malformed parts", () => {
    expect(recipientMessageKey(CLAVE, CONSECUTIVE)).toBe(KEY);
    expect(KEY).toHaveLength(71);
    expect(() => recipientMessageKey("123", CONSECUTIVE)).toThrow(ValidationError);
    expect(() => recipientMessageKey(CLAVE, "00100001010000000001")).toThrow(ValidationError);
    expect(submissionStatusKey({ clave: CLAVE })).toBe(CLAVE);
    expect(submissionStatusKey({ clave: CLAVE, consecutivoReceptor: CONSECUTIVE })).toBe(KEY);
  });
});

describe("MR submission gate", () => {
  it("binds consecutivoReceptor to NumeroConsecutivoReceptor and Mensaje", () => {
    const check =
      (consecutivoReceptor: unknown, xml = mrXml, clave: string = CLAVE) =>
      () =>
        assertSubmittableDocument({ xml, clave, consecutivoReceptor });
    expect(check(CONSECUTIVE)).not.toThrow();
    expect(check(OTHER_CONSECUTIVE)).toThrow(/NumeroConsecutivoReceptor/);
    expect(check("123")).toThrow(/20 digits/);
    // Mensaje 2 (partial) requires type 06; a 05 consecutive is inconsistent.
    const partial = buildMensajeReceptorXml({
      ...MR,
      mensaje: "2",
      numeroConsecutivoReceptor: CONSECUTIVE,
    });
    expect(check(CONSECUTIVE, partial)).toThrow(/Mensaje/);
    const partial06 = buildMensajeReceptorXml({
      ...MR,
      mensaje: "2",
      numeroConsecutivoReceptor: "00100001060000000001",
    });
    expect(check("00100001060000000001", partial06)).not.toThrow();
    // The request clave is the ORIGINAL clave carried by the MR XML.
    expect(check(CONSECUTIVE, mrXml, SIMPLE_FACTURA.clave)).toThrow(/original document's clave/);
  });

  it("refuses wrong or missing POST parties before any network access", async () => {
    const { client: http, post } = client(vi.fn());
    const swapped = mrRequest({
      emisor: { tipoIdentificacion: "02", numeroIdentificacion: MR.numeroCedulaReceptor },
      receptor: { tipoIdentificacion: "02", numeroIdentificacion: MR.numeroCedulaEmisor },
    });
    await expect(submitDocument(http, swapped)).rejects.toThrow(/original issuer/);
    const { receptor: _receptor, ...withoutReceptor } = mrRequest();
    await expect(submitDocument(http, withoutReceptor)).rejects.toThrow(/message sender/);
    await expect(
      submitDocument(http, mrRequest({ consecutivoReceptor: undefined })),
    ).rejects.toThrow(/requires consecutivoReceptor/);
    expect(post).not.toHaveBeenCalled();
  });

  it("POSTs a consistent MR with consecutivoReceptor unchanged", async () => {
    const { client: http, post } = client(vi.fn());
    const request = mrRequest();
    const response = await submitDocument(http, request);
    expect(response.status).toBe(202);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0]?.[0]).toBe("/recepcion");
    expect(post.mock.calls[0]?.[1]).toEqual(request);
  });
});

describe("MR submission identity", () => {
  it("keys the MR by the composite so it never collides with its original FE", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mr-identity-"));
    try {
      const identityStore = new FileSubmissionIdentityStore({ baseDir: dir });
      const { client: http, post } = client(vi.fn());
      const fe = {
        clave: CLAVE,
        fecha: "2025-07-27T10:30:00-06:00",
        emisor: { tipoIdentificacion: "02" as const, numeroIdentificacion: "3101234567" },
        // The identity guard only sees the clave and the bytes.
        comprobanteXml: Buffer.from(buildFacturaXml(SIMPLE_FACTURA)).toString("base64"),
      };
      await submitDocument(http, fe, { identityStore });
      await submitDocument(http, mrRequest(), { identityStore });
      expect(post).toHaveBeenCalledTimes(2);
      expect((await identityStore.get(KEY))?.clave).toBe(KEY);
      expect((await identityStore.get(CLAVE))?.sha256).not.toBe(
        (await identityStore.get(KEY))?.sha256,
      );
      expect((await readdir(dir)).filter((name) => name.endsWith(".json")).sort()).toEqual(
        [`${CLAVE}.json`, `${KEY}.json`].sort(),
      );
      // A second POST of the same MR is refused; never resent blindly.
      const again = submitDocument(http, mrRequest(), { identityStore });
      await expect(again).rejects.toBeInstanceOf(SubmissionIdentityError);
      await expect(again).rejects.toMatchObject({ reason: "ALREADY_ATTEMPTED", clave: KEY });
      // A different consecutive is a different message with its own key.
      const otherXml = buildMensajeReceptorXml({
        ...MR,
        numeroConsecutivoReceptor: OTHER_CONSECUTIVE,
      });
      await submitDocument(
        http,
        mrRequest({
          consecutivoReceptor: OTHER_CONSECUTIVE,
          comprobanteXml: Buffer.from(otherXml).toString("base64"),
        }),
        { identityStore },
      );
      expect(post).toHaveBeenCalledTimes(3);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("MR status and reconciliation", () => {
  it("getStatus queries the composite key and requires it back", async () => {
    const get = vi
      .fn()
      .mockImplementation(() => ok({ clave: KEY, "ind-estado": HaciendaStatus.ACEPTADO }));
    const { client: http } = client(get);
    const status = await getStatus(http, CLAVE, { consecutivoReceptor: CONSECUTIVE });
    expect(get).toHaveBeenCalledWith(`/recepcion/${KEY}`, {});
    expect(status.clave).toBe(KEY);
    expect(status.status).toBe("aceptado");

    // The original FE's own status (bare clave) never stands in for the MR.
    get.mockImplementation(() => ok({ clave: CLAVE, "ind-estado": HaciendaStatus.ACEPTADO }));
    await expect(getStatus(http, CLAVE, { consecutivoReceptor: CONSECUTIVE })).rejects.toThrow(
      ApiError,
    );
    await expect(getStatus(http, CLAVE, { consecutivoReceptor: "1" })).rejects.toThrow(
      ValidationError,
    );
  });

  it("reconcileByClave finds an MR only by its composite clave", async () => {
    const get = vi.fn();
    const { client: http } = client(get);
    get.mockImplementation(() => ok({ clave: KEY, "ind-estado": HaciendaStatus.ACEPTADO }));
    const found = await reconcileByClave(http, CLAVE, { consecutivoReceptor: CONSECUTIVE });
    expect(found.kind).toBe("found");
    expect(get).toHaveBeenLastCalledWith(`/recepcion/${KEY}`, {});

    for (const clave of [CLAVE, `${CLAVE}-${OTHER_CONSECUTIVE}`]) {
      get.mockImplementation(() => ok({ clave, "ind-estado": HaciendaStatus.ACEPTADO }));
      const result = await reconcileByClave(http, CLAVE, { consecutivoReceptor: CONSECUTIVE });
      expect(result.kind).toBe("unknown");
    }

    get.mockRejectedValue(new ApiError("Not found", 404));
    const missing = await reconcileByClave(http, CLAVE, { consecutivoReceptor: CONSECUTIVE });
    expect(missing).toMatchObject({ kind: "not_found", conclusive: false });
  });

  it("classifies the sandbox 400 cause against the composite key", async () => {
    const get = vi.fn();
    const { client: http } = client(get);
    const notReceived = (named: string) =>
      new ApiError("Bad request", 400, undefined, undefined, {
        errorCause: `El comprobante ${named} no ha sido recibido.`,
      });
    for (const [named, kind] of [
      [KEY, "not_found"],
      [CLAVE, "not_found"],
      [`${CLAVE}-${OTHER_CONSECUTIVE}`, "unknown"],
    ] as const) {
      get.mockRejectedValue(notReceived(named));
      const result = await reconcileByClave(http, CLAVE, { consecutivoReceptor: CONSECUTIVE });
      expect(result.kind, named).toBe(kind);
    }
    // An FE query is not answered by a cause naming a composite key.
    get.mockRejectedValue(notReceived(KEY));
    expect((await reconcileByClave(http, CLAVE)).kind).toBe("unknown");
  });
});

describe("MR submitAndWait", () => {
  it("polls the composite key and returns its acceptance", async () => {
    const get = vi
      .fn()
      .mockRejectedValueOnce(new ApiError("Not found", 404))
      .mockImplementation(() => ok({ clave: KEY, "ind-estado": HaciendaStatus.ACEPTADO }));
    const { client: http, post } = client(get);
    const result = await submitAndWait(http, mrRequest(), { pollIntervalMs: 1, timeoutMs: 5000 });
    expect(result).toMatchObject({ accepted: true, clave: KEY, submissionStatus: 202 });
    expect(post).toHaveBeenCalledTimes(1);
    expect(get.mock.calls.every(([path]) => path === `/recepcion/${KEY}`)).toBe(true);
  });

  it("never accepts the original document's status as the MR outcome", async () => {
    const get = vi
      .fn()
      .mockImplementation(() => ok({ clave: CLAVE, "ind-estado": HaciendaStatus.ACEPTADO }));
    const { client: http, post } = client(get);
    await expect(
      submitAndWait(http, mrRequest(), { pollIntervalMs: 1, timeoutMs: 5000 }),
    ).rejects.toThrow(/recipient message key/);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("after a 400 POST queries only the composite and never re-POSTs", async () => {
    const rejected = new ApiError("Bad request", 400);
    const post = vi.fn().mockRejectedValue(rejected);
    // The original FE is accepted, but that says nothing about the MR.
    const get = vi
      .fn()
      .mockImplementation(() => ok({ clave: CLAVE, "ind-estado": HaciendaStatus.ACEPTADO }));
    const { client: http } = client(get, post);
    await expect(
      submitAndWait(http, mrRequest(), { pollIntervalMs: 1, timeoutMs: 5000 }),
    ).rejects.toBe(rejected);
    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0]?.[0]).toBe(`/recepcion/${KEY}`);
    expect(post).toHaveBeenCalledTimes(1);

    // A composite already accepted is reported as accepted, still without a re-POST.
    get.mockImplementation(() => ok({ clave: KEY, "ind-estado": HaciendaStatus.ACEPTADO }));
    const result = await submitAndWait(http, mrRequest(), { pollIntervalMs: 1, timeoutMs: 5000 });
    expect(result).toMatchObject({ accepted: true, clave: KEY, submissionStatus: 400 });
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("refuses persistent delivery for an MR before persisting or POSTing", async () => {
    const dir = await mkdtemp(join(tmpdir(), "mr-store-"));
    try {
      const store = new FileDocumentStore({ baseDir: dir });
      const { client: http, post } = client(vi.fn());
      for (const options of [{ persist: true, store }, { store }, { resumePending: true, store }])
        await expect(submitAndWait(http, mrRequest(), options)).rejects.toThrow(
          /does not support MensajeReceptor/,
        );
      expect(await store.get(CLAVE)).toBeNull();
      expect(post).not.toHaveBeenCalled();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
