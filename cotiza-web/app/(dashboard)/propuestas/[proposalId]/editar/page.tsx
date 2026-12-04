import Link from "next/link";
import { ProposalEditor } from "@/components/propuestas/proposal-shell";
import { getCurrentTenantContext } from "@/lib/auth/tenant-context";
import { getProposalSummaryByTenant } from "@/lib/db/proposals";
import { isForceIssuanceEligibleRole } from "@/lib/domain/proposal-issuance-gate";
import { proposalListReturnTo } from "@/lib/domain/proposal-navigation";

export const dynamic = "force-dynamic";

export default async function ProposalEditPage({
  params,
  searchParams,
}: {
  params: Promise<{ proposalId: string }>;
  searchParams?: Promise<{ returnTo?: string }>;
}) {
  const tenant = await getCurrentTenantContext();
  if (!tenant)
    return (
      <p className="rounded-xl border border-zinc-300 bg-white p-6">
        Selecciona una empresa para editar una propuesta.
      </p>
    );
  const { proposalId } = await params;
  const canSeeAll =
    tenant.isSuperAdmin ||
    tenant.userRole === "owner" ||
    tenant.userRole === "admin";
  const proposal = await getProposalSummaryByTenant(
    tenant.id,
    proposalId,
    tenant.userId,
    canSeeAll,
  );
  if (!proposal)
    return (
      <section className="rounded-xl border border-zinc-300 bg-white p-6">
        <p>Propuesta no encontrada.</p>
        <Link
          className="mt-3 inline-block text-blue-800 underline"
          href="/propuestas"
        >
          Volver a Propuestas
        </Link>
      </section>
    );
  const returnTo = proposalListReturnTo((await searchParams)?.returnTo);
  return (
    <ProposalEditor
      key={`${tenant.id}:${tenant.userId}:${proposalId}`}
      canForceIssuance={isForceIssuanceEligibleRole(tenant.userRole)}
      proposal={proposal}
      returnTo={returnTo}
      tenantName={tenant.name}
    />
  );
}
