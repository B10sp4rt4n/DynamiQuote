"use client";

import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Fragment, startTransition, useEffect, useState, type FormEvent } from "react";

import { TenantCapabilitiesPanel } from "./tenant-capabilities-panel";
import { TenantOperationPanel } from "./tenant-operation-panel";
import type { OperationMode } from "@/lib/tenant-operation";
import type { MarginPolicySummary } from "@/lib/db/margin-policies";
import type { AppUserSummary, IssuerProfileSummary } from "@/lib/db/settings";
import type { ActiveTenantOption, ClosingContactLevel, TenantProfile } from "@/lib/db/tenants";

type SettingsShellProps = {
  gmailAvailable?: boolean;
  operationMode?: OperationMode;
  mercadoLibreEntitled?: boolean;
  mercadoLibreAvailable?: boolean;
  playbookFieldEnabled?: boolean;
  crmWorkspaceEnabled?: boolean;
  guidedQuotingEnabled?: boolean;
  threatDownImportEnabled?: boolean;
  commercialEvidenceEnabled?: boolean;
  canSwitchTenant?: boolean;
  canViewTenantConfig?: boolean;
  canManageAllTenants?: boolean;
  canManagePolicy?: boolean;
  canManageUsers?: boolean;
  issuerProfiles: IssuerProfileSummary[];
  marginPolicy: MarginPolicySummary;
  tenantId: string;
  tenantSlug: string;
  tenantOptions?: ActiveTenantOption[];
  tenantName: string;
  tenantProfile: TenantProfile | null;
  users: AppUserSummary[];
};

type Tab = "tenant" | "operation" | "users" | "issuer" | "policy";

type TestEmailTemplate = "alta" | "mantenimiento" | "promocion";

type TestEmailHistoryItem = {
  createdAt: string;
  id: string;
  sent: boolean;
  subject: string | null;
  template: string;
  to: string;
  warning: string | null;
};

function templateLabel(template: string): string {
  if (template === "alta") return "Alta";
  if (template === "mantenimiento") return "Mantenimiento";
  if (template === "promocion") return "Promoción";
  return template;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("es-MX", { dateStyle: "medium" }).format(new Date(value));
}

function statusPill(label: string, active: boolean) {
  return (
    <span
      className={`rounded-full px-2 py-1 text-xs font-medium ${
        active ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"
      }`}
    >
      {label}
    </span>
  );
}

function TenantConfigurationTab({
  issuerProfiles,
  marginPolicy,
  onOpenTab,
  onIssuerProfilesUpdated,
  onMarginPolicyUpdated,
  tenantId,
  tenantName,
  tenantSlug,
  users,
}: {
  issuerProfiles: IssuerProfileSummary[];
  marginPolicy: MarginPolicySummary;
  onOpenTab: (tab: Exclude<Tab, "tenant">) => void;
  onIssuerProfilesUpdated: (profiles: IssuerProfileSummary[]) => void;
  onMarginPolicyUpdated: (policy: MarginPolicySummary) => void;
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  users: AppUserSummary[];
}) {
  const activeUsers = users.filter((user) => user.active);
  const ownerCount = activeUsers.filter((user) => user.role === "owner").length;
  const adminCount = activeUsers.filter((user) => user.role === "admin").length;
  const usersWithSellerCode = activeUsers.filter((user) => Boolean(user.sellerCode)).length;
  const defaultIssuer = issuerProfiles.find((profile) => profile.isDefault) ?? null;
  const fallbackIssuer = issuerProfiles.find((profile) => !profile.isDefault) ?? issuerProfiles[0] ?? null;
  const defaultIssuerReady = Boolean(defaultIssuer);
  const commercialReadiness = [
    ownerCount > 0,
    defaultIssuerReady,
    usersWithSellerCode === activeUsers.length || activeUsers.length === 0,
  ].filter(Boolean).length;
  const [quickActionPending, setQuickActionPending] = useState<"issuer" | "observer" | null>(null);
  const [quickActionError, setQuickActionError] = useState<string | null>(null);
  const [quickActionSuccess, setQuickActionSuccess] = useState<string | null>(null);

  async function toggleObserverApproval() {
    setQuickActionPending("observer");
    setQuickActionError(null);
    setQuickActionSuccess(null);

    try {
      const response = await fetch("/api/settings/margin-policy", {
        body: JSON.stringify({
          highPreapprovalMarginPct: marginPolicy.highPreapprovalMarginPct,
          maxMarginPct: marginPolicy.maxMarginPct,
          minMarginPct: marginPolicy.minMarginPct,
          requireObserverApproval: !marginPolicy.requireObserverApproval,
        }),
        headers: { "Content-Type": "application/json" },
        method: "PUT",
      });

      const data = (await response.json().catch(() => null)) as { error?: string; policy?: MarginPolicySummary } | null;
      if (!response.ok || !data?.policy) {
        throw new Error(data?.error ?? "No fue posible actualizar la política de margen");
      }

      onMarginPolicyUpdated(data.policy);
      setQuickActionSuccess(
        data.policy.requireObserverApproval
          ? "Se activó el observador adicional para la autorización final."
          : "Se desactivó el observador adicional para la autorización final.",
      );
    } catch (error) {
      setQuickActionError(error instanceof Error ? error.message : "Error interno al actualizar la política.");
    } finally {
      setQuickActionPending(null);
    }
  }

  async function assignFallbackIssuerAsDefault() {
    if (!fallbackIssuer) {
      return;
    }

    setQuickActionPending("issuer");
    setQuickActionError(null);
    setQuickActionSuccess(null);

    try {
      const response = await fetch(`/api/settings/issuer-profiles/${fallbackIssuer.logoId}`, {
        method: "PATCH",
      });

      const data = (await response.json().catch(() => null)) as { error?: string; profile?: IssuerProfileSummary } | null;
      if (!response.ok || !data?.profile) {
        throw new Error(data?.error ?? "No fue posible asignar el perfil emisor por default");
      }

      onIssuerProfilesUpdated(
        issuerProfiles.map((profile) => ({
          ...profile,
          isDefault: profile.logoId === data.profile?.logoId,
        })),
      );
      setQuickActionSuccess(`Se asignó ${data.profile.logoName} como perfil emisor por default.`);
    } catch (error) {
      setQuickActionError(error instanceof Error ? error.message : "Error interno al actualizar el perfil emisor.");
    } finally {
      setQuickActionPending(null);
    }
  }

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
        <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">Configuración del tenant</p>
        <h2 className="mt-2 text-2xl font-semibold text-zinc-900">Entorno operativo de {tenantName}</h2>
        <p className="mt-2 max-w-3xl text-sm text-zinc-600">
          Aquí se concentra lo que define el comportamiento comercial y documental propio del tenant: márgenes,
          responsables, defaults de emisión y preparación operativa.
        </p>
      </section>

      <div className="grid gap-5 xl:grid-cols-[1.1fr_0.9fr]">
        <section className="rounded-xl border border-zinc-200 bg-white p-4">
          <h3 className="text-lg font-semibold text-zinc-900">Identidad y alcance</h3>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <p className="text-xs uppercase tracking-[0.14em] text-zinc-500">Tenant ID</p>
              <p className="mt-2 font-mono text-sm text-zinc-900">{tenantId}</p>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <p className="text-xs uppercase tracking-[0.14em] text-zinc-500">Slug</p>
              <p className="mt-2 font-mono text-sm text-zinc-900">{tenantSlug}</p>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-zinc-200 bg-white p-4">
          <h3 className="text-lg font-semibold text-zinc-900">Preparación del entorno</h3>
          <div className="mt-4 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
            <p className="text-sm text-zinc-600">Checklist comercial completado</p>
            <p className="mt-2 text-3xl font-semibold text-zinc-900">{commercialReadiness}/3</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {statusPill(ownerCount > 0 ? "Owner definido" : "Falta owner", ownerCount > 0)}
              {statusPill(defaultIssuerReady ? "Perfil default listo" : "Falta perfil default", defaultIssuerReady)}
              {statusPill(
                usersWithSellerCode === activeUsers.length || activeUsers.length === 0
                  ? "Códigos vendedor completos"
                  : "Faltan códigos vendedor",
                usersWithSellerCode === activeUsers.length || activeUsers.length === 0,
              )}
            </div>
          </div>
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <section className="rounded-xl border border-zinc-200 bg-white p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold text-zinc-900">Parámetros comerciales</h3>
              <p className="text-sm text-zinc-600">Política que gobierna la liberación y aprobación de propuestas.</p>
            </div>
            <button
              className="rounded-lg bg-zinc-100 px-3 py-2 text-xs font-medium text-zinc-800 transition hover:bg-zinc-200"
              onClick={() => onOpenTab("policy")}
              type="button"
            >
              Editar política
            </button>
          </div>

          <div className="mt-4 grid gap-3 md:grid-cols-2">
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <p className="text-xs uppercase tracking-[0.14em] text-zinc-500">Margen mínimo</p>
              <p className="mt-2 text-2xl font-semibold text-zinc-900">{marginPolicy.minMarginPct}%</p>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <p className="text-xs uppercase tracking-[0.14em] text-zinc-500">Margen máximo</p>
              <p className="mt-2 text-2xl font-semibold text-zinc-900">{marginPolicy.maxMarginPct}%</p>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <p className="text-xs uppercase tracking-[0.14em] text-zinc-500">Preaprobación alta</p>
              <p className="mt-2 text-2xl font-semibold text-zinc-900">{marginPolicy.highPreapprovalMarginPct}%</p>
            </div>
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <p className="text-xs uppercase tracking-[0.14em] text-zinc-500">Observador adicional</p>
              <p className="mt-2 text-sm font-medium text-zinc-900">
                {marginPolicy.requireObserverApproval ? "Requerido" : "No requerido"}
              </p>
              <p className="mt-1 text-xs text-zinc-600">Owner obligatorio siempre.</p>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-zinc-200 bg-white p-4">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-semibold text-zinc-900">Defaults operativos</h3>
              <p className="text-sm text-zinc-600">Valores base que impactan propuestas, PDFs y operación diaria.</p>
            </div>
            <div className="flex gap-2">
              <button
                className="rounded-lg bg-zinc-100 px-3 py-2 text-xs font-medium text-zinc-800 transition hover:bg-zinc-200"
                onClick={() => onOpenTab("issuer")}
                type="button"
              >
                Ver emisores
              </button>
              <button
                className="rounded-lg bg-zinc-100 px-3 py-2 text-xs font-medium text-zinc-800 transition hover:bg-zinc-200"
                onClick={() => onOpenTab("users")}
                type="button"
              >
                Ver usuarios
              </button>
            </div>
          </div>

          <div className="mt-4 space-y-3">
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
              <p className="text-xs uppercase tracking-[0.14em] text-zinc-500">Perfil emisor default</p>
              <p className="mt-2 font-medium text-zinc-900">{defaultIssuer?.logoName ?? "Pendiente de definir"}</p>
              <p className="mt-1 text-xs text-zinc-600">{defaultIssuer?.companyName ?? "No hay un emisor predeterminado activo."}</p>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                <p className="text-xs uppercase tracking-[0.14em] text-zinc-500">Owners activos</p>
                <p className="mt-2 text-2xl font-semibold text-zinc-900">{ownerCount}</p>
              </div>
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                <p className="text-xs uppercase tracking-[0.14em] text-zinc-500">Admins activos</p>
                <p className="mt-2 text-2xl font-semibold text-zinc-900">{adminCount}</p>
              </div>
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                <p className="text-xs uppercase tracking-[0.14em] text-zinc-500">Usuarios con código vendedor</p>
                <p className="mt-2 text-2xl font-semibold text-zinc-900">{usersWithSellerCode}/{activeUsers.length}</p>
              </div>
            </div>
          </div>
        </section>
      </div>

      <section className="rounded-xl border border-zinc-200 bg-white p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-zinc-900">Acciones rápidas</h3>
            <p className="text-sm text-zinc-600">Cambios operativos frecuentes sin salir de esta vista.</p>
          </div>
        </div>

        <div className="mt-4 grid gap-4 xl:grid-cols-2">
          <article className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
            <p className="text-sm font-semibold text-zinc-900">Observador adicional</p>
            <p className="mt-1 text-sm text-zinc-600">
              {marginPolicy.requireObserverApproval
                ? "Actualmente la autorización final exige observador adicional."
                : "Actualmente solo aplica la aprobación obligatoria de Owner."}
            </p>
            <button
              className="mt-4 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:opacity-60"
              disabled={quickActionPending !== null}
              onClick={toggleObserverApproval}
              type="button"
            >
              {quickActionPending === "observer"
                ? "Guardando..."
                : marginPolicy.requireObserverApproval
                  ? "Desactivar observador"
                  : "Activar observador"}
            </button>
          </article>

          <article className="rounded-xl border border-zinc-200 bg-zinc-50 p-4">
            <p className="text-sm font-semibold text-zinc-900">Perfil emisor por default</p>
            <p className="mt-1 text-sm text-zinc-600">
              {defaultIssuerReady
                ? `Ya está definido ${defaultIssuer?.logoName} como perfil por default.`
                : fallbackIssuer
                  ? `Se puede asignar ${fallbackIssuer.logoName} como emisor por default en un clic.`
                  : "Aún no hay perfiles de emisor cargados para este tenant."}
            </p>
            <button
              className="mt-4 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:opacity-60"
              disabled={quickActionPending !== null || defaultIssuerReady || !fallbackIssuer}
              onClick={assignFallbackIssuerAsDefault}
              type="button"
            >
              {quickActionPending === "issuer" ? "Guardando..." : "Asignar default"}
            </button>
          </article>
        </div>

        {quickActionError ? <p className="mt-4 text-sm font-medium text-rose-800">{quickActionError}</p> : null}
        {quickActionSuccess ? <p className="mt-4 text-sm font-medium text-emerald-800">{quickActionSuccess}</p> : null}
      </section>
    </div>
  );
}

