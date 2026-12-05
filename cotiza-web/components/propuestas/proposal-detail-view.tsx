import { Fragment } from "react";
import { groupQuoteLines } from "@/lib/domain/quote-layout";
import Link from "next/link";
import type { ReactNode } from "react";
import { ProposalSections } from "./proposal-sections";

import { ProposalInvoicePanel } from "@/components/propuestas/proposal-invoice-panel";
import { ProposalOutcomeActions } from "@/components/propuestas/proposal-outcome-actions";
import { WinConsolidationPanel } from "@/components/propuestas/win-consolidation-panel";
import type {
  ProposalDerivationInfo,
  ProposalWorkflowDetail,
} from "@/lib/db/proposals";
import type { ProposalStatus } from "@/lib/validations/proposals";

const STATUS_LABELS: Record<ProposalStatus, string> = {
  approved: "Autorizada",
  draft: "Borrador",
  expired: "Vencida",
  in_review: "En revision",
  rejected: "Rechazada",
  sent: "Autorización por verificar",
};

const STATUS_BADGE_CLASS: Record<ProposalStatus, string> = {
  approved: "bg-emerald-100 text-emerald-800",
  draft: "bg-zinc-100 text-zinc-700",
  expired: "bg-zinc-200 text-zinc-600",
  in_review: "bg-amber-100 text-amber-800",
  rejected: "bg-rose-100 text-rose-800",
  sent: "bg-amber-100 text-amber-800",
};

function formatCurrency(value: number, currency: string | null): string {
  return new Intl.NumberFormat("es-MX", {
    currency: currency ?? "MXN",
    maximumFractionDigits: 2,
    style: "currency",
  }).format(value);
}

function formatDate(value: string | null): string {
  if (!value) {
    return "N/D";
  }
  return new Intl.DateTimeFormat("es-MX", {
    dateStyle: "medium",
    timeZone: /^\d{4}-\d{2}-\d{2}$/.test(value) ? "UTC" : "America/Mexico_City",
  }).format(new Date(value));
}

type ProposalDetailViewProps = {
  canOverrideCloseDate?: boolean;
  editorHref?: string;
  history?: ReactNode;
  derivationInfo: ProposalDerivationInfo;
  digestorFiscalEnabled?: boolean;
  proposal: ProposalWorkflowDetail;
  tenantAddress: string | null;
  tenantName: string;
  tenantRfc: string | null;
  tenantWebsite: string | null;
};

