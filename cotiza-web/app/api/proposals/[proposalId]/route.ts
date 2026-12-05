import { proposalQuoteSyncToken } from "@/lib/domain/proposal-quote-sync-token";
import { scheduleApprovalEmails } from "@/lib/email/approval-dispatch";
import { NextResponse } from "next/server";
import { closeDateInstant } from "@/lib/domain/commercial-close-date";

import { getCurrentTenantContext } from "@/lib/auth/tenant-context";
import { getProposalStatusForAudit, recordProposalAuditEvent } from "@/lib/db/proposal-audit";
import {
  getProposalWorkflowByTenant,
  isProposalVisibleToViewer,
  setProposalOutcomeByTenant,
  updateProposalWorkflowByTenant,
} from "@/lib/db/proposals";
import { enforceRateLimit, getRequestIdentity } from "@/lib/utils/rate-limit";
import { updateProposalOutcomeSchema, updateProposalWorkflowSchema } from "@/lib/validations/proposals";

type RouteContext = {
  params: Promise<{ proposalId: string }>;
};

function looksLikeOpaqueUserId(value: string | null | undefined): boolean {
  if (!value) {
    return false;
  }

  return /^(ser|user|sess|org)_[A-Za-z0-9]+$/.test(value.trim());
}

export async function GET(request: Request, context: RouteContext) {
  const tenant = await getCurrentTenantContext();

  if (!tenant) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const { proposalId } = await context.params;
  const identity = getRequestIdentity(request, tenant.userId ?? tenant.id);
  const rateLimit = enforceRateLimit(`proposal:get:${tenant.id}:${proposalId}:${identity}`, 60, 60_000);

  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Demasiadas solicitudes, intenta en breve" },
      {
        headers: { "Retry-After": Math.ceil((rateLimit.resetAt - Date.now()) / 1000).toString() },
        status: 429,
      },
    );
  }

  const canSeeAll = tenant.isSuperAdmin || tenant.userRole === "owner" || tenant.userRole === "admin";
  const visible = await isProposalVisibleToViewer(tenant.id, proposalId, tenant.userId, canSeeAll);

  if (!visible) {
    return NextResponse.json({ error: "Propuesta no encontrada" }, { status: 404 });
  }

  const proposal = await getProposalWorkflowByTenant(tenant.id, proposalId, { viewerUserId: tenant.userId });

  if (!proposal) {
    return NextResponse.json({ error: "Propuesta no encontrada" }, { status: 404 });
  }

  const issuerContact = proposal.formal?.issuerContactName?.trim().toLowerCase() ?? "";
  const shouldUseSessionName =
    Boolean(tenant.userDisplayName) &&
    (issuerContact.length === 0 || issuerContact === "sin asignar" || looksLikeOpaqueUserId(issuerContact));

  const normalizedProposal = shouldUseSessionName
    ? {
        ...proposal,
        formal: proposal.formal
          ? {
              ...proposal.formal,
              issuerContactName: tenant.userDisplayName ?? proposal.formal.issuerContactName,
            }
          : proposal.formal,
        salesOwner: tenant.userDisplayName ?? proposal.salesOwner,
      }
    : proposal;

  return NextResponse.json({ proposal: normalizedProposal, quoteSyncToken: proposalQuoteSyncToken(normalizedProposal.items, normalizedProposal.layout) }, { status: 200 });
}

