import {z} from 'zod';
import {validDate} from './recurring-services';

export const invoiceDeliveryActionSchema=z.object({start:z.string().refine(validDate),confirmationKey:z.string().regex(/^[a-f0-9]{64}$/),confirm:z.literal(true)}).strict();
export const invoiceDeliveryRecordSchema=z.object({
 schemaVersion:z.literal(1),start:z.string().refine(validDate),revision:z.number().int().positive(),deliveryId:z.string().uuid(),
 uuid:z.string().uuid(),status:z.enum(['sending','sent','failed','unknown']),
 recipient:z.object({contactId:z.string().min(1),name:z.string(),email:z.string().email()}),
 cc:z.array(z.string().email()).max(1).default([]),
 pdfSha256:z.string().regex(/^[a-f0-9]{64}$/),xmlSha256:z.string().regex(/^[a-f0-9]{64}$/),
 providerId:z.string().nullable(),updatedAt:z.string().datetime(),updatedBy:z.string().min(1),
}).strict();
export type InvoiceDeliveryRecord=z.infer<typeof invoiceDeliveryRecordSchema>;
export type InvoiceDeliveryView={
 recipient:InvoiceDeliveryRecord['recipient']|null;cc:string[];confirmationKey:string;blockedReason:string|null;
 invoice:{uuid:string;number:string;currency:string;total:number}|null;
 delivery:Pick<InvoiceDeliveryRecord,'revision'|'status'|'providerId'|'updatedAt'|'recipient'|'cc'|'updatedBy'>|null;
};
