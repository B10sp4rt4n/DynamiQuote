import 'server-only';
import {randomUUID} from 'node:crypto';
import type {Prisma} from '@prisma/client';
import {invoiceDeliveryRecordSchema,type InvoiceDeliveryRecord} from '@/lib/domain/recurring-invoice-delivery';
import {RecurringError} from '@/lib/domain/recurring-services';
import type {RecurringActor} from './recurring-services';

export async function readInvoiceDelivery(tx:Prisma.TransactionClient,actor:RecurringActor,id:string,start:string){
 const rows=await tx.$queryRaw<{payload:unknown}[]>`SELECT payload FROM recurring_events WHERE tenant_id=${actor.tenantId}
  AND agreement_id=${id}::uuid AND event_type='period.invoice_delivery' AND payload->>'start'=${start}
  ORDER BY (payload->>'revision')::int DESC LIMIT 1`;
 if(!rows[0])return null;
 const result=invoiceDeliveryRecordSchema.safeParse(rows[0].payload);
 if(!result.success)throw new RecurringError('El registro de envío requiere revisión',503);
 return result.data;
}
/** Caller holds the agreement lock. Outgoing mail is reserved before dispatch. */
export async function appendInvoiceDelivery(tx:Prisma.TransactionClient,actor:RecurringActor,id:string,record:InvoiceDeliveryRecord){
 const payload=invoiceDeliveryRecordSchema.parse(record);
 await tx.$executeRaw`INSERT INTO recurring_events(event_id,tenant_id,agreement_id,event_type,actor_id,payload)
  VALUES(${randomUUID()}::uuid,${actor.tenantId},${id}::uuid,'period.invoice_delivery',${actor.actorId},${JSON.stringify(payload)}::jsonb)`;
 return payload;
}
