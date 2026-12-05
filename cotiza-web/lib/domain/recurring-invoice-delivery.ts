import {z} from 'zod';
import {validDate} from './recurring-services';

export const invoiceDeliveryActionSchema=z.object({start:z.string().refine(validDate),confirmationKey:z.string().regex(/^[a-f0-9]{64}$/),confirm:z.literal(true)}).strict();
const emailMessageSchema=z.object({subject:z.string().min(1),text:z.string().min(1)}).strict();
export type InvoiceDeliveryMessage=z.infer<typeof emailMessageSchema>;
export const invoiceDeliveryRecordSchema=z.object({
 schemaVersion:z.literal(1),start:z.string().refine(validDate),revision:z.number().int().positive(),deliveryId:z.string().uuid(),
 uuid:z.string().uuid(),status:z.enum(['sending','sent','failed','unknown']),
 recipient:z.object({contactId:z.string().min(1),name:z.string(),email:z.string().email()}),
 cc:z.array(z.string().email()).max(1).default([]),
 pdfSha256:z.string().regex(/^[a-f0-9]{64}$/),xmlSha256:z.string().regex(/^[a-f0-9]{64}$/),
 providerId:z.string().nullable(),updatedAt:z.string().datetime(),updatedBy:z.string().min(1),
 message:emailMessageSchema.optional(),
}).strict();
export type InvoiceDeliveryRecord=z.infer<typeof invoiceDeliveryRecordSchema>;
export type InvoiceDeliveryView={
 recipient:InvoiceDeliveryRecord['recipient']|null;cc:string[];confirmationKey:string;blockedReason:string|null;
 invoice:{uuid:string;number:string;currency:string;total:number}|null;
 message?:InvoiceDeliveryMessage|null;
 delivery:Pick<InvoiceDeliveryRecord,'revision'|'status'|'providerId'|'updatedAt'|'recipient'|'cc'|'updatedBy'|'message'>|null;
};

export function buildInvoiceDeliveryMessage({contactName,clientName,emitterName,start,invoice}:{contactName:string;clientName:string;emitterName:string;start:string;invoice:NonNullable<InvoiceDeliveryView['invoice']>}):InvoiceDeliveryMessage {
 const safe=(value:string)=>value.replace(/\s+/g,' ').trim();
 const contact=safe(contactName),company=safe(clientName),issuer=safe(emitterName);
 const recipient=contact||(company?`equipo de ${company}`:'');
 const greeting=recipient?`Hola, ${recipient}.`:'Buen día.';
 const period=new Intl.DateTimeFormat('es-MX',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(`${start}T00:00:00Z`));
 return {
  subject:`Factura ${safe(invoice.number)} · ${period} · ${issuer}`,
  text:`${greeting}\n\nAdjuntamos la factura del servicio correspondiente a ${period} en PDF y XML.\n\nFactura: ${safe(invoice.number)}\nUUID: ${invoice.uuid}\nTotal: ${new Intl.NumberFormat('es-MX',{style:'currency',currency:invoice.currency}).format(invoice.total)} ${invoice.currency}\n\nSaludos,\n${issuer}`,
 };
}
