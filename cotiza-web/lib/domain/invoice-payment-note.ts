export type InvoicePaymentNoteCurrency = "USD" | "MXN";

export function invoicePaymentNote(currency: string | null, paymentCurrency?: InvoicePaymentNoteCurrency | null): string | null {
  if (currency === "USD" && paymentCurrency === "MXN")
    return "Importes en USD, pagaderos en pesos mexicanos al tipo de cambio del día del depósito.";
  if (currency === "USD" && paymentCurrency === "USD")
    return "Importes en USD, pagaderos en dólares estadounidenses.";
  if (currency === "MXN" && paymentCurrency === "MXN")
    return "Importes en MXN, pagaderos en pesos mexicanos.";
  return null;
}
