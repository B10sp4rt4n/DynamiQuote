import { emptyQuoteLayout, quoteLayoutFromMetadata } from "@/lib/domain/quote-layout";
import "server-only";

import { randomUUID } from "crypto";
import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db/prisma";
import { getCommercialReportingExclusions } from "@/lib/db/commercial-options";
import { normalizeQuoteName, quoteNameLabel } from "@/lib/domain/quote-name";
import { createOpportunityForTenant, getOpportunityPipelineByTenant } from "@/lib/db/opportunities";
import { createDraftFromQuoteInput } from "@/lib/db/quote-input";
import { quoteCurrencyFromMetadata } from "@/lib/domain/quote-currency";

type QuoteSummaryRow = {
  input_metadata?: unknown;
  quote_group_id: string | null;
  quote_id: string;
  version: number | null;
  version_count: bigint;
  created_at: Date | null;
  status: string | null;
  total_revenue: Prisma.Decimal | null;
  avg_margin: Prisma.Decimal | null;
  client_name: string | null;
  proposal_name: string | null;
  playbook_name: string | null;
};

type RecentQuoteRow = {
  quote_id: string;
  quote_group_id: string | null;
  version: number | null;
  created_at: Date | null;
  status: string | null;
  total_revenue: Prisma.Decimal | null;
  avg_margin: Prisma.Decimal | null;
  client_name: string | null;
  proposal_name: string | null;
  quoted_by: string | null;
};

export type QuoteGroupSummary = {
  currency?: "USD" | "MXN";
  avgMargin: number | null;
  clientName: string;
  createdAt: string | null;
  playbookName: string | null;
  proposalName: string;
  quoteGroupId: string;
  quoteId: string;
  status: string;
  totalRevenue: number | null;
  version: number;
  versionCount: number;
};

export type RecentQuote = {
  avgMargin: number | null;
  clientName: string;
  createdAt: string | null;
  proposalName: string;
  quoteGroupId: string;
  quoteId: string;
  quotedBy: string;
  status: string;
  totalRevenue: number | null;
  version: number;
};

export type QuoteDashboardSnapshot = {
  activeQuoteCount: number;
  recentQuotes: RecentQuote[];
  totalRevenue: number;
};

export type CreateQuoteInput = {
  editorMode?: "basic" | "sections";
  clientId?: string | null;
  clientName: string;
  playbookName?: string;
  proposalName?: string;
  quotedBy?: string;
  creationId?: string;
  opportunityMode?: "new" | "existing";
  opportunityId?: string;
};

function decimalToNumber(value: Prisma.Decimal | null): number | null {
  return value ? value.toNumber() : null;
}

function dateToIso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

// Resolve an exact version for deep links, independently of the latest-groups list.
// Apply the same tenant and seller scope before returning any commercial fields.
export async function getQuoteVersionSummaryByTenant(
  tenantId: string,
  quoteId: string,
  viewerUserId: string | null,
  canSeeAll: boolean,
): Promise<QuoteGroupSummary | null> {
  const quote = await prisma.quote.findFirst({
    select: {
      avg_margin: true, client_name: true, createdAt: true, playbook_name: true,
      proposal_name: true, quote_group_id: true, quote_id: true, status: true,
      input_metadata: true,
      total_revenue: true, version: true,
    },
    where: {
      quote_id: quoteId,
      tenantId,
      ...(canSeeAll ? {} : { OR: [{ created_by_user_id: viewerUserId }, { created_by_user_id: null }] }),
    },
  });

  if (!quote?.quote_group_id) return null;

  const versionCount = await prisma.quote.count({ where: { tenantId, quote_group_id: quote.quote_group_id } });
  return {
    ...(quoteCurrencyFromMetadata(quote.input_metadata) ? { currency: quoteCurrencyFromMetadata(quote.input_metadata) } : {}),
    avgMargin: decimalToNumber(quote.avg_margin),
    clientName: quote.client_name ?? "Sin cuenta",
    createdAt: dateToIso(quote.createdAt),
    playbookName: quote.playbook_name,
    proposalName: quoteNameLabel(quote.proposal_name),
    quoteGroupId: quote.quote_group_id,
    quoteId: quote.quote_id,
    status: quote.status ?? "draft",
    totalRevenue: decimalToNumber(quote.total_revenue),
    version: quote.version ?? 1,
    versionCount,
  };
}

