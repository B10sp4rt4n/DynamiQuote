import {z} from 'zod';
import {RecurringError,validDate} from './recurring-services';
import {recurringPeriodSubtotal} from './recurring-billing';

const date=z.string().refine(validDate,'Fecha inválida');
const decimal=z.string().regex(/^(0|[1-9]\d{0,7})(\.\d{1,4})?$/);
export const preparationLineSchema=z.object({
 lineId:z.string().min(1).max(100),sku:z.string().max(100).nullable(),description:z.string().min(1).max(500),
 quantity:decimal.refine(v=>/[1-9]/.test(v),'Cantidad mayor a cero'),unitPrice:decimal,
 claveProdServ:z.string().regex(/^\d{8}$/).nullable(),claveUnidad:z.string().regex(/^[A-Za-z0-9]{2,3}$/).nullable(),
 unidad:z.string().max(50).nullable(),objetoImp:z.literal('02'),
}).strict();
const lines=z.array(preparationLineSchema).min(1).max(50).refine(v=>new Set(v.map(l=>l.lineId)).size===v.length,'Partidas duplicadas');
const rate=z.enum(['0','0.16']);
const paymentMethod=z.enum(['PUE','PPD']).nullable();
const paymentForm=z.enum(['01','02','03','04','05','06','08','12','13','14','15','17','23','24','25','26','27','28','29','30','31','99']).nullable();
export const preparationPolicySchema=z.object({enabled:z.boolean(),vatRate:rate,paymentMethod:paymentMethod.optional(),paymentForm:paymentForm.optional()}).strict();
export type PreparationPolicy=z.infer<typeof preparationPolicySchema>;
export const preparedPeriodSchema=z.object({
 schemaVersion:z.literal(1),start:date,end:date,termsRevision:z.number().int().positive(),revision:z.number().int().positive(),
 mode:z.enum(['automatic','manual']),status:z.enum(['pending_review','approved']),vatRate:rate,
 paymentMethod,paymentForm,
 lines,notes:z.string().max(1000),sourceFingerprint:z.string().regex(/^[a-f0-9]{64}$/),
 updatedAt:z.string().datetime(),updatedBy:z.string().min(1),approvedAt:z.string().datetime().nullable(),approvedBy:z.string().nullable(),
}).strict();
export type PreparedPeriod=z.infer<typeof preparedPeriodSchema>;
export type PreparationLine=z.infer<typeof preparationLineSchema>;
export type PreparationFiscalSuggestion={sourceFolio:string;lines:{lineId:string;claveProdServ:string;claveUnidad:string;unidad:string|null}[]};
export type PreparationPeriodView={start:string;end:string;prepareOn:string;termsRevision:number;invoiceLinked:boolean;invoicePrepared?:boolean;
 draft:PreparedPeriod|null;sourceChanged:boolean;subtotal:string;currency:string|null;fiscalSuggestion?:PreparationFiscalSuggestion};
export type PreparationWorkspace={policy:PreparationPolicy|null;policyRevision:number;periods:PreparationPeriodView[];schedulerEnabled:boolean};
export const preparationActionSchema=z.discriminatedUnion('action',[
 z.object({action:z.literal('policy'),expectedAgreementRevision:z.number().int().positive(),expectedPolicyRevision:z.number().int().nonnegative(),policy:preparationPolicySchema}).strict(),
 z.object({action:z.enum(['takeover','approve','reset']),start:date,expectedRevision:z.number().int().nonnegative()}).strict(),
 z.object({action:z.enum(['save','save_and_approve']),start:date,expectedRevision:z.number().int().positive(),vatRate:rate,lines,notes:z.string().max(1000),paymentMethod:paymentMethod.optional(),paymentForm:paymentForm.optional()}).strict(),
]);
export type PreparationAction=z.infer<typeof preparationActionSchema>;
export function preparationSubtotal(lines:PreparationLine[]):string {
 return recurringPeriodSubtotal({lines});
}
export function assertPreparationReviewable(draft:PreparedPeriod,sourceChanged:boolean){
 if(sourceChanged)throw new RecurringError('Los datos de origen cambiaron. Rehaz el borrador antes de validarlo',409);
 if(draft.lines.some(l=>!l.sku?.trim()||!l.claveProdServ||!l.claveUnidad))
  throw new RecurringError('Completa número de parte y claves fiscales de cada partida antes de validar',422);
 if(!draft.paymentMethod||!draft.paymentForm)throw new RecurringError('Completa método y forma de pago antes de validar el previo',422);
 if(draft.paymentMethod==='PPD'&&draft.paymentForm!=='99')throw new RecurringError('PPD requiere forma de pago 99 en la factura',422);
}
