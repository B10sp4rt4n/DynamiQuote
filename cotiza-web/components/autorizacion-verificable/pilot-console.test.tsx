// @vitest-environment jsdom
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("@clerk/nextjs", () => ({ useReverification: (fn: unknown) => fn }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("next/image", () => ({ default: () => null }));
import { PilotConsole } from "./pilot-console";
import { primary } from "./shared";
type State = Parameters<typeof PilotConsole>[0]["state"];
let root: Root, host: HTMLDivElement;
const fetcher = vi.fn();
const base = {
  actorId: "user_owner", tenant: { id: "synthetic", name: "SynAppsSys" }, singleDevice: true,
  isManager: true, bootstrapConfigured: true, bootstrapFresh: false,
  credentials: [], grants: [], requests: [], managedCredentials: [],
  users: [{ id: "user_owner", name: "Salvador", canApprove: true, canManage: true }],
} satisfies State;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks(); vi.stubGlobal("fetch", fetcher);
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function render(state: State) { await act(async () => { root.render(<PilotConsole state={state} />); }); }
it("explains the missing setup and prevents preparing a self-approved request", async () => {
  await render(base);
  expect(host.textContent).toContain("Empezar: verificar mi cuenta");
  const submit = host.querySelector<HTMLButtonElement>('button[type="submit"]') ?? Array.from(host.querySelectorAll("button")).find(b => b.textContent === "Completa primero el paso 1")!;
  expect(submit.disabled).toBe(true);
  await act(async () => { submit.click(); });
  expect(fetcher).not.toHaveBeenCalled();
  expect(primary).toContain("text-white"); expect(primary).not.toContain("text-zinc-900"); expect(primary).not.toContain("bg-white");
});
it("enables review after setup and shows a direct mobile continuation without a QR dependency", async () => {
  await render({ ...base, credentials: [{ id: "key", label: "Llave", deviceType: "singleDevice", backedUp: false, revokedAt: null }] });
  const amount = host.querySelector<HTMLInputElement>('input[name="amount"]')!;
  expect(amount.checkValidity()).toBe(true);
  amount.value = "1250.001"; expect(amount.checkValidity()).toBe(false); amount.value = "1250.00";
  expect(host.querySelector("form")!.checkValidity()).toBe(true);
  fetcher.mockResolvedValue(new Response(JSON.stringify({ request: { id: "request" }, confirmationUrl: "https://example.test/confirm#secret" }), { status: 200 }));
  await act(async () => { host.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); await new Promise(r => setTimeout(r, 0)); });
  expect(fetcher).toHaveBeenCalledOnce();
  const link = Array.from(host.querySelectorAll("a")).find(a => a.textContent === "Revisar y autorizar en este dispositivo");
  expect(link?.getAttribute("href")).toBe("https://example.test/confirm#secret");
  expect(host.querySelector("img")).toBeNull();
});
it("keeps incompatible synchronized credentials in the preparation step", async () => {
  await render({ ...base, credentials: [{ id: "sync", label: "iCloud", deviceType: "multiDevice", backedUp: true, revokedAt: null }] });
  expect(host.textContent).toContain("Completa primero el paso 1");
  expect(host.textContent).toContain("passkey sincronizada");
});
