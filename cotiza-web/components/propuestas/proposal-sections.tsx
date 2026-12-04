"use client";

import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";

type Section = { id: string; label: string; content: ReactNode };

export function ProposalSections({ sections }: { sections: Section[] }) {
  const [active, setActive] = useState(sections[0].id);
  const [visited, setVisited] = useState<string[]>([sections[0].id]);
  useEffect(() => {
    function readHash() {
      const id = window.location.hash.slice(1);
      if (!sections.some((section) => section.id === id)) return;
      setActive(id);
      setVisited((previous) =>
        previous.includes(id) ? previous : [...previous, id],
      );
    }
    const frame = requestAnimationFrame(readHash);
    window.addEventListener("hashchange", readHash);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", readHash);
    };
  }, [sections]);

  function select(id: string) {
    setActive(id);
    setVisited((previous) =>
      previous.includes(id) ? previous : [...previous, id],
    );
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${window.location.search}#${id}`,
    );
  }
  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next =
      event.key === "ArrowRight"
        ? (index + 1) % sections.length
        : event.key === "ArrowLeft"
          ? (index + sections.length - 1) % sections.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? sections.length - 1
              : null;
    if (next === null) return;
    event.preventDefault();
    select(sections[next].id);
    document.getElementById(`tab-${sections[next].id}`)?.focus();
  }
  return (
    <div className="space-y-5" id="proposal-sections">
      <div
        role="tablist"
        aria-label="Expediente de la propuesta"
        className="flex flex-wrap gap-2 border-b border-zinc-300 pb-3"
      >
        {sections.map((section, index) => (
          <button
            key={section.id}
            id={`tab-${section.id}`}
            role="tab"
            type="button"
            aria-selected={active === section.id}
            aria-controls={section.id}
            tabIndex={active === section.id ? 0 : -1}
            onKeyDown={(event) => move(event, index)}
            onClick={() => select(section.id)}
            className="min-h-11 rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-zinc-800 aria-selected:border-blue-800 aria-selected:bg-blue-800 aria-selected:text-white"
          >
            {section.label}
          </button>
        ))}
      </div>
      {sections.map((section) => (
        <section
          key={section.id}
          id={section.id}
          role="tabpanel"
          aria-labelledby={`tab-${section.id}`}
          tabIndex={0}
          hidden={active !== section.id}
          className="scroll-mt-24 space-y-5 focus-visible:outline-blue-700"
        >
          {visited.includes(section.id) ? section.content : null}
        </section>
      ))}
    </div>
  );
}