async function nextQuoteGroupId(tenantId: string, client: Prisma.TransactionClient): Promise<string> {
  const rows = await client.quote.findMany({
    select: { quote_group_id: true },
    where: {
      quote_group_id: {
        startsWith: "COT-",
      },
      tenantId,
    },
  });

  const lastNumber = rows.reduce((max, row) => {
    const current = Number.parseInt(row.quote_group_id?.replace("COT-", "") ?? "0", 10);
    return Number.isFinite(current) ? Math.max(max, current) : max;
  }, 0);

  return `COT-${String(lastNumber + 1).padStart(4, "0")}`;
}

// Gate de acceso por dueno para rutas de detalle/mutacion por ID. Sin
// canSeeAll, solo el creador o una cotizacion huerfana (created_by_user_id
// IS NULL) son visibles -- mismo criterio que getQuoteGroupsSummaryByTenant.
// Retorna true si no existe (deja que el caller resuelva su propio 404 de
// "no encontrada" en vez de duplicar esa logica aqui), o si es del viewer,
// huerfana, o canSeeAll. Retorna false solo cuando existe y es de otro dueno.
export async function isQuoteVisibleToViewer(
  tenantId: string,
  quoteId: string,
  viewerUserId: string | null,
  canSeeAll: boolean,
): Promise<boolean> {
  if (canSeeAll) {
    return true;
  }

  const quote = await prisma.quote.findFirst({
    select: { created_by_user_id: true },
    where: { quote_id: quoteId, tenantId },
  });

  if (!quote) {
    return true;
  }

  return quote.created_by_user_id === null || quote.created_by_user_id === viewerUserId;
}

export type DeleteQuoteGroupResult = "closed" | "deleted" | "forbidden" | "in_use" | "not_found";

// Borra TODAS las versiones de un quote_group_id (no una version suelta --
// una cotizacion es el grupo completo a traves de sus versiones). Bloquea
// si alguna version ya esta cerrada (registro de negocio valido, no
// "basura") o si el grupo tiene una propuesta formal generada o un archivo
// Excel importado ligado (mismo criterio que deleteLogoProfileByTenant:
// no huerfanar algo con historia real). Sin canSeeAll, solo permite borrar
// grupos donde ninguna version pertenezca a otro usuario.
export async function deleteQuoteGroupByTenant(
  tenantId: string,
  quoteGroupId: string,
  viewerUserId: string | null,
  canSeeAll: boolean,
): Promise<DeleteQuoteGroupResult> {
  const versions = await prisma.quote.findMany({
    select: { created_by_user_id: true, quote_id: true, status: true },
    where: { quote_group_id: quoteGroupId, tenantId },
  });

  if (versions.length === 0) {
    return "not_found";
  }

  if (!canSeeAll) {
    const ownedByOther = versions.some(
      (version) => version.created_by_user_id !== null && version.created_by_user_id !== viewerUserId,
    );
    if (ownedByOther) {
      return "forbidden";
    }
  }

  if (versions.some((version) => (version.status ?? "").trim().toLowerCase() === "closed")) {
    return "closed";
  }

  const quoteIds = versions.map((version) => version.quote_id);

  const [proposalCount, importFileCount] = await Promise.all([
    prisma.formal_proposals.count({ where: { quote_id: { in: quoteIds } } }),
    prisma.import_files.count({ where: { quote_id: { in: quoteIds } } }),
  ]);

  if (proposalCount > 0 || importFileCount > 0) {
    return "in_use";
  }

  await prisma.$transaction([
    prisma.quote_lines.deleteMany({ where: { quote_id: { in: quoteIds } } }),
    prisma.quote_search_index.deleteMany({ where: { quote_group_id: quoteGroupId } }),
    prisma.quote.deleteMany({ where: { quote_id: { in: quoteIds } } }),
  ]);

  return "deleted";
}

