import 'server-only';
import {createHash,randomUUID} from 'node:crypto';
import type {Prisma} from '@prisma/client';
import {z} from 'zod';
import {withRecurringScope,withRecurringPreparationScope,type RecurringActor} from './recurring-services';
import {readRecurringPreview,readPreparedPeriod,type RecurringPreview} from './recurring-preview';
import {recurringInvoiceReserved} from './recurring-invoice-records';
import {RECURRING_TENANT_ID,RecurringError,planPeriods,recurringCalendarStart,todayInZone,type RecurringTerms} from '@/lib/domain/recurring-services';
import {assertPreparationReviewable,preparationActionSchema,preparationPolicySchema,preparedPeriodSchema,preparationSubtotal,
 type PreparationAction,type PreparationFiscalSuggestion,type PreparationPolicy,type PreparedPeriod,type PreparationWorkspace} from '@/lib/domain/recurring-preparation';
import {recurringPreviewReferenceSchema} from '@/lib/domain/recurring-preview';

type Tx=Prisma.TransactionClient;
type Agreement={revision:number;status:string;terms:RecurringTerms;generation_floor:Date|null};
const policyRecord=preparationPolicySchema.extend({revision:z.number().int().positive()});
const civil=(v:Date|string)=>typeof v==='string'?v.slice(0,10):v.toISOString().slice(0,10);
export const recurringSchedulerEnabled=()=>process.env.COTIZA_RECURRING_AUTO_PREPARE_ENABLED==='true';
function canonical(value:unknown):unknown {
 if(Array.isArray(value))return value.map(canonical);
 if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)]));
 return value;
}
export function preparationSourceFingerprint(base:RecurringPreview):string {
 const source={...base};delete source.preparation;
 return createHash('sha256').update(JSON.stringify(canonical(source))).digest('hex');
}
async function agreement(tx:Tx,actor:RecurringActor,id:string,lock=false):Promise<Agreement> {
 const rows=lock?await tx.$queryRaw<Agreement[]>`SELECT revision,status,terms,generation_floor FROM recurring_agreements WHERE tenant_id=${actor.tenantId} AND agreement_id=${id}::uuid FOR UPDATE`
  :await tx.$queryRaw<Agreement[]>`SELECT revision,status,terms,generation_floor FROM recurring_agreements WHERE tenant_id=${actor.tenantId} AND agreement_id=${id}::uuid`;
 if(!rows[0])throw new RecurringError('Acuerdo no encontrado',404);return rows[0];
}
async function policy(tx:Tx,actor:RecurringActor,id:string) {
 const rows=await tx.$queryRaw<{payload:unknown}[]>`SELECT payload FROM recurring_events WHERE tenant_id=${actor.tenantId} AND agreement_id=${id}::uuid
   AND event_type='agreement.preparation_policy' ORDER BY (payload->>'revision')::int DESC LIMIT 1`;
 if(!rows[0])return null;
 const parsed=policyRecord.safeParse(rows[0].payload);if(!parsed.success)throw new RecurringError('La configuración de preparación requiere revisión',422);return parsed.data;
}
async function append(tx:Tx,actor:RecurringActor,id:string,type:string,payload:unknown){
 await tx.$executeRaw`INSERT INTO recurring_events(event_id,tenant_id,agreement_id,event_type,actor_id,payload)
  VALUES(${randomUUID()}::uuid,${actor.tenantId},${id}::uuid,${type},${actor.actorId},${JSON.stringify(payload)}::jsonb)`;
}
function initialDraft(base:RecurringPreview,termsRevision:number,settings:Pick<PreparationPolicy,'vatRate'|'paymentMethod'|'paymentForm'>,actorId:string,revision=1,mode:PreparedPeriod['mode']='automatic'):PreparedPeriod {
 const references=new Map(base.reference?.lines.map(l=>[l.lineId,l]));
 const month=new Intl.DateTimeFormat('es-MX',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(base.start+'T00:00:00Z')).replace(' de ',' ');
 return preparedPeriodSchema.parse({schemaVersion:1,start:base.start,end:base.end,termsRevision,revision,mode,status:'pending_review',vatRate:settings.vatRate,
  paymentMethod:settings.paymentMethod??null,paymentForm:settings.paymentForm??null,
  lines:base.terms.lines.map(line=>{const ref=references.get(line.lineId);return {lineId:line.lineId,sku:ref?.sku??line.sku,description:ref?.description??line.description,
   quantity:line.quantity,unitPrice:line.unitPrice,claveProdServ:ref?.claveProdServ??null,claveUnidad:ref?.claveUnidad??null,unidad:ref?.unidad??null,objetoImp:ref?.objetoImp??'02'};}),
  notes:base.reference?`${base.reference.observationPrefix}, ${month}.`:`Periodo: ${base.start} a ${new Date(Date.parse(base.end+'T00:00:00Z')-86400000).toISOString().slice(0,10)}.`,
  sourceFingerprint:preparationSourceFingerprint(base),updatedAt:new Date().toISOString(),updatedBy:actorId,approvedAt:null,approvedBy:null});
}
async function isLinked(tx:Tx,actor:RecurringActor,id:string,start:string){
 const found=await tx.$queryRaw<{present:boolean}[]>`SELECT EXISTS(SELECT 1 FROM recurring_invoice_links WHERE tenant_id=${actor.tenantId}
  AND agreement_id=${id}::uuid AND coverage_start=${start}::date) AS present`;return found[0].present;
}
/** Historical classifications are suggestions, never an approval or a replacement for the period's own fiscal reference. */
async function previousFiscalSuggestion(tx:Tx,actor:RecurringActor,id:string,revision:number,base:RecurringPreview,draft:PreparedPeriod):Promise<PreparationFiscalSuggestion|undefined>{
 if(draft.status!=='pending_review'||draft.mode!=='manual'||!draft.lines.some(line=>!line.claveProdServ||!line.claveUnidad))return;
 const rows=await tx.$queryRaw<{payload:unknown;snapshot:RecurringTerms;terms_revision:number}[]>`SELECT e.payload,v.snapshot,v.terms_revision
  FROM recurring_events e JOIN recurring_agreement_versions v ON v.tenant_id=e.tenant_id AND v.agreement_id=e.agreement_id
   AND v.terms_revision::text=e.payload->>'termsRevision'
  WHERE e.tenant_id=${actor.tenantId} AND e.agreement_id=${id}::uuid AND e.event_type='preview.fiscal_reference'
   AND v.terms_revision<${revision} ORDER BY v.terms_revision DESC,e.occurred_at DESC,e.event_id DESC LIMIT 1`;
 const row=rows[0],parsed=recurringPreviewReferenceSchema.safeParse(row?.payload);
 if(!row||!parsed.success)return;
 const ref=parsed.data,normalize=(value:string|null|undefined)=>value?.trim().toUpperCase()??'';
 if(ref.termsRevision!==row.terms_revision||ref.clientId!==base.terms.clientId||row.snapshot.clientId!==base.terms.clientId||normalize(ref.issuerRfc)!==normalize(base.issuer.rfc))return;
 for(const key of ['rfc','regime','zip','use'] as const)if(normalize(base.client[key])&&normalize(base.client[key])!==normalize(ref.client[key]))return;
 const signature=(lines:RecurringTerms['lines'])=>JSON.stringify(lines.map(l=>[l.lineId,l.sku,l.description,l.quantity,l.unitPrice]).sort((a,b)=>String(a[0]).localeCompare(String(b[0]))));
 if(signature(row.snapshot.lines)!==signature(base.terms.lines)||ref.lines.length!==base.terms.lines.length||draft.lines.length!==base.terms.lines.length)return;
 const refs=new Map(ref.lines.map(line=>[line.lineId,line]));
 if(refs.size!==ref.lines.length)return;
 for(const line of base.terms.lines){const historical=refs.get(line.lineId),prepared=draft.lines.find(item=>item.lineId===line.lineId);
  if(!historical||!prepared||historical.sku!==line.sku||historical.description!==line.description||historical.objetoImp!=='02'||prepared.sku!==line.sku||prepared.description!==line.description)return;
 }
 return {sourceFolio:ref.source.folio,lines:ref.lines.map(line=>({lineId:line.lineId,claveProdServ:line.claveProdServ,claveUnidad:line.claveUnidad,unidad:line.unidad??null}))};
}
async function workspace(tx:Tx,actor:RecurringActor,id:string):Promise<PreparationWorkspace>{
 await agreement(tx,actor,id);
 const config=await policy(tx,actor,id),rows=await tx.$queryRaw<{start:Date;end:Date;prepare_on:Date;terms_revision:number}[]>`
  SELECT coverage_start AS start,coverage_end AS end,prepare_on,terms_revision FROM recurring_periods
  WHERE tenant_id=${actor.tenantId} AND agreement_id=${id}::uuid ORDER BY coverage_start DESC LIMIT 24`;
 const periods=[];
 for(const row of rows.reverse()){
  const start=civil(row.start),base=await readRecurringPreview(tx,actor,id,start),draft=await readPreparedPeriod(tx,actor.tenantId,id,start);
  const invoiceLinked=await isLinked(tx,actor,id,start),invoicePrepared=await recurringInvoiceReserved(tx,actor.tenantId,id,start),sourceChanged=!!draft&&draft.sourceFingerprint!==preparationSourceFingerprint(base);
  const fiscalSuggestion=draft&&!invoiceLinked&&!invoicePrepared&&!sourceChanged?await previousFiscalSuggestion(tx,actor,id,row.terms_revision,base,draft):undefined;
  periods.push({start,end:civil(row.end),prepareOn:civil(row.prepare_on),termsRevision:row.terms_revision,invoiceLinked,invoicePrepared,draft,sourceChanged,...(fiscalSuggestion?{fiscalSuggestion}:{}),
   subtotal:draft?preparationSubtotal(draft.lines):preparationSubtotal(initialDraft(base,row.terms_revision,config??{vatRate:'0.16'},actor.actorId).lines),currency:base.terms.currency});
 }
 return {policy:config?{enabled:config.enabled,vatRate:config.vatRate,paymentMethod:config.paymentMethod,paymentForm:config.paymentForm}:null,policyRevision:config?.revision??0,periods,schedulerEnabled:recurringSchedulerEnabled()};
}
export async function getRecurringPreparation(actor:RecurringActor,id:string){return withRecurringScope(actor,tx=>workspace(tx,actor,id));}

