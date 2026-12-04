import { isDigestorFiscalSandboxTenant } from '@/lib/integrations/digestor-routing';
import { isPpdCaptureEnabled } from "@/lib/integrations/proposal-payments";
import { NextResponse } from "next/server";

import { getCurrentTenantContext } from "@/lib/auth/tenant-context";
import {
  createBillingDraft,
  validateSatClassifications,
  isDigestorFiscalEnabledForTenant,
} from "@/lib/integrations/digestor-fiscal";
import { updateClientForTenant } from "@/lib/db/clients";
import {
  getClientFiscalDataForProposalByTenant,
  getProposalInvoiceStatusByTenant,
  saveProposalInvoiceDraftByTenant,
} from "@/lib/db/proposal-invoices";
import { getProposalWorkflowByTenant, isProposalVisibleToViewer } from "@/lib/db/proposals";
import { getTenantProfileByTenant } from "@/lib/db/tenants";
import { createProposalInvoiceSchema } from "@/lib/validations/proposal-invoice";
import { invoiceBasisFingerprint } from "@/lib/domain/invoice-profile";

import { verifyClassification } from "@/lib/db/fiscal-classifications";
import { recoverInvoicePreparation } from "@/lib/db/invoice-preparations";
import { getFiscalWorkspaceAccess } from "@/lib/suite/fiscal-workspace";
import { getOfficialInvoiceExchangeRate } from "@/lib/integrations/exchange-rate";
import { mexicoDate } from "@/lib/domain/exchange-rate";
import { invoicePaymentNote } from "@/lib/domain/invoice-payment-note";
import { confirmSavedCommercialOrigin, isCommercialOriginEnabled } from '@/lib/integrations/commercial-origin-binding';

type RouteContext = {
  params: Promise<{ proposalId: string }>;
};