export class QuoteCreationError extends Error {
  constructor(message: string, public status = 422) { super(message); }
}

export async function createQuoteForTenant(
  tenantId: string,
  input: CreateQuoteInput,
  createdByUserId: string | null = null,
  canSeeAll = false,
): Promise<QuoteGroupSummary> {
  if (input.opportunityMode === "existing") {
    const available = await getOpportunityPipelineByTenant(tenantId, createdByUserId, canSeeAll);
    if (!available.some(opportunity => opportunity.opportunityId === input.opportunityId
      && opportunity.clientId === input.clientId && opportunity.stage === "open")) {
      throw new QuoteCreationError("Oportunidad no disponible para esta cuenta", 404);
    }
  }
  const quoteId = input.creationId ?? randomUUID();
  const now = new Date();
  return prisma.$transaction(async (tx) => {
    // Shared by all initial quote/opportunity allocations in this writer.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`quote-create:${tenantId}`}, 0))`;
    const prior = await tx.quote.findFirst({ where: { quote_id: quoteId, tenantId, created_by_user_id: createdByUserId } });
    if (prior) {
      const originalOpportunity = prior.opportunity_id ? await tx.opportunities.findFirst({
        where: { opportunity_id: prior.opportunity_id, tenant_id: tenantId }, select: { intake_metadata: true },
      }) : null;
      const originalIntake = originalOpportunity?.intake_metadata as Record<string, unknown> | null;
      if (quoteLayoutFromMetadata(prior.input_metadata).mode !== (input.editorMode ?? "basic")
        || (input.opportunityMode === "new" && originalIntake?.sourceQuoteId !== quoteId)
        || prior.client_id !== (input.clientId ?? null) || prior.client_name !== input.clientName
        || normalizeQuoteName(prior.proposal_name) !== normalizeQuoteName(input.proposalName)
        || prior.playbook_name !== (input.playbookName?.trim() || "General")
        || prior.quoted_by !== (input.quotedBy?.trim() || null)
        || (input.opportunityMode === "existing" && prior.opportunity_id !== input.opportunityId)) {
        throw new QuoteCreationError("Esta solicitud ya se usó con otros datos. Revisa y vuelve a intentarlo.", 409);
      }
      const versionCount = await tx.quote.count({ where: { tenantId, quote_group_id: prior.quote_group_id } });
      return { avgMargin: decimalToNumber(prior.avg_margin), clientName: prior.client_name!, createdAt: dateToIso(prior.createdAt),
        playbookName: prior.playbook_name, proposalName: quoteNameLabel(prior.proposal_name), quoteGroupId: prior.quote_group_id!,
        quoteId: prior.quote_id, status: prior.status ?? "draft", totalRevenue: decimalToNumber(prior.total_revenue),
        version: prior.version ?? 1, versionCount };
    }
    if (input.clientId && !await tx.client.findFirst({ where: { client_id: input.clientId, tenant_id: tenantId, active: true } })) {
      throw new QuoteCreationError("Cuenta no disponible", 404);
    }
    let opportunityId: string;
    if (input.opportunityMode === "existing") {
      if (!input.opportunityId || !input.clientId) throw new QuoteCreationError("Selecciona cuenta y oportunidad existente");
      const opportunity = await tx.opportunities.findFirst({ where: { opportunity_id: input.opportunityId, tenant_id: tenantId,
        client_id: input.clientId, ...(canSeeAll ? {} : { owner_user_id: createdByUserId }) } });
      if (!opportunity || await tx.proposals.count({ where: { tenant_id: tenantId, opportunity_id: input.opportunityId,
        outcome: { in: ["won", "lost"] } } })) throw new QuoteCreationError("Oportunidad no disponible para esta cuenta", 404);
      opportunityId = opportunity.opportunity_id;
    } else {
      if (input.opportunityId) throw new QuoteCreationError("La nueva oportunidad no puede incluir un ID existente");
      opportunityId = await createOpportunityForTenant(tenantId, {
        clientId: input.clientId ?? null, createdByUserId,
        title: input.proposalName?.trim() || input.clientName,
        // Explicit opt-in only: historical and legacy callers are not marked incomplete.
        ...(input.opportunityMode === "new" ? { intakeMetadata: {
          version: 1, kind: "quote-origin", sourceQuoteId: quoteId, companyName: input.clientName,
          confirmedTitle: input.proposalName?.trim() || "", need: "", source: "", nextStep: "", revision: 0,
          createdAt: now.toISOString(), createdBy: createdByUserId,
        } } : {}),
      }, tx);
    }
    const quoteGroupId = await nextQuoteGroupId(tenantId, tx);
    await tx.quote.create({ data: {
      avg_margin: 0, client_id: input.clientId ?? null, client_name: input.clientName,
      createdAt: now, created_by_user_id: createdByUserId, gross_profit: 0, opportunity_id: opportunityId,
      playbook_name: input.playbookName?.trim() || "General", proposal_name: normalizeQuoteName(input.proposalName) || null,
      quote_group_id: quoteGroupId, quote_id: quoteId, quoted_by: input.quotedBy?.trim() || null,
      ...(input.editorMode === "sections" ? { input_metadata: { quoteLayout: { ...emptyQuoteLayout(), mode: "sections", showInPdf: true } } } : {}),
      status: "draft", tenantId, total_cost: 0, total_revenue: 0, version: 1,
    } });
    await tx.quote_lines.create({ data: {
      cost_unit: 0, created_at: now, description_final: "", description_original: "", final_price_unit: 0,
      import_source: "manual", line_id: randomUUID(), line_type: "product", margin_pct: 0, quantity: 1,
      quote_id: quoteId, service_origin: null, sku: null,
    } });
    return { avgMargin: 0, clientName: input.clientName, createdAt: now.toISOString(),
      playbookName: input.playbookName?.trim() || "General", proposalName: quoteNameLabel(input.proposalName),
      quoteGroupId, quoteId, status: "draft", totalRevenue: 0, version: 1, versionCount: 1 };
  });
}

