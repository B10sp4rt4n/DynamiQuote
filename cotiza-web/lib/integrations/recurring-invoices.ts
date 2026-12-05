import 'server-only';
import {createHash,randomUUID} from 'node:crypto';
import type {Prisma} from '@prisma/client';
import {withRecurringScope,type RecurringActor} from '@/lib/db/recurring-services';
import {readRecurringPreview,readPreparedPeriod} from '@/lib/db/recurring-preview';
import {preparationSourceFingerprint} from '@/lib/db/recurring-preparation';
import {readRecurringInvoice,appendRecurringInvoice} from '@/lib/db/recurring-invoice-records';
import {assertPreparationReviewable,preparationSubtotal} from '@/lib/domain/recurring-preparation';
import {RecurringError,validDate} from '@/lib/domain/recurring-services';
import {recurringInvoiceActionSchema,recurringInvoiceInputSchema,recurringInvoiceView,nativeRecurringInvoiceId,
 type RecurringInvoiceRecord,type RecurringInvoiceAction} from '@/lib/domain/recurring-invoice';
import {invoicePartNumbersMatch} from '@/lib/domain/invoice-profile';
import {readInvoiceIdentity} from '@/lib/domain/invoice-stamp';
import {invoiceNetSubtotal} from '@/lib/domain/recurring-billing';
import {exchangeRateDateIsSafe,mexicoDate} from '@/lib/domain/exchange-rate';
import {isPpdCaptureEnabled} from './proposal-payments';
import {DigestorHttpError} from './digestor-error';
import {createBillingDraft,getBillingDraft,getBillingDraftStampResult,isDigestorFiscalEnabledForTenant,stampBillingDraft,validateSatClassifications} from './digestor-fiscal';

