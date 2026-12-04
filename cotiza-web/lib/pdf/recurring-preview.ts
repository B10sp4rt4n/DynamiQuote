import type { RecurringPreview } from '@/lib/db/recurring-preview';
import { recurringPeriodSubtotal } from '@/lib/domain/recurring-billing';
import type { ParsedCfdi } from './cfdi-xml';

/** Read-only commercial preview. No invoice identity, payment state or fiscal classification is invented. */
export function recurringPreviewDocument(data:RecurringPreview,vatRate:'0'|'0.16',at=new Date()) {
  const preparation=data.preparation;
  vatRate=preparation?.vatRate??vatRate;
  const terms=preparation?{...data.terms,lines:preparation.lines}:data.terms;
  const subtotal=recurringPeriodSubtotal(terms),net=BigInt(subtotal.replace('.',''));
  const tax=(net*BigInt(vatRate==='0.16'?16:0)+BigInt(50))/BigInt(100);
  const client=data.reference?.client??data.client;
  const references=new Map(data.reference?.lines.map(line=>[line.lineId,line]));
  const cfdi:ParsedCfdi={emisor:{nombre:data.issuer.name,rfc:data.issuer.rfc??'Pendiente',regimenFiscal:data.issuer.regime??'Pendiente'},
    receptor:{nombre:client.name,rfc:client.rfc??'Pendiente de completar',regimenFiscalReceptor:client.regime??'Pendiente',domicilioFiscalReceptor:client.zip,usoCFDI:client.use??'Pendiente'},
    fecha:at.toISOString(),folio:null,serie:null,formaPago:preparation?.paymentForm??null,metodoPago:preparation?.paymentMethod??null,lugarExpedicion:data.issuer.zip??'Pendiente',moneda:data.terms.currency!,
    conceptos:preparation?preparation.lines.map(l=>({cantidad:Number(l.quantity),claveProdServ:l.claveProdServ??'Por validar',claveUnidad:l.claveUnidad??'Por validar',descripcion:l.description,
      unidad:l.unidad,descuento:null,importe:Number(l.quantity)*Number(l.unitPrice),noIdentificacion:l.sku,objetoImp:l.objetoImp,valorUnitario:Number(l.unitPrice)})):data.terms.lines.map(l=>{const ref=references.get(l.lineId);return {cantidad:Number(l.quantity),claveProdServ:ref?.claveProdServ??'Por validar',claveUnidad:ref?.claveUnidad??'Por validar',descripcion:ref?.description??l.description,
      unidad:ref?.unidad??null,descuento:null,importe:Number(l.quantity)*Number(l.unitPrice),noIdentificacion:ref?.sku??l.sku,objetoImp:ref?.objetoImp??'Por validar',valorUnitario:Number(l.unitPrice)};}),
    cadenaOriginal:'',noCertificado:'',sello:'',timbre:{uuid:'',fechaTimbrado:'',noCertificadoSAT:'',rfcProvCertif:'',selloCFD:'',selloSAT:''},
    tipoDeComprobante:'I',subTotal:Number(net)/100,totalImpuestosTrasladados:Number(tax)/100,total:Number(net+tax)/100};
  const end=new Date(`${data.end}T00:00:00Z`);end.setUTCDate(end.getUTCDate()-1);
  // Invoice wording stays brief. Contract terms, recipient and the review/send hold remain inside the agreement.
  const month=new Intl.DateTimeFormat('es-MX',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(`${data.start}T00:00:00Z`));
  const notes=preparation?preparation.notes:data.reference?`${data.reference.observationPrefix}, ${month.replace(' de ', ' ')}.`
    :`Periodo: ${data.start} a ${end.toISOString().slice(0,10)}.`;
  return {cfdi,proposalNumber:data.number,qrDataUrl:'',commercialNotes:notes,preview:true,previewTitle:'PREVIO / POR VALIDAR'};
}
