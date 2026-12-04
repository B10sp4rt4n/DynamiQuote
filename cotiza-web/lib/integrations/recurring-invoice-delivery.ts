import 'server-only';
import {createHash,randomUUID} from 'node:crypto';
import type {Prisma} from '@prisma/client';
import {z} from 'zod';
import {withRecurringScope,type RecurringActor} from '@/lib/db/recurring-services';
import {readRecurringPreview} from '@/lib/db/recurring-preview';
import {readRecurringInvoice} from '@/lib/db/recurring-invoice-records';
import {readInvoiceDelivery,appendInvoiceDelivery} from '@/lib/db/recurring-invoice-delivery';
import {invoiceDeliveryActionSchema,type InvoiceDeliveryRecord,type InvoiceDeliveryView} from '@/lib/domain/recurring-invoice-delivery';
import {RecurringError,validDate} from '@/lib/domain/recurring-services';
import {readInvoiceIdentity} from '@/lib/domain/invoice-stamp';
import {parseCfdiXml} from '@/lib/pdf/cfdi-xml';
import {renderRecurringStampedInvoice} from '@/lib/pdf/recurring-invoice';
import {resolveResendConfig} from '@/lib/email/resend';
import {isDigestorFiscalEnabledForTenant} from './digestor-fiscal';
import {readRecurringInvoiceObservation} from './recurring-invoice-observation';

