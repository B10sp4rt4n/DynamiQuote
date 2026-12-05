import { beforeEach, expect, it, vi } from "vitest";
vi.mock("server-only",()=>({}));
const m=vi.hoisted(()=>({ tx:vi.fn(), execute:vi.fn(), find:vi.fn(), lines:vi.fn(), count:vi.fn(), props:vi.fn(), formal:vi.fn(), create:vi.fn(), update:vi.fn(), remove:vi.fn(), insert:vi.fn(), read:vi.fn() }));
vi.mock("@/lib/db/prisma",()=>({prisma:{$transaction:m.tx,quote:{count:m.count}}}));
vi.mock("@/lib/db/quote-editor",()=>({getEditableQuoteLinesByTenant:m.read}));
import { createDraftFromQuoteInput } from "./quote-input";
import type { QuoteInputSource } from "@/lib/domain/quote-input";
const base=()=>({quote_id:"q1",quote_group_id:"COT-1",tenantId:"t1",version:1,status:"draft",input_metadata:null,createdAt:new Date(),total_cost:0,total_revenue:0,client_id:"c1",client_name:"Client",proposal_name:"Test",opportunity_id:"opp1",created_by_user_id:"u1"});
let stored:ReturnType<typeof base>;
const input=()=>({tenantId:"t1",quoteId:"q1",operationId:"op1",mode:"replace" as const,source:{kind:"excel" as const},lines:[{sku:"X",description:"Product",quantity:1,costUnit:80,priceUnit:100,lineType:"product" as const,serviceOrigin:""}]});
beforeEach(()=>{vi.clearAllMocks();stored=base();m.execute.mockResolvedValue(0);m.count.mockResolvedValue(1);m.props.mockResolvedValue(0);m.formal.mockResolvedValue(0);m.lines.mockResolvedValue([{description_final:"",sku:null,cost_unit:0,final_price_unit:0}]);m.find.mockImplementation(async(args)=>args.where.input_metadata?null:args.orderBy?{version:1}:stored);m.update.mockImplementation(async({data})=>({...stored,...data}));m.create.mockImplementation(async({data})=>data);m.read.mockResolvedValue([]);m.tx.mockImplementation(fn=>fn({$executeRaw:m.execute,quote:{findFirst:m.find,count:m.count,create:m.create,update:m.update},quote_lines:{findMany:m.lines,deleteMany:m.remove,createMany:m.insert},proposals:{count:m.props},formal_proposals:{count:m.formal}}));});
it("fills an unused empty initial draft in v1 and preserves quote identity",async()=>{const result=await createDraftFromQuoteInput(input());expect(result!.quote.quoteId).toBe("q1");expect(result!.quote.version).toBe(1);expect(result!.versionCreated).toBe(false);expect(m.create).not.toHaveBeenCalled();expect(m.remove).toHaveBeenCalledWith({where:{quote_id:"q1"}});expect(m.insert.mock.calls[0][0].data[0].quote_id).toBe("q1");expect(m.update.mock.calls[0][0].data.input_metadata.operationId).toBe("op1");});
it.each(["populated","closed","proposal","formal","metadata","laterVersion"])("preserves history and creates v2 for %s",async(reason)=>{if(reason==="populated")m.lines.mockResolvedValue([{description_final:"Existing",sku:"Y",cost_unit:1,final_price_unit:2}]);if(reason==="closed")stored.status="closed";if(reason==="proposal")m.props.mockResolvedValue(1);if(reason==="formal")m.formal.mockResolvedValue(1);if(reason==="metadata")stored.input_metadata={} as never;if(reason==="laterVersion")m.count.mockResolvedValue(2);const result=await createDraftFromQuoteInput(input());expect(result!.quote.version).toBe(2);expect(result!.versionCreated).toBe(true);expect(m.update).not.toHaveBeenCalled();expect(m.remove).not.toHaveBeenCalled();});
it("replays initial-fill operations without another version or duplicate lines",async()=>{m.find.mockImplementation(async(args)=>args.where.input_metadata?{...stored,input_metadata:{inputHash:vi.mocked(m.update).mock.calls[0]?.[0]?.data.input_metadata.inputHash}}:stored);m.find.mockImplementationOnce(async()=>stored).mockImplementationOnce(async()=>null).mockImplementationOnce(async()=>stored).mockImplementationOnce(async()=>({version:1}));const first=await createDraftFromQuoteInput(input());expect(first!.versionCreated).toBe(false);const result=await createDraftFromQuoteInput(input());expect(result!.replayed).toBe(true);expect(result!.quote.quoteId).toBe("q1");expect(m.insert).toHaveBeenCalledOnce();});

it.each(["USD", "MXN"] as const)("persists and returns the explicitly reviewed %s currency", async currency => {
  const source: QuoteInputSource = { kind: "threatdown-pdf", importMode: "items-with-costs",
    pricing: { sourceCurrency: "USD", currency, exchangeRate: currency === "USD" ? 1 : 20 } };
  const result = await createDraftFromQuoteInput({ ...input(), source });
  expect(result!.quote.currency).toBe(currency);
  expect(m.update.mock.calls[0][0].data.input_metadata).toMatchObject({ pricingCurrency: currency, source });
});

it("carries the quote currency into subsequent ordinary imports", async () => {
  stored.input_metadata = { pricingCurrency: "USD" } as never;
  const result = await createDraftFromQuoteInput(input());
  expect(result!.quote.currency).toBe("USD");
  expect(m.create.mock.calls[0][0].data.input_metadata.pricingCurrency).toBe("USD");
});


it("keeps the sectioned initial draft in v1 when its only metadata is its presentation", async () => {
  const layout = { mode: "sections", showInPdf: true, sections: [], lineSections: {} };
  stored.input_metadata = { quoteLayout: layout } as never;
  const result = await createDraftFromQuoteInput(input());
  expect(result!.quote.version).toBe(1);
  expect(result!.layout).toEqual(layout);
});

it("retains section membership of existing items when a template is appended", async () => {
  stored.input_metadata = { quoteLayout: { mode: "sections", showInPdf: true, sections: [{ id: "core", title: "Firewall core", description: "" }], lineSections: { old: "core" } } } as never;
  m.lines.mockResolvedValue([{ line_id: "old", sku: "FW", description_final: "Firewall", quantity: 1, cost_unit: 80, final_price_unit: 100, line_type: "product" }]);
  const result = await createDraftFromQuoteInput({ ...input(), mode: "append" });
  const created = m.insert.mock.calls[0][0].data;
  expect(result!.layout!.lineSections).toEqual({ [created[0].line_id]: "core" });
  expect(result!.layout!.lineSections).not.toHaveProperty(created[1].line_id);
});
