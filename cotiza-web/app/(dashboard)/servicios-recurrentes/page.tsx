import { notFound } from "next/navigation";
import { authorizeRecurring } from "@/lib/recurring-access";
import { getRecurring, listRecurring } from "@/lib/db/recurring-services";
import { RecurringServicesPanel } from "@/components/servicios/recurring-services-panel";
export const dynamic='force-dynamic';
export default async function RecurringServicesPage({searchParams}: {searchParams:Promise<{agreementId?:string|string[]}>}) {
  const {agreementId}=await searchParams;
  let actor,workspace,agreement;
  try{
    actor=await authorizeRecurring();
    if(agreementId!==undefined&&(typeof agreementId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(agreementId)))notFound();
    [workspace,agreement]=await Promise.all([listRecurring(actor),agreementId?getRecurring(actor,agreementId as string):Promise.resolve(undefined)]);
  }catch{notFound();}
  return <RecurringServicesPanel key={`${actor.tenantId}:${actor.actorId}:${agreement?.id??'new'}`} tenantId={actor.tenantId} initialWorkspace={workspace} initialAgreement={agreement}/>;
}
