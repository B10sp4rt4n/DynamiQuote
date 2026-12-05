import { describe, expect, it } from "vitest";
import { emptyQuoteLayout, groupQuoteLines, layoutForProposalItems, quoteLayoutFromMetadata, quoteLayoutSchema, remapQuoteLayout } from "./quote-layout";
import { updateQuoteLinesSchema } from "@/lib/validations/quote-editor";

const layout = { mode: "sections" as const, showInPdf: true,
  sections: [{ id: "firewall", title: "Firewall core", description: "Protección del perímetro" }, { id: "aps", title: "APs campus", description: "" }],
  lineSections: { equipment: "firewall", installation: "firewall", ap: "aps" } };

describe("organización independiente de la clasificación", () => {
  it("abre cotizaciones históricas en Básica y admite descripción vacía", () => {
    expect(quoteLayoutFromMetadata(null)).toEqual(emptyQuoteLayout());
    expect(quoteLayoutSchema.parse(layout).sections[1].description).toBe("");
    expect(quoteLayoutFromMetadata({ pricingCurrency: "USD", quoteLayout: layout })).toEqual(layout);
  });
  it("agrupa productos y servicios juntos sin modificar conceptos ni importes", () => {
    const lines = [{ id: "equipment", type: "product", price: 100 }, { id: "installation", type: "service", price: 50 }, { id: "unassigned", type: "product", price: 25 }];
    const before = structuredClone(lines);
    const groups = groupQuoteLines(lines, layout, line => line.id);
    expect(groups[0].lines.map(line => line.type)).toEqual(["product", "service"]);
    expect(groups.at(-1)!.lines[0].id).toBe("unassigned");
    expect(groups.flatMap(group => group.lines).reduce((sum, line) => sum + line.price, 0)).toBe(175);
    expect(lines).toEqual(before);
  });
  it("remapea por identidad al guardar, eliminando sólo referencias a partidas retiradas", () => {
    const next = remapQuoteLayout(layout, new Map([["equipment", "new-equipment"], ["installation", "new-installation"]]));
    expect(next.lineSections).toEqual({ "new-equipment": "firewall", "new-installation": "firewall" });
    expect(next.sections).toEqual(layout.sections);
    expect(layoutForProposalItems(layout, ["installation", "equipment", "ap"]).lineSections).toEqual({ "1": "firewall", "2": "firewall", "3": "aps" });
  });
  it.each([
    { ...layout, sections: [{ ...layout.sections[0], title: "  " }] },
    { ...layout, sections: [layout.sections[0], layout.sections[0]] },
    { ...layout, lineSections: { equipment: "foreign-section" } },
  ])("rechaza nombres vacíos, secciones duplicadas y pertenencias inválidas", value => {
    expect(quoteLayoutSchema.safeParse(value).success).toBe(false);
  });
  it("no acepta una pertenencia a partidas que no están en el mismo guardado", () => {
    const line = { lineId: "equipment", classification1: "product", costUnit: 80, priceUnit: 100, quantity: 1, mode: "price" };
    expect(updateQuoteLinesSchema.safeParse({ layout, lines: [line] }).success).toBe(false);
    expect(updateQuoteLinesSchema.safeParse({ layout: { ...layout, lineSections: { equipment: "firewall" } }, lines: [line] }).success).toBe(true);
    expect(updateQuoteLinesSchema.safeParse({ lines: [line, line] }).success).toBe(false);
  });
});
