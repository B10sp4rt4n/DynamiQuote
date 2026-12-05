import { z } from "zod";
import { quoteLayoutSchema } from "@/lib/domain/quote-layout";

export const quoteLineEditorInputSchema = z
  .object({
    classification1: z.enum(["product", "service"]),
    classification2: z.string().trim().optional(),
    costUnit: z.number().min(0),
    description: z.string().trim().max(4000).optional(),
    lineId: z.string().min(1),
    marginPct: z.number().max(99.99).optional(),
    mode: z.enum(["margin", "price"]),
    priceUnit: z.number().min(0).optional(),
    quantity: z.number().int().positive(),
    sku: z.string().trim().max(120).optional(),
  })
  .refine((value) => value.marginPct !== undefined || value.priceUnit !== undefined, {
    message: "Debes enviar marginPct o priceUnit",
    path: ["priceUnit"],
  });

export const updateQuoteLinesSchema = z.object({
  layout: quoteLayoutSchema.optional(),
  forceNewVersion: z.boolean().optional().default(false),
  lines: z.array(quoteLineEditorInputSchema).min(1),
}).superRefine((input, ctx) => {
  const ids = new Set(input.lines.map(line => line.lineId));
  if (ids.size !== input.lines.length) ctx.addIssue({ code: "custom", message: "Hay partidas duplicadas", path: ["lines"] });
  if (input.layout && Object.keys(input.layout.lineSections).some(id => !ids.has(id))) {
    ctx.addIssue({ code: "custom", message: "La sección contiene una partida inexistente", path: ["layout", "lineSections"] });
  }
});

export type QuoteLineEditorInput = z.infer<typeof quoteLineEditorInputSchema>;
export type UpdateQuoteLinesInput = z.infer<typeof updateQuoteLinesSchema>;
