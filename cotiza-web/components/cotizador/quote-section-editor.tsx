"use client";

import type { ReactNode } from "react";
import { groupQuoteLines, type QuoteLayout, type QuoteSection } from "@/lib/domain/quote-layout";
import type { EditableQuoteLineResponse } from "@/lib/validations/quote-editor-response";

type Props = {
  layout: QuoteLayout;
  lines: EditableQuoteLineResponse[];
  onChange: (layout: QuoteLayout) => void;
  onAddLine: (sectionId: string | null, type: "product" | "service") => void;
  renderLines: (lines: EditableQuoteLineResponse[]) => ReactNode;
  formatAmount: (amount: number) => string;
};

const buttonClass = "min-h-10 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-medium hover:bg-zinc-100 disabled:opacity-40";

export function QuoteSectionEditor({ layout, lines, onChange, onAddLine, renderLines, formatAmount }: Props) {
  function addSection() {
    const section: QuoteSection = { id: crypto.randomUUID(), title: "Nueva sección", description: "" };
    onChange({ ...layout, sections: [...layout.sections, section] });
  }
  function updateSection(id: string, patch: Partial<QuoteSection>) {
    onChange({ ...layout, sections: layout.sections.map(section => section.id === id ? { ...section, ...patch } : section) });
  }
  function removeSection(id: string) {
    onChange({ ...layout, sections: layout.sections.filter(section => section.id !== id),
      lineSections: Object.fromEntries(Object.entries(layout.lineSections).filter(([, sectionId]) => sectionId !== id)) });
  }
  function moveSection(index: number, delta: number) {
    const sections = [...layout.sections];
    [sections[index], sections[index + delta]] = [sections[index + delta], sections[index]];
    onChange({ ...layout, sections });
  }

  return <div className="space-y-5 p-3 sm:p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><p className="font-semibold">Secciones de la solución</p>
        <p className="mt-1 text-sm text-zinc-600">Organiza por alcance, ubicación o componente. Cada sección puede mezclar productos y servicios.</p></div>
      <button type="button" className={buttonClass} onClick={addSection} disabled={layout.sections.length >= 100}>Agregar sección</button>
    </div>
    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={layout.showInPdf} onChange={event => onChange({ ...layout, showInPdf: event.target.checked })} />Mostrar secciones, descripciones y subtotales en la propuesta PDF</label>
    {layout.sections.length === 0 ? <p className="rounded-lg bg-indigo-50 p-4 text-sm text-indigo-950">Agrega tu primera sección, por ejemplo: Firewall core, Switches IDFs o APs campus.</p> : null}
    {groupQuoteLines(lines, layout, line => line.lineId).map(({ section, lines: sectionLines }, index) => {
      if (!section && !sectionLines.length) return null;
      return <section key={section?.id ?? "unassigned"} aria-label={section?.title || "Sin sección"} className="min-w-0 overflow-hidden rounded-xl border border-zinc-300 bg-white">
        <div className="space-y-3 border-b border-zinc-200 bg-zinc-50 p-4">
          {section ? <>
            <div className="flex flex-wrap items-start gap-3">
              <label className="min-w-0 flex-1 text-sm font-medium">Nombre de la sección
                <input className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-base font-semibold" aria-label={`Nombre de sección ${index + 1}`} value={section.title} required maxLength={160} placeholder="Ej. Firewall core" onChange={event => updateSection(section.id, { title: event.target.value })} />
              </label>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={buttonClass} aria-label={`Subir sección ${index + 1}`} disabled={index === 0} onClick={() => moveSection(index, -1)}>Subir</button>
                <button type="button" className={buttonClass} aria-label={`Bajar sección ${index + 1}`} disabled={index === layout.sections.length - 1} onClick={() => moveSection(index, 1)}>Bajar</button>
                <button type="button" className={buttonClass} title="Las partidas se conservan en Sin sección" onClick={() => removeSection(section.id)}>Quitar sección</button>
              </div>
            </div>
            <label className="block text-sm font-medium">Descripción o alcance <span className="font-normal text-zinc-500">(opcional)</span>
              <textarea className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 font-normal" aria-label={`Descripción de sección ${index + 1}`} rows={2} maxLength={2000} value={section.description} placeholder="Explica qué incluye esta parte de la solución." onChange={event => updateSection(section.id, { description: event.target.value })} />
            </label>
          </> : <div><h3 className="font-semibold">Sin sección</h3><p className="mt-1 text-sm text-zinc-600">Elige una sección debajo de la descripción de cada partida. Quitar una sección conserva sus partidas aquí.</p></div>}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={buttonClass} onClick={() => onAddLine(section?.id ?? null, "product")}>Agregar producto</button>
            <button type="button" className={buttonClass} onClick={() => onAddLine(section?.id ?? null, "service")}>Agregar servicio</button>
            <p className="ml-auto text-sm font-semibold">Subtotal sin IVA: {formatAmount(sectionLines.reduce((sum, line) => sum + line.quantity * line.priceUnit, 0))}</p>
          </div>
        </div>
        <div className="overflow-x-auto">{sectionLines.length ? renderLines(sectionLines) : <p className="p-4 text-sm text-zinc-500">Agrega productos o servicios a esta sección.</p>}</div>
      </section>;
    })}
  </div>;
}
