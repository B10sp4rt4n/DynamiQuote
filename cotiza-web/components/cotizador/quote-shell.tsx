"use client";

import { DocumentCommercialFlow } from "@/components/commercial/document-commercial-flow";
import { CommercialFlow } from "@/components/commercial/commercial-flow";
import Link from "next/link";
import { QuoteOpportunityPanel } from "./quote-opportunity-panel";
import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import {
  QuoteLineEditor,
  type QuoteVersionSaved,
} from "@/components/cotizador/quote-line-editor";
import type { QuoteGroupSummary } from "@/lib/db/quotes";
import {
  normalizeQuotePanelState,
  normalizeQuoteSort,
  resolveSelectedQuoteId,
  type QuoteSort,
} from "@/lib/domain/quote-list-state";

type QuoteShellProps = {
  initialOpportunity?: { opportunityId: string; clientId: string; company: string; title: string };
  playbookFieldEnabled?: boolean;
  guidedQuotingEnabled?: boolean;
  threatDownImportEnabled?: boolean;
  commercialEvidenceEnabled?: boolean;
  items: QuoteGroupSummary[];
  requestedQuote?: QuoteGroupSummary | null;
  tenantName: string;
};

function formatCurrency(value: number | null, currency?: "USD" | "MXN"): string {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: currency ?? "MXN",
    ...(currency ? { currencyDisplay: "code" as const } : {}),
    maximumFractionDigits: 0,
  }).format(value ?? 0);
}

const QUOTE_STATUS_LABELS: Record<string, string> = {
  archived: "Archivada",
  closed: "Cerrada",
  draft: "Borrador",
  rejected: "Rechazada",
  sent: "Enviada",
};

const QUOTE_STATUS_COLORS: Record<string, string> = {
  closed: "bg-emerald-100 text-emerald-800",
  draft: "bg-zinc-100 text-zinc-700",
  rejected: "bg-rose-100 text-rose-800",
  sent: "bg-sky-100 text-sky-800",
};

