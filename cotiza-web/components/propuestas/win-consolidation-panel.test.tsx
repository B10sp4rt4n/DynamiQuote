// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WinConsolidationPanel } from "./win-consolidation-panel";
import type { WinView } from "@/lib/domain/won-consolidation";
import type { CustomerEmailPreview } from "@/lib/domain/customer-email";
const m = vi.hoisted(() => ({ fetch: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: m.refresh }) }));
vi.mock("next/link", () => ({ default: ({ children, ...props }: React.ComponentProps<"a">) => <a {...props}>{children}</a> }));
let root: Root, container: HTMLDivElement;
const view = (): WinView => ({ tenantId: "tenant-a", proposalId: "proposal-1", policy: { revision: 3, rules: [], customerEvidenceRequired: true },
  case: null, state: "not_accepted", requirements: [], canRecordAcceptance: true, canConsolidate: false, canCancel: false,
  document: { proposalNumber: "PROP-1", quoteId: "q1", quoteName: "Renovación", quoteVersion: 2, customer: "Cliente", amount: 100, currency: "USD" } });
const response = (body: unknown, ok = true) => ({ ok, json: async () => body });
const preview = (): CustomerEmailPreview => ({ acceptedOn: "2026-11-27", suggestedEvidence: "Adelante con la revisión 2.\n\n--- Contexto de la respuesta ---\n> PROP-1 por 100 USD",
  email: { sha256: "a".repeat(64), senderName: "Ana Cliente", senderEmail: "cliente@example.test", fromHeader: "Ana Cliente <cliente@example.test>",
    sentAt: "2026-11-28T02:45:00.000Z", dateHeader: "Fri, 27 Nov 2026 20:45:00 -0600", subject: "Re: PROP-1", messageId: "<reply@example.test>", inReplyTo: "<proposal@example.test>",
    replyText: "Adelante con la revisión 2.", quotedContext: "> PROP-1 por 100 USD", textTruncated: false, warnings: [] } });
