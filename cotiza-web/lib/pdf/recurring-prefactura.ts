import type { RecurringInvoiceRecord } from '@/lib/domain/recurring-invoice';
import type { DigestorFiscalDraft } from '@/lib/integrations/digestor-fiscal';
import type { InvoiceNumberingState } from '@/lib/domain/invoice-numbering';
import { RecurringError } from '@/lib/domain/recurring-services';
import { recurringPeriodSubtotal } from '@/lib/domain/recurring-billing';
import type { ParsedCfdi } from './cfdi-xml';

/** The saved fiscal draft uses the same printed layout as its preview and CFDI.
 * Reading numbering only estimates a folio; it never reserves one or stamps. */
export function recurringPrefacturaDocument(record: RecurringInvoiceRecord, remote: DigestorFiscalDraft,
 numbering?: InvoiceNumberingState | null) {
 if (!record.totals || remote.id !== record.draftId || remote.stampStatus === 'stamped' ||
  remote.subtotal !== record.totals.subtotal || remote.taxes !== record.totals.taxes || remote.total !== record.totals.total)
  throw new RecurringError('La prefactura cambió. Actualiza el estado de factura antes de revisarla',409);
 const input=record.input;
 if(remote.placeOfIssue && remote.placeOfIssue !== input.placeOfIssue)
  throw new RecurringError('El código postal de expedición cambió. Actualiza la prefactura antes de revisarla',409);
 const estimatedFolio=remote.numberingManaged&&!remote.folio&&numbering?.available
  ?numbering.policy?.examples[0]??null:null;
 const cfdi:ParsedCfdi={
  emisor:{nombre:input.emitterName,rfc:input.emitterRfc,regimenFiscal:input.emitterRegimen},
  receptor:{nombre:input.customerName,rfc:input.customerRfc,regimenFiscalReceptor:input.customerRegimen,
   domicilioFiscalReceptor:input.customerZip,usoCFDI:input.customerUseCfdi},
  conceptos:input.items.map(item=>({cantidad:item.quantity,claveProdServ:item.satProductCode,claveUnidad:item.unitCode,
   descripcion:item.description,importe:Number(recurringPeriodSubtotal({lines:[{lineId:item.sku,sku:item.sku,description:item.description,quantity:String(item.quantity),unitPrice:String(item.unitPrice)}]})),
   noIdentificacion:item.sku,objetoImp:'02',valorUnitario:item.unitPrice})),
  fecha:remote.preparedAtLocal??remote.createdAt??record.updatedAt,folio:remote.folio?remote.displayFolio??remote.folio:null,serie:null,
  formaPago:input.paymentForm,metodoPago:input.paymentMethod,lugarExpedicion:input.placeOfIssue,moneda:input.currency,
  ...(input.exchangeRate?{tipoCambio:input.exchangeRate}:{}),
  subTotal:record.totals.subtotal,totalImpuestosTrasladados:record.totals.taxes,total:record.totals.total,
  tipoDeComprobante:'I',cadenaOriginal:'',noCertificado:'',sello:'',
  timbre:{uuid:'',fechaTimbrado:'',noCertificadoSAT:'',rfcProvCertif:'',selloCFD:'',selloSAT:''},
 };
 return {cfdi,proposalNumber:remote.displayFolio??`Suscripción ${record.start}`,qrDataUrl:'',
  commercialNotes:input.notes,draft:true,estimatedFolio,preparationUsesUtc:!remote.preparedAtLocal};
}
