import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
/**
 * Tests for the MCP server setup and tool/resource registration.
 *
 * Uses the MCP Client + in-memory transport to exercise the full
 * MCP protocol flow (initialize, list tools, list resources, call tools, read resources).
 */

import { describe, it, expect, beforeAll, afterAll, vi, beforeEach } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";

import { getNextSequence } from "@dojocoding/hacienda-sdk";
import { createServer } from "./server.js";
import { createLinkedTransports } from "./testing/in-memory-transport.js";

// Use vi.hoisted so mocks are available when vi.mock factories run
const {
  mockGetConfigDir,
  mockGetStatus,
  mockListComprobantes,
  mockGetComprobante,
  mockLookupTaxpayer,
  mockCreateMcpApiClient,
} = vi.hoisted(() => ({
  mockGetConfigDir: vi.fn(),
  mockGetStatus: vi.fn(),
  mockListComprobantes: vi.fn(),
  mockGetComprobante: vi.fn(),
  mockLookupTaxpayer: vi.fn(),
  mockCreateMcpApiClient: vi.fn(),
}));

vi.mock("@dojocoding/hacienda-sdk", async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown>;
  return {
    ...actual,
    getConfigDir: mockGetConfigDir,
    lookupTaxpayer: mockLookupTaxpayer,
    getNextSequence: vi.fn().mockResolvedValue(1),
    getStatus: mockGetStatus,
    listComprobantes: mockListComprobantes,
    getComprobante: mockGetComprobante,
  };
});

vi.mock("./tools/api-client.js", () => ({
  createMcpApiClient: (...args: unknown[]) => mockCreateMcpApiClient(...args),
  clearClientCache: vi.fn(),
}));

/**
 * Helper: extract text content from the first content block of a tool result.
 */
function getTextContent(content: { type: string; text?: string }[]): string {
  const first = content[0];
  expect(first).toBeDefined();
  expect(first?.type).toBe("text");
  return (first as { type: string; text: string }).text;
}

/**
 * Helper: read a resource and parse its JSON text content.
 */
async function readJsonResource(client: Client, uri: string): Promise<unknown> {
  const result = await client.readResource({ uri });
  expect(result.contents).toHaveLength(1);
  const content = result.contents[0];
  expect(content).toBeDefined();
  expect(content?.mimeType).toBe("application/json");
  if (!content || !("text" in content)) throw new Error(`Expected a text resource for ${uri}`);
  return JSON.parse(content.text);
}

