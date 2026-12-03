// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ProposalSections } from "./proposal-sections";
let root: Root, container: HTMLDivElement;
const sections = [{ id: "resumen", label: "Resumen", content: <p>Resumen del negocio</p> }, { id: "facturacion", label: "Facturación", content: <input aria-label="Dato fiscal pendiente" defaultValue="captura" /> }, { id: "historial", label: "Historial", content: <p>Registro histórico</p> }];
beforeEach(() => { vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => setTimeout(() => cb(0), 0)); vi.stubGlobal("cancelAnimationFrame", clearTimeout); window.history.replaceState(null, "", "/propuestas/p1"); container = document.createElement("div"); document.body.append(container); root = createRoot(container); });
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
const render = () => act(async () => root.render(<ProposalSections sections={sections} />));
const click = (name: string) => act(async () => [...container.querySelectorAll("button")].find(b => b.textContent === name)!.click());
it("mounts fiscal controls only when requested and retains a pending capture after changing tabs", async () => {
  await render(); expect(container.querySelector("input")).toBeNull();
  await click("Facturación"); const input = container.querySelector("input")!; input.value = "captura pendiente";
  await click("Historial"); expect(container.querySelector("#facturacion")!.hasAttribute("hidden")).toBe(true);
  await click("Facturación"); expect(container.querySelector("input")!.value).toBe("captura pendiente");
  expect(window.location.hash).toBe("#facturacion");
});
it("opens direct fiscal links and supports keyboard navigation", async () => {
  window.history.replaceState(null, "", "/propuestas/p1#facturacion");
  await render(); await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  expect(container.querySelector('[aria-selected="true"]')!.textContent).toBe("Facturación");
  await act(async () => container.querySelector('#tab-facturacion')!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
  expect(container.querySelector('[aria-selected="true"]')!.textContent).toBe("Historial");
});
