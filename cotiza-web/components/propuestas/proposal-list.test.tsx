// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ProposalListCounts, ProposalSummary } from "@/lib/db/proposals";
const m = vi.hoisted(() => ({ query: "status=draft&page=3&q=Fregadora", replace: vi.fn(), fetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: m.replace }), useSearchParams: () => new URLSearchParams(m.query) }));
vi.mock("next/link", () => ({ default: ({ children, ...props }: React.ComponentProps<"a">) => <a {...props}>{children}</a> }));
import { ProposalList } from "./proposal-list";
let root: Root, container: HTMLDivElement;
const proposals = [{ proposalId: "p-old", status: "approved", totalPrice: 1200, outcome: "won", createdAt: "2026-12-01T18:00:00Z", formal: { proposalNumber: "PROP-OLD", subject: "Fregadora Aguascalientes", recipientCompany: "Cuenta Uno", issuerContactName: "Vendedor", currency: "USD" } }] as ProposalSummary[];
beforeEach(async () => { vi.clearAllMocks(); sessionStorage.clear(); m.query = "status=draft&page=3&q=Fregadora"; vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.stubGlobal("fetch", m.fetch); container = document.createElement("div"); document.body.append(container); root = createRoot(container); await act(async () => root.render(<ProposalList proposals={proposals} counts={{ all: 30 } as ProposalListCounts} hasMore tenantName="Empresa" scopeKey="tenant:seller" />)); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
it("opens an independent dossier, keeping the list state and never loading an editor automatically", () => {
  const link = [...container.querySelectorAll("a")].find(a => a.textContent === "PROP-OLD")!;
  const url = new URL(link.href); expect(url.pathname).toBe("/propuestas/p-old");
  expect(url.searchParams.get("returnTo")).toBe("/propuestas?status=draft&page=3&q=Fregadora");
  expect(container.textContent).toContain("Fregadora Aguascalientes"); expect(container.textContent).toContain("1,200.00"); expect(container.textContent).toContain("Ganada");
  expect(container.querySelector("#proposal-subject")).toBeNull(); expect(m.fetch).not.toHaveBeenCalled();
});
it("resets pagination when changing filters and preserves the search", async () => {
  const select = [...container.querySelectorAll("select")][1];
  await act(async () => { select.value = "lost"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  const href = m.replace.mock.calls.at(-1)![0]; const query = new URL(href, "https://test.local").searchParams;
  expect(query.get("outcome")).toBe("lost"); expect(query.get("page")).toBeNull(); expect(query.get("q")).toBe("Fregadora");
});
it("paginates without losing the active filters", async () => {
  await act(async () => [...container.querySelectorAll("button")].find(b => b.textContent === "Siguiente")!.click());
  const query = new URL(m.replace.mock.calls.at(-1)![0], "https://test.local").searchParams;
  expect(query.get("page")).toBe("4"); expect(query.get("status")).toBe("draft");
});
