import { ProposalList } from "@/components/propuestas/proposal-list";
import { redirect } from "next/navigation";
import {
  proposalListPage,
  proposalListReturnTo,
  proposalWorkspaceHref,
} from "@/lib/domain/proposal-navigation";
import { getCurrentTenantContext } from "@/lib/auth/tenant-context";
import {
  getProposalListCountsByTenant,
  getProposalListPageByTenant,
  getProposalSummaryByTenant,
} from "@/lib/db/proposals";
import {
  normalizeBlockedMarginFilter,
  normalizeProposalOutcomeFilter,
  normalizeProposalStatusFilter,
} from "@/lib/domain/proposal-list-state";

export const dynamic = "force-dynamic";

type ProposalsPageProps = {
  searchParams: Promise<{
    blockedMargin?: string;
    outcome?: string;
    status?: string;
    q?: string;
    sort?: string;
    page?: string;
    proposalId?: string | string[];
  }>;
};

export default async function ProposalsPage({
  searchParams,
}: ProposalsPageProps) {
  const tenant = await getCurrentTenantContext();

  if (!tenant) {
    return (
      <section className="rounded-xl border border-dashed border-zinc-300 bg-white p-6 text-zinc-600">
        Selecciona una empresa para consultar sus propuestas.
      </section>
    );
  }

  const canSeeAll =
    tenant.isSuperAdmin ||
    tenant.userRole === "owner" ||
    tenant.userRole === "admin";
  const params = await searchParams;
  const initialStatusFilter = normalizeProposalStatusFilter(params.status);
  const initialOutcomeFilter = normalizeProposalOutcomeFilter(params.outcome);
  const initialBlockedMarginFilter = normalizeBlockedMarginFilter(
    params.blockedMargin,
  );
  const proposalId =
    typeof params.proposalId === "string" ? params.proposalId : null;

  // Compatibilidad con enlaces guardados de edición y notificaciones anteriores.
  if (params.proposalId !== undefined) {
    const requested = proposalId
      ? await getProposalSummaryByTenant(
          tenant.id,
          proposalId,
          tenant.userId,
          canSeeAll,
        )
      : null;
    if (!requested)
      return (
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-6 text-amber-950">
          La propuesta seleccionada no está disponible para tu sesión. Vuelve a
          Propuestas y selecciona una propuesta disponible.
        </section>
      );
    const query = new URLSearchParams();
    for (const key of [
      "status",
      "outcome",
      "blockedMargin",
      "q",
      "sort",
      "page",
    ] as const) {
      if (typeof params[key] === "string") query.set(key, params[key]);
    }
    redirect(
      proposalWorkspaceHref(
        proposalId!,
        proposalListReturnTo(`/propuestas?${query}`),
        true,
      ),
    );
  }
  const search = typeof params.q === "string" ? params.q.trim().slice(0, 200) : "";
  const currentPage = proposalListPage(params.page);
  const [page, counts] = await Promise.all([
    getProposalListPageByTenant(
      tenant.id,
      tenant.userId,
      canSeeAll,
      {
        blockedMargin: initialBlockedMarginFilter,
        outcome: initialOutcomeFilter,
        status: initialStatusFilter,
      },
      (currentPage - 1) * 20,
      20,
      search,
    ),
    getProposalListCountsByTenant(tenant.id, tenant.userId, canSeeAll),
  ]);
  return (
    <ProposalList
      counts={counts}
      hasMore={page.hasMore}
      proposals={page.items}
      tenantName={tenant.name}
      scopeKey={`${tenant.id}:${tenant.userId}`}
    />
  );
}
