import 'server-only';
import { isDigestorFiscalSandboxTenant } from './digestor-routing';
import { confirmBillingDraftOrigin } from './digestor-fiscal';
import { getCommittedCommercialBinding } from '@/lib/db/invoice-preparations';

export function isCommercialOriginEnabled(tenantId: string) {
  return process.env.DIGESTOR_CDC_ORIGIN_ENABLED === 'true'
    && tenantId === process.env.DIGESTOR_FISCAL_TENANT_ID && !isDigestorFiscalSandboxTenant(tenantId);
}

export async function confirmSavedCommercialOrigin(tenantId: string, proposalId: string, draftId: string) {
  if (!isCommercialOriginEnabled(tenantId)) return { state: 'not_required' as const };
  const evidence = await getCommittedCommercialBinding(tenantId, proposalId, draftId);
  if (!evidence) throw new Error('La vinculación de la prefactura sigue pendiente de confirmación.');
  const receipt = await confirmBillingDraftOrigin(draftId, evidence);
  const original = JSON.parse(evidence.event_payload);
  if (receipt.confirmed !== true || receipt.draft_id !== draftId || receipt.event_id !== evidence.event_id
      || receipt.event_sha256 !== evidence.event_sha256 || receipt.commercial_origin.cotiza_tenant_id !== tenantId
      || receipt.commercial_origin.proposal_id !== proposalId
      || receipt.commercial_origin.revision_fingerprint !== original.input.itemsFingerprint) {
    throw new Error('No se pudo verificar la confirmación documental de la prefactura.');
  }
  return { state: 'confirmed' as const, receipt };
}
