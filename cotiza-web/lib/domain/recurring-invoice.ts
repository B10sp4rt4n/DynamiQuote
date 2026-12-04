import {z} from 'zod';
import {validDate} from './recurring-services';

const start=z.string().refine(validDate,'Selecciona un periodo válido');
const revision=z.number().int().nonnegative();
const expectedDraftId=z.string().min(1).max(128);
export const recurringInvoiceActionSchema=z.discriminatedUnion('action',[
 z.object({action:z.literal('prepare'),start,expectedRevision:revision,preparationRevision:z.number().int().positive(),
  exchangeRate:z.string().regex(/^\d{1,5}(\.\d{1,6})?$/).refine(v=>Number(v)>0).optional()}).strict(),
 z.object({action:z.literal('stamp'),start,expectedRevision:revision,expectedDraftId,confirm:z.literal(true)}).strict(),
 z.object({action:z.literal('reconcile'),start,expectedDraftId}).strict(),
 z.object({action:z.literal('reopen'),start,expectedRevision:revision}).strict(),
]);
export type RecurringInvoiceAction=z.infer<typeof recurringInvoiceActionSchema>;
export const recurringInvoiceInputSchema=z.object({
 currency:z.enum(['MXN','USD']),exchangeRate:z.string().optional(),
 customerName:z.string().trim().min(1),customerRegimen:z.string().regex(/^\d{3}$/),
 customerRfc:z.string().trim().regex(/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/),customerUseCfdi:z.string().regex(/^[A-Z]{1,2}\d{2}$/),customerZip:z.string().regex(/^\d{5}$/),
 emitterName:z.string().trim().min(1),emitterRegimen:z.string().regex(/^\d{3}$/),emitterRfc:z.string().trim().regex(/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/),
 items:z.array(z.object({sku:z.string().min(1),description:z.string().min(1),quantity:z.number().positive(),unitPrice:z.number().nonnegative(),
  satProductCode:z.string().regex(/^\d{8}$/),unitCode:z.string().regex(/^[A-Za-z0-9]{2,3}$/),taxRate:z.union([z.literal(0),z.literal(0.16)])}).strict()).min(1).max(50),
 notes:z.string(),paymentForm:z.string().regex(/^\d{2}$/),paymentMethod:z.enum(['PUE','PPD']),placeOfIssue:z.string().regex(/^\d{5}$/),
}).strict();
export const recurringInvoiceRecordSchema=z.object({
 schemaVersion:z.literal(1),start,end:start,revision:z.number().int().positive(),preparationRevision:z.number().int().positive(),
 sourceFingerprint:z.string().regex(/^[a-f0-9]{64}$/),catalogVersion:z.string().regex(/^[a-f0-9]{64}$/),
 status:z.enum(['preparing','prepare_failed','discarded','draft','stamping','rejected','stamped']),
 input:recurringInvoiceInputSchema,exchangeRateDate:z.string().nullable(),
 draftId:z.string().nullable(),uuid:z.string().nullable(),xmlBase64:z.string().nullable(),
 missingFields:z.array(z.string()),readyToStamp:z.boolean(),updatedAt:z.string().datetime(),updatedBy:z.string().min(1),
 totals:z.object({subtotal:z.number().nonnegative(),taxes:z.number().nonnegative(),total:z.number().nonnegative()}).nullable(),
}).strict();
export type RecurringInvoiceRecord=z.infer<typeof recurringInvoiceRecordSchema>;
export type RecurringInvoiceView={invoice:Pick<RecurringInvoiceRecord,'start'|'end'|'revision'|'status'|'draftId'|'uuid'|'missingFields'|'readyToStamp'|'totals'|'exchangeRateDate'> & {currency:string}|null};
export function recurringInvoiceView(record:RecurringInvoiceRecord|null):RecurringInvoiceView {
 if(!record)return {invoice:null};
 const {start,end,revision,status,draftId,uuid,missingFields,readyToStamp,totals,exchangeRateDate}=record;
 return {invoice:{start,end,revision,status,draftId,uuid,missingFields,readyToStamp,totals,exchangeRateDate,currency:record.input.currency}};
}
export const nativeRecurringInvoiceId=(agreementId:string,periodStart:string)=>`recurring:${agreementId}:${periodStart}`;
export function nativeRecurringInvoiceDocumentUrl(reference:string){
 const parts=/^recurring:([0-9a-f-]{36}):(\d{4}-\d{2}-\d{2})$/i.exec(reference);
 return parts?`/api/recurring-services/${parts[1]}/invoice?${new URLSearchParams({start:parts[2],document:'pdf'})}`:null;
}
