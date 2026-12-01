import { isApprovalHistory, isApprovalPending, isApprovalRejected, isApprovalAuthorized, type ApprovalCaseSummary, type ApprovalPerspective, type ApprovalAudience } from "./approval-worklist";

export const APPROVAL_REPORT_SCOPES = {
  pending: "Pendientes de validación",
  rejected: "Rechazadas",
  authorized: "Autorizadas",
  history: "Historial",
  all: "Todos los expedientes",
} as const;
export type ApprovalReportScope = keyof typeof APPROVAL_REPORT_SCOPES;
export type ApprovalReport = {
  tenantName: string;
  generatedBy: string;
  generatedAt: string;
  scope: ApprovalReportScope;
  perspective?: ApprovalPerspective;
  audience?: ApprovalAudience;
  search: string;
  cases: ApprovalCaseSummary[];
};

export function filterApprovalReport(cases: ApprovalCaseSummary[], scope: ApprovalReportScope, search: string) {
  const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es-MX");
  const query = normalize(search.trim());
  return cases.filter(item => (scope === "all" || (scope === "pending" ? isApprovalPending(item) : scope === "rejected" ? isApprovalRejected(item) : scope === "authorized" ? isApprovalAuthorized(item) : isApprovalHistory(item)))
    && (!query || normalize([item.customer, item.projectName, item.proposalNumber, item.opportunityNumber].filter(Boolean).join(" ")).includes(query)));
}