export async function getQuoteGroupsSummaryByTenant(
  tenantId: string,
  limit = 12,
  viewerUserId: string | null = null,
  canSeeAll = true,
): Promise<QuoteGroupSummary[]> {
  // Sin canSeeAll, solo se ven las propias (created_by_user_id = viewerUserId)
  // mas las huerfanas (created_by_user_id IS NULL, sin dueno confiable).
  const scopeFilter = canSeeAll
    ? Prisma.empty
    : Prisma.sql`AND (created_by_user_id = ${viewerUserId} OR created_by_user_id IS NULL)`;

  const rows = await prisma.$queryRaw<QuoteSummaryRow[]>(Prisma.sql`
    WITH latest_versions AS (
      SELECT DISTINCT ON (quote_group_id)
        quote_group_id,
        quote_id,
        version,
        created_at,
        status,
        total_revenue,
        avg_margin,
        client_name,
        proposal_name,
        playbook_name,
        input_metadata
      FROM quotes
      WHERE tenant_id = ${tenantId} ${scopeFilter}
      ORDER BY quote_group_id, version DESC
    ),
    version_counts AS (
      SELECT quote_group_id, COUNT(*) AS version_count
      FROM quotes
      WHERE tenant_id = ${tenantId}
      GROUP BY quote_group_id
    )
    SELECT
      lv.quote_group_id,
      lv.quote_id,
      lv.version,
      vc.version_count,
      lv.created_at,
      lv.status,
      lv.total_revenue,
      lv.avg_margin,
      lv.client_name,
      lv.proposal_name,
      lv.playbook_name,
      lv.input_metadata
    FROM latest_versions lv
    JOIN version_counts vc ON lv.quote_group_id = vc.quote_group_id
    ORDER BY lv.created_at DESC NULLS LAST
    LIMIT ${limit}
  `);

  return rows
    .filter((row) => row.quote_group_id)
    .map((row) => ({
      ...(quoteCurrencyFromMetadata(row.input_metadata) ? { currency: quoteCurrencyFromMetadata(row.input_metadata) } : {}),
      avgMargin: decimalToNumber(row.avg_margin),
      clientName: row.client_name ?? "Sin cuenta",
      createdAt: dateToIso(row.created_at),
      playbookName: row.playbook_name,
      proposalName: quoteNameLabel(row.proposal_name),
      quoteGroupId: row.quote_group_id ?? row.quote_id,
      quoteId: row.quote_id,
      status: row.status ?? "draft",
      totalRevenue: decimalToNumber(row.total_revenue),
      version: row.version ?? 1,
      versionCount: Number(row.version_count),
    }));
}

