import {NextResponse} from 'next/server';
import {ZodError} from 'zod';
import {authorizeRecurring} from '@/lib/recurring-access';
import {actOnRecurringPreparation,getRecurringPreparation} from '@/lib/db/recurring-preparation';
import {RecurringError} from '@/lib/domain/recurring-services';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
function failure(error:unknown){return NextResponse.json({error:error instanceof RecurringError?error.message:error instanceof ZodError?'Revisa los datos del borrador':'No se pudo consultar o guardar el borrador'},
 {status:error instanceof RecurringError?error.status:error instanceof ZodError?422:503,headers:{'Cache-Control':'no-store'}});}
async function scope(request:Request,ctx:Context){const actor=await authorizeRecurring(request),{id}=await ctx.params;
 if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))throw new RecurringError('Acuerdo no encontrado',404);return {actor,id};}
export async function GET(request:Request,ctx:Context){try{const {actor,id}=await scope(request,ctx);return NextResponse.json(await getRecurringPreparation(actor,id),{headers:{'Cache-Control':'no-store'}});}catch(error){return failure(error);}}
export async function POST(request:Request,ctx:Context){try{const {actor,id}=await scope(request,ctx);return NextResponse.json(await actOnRecurringPreparation(actor,id,await request.json()),{headers:{'Cache-Control':'no-store'}});}catch(error){return failure(error);}}