export function ProposalDetailView({
  canOverrideCloseDate = false,
  editorHref,
  history,
  derivationInfo,
  digestorFiscalEnabled = false,
  proposal,
  tenantAddress,
  tenantName,
  tenantRfc,
  tenantWebsite,
}: ProposalDetailViewProps) {
  const { formal, items, marginEvaluation, status } = proposal;
  const currency = formal?.currency ?? null;
  const itemGroups = proposal.layout?.sections.length
    ? groupQuoteLines(items, proposal.layout, item => String(item.itemNumber)).filter(group => group.lines.length)
    : [{ section: null, lines: items }];
  const totalPrice = items.reduce((sum, item) => sum + item.subtotalPrice, 0);
  const totalCost = items.reduce((sum, item) => sum + item.subtotalCost, 0);
  const grossProfit = totalPrice - totalCost;
  const marginPct = totalPrice > 0 ? (grossProfit / totalPrice) * 100 : 0;
  const editHref =
    editorHref ??
    `/propuestas/${encodeURIComponent(proposal.proposalId)}/editar`;
  const next =
    status !== "approved"
      ? {
          href: editHref,
          label:
            status === "draft"
              ? "Completar propuesta"
              : "Revisar autorización interna",
          message:
            status === "draft"
              ? "Revisa el contenido y solicita la autorización cuando esté listo."
              : "Consulta las revisiones y resuelve lo pendiente antes de liberar el documento.",
        }
      : proposal.outcome === "won"
        ? {
            href: digestorFiscalEnabled ? "#facturacion" : "#autorizaciones",
            label: digestorFiscalEnabled
              ? "Abrir facturación"
              : "Ver cierre y evidencia",
            message:
              "Consulta el cierre ganado y continúa con el seguimiento del negocio.",
          }
        : {
            href: "#autorizaciones",
            label: proposal.outcome
              ? "Ver cierre comercial"
              : "Registrar aceptación",
            message: proposal.outcome
              ? "Consulta el resultado y la evidencia de esta propuesta."
              : "La autorización interna está completa. Registra la aceptación del cliente y las validaciones de cierre.",
          };

  return (
    <section className="space-y-5 rounded-xl border border-zinc-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-200 pb-4">
        <div>
          <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">
            Expediente de la propuesta
          </p>
          <h1 className="mt-1 text-2xl font-semibold text-zinc-900">
            {formal?.proposalNumber ?? proposal.proposalId}
          </h1>
          <p className="mt-2 text-xl font-semibold text-zinc-950">
            {formal?.subject?.trim() || "Sin asunto registrado"}
          </p>
          <p className="mt-1 font-medium text-zinc-700">
            Cuenta: {formal?.recipientCompany ?? "Sin cuenta"}
          </p>
          {derivationInfo.basedOn ? (
            <p className="mt-1 text-xs text-amber-700">
              Deriva de{" "}
              <Link
                className="underline"
                href={`/propuestas/${derivationInfo.basedOn.proposalId}`}
              >
                {derivationInfo.basedOn.proposalNumber}
              </Link>{" "}
              (ajuste solicitado por el cliente)
            </p>
          ) : null}
          {derivationInfo.supersededBy ? (
            <p className="mt-1 text-xs text-amber-700">
              Reemplazada por{" "}
              <Link
                className="underline"
                href={`/propuestas/${derivationInfo.supersededBy.proposalId}`}
              >
                {derivationInfo.supersededBy.proposalNumber}
              </Link>
            </p>
          ) : null}
        </div>
        <div className="flex flex-col items-end gap-2">
          <span
            className={`rounded-full px-3 py-1 text-sm font-medium ${STATUS_BADGE_CLASS[status]}`}
          >
            Autorización: {STATUS_LABELS[status]}
          </span>
          <span className="rounded-full border border-zinc-300 bg-white px-3 py-1 text-sm font-medium text-zinc-800">
            Resultado:{" "}
            {proposal.outcome === "won"
              ? "Ganada"
              : proposal.outcome === "lost"
                ? "Perdida"
                : proposal.outcome === "discarded"
                  ? "Descartada"
                  : "Sin cierre registrado"}
          </span>
          {status !== "approved" &&
          marginEvaluation &&
          !marginEvaluation.canAuthorizeFinal ? (
            <span className="rounded-full border border-rose-300 bg-rose-50 px-3 py-1 text-xs font-medium text-rose-700">
              Bloqueada por margen
            </span>
          ) : null}
        </div>
      </div>

      <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-blue-950">
        <p className="font-semibold">Siguiente acción</p>
        <p className="mt-1 text-sm">{next.message}</p>
        <a
          href={next.href}
          className="mt-3 inline-flex min-h-11 items-center rounded-lg bg-blue-800 px-4 py-2 text-sm font-semibold text-white"
        >
          {next.label}
        </a>
      </div>
      <ProposalSections
        sections={[
          {
            id: "resumen",
            label: "Resumen",
            content: (
              <>
                {" "}
                <div className="rounded-lg border border-zinc-200 p-3 text-sm">
                  <p>
                    <strong>Envío del PDF:</strong>{" "}
                    {formal?.sentAt
                      ? `Registrado por el proveedor · ${formatDate(formal.sentAt)}`
                      : "Sin envío registrado"}
                  </p>
                  <p className="mt-1 text-xs text-zinc-500">
                    El registro del proveedor no confirma recepción ni
                    aceptación del cliente. El resultado comercial se registra
                    por separado.
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                    <p className="text-xs uppercase tracking-[0.12em] text-zinc-500">
                      Vendedor
                    </p>
                    <p className="mt-1 text-sm font-medium text-zinc-900">
                      {proposal.salesOwner || "Sin asignar"}
                    </p>
                  </div>
                  <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                    <p className="text-xs uppercase tracking-[0.12em] text-zinc-500">
                      Emitida
                    </p>
                    <p className="mt-1 text-sm font-medium text-zinc-900">
                      {formatDate(formal?.issuedDate ?? null)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                    <p className="text-xs uppercase tracking-[0.12em] text-zinc-500">
                      Vigencia
                    </p>
                    <p className="mt-1 text-sm font-medium text-zinc-900">
                      {formatDate(formal?.validUntil ?? null)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3">
                    <p className="text-xs uppercase tracking-[0.12em] text-zinc-500">
                      Moneda
                    </p>
                    <p className="mt-1 text-sm font-medium text-zinc-900">
                      {currency ?? "Sin elegir"}
                    </p>
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg border border-zinc-200 p-3">
                    <p className="text-xs uppercase tracking-[0.12em] text-zinc-500">
                      Venta propuesta
                    </p>
                    <p className="mt-1 text-lg font-semibold text-zinc-900">
                      {formatCurrency(totalPrice, currency)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-zinc-200 p-3">
                    <p className="text-xs uppercase tracking-[0.12em] text-zinc-500">
                      Costo total
                    </p>
                    <p className="mt-1 text-lg font-semibold text-zinc-900">
                      {formatCurrency(totalCost, currency)}
                    </p>
                  </div>
                  <div
                    className={`rounded-lg border p-3 ${grossProfit < 0 ? "border-rose-200 bg-rose-50" : "border-emerald-200 bg-emerald-50"}`}
                  >
                    <p
                      className={`text-xs uppercase tracking-[0.12em] ${grossProfit < 0 ? "text-rose-700" : "text-emerald-700"}`}
                    >
                      Utilidad bruta estimada
                    </p>
                    <p
                      className={`mt-1 text-lg font-semibold ${grossProfit < 0 ? "text-rose-900" : "text-emerald-900"}`}
                    >
                      {formatCurrency(grossProfit, currency)}
                    </p>
                    <p
                      className={`mt-1 text-xs ${grossProfit < 0 ? "text-rose-700" : "text-emerald-700"}`}
                    >
                      Venta menos costo. Antes de gastos de operación.
                    </p>
                  </div>
                  <div className="rounded-lg border border-zinc-200 p-3">
                    <p className="text-xs uppercase tracking-[0.12em] text-zinc-500">
                      Margen sobre venta
                    </p>
                    <p className="mt-1 text-lg font-semibold text-zinc-900">
                      {marginPct.toFixed(1)}%
                    </p>
                  </div>
                </div>
              </>
            ),
          },
          {
            id: "contenido",
            label: "Contenido",
            content: (
              <>
                {" "}
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="rounded-lg border border-zinc-200 p-4">
                    <p className="text-sm font-semibold text-zinc-900">
                      Emisor
                    </p>
                    <p className="mt-2 text-sm text-zinc-700">
                      {formal?.issuerCompany || tenantName}
                    </p>
                    <p className="text-sm text-zinc-600">
                      {formal?.issuerContactName || "Sin contacto asignado"}
                    </p>
                    <p className="text-sm text-zinc-600">
                      {formal?.issuerEmail || "Sin correo"}
                    </p>
                    <p className="text-sm text-zinc-600">
                      {formal?.issuerPhone || "Sin telefono"}
                    </p>
                    {tenantRfc || tenantAddress || tenantWebsite ? (
                      <div className="mt-2 border-t border-zinc-100 pt-2 text-xs text-zinc-500">
                        {tenantRfc ? <p>RFC: {tenantRfc}</p> : null}
                        {tenantAddress ? <p>{tenantAddress}</p> : null}
                        {tenantWebsite ? <p>{tenantWebsite}</p> : null}
                      </div>
                    ) : null}
                  </div>
                  <div className="rounded-lg border border-zinc-200 p-4">
                    <p className="text-sm font-semibold text-zinc-900">
                      Receptor
                    </p>
                    <p className="mt-2 text-sm text-zinc-700">
                      {formal?.recipientCompany || "Sin cuenta"}
                    </p>
                    <p className="text-sm text-zinc-600">
                      {formal?.recipientContactName || "Sin contacto"}
                    </p>
                    <p className="text-sm text-zinc-600">
                      {formal?.recipientContactTitle || ""}
                    </p>
                    <p className="text-sm text-zinc-600">
                      {formal?.recipientEmail || "Sin correo"}
                    </p>
                  </div>
                </div>
                {formal?.subject ? (
                  <div className="rounded-lg border border-zinc-200 p-4">
                    <p className="text-sm font-semibold text-zinc-900">
                      Asunto
                    </p>
                    <p className="mt-1 text-sm text-zinc-700">
                      {formal.subject}
                    </p>
                  </div>
                ) : null}
                {formal?.customIntro || formal?.objective ? (
                  <div className="space-y-3 rounded-lg border border-zinc-200 p-4">
                    {formal?.customIntro ? (
                      <div>
                        <p className="text-sm font-semibold text-zinc-900">
                          Descripción
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-700">
                          {formal.customIntro}
                        </p>
                      </div>
                    ) : null}
                    {formal?.objective ? (
                      <div>
                        <p className="text-sm font-semibold text-zinc-900">
                          Objetivo
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-700">
                          {formal.objective}
                        </p>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <div className="overflow-x-auto rounded-lg border border-zinc-200">
                  <table className="min-w-full divide-y divide-zinc-200 text-sm">
                    <caption className="border-b border-zinc-200 bg-zinc-50 px-4 py-3 text-left font-semibold text-zinc-900">
                      Partidas ({items.length})
                    </caption>
                    <thead className="bg-zinc-50 text-left text-zinc-600">
                      <tr>
                        <th className="px-4 py-3 font-medium">#</th>
                        <th className="px-4 py-3 font-medium">SKU</th>
                        <th className="px-4 py-3 font-medium">Descripcion</th>
                        <th className="px-4 py-3 font-medium text-right">
                          Cantidad
                        </th>
                        <th className="px-4 py-3 font-medium text-right">
                          Costo unit.
                        </th>
                        <th className="px-4 py-3 font-medium text-right">
                          Precio unit.
                        </th>
                        <th className="px-4 py-3 font-medium text-right">
                          Subtotal
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200 bg-white">
                      {itemGroups.map((group, index) => <Fragment key={group.section?.id ?? `group-${index}`}>
                        {group.section ? <tr><td colSpan={7} className="bg-indigo-50 px-4 py-3"><p className="font-semibold text-zinc-950">{group.section.title}</p>{group.section.description ? <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-700">{group.section.description}</p> : null}</td></tr> : itemGroups.length > 1 ? <tr><td colSpan={7} className="bg-zinc-50 px-4 py-3 font-semibold">Sin sección</td></tr> : null}
                        {group.lines.map(item => (
                        <tr key={`${item.itemNumber}-${item.sku}`}>
                          <td className="px-4 py-3 text-zinc-500">
                            {item.itemNumber}
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-zinc-600">
                            {item.sku || "—"}
                          </td>
                          <td className="px-4 py-3 text-zinc-900">
                            {item.description}
                          </td>
                          <td className="px-4 py-3 text-right text-zinc-600">
                            {item.quantity}
                          </td>
                          <td className="px-4 py-3 text-right text-zinc-600">
                            {formatCurrency(item.costUnit, currency)}
                          </td>
                          <td className="px-4 py-3 text-right text-zinc-600">
                            {formatCurrency(item.priceUnit, currency)}
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-zinc-900">
                            {formatCurrency(item.subtotalPrice, currency)}
                          </td>
                        </tr>
                        ))}
                        {group.section ? <tr><td colSpan={7} className="px-4 py-2 text-right font-semibold">Subtotal {group.section.title}: {formatCurrency(group.lines.reduce((sum, item) => sum + item.subtotalPrice, 0), currency)}</td></tr> : null}
                      </Fragment>)}
                      {items.length === 0 ? (
                        <tr>
                          <td
                            className="px-4 py-4 text-center text-zinc-500"
                            colSpan={7}
                          >
                            Esta propuesta no tiene partidas.
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
                {formal?.termsAndConditions ? (
                  <div className="rounded-lg border border-zinc-200 p-4">
                    <p className="text-sm font-semibold text-zinc-900">
                      Condiciones
                    </p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-zinc-700">
                      {formal.termsAndConditions}
                    </p>
                  </div>
                ) : null}
              </>
            ),
          },
          {
            id: "autorizaciones",
            label: "Autorizaciones y cierre",
            content: (
              <>
                <div className="rounded-lg border border-zinc-300 p-4">
                  <h2 className="font-semibold text-zinc-950">
                    Autorización interna: {STATUS_LABELS[status]}
                  </h2>
                  <p className="mt-2 text-sm text-zinc-700">
                    Consulta las revisiones internas antes de registrar el
                    cierre comercial.
                  </p>
                  <Link
                    className="mt-3 inline-block font-semibold text-blue-800 underline"
                    href={editHref}
                  >
                    Revisar autorización interna
                  </Link>
                </div>
                <WinConsolidationPanel
                  key={`win:${proposal.proposalId}:${proposal.outcome}:${proposal.outcomeAt}`}
                  proposalId={proposal.proposalId}
                />
                <ProposalOutcomeActions
                  allowRegisterWin={false}
                  canOverrideCloseDate={canOverrideCloseDate}
                  key={`${proposal.proposalId}:${proposal.outcome}:${proposal.outcomeAt}`}
                  createdAt={proposal.createdAt}
                  closeDateMinimum={proposal.closeDateMinimum}
                  opportunityCreatedAt={proposal.opportunityCreatedAt}
                  initialOutcome={proposal.outcome}
                  initialOutcomeAt={proposal.outcomeAt}
                  proposalId={proposal.proposalId}
                  status={status}
                />
              </>
            ),
          },
          ...(digestorFiscalEnabled
            ? [
                {
                  id: "facturacion",
                  label: "Facturación",
                  content: (
                    <>
                      {" "}
                      {digestorFiscalEnabled ? (
                        <div>
                          <ProposalInvoicePanel
                            canPrepareInvoice={proposal.outcome === "won"}
                            proposalId={proposal.proposalId}
                            recipientCompany={formal?.recipientCompany ?? null}
                          />
                        </div>
                      ) : null}
                    </>
                  ),
                },
              ]
            : []),
          {
            id: "historial",
            label: "Historial",
            content: history ?? (
              <p className="text-sm text-zinc-700">Sin eventos registrados.</p>
            ),
          },
        ]}
      />
    </section>
  );
}
