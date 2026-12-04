import {NextResponse} from 'next/server';
import {ZodError} from 'zod';
import {renderToBuffer} from '@react-pdf/renderer';
import {authorizeRecurring} from '@/lib/recurring-access';
import {RecurringError} from '@/lib/domain/recurring-services';
import {recurringInvoiceView} from '@/lib/domain/recurring-invoice';
import {actOnRecurringInvoice,getRecurringInvoice} from '@/lib/integrations/recurring-invoices';
import {getBillingDraft,getInvoiceNumbering} from '@/lib/integrations/digestor-fiscal';
import {CfdiDocument} from '@/lib/pdf/cfdi-document';
import {parseCfdiXml} from '@/lib/pdf/cfdi-xml';
import {buildCfdiQrDataUrl} from '@/lib/pdf/cfdi-qr';
import {recurringPrefacturaDocument} from '@/lib/pdf/recurring-prefactura';
export const runtime='nodejs';
export const dynamic='force-dynamic';
type Context={params:Promise<{id:string}>};
const headers={'Cache-Control':'no-store'};
function failure(error:unknown){return NextResponse.json({error:error instanceof RecurringError?error.message:error instanceof ZodError?'Revisa el periodo y los datos de la factura':'No fue posible completar la operación fiscal. Consulta el estado antes de repetir'},
 {status:error instanceof RecurringError?error.status:error instanceof ZodError?422:503,headers});}
async function scope(request:Request,ctx:Context,document=false){
 // Document links have no custom header. Session, active tenant, operator and RLS
 // still authorize the read; mutations always require explicit tenant and origin.
 const actor=await authorizeRecurring(document?undefined:request),{id}=await ctx.params;
 if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))throw new RecurringError('Acuerdo no encontrado',404);
 return {actor,id};
}
export async function GET(request:Request,ctx:Context){try{
 const params=new URL(request.url).searchParams,document=params.get('document'),{actor,id}=await scope(request,ctx,!!document);
 if(document&&!['pdf','xml'].includes(document))throw new RecurringError('Documento no disponible',404);
 const record=await getRecurringInvoice(actor,id,params.get('start')??'');
 if(!document)return NextResponse.json(recurringInvoiceView(record),{headers});
 if(!record?.draftId)throw new RecurringError('Primero genera la prefactura del periodo',404);
 const name=`${record.start}_${id}`;
 if(document==='xml'){
  if(record.status!=='stamped'||!record.xmlBase64)throw new RecurringError('El periodo aún no tiene un XML timbrado',404);
  return new NextResponse(new Uint8Array(Buffer.from(record.xmlBase64,'base64')),{headers:{...headers,'Content-Type':'application/xml','Content-Disposition':`attachment; filename="factura_${name}.xml"`}});
 }
 const pdf=record.status==='stamped'&&record.xmlBase64
  ?await (async()=>{const cfdi=parseCfdiXml(record.xmlBase64!);return renderToBuffer(CfdiDocument({cfdi,proposalNumber:`Suscripción · ${record.start}`,qrDataUrl:await buildCfdiQrDataUrl(cfdi),commercialNotes:record.input.notes}));})()
  :await (async()=>{const remote=await getBillingDraft(record.draftId!);
   const numbering=remote.numberingManaged&&!remote.folio?await getInvoiceNumbering():null;
   return renderToBuffer(CfdiDocument(recurringPrefacturaDocument(record,remote,numbering)));})();
 return new NextResponse(new Uint8Array(pdf),{headers:{...headers,'Content-Type':'application/pdf','Content-Disposition':`inline; filename="${record.status==='stamped'?'factura':'prefactura'}_${name}.pdf"`}});
}catch(error){return failure(error);}}
export async function POST(request:Request,ctx:Context){try{
 const {actor,id}=await scope(request,ctx);
 return NextResponse.json(await actOnRecurringInvoice(actor,id,await request.json().catch(()=>null)),{headers});
}catch(error){return failure(error);}}
