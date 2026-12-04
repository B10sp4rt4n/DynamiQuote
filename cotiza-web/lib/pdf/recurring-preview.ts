import type { RecurringPreview } from '@/lib/db/recurring-preview';
import { recurringPeriodSubtotal } from '@/lib/domain/recurring-billing';
import type { ParsedCfdi } from './cfdi-xml';

/** Read-only commercial preview. No invoice identity, payment state or fiscal classification is invented. */
export function recurringPreviewDocument(data:RecurringPreview,vatRate:'0'|'0.16',at=new Date()) {
  const subtotal=recurringPeriodSubtotal(data.terms),net=BigInt(subtotal.replace('.',''));
  const tax=(net*BigInt(vatRate==='0.16'?16:0)+BigInt(50))/BigInt(100);
  const cfdi:ParsedCfdi={emisor:{nombre:data.issuer.name,rfc:data.issuer.rfc??'Pendiente',regimenFiscal:data.issuer.regime??'Pendiente'},
    receptor:{nombre:data.client.name,rfc:data.client.rfc??'Pendiente de completar',regimenFiscalReceptor:data.client.regime??'Pendiente',domicilioFiscalReceptor:data.client.zip,usoCFDI:data.client.use??'Pendiente'},
    fecha:at.toISOString(),folio:null,serie:null,formaPago:null,metodoPago:null,lugarExpedicion:data.issuer.zip??'Pendiente',moneda:data.terms.currency!,
    conceptos:data.terms.lines.map(l=>({cantidad:Number(l.quantity),claveProdServ:'Por validar',claveUnidad:'Por validar',descripcion:l.description,
      importe:Number(l.quantity)*Number(l.unitPrice),noIdentificacion:l.sku,objetoImp:'Por validar',valorUnitario:Number(l.unitPrice)})),
    cadenaOriginal:'',noCertificado:'',sello:'',timbre:{uuid:'',fechaTimbrado:'',noCertificadoSAT:'',rfcProvCertif:'',selloCFD:'',selloSAT:''},
    tipoDeComprobante:'I',subTotal:Number(net)/100,totalImpuestosTrasladados:Number(tax)/100,total:Number(net+tax)/100};
  const end=new Date(`${data.end}T00:00:00Z`);end.setUTCDate(end.getUTCDate()-1);
  const notes=[`Periodo: ${data.start} a ${end.toISOString().slice(0,10)}.`,
    `IVA propuesto para revisión: ${vatRate==='0.16'?'16%':'0%'}. Clasificación y datos fiscales pendientes de validación.`,
    `Facturación ${data.terms.basis==='advance'?'al inicio':'al cierre'} del periodo. Días de crédito: ${data.terms.dueDays}.`,
    `Servicio ${data.terms.contractKind==='month_to_month'?'mes a mes':'a plazo fijo'}. Preaviso: ${data.terms.noticeDays} días.`,
    data.recipient?`Destinatario previsto: ${data.recipient.name} · ${data.recipient.email}.`:'Destinatario pendiente.',
    data.terms.commercialNotes??'', 'Pendiente de revisión y validación. Sin timbrar y sin enviar.'].filter(Boolean).join('\n');
  return {cfdi,proposalNumber:`${data.number} / ${data.start.slice(0,7)}`,qrDataUrl:'',commercialNotes:notes,preview:true,previewTitle:'PREVIO / POR VALIDAR'};
}
