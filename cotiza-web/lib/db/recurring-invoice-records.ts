import 'server-only';
import {randomUUID} from 'node:crypto';
import type {Prisma} from '@prisma/client';
import {recurringInvoiceRecordSchema,type RecurringInvoiceRecord} from '@/lib/domain/recurring-invoice';
import {RecurringError} from '@/lib/domain/recurring-services';
import type {RecurringActor} from './recurring-services';

export async function readRecurringInvoice(tx:Prisma.TransactionClient,tenantId:string,id:string,start:string):Promise<RecurringInvoiceRecord|null> {
 const rows=await tx.$queryRaw<{payload:unknown}[]>`SELECT payload FROM recurring_events WHERE tenant_id=${tenantId} AND agreement_id=${id}::uuid
  AND event_type='period.invoice' AND payload->>'start'=${start} ORDER BY (payload->>'revision')::int DESC LIMIT 1`;
 if(!rows[0])return null;
 const parsed=recurringInvoiceRecordSchema.safeParse(rows[0].payload);
 if(!parsed.success)throw new RecurringError('El expediente de facturación del periodo requiere revisión',503);
 return parsed.data;
}
/** Caller holds the agreement row lock; history is append-only and isolated by RLS. */
export async function appendRecurringInvoice(tx:Prisma.TransactionClient,actor:RecurringActor,id:string,record:RecurringInvoiceRecord){
 const payload=recurringInvoiceRecordSchema.parse(record);
 await tx.$executeRaw`INSERT INTO recurring_events(event_id,tenant_id,agreement_id,event_type,actor_id,payload)
  VALUES(${randomUUID()}::uuid,${actor.tenantId},${id}::uuid,'period.invoice',${actor.actorId},${JSON.stringify(payload)}::jsonb)`;
 return payload;
}
export async function recurringInvoiceReserved(tx:Prisma.TransactionClient,tenantId:string,id:string,start:string){
 const record=await readRecurringInvoice(tx,tenantId,id,start);
 return !!record&&!['prepare_failed','discarded'].includes(record.status);
}
