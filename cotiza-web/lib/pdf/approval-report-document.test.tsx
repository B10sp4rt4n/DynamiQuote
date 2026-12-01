import { expect, it } from "vitest";
import { renderToBuffer } from "@react-pdf/renderer";
import { extractText } from "unpdf";
import { ApprovalReportDocument } from "./approval-report-document";
import { approvalReportCase, approvalReportFixture } from "@/tests/fixtures/approval-report";
import type { ApprovalReport } from "@/lib/domain/approval-report";

async function render(report: ApprovalReport, name: string) {
  const buffer = await renderToBuffer(ApprovalReportDocument({ report }));
  if (process.env.APPROVAL_REPORT_QA_DIR) {
    const { mkdir, writeFile } = await import("node:fs/promises");
    await mkdir(process.env.APPROVAL_REPORT_QA_DIR, { recursive: true });
    await writeFile(`${process.env.APPROVAL_REPORT_QA_DIR}/${name}.pdf`, buffer);
  }
  return extractText(new Uint8Array(buffer), { mergePages: true });
}
it("prints the company, cutoff in Mexico, exact project identity, money, pending validator and page numbers", async () => {
  const result = await render(approvalReportFixture(), "five-projects");
  expect(result.totalPages).toBeLessThanOrEqual(2);
  for (const value of ["Empresa de limpieza de prueba", "30 nov 2026", "23:30", "Ciudad de México", "Adquisición de hidrolavadora", "27,170.00 MXN", "Andrea Autorizadora de Prueba", "0 de 1 autorizaciones completas", "OPP-TEST-001", "Imprimirlo no registra"]) expect(result.text).toContain(value);
  expect(result.text).not.toContain("synthetic-internal-id");
  for (let page = 1; page <= result.totalPages; page++) expect(result.text).toContain(`Página ${page} de ${result.totalPages}`);
});
it("preserves full multi-page requirements and states without truncating responsible names or mixed currencies", async () => {
  const cases = Array.from({ length: 15 }, (_, index) => approvalReportCase({ proposalId: `long-${index}`, proposalNumber: `PROP-LONG-${index}`,
    currency: index % 2 ? "USD" : "MXN", projectName: `PROYECTO-${index}: ` + "Equipo de limpieza profesional. ".repeat(6), required: 6,
    pendingRequirements: Array.from({ length: 6 }, (_, rule) => ({ label: `Validación ${rule}`, responsible: "Responsable con nombre completo y cargo. ".repeat(9) + `FIN-${index}-${rule}`, observed: rule === 1 })) }));
  const result = await render({ ...approvalReportFixture(cases), scope: "all", search: "Limpieza" }, "long-report");
  expect(result.totalPages).toBeGreaterThan(2);
  const compact = String(result.text).replace(/\s+/g, "");
  for (let index = 0; index < 15; index++) for (let rule = 0; rule < 6; rule++) expect(compact).toContain(`FIN-${index}-${rule}`);
  expect(result.text).toContain("MXN"); expect(result.text).toContain("USD"); expect(result.text).toContain("Observado:");
  for (let page = 1; page <= result.totalPages; page++) expect(result.text).toContain(`Página ${page} de ${result.totalPages}`);
});
it("prints a truthful empty result and distinguishes withdrawal from pending validation", async () => {
  const empty = await render(approvalReportFixture([]), "empty");
  expect(empty.totalPages).toBe(1); expect(empty.text).toContain("No hay expedientes que coincidan");
  const history = await render({ ...approvalReportFixture([approvalReportCase({ state: "cancelled" })]), scope: "history" }, "history");
  expect(history.text).toContain("Aceptación retirada"); expect(history.text).toContain("0 por validar");
  expect(history.text).not.toContain("Andrea Autorizadora de Prueba");
});
it("prints the sender perspective and internal rejection with its author, time, reason and preserved history", async () => {
  const report = approvalReportFixture([approvalReportCase({ phase: "internal", state: "internal_rejected", acceptedOn: "", requesterName: "Andrés Solicitante", requestedAt: "2026-12-01T17:00:00Z", decisions: [
    { id: "current", label: "Autorización interna", decision: "rejected", actorName: "Andrea Autorizadora", recordedAt: "2026-12-01T18:00:00Z", reason: "Corregir las condiciones de pago", current: true },
    { id: "prior", label: "Autorización interna", decision: "rejected", actorName: "Andrea Autorizadora", recordedAt: "2026-11-30T18:00:00Z", reason: "Ajustar la cantidad de equipos", current: false },
  ] })]);
  const result = await render({ ...report, scope: "rejected", perspective: "sent", audience: "personal" }, "sender-rejected");
  for (const text of ["Seguimiento de solicitudes emitidas", "Solicitud enviada", "Andrés Solicitante", "Rechazada internamente", "Andrea Autorizadora", "Corregir las condiciones de pago", "Ajustar la cantidad de equipos", "Historial"]) expect(result.text).toContain(text);
  expect(result.text).not.toContain("Aceptación registrada:");
});
