// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApprovalsBoard } from "./approvals-board";
import { approvalProjectName, type ApprovalCaseSummary } from "@/lib/domain/approval-worklist";
vi.mock("next/link", () => ({ default: ({ children, ...props }: React.ComponentProps<"a">) => <a {...props}>{children}</a> }));
let root: Root, container: HTMLDivElement;
const sample = (overrides: Partial<ApprovalCaseSummary> = {}): ApprovalCaseSummary => ({
  proposalId: "internal-uuid-1", proposalNumber: "PROP-001", customer: "Cliente sintético", projectName: "Hidrolavadora",
  opportunityNumber: "OPP-001", amount: 27170, currency: "MXN", acceptedOn: "2026-11-26", acceptedByName: "Vendedor de prueba",
  sentByMe: true, receivedByMe: true, state: "pending", completed: 0, required: 1, pendingRequirements: [{ label: "Autorización del propietario", responsible: "Ana Autorizadora", observed: false }], ...overrides,
});
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); container = document.createElement("div"); document.body.append(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
it("distinguishes projects for the same client, shows the approver and links to the exact case only once", async () => {
  const item = sample();
  await act(async () => root.render(<ApprovalsBoard tenantId="tenant-a" tenantName="Empresa de prueba" cases={[item, sample({ proposalId: "internal-uuid-2", proposalNumber: "PROP-002", projectName: "Tienda Ixtapaluca" })]} notices={[{
    key: "notice-1", proposalId: item.proposalId, proposalNumber: "PROP-001", recipientCompany: item.customer!, kind: "consolidation", requirements: ["Autorización del propietario"], href: "/autorizaciones/internal-uuid-1", requestKey: "r1",
  }]} />));
  const cards = [...container.querySelectorAll("article")];
  expect(cards).toHaveLength(2);
  expect(cards[0].textContent).toContain("Hidrolavadora"); expect(cards[1].textContent).toContain("Tienda Ixtapaluca");
  expect(cards[0].textContent).toContain("Ana Autorizadora"); expect(cards[0].textContent).toContain("27,170.00 MXN");
  expect(cards[0].textContent).toContain("0 de 1 autorizaciones completas");
  expect(cards[0].querySelector('a[aria-label="Abrir propuesta completa PROP-001"]')?.getAttribute("href")).toBe("/propuestas/internal-uuid-1");
  expect(cards[1].querySelector('a[aria-label="Abrir propuesta completa PROP-002"]')?.getAttribute("href")).toBe("/propuestas/internal-uuid-2");
  expect(cards[0].querySelector('a[href="/autorizaciones/internal-uuid-1"]')?.textContent).toContain("Ver validaciones");
  expect(container.textContent).not.toContain("internal-uuid");
  expect(cards[0].textContent).toContain("Ver validaciones"); expect(cards[1].textContent).toContain("Ver validaciones");
});
it("keeps withdrawn cases in history and searches a specific project without treating withdrawal as pending", async () => {
  await act(async () => root.render(<ApprovalsBoard tenantId="tenant-a" tenantName="Empresa de prueba" cases={[sample(), sample({ proposalId: "withdrawn", proposalNumber: "PROP-003", projectName: "Vaporizador", state: "cancelled" })]} notices={[]} />));
  const history = container.querySelector("details")!;
  expect(history.open).toBe(false); expect(history.textContent).toContain("Aceptación retirada");
  expect(history.querySelector('a[aria-label="Abrir propuesta completa PROP-003"]')?.getAttribute("href")).toBe("/propuestas/withdrawn");
  expect(history.querySelector('a[href="/autorizaciones/withdrawn"]')?.textContent).toContain("Ver historial");
  const input = container.querySelector("input")!;
  await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "PROP-003"); input.dispatchEvent(new Event("input", { bubbles: true })); });
  expect(container.querySelectorAll("article")).toHaveLength(1); expect(container.querySelector("details")?.open).toBe(true);
  expect(container.textContent).toContain("No hay solicitudes en autorización que coincidan");
});
it("separates internal approval from customer acceptance and avoids inventing names or currencies", async () => {
  await act(async () => root.render(<ApprovalsBoard tenantId="tenant-a" tenantName="Empresa de prueba" cases={[sample({ state: "evidence_pending", amount: 0, currency: null })]} notices={[{
    key: "internal:x", proposalId: "x", proposalNumber: "PROP-004", recipientCompany: "Otro cliente", projectName: "Contrato", kind: "internal", requirements: ["Autorización interna"], href: "/propuestas?proposalId=x", requestKey: "r1",
  }]} />));
  expect(container.textContent).toContain("Seguimiento de mis solicitudes");
  expect(container.querySelector("article")?.textContent).toContain("Respaldo escrito pendiente");
  expect(container.querySelector("dd")?.textContent).toBe("Por confirmar");
  expect(approvalProjectName(null, "", "Propuesta Comercial")).toBe("Proyecto sin nombre");
  expect(approvalProjectName("Adquisición de hidrolavadora", null, "Propuesta Comercial")).toBe("Adquisición de hidrolavadora");
});
it("carries the active company, search and selected scope into both printable and downloadable reports", async () => {
  await act(async () => root.render(<ApprovalsBoard tenantId="tenant-a" tenantName="Empresa de prueba" cases={[sample(), sample({ proposalId: "withdrawn", state: "cancelled" })]} notices={[]} />));
  const printable = () => [...container.querySelectorAll("a")].find(link => link.textContent === "Abrir para imprimir")!;
  expect(printable().target).toBe("_blank"); expect(new URL(printable().href).searchParams.get("tenant")).toBe("tenant-a");
  const input = container.querySelector("input")!, select = container.querySelector("select")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Hidrolavadora"); input.dispatchEvent(new Event("input", { bubbles: true }));
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, "history"); select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const params = new URL(printable().href).searchParams;
  expect(params.get("q")).toBe("Hidrolavadora"); expect(params.get("scope")).toBe("history");
  const download = [...container.querySelectorAll("a")].find(link => link.textContent === "Descargar PDF")!;
  expect(new URL(download.href).searchParams.get("download")).toBe("1");
});
it("separates sent from received requests and shows a rejection with author, date and reason in the selected PDF perspective", async () => {
  const rejected = sample({ proposalId: "rejected-own", proposalNumber: "PROP-RECHAZADA", phase: "internal", state: "internal_rejected", receivedByMe: false,
    requestedAt: "2026-12-01T17:00:00Z", requesterName: "Vendedor", decisions: [{ id: "decision-1", label: "Autorización interna", decision: "rejected", actorName: "Ana Autorizadora", recordedAt: "2026-12-01T18:00:00Z", reason: "Falta corregir forma de pago", current: true }] });
  await act(async () => root.render(<ApprovalsBoard tenantId="tenant-a" tenantName="Empresa" cases={[rejected, sample({ proposalId: "received-only", sentByMe: false })]} notices={[]} />));
  expect(container.querySelectorAll("article")).toHaveLength(1); expect(container.textContent).toContain("Falta corregir forma de pago");
  expect(container.textContent).toContain("Rechazó: Ana Autorizadora"); expect(container.textContent).toContain("Solicitud enviada");
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Por autorizar")!.click());
  expect(container.querySelectorAll("article")).toHaveLength(1); expect(container.querySelector("article")?.textContent).not.toContain("PROP-RECHAZADA");
  const link = [...container.querySelectorAll("a")].find(a => a.textContent === "Abrir para imprimir")!;
  expect(new URL(link.href).searchParams.get("perspective")).toBe("received"); expect(new URL(link.href).searchParams.get("audience")).toBe("personal");
});
