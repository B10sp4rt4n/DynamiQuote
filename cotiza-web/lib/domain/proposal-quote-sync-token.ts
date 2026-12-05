import { emptyQuoteLayout, type QuoteLayout } from "./quote-layout";
import { createHash } from "node:crypto";
export type QuoteSyncItem = { itemNumber: number; componentType: string; costUnit: number; priceUnit: number; quantity: number; description: string; sku: string; origin: string; status: string };
export function proposalQuoteSyncToken(items: QuoteSyncItem[], layout?: QuoteLayout): string {
  const digest = createHash("sha256").update(JSON.stringify(items.map(i => [i.itemNumber, i.componentType, i.costUnit, i.priceUnit, i.quantity, i.description, i.sku, i.origin, i.status])));
  if (layout && JSON.stringify(layout) !== JSON.stringify(emptyQuoteLayout())) digest.update(JSON.stringify(layout));
  return digest.digest("hex");
}
