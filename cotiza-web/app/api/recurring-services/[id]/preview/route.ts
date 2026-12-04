import {NextResponse} from 'next/server';
import {renderToBuffer} from '@react-pdf/renderer';
import {authorizeRecurring} from '@/lib/recurring-access';
import {getRecurringPreview} from '@/lib/db/recurring-preview';
import {RecurringError} from '@/lib/domain/recurring-services';
import {recurringPreviewDocument} from '@/lib/pdf/recurring-preview';
import {CfdiDocument} from '@/lib/pdf/cfdi-document';
export const runtime='nodejs';
export const dynamic='force-dynamic';
export async function GET(request:Request,ctx:{params:Promise<{id:string}>}) {
  try {
    const actor=await authorizeRecurring(request),{id}=await ctx.params,url=new URL(request.url);
    if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))throw new RecurringError('Acuerdo no encontrado',404);
    const data=await getRecurringPreview(actor,id,url.searchParams.get('start')??'');
    const requested=url.searchParams.get('vatRate'),rate=data.preparation?.vatRate??requested;
    if(rate!=='0'&&rate!=='0.16')throw new RecurringError('Selecciona el IVA propuesto para revisar el previo',422);
    if(data.preparation&&requested&&requested!==rate)throw new RecurringError('El IVA forma parte del borrador guardado. Toma control para modificarlo',409);
    const buffer=await renderToBuffer(CfdiDocument(recurringPreviewDocument(data,rate)));
    return new NextResponse(new Uint8Array(buffer),{headers:{'Cache-Control':'private, no-store','Content-Type':'application/pdf',
      'Content-Disposition':`inline; filename="Previo_${data.number}_${data.start}.pdf"`}});
  }catch(error){return NextResponse.json({error:error instanceof RecurringError?error.message:'No se pudo preparar el previo'},
    {status:error instanceof RecurringError?error.status:503,headers:{'Cache-Control':'no-store'}});}
}
