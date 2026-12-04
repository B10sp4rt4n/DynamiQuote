import type { ApprovalCaseSummary } from "@/lib/domain/approval-worklist";
import type { ApprovalReport } from "@/lib/domain/approval-report";

export function approvalReportCase(overrides: Partial<ApprovalCaseSummary> = {}): ApprovalCaseSummary {
  return { proposalId: "synthetic-internal-id", proposalNumber: "PROP-TEST-001", opportunityNumber: "OPP-TEST-001", customer: "Cliente de prueba",
    projectName: "Adquisición de hidrolavadora", amount: 27170, currency: "MXN", acceptedOn: "2026-11-26", acceptedByName: "Andrés Vendedor de Prueba",
    sentByMe: true, receivedByMe: true, phase: "consolidation", state: "pending", completed: 0, required: 1, pendingRequirements: [{ label: "Autorización de la responsable", responsible: "Andrea Autorizadora de Prueba", observed: false }], ...overrides };
}
export function approvalReportFixture(cases?: ApprovalCaseSummary[]): ApprovalReport {
  return { tenantName: "Empresa de limpieza de prueba", generatedBy: "Usuario de prueba", generatedAt: "2026-12-01T05:30:00.000Z", scope: "pending", search: "",
    cases: cases ?? [approvalReportCase(), approvalReportCase({ proposalId: "case-2", proposalNumber: "PROP-TEST-002", projectName: "Accesorios Kärcher", amount: 6876 }),
      approvalReportCase({ proposalId: "case-3", proposalNumber: "PROP-TEST-003", projectName: "Compra de equipos", amount: 351360 }),
      approvalReportCase({ proposalId: "case-4", proposalNumber: "PROP-TEST-004", customer: "Otro cliente de prueba", projectName: "Tienda Ixtapaluca", amount: 1500 }),
      approvalReportCase({ proposalId: "case-5", proposalNumber: "PROP-TEST-005", customer: "Otro cliente de prueba", projectName: "Hidrolavadora", amount: 106200 })] };
}