async function attachEmail() {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { value: [new File(["From: cliente@example.test\r\nSubject: Re: PROP-1\r\n\r\nAdelante"], "confirmacion.eml", { type: "message/rfc822" })] });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
}
beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.stubGlobal("fetch", m.fetch);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  m.fetch.mockResolvedValue(response(view()));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
async function render() { await act(async () => root.render(<WinConsolidationPanel proposalId="proposal-1" tenantId="tenant-a" />)); }
function field(label: string) { return [...container.querySelectorAll("label")].find(el => el.textContent?.startsWith(label))!.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input,textarea,select")!; }
async function fill(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })); });
}
async function submit() { await act(async () => container.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }))); }
function pendingApproval(evidenceRequired: boolean): WinView {
  const rule = { id: "owner_approval", label: "Autorización del propietario", approverRoles: [] as const, approverUserIds: ["approver"],
    allowSelfApproval: true, evidenceRequired, allowWaiver: false, dependsOn: [], minimumAmount: null, currency: null };
  return { ...view(), state: "pending", canRecordAcceptance: false,
    case: { revision: 1, policyRevision: 3, rules: [{ ...rule, approverRoles: [] }], fingerprint: "a".repeat(64), acceptedOn: "2026-11-27",
      acceptedAt: "2026-11-27T18:00:00Z", acceptedBy: "seller", acceptanceEvidence: "Cliente confirmó", decisions: {}, consolidatedAt: null, cancelledAt: null },
    requirements: [{ ...rule, approverRoles: [], decision: null, canDecide: true, canWaive: false, waitingFor: [] }] };
}
it.each([
  { legacyEvidenceRequired: true, comment: "" }, { legacyEvidenceRequired: false, comment: "" },
  { legacyEvidenceRequired: true, comment: "Referencia opcional" },
])("authorizes the current revision with optional comments ($legacyEvidenceRequired, '$comment')", async ({ legacyEvidenceRequired, comment }) => {
  const pending = pendingApproval(legacyEvidenceRequired);
  m.fetch.mockResolvedValueOnce(response(pending)); await render();
  const ok = () => [...container.querySelectorAll("button")].find(button => button.textContent === "Autorizo")!;
  const notes = field("Comentarios");
  expect(ok().disabled).toBe(false); expect(container.textContent).toContain("opcionales para autorizar");
  const hint = document.getElementById(ok().getAttribute("aria-describedby")!)!;
  expect(hint.textContent).toContain("Al pulsar «Autorizo», tu autorización queda registrada con tu usuario, fecha y versión de la propuesta");
  expect(hint.textContent).toContain("Los comentarios son opcionales");
  expect(notes.getAttribute("aria-describedby")).toBe(hint.id);
  expect([...container.querySelectorAll("button")].find(button => button.textContent === "Observar / rechazar")!.disabled).toBe(true);
  await fill(notes, comment); expect(ok().disabled).toBe(false);
  const decision = { decision: "approved" as const, actorId: "approver", actorRole: "owner", recordedAt: "2026-12-04T18:00:00Z", evidence: comment };
  m.fetch.mockResolvedValueOnce(response({ ...pending, case: { ...pending.case!, revision: 2, decisions: { owner_approval: decision } },
    requirements: [{ ...pending.requirements[0], decision }] }));
  await act(async () => ok().click());
  expect(JSON.parse(m.fetch.mock.calls[1][1].body)).toEqual({ action: "decide", expectedRevision: 1, ruleId: "owner_approval", decision: "approved", evidence: comment });
  expect(container.textContent).toContain("Autorizada"); expect(container.textContent).toContain(comment || "Sin comentarios");
});
it("still requires a reason to reject or authorize an exception", async () => {
  const pending = pendingApproval(true); pending.requirements[0]!.canWaive = true;
  m.fetch.mockResolvedValueOnce(response(pending)); await render();
  const button = (label: string) => [...container.querySelectorAll("button")].find(item => item.textContent === label)!;
  const notes = field("Comentarios");
  await fill(notes, "OK");
  expect(button("Autorizo").disabled).toBe(false); expect(button("Observar / rechazar").disabled).toBe(true); expect(button("Autorizar excepción").disabled).toBe(true);
  await fill(notes, "Falta OC");
  expect(button("Observar / rechazar").disabled).toBe(false); expect(button("Autorizar excepción").disabled).toBe(true);
  await fill(notes, "Excepción justificada"); expect(button("Autorizar excepción").disabled).toBe(false);
});
it("explains why Autorizo is disabled after an uncertain save and restores it after reloading", async () => {
  m.fetch.mockResolvedValueOnce(response(pendingApproval(false))); await render();
  const ok = () => [...container.querySelectorAll("button")].find(button => button.textContent === "Autorizo")!;
  expect(ok().disabled).toBe(false); expect(container.textContent).toContain("opcionales para autorizar");
  const reject = [...container.querySelectorAll("button")].find(button => button.textContent === "Observar / rechazar")!;
  expect(reject.disabled).toBe(true);
  m.fetch.mockRejectedValueOnce(new Error("Respuesta perdida")); await act(async () => ok().click());
  expect(ok().disabled).toBe(true);
  expect(container.textContent).toContain("Las acciones están deshabilitadas porque no se pudo confirmar el guardado");
  m.fetch.mockResolvedValueOnce(response(pendingApproval(false)));
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Recargar autorizaciones")!.click());
  expect(ok().disabled).toBe(false);
  expect(container.textContent).not.toContain("Las acciones están deshabilitadas");
});
it("identifies the exact revision and records pasted WhatsApp context with the named customer", async () => {
  await render(); expect(container.textContent).toContain("Renovación · Revisión 2");
  const button = () => container.querySelector<HTMLButtonElement>("form button:not([type])")!;
  expect(button().disabled).toBe(true);
  await fill(field("Medio"), "whatsapp"); await fill(field("¿Quién"), "Ana Cliente");
  await fill(field("Pega"), "Acepto PROP-1, revisión 2, por 100 USD.\nAdelante con la renovación.");
  expect(button().disabled).toBe(false);
  m.fetch.mockResolvedValueOnce(response({ ...view(), state: "consolidated", canRecordAcceptance: false }));
  await submit();
  const input = JSON.parse(m.fetch.mock.calls[1][1].body);
  expect(input).toMatchObject({ action: "accept", expectedRevision: 0, expectedPolicyRevision: 3, confirmation: { channel: "whatsapp", confirmedBy: "Ana Cliente" } });
  expect(input.evidence).toContain("revisión 2"); expect(m.fetch.mock.calls[1][1].headers["X-Tenant-Context"]).toBe("tenant-a");
});
it("lets a verbal acceptance be recorded as pending and keeps pasted evidence after an uncertain response and reload", async () => {
  await render(); await fill(field("Medio"), "verbal"); await fill(field("¿Quién"), "Ana Cliente");
  expect(container.textContent).toContain("Se guardará con respaldo escrito pendiente");
  expect(container.querySelector('input[type="file"]')).toBeNull();
  await fill(field("Medio"), "email"); await fill(field("Pega"), "Correo original: aceptamos PROP-1");
  m.fetch.mockRejectedValueOnce(new Error("Respuesta perdida")); await submit();
  expect(container.querySelector("textarea")!.value).toContain("aceptamos PROP-1");
  const reload = [...container.querySelectorAll("button")].find(el => el.textContent === "Recargar autorizaciones")!;
  await act(async () => reload.click());
  expect(container.querySelector("textarea")!.value).toContain("aceptamos PROP-1");
});
it("permits attachment-only evidence and sends the original file through multipart", async () => {
  await render(); await fill(field("¿Quién"), "Ana Cliente");
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  Object.defineProperty(input, "files", { value: [new File(["%PDF-1.7\nSynthetic"], "orden.pdf", { type: "application/pdf" })] });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
  m.fetch.mockResolvedValueOnce(response({ ...view(), state: "consolidated", canRecordAcceptance: false }));
  await submit();
  const body = m.fetch.mock.calls[1][1].body as FormData;
  expect((body.get("file") as File).name).toBe("orden.pdf"); expect(JSON.parse(body.get("data") as string).evidence).toBe("");
  expect(m.fetch.mock.calls[1][1].headers["Content-Type"]).toBeUndefined();
});
it("fills sender, contact, sending date and reply context from an attached email and binds the final request to its hash", async () => {
  await render(); m.fetch.mockResolvedValueOnce(response({ tenantId: "tenant-a", proposalId: "proposal-1", ...preview() }));
  await attachEmail();
  expect(field("¿Quién").value).toBe("Ana Cliente"); expect(field("Correo o teléfono").value).toBe("cliente@example.test");
  expect(field("Fecha").value).toBe("2026-11-27"); expect(field("Pega").value).toContain("PROP-1 por 100 USD");
  expect(container.textContent).toContain("Datos leídos del correo adjunto"); expect(m.refresh).not.toHaveBeenCalled();
  m.fetch.mockResolvedValueOnce(response({ ...view(), state: "consolidated", canRecordAcceptance: false })); await submit();
  const body = m.fetch.mock.calls[2][1].body as FormData;
  expect(JSON.parse(body.get("data") as string)).toMatchObject({ acceptedOn: "2026-11-27", confirmation: { confirmedBy: "Ana Cliente", contact: "cliente@example.test", emailSourceHash: "a".repeat(64) } });
});
it("clears only automatically supplied values when the email is removed and preserves manual corrections", async () => {
  await render(); const originalDate = field("Fecha").value;
  m.fetch.mockResolvedValueOnce(response({ tenantId: "tenant-a", proposalId: "proposal-1", ...preview() })); await attachEmail();
  await fill(field("¿Quién"), "Ana Cliente, revisado"); await fill(field("Pega"), "Contexto revisado manualmente");
  await act(async () => [...container.querySelectorAll("button")].find(button => button.textContent === "Quitar archivo")!.click());
  expect(field("¿Quién").value).toBe("Ana Cliente, revisado"); expect(field("Pega").value).toBe("Contexto revisado manualmente");
  expect(field("Correo o teléfono").value).toBe(""); expect(field("Fecha").value).toBe(originalDate);
  expect(container.textContent).not.toContain("Datos leídos del correo adjunto");
});
it("ignores a late email preview after the medium changes", async () => {
  await render(); await fill(field("¿Quién"), "Nombre capturado");
  let resolve!: (value: unknown) => void;
  m.fetch.mockReturnValueOnce(new Promise(value => { resolve = value; })); await attachEmail();
  await fill(field("Medio"), "whatsapp");
  await act(async () => resolve(response({ tenantId: "tenant-a", proposalId: "proposal-1", ...preview() })));
  expect(field("¿Quién").value).toBe("Nombre capturado"); expect(field("Medio").value).toBe("whatsapp");
  expect(container.textContent).not.toContain("Datos leídos del correo adjunto");
});
async function attachPurchaseOrder() {
  const input = container.querySelector<HTMLInputElement>('input[aria-label="Archivo de orden de compra (PO)"]')!;
  Object.defineProperty(input, "files", { value: [new File(["%PDF-1.7\nSynthetic PO"], "PO-123.pdf", { type: "application/pdf" })] });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
}
it("keeps the original email while submitting a separate optional customer PO", async () => {
  await render(); m.fetch.mockResolvedValueOnce(response({ tenantId: "tenant-a", proposalId: "proposal-1", ...preview() }));
  await attachEmail(); await attachPurchaseOrder(); await fill(field("Número de PO"), "PO-123");
  m.fetch.mockResolvedValueOnce(response({ ...view(), state: "consolidated", canRecordAcceptance: false })); await submit();
  const body = m.fetch.mock.calls[2][1].body as FormData;
  expect((body.get("file") as File).name).toBe("confirmacion.eml");
  expect((body.get("purchaseOrderFile") as File).name).toBe("PO-123.pdf");
  expect(JSON.parse(body.get("data") as string)).toMatchObject({ confirmation: { channel: "email", emailSourceHash: "a".repeat(64) }, purchaseOrder: { number: "PO-123" } });
});
it("allows a PO as the written acceptance without requiring another file or pasted text", async () => {
  await render(); await fill(field("Medio"), "purchase_order"); await fill(field("¿Quién"), "Ana Cliente");
  await attachPurchaseOrder();
  expect(container.querySelector<HTMLButtonElement>("form button:not([type])")!.disabled).toBe(false);
  expect(container.querySelector<HTMLTextAreaElement>("textarea")!.required).toBe(false);
  m.fetch.mockResolvedValueOnce(response({ ...view(), state: "consolidated", canRecordAcceptance: false })); await submit();
  const body = m.fetch.mock.calls[1][1].body as FormData;
  expect(body.get("file")).toBeNull(); expect((body.get("purchaseOrderFile") as File).name).toBe("PO-123.pdf");
});
it("offers a separate PO upload after consolidation and links the saved PO", async () => {
  const closed = { ...view(), state: "consolidated" as const, canRecordAcceptance: false, canAttachPurchaseOrder: true,
    case: { revision: 4, policyRevision: 3, rules: [], fingerprint: "a".repeat(64), acceptedOn: "2026-11-27", acceptedAt: "2026-11-27T18:00:00Z", acceptedBy: "seller", acceptanceEvidence: "Aceptamos por correo", decisions: {}, consolidatedAt: "2026-11-27T18:00:00Z", cancelledAt: null } };
  m.fetch.mockResolvedValueOnce(response(closed)); await render(); await attachPurchaseOrder();
  m.fetch.mockResolvedValueOnce(response({ ...closed, case: { ...closed.case, revision: 5, purchaseOrder: { number: "", attachment: { id: "po-file", filename: "PO-123.pdf" }, recordedAt: "2026-12-01T18:00:00Z", recordedBy: "seller" } } })); await submit();
  const body = m.fetch.mock.calls[1][1].body as FormData;
  expect(JSON.parse(body.get("data") as string)).toEqual({ action: "attach-purchase-order", expectedRevision: 4, purchaseOrder: { number: "" } });
  expect(container.textContent).toContain("Aceptamos por correo"); expect(container.textContent).toContain("Ganada consolidada");
  expect([...container.querySelectorAll("a")].find(link => link.textContent?.startsWith("Descargar PO"))?.getAttribute("href")).toBe("/api/proposals/proposal-1/consolidation/evidence/po-file");
});
