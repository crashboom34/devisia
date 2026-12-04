import { verifyPlanGeometry } from "../_shared/plan-geometry-validation.ts";

const source = {
  page: 1,
  pageSize: { width: 1000, height: 500, unit: "px" as const },
  normalizedPoints: [{ x: .1, y: .2 }, { x: .5, y: .2 }],
  scale: {
    referencePoints: [{ x: .1, y: .1 }, { x: .5, y: .1 }] as [
      { x: number; y: number },
      { x: number; y: number },
    ],
    drawingUnits: 400,
    realUnits: 4,
    unit: "m" as const,
  },
};

Deno.test("recomputes a geometric length from page units", () => {
  const quantity = verifyPlanGeometry("length", "geometric", "m", 4, source);
  if (Math.abs(quantity - 4) > 1e-8) {
    throw new Error(`Unexpected quantity ${quantity}`);
  }
});

Deno.test("rejects forged quantities and crossed polygons", () => {
  try {
    verifyPlanGeometry("length", "geometric", "m", 5, source);
    throw new Error("Expected mismatch");
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "QUANTITY_MISMATCH") {
      throw error;
    }
  }
  const crossed = {
    ...source,
    normalizedPoints: [{ x: .1, y: .1 }, { x: .5, y: .5 }, { x: .1, y: .5 }, {
      x: .5,
      y: .1,
    }],
  };
  try {
    verifyPlanGeometry("area", "geometric", "m²", 8, crossed);
    throw new Error("Expected crossing");
  } catch (error) {
    if (!(error instanceof Error) || error.message !== "CROSSED_POLYGON") {
      throw error;
    }
  }
});

Deno.test("checks a calibrated prism against its footprint and explicit height", () => {
  const polygon = {
    ...source,
    normalizedPoints: [{ x: .1, y: .1 }, { x: .5, y: .1 }, { x: .5, y: .5 }, {
      x: .1,
      y: .5,
    }],
  };
  const quantity = verifyPlanGeometry("volume", "geometric", "m³", 20, {
    ...polygon,
    heightMeters: 2.5,
  });
  if (Math.abs(quantity - 20) > 1e-8) throw Error("Wrong prism quantity");
  for (const height of [undefined, 0, Infinity]) {
    try {
      verifyPlanGeometry("volume", "geometric", "m³", 20, {
        ...polygon,
        heightMeters: height,
      });
    } catch (e) {
      if (e instanceof Error && e.message === "INVALID_HEIGHT") continue;
      throw e;
    }
    throw Error("Height required");
  }
});
