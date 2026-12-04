import {timingSafeEqual} from 'node:crypto';
import {NextResponse} from 'next/server';
import {prepareRecurringAutomatically} from '@/lib/db/recurring-preparation';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export const maxDuration=60;
export async function GET(request:Request){
 const secret=process.env.CRON_SECRET,header=request.headers.get('authorization')??'';
 if(!secret||secret.length<32)return NextResponse.json({error:'Preparación programada no configurada'},{status:503});
 const supplied=Buffer.from(header),expected=Buffer.from(`Bearer ${secret}`);
 if(supplied.length!==expected.length||!timingSafeEqual(supplied,expected))return NextResponse.json({error:'No autorizado'},{status:401});
 try{return NextResponse.json(await prepareRecurringAutomatically(),{headers:{'Cache-Control':'no-store'}});}
 catch{return NextResponse.json({error:'La preparación quedó pendiente; se conserva cualquier borrador previo'},{status:503,headers:{'Cache-Control':'no-store'}});}
}
