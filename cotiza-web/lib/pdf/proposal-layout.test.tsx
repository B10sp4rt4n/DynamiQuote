import { expect, it } from "vitest";
import { renderToBuffer } from "@react-pdf/renderer";
import { extractText, getDocumentProxy } from "unpdf";
import { ProposalPdfDocument } from "./proposal-document";
import { evaluateProposalLiberation } from "@/lib/domain/proposal-liberation";
import { evaluateApprovalGate } from "@/lib/domain/proposal-approval-gate";
import type { ProposalWorkflowDetail } from "@/lib/db/proposals";

function fixture(showInPdf: boolean): ProposalWorkflowDetail {
  const items = [{ itemNumber: 1, componentType: "product", description: "Firewall de prueba", sku: "FW-TEST", quantity: 2, costUnit: 80, priceUnit: 100, subtotalCost: 160, subtotalPrice: 200, origin: "Equipo", status: "active" },
    { itemNumber: 2, componentType: "service", description: "Puesta en marcha", sku: "SERV-TEST", quantity: 1, costUnit: 20, priceUnit: 50, subtotalCost: 20, subtotalPrice: 50, origin: "Instalacion", status: "active" }];
  return { proposalId: "PROP-TEST", createdAt: "2026-12-05", origin: "COT-TEST", outcome: null, outcomeAt: null,
    formal: null, status: "draft", salesOwner: "Vendedor de prueba", approvals: [], hasOpenMarginOverrideWindow: false,
    isPendingOverrideTarget: false, issuanceStatus: "normal", items,
    approvalGate: evaluateApprovalGate({ approvals: [], requireObserverApproval: false }),
    marginEvaluation: evaluateProposalLiberation({ tenantId: "test", minMarginPct: 10, maxMarginPct: 35, highPreapprovalMarginPct: 55, ownerRequired: true, requireObserverApproval: false }, items),
    layout: { mode: "sections", showInPdf, sections: [{ id: "core", title: "Firewall core", description: "Proteccion del perimetro e instalacion." }], lineSections: { "1": "core", "2": "core" } } };
}

it.each([true, false])("renderiza un PDF con secciones opcionales sin alterar importes; mostrar=%s", async showInPdf => {
  const pdf = await renderToBuffer(ProposalPdfDocument({ proposal: fixture(showInPdf), tenantName: "Empresa de prueba" }));
  const document = await getDocumentProxy(new Uint8Array(pdf));
  try {
    const { text } = await extractText(document, { mergePages: true });
    expect(text).toContain("Firewall de prueba");
    expect(text).toContain("Puesta en marcha");
    expect(text).toContain("$290.00");
    if (showInPdf) {
      expect(text).toContain("Firewall core");
      expect(text).toContain("Proteccion del perimetro e instalacion.");
      expect(text).toContain("Subtotal Firewall core:");
    } else {
      expect(text).not.toContain("Firewall core");
      expect(text).not.toContain("Proteccion del perimetro");
    }
  } finally { await document.loadingTask.destroy(); }
});
