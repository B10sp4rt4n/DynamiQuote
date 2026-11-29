import { NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";

import { getCurrentTenantContext } from "@/lib/auth/tenant-context";
import { resolveUserManagementScope } from "@/lib/auth/user-management-scope";
import { hasClerkCredentials } from "@/lib/auth/clerk";
import {
  createManagedUserByTenant,
  deleteManagedUserByTenant,
  getAppUsersByTenant,
  getAppUsersForSuperAdmin,
  relinkManagedUserIdByTenant,
  updateManagedUserByTenant,
} from "@/lib/db/settings";
import { prisma } from "@/lib/db/prisma";
import { createManagedUserSchema } from "@/lib/validations/users";
import { sendInvitationEmail } from "@/lib/email/send-invitation";
import { getPublicAppUrl, validateClerkEnvironment } from "@/lib/utils/app-url";

function extractClerkErrorMessage(error: unknown): string {
  if (typeof error === "string" && error.trim().length > 0) {
    return error;
  }

  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }

  if (typeof error === "object" && error !== null) {
    const maybeError = error as {
      errors?: Array<{ longMessage?: string; long_message?: string; message?: string }>;
      message?: string;
    };

    const first = maybeError.errors?.[0];
    if (first?.longMessage?.trim()) return first.longMessage;
    if (first?.long_message?.trim()) return first.long_message;
    if (first?.message?.trim()) return first.message;
    if (maybeError.message?.trim()) return maybeError.message;
  }

  return "Error desconocido en Clerk";
}

function extractClerkErrorCode(error: unknown): string | null {
  if (typeof error === "object" && error !== null) {
    const maybeError = error as {
      errors?: Array<{ code?: string }>;
    };

    const code = maybeError.errors?.[0]?.code;
    if (typeof code === "string" && code.trim().length > 0) {
      return code.trim();
    }
  }

  return null;
}

function isClerkUserId(value: string): boolean {
  return value.startsWith("user_");
}

export async function GET(request: Request) {
  const tenant = await getCurrentTenantContext();
  if (!tenant) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  const scope = resolveUserManagementScope(tenant, request);
  if ("error" in scope) return NextResponse.json({ error: scope.error }, { status: scope.status });

  const users = scope.global
    ? await getAppUsersForSuperAdmin()
    : await getAppUsersByTenant(tenant.id);

  return NextResponse.json({
    canManageAllTenants: tenant.isSuperAdmin,
    users,
  });
}

