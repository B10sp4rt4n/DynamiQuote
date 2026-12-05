import "server-only";
import { randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { emptyQuoteLayout, quoteLayoutSchema, type QuoteLayout } from "@/lib/domain/quote-layout";

export const PROPOSAL_LAYOUT_EVENT = "proposal_layout_snapshot";

export function proposalLayoutFromSnapshot(payload: string | null | undefined): QuoteLayout {
  if (!payload) return emptyQuoteLayout();
  try {
    const parsed = quoteLayoutSchema.safeParse(JSON.parse(payload).layout);
    return parsed.success ? parsed.data : emptyQuoteLayout();
  } catch { return emptyQuoteLayout(); }
}

// Instantánea transaccional junto a las partidas. Un PDF aprobado no consulta
// la organización editable de la cotización de origen.
export async function saveProposalLayout(tx: Prisma.TransactionClient, tenantId: string, proposalId: string, layout: QuoteLayout) {
  await tx.proposal_audit_events.create({ data: {
    event_id: randomUUID(), event_hash: randomUUID(), event_type: PROPOSAL_LAYOUT_EVENT,
    tenant_id: tenantId, proposal_id: proposalId, created_at: new Date(), payload: JSON.stringify({ layout }),
  } });
}
