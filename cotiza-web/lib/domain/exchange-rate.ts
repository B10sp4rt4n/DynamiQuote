import { invoiceExchangeRateSchema } from "@/lib/validations/proposal-invoice";

export const DOF_RATE_SOURCE = "https://sidof.segob.gob.mx/historicoIndicadores";
export type ExchangeRateReference = { provider: "DOF"; publicationDate: string; invoiceDate: string; rate: string; sourceUrl: typeof DOF_RATE_SOURCE };
export function mexicoDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}
/** Until the rate workflow is based on the issuer's local day, do not stamp
 * when its recorded Central-zone day differs from the place of issue. */
export function exchangeRateDateIsSafe(recordedDate: string | null | undefined, timeZone: string | null | undefined, now = new Date()) {
  if (!recordedDate || !timeZone || Number.isNaN(now.getTime())) return false;
  try {
    const localDate = new Intl.DateTimeFormat('en-CA', {timeZone, year:'numeric', month:'2-digit', day:'2-digit'}).format(now);
    return recordedDate === mexicoDate(now) && recordedDate === localDate;
  } catch { return false; }
}
export function selectDofRate(payload: unknown, invoiceDate: string): ExchangeRateReference {
  const data = payload as { messageCode?: number; ListaIndicadores?: Array<{ codTipoIndicador: number; fecha: string; valor: string }> };
  if (data?.messageCode !== 200 || !Array.isArray(data.ListaIndicadores)) throw new Error("El DOF no confirmó el tipo de cambio");
  const rows = data.ListaIndicadores.flatMap(row => {
    if (row.codTipoIndicador !== 158 || !/^\d{2}-\d{2}-\d{4}$/.test(row.fecha) || !invoiceExchangeRateSchema.safeParse(row.valor).success) return [];
    const date = row.fecha.split("-").reverse().join("-");
    const age = (Date.parse(invoiceDate) - Date.parse(date)) / 86_400_000;
    return age >= 0 && age <= 14 ? [{ date, rate: row.valor }] : [];
  }).sort((a, b) => b.date.localeCompare(a.date));
  const row = rows[0];
  if (!row || rows.some(other => other.date === row.date && other.rate !== row.rate)) throw new Error("No hay una publicación reciente y única del DOF para esta fecha");
  return { provider: "DOF", publicationDate: row.date, invoiceDate, rate: row.rate, sourceUrl: DOF_RATE_SOURCE };
}