// Igual que getQuoteGroupsSummaryByTenant pero acotado a un cliente
// especifico (via quotes.client_id) -- para la Vista 360.
export async function getQuoteGroupsByClientForTenant(
  tenantId: string,
  clientId: string,
  viewerUserId: string | null = null,
  canSeeAll = true,
): Promise<QuoteGroupSummary[]> {
  const scopeFilter = canSeeAll
    ? Prisma.empty
    : Prisma.sql`AND (created_by_user_id = ${viewerUserId} OR created_by_user_id IS NULL)`;

  const rows = await prisma.$queryRaw<QuoteSummaryRow[]>(Prisma.sql`
    WITH latest_versions AS (
      SELECT DISTINCT ON (quote_group_id)
        quote_group_id,
        quote_id,
        version,
        created_at,
        status,
        total_revenue,
        avg_margin,
        client_name,
        proposal_name,
        playbook_name,
        input_metadata
      FROM quotes
      WHERE tenant_id = ${tenantId} AND client_id = ${clientId} ${scopeFilter}
      ORDER BY quote_group_id, version DESC
    ),
    version_counts AS (
      SELECT quote_group_id, COUNT(*) AS version_count
      FROM quotes
      WHERE tenant_id = ${tenantId} AND client_id = ${clientId}
      GROUP BY quote_group_id
    )
    SELECT
      lv.quote_group_id,
      lv.quote_id,
      lv.version,
      vc.version_count,
      lv.created_at,
      lv.status,
      lv.total_revenue,
      lv.avg_margin,
      lv.client_name,
      lv.proposal_name,
      lv.playbook_name,
      lv.input_metadata
    FROM latest_versions lv
    JOIN version_counts vc ON lv.quote_group_id = vc.quote_group_id
    ORDER BY lv.created_at DESC NULLS LAST
  `);

  return rows
    .filter((row) => row.quote_group_id)
    .map((row) => ({
      ...(quoteCurrencyFromMetadata(row.input_metadata) ? { currency: quoteCurrencyFromMetadata(row.input_metadata) } : {}),
      avgMargin: decimalToNumber(row.avg_margin),
      clientName: row.client_name ?? "Sin cuenta",
      createdAt: dateToIso(row.created_at),
      playbookName: row.playbook_name,
      proposalName: quoteNameLabel(row.proposal_name),
      quoteGroupId: row.quote_group_id ?? row.quote_id,
      quoteId: row.quote_id,
      status: row.status ?? "draft",
      totalRevenue: decimalToNumber(row.total_revenue),
      version: row.version ?? 1,
      versionCount: Number(row.version_count),
    }));
}

