import { NextResponse } from "next/server";
import { authorizeRecurring } from "@/lib/recurring-access";
import { RecurringError } from "@/lib/domain/recurring-services";
import { recurringBillingActionSchema } from "@/lib/domain/recurring-billing";
import { actOnRecurringBilling, getRecurringBilling } from "@/lib/db/recurring-billing";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{id:string}> };
function fail(error: unknown) {
  return NextResponse.json({error:error instanceof RecurringError?error.message:"No se pudo confirmar la conciliación. Consulta el resultado antes de repetir."},{status:error instanceof RecurringError?error.status:503});
}
async function context(request: Request, ctx: Context) {
  const actor=await authorizeRecurring(request),{id}=await ctx.params;
  if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))throw new RecurringError("Acuerdo no encontrado",404);
  return {actor,id};
}
export async function GET(request: Request,ctx:Context) {
  try {const {actor,id}=await context(request,ctx);return NextResponse.json(await getRecurringBilling(actor,id,new URL(request.url).searchParams.get('q')??''),{headers:{'Cache-Control':'no-store'}});}
  catch(error){return fail(error);}
}
export async function POST(request: Request,ctx:Context) {
  try {
    const {actor,id}=await context(request,ctx);
    const text=await request.text();if(new TextEncoder().encode(text).length>8192)return NextResponse.json({error:'Solicitud demasiado grande'},{status:413});
    const action=recurringBillingActionSchema.safeParse(JSON.parse(text));
    if(!action.success)return NextResponse.json({error:action.error.issues[0]?.message??'Datos inválidos'},{status:422});
    return NextResponse.json(await actOnRecurringBilling(actor,id,action.data),{headers:{'Cache-Control':'no-store'}});
  }catch(error){if(error instanceof SyntaxError)return NextResponse.json({error:'JSON inválido'},{status:422});return fail(error);}
}
