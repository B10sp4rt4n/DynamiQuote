// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { emptyQuoteLayout, remapQuoteLayout, type QuoteLayout } from "@/lib/domain/quote-layout";
import { QuoteLineEditor } from "./quote-line-editor";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("recharts", () => ({ Cell: () => null, Pie: () => null, PieChart: () => null, ResponsiveContainer: () => null, Tooltip: () => null }));
const quote = { quoteId: "q1", quoteGroupId: "COT-TEST", clientName: "Cuenta de prueba", proposalName: "Campus", createdAt: "2026-12-05", status: "draft", playbookName: null, totalRevenue: 250, avgMargin: 28, version: 1, versionCount: 1 };
const initial = [
  { lineId: "hardware", sku: "FW", description: "Firewall", quantity: 2, costUnit: 80, priceUnit: 100, marginPct: 20, classification1: "product" as const, classification2: "Equipo" },
  { lineId: "labor", sku: "INSTALL", description: "Instalación", quantity: 1, costUnit: 20, priceUnit: 50, marginPct: 60, classification1: "service" as const, classification2: "Instalación" },
];
let container: HTMLDivElement, root: Root, storedLayout: QuoteLayout, storedLines: typeof initial;
const fetchMock = vi.fn();
function button(text: string) { return [...container.querySelectorAll("button")].find(button => button.textContent === text)!; }
async function click(text: string) { await act(async () => button(text).click()); }
async function edit(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  await act(async () => {
    const prototype = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
}
beforeEach(async () => {
  storedLayout = emptyQuoteLayout(); storedLines = structuredClone(initial); fetchMock.mockReset();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("requestAnimationFrame", () => 0);
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/versions")) return { ok: true, json: async () => ({ quoteGroupId: "COT-TEST", currentQuoteId: "q1", versions: [{ ...quote, closedAt: null, sentAt: null, rejectedAt: null }] }) };
    if (init?.method === "PUT") {
      const payload = JSON.parse(String(init.body));
      const ids = new Map<string, string>(payload.lines.map((line: { lineId: string }) => [line.lineId, `saved-${line.lineId}`]));
      storedLines = payload.lines.map((line: typeof initial[number]) => ({ ...line, lineId: ids.get(line.lineId)! }));
      storedLayout = remapQuoteLayout(payload.layout, ids);
      return { ok: true, json: async () => ({ lines: storedLines, layout: storedLayout, quote, versionCreated: false, totals: {} }) };
    }
    return { ok: true, json: async () => ({ lines: storedLines, layout: storedLayout }) };
  });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  await act(async () => root.render(<QuoteLineEditor quotes={[quote]} />));
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

it("organiza equipo y servicio juntos, guarda el alcance y cambia de modalidad sin alterar las partidas", async () => {
  await click("Por secciones"); await click("Agregar sección");
  await edit(container.querySelector<HTMLInputElement>('[aria-label="Nombre de sección 1"]')!, "Firewall core");
  await edit(container.querySelector<HTMLTextAreaElement>('[aria-label="Descripción de sección 1"]')!, "Protección del perímetro y puesta en marcha.");
  const sectionId = container.querySelector<HTMLSelectElement>('[aria-label="Sección de partida 1"] option:last-child')!.value;
  await edit(container.querySelector<HTMLSelectElement>('[aria-label="Sección de partida 1"]')!, sectionId);
  await edit(container.querySelector<HTMLSelectElement>('[aria-label="Sección de partida 2"]')!, sectionId);
  expect(container.querySelector('section[aria-label="Firewall core"]')!.textContent).toContain("$250.00");
  await click("Básica");
  expect(container.querySelectorAll('fieldset[aria-label="Partidas de cotización"] tbody tr')).toHaveLength(2);
  await click("Por secciones"); await click("Guardar"); await click("Recargar");
  expect(storedLayout.sections[0]).toMatchObject({ title: "Firewall core", description: "Protección del perímetro y puesta en marcha." });
  expect(storedLayout.lineSections).toEqual({ "saved-hardware": sectionId, "saved-labor": sectionId });
  expect(storedLines).toEqual(initial.map(line => ({ ...line, lineId: `saved-${line.lineId}`, mode: "price" })));
  expect(container.querySelector('section[aria-label="Firewall core"]')).not.toBeNull();
});

it("permite alcance vacío, preselecciona Servicio y conserva las partidas al quitar la sección", async () => {
  await click("Por secciones"); await click("Agregar sección"); await click("Agregar servicio");
  expect(container.querySelector('[aria-label="Tipo de partida 3"] button[aria-pressed="true"]')!.textContent).toBe("Servicio");
  await click("Quitar sección");
  expect(container.querySelectorAll('fieldset[aria-label="Partidas de cotización"] tbody tr')).toHaveLength(3);
  expect(container.querySelector('section[aria-label="Sin sección"]')).not.toBeNull();
  await click("Agregar sección"); await click("Guardar");
  expect(storedLayout.sections[0].description).toBe("");
  expect(storedLines).toHaveLength(3);
});