type Tx=Prisma.TransactionClient;
async function lock(tx:Tx,actor:RecurringActor,id:string,active=false){
 const rows=await tx.$queryRaw<{status:string}[]>`SELECT status FROM recurring_agreements WHERE tenant_id=${actor.tenantId} AND agreement_id=${id}::uuid FOR UPDATE`;
 if(!rows[0])throw new RecurringError('Acuerdo no encontrado',404);
 if(active&&rows[0].status!=='active')throw new RecurringError('Activa o reanuda el acuerdo antes de facturar',409);
}
async function linked(tx:Tx,actor:RecurringActor,id:string,start:string){
 const rows=await tx.$queryRaw<{present:boolean}[]>`SELECT EXISTS(SELECT 1 FROM recurring_invoice_links WHERE tenant_id=${actor.tenantId}
  AND agreement_id=${id}::uuid AND coverage_start=${start}::date) AS present`;
 return rows[0].present;
}
async function basis(tx:Tx,actor:RecurringActor,id:string,start:string,revision:number){
 const base=await readRecurringPreview(tx,actor,id,start),draft=await readPreparedPeriod(tx,actor.tenantId,id,start);
 if(!draft||draft.revision!==revision||draft.status!=='approved'||!draft.approvedAt||!draft.approvedBy)
  throw new RecurringError('Valida el previo de este periodo antes de generar la prefactura',409);
 assertPreparationReviewable(draft,draft.sourceFingerprint!==preparationSourceFingerprint(base));
 return {base,draft};
}
async function classifications(input:RecurringInvoiceRecord['input'],version?:string){
 const result=await validateSatClassifications(input.items.map((i,index)=>({itemNumber:index+1,satProductCode:i.satProductCode,unitCode:i.unitCode})),version);
 if(!result.valid||!result.catalog?.sourceSha256||version&&result.catalog.sourceSha256!==version)
  throw new RecurringError(result.error??'Revisa las claves SAT vigentes del periodo',422);
 for(const [index,item] of input.items.entries()){
  const row=result.items?.find(r=>r.itemNumber===index+1);
  if(!row?.valid||!row.product?.valid||!row.unit?.valid||row.product.code!==item.satProductCode||row.unit.code!==item.unitCode)
   throw new RecurringError('Alguna clave SAT del periodo no está vigente',422);
 }
 return result.catalog.sourceSha256;
}
function next(actor:RecurringActor,record:RecurringInvoiceRecord,change:Partial<RecurringInvoiceRecord>):RecurringInvoiceRecord {
 return {...record,...change,revision:record.revision+1,updatedAt:new Date().toISOString(),updatedBy:actor.actorId};
}
async function advance(actor:RecurringActor,id:string,record:RecurringInvoiceRecord,change:Partial<RecurringInvoiceRecord>){
 return withRecurringScope(actor,async tx=>{
  await lock(tx,actor,id);
  const current=await readRecurringInvoice(tx,actor.tenantId,id,record.start);
  if(!current||current.revision!==record.revision)throw new RecurringError('La factura cambió. Consulta su estado antes de continuar',409);
  return appendRecurringInvoice(tx,actor,id,next(actor,current,change));
 });
}
async function source(actor:RecurringActor,id:string,action:Extract<RecurringInvoiceAction,{action:'prepare'}>){
 return withRecurringScope(actor,async tx=>{
  await lock(tx,actor,id,true);
  if(await linked(tx,actor,id,action.start))throw new RecurringError('Este periodo ya tiene una factura vinculada',409);
  const current=await readRecurringInvoice(tx,actor.tenantId,id,action.start);
  if((current?.revision??0)!==action.expectedRevision)throw new RecurringError('Actualiza el estado de la factura antes de continuar',409);
  if(current&&(['stamping','stamped'].includes(current.status)||current.status==='preparing'&&Date.now()-Date.parse(current.updatedAt)<120_000))
   throw new RecurringError('Hay una operación en curso. Consulta su estado antes de repetir',409);
  const {base,draft}=await basis(tx,actor,id,action.start,action.preparationRevision);
  if(base.terms.documents?.invoice===false)throw new RecurringError('Habilita factura por periodo en las condiciones del acuerdo',422);
  // basis() requires explicit approval of the fingerprinted period. Use the
  // same audited receiver the operator reviewed in its PDF, without rewriting
  // the commercial account or treating a reference alone as authorization.
  const client=base.reference?.client??base.client;
  if(base.reference)for(const key of ['rfc','regime','zip','use'] as const){
   const current=base.client[key]?.trim().toUpperCase();
   if(current&&current!==client[key]?.trim().toUpperCase())throw new RecurringError('Los datos fiscales de la cuenta difieren del receptor del previo. Revisa la referencia y valida nuevamente el periodo',409);
  }
  const parsed=recurringInvoiceInputSchema.safeParse({currency:base.terms.currency,
   ...(action.exchangeRate?{exchangeRate:action.exchangeRate}:{}),
   customerName:client.name,customerRegimen:client.regime,customerRfc:client.rfc?.trim().toUpperCase(),customerUseCfdi:client.use,customerZip:client.zip,
   emitterName:base.issuer.name,emitterRegimen:base.issuer.regime,emitterRfc:base.issuer.rfc?.trim().toUpperCase(),placeOfIssue:base.issuer.zip,
   paymentMethod:draft.paymentMethod,paymentForm:draft.paymentForm,
   notes:[draft.notes,`Acuerdo ${base.number}. Cobertura: ${base.start} a ${base.end} (fin exclusivo).`].filter(Boolean).join('\n\n'),
   items:draft.lines.map(l=>({sku:l.sku,description:l.description,quantity:Number(l.quantity),unitPrice:Number(l.unitPrice),satProductCode:l.claveProdServ,unitCode:l.claveUnidad,taxRate:Number(draft.vatRate)}))});
  if(!parsed.success){
   const labels:Record<string,string>={customerName:'nombre fiscal del receptor',customerRfc:'RFC del receptor',customerRegimen:'régimen fiscal del receptor',customerUseCfdi:'uso CFDI',customerZip:'código postal del receptor',
    emitterName:'nombre fiscal del emisor',emitterRegimen:'régimen fiscal del emisor',emitterRfc:'RFC del emisor',placeOfIssue:'código postal de expedición',currency:'moneda',items:'partidas y claves fiscales',paymentMethod:'método de pago',paymentForm:'forma de pago'};
   const fields=[...new Set(parsed.error.issues.map(issue=>labels[String(issue.path[0])]??'datos de la factura'))];
   throw new RecurringError(`Completa o corrige antes de facturar: ${fields.join(', ')}`,422);
  }
  const input=parsed.data;
  if(input.paymentMethod==='PPD'&&!isPpdCaptureEnabled())throw new RecurringError('PPD aún no está habilitado',403);
  if(input.currency==='USD'&&!action.exchangeRate)throw new RecurringError('Captura el tipo de cambio de emisión para la factura USD',422);
  if(input.currency==='MXN'&&action.exchangeRate&&Number(action.exchangeRate)!==1)throw new RecurringError('Una factura MXN no convierte sus importes',422);
  return {base,draft,input,current};
 });
}
export async function getRecurringInvoice(actor:RecurringActor,id:string,start:string){
 if(!validDate(start))throw new RecurringError('Selecciona un periodo válido',422);
 return withRecurringScope(actor,async tx=>{
  await readRecurringPreview(tx,actor,id,start);
  return readRecurringInvoice(tx,actor.tenantId,id,start);
 });
}
async function prepare(actor:RecurringActor,id:string,action:Extract<RecurringInvoiceAction,{action:'prepare'}>){
 const first=await source(actor,id,action),catalogVersion=await classifications(first.input);
 // Recheck permissions, revision and fiscal source after the external catalogue read.
 const current=await source(actor,id,action);
 if(JSON.stringify(current.input)!==JSON.stringify(first.input))throw new RecurringError('Los datos fiscales cambiaron; revisa el periodo',409);
 const record=await withRecurringScope(actor,async tx=>{
  await lock(tx,actor,id,true);
  const saved=await readRecurringInvoice(tx,actor.tenantId,id,action.start);
  if((saved?.revision??0)!==action.expectedRevision||await linked(tx,actor,id,action.start))throw new RecurringError('La factura cambió; consulta el estado antes de continuar',409);
  const checked=await basis(tx,actor,id,action.start,action.preparationRevision);
  if(preparationSourceFingerprint(checked.base)!==preparationSourceFingerprint(current.base))throw new RecurringError('Los datos de origen cambiaron',409);
  return appendRecurringInvoice(tx,actor,id,{schemaVersion:1,start:action.start,end:current.base.end,revision:action.expectedRevision+1,
   preparationRevision:current.draft.revision,sourceFingerprint:current.draft.sourceFingerprint,catalogVersion,input:current.input,
   exchangeRateDate:current.input.currency==='USD'?mexicoDate():null,status:'preparing',draftId:null,uuid:null,xmlBase64:null,missingFields:[],readyToStamp:false,
   totals:null,updatedAt:new Date().toISOString(),updatedBy:actor.actorId});
 });
 try{
  const draft=await createBillingDraft(record.input);
  const expectedSubtotal=Number(preparationSubtotal(current.draft.lines));
  if(!draft.id||!Number.isFinite(draft.total)||Math.abs(draft.subtotal-expectedSubtotal)>0.01||
   Math.abs(draft.taxes-expectedSubtotal*Number(current.draft.vatRate))>0.02||Math.abs(draft.total-draft.subtotal-draft.taxes)>0.01)throw Error('Respuesta fiscal incompleta o importes distintos');
  return await advance(actor,id,record,{status:'draft',draftId:draft.id,missingFields:draft.missingFields,readyToStamp:draft.readyToStamp,
   totals:{subtotal:draft.subtotal,taxes:draft.taxes,total:draft.total}});
 }catch{
  // Creating a draft never stamps it. A retry may leave a remote draft unlinked,
  // but only the locally committed draft can ever be submitted for stamping.
  await advance(actor,id,record,{status:'prepare_failed'}).catch(()=>null);
  throw new RecurringError('No se pudo confirmar la prefactura. Actualiza su estado antes de volver a prepararla; no se solicitó timbrado',502);
 }
}
async function complete(actor:RecurringActor,id:string,record:RecurringInvoiceRecord,uuid:string,xmlBase64:string){
 const h=readInvoiceIdentity(xmlBase64,uuid);
 const subtotal=preparationSubtotal(record.input.items.map((l,index)=>({lineId:String(index),sku:l.sku,description:l.description,quantity:String(l.quantity),unitPrice:String(l.unitPrice),claveProdServ:l.satProductCode,claveUnidad:l.unitCode,unidad:null,objetoImp:'02'})));
 if(h.emitterRfc!==record.input.emitterRfc||h.receptorRfc!==record.input.customerRfc||h.currency!==record.input.currency||invoiceNetSubtotal(h.subtotal,h.discount)!==subtotal)
  throw new RecurringError('El XML no coincide con la identidad o el importe del periodo; consulta el resultado antes de continuar',502);
 return withRecurringScope(actor,async tx=>{
  await lock(tx,actor,id);
  const current=await readRecurringInvoice(tx,actor.tenantId,id,record.start);
  if(current?.status==='stamped'&&current.draftId===record.draftId&&current.uuid?.toLowerCase()===h.uuid)return current;
  if(!current||current.revision!==record.revision||current.status!=='stamping'||!current.draftId)throw new RecurringError('El estado fiscal cambió; consulta el resultado',409);
  // Shared agreement lock serializes native emission against historical manual links.
  if(await linked(tx,actor,id,record.start))throw new RecurringError('El periodo ya tiene otra factura. Conserva el resultado para conciliación',409);
  const linkId=randomUUID();
  await tx.$executeRaw`INSERT INTO recurring_invoice_links(tenant_id,agreement_id,coverage_start,coverage_end,link_id,invoice_uuid,proposal_id,draft_id,document_sha256,snapshot,evidence,replaces_link_id,created_by)
   VALUES(${actor.tenantId},${id}::uuid,${record.start}::date,${record.end}::date,${linkId}::uuid,${h.uuid}::uuid,${nativeRecurringInvoiceId(id,record.start)},${current.draftId},
   ${createHash('sha256').update(Buffer.from(xmlBase64,'base64')).digest('hex')},${JSON.stringify({...h,subtotal})}::jsonb,
   ${`Emitida desde el previo validado del periodo, revisión ${record.preparationRevision}`},NULL,${actor.actorId})`;
  return appendRecurringInvoice(tx,actor,id,next(actor,current,{status:'stamped',uuid:h.uuid,xmlBase64,readyToStamp:false}));
 });
}
async function stamp(actor:RecurringActor,id:string,action:Extract<RecurringInvoiceAction,{action:'stamp'}>){
 const record=await getRecurringInvoice(actor,id,action.start);
 if(!record||record.revision!==action.expectedRevision||record.draftId!==action.expectedDraftId||!['draft','rejected'].includes(record.status))throw new RecurringError('Actualiza y revisa la prefactura antes de timbrar',409);
 if(record.input.currency==='USD'&&record.exchangeRateDate!==mexicoDate())throw new RecurringError('Cambió el día de emisión. Regenera la prefactura con el tipo de cambio del día',409);
 if(record.input.paymentMethod==='PPD'&&!isPpdCaptureEnabled())throw new RecurringError('PPD aún no está habilitado',403);
 await classifications(record.input,record.catalogVersion);
 const remote=await getBillingDraft(record.draftId!);
 if(record.input.currency==='USD' && (remote.placeOfIssue !== record.input.placeOfIssue ||
   !exchangeRateDateIsSafe(record.exchangeRateDate,remote.placeOfIssueTimezone)))
  throw new RecurringError('La fecha local de expedición no coincide con la fecha del tipo de cambio. Espera a que coincidan y vuelve a revisar la prefactura; no se envió al PAC.',409);
 const expected=record.input.items.map((l,i)=>({itemNumber:i+1,sku:l.sku,description:l.description,quantity:l.quantity,priceUnit:l.unitPrice}));
 if(!remote.readyToStamp||remote.missingFields.length||!invoicePartNumbersMatch(expected,remote.items)||!record.totals||
   remote.subtotal!==record.totals.subtotal||remote.taxes!==record.totals.taxes||remote.total!==record.totals.total)
  throw new RecurringError('La prefactura cambió o tiene datos pendientes. Regénérala y revísala antes de timbrar',409);
 const claimed=await withRecurringScope(actor,async tx=>{
  await lock(tx,actor,id,true);
  const current=await readRecurringInvoice(tx,actor.tenantId,id,action.start);
  if(!current||current.revision!==record.revision||await linked(tx,actor,id,action.start))throw new RecurringError('Hay otra operación fiscal para este periodo',409);
  const checked=await basis(tx,actor,id,action.start,record.preparationRevision);
  if(preparationSourceFingerprint(checked.base)!==record.sourceFingerprint)throw new RecurringError('Cambió el origen fiscal. Revisa el periodo',409);
  return appendRecurringInvoice(tx,actor,id,next(actor,current,{status:'stamping',readyToStamp:false}));
 });
 try{
  const result=await stampBillingDraft(claimed.draftId!,record.input.currency==='USD'?record.exchangeRateDate??undefined:undefined);
  if(result.ok&&result.uuid&&result.xmlBase64)return await complete(actor,id,claimed,result.uuid,result.xmlBase64);
  if(!result.ok&&result.draft.stampStatus==='rejected'&&!result.uuid&&!result.xmlBase64)
   return await advance(actor,id,claimed,{status:'rejected',missingFields:[result.rejectionMessage??'El PAC rechazó el timbrado'],readyToStamp:false});
 }catch(error){
  if(error instanceof DigestorHttpError&&error.status===422&&error.code==='LOCAL_ISSUE_DATE_CHANGED'){
   await advance(actor,id,claimed,{status:'draft',readyToStamp:false});
   throw new RecurringError('Cambió el día local de emisión. Actualiza el tipo de cambio y revisa la prefactura. No se envió al PAC',409);
  }
  /* An uncertain response never releases the stamp reservation. */
 }
 throw new RecurringError('Resultado del timbrado pendiente. Usa Consultar resultado; no repitas el timbrado',502);
}
async function reconcile(actor:RecurringActor,id:string,action:Extract<RecurringInvoiceAction,{action:'reconcile'}>){
 const record=await getRecurringInvoice(actor,id,action.start);
 if(!record||record.draftId!==action.expectedDraftId)throw new RecurringError('La prefactura cambió; actualiza antes de consultar',409);
 if(record.status==='stamped')return record;
 if(record.status!=='stamping')throw new RecurringError('No hay un timbrado pendiente de conciliar',409);
 const result=await getBillingDraftStampResult(record.draftId!);
 if(result.stampStatus==='stamped'&&result.uuid&&result.xmlBase64)return complete(actor,id,record,result.uuid,result.xmlBase64);
 if(result.stampStatus==='rejected'&&!result.uuid&&!result.xmlBase64)return advance(actor,id,record,{status:'rejected',readyToStamp:false});
 throw new RecurringError('El resultado sigue pendiente. Consulta nuevamente; no se solicitó otro timbre',409);
}
async function reopen(actor:RecurringActor,id:string,action:Extract<RecurringInvoiceAction,{action:'reopen'}>){
 return withRecurringScope(actor,async tx=>{
  await lock(tx,actor,id,true);
  const record=await readRecurringInvoice(tx,actor.tenantId,id,action.start);
  if(!record||record.revision!==action.expectedRevision||['stamping','stamped'].includes(record.status)||await linked(tx,actor,id,action.start))
   throw new RecurringError('Una factura emitida o con timbrado pendiente requiere conciliación o corrección fiscal',409);
  if(record.status==='preparing'&&Date.now()-Date.parse(record.updatedAt)<120_000)throw new RecurringError('Espera a que termine la preparación y consulta su estado',409);
  return appendRecurringInvoice(tx,actor,id,next(actor,record,{status:'discarded',draftId:null,readyToStamp:false,totals:null,missingFields:[]}));
 });
}
export async function actOnRecurringInvoice(actor:RecurringActor,id:string,raw:unknown){
 if(!isDigestorFiscalEnabledForTenant(actor.tenantId))throw new RecurringError('La facturación no está habilitada para esta empresa',403);
 const action=recurringInvoiceActionSchema.parse(raw);
 const record=action.action==='prepare'?await prepare(actor,id,action):action.action==='stamp'?await stamp(actor,id,action):action.action==='reopen'?await reopen(actor,id,action):await reconcile(actor,id,action);
 return recurringInvoiceView(record);
}