type Tx=Prisma.TransactionClient;
const hash=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
async function lock(tx:Tx,actor:RecurringActor,id:string){
 const rows=await tx.$queryRaw<{agreement_id:string}[]>`SELECT agreement_id FROM recurring_agreements
  WHERE tenant_id=${actor.tenantId} AND agreement_id=${id}::uuid FOR UPDATE`;
 if(!rows[0])throw new RecurringError('Acuerdo no encontrado',404);
}
async function state(tx:Tx,actor:RecurringActor,id:string,start:string){
 const base=await readRecurringPreview(tx,actor,id,start),record=await readRecurringInvoice(tx,actor.tenantId,id,start);
 const latest=await readInvoiceDelivery(tx,actor,id,start);
 const email=base.recipient?.email.trim()??'';
 const recipient=base.terms.documents?.delivery==='assigned_contact'&&base.terms.documents.recipientContactId&&z.email().safeParse(email).success
  ?{contactId:base.terms.documents.recipientContactId,name:base.recipient?.name??'',email}:null;
 // The actor comes from the authorized session. Neither To nor CC is accepted
 // from the browser, and the copy is reviewed again immediately before dispatch.
 const users=await tx.$queryRaw<{email:string|null}[]>`SELECT email FROM app_users WHERE user_id=${actor.actorId} AND active=true`;
 const actorEmail=users[0]?.email?.trim()??'';
 const validActorEmail=z.email().safeParse(actorEmail).success;
 const cc=validActorEmail&&actorEmail.toLowerCase()!==recipient?.email.toLowerCase()?[actorEmail]:[];
 let blockedReason:string|null=null;
 let invoice:InvoiceDeliveryView['invoice']=null;
 if(record?.status!=='stamped'||!record.uuid||!record.xmlBase64)blockedReason='El envío se habilita cuando la factura esté timbrada.';
 else {
  const identity=readInvoiceIdentity(record.xmlBase64,record.uuid),cfdi=parseCfdiXml(record.xmlBase64);
  if(identity.emitterRfc!==record.input.emitterRfc||identity.receptorRfc!==record.input.customerRfc)throw new RecurringError('La identidad de la factura requiere revisión',409);
  invoice={uuid:identity.uuid,number:identity.number||identity.uuid,currency:cfdi.moneda,total:cfdi.total};
  const links=await tx.$queryRaw<{replaced:boolean;fiscal_state:string|null}[]>`SELECT
   EXISTS(SELECT 1 FROM recurring_invoice_links child WHERE child.tenant_id=l.tenant_id AND child.replaces_link_id=l.link_id) AS replaced,o.fiscal_state
   FROM recurring_invoice_links l LEFT JOIN LATERAL(SELECT fiscal_state FROM recurring_invoice_observations
    WHERE tenant_id=l.tenant_id AND link_id=l.link_id ORDER BY observed_at DESC,observation_id DESC LIMIT 1) o ON true
   WHERE l.tenant_id=${actor.tenantId} AND l.agreement_id=${id}::uuid AND l.invoice_uuid=${identity.uuid}::uuid`;
  if(!links[0]||links[0].replaced||['cancelled','cancellation_pending'].includes(links[0].fiscal_state??''))blockedReason='La factura fue sustituida o tiene una cancelación registrada. Revisa el documento vigente.';
 }
 const active=await tx.$queryRaw<{client_id:string}[]>`SELECT client_id FROM clients
  WHERE tenant_id=${actor.tenantId} AND client_id=${base.terms.clientId} AND active=true`;
 if(!active.length)blockedReason='La cuenta está inactiva.';
 if(!recipient)blockedReason='Asigna un administrador con correo válido en el acuerdo de esta cuenta.';
 if(!validActorEmail)blockedReason='Completa el correo de tu usuario en Cotiza para recibir la copia del envío.';
 if(latest&&['sending','unknown'].includes(latest.status))blockedReason='Hay un envío pendiente de confirmar. Revisa el registro antes de intentar otro.';
 const confirmationKey=hash(JSON.stringify([actor.tenantId,actor.actorId,id,start,record?.revision,record?.uuid,record?.xmlBase64?hash(Buffer.from(record.xmlBase64,'base64')):null,recipient,cc,latest?.revision??0]));
 const view:InvoiceDeliveryView={recipient,cc,confirmationKey,blockedReason,invoice,delivery:latest?{
  revision:latest.revision,status:latest.status,providerId:latest.providerId,updatedAt:latest.updatedAt,recipient:latest.recipient,cc:latest.cc,updatedBy:latest.updatedBy}:null};
 return {view,record,latest};
}
function date(start:string){return new Intl.DateTimeFormat('es-MX',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(`${start}T00:00:00Z`));}
function checkStart(start:string){if(!validDate(start))throw new RecurringError('Selecciona un periodo válido',422);}
export async function getRecurringInvoiceDelivery(actor:RecurringActor,id:string,start:string){
 checkStart(start);return withRecurringScope(actor,async tx=>(await state(tx,actor,id,start)).view);
}
export async function sendRecurringInvoice(actor:RecurringActor,id:string,raw:unknown){
 const action=invoiceDeliveryActionSchema.parse(raw);
 if(process.env.VERCEL_ENV!=='production'&&!(process.env.VERCEL_ENV===undefined&&process.env.NODE_ENV==='production'&&process.env.APP_ENV==='production'))
  throw new RecurringError('El envío real de facturas está disponible en producción',403);
 if(!isDigestorFiscalEnabledForTenant(actor.tenantId))throw new RecurringError('La facturación no está habilitada para esta empresa',403);
 const first=await withRecurringScope(actor,async tx=>state(tx,actor,id,action.start));
 if(first.view.blockedReason)throw new RecurringError(first.view.blockedReason,409);
 if(action.confirmationKey!==first.view.confirmationKey)throw new RecurringError('La factura, el contacto o el envío cambiaron. Revisa nuevamente el destinatario',409);
 const record=first.record!;
 const observation=await readRecurringInvoiceObservation(actor.tenantId,record.draftId!,record.uuid!.toLowerCase());
 if(['cancelled','cancellation_pending'].includes(observation.fiscalState))throw new RecurringError('La factura tiene una cancelación registrada. Revisa el documento vigente',409);
 const config=await resolveResendConfig();
 if(!config.client||!config.from)throw new RecurringError('El correo de la empresa no está configurado para enviar facturas',503);
 const pdf=await renderRecurringStampedInvoice(record),xml=Buffer.from(record.xmlBase64!,'base64');
 // The reservation is durable before external delivery. Double clicks and old
 // confirmations cannot dispatch twice; no automatic send or retry exists.
 const claimed=await withRecurringScope(actor,async tx=>{
  await lock(tx,actor,id);const current=await state(tx,actor,id,action.start);
  if(current.view.blockedReason||current.view.confirmationKey!==action.confirmationKey)throw new RecurringError('El envío cambió. Actualiza su estado antes de continuar',409);
  return appendInvoiceDelivery(tx,actor,id,{schemaVersion:1,start:action.start,revision:(current.latest?.revision??0)+1,deliveryId:randomUUID(),
   uuid:current.view.invoice!.uuid,status:'sending',recipient:current.view.recipient!,cc:current.view.cc,pdfSha256:hash(pdf),xmlSha256:hash(xml),providerId:null,
   updatedAt:new Date().toISOString(),updatedBy:actor.actorId});
 });
 async function finish(status:InvoiceDeliveryRecord['status'],providerId:string|null){
  return withRecurringScope(actor,async tx=>{
   await lock(tx,actor,id);const latest=await readInvoiceDelivery(tx,actor,id,action.start);
   if(latest?.deliveryId!==claimed.deliveryId||latest.status!=='sending')throw new RecurringError('Consulta el registro de envío',409);
   await appendInvoiceDelivery(tx,actor,id,{...claimed,revision:claimed.revision+1,status,providerId,updatedAt:new Date().toISOString()});
  });
 }
 let status:InvoiceDeliveryRecord['status']='unknown',providerId:string|null=null;
 try {
  const safe=(value:string)=>value.replace(/[\r\n]/g,' ').trim();
  const result=await config.client.emails.send({from:config.from,to:[claimed.recipient.email],...(claimed.cc.length?{cc:claimed.cc}:{}),
   subject:`Factura ${safe(first.view.invoice!.number)} · ${date(action.start)} · ${safe(record.input.emitterName)}`,
   text:`Hola, ${safe(claimed.recipient.name)||'equipo'}.\n\nAdjuntamos la factura del servicio correspondiente a ${date(action.start)} en PDF y XML.\n\nFactura: ${first.view.invoice!.number}\nUUID: ${claimed.uuid}\nTotal: ${new Intl.NumberFormat('es-MX',{style:'currency',currency:first.view.invoice!.currency}).format(first.view.invoice!.total)} ${first.view.invoice!.currency}\n\nSaludos,\n${record.input.emitterName}`,
   attachments:[{filename:`factura_${claimed.uuid}.pdf`,content:pdf,contentType:'application/pdf'},
    {filename:`factura_${claimed.uuid}.xml`,content:xml,contentType:'application/xml'}],
  },{idempotencyKey:`recurring-invoice-${claimed.deliveryId}`});
  if(result.error)status=result.error.statusCode&&result.error.statusCode<500?'failed':'unknown';
  else if(result.data?.id){status='sent';providerId=result.data.id;}
 }catch{/* A lost response may mean accepted mail. Never replay it blindly. */}
 await finish(status,providerId);
 if(status!=='sent')throw new RecurringError(status==='failed'?'El proveedor rechazó el envío. Revisa el correo y vuelve a confirmar.':'No se pudo confirmar el envío. Revisa el registro antes de intentar otro.',502);
 return getRecurringInvoiceDelivery(actor,id,action.start);
}