function RoleBadge({ role }: { role: string }) {
  const colors: Record<string, string> = {
    admin: "bg-violet-100 text-violet-900",
    user: "bg-zinc-200 text-zinc-900",
  };
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-medium ${colors[role] ?? "bg-zinc-100 text-zinc-700"}`}
    >
      {role}
    </span>
  );
}

function UsersTab({
  canManageAllTenants = false,
  globalScope = false,
  onUserDeleted,
  onUserUpdated,
  tenantOptions,
  users,
}: {
  canManageAllTenants?: boolean;
  globalScope?: boolean;
  onUserDeleted: (userId: string) => void;
  onUserUpdated: (user: AppUserSummary) => void;
  tenantOptions: ActiveTenantOption[];
  users: AppUserSummary[];
}) {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resendSuccess, setResendSuccess] = useState<string | null>(null);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editFirstName, setEditFirstName] = useState("");
  const [editLastName, setEditLastName] = useState("");
  const [editAlias, setEditAlias] = useState("");
  const [editRole, setEditRole] = useState<"user" | "admin" | "owner">("user");
  const [editSellerCode, setEditSellerCode] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editContactEmail, setEditContactEmail] = useState("");
  const [editTenantId, setEditTenantId] = useState(tenantOptions[0]?.id ?? "");
  const [editingSuperAdminSellerCodeUserId, setEditingSuperAdminSellerCodeUserId] = useState<string | null>(null);
  const [editSuperAdminSellerCode, setEditSuperAdminSellerCode] = useState("");
  const [editSuperAdminEmail, setEditSuperAdminEmail] = useState("");
  const [editSuperAdminPhone, setEditSuperAdminPhone] = useState("");
  const [editSuperAdminContactEmail, setEditSuperAdminContactEmail] = useState("");
  const scopeQuery = globalScope ? "?scope=global" : "";

  async function toggleActive(userId: string) {
    setPending(userId);
    setError(null);
    try {
      const res = await fetch(`/api/settings/users/${userId}${scopeQuery}`, { method: "PATCH" });
      const data = (await res.json()) as { error?: string; user?: AppUserSummary };
      if (!res.ok || !data.user) throw new Error(data.error ?? "Error al actualizar usuario");
      onUserUpdated(data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setPending(null);
    }
  }

  function beginEdit(user: AppUserSummary) {
    setError(null);
    setEditingUserId(user.userId);
    setEditFirstName(user.firstName);
    setEditLastName(user.lastName);
    setEditAlias(user.alias);
    setEditRole((user.role === "admin" || user.role === "owner" ? user.role : "user") as "user" | "admin" | "owner");
    setEditSellerCode(user.sellerCode ?? "");
    setEditPhone(user.phone ?? "");
    setEditContactEmail(user.contactEmail ?? "");
    setEditTenantId(user.tenantId ?? tenantOptions[0]?.id ?? "");
  }

  function cancelEdit() {
    setEditingUserId(null);
  }

  async function submitEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!editingUserId) return;

    setPending(`edit:${editingUserId}`);
    setError(null);

    try {
      const payload = {
        alias: editAlias,
        contactEmail: editContactEmail || null,
        firstName: editFirstName,
        lastName: editLastName,
        phone: editPhone || null,
        role: editRole,
        sellerCode: editSellerCode || null,
        tenantId: globalScope ? editTenantId : undefined,
      };

      const res = await fetch(`/api/settings/users/${editingUserId}${scopeQuery}`, {
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });

      const data = (await res.json()) as { error?: string; user?: AppUserSummary };
      if (!res.ok || !data.user) throw new Error(data.error ?? "No se pudo editar el usuario");

      onUserUpdated(data.user);
      setEditingUserId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setPending(null);
    }
  }

  // Las cuentas superadmin estan protegidas contra edicion de rol/tenant/estado/nombre/alias
  // desde este panel (ver updateManagedUserByTenant) -- este flujo aparte es la unica
  // excepcion permitida, restringida a codigo de vendedor, correo, telefono y correo de contacto.
  function beginEditSuperAdminSellerCode(user: AppUserSummary) {
    setError(null);
    setEditingSuperAdminSellerCodeUserId(user.userId);
    setEditSuperAdminSellerCode(user.sellerCode ?? "");
    setEditSuperAdminEmail(user.email ?? "");
    setEditSuperAdminPhone(user.phone ?? "");
    setEditSuperAdminContactEmail(user.contactEmail ?? "");
  }

  function cancelEditSuperAdminSellerCode() {
    setEditingSuperAdminSellerCodeUserId(null);
  }

  async function submitEditSuperAdminSellerCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!editingSuperAdminSellerCodeUserId) return;

    setPending(`edit:${editingSuperAdminSellerCodeUserId}`);
    setError(null);

    try {
      const res = await fetch(`/api/settings/users/${editingSuperAdminSellerCodeUserId}${scopeQuery}`, {
        body: JSON.stringify({
          contactEmail: editSuperAdminContactEmail || null,
          email: editSuperAdminEmail || null,
          phone: editSuperAdminPhone || null,
          sellerCode: editSuperAdminSellerCode || null,
        }),
        headers: { "Content-Type": "application/json" },
        method: "PATCH",
      });

      const data = (await res.json()) as { error?: string; user?: AppUserSummary };
      if (!res.ok || !data.user) throw new Error(data.error ?? "No se pudo editar el codigo de vendedor, correo, telefono o correo de contacto");

      onUserUpdated(data.user);
      setEditingSuperAdminSellerCodeUserId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setPending(null);
    }
  }

  async function resendAccess(user: AppUserSummary) {
    setPending(`resend:${user.userId}`);
    setError(null);
    setResendSuccess(null);

    try {
      const res = await fetch(`/api/settings/users/${user.userId}/resend-access${scopeQuery}`, {
        method: "POST",
      });
      const data = (await res.json()) as { error?: string; ok?: boolean };

      if (!res.ok) {
        throw new Error(data.error ?? "No se pudo reenviar el acceso. Revisa la configuración o intenta nuevamente.");
      }

      setResendSuccess(`Acceso reenviado correctamente a ${user.firstName} ${user.lastName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setPending(null);
    }
  }

  async function deleteUser(user: AppUserSummary) {
    if (!confirm(`Se eliminará definitivamente a ${user.firstName} ${user.lastName}. ¿Continuar?`)) {
      return;
    }

    setPending(`delete:${user.userId}`);
    setError(null);

    try {
      const res = await fetch(`/api/settings/users/${user.userId}${scopeQuery}`, { method: "DELETE" });
      const data = (await res.json()) as { deleted?: boolean; error?: string };

      if (!res.ok || !data.deleted) throw new Error(data.error ?? "No se pudo borrar el usuario");
      onUserDeleted(user.userId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="space-y-3">
      {error ? <p className="text-sm font-medium text-rose-800">{error}</p> : null}
      {resendSuccess ? (
        <p className="text-sm font-medium text-emerald-700">{resendSuccess}</p>
      ) : null}

      {canManageAllTenants && editingUserId ? (
        <form className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4" onSubmit={submitEdit}>
          <p className="text-sm font-semibold text-zinc-900">Editar usuario</p>
          <div className="grid gap-3 md:grid-cols-2">
            <input
              className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
              onChange={(event) => setEditFirstName(event.target.value)}
              placeholder="Nombre"
              required
              value={editFirstName}
            />
            <input
              className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
              onChange={(event) => setEditLastName(event.target.value)}
              placeholder="Apellidos"
              required
              value={editLastName}
            />
            <input
              className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
              onChange={(event) => setEditAlias(event.target.value)}
              placeholder="Alias"
              required
              value={editAlias}
            />
            <select
              className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900"
              onChange={(event) => setEditRole(event.target.value as "user" | "admin" | "owner")}
              value={editRole}
            >
              <option value="user">Usuario estándar</option>
              <option value="admin">Administrador</option>
              <option value="owner">Owner</option>
            </select>
            <input
              className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
              onChange={(event) => setEditSellerCode(event.target.value)}
              placeholder="Código vendedor"
              value={editSellerCode}
            />
            <input
              className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
              onChange={(event) => setEditPhone(event.target.value)}
              placeholder="Teléfono"
              value={editPhone}
            />
            <input
              className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
              onChange={(event) => setEditContactEmail(event.target.value)}
              placeholder="Correo de contacto (aparece en documentos)"
              type="email"
              value={editContactEmail}
            />
            {globalScope ? <select
              className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900"
              onChange={(event) => setEditTenantId(event.target.value)}
              required
              value={editTenantId}
            >
              {tenantOptions.map((tenant) => (
                <option key={tenant.id} value={tenant.id}>
                  {tenant.name}
                </option>
              ))}
            </select> : null}
          </div>
          <div className="flex gap-2">
            <button
              className="rounded-lg bg-zinc-900 px-3 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:opacity-60"
              disabled={pending === `edit:${editingUserId}`}
              type="submit"
            >
              {pending === `edit:${editingUserId}` ? "Guardando..." : "Guardar cambios"}
            </button>
            <button
              className="rounded-lg bg-zinc-100 px-3 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-200"
              onClick={cancelEdit}
              type="button"
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : null}

      {canManageAllTenants && editingSuperAdminSellerCodeUserId ? (
        <form
          className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4"
          onSubmit={submitEditSuperAdminSellerCode}
        >
          <p className="text-sm font-semibold text-zinc-900">Editar código vendedor / correo / teléfono / correo de contacto (cuenta superadmin)</p>
          <p className="text-xs text-zinc-500">
            Las cuentas superadmin están protegidas contra cambios de rol, tenant, estado, alias
            o nombre desde este panel. Solo se pueden editar código vendedor, correo, teléfono y
            correo de contacto.
          </p>
          <div className="grid gap-3 md:grid-cols-2">
            <input
              className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
              onChange={(event) => setEditSuperAdminSellerCode(event.target.value)}
              placeholder="Código vendedor"
              value={editSuperAdminSellerCode}
            />
            <input
              className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
              onChange={(event) => setEditSuperAdminEmail(event.target.value)}
              placeholder="Correo (acceso)"
              type="email"
              value={editSuperAdminEmail}
            />
            <input
              className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
              onChange={(event) => setEditSuperAdminPhone(event.target.value)}
              placeholder="Teléfono"
              value={editSuperAdminPhone}
            />
            <input
              className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
              onChange={(event) => setEditSuperAdminContactEmail(event.target.value)}
              placeholder="Correo de contacto (aparece en documentos)"
              type="email"
              value={editSuperAdminContactEmail}
            />
          </div>
          <div className="flex gap-2">
            <button
              className="rounded-lg bg-zinc-900 px-3 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:opacity-60"
              disabled={pending === `edit:${editingSuperAdminSellerCodeUserId}`}
              type="submit"
            >
              {pending === `edit:${editingSuperAdminSellerCodeUserId}` ? "Guardando..." : "Guardar cambios"}
            </button>
            <button
              className="rounded-lg bg-zinc-100 px-3 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-200"
              onClick={cancelEditSuperAdminSellerCode}
              type="button"
            >
              Cancelar
            </button>
          </div>
        </form>
      ) : null}

      <div className="overflow-x-auto overflow-y-hidden rounded-xl border border-zinc-200">
        <table className="min-w-[1200px] divide-y divide-zinc-200 text-sm">
          <thead className="bg-zinc-50 text-left text-zinc-600">
            <tr>
              {canManageAllTenants ? <th className="px-4 py-3 font-medium">Empresa</th> : null}
              <th className="px-4 py-3 font-medium">Usuario</th>
              <th className="px-4 py-3 font-medium">Correo</th>
              <th className="px-4 py-3 font-medium">Correo de contacto</th>
              <th className="px-4 py-3 font-medium">Teléfono</th>
              <th className="px-4 py-3 font-medium">Alias</th>
              <th className="px-4 py-3 font-medium">Rol</th>
              <th className="px-4 py-3 font-medium">Subtenant</th>
              <th className="px-4 py-3 font-medium">Código vendedor</th>
              <th className="px-4 py-3 font-medium">Alta</th>
              <th className="px-4 py-3 font-medium">Estado</th>
              {canManageAllTenants ? <th className="px-4 py-3 font-medium">Acciones</th> : null}
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 bg-white">
            {users.map((user) => (
              <tr key={user.userId} className={user.active ? "" : "opacity-50"}>
                {canManageAllTenants ? (
                  <td className="px-4 py-3 text-zinc-500">{user.tenantName ?? "Sin empresa"}</td>
                ) : null}
                <td className="px-4 py-3 text-zinc-900">
                  {user.firstName} {user.lastName}
                </td>
                <td className="px-4 py-3 text-zinc-500">
                  {user.email ? (
                    <a
                      className="hover:underline"
                      href={`mailto:${user.email}`}
                    >
                      {user.email}
                    </a>
                  ) : (
                    <span className="text-zinc-400">—</span>
                  )}
                </td>
                <td className="px-4 py-3 text-zinc-500">{user.contactEmail ?? "—"}</td>
                <td className="px-4 py-3 text-zinc-500">{user.phone ?? "—"}</td>
                <td className="px-4 py-3 font-mono text-xs text-zinc-600">{user.alias}</td>
                <td className="px-4 py-3">
                  <RoleBadge role={user.role} />
                </td>
                <td className="px-4 py-3 font-mono text-xs text-zinc-500">{user.subtenantKey}</td>
                <td className="px-4 py-3 text-zinc-500">{user.sellerCode ?? "—"}</td>
                <td className="px-4 py-3 text-zinc-500">{formatDate(user.createdAt)}</td>
                <td className="px-4 py-3">
                  <button
                    className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
                      user.active
                        ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-200"
                        : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
                    } disabled:cursor-not-allowed`}
                    disabled={pending === user.userId}
                    onClick={() => toggleActive(user.userId)}
                    type="button"
                  >
                    {pending === user.userId ? "..." : user.active ? "Activo" : "Inactivo"}
                  </button>
                </td>
                {canManageAllTenants ? (
                  <td className="px-4 py-3 whitespace-nowrap">
                    {user.role.toLowerCase().includes("superadmin") ? (
                      <div className="flex gap-2 whitespace-nowrap pr-2">
                        <span className="text-xs font-medium text-zinc-600">Protegido</span>
                        <button
                          className="rounded-lg bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-700 transition hover:bg-zinc-200"
                          onClick={() => beginEditSuperAdminSellerCode(user)}
                          type="button"
                        >
                          Editar código vendedor / correo / teléfono
                        </button>
                        <button
                          className="rounded-lg bg-sky-100 px-3 py-1 text-xs font-medium text-sky-700 transition hover:bg-sky-200 disabled:opacity-60"
                          disabled={pending === `resend:${user.userId}`}
                          onClick={() => void resendAccess(user)}
                          type="button"
                        >
                          {pending === `resend:${user.userId}` ? "..." : "Reenviar acceso"}
                        </button>
                      </div>
                    ) : (
                      <div className="flex gap-2 whitespace-nowrap pr-2">
                        <button
                          className="rounded-lg bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-700 transition hover:bg-zinc-200"
                          onClick={() => beginEdit(user)}
                          type="button"
                        >
                          Editar
                        </button>
                        <button
                          className="rounded-lg bg-sky-100 px-3 py-1 text-xs font-medium text-sky-700 transition hover:bg-sky-200 disabled:opacity-60"
                          disabled={pending === `resend:${user.userId}`}
                          onClick={() => void resendAccess(user)}
                          type="button"
                        >
                          {pending === `resend:${user.userId}` ? "..." : "Reenviar acceso"}
                        </button>
                        <button
                          className="rounded-lg bg-rose-100 px-3 py-1 text-xs font-medium text-rose-700 transition hover:bg-rose-200 disabled:opacity-60"
                          disabled={pending === `delete:${user.userId}`}
                          onClick={() => void deleteUser(user)}
                          type="button"
                        >
                          {pending === `delete:${user.userId}` ? "..." : "Borrar"}
                        </button>
                      </div>
                    )}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {users.length === 0 && (
        <p className="text-sm text-zinc-500">{globalScope ? "No hay usuarios registrados." : "No hay usuarios para esta empresa."}</p>
      )}
    </div>
  );
}

function CreateUserForm({
  globalScope = false,
  onCreated,
  tenantOptions,
}: {
  globalScope?: boolean;
  onCreated: (user: AppUserSummary) => void;
  tenantOptions: ActiveTenantOption[];
}) {
  const [alias, setAlias] = useState("");
  const [email, setEmail] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [sellerCode, setSellerCode] = useState("");
  const [phone, setPhone] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [role, setRole] = useState<"user" | "admin" | "owner">("user");
  const [tenantId, setTenantId] = useState(globalScope ? "" : (tenantOptions[0]?.id ?? ""));
  const [userId, setUserId] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const canSelectTenant = globalScope;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);

    if (canSelectTenant && tenantId === "") {
      setError("Selecciona un tenant antes de crear el usuario.");
      return;
    }

    setPending(true);

    try {
      const payload = {
        alias,
        contactEmail: contactEmail || null,
        email,
        firstName,
        lastName,
        phone: phone || null,
        role,
        sellerCode: sellerCode || null,
        tenantId: tenantId || undefined,
        userId: userId.trim() || undefined,
      };

      const res = await fetch(`/api/settings/users${globalScope ? "?scope=global" : ""}`, {
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });

      const data = (await res.json()) as {
        error?: string;
        user?: AppUserSummary;
        clerkSynced?: boolean;
        clerkWarning?: string | null;
        emailSent?: boolean;
        emailWarning?: string | null;
        invitationSent?: boolean;
      };

      if (!res.ok || !data.user) {
        throw new Error(data.error ?? "No fue posible crear el usuario");
      }

      onCreated(data.user);
      setAlias("");
      setEmail("");
      setFirstName("");
      setLastName("");
      setSellerCode("");
      setUserId("");
      setRole("user");
      setSuccess(
        data.emailSent
          ? data.clerkWarning
            ? `Usuario creado. Invitación enviada a ${email}. Nota: ${data.clerkWarning}`
            : `Usuario creado. Invitación enviada a ${email}.`
          : data.clerkSynced
            ? "Usuario creado y vinculado a Clerk correctamente."
            : data.emailWarning ?? data.clerkWarning ?? "Usuario creado, pero no se pudo enviar invitación por correo.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4" onSubmit={onSubmit}>
      <p className="text-sm font-semibold text-zinc-900">Nuevo usuario</p>
      <div className="grid gap-3 md:grid-cols-2">
        <input
          className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
          onChange={(event) => setFirstName(event.target.value)}
          placeholder="Nombre *"
          required
          value={firstName}
        />
        <input
          className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
          onChange={(event) => setLastName(event.target.value)}
          placeholder="Apellidos *"
          required
          value={lastName}
        />
        <input
          className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
          onChange={(event) => setAlias(event.target.value)}
          placeholder="Alias (ej. j.perez) *"
          required
          value={alias}
        />
        <input
          className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
          onChange={(event) => setEmail(event.target.value)}
          placeholder="Correo del usuario *"
          required
          type="email"
          value={email}
        />
        <select
          className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900"
          onChange={(event) => setRole(event.target.value as "user" | "admin" | "owner")}
          value={role}
        >
          <option value="user">Usuario estándar</option>
          <option value="admin">Administrador</option>
          <option value="owner">Owner</option>
        </select>
        <input
          className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
          onChange={(event) => setSellerCode(event.target.value)}
          placeholder="Código vendedor (opcional)"
          value={sellerCode}
        />
        <input
          className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
          onChange={(event) => setPhone(event.target.value)}
          placeholder="Teléfono (opcional)"
          value={phone}
        />
        <input
          className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
          onChange={(event) => setContactEmail(event.target.value)}
          placeholder="Correo de contacto (opcional, aparece en documentos)"
          type="email"
          value={contactEmail}
        />
        <input
          className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
          onChange={(event) => setUserId(event.target.value)}
          placeholder="ID interno/admin (opcional)"
          value={userId}
        />
        {canSelectTenant ? (
          <select
            className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 md:col-span-2"
            onChange={(event) => setTenantId(event.target.value)}
            value={tenantId}
          >
            <option disabled value="">
              — Selecciona tenant —
            </option>
            {tenantOptions.map((tenant) => (
              <option key={tenant.id} value={tenant.id}>
                {tenant.name}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      {error ? <p className="text-xs font-medium text-rose-800">{error}</p> : null}
      {success ? <p className="text-xs font-medium text-emerald-800">{success}</p> : null}
      <div>
        <button
          className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:opacity-60"
          disabled={pending}
          type="submit"
        >
          {pending ? "Creando..." : "Crear usuario"}
        </button>
      </div>
    </form>
  );
}

function slugifyTenantName(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function CreateTenantForm() {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [isError, setIsError] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setMessage(null);
    setIsError(false);

    try {
      const res = await fetch("/api/settings/tenants", {
        body: JSON.stringify({ name: name.trim(), slug: slug.trim() }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });

      const data = (await res.json()) as { error?: string; tenant?: ActiveTenantOption };
      if (!res.ok || !data.tenant) {
        throw new Error(data.error ?? "No se pudo crear el tenant");
      }

      setMessage(`Tenant "${data.tenant.name}" creado. Recargando...`);
      window.location.reload();
    } catch (err) {
      setIsError(true);
      setMessage(err instanceof Error ? err.message : "Error desconocido");
      setPending(false);
    }
  }

  return (
    <form className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4 md:grid-cols-2" onSubmit={onSubmit}>
      <p className="text-sm font-semibold text-zinc-900 md:col-span-2">Nueva empresa (tenant)</p>
      <p className="text-xs text-zinc-500 md:col-span-2">
        Solo crea el registro del tenant. El primer usuario se invita despues desde la pestaña &quot;Usuarios&quot;.
      </p>
      <label className="text-sm text-zinc-700">
        Nombre
        <input
          className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
          onChange={(event) => {
            const value = event.target.value;
            setName(value);
            if (!slugTouched) {
              setSlug(slugifyTenantName(value));
            }
          }}
          placeholder="Ej. Grupo Industrial Acme"
          required
          value={name}
        />
      </label>
      <label className="text-sm text-zinc-700">
        Slug
        <input
          className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
          onChange={(event) => {
            setSlugTouched(true);
            setSlug(event.target.value);
          }}
          pattern="[a-z0-9]+(-[a-z0-9]+)*"
          placeholder="grupo-industrial-acme"
          required
          value={slug}
        />
      </label>
      <div className="flex items-center gap-3 md:col-span-2">
        <button
          className="rounded-lg bg-zinc-900 px-3 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:opacity-60"
          disabled={pending}
          type="submit"
        >
          {pending ? "Creando..." : "Crear tenant"}
        </button>
        {message ? (
          <p className={`text-sm ${isError ? "text-rose-700" : "text-zinc-600"}`}>{message}</p>
        ) : null}
      </div>
    </form>
  );
}

function TestEmailForm({ tenantName }: { tenantName: string }) {
  const [to, setTo] = useState("");
  const [template, setTemplate] = useState<TestEmailTemplate>("alta");
  const [customSubject, setCustomSubject] = useState("");
  const [customMessage, setCustomMessage] = useState("");
  const [historyFilterTemplate, setHistoryFilterTemplate] = useState<"all" | TestEmailTemplate>("all");
  const [historyFilterStatus, setHistoryFilterStatus] = useState<"all" | "sent" | "failed">("all");
  const [historySearchTo, setHistorySearchTo] = useState("");
  const [pending, setPending] = useState(false);
  const [historyPending, setHistoryPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<TestEmailHistoryItem[]>([]);
  const [success, setSuccess] = useState<string | null>(null);

  const filteredHistory = history.filter((item) => {
    if (historyFilterTemplate !== "all" && item.template !== historyFilterTemplate) {
      return false;
    }

    if (historyFilterStatus === "sent" && !item.sent) {
      return false;
    }

    if (historyFilterStatus === "failed" && item.sent) {
      return false;
    }

    if (historySearchTo.trim().length > 0 && !item.to.toLowerCase().includes(historySearchTo.trim().toLowerCase())) {
      return false;
    }

    return true;
  });

  async function loadHistory() {
    setHistoryPending(true);
    setError(null);

    try {
      const res = await fetch("/api/settings/test-email", { method: "GET" });
      const data = (await res.json()) as { error?: string; history?: TestEmailHistoryItem[] };

      if (!res.ok) {
        throw new Error(data.error ?? "No se pudo cargar el historial");
      }

      setHistory(data.history ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setHistoryPending(false);
    }
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    setPending(true);

    try {
      const res = await fetch("/api/settings/test-email", {
        body: JSON.stringify({
          customMessage: customMessage.trim() || undefined,
          customSubject: customSubject.trim() || undefined,
          template,
          to,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      });

      const data = (await res.json()) as {
        error?: string;
        history?: TestEmailHistoryItem[];
        sent?: boolean;
        warning?: string | null;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "No se pudo enviar el correo de prueba");
      }

      if (data.history) {
        setHistory(data.history);
      }

      if (data.sent) {
        setSuccess(`Correo de prueba enviado a ${to}.`);
      } else {
        setError(data.warning ?? "No se pudo enviar el correo de prueba.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4" onSubmit={onSubmit}>
      <p className="text-sm font-semibold text-zinc-900">Correo de pruebas</p>
      <p className="text-xs text-zinc-600">
        Envía mensajes de alta, mantenimiento o promoción para validar plantillas de {tenantName}.
      </p>

      <div className="grid gap-3 md:grid-cols-2">
        <input
          className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
          onChange={(event) => setTo(event.target.value)}
          placeholder="Correo destino *"
          required
          type="email"
          value={to}
        />
        <select
          className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900"
          onChange={(event) => setTemplate(event.target.value as TestEmailTemplate)}
          value={template}
        >
          <option value="alta">Alta de usuario</option>
          <option value="mantenimiento">Mantenimiento</option>
          <option value="promocion">Promoción</option>
        </select>
        <input
          className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500 md:col-span-2"
          onChange={(event) => setCustomSubject(event.target.value)}
          placeholder="Asunto personalizado (opcional)"
          value={customSubject}
        />
        <textarea
          className="min-h-24 rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500 md:col-span-2"
          onChange={(event) => setCustomMessage(event.target.value)}
          placeholder="Mensaje personalizado (opcional)"
          value={customMessage}
        />
      </div>

      {error ? <p className="text-xs font-medium text-rose-800">{error}</p> : null}
      {success ? <p className="text-xs font-medium text-emerald-800">{success}</p> : null}

      <div>
        <button
          className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:opacity-60"
          disabled={pending}
          type="submit"
        >
          {pending ? "Enviando..." : "Enviar correo de prueba"}
        </button>
        <button
          className="ml-2 rounded-lg bg-zinc-100 px-4 py-2 text-sm font-medium text-zinc-800 transition hover:bg-zinc-200 disabled:opacity-60"
          disabled={historyPending}
          onClick={loadHistory}
          type="button"
        >
          {historyPending ? "Actualizando..." : "Actualizar historial"}
        </button>
      </div>

      <div className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-100/60 p-3 md:grid-cols-3">
        <select
          className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900"
          onChange={(event) => setHistoryFilterTemplate(event.target.value as "all" | TestEmailTemplate)}
          value={historyFilterTemplate}
        >
          <option value="all">Tipo: todos</option>
          <option value="alta">Tipo: alta</option>
          <option value="mantenimiento">Tipo: mantenimiento</option>
          <option value="promocion">Tipo: promoción</option>
        </select>

        <select
          className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900"
          onChange={(event) => setHistoryFilterStatus(event.target.value as "all" | "sent" | "failed")}
          value={historyFilterStatus}
        >
          <option value="all">Estatus: todos</option>
          <option value="sent">Estatus: enviados</option>
          <option value="failed">Estatus: fallidos</option>
        </select>

        <input
          className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-500"
          onChange={(event) => setHistorySearchTo(event.target.value)}
          placeholder="Buscar por correo destino"
          value={historySearchTo}
        />
      </div>

      <div className="overflow-x-auto overflow-y-hidden rounded-xl border border-zinc-200 bg-white">
        <table className="min-w-[900px] divide-y divide-zinc-200 text-sm">
          <thead className="bg-zinc-50 text-left text-zinc-700">
            <tr>
              <th className="px-4 py-3 font-medium">Fecha</th>
              <th className="px-4 py-3 font-medium">Destino</th>
              <th className="px-4 py-3 font-medium">Tipo</th>
              <th className="px-4 py-3 font-medium">Asunto</th>
              <th className="px-4 py-3 font-medium">Estatus</th>
              <th className="px-4 py-3 font-medium">Detalle</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 bg-white">
            {filteredHistory.map((item) => (
              <tr key={item.id}>
                <td className="px-4 py-3 text-zinc-700">{formatDate(item.createdAt)}</td>
                <td className="px-4 py-3 text-zinc-900">{item.to}</td>
                <td className="px-4 py-3 text-zinc-700">{templateLabel(item.template)}</td>
                <td className="px-4 py-3 text-zinc-700">{item.subject ?? "—"}</td>
                <td className="px-4 py-3">
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                      item.sent ? "bg-emerald-100 text-emerald-900" : "bg-rose-100 text-rose-900"
                    }`}
                  >
                    {item.sent ? "Enviado" : "Falló"}
                  </span>
                </td>
                <td className="px-4 py-3 text-zinc-600">{item.warning ?? "Sin errores"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {history.length === 0 ? <p className="text-xs text-zinc-600">Aún no hay correos de prueba registrados.</p> : null}
      {history.length > 0 && filteredHistory.length === 0 ? (
        <p className="text-xs text-zinc-600">No hay resultados con los filtros actuales.</p>
      ) : null}
    </form>
  );
}

function MarginPolicyTab({
  canManagePolicy = false,
  initial,
  onPolicyUpdated,
}: {
  canManagePolicy?: boolean;
  initial: MarginPolicySummary;
  onPolicyUpdated?: (policy: MarginPolicySummary) => void;
}) {
  const [minMarginPct, setMinMarginPct] = useState(String(initial.minMarginPct));
  const [maxMarginPct, setMaxMarginPct] = useState(String(initial.maxMarginPct));
  const [highPreapprovalMarginPct, setHighPreapprovalMarginPct] = useState(String(initial.highPreapprovalMarginPct));
  const [requireObserverApproval, setRequireObserverApproval] = useState(initial.requireObserverApproval);
  const [policy, setPolicy] = useState(initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    startTransition(() => {
      setMinMarginPct(String(initial.minMarginPct));
      setMaxMarginPct(String(initial.maxMarginPct));
      setHighPreapprovalMarginPct(String(initial.highPreapprovalMarginPct));
      setRequireObserverApproval(initial.requireObserverApproval);
      setPolicy(initial);
    });
  }, [initial]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!canManagePolicy) {
      setError("No tienes permisos para editar la politica de margen.");
      return;
    }

    setPending(true);
    setError(null);
    setSuccess(null);

    try {
      const payload = {
        highPreapprovalMarginPct: Number(highPreapprovalMarginPct),
        maxMarginPct: Number(maxMarginPct),
        minMarginPct: Number(minMarginPct),
        requireObserverApproval,
      };

      const res = await fetch("/api/settings/margin-policy", {
        body: JSON.stringify(payload),
        headers: { "Content-Type": "application/json" },
        method: "PUT",
      });

      const data = (await res.json()) as { error?: string; policy?: MarginPolicySummary };

      if (!res.ok || !data.policy) {
        throw new Error(data.error ?? "No se pudo actualizar la politica de margen");
      }

      setPolicy(data.policy);
  onPolicyUpdated?.(data.policy);
      setSuccess("Politica de margen guardada correctamente.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="grid gap-4 rounded-xl border border-zinc-200 bg-zinc-50 p-4" onSubmit={onSubmit}>
      <div className="flex flex-col gap-1">
        <p className="text-sm font-semibold text-zinc-900">Politica de margen del tenant</p>
        <p className="text-xs text-zinc-600">
          Define el rango de liberacion y el umbral alto para preaprobacion informativa.
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <label className="grid gap-1 text-sm text-zinc-700">
          Margen minimo permitido
          <input
            className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900"
            disabled={!canManagePolicy}
            max={99.99}
            min={0}
            onChange={(event) => setMinMarginPct(event.target.value)}
            step={0.01}
            type="number"
            value={minMarginPct}
          />
        </label>
        <label className="grid gap-1 text-sm text-zinc-700">
          Margen maximo permitido
          <input
            className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900"
            disabled={!canManagePolicy}
            max={99.99}
            min={0}
            onChange={(event) => setMaxMarginPct(event.target.value)}
            step={0.01}
            type="number"
            value={maxMarginPct}
          />
        </label>
        <label className="grid gap-1 text-sm text-zinc-700">
          Umbral alto para preaprobacion informativa
          <input
            className="rounded-lg border border-zinc-400 bg-white px-3 py-2 text-sm text-zinc-900"
            disabled={!canManagePolicy}
            max={99.99}
            min={0}
            onChange={(event) => setHighPreapprovalMarginPct(event.target.value)}
            step={0.01}
            type="number"
            value={highPreapprovalMarginPct}
          />
        </label>
        <label className="flex items-center gap-3 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-700">
          <input
            checked={requireObserverApproval}
            disabled={!canManagePolicy}
            onChange={(event) => setRequireObserverApproval(event.target.checked)}
            type="checkbox"
          />
          Requerir observador adicional para autorizacion final
        </label>
      </div>

      <div className="rounded-lg border border-zinc-200 bg-white px-3 py-3 text-xs text-zinc-600">
        <p className="font-medium text-zinc-800">Owner obligatorio siempre</p>
        <p>
          El sistema fuerza la aprobacion de Owner para autorizar propuestas. Este control no es editable desde la UI.
        </p>
      </div>

      <div className="grid gap-2 text-xs text-zinc-600 md:grid-cols-2">
        <div>
          <span className="font-medium text-zinc-800">Tenant:</span> {policy.tenantId}
        </div>
        <div>
          <span className="font-medium text-zinc-800">Actualizado:</span>{" "}
          {policy.updatedAt ? formatDate(policy.updatedAt) : "Sin cambios guardados"}
        </div>
      </div>

      {error ? <p className="text-xs font-medium text-rose-800">{error}</p> : null}
      {success ? <p className="text-xs font-medium text-emerald-800">{success}</p> : null}

      <div>
        <button
          className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:opacity-60"
          disabled={!canManagePolicy || pending}
          type="submit"
        >
          {pending ? "Guardando..." : "Guardar politica"}
        </button>
      </div>
    </form>
  );
}

function IssuerProfilesTab({
  canEditProfile = false,
  issuerProfiles: initial,
  onProfilesUpdated,
  tenantProfile,
}: {
  canEditProfile?: boolean;
  issuerProfiles: IssuerProfileSummary[];
  onProfilesUpdated?: (profiles: IssuerProfileSummary[]) => void;
  tenantProfile: TenantProfile | null;
}) {
  const [profiles, setProfiles] = useState(initial);
  const [companyName, setCompanyName] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoName, setLogoName] = useState("");
  const [logoType, setLogoType] = useState<"issuer" | "client">("issuer");
  const [pending, setPending] = useState<string | null>(null);
  const [uploadPending, setUploadPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rfc, setRfc] = useState(tenantProfile?.rfc ?? "");
  const [razonSocial, setRazonSocial] = useState(tenantProfile?.razonSocial ?? "");
  const [fiscalRegime, setFiscalRegime] = useState(tenantProfile?.fiscalRegime ?? "");
  const [fiscalZipCode, setFiscalZipCode] = useState(tenantProfile?.fiscalZipCode ?? "");
  const [address, setAddress] = useState(tenantProfile?.address ?? "");
  const [website, setWebsite] = useState(tenantProfile?.website ?? "");
  const [closingContactLabel, setClosingContactLabel] = useState(tenantProfile?.closingContactLabel ?? "");
  const [closingContactLevel, setClosingContactLevel] = useState<ClosingContactLevel>(
    tenantProfile?.closingContactLevel ?? "contacto_correo_telefono",
  );
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [savingClosingContact, setSavingClosingContact] = useState(false);
  const [closingContactMessage, setClosingContactMessage] = useState<string | null>(null);
  const [expiryAlertDaysBefore, setExpiryAlertDaysBefore] = useState(
    String(tenantProfile?.expiryAlertDaysBefore ?? 3),
  );
  const [savingExpiryAlert, setSavingExpiryAlert] = useState(false);
  const [expiryAlertMessage, setExpiryAlertMessage] = useState<string | null>(null);
  const [editingLogoId, setEditingLogoId] = useState<string | null>(null);
  const [editLogoName, setEditLogoName] = useState("");
  const [editCompanyName, setEditCompanyName] = useState("");
  const [editLogoFile, setEditLogoFile] = useState<File | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  async function saveTenantProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingProfile(true);
    setProfileMessage(null);

    try {
      const res = await fetch("/api/settings/tenant-profile", {
        body: JSON.stringify({
          address: address.trim() || null,
          fiscalRegime: fiscalRegime.trim() || null,
          fiscalZipCode: fiscalZipCode.trim() || null,
          razonSocial: razonSocial.trim() || null,
          rfc: rfc.trim() || null,
          website: website.trim() || null,
        }),
        headers: { "Content-Type": "application/json" },
        method: "PUT",
      });

      const data = (await res.json()) as { error?: string; profile?: TenantProfile };
      if (!res.ok || !data.profile) {
        throw new Error(data.error ?? "No se pudieron guardar los datos fiscales");
      }

      setRfc(data.profile.rfc ?? "");
      setRazonSocial(data.profile.razonSocial ?? "");
      setFiscalRegime(data.profile.fiscalRegime ?? "");
      setFiscalZipCode(data.profile.fiscalZipCode ?? "");
      setAddress(data.profile.address ?? "");
      setWebsite(data.profile.website ?? "");
      setProfileMessage("Datos fiscales guardados.");
    } catch (err) {
      setProfileMessage(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setSavingProfile(false);
    }
  }

  async function saveClosingContact(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSavingClosingContact(true);
    setClosingContactMessage(null);

    try {
      const res = await fetch("/api/settings/tenant-profile", {
        body: JSON.stringify({
          closingContactLabel: closingContactLabel.trim() || null,
          closingContactLevel,
        }),
        headers: { "Content-Type": "application/json" },
        method: "PUT",
      });

      const data = (await res.json()) as { error?: string; profile?: TenantProfile };
      if (!res.ok || !data.profile) {
        throw new Error(data.error ?? "No se pudo guardar el contacto de cierre");
      }

      setClosingContactLabel(data.profile.closingContactLabel ?? "");
      setClosingContactLevel(data.profile.closingContactLevel);
      setClosingContactMessage("Contacto de cierre guardado.");
    } catch (err) {
      setClosingContactMessage(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setSavingClosingContact(false);
    }
  }

  async function saveExpiryAlertDays(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const parsedDays = Number(expiryAlertDaysBefore);
    if (!Number.isInteger(parsedDays) || parsedDays < 1) {
      setExpiryAlertMessage("El valor mínimo es 1 día.");
      return;
    }

    setSavingExpiryAlert(true);
    setExpiryAlertMessage(null);

    try {
      const res = await fetch("/api/settings/tenant-profile", {
        body: JSON.stringify({ expiryAlertDaysBefore: parsedDays }),
        headers: { "Content-Type": "application/json" },
        method: "PUT",
      });

      const data = (await res.json()) as { error?: string; profile?: TenantProfile };
      if (!res.ok || !data.profile) {
        throw new Error(data.error ?? "No se pudo guardar el umbral de alerta");
      }

      setExpiryAlertDaysBefore(String(data.profile.expiryAlertDaysBefore));
      setExpiryAlertMessage("Umbral de alerta guardado.");
    } catch (err) {
      setExpiryAlertMessage(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setSavingExpiryAlert(false);
    }
  }

  useEffect(() => {
    startTransition(() => {
      setProfiles(initial);
    });
  }, [initial]);

  async function setDefault(logoId: string) {
    setPending(logoId);
    setError(null);
    try {
      const res = await fetch(`/api/settings/issuer-profiles/${logoId}`, { method: "PATCH" });
      const data = (await res.json()) as { error?: string; profile?: IssuerProfileSummary };
      if (!res.ok || !data.profile) throw new Error(data.error ?? "Error al actualizar perfil");
      setProfiles((prev) => {
        const next = prev.map((p) => ({
          ...p,
          isDefault: p.logoId === logoId,
        }));
        onProfilesUpdated?.(next);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setPending(null);
    }
  }

  async function deleteProfile(logoId: string) {
    if (!confirm("¿Borrar este logo? Esta acción no se puede deshacer.")) {
      return;
    }

    setPending(logoId);
    setError(null);
    try {
      const res = await fetch(`/api/settings/issuer-profiles/${logoId}`, { method: "DELETE" });
      const data = (await res.json()) as { error?: string; ok?: boolean };
      if (!res.ok || !data.ok) throw new Error(data.error ?? "No se pudo borrar el logo");
      setProfiles((prev) => {
        const next = prev.filter((p) => p.logoId !== logoId);
        onProfilesUpdated?.(next);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setPending(null);
    }
  }

  function beginEditProfile(profile: IssuerProfileSummary) {
    setError(null);
    setEditingLogoId(profile.logoId);
    setEditLogoName(profile.logoName);
    setEditCompanyName(profile.companyName ?? "");
    setEditLogoFile(null);
  }

  function cancelEditProfile() {
    setEditingLogoId(null);
    setEditLogoFile(null);
  }

  async function submitEditProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!editingLogoId) return;

    setSavingEdit(true);
    setError(null);

    try {
      const payload = new FormData();
      payload.append("logoName", editLogoName.trim());
      payload.append("companyName", editCompanyName.trim());
      if (editLogoFile) {
        payload.append("logoFile", editLogoFile);
      }

      const res = await fetch(`/api/settings/issuer-profiles/${editingLogoId}`, {
        body: payload,
        method: "PATCH",
      });

      const data = (await res.json()) as { error?: string; profile?: IssuerProfileSummary };
      if (!res.ok || !data.profile) throw new Error(data.error ?? "No se pudo editar el logo");

      setProfiles((prev) => {
        const next = prev.map((p) => (p.logoId === data.profile!.logoId ? data.profile! : p));
        onProfilesUpdated?.(next);
        return next;
      });
      setEditingLogoId(null);
      setEditLogoFile(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const formData = new FormData(event.currentTarget);
    const fileFromForm = formData.get("logoFile");
    const selectedFile = fileFromForm instanceof File && fileFromForm.size > 0 ? fileFromForm : logoFile;

    if (!selectedFile) {
      setError("Selecciona un archivo de logo.");
      return;
    }

    setUploadPending(true);
    setError(null);
    try {
      const payload = new FormData();
      payload.append("logoType", logoType);
      payload.append("logoFile", selectedFile);
      payload.append("logoName", logoName.trim() || selectedFile.name);
      payload.append("companyName", companyName.trim());
      payload.append("isDefault", isDefault ? "true" : "false");

      const res = await fetch("/api/settings/issuer-profiles", {
        body: payload,
        method: "POST",
      });

      const data = (await res.json()) as { error?: string; profile?: IssuerProfileSummary };
      if (!res.ok || !data.profile) {
        throw new Error(data.error ?? "No se pudo cargar el logo");
      }

      setProfiles((prev) => {
        const next = [
          data.profile!,
          ...prev.map((profile) => {
            if (logoType === "issuer" && data.profile?.isDefault && profile.logoType === "issuer") {
              return { ...profile, isDefault: false };
            }

            return profile;
          }),
        ];
        onProfilesUpdated?.(next);
        return next;
      });

      event.currentTarget.reset();
      setLogoFile(null);
      setLogoName("");
      setCompanyName("");
      setIsDefault(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setUploadPending(false);
    }
  }

  return (
    <div className="space-y-3">
      <form className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4 md:grid-cols-3" onSubmit={(event) => { void saveTenantProfile(event); }}>
        <p className="text-sm font-semibold text-zinc-900 md:col-span-3">Datos fiscales del emisor</p>
        <p className="text-xs text-zinc-500 md:col-span-3">
          Aparecen en el recuadro &quot;Datos del emisor&quot; de las propuestas en PDF.
        </p>
        <label className="text-sm text-zinc-700 md:col-span-3">
          Razón social
          <input
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 disabled:cursor-not-allowed disabled:bg-zinc-100"
            disabled={!canEditProfile}
            onChange={(event) => setRazonSocial(event.target.value)}
            placeholder="Ej. SynAppsSys Labs S.A. de C.V."
            value={razonSocial}
          />
          <span className="mt-1 block text-xs font-normal text-zinc-500">
            El nombre legal ante el SAT, ligado al RFC -- no siempre es igual al nombre comercial (&quot;{tenantProfile?.name}&quot;) que usan las propuestas.
          </span>
        </label>
        <label className="text-sm text-zinc-700">
          RFC
          <input
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 disabled:cursor-not-allowed disabled:bg-zinc-100"
            disabled={!canEditProfile}
            onChange={(event) => setRfc(event.target.value)}
            placeholder="RFC de la empresa"
            value={rfc}
          />
        </label>
        <label className="text-sm text-zinc-700">
          Régimen fiscal (SAT)
          <input
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 disabled:cursor-not-allowed disabled:bg-zinc-100"
            disabled={!canEditProfile}
            onChange={(event) => setFiscalRegime(event.target.value)}
            placeholder="Ej. 601"
            value={fiscalRegime}
          />
          <span className="mt-1 block text-xs font-normal text-zinc-500">
            Necesario para facturar (CFDI).
          </span>
        </label>
        <label className="text-sm text-zinc-700">
          Código postal de expedición
          <input
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 disabled:cursor-not-allowed disabled:bg-zinc-100"
            disabled={!canEditProfile}
            onChange={(event) => setFiscalZipCode(event.target.value)}
            placeholder="Ej. 32690"
            value={fiscalZipCode}
          />
          <span className="mt-1 block text-xs font-normal text-zinc-500">
            Necesario para facturar (CFDI). Puede ser distinto del domicilio de abajo.
          </span>
        </label>
        <label className="text-sm text-zinc-700">
          Domicilio fiscal
          <input
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 disabled:cursor-not-allowed disabled:bg-zinc-100"
            disabled={!canEditProfile}
            onChange={(event) => setAddress(event.target.value)}
            placeholder="Domicilio fiscal"
            value={address}
          />
        </label>
        <label className="text-sm text-zinc-700">
          Sitio web
          <input
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 disabled:cursor-not-allowed disabled:bg-zinc-100"
            disabled={!canEditProfile}
            onChange={(event) => setWebsite(event.target.value)}
            placeholder="www.empresa.com"
            value={website}
          />
        </label>
        {canEditProfile ? (
          <div className="flex items-center gap-3 md:col-span-3">
            <button
              className="rounded-lg bg-zinc-900 px-3 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:opacity-60"
              disabled={savingProfile}
              type="submit"
            >
              {savingProfile ? "Guardando..." : "Guardar datos fiscales"}
            </button>
            {profileMessage ? <p className="text-sm text-zinc-600">{profileMessage}</p> : null}
          </div>
        ) : null}
      </form>

      <form className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4 md:grid-cols-3" onSubmit={(event) => { void saveClosingContact(event); }}>
        <p className="text-sm font-semibold text-zinc-900 md:col-span-3">Contacto de cierre en el PDF</p>
        <p className="text-xs text-zinc-500 md:col-span-3">
          Aparece al final de la propuesta, en &quot;Para cualquier aclaración...&quot;. No son datos fiscales -- es independiente.
        </p>
        <label className="text-sm text-zinc-700 md:col-span-3">
          Punto de contacto para aclaraciones
          <input
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 disabled:cursor-not-allowed disabled:bg-zinc-100"
            disabled={!canEditProfile}
            onChange={(event) => setClosingContactLabel(event.target.value)}
            placeholder="Ej. Salvador Ruiz Esparza, o Departamento de Ventas"
            value={closingContactLabel}
          />
          <span className="mt-1 block text-xs font-normal text-zinc-500">
            No tiene que ser una persona -- puede ser un equipo o área. Si se deja vacío, se usa el vendedor de la propuesta.
          </span>
        </label>
        <div className="text-sm text-zinc-700 md:col-span-3">
          <p>Nivel de detalle en el cierre</p>
          <div className="mt-1 inline-flex overflow-hidden rounded-lg border border-zinc-300 text-xs font-medium">
            <button
              className={`px-3 py-1.5 transition ${
                closingContactLevel === "contacto" ? "bg-zinc-900 text-white" : "bg-white text-zinc-600 hover:bg-zinc-50"
              } disabled:cursor-not-allowed disabled:opacity-60`}
              disabled={!canEditProfile}
              onClick={() => setClosingContactLevel("contacto")}
              type="button"
            >
              Solo contacto
            </button>
            <button
              className={`border-l border-zinc-300 px-3 py-1.5 transition ${
                closingContactLevel === "contacto_correo" ? "bg-zinc-900 text-white" : "bg-white text-zinc-600 hover:bg-zinc-50"
              } disabled:cursor-not-allowed disabled:opacity-60`}
              disabled={!canEditProfile}
              onClick={() => setClosingContactLevel("contacto_correo")}
              type="button"
            >
              Contacto + correo
            </button>
            <button
              className={`border-l border-zinc-300 px-3 py-1.5 transition ${
                closingContactLevel === "contacto_correo_telefono"
                  ? "bg-zinc-900 text-white"
                  : "bg-white text-zinc-600 hover:bg-zinc-50"
              } disabled:cursor-not-allowed disabled:opacity-60`}
              disabled={!canEditProfile}
              onClick={() => setClosingContactLevel("contacto_correo_telefono")}
              type="button"
            >
              Contacto + correo + teléfono
            </button>
          </div>
          <span className="mt-1 block text-xs font-normal text-zinc-500">
            Controla qué tanto se muestra en el cierre del PDF -- si el correo o el teléfono no están disponibles, igual se ocultan.
          </span>
        </div>
        {canEditProfile ? (
          <div className="flex items-center gap-3 md:col-span-3">
            <button
              className="rounded-lg bg-zinc-900 px-3 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:opacity-60"
              disabled={savingClosingContact}
              type="submit"
            >
              {savingClosingContact ? "Guardando..." : "Guardar contacto de cierre"}
            </button>
            {closingContactMessage ? <p className="text-sm text-zinc-600">{closingContactMessage}</p> : null}
          </div>
        ) : null}
      </form>

      <form
        className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4 md:grid-cols-3"
        onSubmit={(event) => { void saveExpiryAlertDays(event); }}
      >
        <p className="text-sm font-semibold text-zinc-900 md:col-span-3">Alertas de vigencia</p>
        <p className="text-xs text-zinc-500 md:col-span-3">
          Con cuántos días de anticipación (mínimo 1) se avisa en el panel de notificaciones que una
          propuesta está por vencer. Aplica a todo el tenant.
        </p>
        <label className="text-sm text-zinc-700">
          Días de anticipación
          <input
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 disabled:cursor-not-allowed disabled:bg-zinc-100"
            disabled={!canEditProfile}
            min={1}
            onChange={(event) => setExpiryAlertDaysBefore(event.target.value)}
            type="number"
            value={expiryAlertDaysBefore}
          />
        </label>
        {canEditProfile ? (
          <div className="flex items-center gap-3 md:col-span-3">
            <button
              className="rounded-lg bg-zinc-900 px-3 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:opacity-60"
              disabled={savingExpiryAlert}
              type="submit"
            >
              {savingExpiryAlert ? "Guardando..." : "Guardar umbral de alerta"}
            </button>
            {expiryAlertMessage ? <p className="text-sm text-zinc-600">{expiryAlertMessage}</p> : null}
          </div>
        ) : null}
      </form>

      <form className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4 md:grid-cols-2" onSubmit={(event) => { void handleUpload(event); }}>
        <label className="text-sm text-zinc-700">
          Tipo de logo
          <select
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
            onChange={(event) => setLogoType(event.target.value as "issuer" | "client")}
            value={logoType}
          >
            <option value="issuer">Proveedor</option>
            <option value="client">Cliente</option>
          </select>
        </label>

        <label className="text-sm text-zinc-700">
          Nombre del logo
          <input
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
            onChange={(event) => setLogoName(event.target.value)}
            placeholder="Ej. Logotipo corporativo"
            value={logoName}
          />
        </label>

        <label className="text-sm text-zinc-700">
          Empresa
          <input
            className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
            onChange={(event) => setCompanyName(event.target.value)}
            placeholder="Nombre comercial"
            value={companyName}
          />
        </label>

        <label className="text-sm text-zinc-700">
          Archivo
          <input
            accept="image/png,image/jpeg,image/jpg,image/webp,image/svg+xml"
            className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
            name="logoFile"
            onChange={(event) => setLogoFile(event.target.files?.[0] ?? null)}
            type="file"
          />
        </label>

        <label className="inline-flex items-center gap-2 text-sm text-zinc-700 md:col-span-2">
          <input
            checked={isDefault}
            disabled={logoType !== "issuer"}
            onChange={(event) => setIsDefault(event.target.checked)}
            type="checkbox"
          />
          Marcar como default del proveedor
        </label>

        <div className="md:col-span-2">
          <button
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:opacity-60"
            disabled={uploadPending}
            type="submit"
          >
            {uploadPending ? "Subiendo..." : "Agregar logo"}
          </button>
        </div>
      </form>

      {error ? <p className="text-sm text-rose-700">{error}</p> : null}
      <div className="overflow-hidden rounded-xl border border-zinc-200">
        <table className="min-w-full divide-y divide-zinc-200 text-sm">
          <thead className="bg-zinc-50 text-left text-zinc-600">
            <tr>
              <th className="px-4 py-3 font-medium">Vista previa</th>
              <th className="px-4 py-3 font-medium">Nombre</th>
              <th className="px-4 py-3 font-medium">Empresa</th>
              <th className="px-4 py-3 font-medium">Tipo</th>
              <th className="px-4 py-3 font-medium">Formato</th>
              <th className="px-4 py-3 font-medium">Subido</th>
              <th className="px-4 py-3 font-medium">Default</th>
              <th className="px-4 py-3 font-medium">Acciones</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 bg-white">
            {profiles.map((profile) => (
              <Fragment key={profile.logoId}>
              <tr className={profile.isDefault ? "bg-emerald-50/50" : ""}>
                <td className="px-4 py-3">
                  <div className="flex h-10 w-28 items-center justify-center overflow-hidden rounded-md border border-zinc-200 bg-white">
                    <img
                      alt={profile.logoName}
                      className="h-full w-full object-contain"
                      loading="lazy"
                      src={`/api/settings/issuer-profiles/${profile.logoId}`}
                    />
                  </div>
                </td>
                <td className="px-4 py-3 text-zinc-900">{profile.logoName}</td>
                <td className="px-4 py-3 text-zinc-600">{profile.companyName ?? "—"}</td>
                <td className="px-4 py-3 text-zinc-500">{profile.logoType}</td>
                <td className="px-4 py-3 font-mono text-xs uppercase text-zinc-500">
                  {profile.logoFormat}
                </td>
                <td className="px-4 py-3 text-zinc-500">{formatDate(profile.uploadedAt)}</td>
                <td className="px-4 py-3">
                  {profile.logoType !== "issuer" ? (
                    <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-700">
                      N/A
                    </span>
                  ) : profile.isDefault ? (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">
                      Default
                    </span>
                  ) : (
                    <button
                      className="rounded-lg bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-700 transition hover:bg-zinc-200 disabled:cursor-not-allowed"
                      disabled={pending === profile.logoId}
                      onClick={() => setDefault(profile.logoId)}
                      type="button"
                    >
                      {pending === profile.logoId ? "..." : "Usar como default"}
                    </button>
                  )}
                </td>
                <td className="px-4 py-3">
                  <div className="flex gap-2">
                    <button
                      className="rounded-lg bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-700 transition hover:bg-zinc-200 disabled:cursor-not-allowed disabled:opacity-60"
                      disabled={pending === profile.logoId || editingLogoId === profile.logoId}
                      onClick={() => beginEditProfile(profile)}
                      type="button"
                    >
                      Editar
                    </button>
                    <button
                      className="rounded-lg bg-rose-100 px-3 py-1 text-xs font-medium text-rose-700 transition hover:bg-rose-200 disabled:cursor-not-allowed disabled:opacity-60"
                      disabled={pending === profile.logoId}
                      onClick={() => { void deleteProfile(profile.logoId); }}
                      type="button"
                    >
                      {pending === profile.logoId ? "..." : "Borrar"}
                    </button>
                  </div>
                </td>
              </tr>
              {editingLogoId === profile.logoId && (
                <tr className="bg-sky-50/50">
                  <td colSpan={8} className="px-4 py-3">
                    <form
                      className="grid gap-3 md:grid-cols-4"
                      onSubmit={(event) => { void submitEditProfile(event); }}
                    >
                      <label className="text-sm text-zinc-700">
                        Nombre del logo
                        <input
                          className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
                          onChange={(event) => setEditLogoName(event.target.value)}
                          value={editLogoName}
                        />
                      </label>
                      <label className="text-sm text-zinc-700">
                        Empresa asociada
                        <input
                          className="mt-1 w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
                          onChange={(event) => setEditCompanyName(event.target.value)}
                          placeholder="Nombre comercial"
                          value={editCompanyName}
                        />
                      </label>
                      <label className="text-sm text-zinc-700">
                        Reemplazar archivo (opcional)
                        <input
                          accept="image/png,image/jpeg,image/jpg,image/webp,image/svg+xml"
                          className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
                          onChange={(event) => setEditLogoFile(event.target.files?.[0] ?? null)}
                          type="file"
                        />
                      </label>
                      <div className="flex items-end gap-2">
                        <button
                          className="rounded-lg bg-zinc-900 px-3 py-2 text-sm font-medium text-white transition hover:bg-zinc-700 disabled:opacity-60"
                          disabled={savingEdit}
                          type="submit"
                        >
                          {savingEdit ? "Guardando..." : "Guardar"}
                        </button>
                        <button
                          className="rounded-lg bg-zinc-100 px-3 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-200"
                          onClick={cancelEditProfile}
                          type="button"
                        >
                          Cancelar
                        </button>
                      </div>
                    </form>
                  </td>
                </tr>
              )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {profiles.length === 0 && (
        <p className="text-sm text-zinc-500">No hay perfiles de emisor para este tenant.</p>
      )}
    </div>
  );
}

const VALID_TABS: Tab[] = ["tenant", "operation", "users", "issuer", "policy"];

export function GlobalUsersAdministration({
  users,
  tenantOptions,
}: {
  users: AppUserSummary[];
  tenantOptions: ActiveTenantOption[];
}) {
  const [usersState, setUsersState] = useState(users);

  return (
    <section className="space-y-5 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
      <header className="space-y-2 border-b border-zinc-200 pb-4">
        <p className="text-sm font-semibold text-amber-800">Superadmin · Todas las empresas</p>
        <h1 className="text-2xl font-semibold text-zinc-900">Administración global</h1>
        <p className="text-sm text-zinc-700">Gestiona usuarios y empresas de toda la plataforma.</p>
        <Link className="inline-block text-sm font-medium text-blue-800 underline" href="/configuracion?tab=users">
          Volver a la empresa activa
        </Link>
      </header>
      <CreateTenantForm />
      <CreateUserForm globalScope tenantOptions={tenantOptions} onCreated={(user) => setUsersState((prev) => [user, ...prev])} />
      <h2 className="text-lg font-semibold text-zinc-900">Usuarios de todas las empresas ({usersState.length})</h2>
      <UsersTab
        canManageAllTenants
        globalScope
        users={usersState}
        tenantOptions={tenantOptions}
        onUserDeleted={(userId) => setUsersState((prev) => prev.filter((user) => user.userId !== userId))}
        onUserUpdated={(updated) => setUsersState((prev) => prev.map((user) => user.userId === updated.userId ? updated : user))}
      />
    </section>
  );
}

export function SettingsShell({
  gmailAvailable = false,
  operationMode = "consultative",
  mercadoLibreEntitled = false,
  mercadoLibreAvailable = false,
  playbookFieldEnabled = false,
  guidedQuotingEnabled = false,
  crmWorkspaceEnabled = false,
  threatDownImportEnabled = false,
  commercialEvidenceEnabled = false,
  canSwitchTenant = false,
  users,
  issuerProfiles,
  marginPolicy,
  tenantName,
  tenantProfile,
  canViewTenantConfig = false,
  canManageAllTenants = false,
  canManagePolicy = false,
  canManageUsers = false,
  tenantId,
  tenantSlug,
  tenantOptions = [],
}: SettingsShellProps) {
  const searchParams = useSearchParams();
  const tabFromUrl = searchParams.get("tab");
  const [tab, setTab] = useState<Tab>(() =>
    tabFromUrl && (VALID_TABS as string[]).includes(tabFromUrl)
      ? (tabFromUrl as Tab)
      : canManageUsers
        ? "users"
        : "policy",
  );
  const [usersState, setUsersState] = useState(users);
  const [issuerProfilesState, setIssuerProfilesState] = useState(issuerProfiles);
  const [marginPolicyState, setMarginPolicyState] = useState(marginPolicy);
  const [selectedTenantSlug, setSelectedTenantSlug] = useState(tenantSlug);
  const [switchingTenant, setSwitchingTenant] = useState(false);
  const [tenantSwitchMessage, setTenantSwitchMessage] = useState<string | null>(null);

  async function handleTenantAssociation(slug: string) {
    if (!slug || slug === selectedTenantSlug) {
      return;
    }

    setSwitchingTenant(true);
    setTenantSwitchMessage(null);

    try {
      const response = await fetch("/api/context/tenant", {
        body: JSON.stringify({ slug }),
        headers: {
          "Content-Type": "application/json",
        },
        method: "POST",
      });

      const data = (await response.json().catch(() => null)) as { error?: string; ok?: boolean } | null;

      if (!response.ok || !data?.ok) {
        throw new Error(data?.error ?? "No fue posible asociar la empresa");
      }

      setSelectedTenantSlug(slug);
      setTenantSwitchMessage("Empresa asociada correctamente. Recargando...");
      window.location.reload();
    } catch (error) {
      setTenantSwitchMessage(error instanceof Error ? error.message : "Error interno al cambiar de tenant");
      setSwitchingTenant(false);
    }
  }

  function pushUser(user: AppUserSummary) {
    setUsersState((prev) => [user, ...prev]);
  }

  const tabClass = (t: Tab) =>
    `px-4 py-2 text-sm font-medium border-b-2 transition ${
      tab === t
        ? "border-zinc-900 text-zinc-900"
        : "border-transparent text-zinc-500 hover:text-zinc-700"
    }`;

  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
      {gmailAvailable ? <Link href="/configuracion/integraciones/gmail" className="mb-4 block rounded-xl border border-blue-300 bg-blue-50 p-4 font-semibold text-blue-950">Gmail · Conectar correo y consultar comunicaciones</Link> : null}
      <div className="flex flex-col gap-2 border-b border-zinc-200 pb-4">
        <p className="text-sm uppercase tracking-[0.18em] text-zinc-500">Tenant activo</p>
        <h1 className="text-2xl font-semibold text-zinc-900">Configuración de {tenantName}</h1>
        <p className="text-sm text-zinc-700">Los usuarios y la configuración corresponden a {tenantName}.</p>
        {canManageAllTenants ? (
          <Link className="self-start text-sm font-semibold text-blue-800 underline" href="/administracion-global">
            Administración global · Todas las empresas
          </Link>
        ) : null}
        {canSwitchTenant && tenantOptions.length > 1 ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <label className="text-xs font-medium uppercase tracking-[0.12em] text-zinc-500" htmlFor="settings-tenant-selector">
              Empresa activa
            </label>
            <select
              className="min-w-[260px] rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
              disabled={switchingTenant}
              id="settings-tenant-selector"
              onChange={(event) => {
                void handleTenantAssociation(event.target.value);
              }}
              value={selectedTenantSlug}
            >
              {tenantOptions.map((tenantOption) => (
                <option key={tenantOption.id} value={tenantOption.slug}>
                  {tenantOption.name} ({tenantOption.slug})
                </option>
              ))}
            </select>
            {switchingTenant ? <p className="text-xs text-zinc-500">Actualizando contexto...</p> : null}
            {tenantSwitchMessage ? <p className="text-xs text-zinc-600">{tenantSwitchMessage}</p> : null}
          </div>
        ) : null}
      </div>

      <div className="mt-4 flex gap-0 overflow-x-auto border-b border-zinc-200 whitespace-nowrap">
        {canViewTenantConfig ? <a href="/configuracion/consolidacion" className="shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100">Reglas de ganada</a> : null}
        {canViewTenantConfig ? <a href="/configuracion/facturacion" className="shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-100">Facturación: series y folios</a> : null}
        {canManageUsers ? <button className={`${tabClass("operation")} shrink-0`} onClick={() => setTab("operation")} type="button">
          Operación y canales
        </button> : null}
        {canViewTenantConfig ? (
          <button className={`${tabClass("tenant")} shrink-0`} onClick={() => setTab("tenant")} type="button">
            Tenant
          </button>
        ) : null}
        {canManageUsers ? (
          <button className={`${tabClass("users")} shrink-0`} onClick={() => setTab("users")} type="button">
            Usuarios ({usersState.length})
          </button>
        ) : null}
        <button className={`${tabClass("policy")} shrink-0`} onClick={() => setTab("policy")} type="button">
          Política margen
        </button>
        <button className={`${tabClass("issuer")} shrink-0`} onClick={() => setTab("issuer")} type="button">
          Perfiles emisor (logos) ({issuerProfiles.length})
        </button>
        <a
          className="shrink-0 rounded-lg px-3 py-1.5 text-sm font-medium text-zinc-500 transition hover:bg-zinc-100 hover:text-zinc-900"
          href="/configuracion/clientes"
        >
          Clientes
        </a>
      </div>

      <div className="mt-5">
        {tab === "operation" && canManageUsers ? <TenantOperationPanel key={`${tenantId}-${operationMode}`}
          tenantId={tenantId} tenantName={tenantName} initialMode={operationMode}
          canConfigure={canManageAllTenants} mercadoLibreEntitled={mercadoLibreEntitled}
          mercadoLibreAvailable={mercadoLibreAvailable} /> : null}
        {tab === "tenant" && canViewTenantConfig && (
          <div className="space-y-4">
            {canManageAllTenants ? <TenantCapabilitiesPanel key={tenantId} tenantId={tenantId} tenantName={tenantName}
              initialEnabled={threatDownImportEnabled} /> : null}
            {canManageAllTenants ? <TenantCapabilitiesPanel key={`${tenantId}-evidence`} tenantId={tenantId} tenantName={tenantName}
              initialEnabled={commercialEvidenceEnabled} capabilityKey="commercial_evidence" /> : null}
            {canManageAllTenants ? <TenantCapabilitiesPanel key={`${tenantId}-cpq`} tenantId={tenantId} tenantName={tenantName} initialEnabled={guidedQuotingEnabled} capabilityKey="cpq_guided_preview" /> : null}
            {canManageAllTenants ? <TenantCapabilitiesPanel key={`${tenantId}-crm`} tenantId={tenantId} tenantName={tenantName} initialEnabled={crmWorkspaceEnabled} capabilityKey="crm_workspace_pilot" /> : null}
            {canManageAllTenants ? <TenantCapabilitiesPanel key={`${tenantId}-playbook`} tenantId={tenantId} tenantName={tenantName} initialEnabled={playbookFieldEnabled} capabilityKey="quote_playbook_field" /> : null}
            <TenantConfigurationTab
              issuerProfiles={issuerProfilesState}
              marginPolicy={marginPolicyState}
              onOpenTab={(nextTab) => setTab(nextTab)}
              onIssuerProfilesUpdated={setIssuerProfilesState}
              onMarginPolicyUpdated={setMarginPolicyState}
              tenantId={tenantId}
              tenantName={tenantName}
              tenantSlug={tenantSlug}
              users={usersState}
            />
          </div>
        )}
        {tab === "users" && canManageUsers && (
          <div className="space-y-4">
            <CreateUserForm
              key={tenantId}
              onCreated={pushUser}
              tenantOptions={tenantOptions.filter((option) => option.id === tenantId)}
            />
            {canManageAllTenants ? <TestEmailForm tenantName={tenantName} /> : null}
            <UsersTab
              canManageAllTenants={canManageAllTenants}
              onUserDeleted={(userId) => {
                setUsersState((prev) => prev.filter((user) => user.userId !== userId));
              }}
              onUserUpdated={(updated) => {
                setUsersState((prev) => prev.map((user) => (user.userId === updated.userId ? updated : user)));
              }}
              tenantOptions={tenantOptions.filter((option) => option.id === tenantId)}
              users={usersState}
            />
          </div>
        )}
        {tab === "policy" && (
          <MarginPolicyTab
            canManagePolicy={canManagePolicy}
            initial={marginPolicyState}
            onPolicyUpdated={setMarginPolicyState}
          />
        )}
        {tab === "issuer" && (
          <IssuerProfilesTab
            canEditProfile={canManagePolicy}
            issuerProfiles={issuerProfilesState}
            onProfilesUpdated={setIssuerProfilesState}
            tenantProfile={tenantProfile}
          />
        )}
      </div>
    </section>
  );
}
