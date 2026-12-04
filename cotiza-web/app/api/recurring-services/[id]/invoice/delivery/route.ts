import {NextResponse} from 'next/server';
import {ZodError} from 'zod';
import {authorizeRecurring} from '@/lib/recurring-access';
import {RecurringError} from '@/lib/domain/recurring-services';
import {getRecurringInvoiceDelivery,sendRecurringInvoice} from '@/lib/integrations/recurring-invoice-delivery';
export const runtime='nodejs';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
const headers={'Cache-Control':'no-store'};
function failure(error:unknown){return NextResponse.json({error:error instanceof RecurringError?error.message:error instanceof ZodError?'Revisa la confirmación de envío':'No se pudo confirmar la operación. Actualiza el registro antes de intentar otro envío'},
 {status:error instanceof RecurringError?error.status:error instanceof ZodError?422:503,headers});}
async function scope(request:Request,context:Context){
 const actor=await authorizeRecurring(request),{id}=await context.params;
 if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))throw new RecurringError('Acuerdo no encontrado',404);
 return {actor,id};
}
export async function GET(request:Request,context:Context){try{
 const {actor,id}=await scope(request,context);
 return NextResponse.json(await getRecurringInvoiceDelivery(actor,id,new URL(request.url).searchParams.get('start')??''),{headers});
}catch(error){return failure(error);}}
export async function POST(request:Request,context:Context){try{
 const {actor,id}=await scope(request,context);
 return NextResponse.json(await sendRecurringInvoice(actor,id,await request.json().catch(()=>null)),{headers});
}catch(error){return failure(error);}}
