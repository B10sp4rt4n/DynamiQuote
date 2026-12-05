import { z } from "zod";

const identifier = z.string().min(1).max(150);
export const quoteSectionSchema = z.object({
  id: identifier,
  title: z.string().trim().min(1, "Escribe el nombre de cada sección").max(160),
  description: z.string().trim().max(2000).default(""),
});

export const quoteLayoutSchema = z.object({
  mode: z.enum(["basic", "sections"]),
  showInPdf: z.boolean(),
  sections: z.array(quoteSectionSchema).max(100),
  lineSections: z.record(identifier, identifier),
}).superRefine((layout, ctx) => {
  const ids = new Set(layout.sections.map(section => section.id));
  if (ids.size !== layout.sections.length) ctx.addIssue({ code: "custom", message: "Hay secciones duplicadas", path: ["sections"] });
  if (Object.keys(layout.lineSections).length > 5000) ctx.addIssue({ code: "custom", message: "Demasiadas partidas", path: ["lineSections"] });
  if (Object.values(layout.lineSections).some(id => !ids.has(id))) ctx.addIssue({ code: "custom", message: "Una partida apunta a una sección inexistente", path: ["lineSections"] });
});

export type QuoteLayout = z.infer<typeof quoteLayoutSchema>;
export type QuoteSection = z.infer<typeof quoteSectionSchema>;

export function emptyQuoteLayout(): QuoteLayout {
  return { mode: "basic", showInPdf: false, sections: [], lineSections: {} };
}

export function quoteLayoutFromMetadata(metadata: unknown): QuoteLayout {
  const result = quoteLayoutSchema.safeParse(metadata && typeof metadata === "object" && !Array.isArray(metadata)
    ? (metadata as Record<string, unknown>).quoteLayout : undefined);
  return result.success ? result.data : emptyQuoteLayout();
}

// Los IDs de partida se regeneran al guardar/versionar. La pertenencia se copia
// con ese mismo mapa; nunca se deduce por SKU ni por descripción.
export function remapQuoteLayout(layout: QuoteLayout, ids: Map<string, string>): QuoteLayout {
  return { ...layout, lineSections: Object.fromEntries(Object.entries(layout.lineSections)
    .filter(([lineId]) => ids.has(lineId)).map(([lineId, sectionId]) => [ids.get(lineId)!, sectionId])) };
}

export function layoutForProposalItems(layout: QuoteLayout, lineIds: string[]): QuoteLayout {
  return remapQuoteLayout(layout, new Map(lineIds.map((id, index) => [id, String(index + 1)])));
}

export function groupQuoteLines<T>(lines: T[], layout: QuoteLayout, getId: (line: T) => string) {
  const assigned = new Set(Object.keys(layout.lineSections));
  return [
    ...layout.sections.map(section => ({ section, lines: lines.filter(line => layout.lineSections[getId(line)] === section.id) })),
    { section: null, lines: lines.filter(line => !assigned.has(getId(line))) },
  ];
}
