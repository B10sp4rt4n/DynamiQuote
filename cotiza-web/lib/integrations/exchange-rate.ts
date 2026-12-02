import "server-only";
import { mexicoDate, selectDofRate } from "@/lib/domain/exchange-rate";

export async function getOfficialInvoiceExchangeRate() {
  const date = mexicoDate();
  const from = new Date(`${date}T12:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 14);
  const format = (value: string) => value.split("-").reverse().join("-");
  const url = `https://sidof.segob.gob.mx/dof/sidof/indicadores/158/${format(from.toISOString().slice(0, 10))}/${format(date)}`;
  const response = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error("No fue posible consultar el tipo de cambio del DOF");
  return selectDofRate(await response.json(), date);
}