export async function PUT(request: Request, context: RouteContext) {
  const tenant = await getCurrentTenantContext();

  if (!tenant) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const { proposalId } = await context.params;
  const identity = getRequestIdentity(request, tenant.userId ?? tenant.id);
  const rateLimit = enforceRateLimit(`proposal:put:${tenant.id}:${proposalId}:${identity}`, 20, 60_000);

  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Demasiadas solicitudes, intenta en breve" },
      {
        headers: { "Retry-After": Math.ceil((rateLimit.resetAt - Date.now()) / 1000).toString() },
        status: 429,
      },
    );
  }

  const canSeeAll = tenant.isSuperAdmin || tenant.userRole === "owner" || tenant.userRole === "admin";
  const visible = await isProposalVisibleToViewer(tenant.id, proposalId, tenant.userId, canSeeAll);

  if (!visible) {
    return NextResponse.json({ error: "Propuesta no encontrada" }, { status: 404 });
  }

  const parsed = updateProposalWorkflowSchema.safeParse(await request.json());

  if (!parsed.success) {
    return NextResponse.json(
      { error: "Payload invalido", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }

  // issuerCompany/issuerEmail ya no son editables por propuesta -- se ignora
  // cualquier valor que mande el cliente, igual que issuerContactName (que
  // ni siquiera esta en el schema). El emisor lo define el perfil del
  // tenant y el usuario autenticado, no el formulario de la propuesta.
  const sanitizedInput = { ...parsed.data, issuerCompany: undefined, issuerEmail: undefined };

  // Solo las solicitudes que piden un estatus (ej. "Solicitud de aprobacion",
  // "Cliente acepto") se auditan -- las ediciones de contenido no.
  const requestedStatus = sanitizedInput.status ?? null;
  const fromStatus = requestedStatus ? await getProposalStatusForAudit(tenant.id, proposalId) : null;

  try {
    const updated = await updateProposalWorkflowByTenant(tenant.id, proposalId, sanitizedInput, {
      isSuperAdmin: tenant.isSuperAdmin,
      userId: tenant.userId,
      userRole: tenant.userRole,
    });

    if (!updated) {
      return NextResponse.json({ error: "Propuesta no encontrada" }, { status: 404 });
    }

    if (requestedStatus) {
      await recordProposalAuditEvent({
        actorUserId: tenant.userId,
        eventType: "status_change_requested",
        payload: {
          fromStatus,
          marginPct: updated.marginEvaluation?.averageMarginPct ?? null,
          ok: true,
          requestedStatus,
          resultStatus: updated.status,
        },
        proposalId,
        tenantId: tenant.id,
      });
    }

    if (updated.status === "in_review" && fromStatus !== "in_review" && requestedStatus) scheduleApprovalEmails(tenant.id, proposalId);
    return NextResponse.json({ proposal: updated });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error interno";

    if (requestedStatus) {
      await recordProposalAuditEvent({
        actorUserId: tenant.userId,
        eventType: "status_change_requested",
        payload: { error: message, fromStatus, ok: false, requestedStatus },
        proposalId,
        tenantId: tenant.id,
      });
    }

    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  const tenant = await getCurrentTenantContext();

  if (!tenant) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const { proposalId } = await context.params;
  const identity = getRequestIdentity(request, tenant.userId ?? tenant.id);
  const rateLimit = enforceRateLimit(`proposal:outcome:${tenant.id}:${proposalId}:${identity}`, 30, 60_000);

  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Demasiadas solicitudes, intenta en breve" },
      {
        headers: { "Retry-After": Math.ceil((rateLimit.resetAt - Date.now()) / 1000).toString() },
        status: 429,
      },
    );
  }

  const parsed = updateProposalOutcomeSchema.safeParse(await request.json().catch(() => null));

  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Datos invalidos" }, { status: 422 });
  }

  const canSeeAll = tenant.isSuperAdmin || tenant.userRole === "owner" || tenant.userRole === "admin";
  const result = await setProposalOutcomeByTenant(
    tenant.id,
    proposalId,
    parsed.data.outcome,
    { isSuperAdmin: tenant.isSuperAdmin, userId: tenant.userId, userRole: tenant.userRole },
    canSeeAll,
    { ...(parsed.data.closeDateOverrideReason !== undefined ? { closeDateOverrideReason: parsed.data.closeDateOverrideReason } : {}), closedOn: parsed.data.closedOn, expectedOutcome: parsed.data.expectedOutcome, expectedOutcomeAt: parsed.data.expectedOutcomeAt },
  );

  if (result === "not_found") {
    return NextResponse.json({ error: "Propuesta no encontrada" }, { status: 404 });
  }

  if (result === "forbidden") {
    return NextResponse.json({ error: "No tienes permiso para editar esta propuesta" }, { status: 403 });
  }

  if (result === "invalid_status") {
    return NextResponse.json(
      { error: "Solo se puede registrar Ganada o Perdida cuando la propuesta está autorizada" },
      { status: 409 },
    );
  }

  if (result === "invalid_date") {
    return NextResponse.json({ error: "El cierre debe ser una fecha válida hasta hoy. Para un cierre anterior al alta, un administrador debe registrar una excepción con motivo" }, { status: 422 });
  }
  if (result === "business_already_won") {
    return NextResponse.json({ error: "Este negocio ya tiene una propuesta ganada. Si necesitas corregirla, retira primero ese resultado antes de cerrar otra versión o alternativa" }, { status: 409 });
  }
  if (result === "consolidation_required") {
    return NextResponse.json({ error: "Registra la aceptación del cliente y completa las autorizaciones de consolidación antes de marcar ganada" }, { status: 409 });
  }
  if (result === "conflict") {
    return NextResponse.json({ error: "La decisión cambió mientras editabas. Recarga la propuesta antes de guardar" }, { status: 409 });
  }

  return NextResponse.json({ outcome: parsed.data.outcome,
    outcomeAt: parsed.data.closedOn ? closeDateInstant(parsed.data.closedOn).toISOString() : null,
  }, { status: 200 });
}
