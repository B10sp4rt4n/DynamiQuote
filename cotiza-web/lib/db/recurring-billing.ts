import "server-only";
import {readPreparedPeriod} from './recurring-preview';
import {readRecurringInvoice} from './recurring-invoice-records';
import {preparedPeriodSchema} from '@/lib/domain/recurring-preparation';
import { createHash, randomUUID } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { readInvoiceIdentity } from "@/lib/domain/invoice-stamp";
import { RecurringError, type RecurringTerms } from "@/lib/domain/recurring-services";
import { effectiveInvoiceFiscalState, invoiceNetSubtotal, recurringBillingActionSchema, recurringPeriodSubtotal,
  type InvoiceFiscalState, type RecurringBillingAction, type RecurringBillingWorkspace, type RecurringInvoiceLink } from "@/lib/domain/recurring-billing";
import { readRecurringInvoiceObservation } from "@/lib/integrations/recurring-invoice-observation";
import { withRecurringScope, type RecurringActor } from "./recurring-services";

type Tx = Prisma.TransactionClient;
type Agreement = { agreement_id: string; revision: number; client_id: string | null; status: string };
type Source = { proposal_id: string; invoice_uuid: string; invoice_draft_id: string; invoice_xml_base64: string; emitter_rfc: string | null; receptor_rfc: string | null };
type LinkRow = { link_id: string; invoice_uuid: string; proposal_id: string; draft_id: string; snapshot: ReturnType<typeof readInvoiceIdentity>; created_at: Date; replaces_link_id: string | null; fiscal_state: InvoiceFiscalState | null; observed_at: Date | null; sat_checked_at: Date | null; replacement_uuid: string | null; history_count?: bigint };
const day = (value: Date) => value.toISOString().slice(0, 10);
const timestamp = (value: Date | null) => value?.toISOString() ?? null;
async function agreement(tx: Tx, actor: RecurringActor, id: string, lock = false): Promise<Agreement> {
  const rows = lock ? await tx.$queryRaw<Agreement[]>`SELECT agreement_id,revision,client_id,status FROM recurring_agreements WHERE tenant_id=${actor.tenantId} AND agreement_id=${id}::uuid FOR UPDATE`
    : await tx.$queryRaw<Agreement[]>`SELECT agreement_id,revision,client_id,status FROM recurring_agreements WHERE tenant_id=${actor.tenantId} AND agreement_id=${id}::uuid`;
  if (!rows[0]) throw new RecurringError("Acuerdo no encontrado", 404);
  return rows[0];
}
async function sourceInvoices(tx: Tx, actor: RecurringActor, clientId: string, proposalId: string | null, search = ""): Promise<Source[]> {
  return tx.$queryRaw<Source[]>`SELECT p.proposal_id,p.invoice_uuid,p.invoice_draft_id,p.invoice_xml_base64,t.rfc AS emitter_rfc,c.rfc AS receptor_rfc
    FROM proposals p JOIN tenants t ON t.tenant_id=p.tenant_id
    JOIN clients c ON c.tenant_id=p.tenant_id AND c.client_id=${clientId}
    WHERE p.tenant_id=${actor.tenantId} AND p.invoice_status='stamped' AND p.invoice_uuid IS NOT NULL
      AND p.invoice_draft_id IS NOT NULL AND p.invoice_xml_base64 IS NOT NULL
      AND (${proposalId}::text IS NULL OR p.proposal_id=${proposalId})
      AND position(lower(${search.slice(0,150)}) in lower(p.proposal_id||' '||p.invoice_uuid))>0
      AND EXISTS(SELECT 1 FROM quotes q WHERE q.tenant_id=p.tenant_id AND q.client_id=c.client_id
        AND q.quote_id=COALESCE((SELECT f.quote_id FROM formal_proposals f WHERE f.tenant_id=p.tenant_id AND f.proposal_id=p.proposal_id
          ORDER BY f.created_at DESC,f.proposal_doc_id DESC LIMIT 1),p.origin))
    ORDER BY p.invoice_stamped_at DESC NULLS LAST,p.proposal_id LIMIT 51`;
}
function identity(source: Source) {
  let header:ReturnType<typeof readInvoiceIdentity>;
  try {header=readInvoiceIdentity(source.invoice_xml_base64, source.invoice_uuid);}catch{throw new RecurringError("El XML guardado no acredita la identidad de esta factura",422);}
  if (!source.emitter_rfc || !source.receptor_rfc || header.emitterRfc !== source.emitter_rfc.trim().toUpperCase() || header.receptorRfc !== source.receptor_rfc.trim().toUpperCase()) throw new RecurringError("La factura no coincide con los RFC de la empresa y el cliente",422);
  return { ...header, subtotal: invoiceNetSubtotal(header.subtotal, header.discount) };
}
function linkView(row: LinkRow): RecurringInvoiceLink {
  return { id: row.link_id, uuid: row.invoice_uuid, proposalId: row.proposal_id, number: row.snapshot.number,
    issuedAt: row.snapshot.issuedAt, subtotal: row.snapshot.subtotal, currency: row.snapshot.currency,
    linkedAt: row.created_at.toISOString(), replacesId: row.replaces_link_id,
    fiscalState: effectiveInvoiceFiscalState(row.fiscal_state ?? "unverified", timestamp(row.sat_checked_at)),
    checkedAt: timestamp(row.observed_at), satCheckedAt: timestamp(row.sat_checked_at), replacementUuid: row.replacement_uuid,
    historyCount: Number(row.history_count ?? 1) };
}
async function workspace(tx: Tx, actor: RecurringActor, id: string, search = ""): Promise<RecurringBillingWorkspace> {
  const a = await agreement(tx,actor,id);
  const periods = await tx.$queryRaw<(LinkRow & { coverage_start: Date; coverage_end: Date; prepare_on: Date; terms_revision: number; terms: RecurringTerms; preparation:unknown|null; prior_links:{uuid:string;proposalId:string;linkedAt:string}[]|null })[]>`
    SELECT p.coverage_start,p.coverage_end,p.prepare_on,p.terms_revision,v.snapshot AS terms,prep.payload AS preparation,l.link_id,l.invoice_uuid,l.proposal_id,l.draft_id,l.snapshot,l.created_at,l.replaces_link_id,o.fiscal_state,o.observed_at,o.sat_checked_at,o.replacement_uuid,
      (SELECT count(*) FROM recurring_invoice_links h WHERE h.tenant_id=p.tenant_id AND h.agreement_id=p.agreement_id AND h.coverage_start=p.coverage_start AND h.coverage_end=p.coverage_end) AS history_count,
      (SELECT jsonb_agg(jsonb_build_object('uuid',h.invoice_uuid,'proposalId',h.proposal_id,'linkedAt',h.created_at)) FROM
        (SELECT invoice_uuid,proposal_id,created_at FROM recurring_invoice_links old WHERE old.tenant_id=p.tenant_id AND old.agreement_id=p.agreement_id AND old.coverage_start=p.coverage_start AND old.coverage_end=p.coverage_end AND old.link_id<>l.link_id ORDER BY created_at DESC,link_id DESC LIMIT 20) h) AS prior_links
    FROM recurring_periods p JOIN recurring_agreement_versions v ON v.tenant_id=p.tenant_id AND v.agreement_id=p.agreement_id AND v.terms_revision=p.terms_revision
    LEFT JOIN LATERAL(SELECT payload FROM recurring_events e WHERE e.tenant_id=p.tenant_id AND e.agreement_id=p.agreement_id
      AND e.event_type='period.preparation' AND e.payload->>'start'=p.coverage_start::text ORDER BY (e.payload->>'revision')::int DESC LIMIT 1) prep ON true
    LEFT JOIN recurring_invoice_links l ON l.tenant_id=p.tenant_id AND l.agreement_id=p.agreement_id AND l.coverage_start=p.coverage_start AND l.coverage_end=p.coverage_end
      AND NOT EXISTS(SELECT 1 FROM recurring_invoice_links child WHERE child.tenant_id=l.tenant_id AND child.replaces_link_id=l.link_id)
    LEFT JOIN LATERAL(SELECT fiscal_state,observed_at,sat_checked_at,replacement_uuid FROM recurring_invoice_observations
      WHERE tenant_id=l.tenant_id AND link_id=l.link_id ORDER BY observed_at DESC,observation_id DESC LIMIT 1) o ON true
    WHERE p.tenant_id=${actor.tenantId} AND p.agreement_id=${id}::uuid ORDER BY p.coverage_start DESC LIMIT 120`;
  const summary = await tx.$queryRaw<{ total: bigint; linked: bigint; next: Date | null }[]>`SELECT count(*) AS total,
    count(*) FILTER(WHERE EXISTS(SELECT 1 FROM recurring_invoice_links l WHERE l.tenant_id=p.tenant_id AND l.agreement_id=p.agreement_id AND l.coverage_start=p.coverage_start AND l.coverage_end=p.coverage_end)) AS linked,
    min(coverage_start) FILTER(WHERE NOT EXISTS(SELECT 1 FROM recurring_invoice_links l WHERE l.tenant_id=p.tenant_id AND l.agreement_id=p.agreement_id AND l.coverage_start=p.coverage_start AND l.coverage_end=p.coverage_end)) AS next
    FROM recurring_periods p WHERE tenant_id=${actor.tenantId} AND agreement_id=${id}::uuid`;
  const candidates = a.client_id ? await sourceInvoices(tx,actor,a.client_id,null,search) : [];
  return { periods: periods.reverse().map(p=>({start:day(p.coverage_start),end:day(p.coverage_end),prepareOn:day(p.prepare_on),termsRevision:p.terms_revision,subtotal:recurringPeriodSubtotal(p.preparation?{lines:preparedPeriodSchema.parse(p.preparation).lines}:p.terms),currency:p.terms.currency,invoice:p.link_id?linkView(p):null,priorInvoices:p.prior_links??[]})),
    totalPeriods:Number(summary[0].total),totalLinked:Number(summary[0].linked),nextUnlinkedStart:summary[0].next?day(summary[0].next):null,
    candidates:candidates.slice(0,50).flatMap(s=>{try {const h=identity(s);return [{proposalId:s.proposal_id,uuid:h.uuid,number:h.number,issuedAt:h.issuedAt,subtotal:h.subtotal,currency:h.currency}];}catch{return [];}}),candidatesTruncated:candidates.length>50 };
}
export function getRecurringBilling(actor: RecurringActor, id: string, search = "") {
  return withRecurringScope(actor,tx=>workspace(tx,actor,id,search));
}
export async function actOnRecurringBilling(actor: RecurringActor, id: string, input: RecurringBillingAction): Promise<RecurringBillingWorkspace> {
  const action = recurringBillingActionSchema.parse(input);
  if (action.action === "refresh") {
    const saved = await withRecurringScope(actor,async tx=>{
      await agreement(tx,actor,id);
      const links=await tx.$queryRaw<{draft_id:string;invoice_uuid:string}[]>`SELECT draft_id,invoice_uuid FROM recurring_invoice_links WHERE tenant_id=${actor.tenantId} AND agreement_id=${id}::uuid AND link_id=${action.linkId}::uuid`;
      if(!links[0])throw new RecurringError("Vínculo no encontrado",404);return links[0];
    });
    const observation=await readRecurringInvoiceObservation(actor.tenantId,saved.draft_id,saved.invoice_uuid);
    return withRecurringScope(actor,async tx=>{
      const a=await agreement(tx,actor,id,true);if(a.revision!==action.expectedRevision)throw new RecurringError("El acuerdo cambió. Recarga antes de continuar");
      await tx.$executeRaw`INSERT INTO recurring_invoice_observations(tenant_id,link_id,observation_id,fiscal_state,sat_checked_at,replacement_uuid,payload,created_by)
        VALUES(${actor.tenantId},${action.linkId}::uuid,${randomUUID()}::uuid,${observation.fiscalState},${observation.satCheckedAt}::timestamptz,${observation.replacementUuid}::uuid,${JSON.stringify(observation.detail)}::jsonb,${actor.actorId})`;
      return workspace(tx,actor,id);
    });
  }
  return withRecurringScope(actor,async tx=>{
    const a=await agreement(tx,actor,id,true);
    if(a.revision!==action.expectedRevision)throw new RecurringError("El acuerdo cambió. Recarga antes de continuar");
    if(!a.client_id||a.status==='draft')throw new RecurringError("Activa el acuerdo con su cliente antes de vincular facturas",422);
    const period=await tx.$queryRaw<{terms:RecurringTerms}[]>`SELECT v.snapshot AS terms FROM recurring_periods p JOIN recurring_agreement_versions v
      ON v.tenant_id=p.tenant_id AND v.agreement_id=p.agreement_id AND v.terms_revision=p.terms_revision
      WHERE p.tenant_id=${actor.tenantId} AND p.agreement_id=${id}::uuid AND p.coverage_start=${action.start}::date AND p.coverage_end=${action.end}::date`;
    if(!period[0])throw new RecurringError("Selecciona un periodo registrado de este acuerdo",422);
    const uuid=action.expectedUuid.toLowerCase();
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`recurring-invoice:${actor.tenantId}:${uuid}`},0))::text`;
    const prior=await tx.$queryRaw<{agreement_id:string;coverage_start:Date;coverage_end:Date;proposal_id:string}[]>`SELECT agreement_id,coverage_start,coverage_end,proposal_id FROM recurring_invoice_links WHERE tenant_id=${actor.tenantId} AND invoice_uuid=${uuid}::uuid`;
    if(prior[0]) {
      if(prior[0].agreement_id===id&&day(prior[0].coverage_start)===action.start&&day(prior[0].coverage_end)===action.end&&prior[0].proposal_id===action.proposalId)return workspace(tx,actor,id);
      throw new RecurringError("Esta factura ya está vinculada a otro periodo o acuerdo");
    }
    const nativeInvoice=await readRecurringInvoice(tx,actor.tenantId,id,action.start);
    if(nativeInvoice&&!['prepare_failed','discarded','stamped'].includes(nativeInvoice.status))throw new RecurringError('Este periodo tiene una emisión propia en curso. Consulta su facturación antes de vincular otro documento',409);
    const old=await tx.$queryRaw<{link_id:string;fiscal_state:string|null;replacement_uuid:string|null}[]>`SELECT l.link_id,o.fiscal_state,o.replacement_uuid FROM recurring_invoice_links l
      LEFT JOIN LATERAL(SELECT fiscal_state,replacement_uuid FROM recurring_invoice_observations WHERE tenant_id=l.tenant_id AND link_id=l.link_id ORDER BY observed_at DESC,observation_id DESC LIMIT 1) o ON true
      WHERE l.tenant_id=${actor.tenantId} AND l.agreement_id=${id}::uuid AND l.coverage_start=${action.start}::date AND l.coverage_end=${action.end}::date
      AND NOT EXISTS(SELECT 1 FROM recurring_invoice_links child WHERE child.tenant_id=l.tenant_id AND child.replaces_link_id=l.link_id)`;
    if(old[0]?(old[0].link_id!==action.replacesId||old[0].fiscal_state!=='cancelled'):action.replacesId!==null)throw new RecurringError("El periodo ya tiene factura. Revisa su vigencia y conserva el vínculo anterior antes de otra asignación");
    if(old[0]?.replacement_uuid&&old[0].replacement_uuid!==uuid)throw new RecurringError("El UUID debe coincidir con la sustitución registrada en la evidencia fiscal",422);
    const sources=await sourceInvoices(tx,actor,a.client_id,action.proposalId);
    if(!sources[0]||sources[0].invoice_uuid.toLowerCase()!==uuid)throw new RecurringError("Selecciona una factura timbrada del cliente exacto de este acuerdo",422);
    const h=identity(sources[0]),terms=period[0].terms;
    const prepared=await readPreparedPeriod(tx,actor.tenantId,id,action.start);
    if(h.currency!==terms.currency||h.subtotal!==recurringPeriodSubtotal(prepared?{lines:prepared.lines}:terms))throw new RecurringError("La moneda o el subtotal neto no coincide con el periodo. Las facturas agrupadas o parciales requieren conciliación separada",422);
    const linkId=randomUUID();
    await tx.$executeRaw`INSERT INTO recurring_invoice_links(tenant_id,agreement_id,coverage_start,coverage_end,link_id,invoice_uuid,proposal_id,draft_id,document_sha256,snapshot,evidence,replaces_link_id,created_by)
      VALUES(${actor.tenantId},${id}::uuid,${action.start}::date,${action.end}::date,${linkId}::uuid,${uuid}::uuid,${sources[0].proposal_id},${sources[0].invoice_draft_id},${createHash('sha256').update(Buffer.from(sources[0].invoice_xml_base64,'base64')).digest('hex')},${JSON.stringify(h)}::jsonb,${action.evidence},${action.replacesId}::uuid,${actor.actorId})`;
    await tx.$executeRaw`INSERT INTO recurring_events(event_id,tenant_id,agreement_id,event_type,actor_id,payload)
      VALUES(${randomUUID()}::uuid,${actor.tenantId},${id}::uuid,'invoice.linked',${actor.actorId},${JSON.stringify({linkId,uuid,from:action.start,to:action.end,replacesId:action.replacesId})}::jsonb)`;
    return workspace(tx,actor,id);
  });
}
