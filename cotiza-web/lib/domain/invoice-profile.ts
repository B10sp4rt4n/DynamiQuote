import { createHash } from "node:crypto";

type InvoiceBasis = {
  proposalId: string;
  formal: { currency: string | null } | null;
  items: Array<{ itemNumber: number; sku?: string; description: string; quantity: number; priceUnit: number }>;
};

export function invoiceBasisFingerprint(proposal: InvoiceBasis): string {
  return createHash("sha256").update(JSON.stringify({
    proposalId: proposal.proposalId, currency: proposal.formal?.currency,
    items: proposal.items.map(item => [item.itemNumber, item.sku ?? "", item.description, item.quantity, item.priceUnit]),
  })).digest("hex");
}

/** Compare defined part numbers with the persisted remote draft, independent of database row order. */
export function invoicePartNumbersMatch(
  expected: InvoiceBasis['items'],
  actual: Array<{sku:string|null;description:string;quantity:number;unitPrice:number}>|undefined,
): boolean {
  if(!expected.some(item=>item.sku))return true;
  if(!actual || actual.length!==expected.length)return false;
  const remaining=[...actual];
  for(const item of expected.filter(item=>item.sku)) {
    const index=remaining.findIndex(remote=>remote.sku===item.sku && remote.description===item.description
      && Number(remote.quantity)===Number(item.quantity) && Number(remote.unitPrice)===Number(item.priceUnit));
    if(index<0)return false;
    remaining.splice(index,1);
  }
  return true;
}
