import { z } from "zod";

export const proposalStatusSchema = z.enum([
  "draft",
  "sent",
  "in_review",
  "approved",
  "rejected",
  "expired",
]);

export const proposalImportItemSchema = z.object({
  sourceItemNumber: z.number().int().positive().optional(),
  componentType: z.string().trim().max(120).optional().default(""),
  costUnit: z.number().min(0),
  description: z.string().trim().max(4000).optional().default(""),
  itemNumber: z.number().int().positive(),
  origin: z.string().trim().max(120).optional().default(""),
  priceUnit: z.number().min(0),
  quantity: z.number().positive(),
  sku: z.string().trim().max(120).optional().default(""),
  status: z.string().trim().max(60).optional().default("active"),
});

export const proposalCurrencySchema = z.enum(["MXN", "USD"]);

export const updateProposalWorkflowSchema = z
  .object({
    currency: z.union([proposalCurrencySchema, z.literal("")]).optional(),
    customIntro: z.string().trim().max(2000).optional(),
    issuerCompany: z.string().trim().max(200).optional(),
    issuerEmail: z.string().trim().max(200).optional(),
    issuerPhone: z.string().trim().max(80).optional(),
    items: z.array(proposalImportItemSchema).min(1).optional(),
    objective: z.string().trim().max(2000).optional(),
    recipientCompany: z.string().trim().max(200).optional(),
    recipientContactName: z.string().trim().max(200).optional(),
    recipientEmail: z.string().trim().max(200).optional(),
    recipientContactTitle: z.string().trim().max(200).optional(),
    status: proposalStatusSchema.optional(),
    subject: z.string().trim().max(300).optional(),
    termsAndConditions: z.string().trim().max(12000).optional(),
    validUntil: z.string().trim().max(30).optional(),
  })
  .refine(
    (value) =>
      value.currency !== undefined ||
      value.status !== undefined ||
      value.termsAndConditions !== undefined ||
      value.subject !== undefined ||
      value.customIntro !== undefined ||
      value.objective !== undefined ||
      value.issuerCompany !== undefined ||
      value.issuerEmail !== undefined ||
      value.issuerPhone !== undefined ||
      value.recipientCompany !== undefined ||
      value.recipientContactName !== undefined ||
      value.recipientEmail !== undefined ||
      value.recipientContactTitle !== undefined ||
      value.validUntil !== undefined ||
      value.items !== undefined,
    {
      message: "Debes enviar al menos un campo para actualizar",
      path: ["status"],
    },
  );

export const createProposalFromQuoteSchema = z.object({
  quoteId: z.string().min(1),
  recipientCompany: z.string().trim().max(200).optional(),
  subject: z.string().trim().max(300).optional(),
});

export const proposalImportPayloadSchema = z.object({
  items: z.array(proposalImportItemSchema).min(1),
});

export const proposalOutcomeSchema = z.enum(["won", "lost", "discarded"]).nullable();

export const updateProposalOutcomeSchema = z.object({
  outcome: proposalOutcomeSchema,
  closeDateOverrideReason: z.string().trim().min(10, "Explica la excepción en al menos 10 caracteres").max(1000).optional(),
  closedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  expectedOutcome: proposalOutcomeSchema.optional(),
  expectedOutcomeAt: z.string().datetime({ offset: true }).nullable().optional(),
}).refine((value) => value.outcome === "won" || value.outcome === "lost"
  ? value.closedOn !== undefined : value.closedOn === undefined, {
  message: "Selecciona la fecha de cierre para una propuesta ganada o perdida",
  path: ["closedOn"],
}).refine((value) => value.closeDateOverrideReason === undefined ||
  ((value.outcome === "won" || value.outcome === "lost") && value.closedOn !== undefined
    && value.expectedOutcome !== undefined && value.expectedOutcomeAt !== undefined), {
  message: "La excepción requiere fecha de cierre y referencia de la decisión actual",
  path: ["closeDateOverrideReason"],
}).refine((value) => (value.expectedOutcome === undefined) === (value.expectedOutcomeAt === undefined), {
  message: "La referencia de la decisión debe incluir estado y fecha",
  path: ["expectedOutcome"],
});

export const proposalApprovalDecisionSchema = z.enum(["approved", "rejected"]);

export const registerProposalApprovalSchema = z
  .object({
    decision: proposalApprovalDecisionSchema,
    reason: z.string().trim().max(1000).optional(),
  })
  .refine((value) => value.decision === "approved" || Boolean(value.reason?.trim()), {
    message: "Debes incluir motivo cuando rechazas una propuesta",
    path: ["reason"],
  });

export type ProposalStatus = z.infer<typeof proposalStatusSchema>;
export type ProposalOutcome = z.infer<typeof proposalOutcomeSchema>;
export type CreateProposalFromQuoteInput = z.infer<typeof createProposalFromQuoteSchema>;
export type UpdateProposalWorkflowInput = z.infer<typeof updateProposalWorkflowSchema>;
export type ProposalImportItemInput = z.infer<typeof proposalImportItemSchema>;
export type ProposalApprovalDecision = z.infer<typeof proposalApprovalDecisionSchema>;
export type RegisterProposalApprovalInput = z.infer<typeof registerProposalApprovalSchema>;
