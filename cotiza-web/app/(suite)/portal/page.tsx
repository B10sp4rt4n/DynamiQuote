import Link from "next/link";
import { UserButton } from "@clerk/nextjs";
import { PortalShell } from "@/components/suite/portal-shell";
import { getPortalPrincipal } from "@/lib/suite/portal-access";
import { readPortalData } from "@/lib/suite/portal-store";
import { portalAreas, type PortalArea } from "@/lib/suite/portal-types";
import { portalView, portalSelection } from "@/lib/suite/portal-visibility";

export const dynamic = "force-dynamic";
export const metadata = { title: "Portal | CDC Suite" };

function Unavailable({ message }: { message: string }) {
  return <main className="min-h-screen bg-zinc-100 p-6 text-zinc-900"><section className="mx-auto mt-10 max-w-xl rounded-2xl border border-zinc-200 bg-white p-6"><h1 className="text-2xl font-semibold">Portal CDC Suite</h1><p role="status" className="mt-4 text-sm leading-6 text-zinc-600">{message}</p><Link className="mt-5 inline-flex min-h-11 items-center underline" href="/inicio">Volver a Cotiza</Link><Link className="ml-5 inline-flex min-h-11 items-center underline" href="/sign-in?redirect_url=%2Fportal">Iniciar sesión</Link></section></main>;
}

export default async function PortalPage({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const principal = await getPortalPrincipal();
  if (!principal) return <Unavailable message="El portal requiere una cuenta verificada con permiso para el piloto de SynAppsSys." />;
  let result;
  try { result = await readPortalData(principal); }
  catch { return <Unavailable message="No fue posible verificar las fuentes. Vuelve a consultar en unos momentos." />; }
  if (result.state !== "ready") return <Unavailable message={result.state === "forbidden"
    ? "Tu permiso de consulta en CIMA no está activo. Solicita al administrador que revise tu acceso."
    : result.state === "empty" ? "Aún no hay un corte de operaciones disponible para esta empresa."
    : "La conexión de consulta del portal aún no está disponible."} />;
  const query = await searchParams;
  const area = typeof query.area === "string" && portalAreas.includes(query.area as PortalArea) ? query.area as PortalArea : "Inicio";
  const listView = portalView(query.vista);
  const selectedId = portalSelection(result.data.operations, listView, query.operacion);
  return <PortalShell data={result.data} area={area} selectedId={selectedId} listView={listView} accountControl={<UserButton />} />;
}