function QuoteStatusBadge({ status }: { status: string }) {
  const label = QUOTE_STATUS_LABELS[status] ?? status;
  const colorClass = QUOTE_STATUS_COLORS[status] ?? "bg-zinc-100 text-zinc-700";

  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${colorClass}`}>
      {label}
    </span>
  );
}

function sortQuotes(items: QuoteGroupSummary[]): QuoteGroupSummary[] {
  return [...items].sort((a, b) => {
    const aTime = a.createdAt ? Date.parse(a.createdAt) : 0;
    const bTime = b.createdAt ? Date.parse(b.createdAt) : 0;

    return bTime - aTime;
  });
}

export function QuoteShell({
  initialOpportunity,
  playbookFieldEnabled = false,
  guidedQuotingEnabled = false,
  threatDownImportEnabled = false,
  commercialEvidenceEnabled = false,
  items,
  requestedQuote = null,
  tenantName,
}: QuoteShellProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [quoteItems, setQuoteItems] = useState<QuoteGroupSummary[]>(() => sortQuotes(items));
  const [editorReload, setEditorReload] = useState(0);
  const editorRef = useRef<HTMLDivElement>(null);
  const pendingEditorFocus = useRef(false);
  const [creationOpen, setCreationOpen] = useState(() => Boolean(initialOpportunity) || (!requestedQuote && !searchParams.get('quoteId')));
  const [activeQuoteId, setActiveQuoteId] = useState<string | null>(() => initialOpportunity ? null
    : requestedQuote?.quoteId ?? (searchParams.get('quoteId') ? resolveSelectedQuoteId(items, searchParams.get('quoteId')) : null));
  const [selectedVersion, setSelectedVersion] = useState<QuoteGroupSummary | null>(null);
  // The list stays one row per group; the editor also accepts the exact version
  // selected in history or resolved by the server from the URL.
  const editorQuotes = useMemo(() => {
    const byId = new Map(quoteItems.map((quote) => [quote.quoteId, quote]));
    for (const quote of [selectedVersion, requestedQuote]) {
      if (quote && !byId.has(quote.quoteId)) byId.set(quote.quoteId, quote);
    }
    return [...byId.values()];
  }, [quoteItems, selectedVersion, requestedQuote]);
  const activeQuoteGroupId = editorQuotes.find((quote) => quote.quoteId === activeQuoteId)?.quoteGroupId;

  function openCreation() {
    // Removing quoteId refreshes the server props. Retain a historical version
    // before requestedQuote disappears so returning cannot select the latest.
    const current = editorQuotes.find(quote => quote.quoteId === activeQuoteId);
    if (current) setSelectedVersion(current);
    setCreationOpen(true);
  }

  function handleSelectedQuoteChange(quoteId: string, quote?: QuoteGroupSummary) {
    setCreationOpen(false);
    if (quote) setSelectedVersion(quote);
    setActiveQuoteId(quoteId);
  }
  function openQuoteEditor(quoteId: string) {
    if (!creationOpen && activeQuoteId === quoteId) {
      editorRef.current?.focus({ preventScroll: true });
      editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    } else {
      pendingEditorFocus.current = true;
      handleSelectedQuoteChange(quoteId);
    }
  }
  useEffect(() => {
    if (creationOpen || !pendingEditorFocus.current) return;
    pendingEditorFocus.current = false;
    editorRef.current?.focus({ preventScroll: true });
    editorRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [activeQuoteId, creationOpen]);
  const lastHandledQuoteIdFromQueryRef = useRef<string | null>(null);
  const [isQuotesPanelOpen, setIsQuotesPanelOpen] = useState(() => normalizeQuotePanelState(searchParams.get("panel")));
  const [quoteSearch, setQuoteSearch] = useState(() => searchParams.get("q") ?? "");
  const [showArchived, setShowArchived] = useState(false);
  const [quoteSort, setQuoteSort] = useState<QuoteSort>(() => normalizeQuoteSort(searchParams.get("sort")));
  const [clientName, setClientName] = useState(initialOpportunity?.company ?? "");
  const [selectedClientId, setSelectedClientId] = useState<string | null>(initialOpportunity?.clientId ?? null);
  const [clientSearch, setClientSearch] = useState(initialOpportunity?.company ?? "");
  const [clientOptions, setClientOptions] = useState<{ clientId: string; company: string; contactName: string | null }[]>([]);
  const [showClientDropdown, setShowClientDropdown] = useState(false);
  const [proposalName, setProposalName] = useState(initialOpportunity?.title ?? "");
  const [opportunityMode, setOpportunityMode] = useState<"new" | "existing">(initialOpportunity ? "existing" : "new");
  const [opportunityId, setOpportunityId] = useState(initialOpportunity?.opportunityId ?? "");
  const [opportunityOptions, setOpportunityOptions] = useState<{ opportunityId: string; opportunityNumber: string; title: string }[]>([]);
  const [opportunityLoading, setOpportunityLoading] = useState(false);
  const [opportunityError, setOpportunityError] = useState<string | null>(null);
  const createRequestRef = useRef<{ fingerprint: string; id: string } | null>(null);
  const creatingRef = useRef(false);
  const [editorMode, setEditorMode] = useState<"basic" | "sections">("basic");
  const [playbookName, setPlaybookName] = useState("General");
  const [createState, setCreateState] = useState<"idle" | "saving" | "error">("idle");
  const [createMessage, setCreateMessage] = useState<string | null>(null);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importStatus, setImportStatus] = useState<"idle" | "uploading" | "success" | "error">("idle");
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const importFileRef = useRef<HTMLInputElement>(null);
  const importOperationRef = useRef<{ quoteId: string; id: string } | null>(null);
  const clientSearchTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clientDropdownRef = useRef<HTMLDivElement>(null);
  const [deletingQuoteId, setDeletingQuoteId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  async function handleDeleteQuote(item: QuoteGroupSummary) {
    if (
      !confirm(
        `¿Borrar la cotización de "${item.clientName}" (${item.quoteGroupId})? Se borran todas sus versiones. Esta acción no se puede deshacer.`,
      )
    ) {
      return;
    }

    setDeletingQuoteId(item.quoteId);
    setDeleteError(null);

    try {
      const response = await fetch(`/api/quotes/${item.quoteId}`, { method: "DELETE" });
      const data = (await response.json()) as { error?: string; ok?: boolean };

      if (!response.ok || !data.ok) {
        throw new Error(data.error ?? "No se pudo borrar la cotización");
      }

      setQuoteItems((prev) => prev.filter((quote) => quote.quoteGroupId !== item.quoteGroupId));
      if (activeQuoteGroupId === item.quoteGroupId) {
        setSelectedVersion(null);
        setActiveQuoteId(null);
        router.refresh();
      }
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : "Error desconocido");
    } finally {
      setDeletingQuoteId(null);
    }
  }

  const filteredQuoteItems = useMemo(() => {
    const normalizedSearch = quoteSearch.trim().toLowerCase();
    const searchedItems = quoteItems.filter((item) => {
      if (!showArchived && item.status === "archived") return false;
      if (normalizedSearch.length === 0) {
        return true;
      }

      return [item.clientName, item.proposalName, item.quoteGroupId].some((field) =>
        field.toLowerCase().includes(normalizedSearch),
      );
    });

    return [...searchedItems].sort((left, right) => {
      if (quoteSort === "date_asc" || quoteSort === "date_desc") {
        const leftTime = left.createdAt ? Date.parse(left.createdAt) : 0;
        const rightTime = right.createdAt ? Date.parse(right.createdAt) : 0;

        return quoteSort === "date_asc" ? leftTime - rightTime : rightTime - leftTime;
      }

      if (quoteSort === "client_asc") {
        return left.clientName.localeCompare(right.clientName, "es");
      }

      const currencyOrder = (left.currency ?? "MXN").localeCompare(right.currency ?? "MXN");
      return currencyOrder || (right.totalRevenue ?? 0) - (left.totalRevenue ?? 0);
    });
  }, [quoteItems, quoteSearch, quoteSort, showArchived]);

  // Sincroniza la lista cuando el servidor devuelve datos frescos (ej. post-importación Excel)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQuoteItems(sortQuotes(items));
  }, [items]);

  // Limpia el mensaje de importación exitosa después de 4 segundos
  useEffect(() => {
    if (importStatus !== "success") return;
    const timer = setTimeout(() => {
      setImportStatus("idle");
      setImportMessage(null);
    }, 4000);
    return () => clearTimeout(timer);
  }, [importStatus]);

  useEffect(() => {
    const nextQuoteId = searchParams.get("quoteId");

    if (lastHandledQuoteIdFromQueryRef.current === nextQuoteId) {
      return;
    }

    lastHandledQuoteIdFromQueryRef.current = nextQuoteId;
    if (!nextQuoteId) return;
    const validQuoteId = resolveSelectedQuoteId(nextQuoteId ? editorQuotes : editorQuotes.filter(quote => quote.status !== "archived"), nextQuoteId);

    // Synchronize the workspace with an explicit navigation to a quote URL.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCreationOpen(false);
    setActiveQuoteId((current) => (current === validQuoteId ? current : validQuoteId));
  }, [editorQuotes, searchParams]);

  useEffect(() => {
    const nextSearch = searchParams.get("q") ?? "";
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQuoteSearch((current) => (current === nextSearch ? current : nextSearch));
  }, [searchParams]);

  useEffect(() => {
    const panelFromQuery = searchParams.get("panel");
    const nextPanelOpen = normalizeQuotePanelState(panelFromQuery);

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsQuotesPanelOpen((current) => (current === nextPanelOpen ? current : nextPanelOpen));
  }, [searchParams]);

  useEffect(() => {
    const sortFromQuery = searchParams.get("sort") ?? "date_desc";
    const nextSort = normalizeQuoteSort(sortFromQuery);

    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQuoteSort((current) => (current === nextSort ? current : nextSort));
  }, [searchParams]);

  useEffect(() => {
    const currentQuoteId = searchParams.get("quoteId");
    const selectedQuoteId = creationOpen ? null : activeQuoteId;

    if ((selectedQuoteId ?? null) === (currentQuoteId ?? null)) {
      return;
    }

    const nextParams = new URLSearchParams(searchParams.toString());

    if (selectedQuoteId) {
      nextParams.set("quoteId", selectedQuoteId);
    } else {
      nextParams.delete("quoteId");
    }

    const nextQuery = nextParams.toString();
    router.replace(nextQuery.length > 0 ? `${pathname}?${nextQuery}` : pathname, { scroll: false });
  }, [activeQuoteId, creationOpen, pathname, router, searchParams]);

  useEffect(() => {
    const currentSearch = searchParams.get("q") ?? "";
    const expectedSearch = quoteSearch.trim();

    if (currentSearch === expectedSearch) {
      return;
    }

    const nextParams = new URLSearchParams(searchParams.toString());

    if (expectedSearch.length > 0) {
      nextParams.set("q", expectedSearch);
    } else {
      nextParams.delete("q");
    }

    const nextQuery = nextParams.toString();
    router.replace(nextQuery.length > 0 ? `${pathname}?${nextQuery}` : pathname, { scroll: false });
  }, [pathname, quoteSearch, router, searchParams]);

  useEffect(() => {
    const currentPanel = searchParams.get("panel") ?? "closed";
    const expectedPanel = isQuotesPanelOpen ? "open" : "closed";

    if (currentPanel === expectedPanel) {
      return;
    }

    const nextParams = new URLSearchParams(searchParams.toString());

    if (isQuotesPanelOpen) {
      nextParams.set("panel", "open");
    } else {
      nextParams.delete("panel");
    }

    const nextQuery = nextParams.toString();
    router.replace(nextQuery.length > 0 ? `${pathname}?${nextQuery}` : pathname, { scroll: false });
  }, [isQuotesPanelOpen, pathname, router, searchParams]);

  useEffect(() => {
    const currentSort = searchParams.get("sort") ?? "date_desc";

    if (currentSort === quoteSort) {
      return;
    }

    const nextParams = new URLSearchParams(searchParams.toString());

    if (quoteSort === "date_desc") {
      nextParams.delete("sort");
    } else {
      nextParams.set("sort", quoteSort);
    }

    const nextQuery = nextParams.toString();
    router.replace(nextQuery.length > 0 ? `${pathname}?${nextQuery}` : pathname, { scroll: false });
  }, [pathname, quoteSort, router, searchParams]);

  useEffect(() => {
    if (creationOpen || (initialOpportunity && !activeQuoteId)) return;
    if (editorQuotes.length === 0) {
      if (activeQuoteId !== null) {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setActiveQuoteId(null);
      }
      return;
    }

    const selectedExists = activeQuoteId ? editorQuotes.some((item) => item.quoteId === activeQuoteId) : false;

    if (!selectedExists) {
      // Solo corrige cuando la cotización ya no existe en el dataset completo.
      // No debe depender del filtro de búsqueda, para no "rebotar" la selección.
      setActiveQuoteId(editorQuotes[0].quoteId);
    }
  }, [activeQuoteId, creationOpen, editorQuotes, initialOpportunity]);

  // Buscar clientes con debounce al escribir en el campo de cliente
  useEffect(() => {
    if (clientSearchTimeout.current) {
      clearTimeout(clientSearchTimeout.current);
    }

    const trimmed = clientSearch.trim();

    if (trimmed.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setClientOptions([]);
      setShowClientDropdown(false);
      return;
    }

    clientSearchTimeout.current = setTimeout(() => {
      void (async () => {
        try {
          const res = await fetch(`/api/clients?search=${encodeURIComponent(trimmed)}`);
          if (!res.ok) return;
          const data = (await res.json()) as { clients: { clientId: string; company: string; contactName: string | null }[] };
          setClientOptions(data.clients.slice(0, 8));
          setShowClientDropdown(true);
        } catch {
          // silencioso
        }
      })();
    }, 250);

    return () => {
      if (clientSearchTimeout.current) {
        clearTimeout(clientSearchTimeout.current);
      }
    };
  }, [clientSearch]);

  // Cerrar dropdown de clientes al hacer clic fuera
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (clientDropdownRef.current && !clientDropdownRef.current.contains(event.target as Node)) {
        setShowClientDropdown(false);
      }
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (opportunityMode !== "existing" || !selectedClientId) return;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(`/api/opportunities?clientId=${encodeURIComponent(selectedClientId)}`, { signal: controller.signal });
        if (!response.ok) throw new Error("No se pudieron consultar las oportunidades. Cambia a nueva o vuelve a seleccionar la cuenta.");
        const data = await response.json() as { opportunities: typeof opportunityOptions };
        if (!controller.signal.aborted) setOpportunityOptions(data.opportunities);
      } catch (error) {
        if (!controller.signal.aborted) setOpportunityError(error instanceof Error ? error.message : "No disponible");
      } finally { if (!controller.signal.aborted) setOpportunityLoading(false); }
    })();
    return () => controller.abort();
  }, [opportunityMode, selectedClientId]);
  function resetOpportunitySelection(clientSelected: boolean) {
    setOpportunityId(""); setOpportunityOptions([]); setOpportunityError(null);
    setOpportunityLoading(clientSelected && opportunityMode === "existing");
  }

  function handleSelectClient(option: { clientId: string; company: string; contactName: string | null }) {
    if (option.clientId !== selectedClientId) resetOpportunitySelection(true);
    setSelectedClientId(option.clientId);
    setClientName(option.company);
    setClientSearch(option.company);
    setShowClientDropdown(false);
  }

  function handleClearClient() {
    resetOpportunitySelection(false);
    setSelectedClientId(null);
    setClientSearch("");
    setClientName("");
    setClientOptions([]);
    setShowClientDropdown(false);
  }

  function handleClientSearchChange(value: string) {
    resetOpportunitySelection(false);
    setClientSearch(value);
    setClientName(value);
    // Si el usuario edita manualmente, desvincula el cliente seleccionado
    if (selectedClientId) {
      setSelectedClientId(null);
    }
  }

  function handleQuoteVersionSaved(savedQuote: QuoteVersionSaved) {
    setSelectedVersion(savedQuote);
    setQuoteItems((current) => {
      const updatedItem: QuoteGroupSummary = {
        avgMargin: savedQuote.avgMargin,
        clientName: savedQuote.clientName,
        createdAt: savedQuote.createdAt,
        playbookName: savedQuote.playbookName,
        proposalName: savedQuote.proposalName,
        quoteGroupId: savedQuote.quoteGroupId,
        quoteId: savedQuote.quoteId,
        status: savedQuote.status,
        totalRevenue: savedQuote.totalRevenue,
        ...(savedQuote.currency ? { currency: savedQuote.currency } : {}),
        version: savedQuote.version,
        versionCount: savedQuote.versionCount,
      };

      const latest = current.find((item) => item.quoteGroupId === savedQuote.quoteGroupId);
      if (latest && latest.version > savedQuote.version) {
        return current.map((item) => item === latest ? { ...item, versionCount: savedQuote.versionCount } : item);
      }

      const withoutGroup = current.filter((item) => item.quoteGroupId !== savedQuote.quoteGroupId);

      return sortQuotes([updatedItem, ...withoutGroup]);
    });

    setActiveQuoteId(savedQuote.quoteId);
  }

  async function handleCreateQuote() {
    if (creatingRef.current) return;
    creatingRef.current = true;
    setCreateState("saving");
    setCreateMessage(null);

    try {
      const payload = { clientId: selectedClientId ?? null, clientName, proposalName, editorMode,
        ...(playbookFieldEnabled ? { playbookName } : {}),
        opportunityMode, ...(opportunityMode === "existing" ? { opportunityId } : {}) };
      const fingerprint = JSON.stringify(payload);
      if (createRequestRef.current?.fingerprint !== fingerprint) createRequestRef.current = { fingerprint, id: crypto.randomUUID() };
      const response = await fetch("/api/quotes", {
        body: JSON.stringify({ ...payload, creationId: createRequestRef.current.id }),
        headers: {
          "Content-Type": "application/json",
        },
        method: "POST",
      });

      const data = (await response.json()) as { error?: string; quote?: QuoteGroupSummary };

      if (!response.ok || !data.quote) {
        throw new Error(data.error ?? "No fue posible crear la cotizacion");
      }

      setQuoteItems((current) => sortQuotes([data.quote!, ...current]));
      setCreationOpen(false);
      setActiveQuoteId(data.quote.quoteId);
      setClientName("");
      setSelectedClientId(null);
      setClientSearch("");
      setClientOptions([]);
      setProposalName("");
      setPlaybookName("General");
      setOpportunityMode("new"); resetOpportunitySelection(false);
      createRequestRef.current = null;
      setCreateState("idle");
      setCreateMessage(opportunityMode === "new"
        ? `Cotización ${data.quote.quoteGroupId} y nueva oportunidad creadas. Puedes completar sus datos después.`
        : `Cotización ${data.quote.quoteGroupId} vinculada a la oportunidad existente.`);
    } catch (error) {
      setCreateState("error");
      setCreateMessage(error instanceof Error ? error.message : "Error interno");
    } finally { creatingRef.current = false; }
  }

  // Importa partidas desde un Excel y las carga en la cotización activa,
  // reemplazando las líneas existentes. Después recarga la página para
  // que el editor refleje las partidas importadas.
  async function handleImportExcel() {
    if (!activeQuoteId || !importFile) {
      return;
    }

    setImportStatus("uploading");
    setImportMessage(null);

    const formData = new FormData();
    formData.append("file", importFile);
    if (importOperationRef.current?.quoteId !== activeQuoteId) {
      importOperationRef.current = { quoteId: activeQuoteId, id: crypto.randomUUID() };
    }
    formData.append("operationId", importOperationRef.current.id);

    try {
      const response = await fetch(`/api/quotes/${activeQuoteId}/import`, {
        body: formData,
        method: "POST",
      });

      const data = (await response.json()) as {
        error?: string;
        importedCount?: number;
        version?: number; versionCount?: number; versionCreated?: boolean;
        quoteId?: string | null;
        skipped?: { reason: string; row: number }[];
        skippedCount?: number;
      };

      if (!response.ok) {
        throw new Error(data.error ?? "No fue posible importar el archivo");
      }

      setEditorReload(value => value + 1);
      setImportStatus("success");
      let skippedNote = "";
      if (data.skippedCount && data.skippedCount > 0) {
        const reasonCounts = new Map<string, number>();
        for (const item of data.skipped ?? []) {
          reasonCounts.set(item.reason, (reasonCounts.get(item.reason) ?? 0) + 1);
        }
        const reasonSummary = Array.from(reasonCounts.entries())
          .map(([reason, count]) => `${count} por ${reason.toLowerCase()}`)
          .join("; ");
        skippedNote = ` ${data.skippedCount} fila${data.skippedCount > 1 ? "s" : ""} se omitieron (${reasonSummary}).`;
      }
      setImportMessage(`Se importaron ${data.importedCount ?? 0} partidas.${skippedNote}`);
      setImportFile(null);

      // Actualización optimista: muestra la nueva versión en la lista sin esperar al servidor
      const currentEntry = editorQuotes.find((q) => q.quoteId === activeQuoteId);
      if (data.quoteId && currentEntry) {
        const optimisticEntry: QuoteGroupSummary = {
          avgMargin: currentEntry.avgMargin,
          clientName: currentEntry.clientName,
          createdAt: new Date().toISOString(),
          playbookName: currentEntry.playbookName,
          proposalName: currentEntry.proposalName,
          quoteGroupId: currentEntry.quoteGroupId,
          quoteId: data.quoteId,
          status: "draft",
          totalRevenue: null,
          version: data.version ?? (data.quoteId === activeQuoteId ? currentEntry.version : currentEntry.version + 1),
          versionCount: data.versionCount ?? currentEntry.versionCount + (data.quoteId === activeQuoteId ? 0 : 1),
        };
        setQuoteItems((prev) =>
          sortQuotes([optimisticEntry, ...prev.filter((q) => q.quoteGroupId !== optimisticEntry.quoteGroupId)]),
        );
        setActiveQuoteId(data.quoteId);
      }

      // Actualizar URL con el nuevo quoteId (también dispara re-render del servidor
      // para que los totales y márgenes se actualicen con los datos reales)
      if (data.quoteId) {
        const params = new URLSearchParams(searchParams.toString());
        params.set("quoteId", data.quoteId);
        router.push(`${pathname}?${params.toString()}`);
        router.refresh();
      } else {
        router.refresh();
      }
    } catch (error) {
      setImportStatus("error");
      setImportMessage(error instanceof Error ? error.message : "Error interno");
    }
  }


  return (
    <section className="min-w-0 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="flex flex-col gap-2 border-b border-zinc-200 pb-4">
        <h1 className="text-2xl font-semibold text-zinc-900">Cotizaciones de {tenantName}</h1>
        {!creationOpen ? <button type="button" className="self-start rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white" onClick={openCreation}>Nueva cotización</button>
          : activeQuoteId ? <button type="button" className="self-start rounded-lg border border-zinc-300 px-4 py-2 text-sm" onClick={() => setCreationOpen(false)}>Volver a cotización seleccionada</button> : null}
        {!creationOpen && createMessage ? <p role="status" className="text-sm text-emerald-700">{createMessage}</p> : null}
      </div>
      <div hidden={!creationOpen} aria-label="Alta de nueva cotización" className="mt-6 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
        <div className="flex flex-col gap-2">
          <CommercialFlow current={2} context={initialOpportunity && opportunityMode === 'existing' && opportunityId === initialOpportunity.opportunityId && selectedClientId === initialOpportunity.clientId ? {opportunityId:initialOpportunity.opportunityId,title:initialOpportunity.title} : undefined} next="Crea la cotización para continuar con sus partidas." />
          <h2 className="text-lg font-semibold text-zinc-900">Nueva cotización</h2>
          <p className="text-sm text-zinc-600">
            Crea la cotizacion base y despues edita lineas o genera su propuesta formal.
          </p>
        </div>
        <div className={`mt-4 grid gap-3 md:grid-cols-2 ${playbookFieldEnabled ? "xl:grid-cols-3" : ""}`}>
          {/* Selector de cliente con búsqueda */}
          <div className="relative" ref={clientDropdownRef}>
            <div className="flex items-center gap-1">
              <input
                aria-label="Cuenta de la cotización"
                disabled={createState === "saving"}
                autoComplete="off"
                className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
                onChange={(event) => handleClientSearchChange(event.target.value)}
                onFocus={() => {
                  if (clientSearch.trim().length > 0 && clientOptions.length > 0) {
                    setShowClientDropdown(true);
                  }
                }}
                placeholder="Cuenta (buscar o escribir)"
                value={clientSearch}
              />
              {selectedClientId ? (
                <button
                  className="shrink-0 rounded px-1 text-xs text-zinc-400 hover:text-zinc-700"
                  onClick={handleClearClient}
                  title="Quitar cuenta seleccionada"
                  type="button"
                >
                  ✕
                </button>
              ) : null}
            </div>
            {selectedClientId ? (
              <p className="mt-0.5 text-xs text-emerald-600">Cuenta vinculada al catálogo</p>
            ) : null}
            {showClientDropdown && clientOptions.length > 0 ? (
              <ul className="absolute z-30 mt-1 max-h-52 w-full overflow-auto rounded-lg border border-zinc-200 bg-white shadow-lg">
                {clientOptions.map((option) => (
                  <li key={option.clientId}>
                    <button
                      className="w-full px-3 py-2 text-left text-sm text-zinc-900 hover:bg-zinc-50"
                      onMouseDown={() => handleSelectClient(option)}
                      type="button"
                    >
                      <span className="font-medium">{option.company}</span>
                      {option.contactName ? (
                        <span className="ml-2 text-xs text-zinc-500">{option.contactName}</span>
                      ) : null}
                    </button>
                  </li>
                ))}
                <li className="border-t border-zinc-100 px-3 py-2">
                  <a className="text-xs text-zinc-400 hover:text-zinc-700" href="/configuracion/clientes" rel="noreferrer" target="_blank">
                    + Gestionar cuentas
                  </a>
                </li>
              </ul>
            ) : null}
          </div>
          <label className="grid gap-1 text-sm font-medium text-zinc-900">Nombre de la cotización
          <input
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
            onChange={(event) => setProposalName(event.target.value)}
            aria-label="Nombre de la cotización"
            disabled={createState === "saving"}
            placeholder="Ej. Renovación ThreatDown 2027 · 2 años"
            maxLength={200}
            value={proposalName}
          />
          <span className="text-sm font-normal text-zinc-600">Aparece en esta oportunidad y será el asunto inicial al crear su propuesta.</span>
          </label>
          {playbookFieldEnabled ? <label className="grid gap-1 text-sm font-medium text-zinc-900">Guía comercial (opcional)
            <input
              className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
              onChange={(event) => setPlaybookName(event.target.value)}
              disabled={createState === "saving"}
              maxLength={120}
              placeholder="Ej. Renovación"
              value={playbookName}
            />
            <span className="text-xs font-normal text-zinc-600">Etiqueta comercial; no modifica precios ni aprobaciones.</span>
          </label> : null}
        </div>
        <fieldset className="mt-4 rounded-lg border border-zinc-300 p-4" disabled={createState === "saving"}>
          <legend className="px-1 text-sm font-semibold">¿Cómo quieres preparar tu cotización?</legend>
          <div className="flex flex-wrap gap-3">
            {(["basic", "sections"] as const).map(mode => <label key={mode} className={`flex cursor-pointer items-start gap-2 rounded-lg border p-3 ${editorMode === mode ? "border-indigo-600 bg-indigo-50" : "border-zinc-300 bg-white"}`}>
              <input type="radio" name="editor-mode" value={mode} checked={editorMode === mode} onChange={() => setEditorMode(mode)} />
              <span><span className="block font-semibold">{mode === "basic" ? "Básica" : "Por secciones"}</span><span className="text-sm text-zinc-600">{mode === "basic" ? "Una lista continua de partidas." : "Agrupa por alcance, ubicación o componente de la solución."}</span></span>
            </label>)}
          </div>
        </fieldset>
        <fieldset className="mt-4 min-w-0 space-y-3 rounded-lg border border-zinc-300 bg-white p-4 text-zinc-900" disabled={createState === "saving"}>
          <legend className="px-1 text-sm font-semibold">¿A qué oportunidad corresponde?</legend>
          <div className="flex flex-wrap gap-4">{([{ value: "new", label: "Nueva oportunidad" }, { value: "existing", label: "Oportunidad existente" }] as const).map(option =>
            <label key={option.value} className="flex items-center gap-2 text-sm"><input type="radio" name="opportunity-mode" value={option.value}
              checked={opportunityMode === option.value} onChange={() => { setOpportunityMode(option.value); setOpportunityId(""); setOpportunityOptions([]); setOpportunityError(null); setOpportunityLoading(option.value === "existing" && Boolean(selectedClientId)); }} />{option.label}</label>)}</div>
          {opportunityMode === "new" ? <p className="text-sm text-zinc-700">Se creará al guardar esta cotización. No necesitas llenar el alta ahora: quedará un aviso para completar nombre, necesidad y origen después.</p> :
            !selectedClientId ? <p className="text-sm text-zinc-700">Selecciona una cuenta del catálogo para ver sus oportunidades abiertas.</p> :
            <label className="grid min-w-0 gap-1 text-sm font-medium">Oportunidad abierta<select className="w-full min-w-0 max-w-full rounded-lg border border-zinc-400 bg-white px-3 py-2 text-zinc-900" value={opportunityId} disabled={opportunityLoading}
              onChange={event => setOpportunityId(event.target.value)}><option value="">{opportunityLoading ? "Consultando…" : "Seleccionar oportunidad"}</option>
              {opportunityOptions.map(option => <option key={option.opportunityId} value={option.opportunityId}>{option.opportunityNumber} · {option.title}</option>)}</select>
              {!opportunityLoading && !opportunityError && opportunityOptions.length === 0 ? <span>No hay oportunidades abiertas disponibles. Puedes declarar una nueva.</span> : null}</label>}
          {opportunityError ? <p className="text-sm text-rose-700" role="alert">{opportunityError}</p> : null}
        </fieldset>
        <div className="mt-4 flex items-center gap-3">
          <button
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
            disabled={createState === "saving" || clientName.trim().length === 0 || (opportunityMode === "existing" && (!selectedClientId || !opportunityId || opportunityLoading))}
            onClick={() => {
              void handleCreateQuote();
            }}
            type="button"
          >
            {createState === "saving" ? "Creando..." : "Crear cotizacion"}
          </button>
          {createMessage ? (
            <p className={createState === "error" ? "text-sm text-rose-700" : "text-sm text-emerald-700"}>
              {createMessage}
            </p>
          ) : null}
        </div>
      </div>
      {activeQuoteId ? <div hidden={creationOpen} className="mt-6" aria-label="Contexto de la cotización seleccionada">
        <DocumentCommercialFlow key={`flow-${activeQuoteId}`} kind="quote" id={activeQuoteId}/>
        <h2 className="mt-3 text-lg font-semibold text-zinc-900">Cotización seleccionada · {editorQuotes.find(quote => quote.quoteId === activeQuoteId)?.quoteGroupId}</h2>
        <QuoteOpportunityPanel key={activeQuoteId} quoteId={activeQuoteId} />
      </div> : null}
      <div className="mt-6 rounded-xl border border-zinc-200 bg-white">
        <button
          aria-expanded={isQuotesPanelOpen}
          className="flex w-full items-center justify-between px-4 py-3 text-left"
          onClick={() => setIsQuotesPanelOpen((current) => !current)}
          type="button"
        >
          <div>
            <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-zinc-700">
              Cotizaciones guardadas
            </h2>
            <p className="text-xs text-zinc-500">
              {quoteItems.length} registradas {isQuotesPanelOpen ? "(click para ocultar)" : "(click para mostrar)"}
            </p>
          </div>
          <span className="text-xl leading-none text-zinc-700">{isQuotesPanelOpen ? "−" : "+"}</span>
        </button>

        {isQuotesPanelOpen ? (
          <div className="border-t border-zinc-200">
            <div className="border-b border-zinc-200 bg-zinc-50 px-4 py-3">
              <div className="flex flex-col gap-2 md:flex-row md:items-center">
                <input
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900"
                  onChange={(event) => setQuoteSearch(event.target.value)}
                  placeholder="Buscar por cuenta, propuesta o folio"
                  value={quoteSearch}
                />
                <select
                  className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 md:w-56"
                  onChange={(event) => setQuoteSort(event.target.value as QuoteSort)}
                  value={quoteSort}
                >
                  <option value="date_desc">Mas recientes</option>
                  <option value="date_asc">Mas antiguas</option>
                  <option value="client_asc">Cuenta A-Z</option>
                  <option value="revenue_desc">Mayor revenue</option>
                </select>
              </div>
            </div>
            <label className="flex items-center gap-2 px-4 py-2 text-sm text-zinc-900"><input type="checkbox" checked={showArchived} onChange={e => setShowArchived(e.target.checked)} />Mostrar archivadas</label>
            {deleteError ? <p className="mt-2 text-sm font-medium text-rose-700">{deleteError}</p> : null}
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-zinc-200 text-sm">
                <thead className="bg-zinc-50 text-left text-zinc-600">
                  <tr>
                    <th className="px-4 py-3 font-medium">Cuenta</th>
                    <th className="px-4 py-3 font-medium">Nombre de la cotización</th>
                    <th className="px-4 py-3 font-medium">Folio</th>
                    <th className="px-4 py-3 font-medium">Estado</th>
                    <th className="px-4 py-3 font-medium">Versiones</th>
                    <th className="px-4 py-3 font-medium">Total</th>
                    <th className="px-4 py-3 font-medium">Margen</th>
                    <th className="px-4 py-3 font-medium">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 bg-white">
                  {filteredQuoteItems.map((item) => (
                    <tr
                      className={activeQuoteGroupId === item.quoteGroupId ? "bg-emerald-50/60" : "hover:bg-zinc-50"}
                      key={item.quoteId}
                      onClick={() => handleSelectedQuoteChange(item.quoteId)}
                    >
                      <td className="px-4 py-3 text-zinc-900">{item.clientName}</td>
                      <td className="px-4 py-3 text-zinc-600">{item.proposalName}</td>
                      <td className="px-4 py-3 font-mono text-sm font-semibold text-zinc-700">{item.quoteGroupId}</td>
                      <td className="px-4 py-3">
                        <QuoteStatusBadge status={item.status} />
                      </td>
                      <td className="px-4 py-3 text-zinc-600">
                        v{item.version} de {item.versionCount}
                      </td>
                      <td className="px-4 py-3 text-zinc-900">{formatCurrency(item.totalRevenue, item.currency)}</td>
                      <td className="px-4 py-3 text-zinc-600">
                        {item.avgMargin !== null ? `${item.avgMargin.toFixed(1)}%` : "N/D"}
                      </td>
                      <td className="px-4 py-3">
                        <button type="button" aria-label={`Editar cotización ${item.quoteGroupId} v${item.version}`}
                          className="mr-2 rounded-lg border border-blue-300 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-900 hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700"
                          onClick={(event) => { event.stopPropagation(); openQuoteEditor(item.quoteId); }}>
                          {item.status === "archived" ? "Ver cotización" : "Editar cotización"}
                        </button>
                        {item.status.trim().toLowerCase() !== "closed" ? (
                          <button
                            className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 transition hover:bg-rose-100 disabled:opacity-60"
                            disabled={deletingQuoteId === item.quoteId}
                            onClick={(event) => {
                              event.stopPropagation();
                              void handleDeleteQuote(item);
                            }}
                            type="button"
                          >
                            {deletingQuoteId === item.quoteId ? "Borrando..." : "Borrar"}
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                  {quoteItems.length === 0 ? (
                    <tr>
                      <td className="px-4 py-6 text-center text-zinc-500" colSpan={8}>
                        Aun no hay cotizaciones para este tenant.
                      </td>
                    </tr>
                  ) : null}
                  {quoteItems.length > 0 && filteredQuoteItems.length === 0 ? (
                    <tr>
                      <td className="px-4 py-6 text-center text-zinc-500" colSpan={8}>
                        No hay resultados para esa busqueda.
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>
        ) : null}
      </div>
      <div ref={editorRef} tabIndex={-1} hidden={creationOpen} aria-label="Partidas de la cotización seleccionada" className="scroll-mt-6 outline-none">
      {editorQuotes.length > 0 && activeQuoteId ? (
        <QuoteLineEditor
        key={editorReload}
          threatDownImportEnabled={threatDownImportEnabled}
          commercialEvidenceEnabled={commercialEvidenceEnabled}
          forcedSelectedQuoteId={activeQuoteId}
          guidedQuotingEnabled={guidedQuotingEnabled}
          onSelectedQuoteChange={handleSelectedQuoteChange}
          onQuoteVersionSaved={handleQuoteVersionSaved}
          onQuoteNameSaved={(id, name) => {
            setQuoteItems(current => current.map(quote => quote.quoteId === id ? { ...quote, proposalName: name } : quote));
            setSelectedVersion(current => current?.quoteId === id ? { ...current, proposalName: name } : current);
          }}
          quotes={editorQuotes}
        />
      ) : null}
      {activeQuoteId ? (
        <div className="mt-4 rounded-lg border border-dashed border-zinc-300 bg-white p-4">
          <p className="text-xs uppercase tracking-[0.18em] text-zinc-500">Importar partidas desde Excel</p>
          <p className="mt-1 text-xs text-zinc-500">
            Crea una nueva versión en borrador con las partidas del archivo; conserva la versión anterior. Usa la{" "}
            <Link className="text-zinc-700 underline hover:text-zinc-900" href="/api/quotes/import-template">
              plantilla descargable
            </Link>{" "}
            para asegurar el formato correcto.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <input
              ref={importFileRef}
              accept=".xlsx"
              className="hidden"
              onChange={(event) => {
                setImportFile(event.target.files?.[0] ?? null);
                importOperationRef.current = null;
                setImportStatus("idle");
                setImportMessage(null);
              }}
              type="file"
            />
            <Link
              className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100"
              href="/api/quotes/import-template"
            >
              Descargar plantilla
            </Link>
            <button
              className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-100"
              onClick={() => { importFileRef.current?.click(); }}
              type="button"
            >
              {importFile ? importFile.name : "Elegir archivo .xlsx"}
            </button>
            {importFile ? (
              <button
                className="rounded-lg border border-emerald-600 bg-emerald-600 px-3 py-2 text-sm font-medium text-white transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                disabled={importStatus === "uploading"}
                onClick={() => { void handleImportExcel(); }}
                type="button"
              >
                {importStatus === "uploading" ? "Importando..." : "Importar Excel"}
              </button>
            ) : null}
          </div>
          {importMessage ? (
            <p className={`mt-2 text-sm ${importStatus === "error" ? "text-rose-700" : "text-emerald-700"}`}>
              {importMessage}
            </p>
          ) : null}
        </div>
      ) : null}
      </div>
    </section>
  );
}
