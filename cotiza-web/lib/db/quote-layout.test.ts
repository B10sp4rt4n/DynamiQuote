import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import type { QuoteLineEditorInput } from "@/lib/validations/quote-editor";
import { emptyQuoteLayout, type QuoteLayout } from "@/lib/domain/quote-layout";
vi.mock("server-only", () => ({}));
const m = vi.hoisted(() => ({ transaction: vi.fn(), find: vi.fn(), update: vi.fn(), create: vi.fn(), read: vi.fn(), insert: vi.fn(), audit: vi.fn(), proposal: vi.fn(), formal: vi.fn() }));
vi.mock("./prisma", () => ({ prisma: { $transaction: m.transaction } }));
import { updateQuoteLinesByTenant } from "./quote-editor";

const layout: QuoteLayout = { ...emptyQuoteLayout(), mode: "sections", showInPdf: true,
  sections: [{ id: "firewall", title: "Firewall core", description: "Protección e instalación" }], lineSections: { hardware: "firewall", labor: "firewall" } };
const input: QuoteLineEditorInput[] = [
  { lineId: "hardware", classification1: "product", classification2: "Equipo", description: "Firewall", quantity: 2, costUnit: 80, priceUnit: 100, mode: "price" },
  { lineId: "labor", classification1: "service", classification2: "Instalación", description: "Instalación", quantity: 1, costUnit: 20, priceUnit: 50, mode: "price" },
];

describe("guardado transaccional de secciones", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    let stored: Record<string, unknown>[] = [];
    let quote = { quote_id: "q1", quote_group_id: "g1", version: 1, status: "draft", client_name: "Cuenta sintética", input_metadata: { pricingCurrency: "USD", evidence: "keep-me" } };
    m.find.mockImplementation(async args => args.orderBy ? { version: 1 } : quote);
    m.read.mockImplementation(async () => stored);
    m.update.mockImplementation(async ({ data }) => { quote = { ...quote, ...data }; return quote; });
    m.create.mockImplementation(async ({ data }) => { quote = data; return quote; });
    m.insert.mockImplementation(async ({ data }) => {
      stored.push({ ...data, cost_unit: new Prisma.Decimal(data.cost_unit), final_price_unit: new Prisma.Decimal(data.final_price_unit), quantity: new Prisma.Decimal(data.quantity), margin_pct: new Prisma.Decimal(data.margin_pct) });
    });
    m.proposal.mockResolvedValue(null);
    m.transaction.mockImplementation(fn => fn({ $executeRaw: vi.fn(),
      quote: { findFirst: m.find, count: async () => 1, update: m.update, create: m.create },
      quote_lines: { findMany: m.read, deleteMany: async () => { stored = []; }, create: m.insert },
      proposals: { findFirst: m.proposal }, proposal_items: { deleteMany: vi.fn(), createMany: vi.fn() },
      proposal_audit_events: { create: m.audit }, formal_proposals: { updateMany: m.formal },
    }));
  });
  it.each([false, true])("conserva importes, clasificación, descripciones y pertenencias; nueva versión=%s", async version => {
    const result = await updateQuoteLinesByTenant("tenant-a", "q1", input, version, layout);
    expect(result!.totals).toMatchObject({ totalCost: 180, totalRevenue: 250, grossProfit: 70 });
    expect(result!.lines.map(line => line.classification1)).toEqual(["product", "service"]);
    expect(result!.layout!.lineSections).toEqual(Object.fromEntries(result!.lines.map(line => [line.lineId, "firewall"])));
    expect(result!.layout!.sections).toEqual(layout.sections);
    expect(result!.quote.currency).toBe("USD");
    if (!version) expect(m.update.mock.calls[0][0].data.input_metadata.evidence).toBe("keep-me");
    expect(m.find.mock.calls.filter(([args]) => !args.orderBy).every(([args]) => args.where.tenantId === "tenant-a")).toBe(true);
  });
  it("copia una instantánea a la propuesta en borrador con números de partida propios", async () => {
    m.proposal.mockResolvedValue({ proposal_id: "p1", status: "draft", formal_proposals: [{ status: "draft" }] });
    await updateQuoteLinesByTenant("tenant-a", "q1", input, false, layout);
    const event = m.audit.mock.calls[0][0].data;
    expect(event).toMatchObject({ tenant_id: "tenant-a", proposal_id: "p1", event_type: "proposal_layout_snapshot" });
    expect(JSON.parse(event.payload).layout.lineSections).toEqual({ "1": "firewall", "2": "firewall" });
    expect(m.formal).toHaveBeenCalled();
  });
  it("no altera la presentación de una propuesta ya autorizada", async () => {
    m.proposal.mockResolvedValue({ proposal_id: "p1", status: "approved", formal_proposals: [{ status: "approved" }] });
    await updateQuoteLinesByTenant("tenant-a", "q1", input, false, layout);
    expect(m.audit).not.toHaveBeenCalled();
    expect(m.formal).not.toHaveBeenCalled();
  });
});
