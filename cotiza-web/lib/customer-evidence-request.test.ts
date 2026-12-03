import { expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { readCustomerEvidenceRequest } from "./customer-evidence-request";
import { readCustomerEvidenceFile, MAX_CUSTOMER_EVIDENCE_BYTES } from "./db/customer-evidence";

it("preserves pasted emails and accepts an original EML alongside structured confirmation", async () => {
  const data = { evidence: "Cliente: acepto PROP-1\nConforme a condiciones", confirmation: { channel: "email", confirmedBy: "Cliente", contact: "" } };
  const form = new FormData(); form.set("data", JSON.stringify(data));
  form.set("file", new File(["From: cliente@example.test\r\nSubject: Acepto PROP-1\r\n\r\nAdelante"], "confirmacion.eml"));
  const result = await readCustomerEvidenceRequest(new Request("https://cotiza.test", { method: "POST", body: form }));
  expect(result.input).toEqual(data); expect(result.file?.mimeType).toBe("message/rfc822");
  expect(Buffer.from(result.file!.bytes).toString()).toContain("Adelante");
});
it("rejects renamed executable content, empty and oversized files", async () => {
  for (const file of [new File(["MZfake"], "confirmacion.png"), new File([], "empty.pdf"), new File([new Uint8Array(MAX_CUSTOMER_EVIDENCE_BYTES + 1)], "large.pdf")]) {
    await expect(readCustomerEvidenceFile(file)).rejects.toMatchObject({ status: 422 });
  }
});
it("limits a chunked body without trusting Content-Length", async () => {
  const stream = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(129 * 1024)); controller.close(); } });
  const request = new Request("https://cotiza.test", { method: "POST", headers: { "Content-Type": "application/json" }, body: stream, duplex: "half" } as RequestInit);
  await expect(readCustomerEvidenceRequest(request)).rejects.toMatchObject({ status: 413 });
});
it("reads the email and PO independently and rejects duplicate PO fields", async () => {
  const form = new FormData(); form.set("data", JSON.stringify({ action: "accept", purchaseOrder: { number: "PO-123" } }));
  form.set("file", new File(["From: cliente@example.test\r\nSubject: Aceptamos\r\n\r\nAdelante"], "confirmacion.eml"));
  form.set("purchaseOrderFile", new File(["%PDF-1.7\nSynthetic PO"], "PO-123.pdf"));
  const request = () => new Request("https://cotiza.test", { method: "POST", body: form });
  const result = await readCustomerEvidenceRequest(request());
  expect(result.file?.mimeType).toBe("message/rfc822"); expect(result.purchaseOrderFile?.filename).toBe("PO-123.pdf");
  form.append("purchaseOrderFile", new File(["%PDF-1.7\nAnother"], "PO-456.pdf"));
  await expect(readCustomerEvidenceRequest(request())).rejects.toMatchObject({ status: 422 });
});
it("bounds combined uploads before they exceed the hosting request limit", async () => {
  const form = new FormData(); form.set("data", JSON.stringify({ action: "accept" }));
  const bytes = new Uint8Array(2100 * 1024); bytes.set(Buffer.from("%PDF-1.7\n"));
  form.set("file", new File([bytes], "respaldo.pdf")); form.set("purchaseOrderFile", new File([bytes], "po.pdf"));
  await expect(readCustomerEvidenceRequest(new Request("https://cotiza.test", { method: "POST", body: form }))).rejects.toMatchObject({ status: 413 });
});