export async function POST(request: Request) {
  const tenant = await getCurrentTenantContext();
  if (!tenant) return NextResponse.json({ error: "No autorizado" }, { status: 401 });

  if (!(tenant.isSuperAdmin || tenant.userRole === "owner" || tenant.userRole === "admin")) {
    return NextResponse.json({ error: "No tienes permisos para crear usuarios" }, { status: 403 });
  }

  const scope = resolveUserManagementScope(tenant, request);
  if ("error" in scope) return NextResponse.json({ error: scope.error }, { status: scope.status });

  const body = (await request.json().catch(() => null)) as unknown;
  const parsed = createManagedUserSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Payload invalido" }, { status: 422 });
  }

  const requestedRole = parsed.data.role ?? "user";
  // Techo de asignacion: nadie puede otorgar un rol igual o superior al propio,
  // salvo superadmin. admin solo puede crear "user"; owner puede crear
  // "user"/"admin" pero no otro "owner".
  const assignableRoles: Record<"owner" | "admin", Array<"user" | "admin">> = {
    admin: ["user"],
    owner: ["user", "admin"],
  };

  if (!tenant.isSuperAdmin) {
    const allowed: readonly string[] = assignableRoles[tenant.userRole as "owner" | "admin"] ?? [];
    if (!allowed.includes(requestedRole)) {
      return NextResponse.json(
        { error: `Tu rol (${tenant.userRole}) no puede asignar el rol "${requestedRole}"` },
        { status: 403 },
      );
    }
  }

  if (!scope.global && parsed.data.tenantId && parsed.data.tenantId !== tenant.id) {
    return NextResponse.json(
      { error: "Usa Administración global para crear usuarios en otra empresa" },
      { status: 403 },
    );
  }
  const targetTenantId = scope.global ? (parsed.data.tenantId ?? tenant.id) : tenant.id;

  const targetTenant = await prisma.tenant.findFirst({
    select: {
      name: true,
      slug: true,
      tenant_id: true,
    },
    where: {
      active: true,
      tenant_id: targetTenantId,
    },
  });

  if (!targetTenant) {
    return NextResponse.json({ error: "Tenant destino invalido" }, { status: 422 });
  }

  const assignedRole = requestedRole;
  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const adminProvidedUserId = parsed.data.userId?.trim() || null;
  const provisionalUserId = adminProvidedUserId || `pending_${crypto.randomUUID()}`;

  const created = await createManagedUserByTenant({
    payload: { ...parsed.data, userId: provisionalUserId, role: assignedRole },
    targetTenantId,
  });

  if (!created) {
    return NextResponse.json(
      { error: "No fue posible crear el usuario. Verifica tenant, alias y userId unicos." },
      { status: 409 },
    );
  }

  let responseUser = created;

  let clerkSynced = false;
  let invitationSent = false;
  let clerkWarning: string | null = null;

  if (hasClerkCredentials()) {
    try {
      const client = await clerkClient();
      let clerkUserId: string | null = null;

      if (adminProvidedUserId && isClerkUserId(adminProvidedUserId)) {
        clerkUserId = adminProvidedUserId;
      }

      if (!clerkUserId) {
        const byEmail = await client.users.getUserList({
          emailAddress: [normalizedEmail],
          limit: 1,
        });

        const existing = byEmail.data[0];
        if (existing?.id) {
          clerkUserId = existing.id;
        }
      }

      // Para usuarios nuevos no intentamos createUser (requiere contraseña en la mayoría
      // de instancias Clerk y devuelve 422). Si no hay clerkUserId tras la búsqueda por
      // email, caemos directamente a createInvitation más abajo.

      if (clerkUserId) {
        try {
          await client.users.getUser(clerkUserId);

          if (responseUser.userId !== clerkUserId) {
            try {
              const relinked = await relinkManagedUserIdByTenant({
                currentUserId: responseUser.userId,
                newUserId: clerkUserId,
                tenantId: targetTenantId,
              });

              if (relinked) {
                responseUser = relinked;
              }
            } catch (error) {
              if (error instanceof Error && error.message === "DUPLICATE_USER_ID") {
                const reassigned = await updateManagedUserByTenant({
                  payload: {
                    active: true,
                    alias: parsed.data.alias,
                    firstName: parsed.data.firstName,
                    lastName: parsed.data.lastName,
                    role: assignedRole,
                    sellerCode: parsed.data.sellerCode ?? null,
                    tenantId: targetTenantId,
                  },
                  tenantId: scope.tenantId,
                  userId: clerkUserId,
                });

                if (reassigned) {
                  await deleteManagedUserByTenant(targetTenantId, responseUser.userId);
                  responseUser = reassigned;
                  clerkWarning =
                    "El correo ya existia en Clerk y en BD. Se reasigno automaticamente al tenant destino.";
                } else {
                  clerkWarning =
                    "El correo ya existe en Clerk, pero no fue posible reasignarlo en BD al tenant destino.";
                }
              } else {
                const relinkDetail = extractClerkErrorMessage(error);
                clerkWarning = `No se pudo actualizar userId local: ${relinkDetail}`;
              }
            }
          }

          // Confirm the local, scoped link before changing the identity metadata.
          // A duplicate identity in another tenant must keep its current access.
          if (responseUser.userId === clerkUserId) {
            await client.users.updateUserMetadata(clerkUserId, {
              publicMetadata: {
                localUserId: responseUser.userId,
                role: assignedRole,
                subtenantKey: `${targetTenant.tenant_id}:${clerkUserId}`,
                tenantId: targetTenant.tenant_id,
                tenantSlug: targetTenant.slug,
              },
            });
            clerkSynced = true;
          }
        } catch (error) {
          const clerkDetail = extractClerkErrorMessage(error);
          clerkWarning = `No se pudo vincular el userId en Clerk: ${clerkDetail}`;
          console.error("[clerk] Error al vincular userId:", error);
        }
      } else {
        try {
          // Usar siempre getPublicAppUrl() para el redirectUrl de la invitación Clerk
          const inviteUrlResult = getPublicAppUrl();
          const inviteBase = inviteUrlResult.ok
            ? inviteUrlResult.url
            : "https://dynami-quote.vercel.app";
          await client.invitations.createInvitation({
            emailAddress: normalizedEmail,
            redirectUrl: `${inviteBase}/sign-up`,
            publicMetadata: {
              // Clerk no acepta firstName/lastName en createInvitation, y su
              // flujo de sign-up no siempre los captura. Los mandamos aqui
              // para que el webhook user.created los use si Clerk llega sin
              // nombre real (ver app/api/webhooks/clerk/route.ts).
              firstName: parsed.data.firstName,
              lastName: parsed.data.lastName,
              localUserId: responseUser.userId,
              role: assignedRole,
              tenantId: targetTenant.tenant_id,
              tenantSlug: targetTenant.slug,
            },
          });
          invitationSent = true;
        } catch (error) {
          const clerkDetail = extractClerkErrorMessage(error);
          const clerkCode = extractClerkErrorCode(error);

          if (clerkCode === "duplicate_record") {
            invitationSent = true;
            clerkWarning = "Clerk ya tenía una invitación pendiente para este correo.";
          } else {
            clerkWarning = `No se pudo enviar invitación en Clerk: ${clerkDetail}`;
          }

          console.error("[clerk] Error en invitación:", error);
        }
      }
    } catch (error) {
      const clerkDetail = extractClerkErrorMessage(error);
      clerkWarning = `Error general al conectar con Clerk: ${clerkDetail}`;

      console.error("[clerk] Error general de integración:", error);
    }
  }

  // Enviar correo de invitación con Resend independientemente de Clerk
  const clerkEnvCheck = validateClerkEnvironment();
  if (!clerkEnvCheck.ok) {
    console.error("[users] Entorno Clerk inválido:", clerkEnvCheck.error);
    return NextResponse.json({ error: clerkEnvCheck.error }, { status: 500 });
  }

  const appUrlResult = getPublicAppUrl();
  const appUrl = appUrlResult.ok ? appUrlResult.url : "https://dynami-quote.vercel.app";
  if (!appUrlResult.ok) {
    console.warn("[users] No se pudo resolver URL pública:", appUrlResult.error);
  }

  // Resolver email del superadmin para BCC silencioso
  let adminBcc: string | undefined;
  if (tenant.userId?.startsWith("user_")) {
    try {
      const adminClerk = await clerkClient();
      const adminUser = await adminClerk.users.getUser(tenant.userId);
      const primaryEmail = adminUser.emailAddresses.find(
        (ea) => ea.id === adminUser.primaryEmailAddressId,
      );
      adminBcc = primaryEmail?.emailAddress ?? adminUser.emailAddresses[0]?.emailAddress;
    } catch {
      // Si falla, omitir BCC sin bloquear el alta
    }
  }

  // Si el usuario ya existe en Clerk (clerkSynced), mandar a sign-in; si es nuevo, a sign-up.
  const accessUrl = clerkSynced
    ? `${appUrl}/sign-in?email=${encodeURIComponent(normalizedEmail)}`
    : `${appUrl}/sign-up?email=${encodeURIComponent(normalizedEmail)}`;

  const emailResult = await sendInvitationEmail({
    to: normalizedEmail,
    firstName: parsed.data.firstName,
    tenantName: targetTenant.name ?? parsed.data.tenantId ?? "tu empresa",
    inviterName: tenant.userDisplayName ?? "El administrador",
    signUpUrl: accessUrl,
    bcc: adminBcc,
  });

  return NextResponse.json(
    {
      clerkSynced,
      clerkWarning,
      emailSent: emailResult.sent,
      emailWarning: emailResult.warning,
      invitationSent,
      user: responseUser,
    },
    { status: 201 },
  );
}