export async function getQuoteDashboardSnapshotByTenant(
  tenantId: string,
  viewerUserId: string | null = null,
  canSeeAll = true,
): Promise<QuoteDashboardSnapshot> {
  const scopeFilter = canSeeAll
    ? Prisma.empty
    : Prisma.sql`AND (created_by_user_id = ${viewerUserId} OR created_by_user_id IS NULL)`;

  const { quoteIds } = await getCommercialReportingExclusions(tenantId);
  const commercialFilter = quoteIds.length
    ? Prisma.sql`FILTER (WHERE quote_id NOT IN (${Prisma.join(quoteIds)}))`
    : Prisma.empty;
  const [aggregate, recentRows] = await Promise.all([
    prisma.$queryRaw<{ quote_count: bigint; total_revenue: Prisma.Decimal | null }[]>(Prisma.sql`
      SELECT COUNT(quote_id) AS quote_count, SUM(total_revenue) ${commercialFilter} AS total_revenue
      FROM quotes
      WHERE tenant_id = ${tenantId} ${scopeFilter}
    `),
    prisma.$queryRaw<RecentQuoteRow[]>(Prisma.sql`
      SELECT q.quote_id, q.quote_group_id, q.version, q.created_at, q.status,
             q.total_revenue, q.avg_margin, q.client_name, q.proposal_name, q.quoted_by
      FROM quotes q
      INNER JOIN (
        SELECT quote_group_id, MAX(version) AS max_version
        FROM quotes
        WHERE tenant_id = ${tenantId} ${scopeFilter}
        GROUP BY quote_group_id
      ) latest ON q.quote_group_id = latest.quote_group_id AND q.version = latest.max_version
      WHERE q.tenant_id = ${tenantId}
      ORDER BY q.created_at DESC NULLS LAST
      LIMIT 6
    `),
  ]);

  return {
    activeQuoteCount: Number(aggregate[0]?.quote_count ?? 0),
    recentQuotes: recentRows
      .filter((row) => row.quote_group_id)
      .map((row) => ({
        avgMargin: decimalToNumber(row.avg_margin),
        clientName: row.client_name ?? "Sin cuenta",
        createdAt: dateToIso(row.created_at),
        proposalName: quoteNameLabel(row.proposal_name),
        quoteGroupId: row.quote_group_id ?? row.quote_id,
        quoteId: row.quote_id,
        quotedBy: row.quoted_by ?? "Sin asignar",
        status: row.status ?? "draft",
        totalRevenue: decimalToNumber(row.total_revenue),
        version: row.version ?? 1,
      })),
    totalRevenue: decimalToNumber(aggregate[0]?.total_revenue ?? null) ?? 0,
  };
}

export type QuoteImportLineInput = {
  costUnit: number;
  description: string;
  lineType: string;
  priceUnit: number;
  quantity: number;
  sku: string;
};

// Crea una nueva versión de la cotización con las partidas importadas desde Excel.
// La versión original queda intacta (append-only). El nuevo quoteId se devuelve
// al caller para que el cliente pueda navegar a la nueva versión.
export async function importQuoteLinesByTenant(
  tenantId: string, quoteId: string, items: QuoteImportLineInput[], operationId: string = randomUUID(),
): Promise<{ importedCount: number; quoteId: string; replayed: boolean; version: number; versionCount: number; versionCreated: boolean } | null> {
  const result = await createDraftFromQuoteInput({ tenantId, quoteId, operationId, mode: "replace",
    source: { kind: "excel" }, lines: items.map((i) => ({
      sku: i.sku, description: i.description || "Sin descripción", quantity: i.quantity,
      costUnit: i.costUnit, priceUnit: i.priceUnit,
      lineType: i.lineType === "service" ? "service" : "product", serviceOrigin: "",
    })),
  });
  return result ? { importedCount: items.length, quoteId: result.quote.quoteId, replayed: result.replayed, version: result.quote.version, versionCount: result.quote.versionCount, versionCreated: result.versionCreated } : null;
}