describe("MCP Server", () => {
  let client: Client;

  beforeAll(async () => {
    const server = createServer();
    const [clientTransport, serverTransport] = createLinkedTransports();

    client = new Client({ name: "test-client", version: "1.0.0" });

    await server.connect(serverTransport);
    await client.connect(clientTransport);
  });

  afterAll(async () => {
    await client.close();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  // -------------------------------------------------------------------------
  // Server initialization
  // -------------------------------------------------------------------------

  describe("initialization", () => {
    it("should create a server via createServer()", () => {
      const server = createServer();
      expect(server).toBeDefined();
      expect(server.server).toBeDefined();
    });
  });

  // -------------------------------------------------------------------------
  // Tools listing
  // -------------------------------------------------------------------------

  describe("tools", () => {
    it("should list all registered tools", async () => {
      const { tools } = await client.listTools();
      const toolNames = tools.map((t) => t.name);

      expect(toolNames).toContain("create_invoice");
      expect(toolNames).toContain("create_invoice_exact");
      const createInvoice = tools.find((tool) => tool.name === "create_invoice");
      expect(createInvoice?.inputSchema.required).toContain("proveedorSistemas");
      const inputProperties = createInvoice?.inputSchema?.properties as
        | Record<string, { description?: string }>
        | undefined;
      const provider = inputProperties?.proveedorSistemas;
      // The Anexo asks for the software provider's ID, which may be an
      // alphanumeric cédula jurídica; the text must not say "number" only.
      expect(provider?.description).toMatch(/invoicing-system provider/);
      expect(provider?.description).toMatch(/letters or digits/);
      expect(provider?.description).toMatch(/self-developed or custom-built/);
      expect(toolNames).toContain("check_status");
      expect(toolNames).toContain("list_documents");
      expect(toolNames).toContain("get_document");
      expect(toolNames).toContain("lookup_taxpayer");
      expect(toolNames).toContain("draft_invoice");
      expect(tools.length).toBe(7);
    });

    it("should have descriptions for all tools", async () => {
      const { tools } = await client.listTools();
      for (const tool of tools) {
        expect(tool.description).toBeDefined();
        expect(String(tool.description ?? "").length).toBeGreaterThan(10);
      }
    });

    it("should have input schemas for all tools", async () => {
      const { tools } = await client.listTools();
      for (const tool of tools) {
        expect(tool.inputSchema).toBeDefined();
        expect(tool.inputSchema.type).toBe("object");
      }
    });
  });

  // -------------------------------------------------------------------------
  // Resources listing
  // -------------------------------------------------------------------------

  describe("resources", () => {
    it("should list all registered resources", async () => {
      const { resources } = await client.listResources();
      const uris = resources.map((r) => r.uri);

      expect(uris).toContain("hacienda://schemas/factura");
      expect(uris).toContain("hacienda://schemas/factura-exact");
      expect(uris).toContain("hacienda://reference/document-types");
      expect(uris).toContain("hacienda://reference/tax-codes");
      expect(uris).toContain("hacienda://reference/id-types");
      expect(uris).toContain("hacienda://reference/family-support");
      expect(resources.length).toBe(6);
    });

    it("should have descriptions for all resources", async () => {
      const { resources } = await client.listResources();
      for (const resource of resources) {
        expect(resource.description).toBeDefined();
        expect(String(resource.description ?? "").length).toBeGreaterThan(10);
      }
    });
  });

  // -------------------------------------------------------------------------
  // Tool: create_invoice_exact
  // -------------------------------------------------------------------------

  describe("create_invoice_exact", () => {
    const exactArgs = {
      proveedorSistemas: "3101234567",
      codigoActividadEmisor: "620100",
      emisor: {
        nombre: "Empresa Exacta S.A.",
        identificacion: { tipo: "02", numero: "3101234567" },
        ubicacion: { provincia: "1", canton: "01", distrito: "01", otrasSenas: "Test address" },
        correoElectronico: "exact@empresa.com",
      },
      receptor: {
        nombre: "Cliente Exacto S.R.L.",
        identificacion: { tipo: "02", numero: "3109876543" },
        correoElectronico: "exact@cliente.com",
      },
      lineItems: [
        {
          codigoCabys: "4321000000000",
          cantidad: "1",
          unidadMedida: "Sp",
          detalle: "Servicio exacto",
          precioUnitario: "100000",
          esServicio: true,
          impuesto: [{ codigo: "01", codigoTarifaIVA: "08", tarifa: "13" }],
        },
      ],
    };

    it("creates exact XML with five-decimal amounts", async () => {
      const result = await client.callTool({
        name: "create_invoice_exact",
        arguments: exactArgs,
      });
      expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
      const text = (result.content as { text: string }[])[0]?.text ?? "";
      expect(text).toContain("Factura Electronica (exact) created successfully");
      expect(text).toContain("<MontoTotal>100000.00000</MontoTotal>");
      expect(text).toContain("<TotalComprobante>113000.00000</TotalComprobante>");
    });

    it("rejects a monetary JSON number before calculation", async () => {
      const result = await client.callTool({
        name: "create_invoice_exact",
        arguments: {
          ...exactArgs,
          lineItems: [{ ...exactArgs.lineItems[0], precioUnitario: 100000 }],
        },
      });
      expect(result.isError).toBe(true);
      const text = (result.content as { text: string }[])[0]?.text ?? "";
      expect(text).toMatch(/expected string|invalid|number/i);
    });

    it("rejects an unknown top-level key instead of stripping it", async () => {
      const result = await client.callTool({
        name: "create_invoice_exact",
        arguments: { ...exactArgs, totalComprobante: "1" },
      });
      expect(result.isError).toBe(true);
      const text = (result.content as { text: string }[])[0]?.text ?? "";
      expect(text).toMatch(/unrecognized|totalComprobante/i);
    });
  });

  // -------------------------------------------------------------------------
  // Tool: create_invoice
  // -------------------------------------------------------------------------

  describe("create_invoice", () => {
    it.each([
      { codigo: "02", monto: 100 },
      {
        codigo: "04",
        datosImpuestoEspecifico: {
          cantidadUnidadMedida: 333.33,
          porcentaje: 12.34,
          proporcion: 41.13292,
          impuestoUnidad: 1,
        },
      },
    ])("supports updated identity, special phones and tax $codigo through MCP", async (tax) => {
      const result = await client.callTool({
        name: "create_invoice",
        arguments: {
          proveedorSistemas: "3101234567",
          codigoActividadEmisor: "620100",
          emisor: {
            nombre: "Empresa de Prueba",
            identificacion: { tipo: "02", numero: "310ABC1234" },
            correoElectronico: "test@empresa.com",
            ubicacion: { provincia: "1", canton: "01", distrito: "01", otrasSenas: "Test address" },
            telefono: { codigoPais: "506", numTelefono: "911" },
          },
          receptor: {
            nombre: "Cliente de Prueba",
            identificacion: { tipo: "02", numero: "310DEF5678" },
          },
          lineItems: [
            {
              codigoCabys: "2111100000000",
              cantidad: 2,
              unidadMedida: "Unid",
              detalle: "Producto",
              precioUnitario: 1000,
              impuesto: [tax, { codigo: "01", codigoTarifaIVA: "08", tarifa: 13 }],
            },
          ],
        },
      });
      expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
      const text = (result.content as { text: string }[])[0]?.text ?? "";
      expect(text).toContain("Factura Electronica created successfully");
      expect(text).toContain("00310ABC1234");
      expect(text).toContain("<Numero>310DEF5678</Numero>");
      expect(text).toContain("<NumTelefono>911</NumTelefono>");
      if (tax.codigo === "04") expect(text).toContain("<Proporcion>41.13292</Proporcion>");
      else expect(text).toContain("<BaseImponible>2100</BaseImponible>");
    });

    it.each([
      ["an alphanumeric cédula jurídica", "310ABC1234", false],
      ["a 20-character identification", "12345678901234567890", false],
      ["a separator", "3101-234567", true],
      ["a too-short value", "31012345", true],
    ])("proveedorSistemas with %s (%s) is rejected=%s", async (_label, value, rejected) => {
      const result = await client.callTool({
        name: "create_invoice",
        arguments: {
          proveedorSistemas: value,
          codigoActividadEmisor: "620100",
          emisor: {
            nombre: "Empresa de Prueba",
            identificacion: { tipo: "02", numero: "3101234567" },
            correoElectronico: "test@empresa.com",
            ubicacion: { provincia: "1", canton: "01", distrito: "01", otrasSenas: "Test address" },
          },
          receptor: {
            nombre: "Cliente de Prueba",
            identificacion: { tipo: "02", numero: "3109876543" },
          },
          lineItems: [
            {
              codigoCabys: "2111100000000",
              cantidad: 1,
              unidadMedida: "Unid",
              detalle: "Producto",
              precioUnitario: 1000,
              impuesto: [{ codigo: "01", codigoTarifaIVA: "08", tarifa: 13 }],
            },
          ],
        },
      });
      const text = (result.content as { text: string }[])[0]?.text ?? "";
      if (rejected) {
        expect(result.isError).toBe(true);
        expect(text).toMatch(/proveedorSistemas/);
      } else {
        expect(result.isError, text).not.toBe(true);
        expect(text).toContain(`<ProveedorSistemas>${value}</ProveedorSistemas>`);
      }
    });

    it("rejects invalid line items before allocating a sequence", async () => {
      const result = await client.callTool({
        name: "create_invoice",
        arguments: {
          proveedorSistemas: "3101234567",
          codigoActividadEmisor: "620100",
          emisor: {
            nombre: "Test Company",
            identificacion: { tipo: "02", numero: "3101234567" },
            ubicacion: { provincia: "1", canton: "01", distrito: "01", otrasSenas: "Test address" },
            correoElectronico: "test@example.com",
          },
          receptor: { nombre: "Test Client", identificacion: { tipo: "02", numero: "3109876543" } },
          lineItems: [
            {
              codigoCabys: "invalid",
              cantidad: 1,
              unidadMedida: "Unid",
              detalle: "Test item",
              precioUnitario: 100,
            },
          ],
        },
      });
      expect(result.isError).toBe(true);
      expect(getNextSequence).not.toHaveBeenCalled();
    });
    it("should create an invoice and return XML", async () => {
      const result = await client.callTool({
        name: "create_invoice",
        arguments: {
          emisor: {
            nombre: "Empresa de Prueba S.A.",
            identificacion: {
              tipo: "02",
              numero: "3101234567",
            },
            ubicacion: {
              provincia: "1",
              canton: "01",
              distrito: "01",
              otrasSenas: "Sin otras senas",
            },
            correoElectronico: "test@empresa.com",
          },
          receptor: {
            nombre: "Cliente de Prueba",
            identificacion: {
              tipo: "01",
              numero: "101230456",
            },
          },
          proveedorSistemas: "3101234567",
          codigoActividadEmisor: "620100",
          lineItems: [
            {
              codigoCabys: "8310100000000",
              cantidad: 1,
              unidadMedida: "Sp",
              detalle: "Servicio de consultoria",
              precioUnitario: 100000,
              esServicio: true,
              impuesto: [
                {
                  codigo: "01",
                  codigoTarifaIVA: "08",
                  tarifa: 13,
                },
              ],
            },
          ],
        },
      });

      expect(result.isError).toBeFalsy();
      expect(result.content).toHaveLength(1);

      const text = getTextContent(result.content as { type: string; text: string }[]);
      expect(text).toContain("Factura Electronica created successfully");
      expect(text).toContain("Clave:");
      expect(text).toContain("Consecutivo:");
      expect(text).toContain("Total: 113000");
      expect(text).toContain("Tax: 13000");
      expect(text).toContain("<?xml");
      expect(text).toContain("FacturaElectronica");
    });

    it("should create an invoice with a single exempt line item (no tax)", async () => {
      const result = await client.callTool({
        name: "create_invoice",
        arguments: {
          emisor: {
            nombre: "Exenta S.A.",
            identificacion: { tipo: "02", numero: "3109876543" },
            ubicacion: {
              provincia: "1",
              canton: "01",
              distrito: "01",
              otrasSenas: "Sin otras senas",
            },
            correoElectronico: "exenta@empresa.com",
          },
          receptor: {
            nombre: "Cliente Exento",
            identificacion: { tipo: "02", numero: "3109876543" },
          },
          proveedorSistemas: "3101234567",
          codigoActividadEmisor: "620100",
          lineItems: [
            {
              codigoCabys: "8310100000000",
              cantidad: 2,
              unidadMedida: "Unid",
              detalle: "Producto exento de impuesto",
              precioUnitario: 5000,
            },
          ],
        },
      });

      expect(result.isError).toBeFalsy();
      const text = getTextContent(result.content as { type: string; text: string }[]);
      expect(text).toContain("Clave:");
      expect(text).toContain("<?xml");
      expect(text).toContain("Exenta S.A.");
      expect(text).toContain("Tax: 0");
      expect(text).toContain("Total: 10000");
    });

    describe("roundingMode", () => {
      const exactHalfArgs = {
        emisor: {
          nombre: "Redondeo S.A.",
          identificacion: { tipo: "02", numero: "3101234567" },
          ubicacion: { provincia: "1", canton: "01", distrito: "01", otrasSenas: "Test address" },
          correoElectronico: "redondeo@empresa.com",
        },
        receptor: {
          nombre: "Cliente Redondeo",
          identificacion: { tipo: "02", numero: "3109876543" },
        },
        proveedorSistemas: "3101234567",
        codigoActividadEmisor: "620100",
        lineItems: [
          {
            codigoCabys: "2111100000000",
            cantidad: 0.999,
            unidadMedida: "Kg",
            detalle: "Producto fraccionado",
            precioUnitario: 1802.455,
            impuesto: [{ codigo: "01", codigoTarifaIVA: "08", tarifa: 13 }],
          },
        ],
      };

      it.each([
        // [roundingMode argument, MontoTotal, TotalComprobante]
        [undefined, "1800.65254", "2034.73737"],
        ["legacy-tofixed", "1800.65254", "2034.73737"],
        ["half-up", "1800.65255", "2034.73738"],
      ])("roundingMode %s pins the exact-half bytes", async (roundingMode, monto, total) => {
        const result = await client.callTool({
          name: "create_invoice",
          arguments: { ...exactHalfArgs, ...(roundingMode ? { roundingMode } : {}) },
        });
        expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
        const text = getTextContent(result.content as { type: string; text: string }[]);
        expect(text).toContain(`<MontoTotal>${monto}</MontoTotal>`);
        expect(text).toContain(`<TotalComprobante>${total}</TotalComprobante>`);
        expect(text).toContain(`Total: ${total}`);
      });

      // IVA 08: Monto = factor × subtotal (Anexos v4.4, p. 42) in both modes:
      // 80074.1975 × 0.13 = 10409.645675, an exact sixth-decimal half.
      it.each([
        ["legacy-tofixed", "10409.64567"],
        ["half-up", "10409.64568"],
      ])("computes IVA 08 from factorCalculoIVA (%s)", async (roundingMode, monto) => {
        const result = await client.callTool({
          name: "create_invoice",
          arguments: {
            ...exactHalfArgs,
            roundingMode,
            lineItems: [
              {
                codigoCabys: "2111100000000",
                cantidad: 1,
                unidadMedida: "Unid",
                detalle: "Vehiculo usado",
                precioUnitario: 80074.1975,
                impuesto: [{ codigo: "08", factorCalculoIVA: 0.13 }],
              },
            ],
          },
        });
        expect(result.isError, JSON.stringify(result.content)).not.toBe(true);
        const text = getTextContent(result.content as { type: string; text: string }[]);
        expect(text).toContain("<FactorCalculoIVA>0.13</FactorCalculoIVA>");
        expect(text).toContain(`<Monto>${monto}</Monto>`);
      });

      it("rejects IVA 08 without factorCalculoIVA", async () => {
        const result = await client.callTool({
          name: "create_invoice",
          arguments: {
            ...exactHalfArgs,
            lineItems: [
              {
                codigoCabys: "2111100000000",
                cantidad: 1,
                unidadMedida: "Unid",
                detalle: "Vehiculo usado",
                precioUnitario: 1000,
                impuesto: [{ codigo: "08", codigoTarifaIVA: "08", tarifa: 13 }],
              },
            ],
          },
        });
        expect(result.isError).toBe(true);
        expect(JSON.stringify(result.content)).toContain("requires factorCalculoIVA");
      });

      it("rejects an unknown roundingMode", async () => {
        const result = await client.callTool({
          name: "create_invoice",
          arguments: { ...exactHalfArgs, roundingMode: "half-even" },
        });
        expect(result.isError).toBe(true);
      });

      it("advertises roundingMode with the legacy default", async () => {
        const { tools } = await client.listTools();
        const createInvoice = tools.find((tool) => tool.name === "create_invoice");
        const inputProperties = createInvoice?.inputSchema?.properties as
          | Record<string, { enum?: string[] }>
          | undefined;
        const property = inputProperties?.roundingMode;
        expect(property?.enum).toEqual(["legacy-tofixed", "half-up"]);
        expect(createInvoice?.inputSchema.required ?? []).not.toContain("roundingMode");
      });
    });

    it("should create an invoice with IVA 13% and TotalImpuesto > 0", async () => {
      const result = await client.callTool({
        name: "create_invoice",
        arguments: {
          emisor: {
            nombre: "Gravada S.A.",
            identificacion: { tipo: "02", numero: "3101234567" },
            ubicacion: {
              provincia: "1",
              canton: "01",
              distrito: "01",
              otrasSenas: "Sin otras senas",
            },
            correoElectronico: "gravada@empresa.com",
          },
          receptor: {
            nombre: "Cliente Gravado",
            identificacion: { tipo: "02", numero: "3109876543" },
          },
          proveedorSistemas: "3101234567",
          codigoActividadEmisor: "620100",
          lineItems: [
            {
              codigoCabys: "8310100000000",
              cantidad: 1,
              unidadMedida: "Sp",
              detalle: "Servicio gravado",
              precioUnitario: 10000,
              esServicio: true,
              impuesto: [{ codigo: "01", codigoTarifaIVA: "08", tarifa: 13 }],
            },
          ],
        },
      });

      expect(result.isError).toBeFalsy();
      const text = getTextContent(result.content as { type: string; text: string }[]);
      expect(text).toContain("Tax: 1300");
      expect(text).toContain("Total: 11300");
      expect(text).toContain("<TotalImpuesto>1300</TotalImpuesto>");
    });

    it("should return error when emisor is missing", async () => {
      const result = await client.callTool({
        name: "create_invoice",
        arguments: {
          receptor: { nombre: "Cliente", identificacion: { tipo: "02", numero: "3109876543" } },
          proveedorSistemas: "3101234567",
          codigoActividadEmisor: "620100",
          lineItems: [
            {
              codigoCabys: "8310100000000",
              cantidad: 1,
              unidadMedida: "Unid",
              detalle: "Item",
              precioUnitario: 1000,
            },
          ],
        },
      });

      expect(result.isError).toBe(true);
      const text = getTextContent(result.content as { type: string; text: string }[]);
      expect(text.toLowerCase()).toContain("error");
    });

    it("should create an invoice with multiple line items", async () => {
      const result = await client.callTool({
        name: "create_invoice",
        arguments: {
          emisor: {
            nombre: "Multi S.A.",
            identificacion: { tipo: "02", numero: "3101234567" },
            ubicacion: {
              provincia: "1",
              canton: "01",
              distrito: "01",
              otrasSenas: "Sin otras senas",
            },
            correoElectronico: "multi@empresa.com",
          },
          receptor: {
            nombre: "Cliente Multi",
            identificacion: { tipo: "02", numero: "3109876543" },
          },
          proveedorSistemas: "3101234567",
          codigoActividadEmisor: "620100",
          lineItems: [
            {
              codigoCabys: "8310100000000",
              cantidad: 1,
              unidadMedida: "Sp",
              detalle: "Consultoria estrategica",
              precioUnitario: 50000,
              esServicio: true,
            },
            {
              codigoCabys: "4321000000000",
              cantidad: 3,
              unidadMedida: "Unid",
              detalle: "Licencia de software",
              precioUnitario: 20000,
            },
          ],
        },
      });

      expect(result.isError).toBeFalsy();
      const text = getTextContent(result.content as { type: string; text: string }[]);
      expect(text).toContain("Consultoria estrategica");
      expect(text).toContain("Licencia de software");
      expect(text).toContain("Total: 110000");
    });

    it("should create an invoice with a discount on a line item", async () => {
      const result = await client.callTool({
        name: "create_invoice",
        arguments: {
          emisor: {
            nombre: "Descuento S.A.",
            identificacion: { tipo: "02", numero: "3101234567" },
            ubicacion: {
              provincia: "1",
              canton: "01",
              distrito: "01",
              otrasSenas: "Sin otras senas",
            },
            correoElectronico: "desc@empresa.com",
          },
          receptor: {
            nombre: "Cliente Descuento",
            identificacion: { tipo: "02", numero: "3109876543" },
          },
          proveedorSistemas: "3101234567",
          codigoActividadEmisor: "620100",
          lineItems: [
            {
              codigoCabys: "8310100000000",
              cantidad: 1,
              unidadMedida: "Unid",
              detalle: "Producto con descuento",
              precioUnitario: 100000,
              descuento: [
                {
                  montoDescuento: 10000,
                  naturalezaDescuento: "Descuento por volumen",
                },
              ],
            },
          ],
        },
      });

      expect(result.isError).toBeFalsy();
      const text = getTextContent(result.content as { type: string; text: string }[]);
      expect(text).toContain("Descuento por volumen");
      expect(text).toContain("<MontoDescuento>10000</MontoDescuento>");
      expect(text).toContain("Total: 90000");
      expect(text).toContain("<TotalDescuentos>10000</TotalDescuentos>");
    });

    it("should return error for missing required fields", async () => {
      const result = await client.callTool({
        name: "create_invoice",
        arguments: {
          emisor: {
            nombre: "Test",
            identificacion: { tipo: "02", numero: "3101234567" },
            ubicacion: {
              provincia: "1",
              canton: "01",
              distrito: "01",
              otrasSenas: "Sin otras senas",
            },
            correoElectronico: "test@test.com",
          },
          receptor: { nombre: "Receiver", identificacion: { tipo: "02", numero: "3109876543" } },
          proveedorSistemas: "3101234567",
          codigoActividadEmisor: "620100",
          lineItems: [],
        },
      });

      expect(result.isError).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // Tool: check_status
  // -------------------------------------------------------------------------

  describe("check_status", () => {
    it("should return error when no profile is configured", async () => {
      mockCreateMcpApiClient.mockRejectedValueOnce(
        new Error("No profile configured. Run `hacienda auth login` first."),
      );

      const clave = "50601012500310123456700100001010000000001100000001";
      const result = await client.callTool({
        name: "check_status",
        arguments: { clave },
      });

      expect(result.isError).toBe(true);
      const text = getTextContent(result.content as { type: string; text: string }[]);
      expect(text).toContain("Error checking status");
    });

    it("should return status for a valid document", async () => {
      const fakeHttpClient = {};
      mockCreateMcpApiClient.mockResolvedValueOnce(fakeHttpClient);
      mockGetStatus.mockResolvedValueOnce({
        clave: "50601012500310123456700100001010000000001100000001",
        status: "aceptado",
        date: "2025-01-12T10:00:00Z",
        responseXml: undefined,
        raw: {},
      });

      const result = await client.callTool({
        name: "check_status",
        arguments: { clave: "50601012500310123456700100001010000000001100000001" },
      });

      expect(result.isError).toBeFalsy();
      const text = getTextContent(result.content as { type: string; text: string }[]);
      expect(text).toContain("Document Status");
      expect(text).toContain("Status: aceptado");
      expect(text).toContain("Response Date: 2025-01-12T10:00:00Z");
      expect(mockGetStatus).toHaveBeenCalledWith(
        fakeHttpClient,
        "50601012500310123456700100001010000000001100000001",
      );
    });

    it("should return error for invalid clave", async () => {
      const result = await client.callTool({
        name: "check_status",
        arguments: { clave: "12345" },
      });

      expect(result.isError).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // Tool: list_documents
  // -------------------------------------------------------------------------

  describe("list_documents", () => {
    it("should return error when no profile is configured", async () => {
      mockCreateMcpApiClient.mockRejectedValueOnce(
        new Error("No profile configured. Run `hacienda auth login` first."),
      );

      const result = await client.callTool({
        name: "list_documents",
        arguments: { limit: 5 },
      });

      expect(result.isError).toBe(true);
      const text = getTextContent(result.content as { type: string; text: string }[]);
      expect(text).toContain("Error listing documents");
    });

    it("should return a list of documents", async () => {
      const fakeHttpClient = {};
      mockCreateMcpApiClient.mockResolvedValueOnce(fakeHttpClient);
      mockListComprobantes.mockResolvedValueOnce({
        limit: 10,
        pagination: { httpStatus: 206, acceptRange: "resource 50", contentRange: "0-10/100" },
        offset: 0,
        comprobantes: [
          {
            clave: "50601012500310123456700100001010000000001100000001",
            fecha: "2025-01-12",
            emisor: { tipoIdentificacion: "02", numeroIdentificacion: "3101234567" },
          },
          {
            clave: "50601012500310123456700100001010000000002100000002",
            fecha: "2025-01-13",
            emisor: { tipoIdentificacion: "02", numeroIdentificacion: "3101234567" },
          },
        ],
      });

      const result = await client.callTool({
        name: "list_documents",
        arguments: { limit: 10 },
      });

      expect(result.isError).toBeFalsy();
      const text = getTextContent(result.content as { type: string; text: string }[]);
      expect(JSON.parse(text).kind).toBe("observed-history-page");
      expect(JSON.parse(text).pagination.contentRange).toBe("0-10/100");
      expect(text).not.toMatch(/Total:|Status:|complete-history/);
      expect(text).toContain("3101234567");
    });

    it("rejects unknown/date/unsupported filters before auth and forwards both combined IDs and cancellation", async () => {
      for (const invalid of [
        { fechaDesde: "2025-01-01" },
        { emisorIdentificacion: "3101234567" },
        { emisor: "05foreign-id" },
        { limit: 51 },
      ]) {
        const result = await client.callTool({ name: "list_documents", arguments: invalid });
        expect(result.isError).toBe(true);
      }
      expect(mockCreateMcpApiClient).not.toHaveBeenCalled();
      expect(mockListComprobantes).not.toHaveBeenCalled();
      mockCreateMcpApiClient.mockResolvedValueOnce({});
      mockListComprobantes.mockResolvedValueOnce({
        comprobantes: [],
        offset: 0,
        limit: 10,
        pagination: { httpStatus: 200, acceptRange: null, contentRange: null },
      });
      await client.callTool({
        name: "list_documents",
        arguments: { limit: 10, emisor: "02003101234567", receptor: "01123456789" },
      });
      expect(mockListComprobantes).toHaveBeenCalledWith(
        {},
        { offset: 0, limit: 10, emisor: "02003101234567", receptor: "01123456789" },
        { signal: expect.any(AbortSignal) },
      );
    });

    it("should show message when no documents match", async () => {
      const fakeHttpClient = {};
      mockCreateMcpApiClient.mockResolvedValueOnce(fakeHttpClient);
      mockListComprobantes.mockResolvedValueOnce({
        limit: 10,
        pagination: { httpStatus: 200, acceptRange: null, contentRange: null },
        offset: 0,
        comprobantes: [],
      });

      const result = await client.callTool({
        name: "list_documents",
        arguments: { limit: 10 },
      });

      expect(result.isError).toBeFalsy();
      const text = getTextContent(result.content as { type: string; text: string }[]);
      expect(JSON.parse(text).comprobantes).toEqual([]);
      expect(JSON.parse(text).coverage).toBe("not-established");
    });
  });

  // -------------------------------------------------------------------------
  // Tool: get_document
  // -------------------------------------------------------------------------

  describe("get_document", () => {
    it("should return error when no profile is configured", async () => {
      mockCreateMcpApiClient.mockRejectedValueOnce(
        new Error("No profile configured. Run `hacienda auth login` first."),
      );

      const clave = "50601012500310123456700100001010000000001100000001";
      const result = await client.callTool({
        name: "get_document",
        arguments: { clave },
      });

      expect(result.isError).toBe(true);
      const text = getTextContent(result.content as { type: string; text: string }[]);
      expect(text).toContain("Error getting document");
    });

    it("should return full document details", async () => {
      const fakeHttpClient = {};
      mockCreateMcpApiClient.mockResolvedValueOnce(fakeHttpClient);

      const sampleXml = "<FacturaElectronica>test</FacturaElectronica>";
      const xmlBase64 = Buffer.from(sampleXml).toString("base64");

      mockGetComprobante.mockResolvedValueOnce({
        clave: "50601012500310123456700100001010000000001100000001",
        fecha: "2025-01-12",
        estado: "aceptado",
        emisor: { tipoIdentificacion: "02", numeroIdentificacion: "3101234567" },
        receptor: { tipoIdentificacion: "01", numeroIdentificacion: "101230456" },
        comprobanteXml: xmlBase64,
        fechaRespuesta: "2025-01-12T10:05:00Z",
      });

      const result = await client.callTool({
        name: "get_document",
        arguments: { clave: "50601012500310123456700100001010000000001100000001" },
      });

      expect(result.isError).toBeFalsy();
      const text = getTextContent(result.content as { type: string; text: string }[]);
      expect(text).toContain("Document Metadata");
      expect(text).toContain("Metadata only");
      expect(text).not.toContain("Status: aceptado");
      expect(text).toContain("Emisor: 02 3101234567");
      expect(text).toContain("Receptor: 01 101230456");
      expect(text).not.toContain("FacturaElectronica");
      expect(text).not.toContain("Response Date:");
    });
  });

  // -------------------------------------------------------------------------
  // Tool: lookup_taxpayer
  // -------------------------------------------------------------------------

  describe("lookup_taxpayer", () => {
    it("should return taxpayer info from the API", async () => {
      mockLookupTaxpayer.mockResolvedValueOnce({
        nombre: "EMPRESA DE PRUEBA S.A.",
        tipoIdentificacion: "02",
        actividades: [
          {
            codigo: "620100",
            descripcion: "Actividades de programación informática",
            estado: "Activo",
          },
        ],
      });

      const result = await client.callTool({
        name: "lookup_taxpayer",
        arguments: { identificacion: "3101234567" },
      });

      expect(result.isError).toBeFalsy();
      const text = getTextContent(result.content as { type: string; text: string }[]);
      expect(text).toContain("Taxpayer Information");
      expect(text).toContain("EMPRESA DE PRUEBA S.A.");
      expect(text).toContain("3101234567");
      expect(text).toContain("620100");
      expect(text).toContain("programación informática");
    });

    it("should return error when API call fails", async () => {
      mockLookupTaxpayer.mockRejectedValueOnce(new Error("Network error"));

      const result = await client.callTool({
        name: "lookup_taxpayer",
        arguments: { identificacion: "3101234567" },
      });

      expect(result.isError).toBe(true);
      const text = getTextContent(result.content as { type: string; text: string }[]);
      expect(text).toContain("Error looking up taxpayer");
      expect(text).toContain("Network error");
    });
  });

  // -------------------------------------------------------------------------
  // Tool: draft_invoice
  // -------------------------------------------------------------------------

  describe("draft_invoice", () => {
    it("should return a draft invoice template", async () => {
      const result = await client.callTool({
        name: "draft_invoice",
        arguments: {
          emisorNombre: "Mi Empresa S.A.",
          emisorIdNumero: "3101234567",
          emisorEmail: "info@miempresa.com",
          receptorNombre: "Cliente Test",
          amount: 50000,
        },
      });

      expect(result.isError).toBeFalsy();
      const text = getTextContent(result.content as { type: string; text: string }[]);
      expect(text).toContain("Invoice Draft Template");
      expect(text).toContain("Mi Empresa S.A.");
      expect(text).toContain("Cliente Test");
      expect(text).toContain("create_invoice");
      // Should contain JSON
      expect(text).toContain('"emisor"');
      expect(text).toContain('"receptor"');
      expect(text).toContain('"lineItems"');
    });
  });

  // -------------------------------------------------------------------------
  // Resource: factura schema
  // -------------------------------------------------------------------------

  describe("resource: factura-schema", () => {
    it("should return a JSON schema for Factura Electronica", async () => {
      const schema = (await readJsonResource(client, "hacienda://schemas/factura")) as Record<
        string,
        unknown
      >;

      expect(schema.title).toContain("Factura Electronica");
      expect(schema.properties).toBeDefined();
      const props = schema.properties as Record<string, unknown>;
      expect(props.emisor).toBeDefined();
      expect(props.receptor).toBeDefined();
      expect(props.lineItems).toBeDefined();
    });
  });

  // -------------------------------------------------------------------------
  // Resource: document-types
  // -------------------------------------------------------------------------

  describe("resource: document-types", () => {
    it("should return document type reference data", async () => {
      const data = (await readJsonResource(
        client,
        "hacienda://reference/document-types",
      )) as Record<string, unknown>;

      expect(data.documentTypes).toBeDefined();
      const docTypes = data.documentTypes as {
        code: string;
        name: string;
      }[];
      expect(docTypes.length).toBeGreaterThan(0);
      expect(data.saleConditions).toBeDefined();
      expect(data.paymentMethods).toBeDefined();

      // Check for Factura Electronica
      const factura = docTypes.find((dt) => dt.code === "01");
      expect(factura).toBeDefined();
      expect(factura?.name).toContain("Factura");
    });
  });

  // -------------------------------------------------------------------------
  // Resource: family-support
  // -------------------------------------------------------------------------

  describe("resource: family-support", () => {
    it("returns the SDK support matrix with REP refused and MR allowed", async () => {
      const data = (await readJsonResource(client, "hacienda://reference/family-support")) as {
        docsUrl: string;
        families: { family: string; submit: string }[];
      };
      expect(data.docsUrl).toMatch(/support-matrix\.md$/);
      const submit = Object.fromEntries(data.families.map((row) => [row.family, row.submit]));
      expect(submit).toMatchObject({
        REP: "refused",
        MR: "allowed",
        FEC: "allowed",
        NC: "allowed",
        ND: "allowed",
      });
    });
  });

  // -------------------------------------------------------------------------
  // Resource: tax-codes
  // -------------------------------------------------------------------------

  describe("resource: tax-codes", () => {
    it("should return tax code reference data", async () => {
      const data = (await readJsonResource(client, "hacienda://reference/tax-codes")) as Record<
        string,
        unknown
      >;

      expect(data.taxCodes).toBeDefined();
      expect(data.ivaRateCodes).toBeDefined();
      expect(data.exonerationTypes).toBeDefined();
      expect(data.commonUnitsOfMeasure).toBeDefined();

      // Check IVA code exists
      const taxCodes = data.taxCodes as {
        code: string;
        name: string;
      }[];
      const iva = taxCodes.find((tc) => tc.code === "01");
      expect(iva).toBeDefined();
      expect(iva?.name).toBe("IVA");

      // Check 13% rate exists
      const rateCodes = data.ivaRateCodes as {
        code: string;
        rate: number;
      }[];
      const rate13 = rateCodes.find((r) => r.code === "08");
      expect(rate13).toBeDefined();
      expect(rate13?.rate).toBe(13);
    });
  });

  // -------------------------------------------------------------------------
  // Resource: id-types
  // -------------------------------------------------------------------------

  describe("resource: id-types", () => {
    it("should return identification type reference data", async () => {
      const data = (await readJsonResource(client, "hacienda://reference/id-types")) as Record<
        string,
        unknown
      >;

      expect(data.identificationTypes).toBeDefined();
      const idTypes = data.identificationTypes as {
        code: string;
        name: string;
        lengths: number[];
      }[];
      expect(idTypes.length).toBe(4);

      // Check Cedula Fisica
      const fisica = idTypes.find((it) => it.code === "01");
      expect(fisica).toBeDefined();
      expect(fisica?.name).toContain("sica");
      expect(fisica?.lengths).toContain(9);
    });
  });
});

let sequenceTestDirectory: string;
beforeAll(async () => {
  sequenceTestDirectory = await mkdtemp(join(tmpdir(), "hacienda-mcp-scope-"));
  mockGetConfigDir.mockImplementation((dir?: string) => dir ?? sequenceTestDirectory);
});
afterAll(async () => {
  await rm(sequenceTestDirectory, { recursive: true, force: true });
});
