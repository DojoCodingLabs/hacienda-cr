/**
 * Tests for the shared catalog schemas in common.ts.
 */

import { ExonerationType, REP_SALE_CONDITIONS } from "../constants/index.js";
import { IvaRateCode, PaymentMethod, SaleCondition, TaxCode } from "../generated/index.js";
import {
  TaxCodeSchema,
  IvaRateCodeSchema,
  ExonerationTypeSchema,
  PaymentMethodSchema,
  SaleConditionSchema,
  CodigoActividadSchema,
} from "./common.js";

describe("Catalog schemas", () => {
  it("should accept exactly the full TaxCode catalog", () => {
    expect([...TaxCodeSchema.options].sort()).toEqual(Object.values(TaxCode).sort());
  });

  it("should accept exactly the full IvaRateCode catalog", () => {
    expect([...IvaRateCodeSchema.options].sort()).toEqual(Object.values(IvaRateCode).sort());
  });

  it("should accept exactly the full ExonerationType catalog", () => {
    expect([...ExonerationTypeSchema.options].sort()).toEqual(
      [...new Set(Object.values(ExonerationType))].sort(),
    );
  });

  it("should accept exactly the full PaymentMethod catalog", () => {
    expect([...PaymentMethodSchema.options].sort()).toEqual(Object.values(PaymentMethod).sort());
  });

  it("should exclude exactly the REP-only sale conditions", () => {
    for (const code of REP_SALE_CONDITIONS) {
      expect(SaleConditionSchema.options).not.toContain(code);
    }
    // Lockstep guarantee: schema options plus the REP-only codes must
    // partition the full SaleCondition catalog, so a new REP-only code
    // added to the constants fails here until the exclusion is updated.
    expect([...SaleConditionSchema.options, ...REP_SALE_CONDITIONS].sort()).toEqual(
      Object.values(SaleCondition).sort(),
    );
  });
});

describe("CodigoActividadSchema", () => {
  it("accepts six digits and the CIIU4 format ####.#", () => {
    for (const ok of ["620100", "6209.0", "0111.0"]) {
      expect(CodigoActividadSchema.safeParse(ok).success).toBe(true);
    }
  });

  it("rejects other shapes", () => {
    for (const bad of ["", "6209", "62090", "6209.00", "620.90", "6209,0", "62010a", "6209.0 "]) {
      expect(CodigoActividadSchema.safeParse(bad).success).toBe(false);
    }
  });
});
