import 'server-only';
import type {Prisma} from '@prisma/client';
import {preparedPeriodSchema,type PreparedPeriod} from '@/lib/domain/recurring-preparation';
import { withRecurringScope, type RecurringActor } from './recurring-services';
import { RecurringError, validDate, type RecurringTerms } from '@/lib/domain/recurring-services';
import { recurringPreviewReferenceSchema, type RecurringPreviewReference } from '@/lib/domain/recurring-preview';

export type RecurringPreview = {
  number: string; start: string; end: string; terms: RecurringTerms;
  issuer: {name:string;rfc:string|null;regime:string|null;zip:string|null};
  client: {name:string;rfc:string|null;regime:string|null;zip:string|null;use:string|null};
  recipient: {name:string;email:string}|null;
  reference?: RecurringPreviewReference;
  preparation?: PreparedPeriod;
};
export async function getRecurringPreview(actor:RecurringActor,id:string,start:string):Promise<RecurringPreview> {
  if(!validDate(start))throw new RecurringError('Selecciona un periodo registrado',422);
  return withRecurringScope(actor,async tx=>{
    const base=await readRecurringPreview(tx,actor,id,start);
    const preparation=await readPreparedPeriod(tx,actor.tenantId,id,start);
    return {...base,...(preparation?{preparation}:{})};
  });
}
export async function readPreparedPeriod(tx:Prisma.TransactionClient,tenantId:string,id:string,start:string):Promise<PreparedPeriod|null> {
  const rows=await tx.$queryRaw<{payload:unknown}[]>`SELECT payload FROM recurring_events WHERE tenant_id=${tenantId} AND agreement_id=${id}::uuid
    AND event_type='period.preparation' AND payload->>'start'=${start} ORDER BY (payload->>'revision')::int DESC LIMIT 1`;
  if(!rows[0])return null;
  const parsed=preparedPeriodSchema.safeParse(rows[0].payload);
  if(!parsed.success)throw new RecurringError('El borrador guardado requiere revisión',422);
  return parsed.data;
}
export async function readRecurringPreview(tx:Prisma.TransactionClient,actor:RecurringActor,id:string,start:string):Promise<RecurringPreview> {
    const rows=await tx.$queryRaw<{number:string;start:Date;end:Date;terms:RecurringTerms;terms_revision:number;
      issuer_name:string;issuer_rfc:string|null;issuer_regime:string|null;issuer_zip:string|null;
      client_name:string;client_rfc:string|null;client_regime:string|null;client_zip:string|null;client_use:string|null;
      contact_name:string|null;contact_email:string|null}[]>`
      SELECT a.agreement_number AS number,p.coverage_start AS start,p.coverage_end AS end,v.snapshot AS terms,p.terms_revision,
        coalesce(t.razon_social,t.name) AS issuer_name,t.rfc AS issuer_rfc,t.fiscal_regime AS issuer_regime,t.fiscal_zip_code AS issuer_zip,
        c.company AS client_name,c.rfc AS client_rfc,c.fiscal_regime AS client_regime,c.zip_code AS client_zip,c.cfdi_use AS client_use,
        CASE WHEN v.snapshot->'documents'->>'recipientContactId'='primary' THEN c.contact_name ELSE trim(concat_ws(' ',cc.first_name,cc.last_name)) END AS contact_name,
        CASE WHEN v.snapshot->'documents'->>'recipientContactId'='primary' THEN c.contact_email ELSE cc.email END AS contact_email
      FROM recurring_agreements a JOIN recurring_periods p ON p.tenant_id=a.tenant_id AND p.agreement_id=a.agreement_id
      JOIN recurring_agreement_versions v ON v.tenant_id=p.tenant_id AND v.agreement_id=p.agreement_id AND v.terms_revision=p.terms_revision
      JOIN tenants t ON t.tenant_id=a.tenant_id JOIN clients c ON c.tenant_id=a.tenant_id AND c.client_id=a.client_id
      LEFT JOIN client_contacts cc ON cc.tenant_id=c.tenant_id AND cc.client_id=c.client_id AND cc.contact_id=v.snapshot->'documents'->>'recipientContactId'
      WHERE a.tenant_id=${actor.tenantId} AND a.agreement_id=${id}::uuid AND p.coverage_start=${start}::date`;
    const r=rows[0];if(!r)throw new RecurringError('Periodo no encontrado',404);
    // Append-only references preserve the original commercial snapshot. A new terms revision needs its own review.
    const references=await tx.$queryRaw<{payload:unknown}[]>`SELECT payload FROM recurring_events
      WHERE tenant_id=${actor.tenantId} AND agreement_id=${id}::uuid AND event_type='preview.fiscal_reference'
        AND payload->>'termsRevision'=${String(r.terms_revision)} ORDER BY occurred_at DESC,event_id DESC LIMIT 1`;
    let reference:RecurringPreviewReference|undefined;
    if(references[0]) {
      const parsed=recurringPreviewReferenceSchema.safeParse(references[0].payload);
      if(!parsed.success)throw new RecurringError('La referencia fiscal del previo requiere revisión',422);
      reference=parsed.data;
      const ids=new Set(reference.lines.map(line=>line.lineId));
      if(reference.issuerRfc!==r.issuer_rfc || reference.clientId!==r.terms.clientId
        || reference.termsRevision!==r.terms_revision || ids.size!==reference.lines.length
        || ids.size!==r.terms.lines.length || r.terms.lines.some(line=>!ids.has(line.lineId))) {
        throw new RecurringError('La referencia fiscal no corresponde a las condiciones del periodo',422);
      }
    }
    return {number:r.number,start:r.start.toISOString().slice(0,10),end:r.end.toISOString().slice(0,10),terms:r.terms,
      issuer:{name:r.issuer_name,rfc:r.issuer_rfc,regime:r.issuer_regime,zip:r.issuer_zip},
      client:{name:r.client_name,rfc:r.client_rfc,regime:r.client_regime,zip:r.client_zip,use:r.client_use},
      recipient:r.contact_email?{name:r.contact_name??'',email:r.contact_email}:null,...(reference?{reference}:{})};

}
