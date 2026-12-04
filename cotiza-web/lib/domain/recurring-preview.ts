import { z } from 'zod';

/** Fiscal reference for the visual preview only; never an authorization to issue or send. */
export const recurringPreviewReferenceSchema = z.object({
  schemaVersion: z.literal(1),
  termsRevision: z.number().int().positive(),
  issuerRfc: z.string().min(12).max(13),
  clientId: z.string().min(1),
  client: z.object({
    name: z.string().min(1).max(300), rfc: z.string().min(12).max(13),
    regime: z.string().regex(/^\d{3}$/), zip: z.string().regex(/^\d{5}$/), use: z.string().regex(/^[A-Z]{1,2}\d{2}$/),
  }).strict(),
  lines: z.array(z.object({
    lineId: z.string().min(1), sku: z.string().min(1).max(150), description: z.string().min(1).max(1000),
    claveProdServ: z.string().regex(/^\d{8}$/), claveUnidad: z.string().min(1).max(3), objetoImp: z.enum(['01','02','03','04']),
    unidad: z.string().min(1).max(50).optional(),
  }).strict()).min(1).max(100),
  observationPrefix: z.string().min(1).max(150),
  source: z.object({
    system: z.string().min(1), uuid: z.string().uuid(), folio: z.string().min(1),
    previousClaveProdServ: z.string().regex(/^\d{8}$/), evidence: z.string().min(1),
  }).strict(),
}).strict();
export type RecurringPreviewReference = z.infer<typeof recurringPreviewReferenceSchema>;
