import "server-only";

import { prisma } from "@/lib/db/prisma";
import { preparationEvent, type InvoicePreparation } from "./invoice-preparations";

export type ProposalInvoiceStatus = "draft" | "stamping" | "stamped" | "rejected" | null;

export type ProposalInvoiceInfo = {
  outcome: string | null;
  draftId: string | null;
  stampedAt: string | null;
  status: ProposalInvoiceStatus;
  uuid: string | null;
  xmlBase64: string | null;
};

function normalizeInvoiceStatus(value: string | null): ProposalInvoiceStatus {
  return value === "draft" || value === "stamping" || value === "stamped" || value === "rejected" ? value : null;
}

export async function getProposalInvoiceStatusByTenant(
  tenantId: string,
  proposalId: string,
): Promise<ProposalInvoiceInfo | null> {
  const row = await prisma.proposals.findFirst({
    select: {
      outcome: true,
      invoice_draft_id: true,
      invoice_stamped_at: true,
      invoice_status: true,
      invoice_uuid: true,
      invoice_xml_base64: true,
    },
    where: { proposal_id: proposalId, tenant_id: tenantId },
  });

  if (!row) {
    return null;
  }

  return {
    outcome: row.outcome,
    draftId: row.invoice_draft_id,
    stampedAt: row.invoice_stamped_at ? row.invoice_stamped_at.toISOString() : null,
    status: normalizeInvoiceStatus(row.invoice_status),
    uuid: row.invoice_uuid,
    xmlBase64: row.invoice_xml_base64,
  };
}

// Todas las transiciones criticas comparan el estado en la propia UPDATE.
// Un check previo en la ruta NO evita carreras concurrentes entre requests.
export async function saveProposalInvoiceDraftByTenant(
  tenantId: string,
  proposalId: string,
  draftId: string,
  expectedDraftId: string | null,
  preparation?: InvoicePreparation,
): Promise<boolean> {
  const update = {
    data: {
      invoice_draft_id: draftId,
      invoice_status: "draft",
      invoice_stamped_at: null,
      invoice_uuid: null,
      invoice_xml_base64: null,
    },
    where: {
      proposal_id: proposalId,
      tenant_id: tenantId,
      // Compare-and-set the observed draft to prevent overwriting a concurrent winner.
      // A losing request may leave an unlinked remote draft; it never changes the local reference.
      outcome: "won",
      invoice_draft_id: expectedDraftId,
      invoice_uuid: null,
      invoice_xml_base64: null,
      invoice_stamped_at: null,
      OR: [{ invoice_status: null }, { invoice_status: { in: ["draft", "rejected"] } }],
    },
  };
  if (preparation) return prisma.$transaction(async tx => {
    const result = await tx.proposals.updateMany(update);
    if (result.count !== 1) {
      // An identical request may already have committed the same draft.
      // Never treat another draft or a fiscal reservation as a successful replay.
      const replay = await tx.proposals.findFirst({ where: { ...update.where,
        invoice_draft_id: draftId }, select: { proposal_id: true } });
      if (!replay) return false;
    }
    await tx.proposal_audit_events.createMany({
      data: [preparationEvent(tenantId, proposalId, draftId, preparation)], skipDuplicates: true,
    });
    return true;
  });
  const result = await prisma.proposals.updateMany(update);
  return result.count === 1;
}

export async function claimProposalInvoiceStampByTenant(
  tenantId: string,
  proposalId: string,
  draftId: string,
): Promise<boolean> {
  const result = await prisma.proposals.updateMany({
    data: { invoice_status: "stamping" },
    where: {
      proposal_id: proposalId,
      tenant_id: tenantId,
      invoice_draft_id: draftId,
      outcome: "won",
      invoice_uuid: null,
      invoice_xml_base64: null,
      invoice_stamped_at: null,
      invoice_status: { in: ["draft", "rejected"] },
    },
  });
  return result.count === 1;
}

export async function markProposalInvoiceStampedByTenant(
  tenantId: string,
  proposalId: string,
  draftId: string,
  uuid: string,
  xmlBase64: string,
): Promise<boolean> {
  const result = await prisma.proposals.updateMany({
    data: {
      invoice_stamped_at: new Date(),
      invoice_status: "stamped",
      invoice_uuid: uuid,
      invoice_xml_base64: xmlBase64,
    },
    where: {
      proposal_id: proposalId,
      tenant_id: tenantId,
      invoice_draft_id: draftId,
      invoice_uuid: null,
      invoice_xml_base64: null,
      invoice_stamped_at: null,
      invoice_status: "stamping",
    },
  });
  return result.count === 1;
}

export async function markProposalInvoiceRejectedByTenant(
  tenantId: string,
  proposalId: string,
  draftId: string,
): Promise<boolean> {
  const result = await prisma.proposals.updateMany({
    data: {
      invoice_stamped_at: null,
      invoice_status: "rejected",
      invoice_uuid: null,
      invoice_xml_base64: null,
    },
    where: {
      proposal_id: proposalId,
      tenant_id: tenantId,
      invoice_draft_id: draftId,
      invoice_uuid: null,
      invoice_xml_base64: null,
      invoice_stamped_at: null,
      invoice_status: "stamping",
    },
  });
  return result.count === 1;
}

/** Release only a local reservation that Digestor explicitly proved was not sent. */
export async function releaseProposalInvoiceStampByTenant(tenantId: string, proposalId: string, draftId: string): Promise<boolean> {
  const result = await prisma.proposals.updateMany({
    data: { invoice_status: "draft" },
    where: { proposal_id: proposalId, tenant_id: tenantId, invoice_draft_id: draftId,
      invoice_uuid: null, invoice_xml_base64: null, invoice_stamped_at: null, invoice_status: "stamping" },
  });
  return result.count === 1;
}

export type ClientFiscalData = {
  cfdiUse: string | null;
  clientId: string;
  company: string;
  fiscalRegime: string | null;
  rfc: string | null;
  zipCode: string | null;
};

// Resuelve el cliente de catalogo ligado a una propuesta (via
// proposals.origin -> quotes.client_id, mismo camino que Vista 360) para
// prellenar el formulario de facturacion con lo que ya se haya capturado.
export async function getClientFiscalDataForProposalByTenant(
  tenantId: string,
  proposalId: string,
): Promise<ClientFiscalData | null> {
  const proposal = await prisma.proposals.findFirst({
    select: {
      origin: true,
      formal_proposals: {
        where: { tenant_id: tenantId },
        orderBy: [{ created_at: "desc" }, { proposal_doc_id: "desc" }],
        select: { quote_id: true },
        take: 1,
      },
    },
    where: { proposal_id: proposalId, tenant_id: tenantId },
  });

  if (!proposal) {
    return null;
  }

  const linkedQuoteId = proposal.formal_proposals[0]?.quote_id ?? proposal.origin;
  if (!linkedQuoteId) {
    return null;
  }

  const quote = await prisma.quote.findFirst({
    select: {
      client: {
        select: {
          cfdi_use: true,
          client_id: true,
          company: true,
          fiscal_regime: true,
          rfc: true,
          zip_code: true,
        },
      },
    },
    where: { quote_id: linkedQuoteId, tenantId, client: { tenant_id: tenantId } },
  });

  if (!quote?.client) {
    return null;
  }

  return {
    cfdiUse: quote.client.cfdi_use,
    clientId: quote.client.client_id,
    company: quote.client.company,
    fiscalRegime: quote.client.fiscal_regime,
    rfc: quote.client.rfc,
    zipCode: quote.client.zip_code,
  };
}
