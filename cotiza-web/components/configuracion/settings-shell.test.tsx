// @vitest-environment jsdom
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams("tab=users") }));
vi.mock("next/link", () => ({ default: ({ children, ...props }: ComponentProps<"a">) => <a {...props}>{children}</a> }));

import { GlobalUsersAdministration, SettingsShell } from "./settings-shell";
import type { AppUserSummary } from "@/lib/db/settings";

const companies = [{ id: "a", name: "SynAppsSys", slug: "synappssys" }, { id: "b", name: "Otra empresa", slug: "other" }];
const user: AppUserSummary = {
  userId: "target-a", tenantId: "a", tenantName: "SynAppsSys", active: true, alias: "local", firstName: "Usuario",
  lastName: "Local", role: "user", createdAt: "2026-11-01T00:00:00Z", contactEmail: null, email: "local@example.com",
  phone: null, sellerCode: null, subtenantKey: "a:target-a",
};
const otherUser = { ...user, userId: "target-b", tenantId: "b", tenantName: "Otra empresa", firstName: "Usuario ajeno" };
const props: ComponentProps<typeof SettingsShell> = {
  tenantId: "a", tenantName: "SynAppsSys", tenantSlug: "synappssys", tenantProfile: null, tenantOptions: companies,
  canManageAllTenants: true, canManageUsers: true, users: [user], issuerProfiles: [],
  marginPolicy: { tenantId: "a", createdAt: null, createdBy: null, updatedAt: null, updatedBy: null, minMarginPct: 10,
    maxMarginPct: 35, highPreapprovalMarginPct: 55, ownerRequired: true, requireObserverApproval: false },
};
let root: Root, container: HTMLDivElement;
const fetchMock = vi.fn();
const renderLocal = async (isSuperAdmin = true) => {
  await act(async () => root.render(<SettingsShell {...props} canManageAllTenants={isSuperAdmin} />));
};
const renderGlobal = async () => {
  await act(async () => root.render(<GlobalUsersAdministration users={[user, otherUser]} tenantOptions={companies} />));
};
const button = (label: string) => [...container.querySelectorAll("button")].find(b => b.textContent === label)!;

beforeEach(() => {
  vi.resetAllMocks(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.stubGlobal("fetch", fetchMock);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

it("identifica la empresa local y deja la administración global como acceso separado de superadmin", async () => {
  await renderLocal();
  expect(container.querySelector("h1")?.textContent).toBe("Configuración de SynAppsSys");
  expect(container.textContent).toContain("Usuarios (1)");
  expect(container.querySelector('a[href="/administracion-global"]')).not.toBeNull();
  expect(container.querySelector('input[placeholder="Nombre *"]')?.closest("form")?.textContent).not.toContain("Otra empresa");
  expect(container.textContent).not.toContain("Usuario ajeno");
  await renderLocal(false);
  expect(container.querySelector('a[href="/administracion-global"]')).toBeNull();
});

it("muestra todas las empresas en la sección global", async () => {
  await renderGlobal();
  expect(container.querySelector("h1")?.textContent).toBe("Administración global");
  expect(container.textContent).toContain("Usuarios de todas las empresas (2)");
  expect(container.textContent).toContain("Usuario ajeno");
  expect(container.querySelector('select option[value="b"]')?.textContent).toBe("Otra empresa");
});

it.each([false, true])("la activación envía el alcance correcto desde global=%s", async global => {
  if (global) await renderGlobal(); else await renderLocal();
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ user: { ...user, active: false } }) });
  await act(async () => button("Activo").click());
  expect(fetchMock).toHaveBeenCalledWith(`/api/settings/users/target-a${global ? "?scope=global" : ""}`, { method: "PATCH" });
  expect(container.querySelector("tbody tr")?.textContent).toContain("Inactivo");
});

it.each([false, true])("el cambio de empresa solo aparece en el editor global=%s", async global => {
  if (global) await renderGlobal(); else await renderLocal();
  await act(async () => button("Editar").click());
  const editor = [...container.querySelectorAll("form")].find(form => form.textContent?.includes("Editar usuario"))!;
  expect(editor.querySelector('select option[value="b"]') !== null).toBe(global);
});

it("el alta local conserva la empresa visible sin ofrecer un selector de otras empresas", async () => {
  await renderLocal();
  const form = container.querySelector('input[placeholder="Nombre *"]')!.closest("form")!;
  expect(form.querySelector('option[value="a"]')).toBeNull();
  const fields = { "Nombre *": "Nuevo", "Apellidos *": "Usuario", "Alias (ej. j.perez) *": "nuevo.usuario", "Correo del usuario *": "nuevo@example.com" };
  await act(async () => {
    for (const [placeholder, value] of Object.entries(fields)) {
      const input = form.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`)!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  fetchMock.mockResolvedValue({ ok: true, json: async () => ({ user: { ...user, userId: "new" }, emailSent: true }) });
  await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
  expect(fetchMock).toHaveBeenCalledWith("/api/settings/users", expect.objectContaining({
    body: expect.any(String), method: "POST",
  }));
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ tenantId: "a", email: "nuevo@example.com" });
});