/** Idempotent: any saved draft, especially a manual takeover or approval, always wins over automation. */
async function prepareDue(tx:Tx,actor:RecurringActor,id:string,row:Agreement,config:PreparationPolicy,at=new Date()){
 if(!config.enabled||row.status!=='active')return {prepared:0,planned:0};
 const today=todayInZone(row.terms.timezone,at),last=await tx.$queryRaw<{end:Date|null}[]>`SELECT max(coverage_end) AS end FROM recurring_periods WHERE tenant_id=${actor.tenantId} AND agreement_id=${id}::uuid`;
 let cursor=last[0]?.end?civil(last[0].end):recurringCalendarStart(row.terms)!;
 if(row.generation_floor&&cursor<civil(row.generation_floor))cursor=civil(row.generation_floor);
 let planned=0,prepared=0;
 for(let i=0;i<24&&cursor<=today;i++){
  const versions=await tx.$queryRaw<{terms_revision:number;snapshot:RecurringTerms}[]>`SELECT terms_revision,snapshot FROM recurring_agreement_versions
   WHERE tenant_id=${actor.tenantId} AND agreement_id=${id}::uuid AND effective_from<=${cursor}::date ORDER BY terms_revision DESC LIMIT 1`;
  const source=versions[0];if(!source||source.snapshot.endsOn&&cursor>=source.snapshot.endsOn)break;
  const next=planPeriods(source.snapshot,cursor,1)[0];if(next.prepareOn>today)break;
  planned+=await tx.$executeRaw`INSERT INTO recurring_periods(tenant_id,agreement_id,coverage_start,coverage_end,prepare_on,due_on,terms_revision,created_by)
   VALUES(${actor.tenantId},${id}::uuid,${next.start}::date,${next.end}::date,${next.prepareOn}::date,${next.dueOn}::date,${source.terms_revision},${actor.actorId}) ON CONFLICT DO NOTHING`;
  cursor=next.end;
 }
 if(planned)await append(tx,actor,id,'periods.auto_planned',{asOf:today,added:planned});
 const due=await tx.$queryRaw<{start:Date;terms_revision:number}[]>`SELECT coverage_start AS start,terms_revision FROM recurring_periods
  WHERE tenant_id=${actor.tenantId} AND agreement_id=${id}::uuid AND prepare_on<=${today}::date
  AND NOT EXISTS(SELECT 1 FROM recurring_events e WHERE e.tenant_id=recurring_periods.tenant_id AND e.agreement_id=recurring_periods.agreement_id
   AND e.event_type='period.preparation' AND e.payload->>'start'=recurring_periods.coverage_start::text)
  AND NOT EXISTS(SELECT 1 FROM recurring_invoice_links l WHERE l.tenant_id=recurring_periods.tenant_id AND l.agreement_id=recurring_periods.agreement_id
   AND l.coverage_start=recurring_periods.coverage_start) ORDER BY coverage_start LIMIT 24`;
 for(const period of due){
  const start=civil(period.start);
  if(row.generation_floor&&start<civil(row.generation_floor)||await isLinked(tx,actor,id,start)||await recurringInvoiceReserved(tx,actor.tenantId,id,start)||await readPreparedPeriod(tx,actor.tenantId,id,start))continue;
  const base=await readRecurringPreview(tx,actor,id,start),draft=initialDraft(base,period.terms_revision,config,actor.actorId);
  await append(tx,actor,id,'period.preparation',draft);prepared++;
 }
 return {prepared,planned};
}
export async function actOnRecurringPreparation(actor:RecurringActor,id:string,input:PreparationAction){
 const action=preparationActionSchema.parse(input);
 return withRecurringScope(actor,async tx=>{
  const row=await agreement(tx,actor,id,true);
  if(row.status!=='active')throw new RecurringError('Activa o reanuda el acuerdo antes de preparar o editar sus periodos',409);
  const config=await policy(tx,actor,id);
  if(action.action==='policy'){
   if(row.revision!==action.expectedAgreementRevision||(config?.revision??0)!==action.expectedPolicyRevision)throw new RecurringError('La configuración cambió. Actualiza antes de guardar',409);
   await append(tx,actor,id,'agreement.preparation_policy',{...action.policy,revision:(config?.revision??0)+1});
   await prepareDue(tx,actor,id,row,action.policy);
  }else{
   if(await isLinked(tx,actor,id,action.start))throw new RecurringError('Este periodo ya tiene una factura vinculada; sus cambios requieren el flujo de corrección fiscal',409);
   if(await recurringInvoiceReserved(tx,actor.tenantId,id,action.start))throw new RecurringError('Este periodo ya tiene una prefactura fiscal. Conserva su revisión y consulta la facturación del periodo',409);
   const base=await readRecurringPreview(tx,actor,id,action.start),current=await readPreparedPeriod(tx,actor.tenantId,id,action.start);
   if((current?.revision??0)!==action.expectedRevision)throw new RecurringError('El borrador cambió. Actualiza antes de continuar',409);
   const rows=await tx.$queryRaw<{terms_revision:number}[]>`SELECT terms_revision FROM recurring_periods WHERE tenant_id=${actor.tenantId} AND agreement_id=${id}::uuid AND coverage_start=${action.start}::date`;
   let draft=current??initialDraft(base,rows[0].terms_revision,config??{vatRate:'0.16'},actor.actorId);
   if(action.action==='reset')draft=initialDraft(base,rows[0].terms_revision,config??draft,actor.actorId,draft.revision,'manual');
   if(action.action==='takeover')draft={...draft,mode:'manual',status:'pending_review',approvedAt:null,approvedBy:null};
   if(action.action==='save'||action.action==='save_and_approve'){
    if(draft.mode!=='manual'||draft.status!=='pending_review')throw new RecurringError('Toma control del borrador antes de editarlo',409);
    draft={...draft,vatRate:action.vatRate,lines:action.lines,notes:action.notes,paymentMethod:action.paymentMethod===undefined?draft.paymentMethod:action.paymentMethod,paymentForm:action.paymentForm===undefined?draft.paymentForm:action.paymentForm,status:'pending_review',approvedAt:null,approvedBy:null};
   }
   if(action.action==='approve'||action.action==='save_and_approve'){
    assertPreparationReviewable(draft,draft.sourceFingerprint!==preparationSourceFingerprint(base));
    draft={...draft,status:'approved',approvedAt:new Date().toISOString(),approvedBy:actor.actorId};
   }
   draft=preparedPeriodSchema.parse({...draft,revision:(current?.revision??0)+1,updatedAt:new Date().toISOString(),updatedBy:actor.actorId});
   await append(tx,actor,id,'period.preparation',draft);
  }
  return workspace(tx,actor,id);
 });
}
export async function prepareRecurringAutomatically(at=new Date()){
 const actor={tenantId:RECURRING_TENANT_ID,actorId:'system:recurring-preparation'};
 return withRecurringPreparationScope(async tx=>{
  const rows=await tx.$queryRaw<{agreement_id:string}[]>`SELECT a.agreement_id FROM recurring_agreements a
   JOIN LATERAL(SELECT payload FROM recurring_events e WHERE e.tenant_id=a.tenant_id AND e.agreement_id=a.agreement_id
    AND e.event_type='agreement.preparation_policy' ORDER BY (payload->>'revision')::int DESC LIMIT 1) p ON true
   WHERE a.tenant_id=${actor.tenantId} AND a.status='active' AND p.payload->>'enabled'='true' ORDER BY a.agreement_id LIMIT 10`;
  let prepared=0,planned=0;
  for(const item of rows){const row=await agreement(tx,actor,item.agreement_id,true),config=await policy(tx,actor,item.agreement_id);
   if(!config)continue;const result=await prepareDue(tx,actor,item.agreement_id,row,config,at);prepared+=result.prepared;planned+=result.planned;}
  return {agreements:rows.length,prepared,planned};
 });
}