export async function GET(_: Request, context: RouteContext) {
  const tenant = await getCurrentTenantContext();
  if (!tenant) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  if (!isDigestorFiscalEnabledForTenant(tenant.id)) {
    const previewOnly = getFiscalWorkspaceAccess(tenant.id).previewOnly;
    return NextResponse.json({
      code: previewOnly ? "FISCAL_PREVIEW_UNAVAILABLE" : "FISCAL_NOT_ENABLED",
      error: previewOnly
        ? "La consulta fiscal no está disponible en esta vista previa. Abre la misma propuesta en Cotiza de producción para consultar su factura o prefactura."
        : "La facturación no está habilitada para esta empresa.",
    }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  const { proposalId } = await context.params;
  const canSeeAll = tenant.isSuperAdmin || tenant.userRole === "owner" || tenant.userRole === "admin";
  if (!await isProposalVisibleToViewer(tenant.id, proposalId, tenant.userId, canSeeAll)) {
    return NextResponse.json({ error: "Propuesta no encontrada" }, { status: 404 });
  }
  const [invoice, clientFiscalData, proposal] = await Promise.all([
    getProposalInvoiceStatusByTenant(tenant.id, proposalId),
    getClientFiscalDataForProposalByTenant(tenant.id, proposalId),
    getProposalWorkflowByTenant(tenant.id, proposalId),
  ]);

  if (!invoice) {
    return NextResponse.json({ error: "Propuesta no encontrada" }, { status: 404 });
  }

  if (!proposal) return NextResponse.json({ error: "Propuesta no encontrada" }, { status: 404 });
  let preparation = null;
  if (invoice.draftId && invoice.status === "draft" && !invoice.uuid && !invoice.stampedAt && tenant.userId) {
    try {
      const profile = await getTenantProfileByTenant(tenant.id);
      preparation = await recoverInvoicePreparation({ tenantId: tenant.id, proposalId, draftId: invoice.draftId,
        actorUserId: tenant.userId, fingerprint: invoiceBasisFingerprint(proposal),
        itemNumbers: proposal.items.map(item => item.itemNumber), emitter: {
          rfc: profile?.rfc?.trim() ?? "", name: profile?.razonSocial?.trim() || tenant.name,
          regimen: profile?.fiscalRegime?.trim() ?? "", zip: profile?.fiscalZipCode?.trim() ?? "" } });
      if (preparation?.input.paymentMethod === "PPD" && !isPpdCaptureEnabled()) preparation = null;
    } catch { /* Keep historical preview available; unavailable validation never unlocks stamping. */ }
  }
  const canOperateFiscal = process.env['DIGESTOR_FISCAL_OPERATIONS_PRODUCTION_ENABLED'] !== 'true'
    || (tenant.authMode === 'clerk' && canSeeAll);
  return NextResponse.json({ clientFiscalData, invoice, preparation, satTrackingEnabled: !isDigestorFiscalSandboxTenant(tenant.id),
    ppdEnabled: isPpdCaptureEnabled(),
    cancellationEnabled: canOperateFiscal && process.env['DIGESTOR_FISCAL_CANCELLATION_ENABLED'] === 'true',
    correctionsEnabled: canOperateFiscal && process.env['DIGESTOR_FISCAL_CORRECTIONS_ENABLED'] === 'true',
    fiscalBasis: { fingerprint: invoiceBasisFingerprint(proposal), currency: proposal.formal?.currency,
      items: proposal.items.map(item => ({ itemNumber: item.itemNumber, description: item.description, sku: item.sku })) },
  }, { status: 200, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, context: RouteContext) {
  const tenant = await getCurrentTenantContext();
  if (!tenant) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  if (!isDigestorFiscalEnabledForTenant(tenant.id)) {
    return NextResponse.json({ error: "La facturación no está habilitada para este tenant" }, { status: 403 });
  }

  const { proposalId } = await context.params;
  const canSeeAll = tenant.isSuperAdmin || tenant.userRole === "owner" || tenant.userRole === "admin";
  if (!await isProposalVisibleToViewer(tenant.id, proposalId, tenant.userId, canSeeAll)) {
    return NextResponse.json({ error: "Propuesta no encontrada" }, { status: 404 });
  }
  const parsed = createProposalInvoiceSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Payload invalido" }, { status: 422 });
  }

  // Bloquear tambien del lado del servidor: la UI no es barrera fiscal.
  const invoice = await getProposalInvoiceStatusByTenant(tenant.id, proposalId);
  if (!invoice) {
    return NextResponse.json({ error: "Propuesta no encontrada" }, { status: 404 });
  }
  if (invoice.status === "stamped" || invoice.status === "stamping" ||
      invoice.uuid || invoice.xmlBase64 || invoice.stampedAt) {
    return NextResponse.json(
      { error: "La factura ya esta timbrada o tiene un timbrado pendiente de conciliacion. No se puede regenerar la prefactura." },
      { status: 409 },
    );
  }

  const proposal = await getProposalWorkflowByTenant(tenant.id, proposalId);
  if (!proposal) {
    return NextResponse.json({ error: "Propuesta no encontrada" }, { status: 404 });
  }

  if (proposal.outcome !== "won") {
    return NextResponse.json(
      { error: "Solo se puede facturar una propuesta marcada como Ganada" },
      { status: 422 },
    );
  }

  const tenantProfile = await getTenantProfileByTenant(tenant.id);
  const emitterRfc = tenantProfile?.rfc?.trim();
  const emitterRegimen = tenantProfile?.fiscalRegime?.trim();
  const placeOfIssue = tenantProfile?.fiscalZipCode?.trim();
  const emitterName = tenantProfile?.razonSocial?.trim() || tenant.name;

  if (!emitterRfc || !emitterRegimen || !placeOfIssue) {
    return NextResponse.json(
      {
        error:
          "Faltan datos fiscales del emisor (RFC, régimen fiscal o código postal de expedición). Complétalos en Configuración > Datos fiscales del emisor.",
      },
      { status: 422 },
    );
  }

  if (proposal.items.length === 0) {
    return NextResponse.json({ error: "La propuesta no tiene partidas para facturar" }, { status: 422 });
  }

  const currency = proposal.formal?.currency;
  if (!currency) {
    return NextResponse.json(
      { error: "La propuesta no tiene moneda definida. Elígela en el editor de la propuesta antes de facturar." },
      { status: 422 },
    );
  }

  const input = parsed.data;
  if (currency === "USD") input.exchangeRateDate = mexicoDate();
  if (input.paymentMethod === "PPD" && !isPpdCaptureEnabled()) {
    return NextResponse.json({ error: "PPD aún no está habilitado" }, { status: 403 });
  }
  if (!["MXN", "USD"].includes(currency)) return NextResponse.json({ error: "La facturación admite MXN o USD" }, { status: 422 });
  const paymentNote = invoicePaymentNote(currency, input.paymentNoteCurrency);
  if (input.paymentNoteCurrency && !paymentNote)
    return NextResponse.json({ error: "La nota de pago no corresponde a la moneda de la factura" }, { status: 422 });
  if (currency === "USD" && !input.exchangeRate) return NextResponse.json({ error: "Confirma el tipo de cambio de emisión (MXN por USD)" }, { status: 422 });
  if (currency === "MXN" && input.exchangeRate && Number(input.exchangeRate) !== 1)
    return NextResponse.json({ error: "Una factura MXN no convierte sus importes" }, { status: 422 });
  if (invoiceBasisFingerprint(proposal) !== input.itemsFingerprint) {
    return NextResponse.json({ error: "La propuesta cambió. Recarga y revisa las claves fiscales de sus partidas" }, { status: 409 });
  }
  const classifications = new Map(input.fiscalItems.map(item => [item.itemNumber, item]));
  if (classifications.size !== input.fiscalItems.length || classifications.size !== proposal.items.length ||
      new Set(proposal.items.map(item => item.itemNumber)).size !== proposal.items.length ||
      proposal.items.some(item => !classifications.has(item.itemNumber))) {
    return NextResponse.json({ error: "Las claves fiscales deben corresponder exactamente a las partidas de la propuesta" }, { status: 422 });
  }

  try {
    if (currency === "USD" && input.exchangeRateReference) {
      const current = await getOfficialInvoiceExchangeRate();
      if (JSON.stringify(current) !== JSON.stringify(input.exchangeRateReference) || current.rate !== input.exchangeRate)
        return NextResponse.json({ error: "El tipo de cambio o la fecha cambió. Consulta de nuevo antes de preparar la factura." }, { status: 409 });
      input.exchangeRateReference = current;
    }
    const versions = [...new Set(input.fiscalItems.map(item => item.catalogVersion))];
    if (versions.length > 1) return NextResponse.json({ error: "Las partidas deben usar la misma versión del catálogo SAT" }, { status: 409 });
    const validation = await validateSatClassifications(input.fiscalItems.map(({ itemNumber, satProductCode, unitCode }) => ({ itemNumber, satProductCode, unitCode })), versions[0]);
    if (!validation.valid) return NextResponse.json({ error: validation.error ?? "Revisa las claves SAT: alguna no existe o no está vigente" }, { status: validation.error ? 409 : 422 });
    for (const item of input.fiscalItems) {
      if (!tenant.userId || !await verifyClassification({ tenantId: tenant.id, actorUserId: tenant.userId,
        proposalId, itemNumber: item.itemNumber, fingerprint: input.itemsFingerprint, eventId: item.classificationEventId,
        satProductCode: item.satProductCode, unitCode: item.unitCode, catalogVersion: item.catalogVersion })) {
        return NextResponse.json({ error: "La clasificación no corresponde a esta revisión. Revisa y confirma otra vez" }, { status: 409 });
      }
    }
    const documentNotes = [paymentNote, input.notes].filter(Boolean).join("\n\n") || `Propuesta ${proposal.proposalId}`;
    const draft = await createBillingDraft({
      currency,
      ...(currency === "USD" ? { exchangeRate: input.exchangeRate } : {}),
      commercialOrigin: isCommercialOriginEnabled(tenant.id)
        ? { cotiza_tenant_id: tenant.id, proposal_id: proposal.proposalId,
            revision_fingerprint: invoiceBasisFingerprint(proposal) } : undefined,
      customerName: input.customerName,
      customerRegimen: input.customerRegimen,
      customerRfc: input.customerRfc,
      customerUseCfdi: input.customerUseCfdi,
      customerZip: input.customerZip,
      emitterName,
      emitterRegimen,
      emitterRfc,
      items: proposal.items.map((item) => ({
        sku: item.sku,
        description: item.description,
        quantity: item.quantity,
        satProductCode: classifications.get(item.itemNumber)!.satProductCode,
        unitCode: classifications.get(item.itemNumber)!.unitCode,
        taxRate: 0.16,
        unitPrice: item.priceUnit,
      })),
      notes: documentNotes,
      paymentForm: input.paymentForm,
      paymentMethod: input.paymentMethod,
      placeOfIssue,
    });

    const saved = await saveProposalInvoiceDraftByTenant(tenant.id, proposalId, draft.id, invoice.draftId, {
      actorUserId: tenant.userId!, input, documentNotes, emitter: { rfc: emitterRfc, name: emitterName, regimen: emitterRegimen, zip: placeOfIssue },
      missingFields: draft.missingFields ?? [],
    });
    if (!saved) {
      // El timbrado pudo iniciar mientras se creaba el borrador remoto.
      // Dejar el borrador remoto sin vincular, nunca sobrescribir el CFDI.
      return NextResponse.json(
        { error: "La factura cambio de estado mientras se generaba la prefactura. Actualiza la pagina." },
        { status: 409 },
      );
    }

    if (input.saveToClient) {
      const clientFiscalData = await getClientFiscalDataForProposalByTenant(tenant.id, proposalId);
      if (clientFiscalData) {
        await updateClientForTenant(clientFiscalData.clientId, tenant.id, {
          cfdiUse: input.customerUseCfdi,
          fiscalRegime: input.customerRegimen,
          rfc: input.customerRfc,
          zipCode: input.customerZip,
        }).catch(() => null);
      }
    }

    let deliveryBinding;
    try { deliveryBinding = await confirmSavedCommercialOrigin(tenant.id, proposalId, draft.id); }
    catch { deliveryBinding = { state: 'pending' as const,
      message: 'La prefactura quedó guardada. Su confirmación documental sigue pendiente.' }; }
    return NextResponse.json({ draft, deliveryBinding }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Error desconocido al generar la prefactura";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
