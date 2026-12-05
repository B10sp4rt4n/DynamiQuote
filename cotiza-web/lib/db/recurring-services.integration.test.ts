/** Actual HTTP handlers and repository on disposable WASM or loopback CI PostgreSQL. */
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {afterAll,afterEach,beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
const m=vi.hoisted(()=>({transaction:vi.fn(),auth:vi.fn(),context:vi.fn(),capability:vi.fn(),observation:vi.fn()}));
const f=vi.hoisted(()=>({enabled:vi.fn(),create:vi.fn(),get:vi.fn(),stamp:vi.fn(),result:vi.fn(),validate:vi.fn(),pdf:vi.fn()}));
const mail=vi.hoisted(()=>({send:vi.fn(),config:vi.fn()}));
vi.mock('@/lib/email/resend',()=>({resolveResendConfig:mail.config}));
vi.mock('@/lib/integrations/digestor-fiscal',()=>({isDigestorFiscalEnabledForTenant:f.enabled,createBillingDraft:f.create,getBillingDraft:f.get,
 stampBillingDraft:f.stamp,getBillingDraftStampResult:f.result,validateSatClassifications:f.validate,fetchBillingDraftPdf:f.pdf}));
vi.mock('@/lib/integrations/proposal-payments',()=>({isPpdCaptureEnabled:()=>true}));
vi.mock('@/lib/db/prisma',()=>({prisma:{$transaction:m.transaction}}));
vi.mock('@clerk/nextjs/server',()=>({auth:m.auth}));
vi.mock('@/lib/auth/tenant-context',()=>({getCurrentTenantContext:m.context}));
vi.mock('@/lib/db/tenant-capabilities',()=>({isTenantCapabilityEnabled:m.capability}));
vi.mock('@/lib/integrations/recurring-invoice-observation',()=>({readRecurringInvoiceObservation:m.observation}));
import {actOnRecurring,getRecurring,listRecurring} from './recurring-services';
import {GET,POST} from '@/app/api/recurring-services/route';
import {GET as billingGET,POST as billingPOST} from '@/app/api/recurring-services/[id]/billing/route';
import {actOnRecurringBilling,getRecurringBilling} from './recurring-billing';
import {getRecurringPreview} from './recurring-preview';
import {actOnRecurringPreparation,getRecurringPreparation,prepareRecurringAutomatically} from './recurring-preparation';
import {actOnRecurringInvoice,getRecurringInvoice} from '@/lib/integrations/recurring-invoices';
import {getRecurringInvoiceDelivery,sendRecurringInvoice} from '@/lib/integrations/recurring-invoice-delivery';
import {GET as deliveryGET,POST as deliveryPOST} from '@/app/api/recurring-services/[id]/invoice/delivery/route';
import {GET as invoiceGET,POST as invoicePOST} from '@/app/api/recurring-services/[id]/invoice/route';
import {GET as preparationGET,POST as preparationPOST} from '@/app/api/recurring-services/[id]/preparation/route';
import {INVOICE_XML,INVOICE_UUID} from '@/tests/fixtures/synthetic-invoice';
import {RECURRING_TENANT_ID as tenantId,type RecurringTerms,type RecurringView} from '@/lib/domain/recurring-services';
import {openRecurringPostgresTestDatabase,type RecurringTestDatabase as Database} from './recurring-postgres-test-db';
import {DigestorHttpError} from '@/lib/integrations/digestor-error';
// PGlite does not simulate multiple PostgreSQL backends. Concurrency locks need staging verification.
const postgres=process.env.RECURRING_TEST_DATABASE_KIND==='isolated-ci';
const suite=process.env.PGLITE_MODULE||postgres?describe:describe.skip;
let fixtureSequence=0;
const terms=():RecurringTerms=>({title:`Servicio sintético ${fixtureSequence}`,clientId:'synthetic-client',contractKind:'month_to_month',startsOn:'2030-01-31',endsOn:'2031-01-31',autoRenew:false,noticeDays:30,cadence:'monthly',basis:'advance',anchorDay:31,timezone:'America/Mexico_City',dueDays:10,currency:'MXN',effectiveFrom:'2030-01-31',acceptanceEvidence:'Contrato sintético',lines:[{lineId:'line-1',description:'Prueba',sku:null,quantity:'2',unitPrice:'125.2500'}]});
suite('Recurring pilot PostgreSQL and HTTP',()=>{
 let db:Database;let failAudit=false;let afterAuthorization:(()=>Promise<void>)|undefined;
 const actor={tenantId,actorId:'synthetic-operator'};
 const query=(database:Database)=>(strings:TemplateStringsArray,...values:unknown[])=>database.query(strings.reduce((sql,text,index)=>sql+(index?`$${index}`:'')+text,''),values.map(v=>v instanceof Date?v.toISOString():v));
 beforeAll(async()=>{
  if(postgres) db=await openRecurringPostgresTestDatabase();
  else {const {PGlite}=await import(/* @vite-ignore */ process.env.PGLITE_MODULE!);db=new PGlite() as Database;}
  await db.exec(`CREATE TABLE tenants(tenant_id text PRIMARY KEY,slug text,active boolean DEFAULT true);
   CREATE TABLE app_users(user_id text PRIMARY KEY,tenant_id text,role text,active boolean DEFAULT true);
   CREATE TABLE clients(client_id text PRIMARY KEY,tenant_id text,company text,active boolean DEFAULT true,contact_name text,contact_email text);
   CREATE TABLE client_contacts(contact_id text PRIMARY KEY,client_id text,tenant_id text,first_name text,last_name text,email text);
   CREATE TABLE tenant_capabilities(tenant_id text,capability_key text,enabled boolean,updated_by text,PRIMARY KEY(tenant_id,capability_key));
   CREATE TABLE tenant_capability_events(event_id text,tenant_id text,capability_key text,previous_enabled boolean,enabled boolean,changed_by text);
   INSERT INTO tenants VALUES('${tenantId}','sys',true),('other','other',true);
   INSERT INTO app_users VALUES('synthetic-operator','${tenantId}','admin',true);
   INSERT INTO clients VALUES('synthetic-client','${tenantId}','Cliente sintético',true,'Administradora principal','admin@example.test'),('foreign','other','Otro cliente',true,'Ajeno','foreign@example.test'),('same-tenant-other-client','${tenantId}','Segundo cliente',true,NULL,NULL);
   INSERT INTO client_contacts VALUES('billing-contact','synthetic-client','${tenantId}','Ana','Prueba','billing@example.test'),('without-email','synthetic-client','${tenantId}','Sin','Correo',NULL),('foreign-contact','foreign','other','Otro','Tenant','other@example.test'),('other-client-contact','same-tenant-other-client','${tenantId}','Otro','Cliente','otherclient@example.test');`);
  await db.exec(`ALTER TABLE app_users ADD email text DEFAULT 'operator@example.test';
   ALTER TABLE tenants ADD rfc text;UPDATE tenants SET rfc='AAA010101AAA';
   ALTER TABLE tenants ADD name text DEFAULT 'Emisor sintético';ALTER TABLE tenants ADD razon_social text;ALTER TABLE tenants ADD fiscal_regime text;ALTER TABLE tenants ADD fiscal_zip_code text;
   ALTER TABLE clients ADD fiscal_regime text;ALTER TABLE clients ADD zip_code text;ALTER TABLE clients ADD cfdi_use text;
   ALTER TABLE clients ADD rfc text;UPDATE clients SET rfc='BBB010101BBB';
   CREATE TABLE quotes(quote_id text PRIMARY KEY,tenant_id text,client_id text);
   CREATE TABLE formal_proposals(proposal_doc_id text PRIMARY KEY,tenant_id text,proposal_id text,quote_id text,created_at timestamp);
   CREATE TABLE proposals(proposal_id text PRIMARY KEY,tenant_id text,origin text,invoice_status text,invoice_uuid text,invoice_draft_id text,invoice_xml_base64 text,invoice_stamped_at timestamp);`);
  await db.exec(`CREATE TABLE opportunities(opportunity_id text PRIMARY KEY,tenant_id text,client_id text,stage text);
   INSERT INTO opportunities VALUES('original-sale','${tenantId}','synthetic-client','won');`);
  const migration=await readFile(new URL('../../prisma/manual/20261116_recurring_services_r1.sql',import.meta.url),'utf8');
  await db.exec(migration);await db.exec(migration);
  const billingMigration=await readFile(new URL('../../prisma/manual/20261129_recurring_invoice_links.sql',import.meta.url),'utf8');
  await db.exec(billingMigration);await db.exec(billingMigration);
  const runtimeMigration=await readFile(new URL('../../prisma/manual/20261203_recurring_runtime_role.sql',import.meta.url),'utf8');
  await db.exec(runtimeMigration);await db.exec(runtimeMigration);
  expect((await db.query('SELECT * FROM tenant_capability_events')).rows).toHaveLength(1);
  expect((await db.query('SELECT enabled FROM tenant_capabilities')).rows[0].enabled).toBe(false);
  await db.exec(`CREATE ROLE recurring_ci_runtime;
   GRANT USAGE ON SCHEMA public TO recurring_ci_runtime;
   GRANT SELECT ON tenants,tenant_capabilities,app_users,clients,client_contacts,proposals,quotes,formal_proposals TO recurring_ci_runtime;
   GRANT UPDATE(tenant_id) ON tenants,tenant_capabilities TO recurring_ci_runtime;
   GRANT UPDATE(user_id) ON app_users TO recurring_ci_runtime;
   GRANT UPDATE(client_id) ON clients TO recurring_ci_runtime;
   GRANT SELECT,INSERT ON recurring_counters,recurring_agreements,recurring_agreement_versions,recurring_periods,recurring_events TO recurring_ci_runtime;
   GRANT UPDATE ON recurring_counters,recurring_agreements TO recurring_ci_runtime;`);
  await db.exec('GRANT SELECT,INSERT ON recurring_invoice_links,recurring_invoice_observations TO recurring_ci_runtime;');
 });
 beforeEach(async()=>{
  fixtureSequence++;afterAuthorization=undefined;
  vi.stubEnv('COTIZA_RECURRING_ENABLED','true');vi.stubEnv('COTIZA_RECURRING_OPERATOR_IDS',actor.actorId);vi.stubEnv('COTIZA_RECURRING_APP_ORIGIN','https://pilot.example.test');vi.stubEnv('VERCEL_ENV','test');
  m.auth.mockResolvedValue({userId:actor.actorId});m.context.mockResolvedValue({id:tenantId,slug:'sys',authMode:'clerk',userId:actor.actorId});m.capability.mockResolvedValue(true);failAudit=false;
  m.observation.mockReset();m.observation.mockResolvedValue({fiscalState:'unverified',satCheckedAt:null,replacementUuid:null,detail:{synthetic:true}});
  Object.values(f).forEach(mock=>mock.mockReset());f.enabled.mockReturnValue(true);
  mail.send.mockReset();mail.config.mockReset();mail.send.mockResolvedValue({data:{id:'synthetic-email'},error:null});mail.config.mockResolvedValue({from:'Facturas <billing@example.test>',client:{emails:{send:mail.send}}});
  await db.exec("UPDATE client_contacts SET email='billing@example.test' WHERE contact_id='billing-contact'");
  await db.exec("UPDATE app_users SET email='operator@example.test'");
  f.validate.mockImplementation(async(items)=>({valid:true,catalog:{sourceSha256:'b'.repeat(64)},items:items.map((item:{itemNumber:number;satProductCode:string;unitCode:string})=>({itemNumber:item.itemNumber,valid:true,product:{valid:true,code:item.satProductCode},unit:{valid:true,code:item.unitCode}}))}));
  f.create.mockImplementation(async input=>{const result={id:'draft-'+randomUUID(),missingFields:[],readyToStamp:true,status:'draft',stampStatus:'pending',subtotal:250.5,taxes:40.08,total:290.58,
   placeOfIssue:input.placeOfIssue,placeOfIssueTimezone:input.placeOfIssue==='77000'?'America/Cancun':'America/Mexico_City',currency:input.currency,
   items:input.items.map((l:{sku:string;description:string;quantity:number;unitPrice:number})=>({...l}))};f.get.mockResolvedValue(result);return result;});
  await db.exec(`RESET ROLE;UPDATE tenant_capabilities SET enabled=true;UPDATE app_users SET active=true,role='admin',tenant_id='${tenantId}';UPDATE clients SET active=true;UPDATE clients SET company='Cliente sintético' WHERE client_id='synthetic-client';UPDATE tenants SET fiscal_regime=NULL,fiscal_zip_code=NULL;UPDATE clients SET fiscal_regime=NULL,zip_code=NULL,cfdi_use=NULL;`);
  // Scheduler batches must see only this test's opted-in agreements. Historical
  // fixtures remain readable, but must not consume the ten-agreement cron batch.
  await db.exec("UPDATE recurring_agreements SET status='paused' WHERE status='active'");
  await db.exec("UPDATE clients SET rfc='BBB010101BBB'");
  m.transaction.mockImplementation(callback=>db.transaction(async tx=>{await tx.exec('SET LOCAL ROLE recurring_ci_runtime');return callback({
   $queryRaw:async(strings:TemplateStringsArray,...values:unknown[])=>{const result=await query(tx)(strings,...values);if(strings.join('').includes('FOR SHARE OF t,c,u'))await afterAuthorization?.();return result.rows;},
   $executeRaw:async(strings:TemplateStringsArray,...values:unknown[])=>{if(failAudit&&strings.join('').includes('INSERT INTO recurring_events'))throw Error('Synthetic audit failure');return (await query(tx)(strings,...values)).affectedRows??0;},
  });}));
 });
 afterEach(()=>{vi.unstubAllEnvs();vi.useRealTimers();});afterAll(async()=>db?.close());
 const create=(t=terms(),requestId=randomUUID())=>actOnRecurring(actor,{action:'create',requestId,terms:t});
 const state=(v:RecurringView,action:'activate'|'pause'|'end')=>actOnRecurring(actor,{action,id:v.id,expectedRevision:v.revision,evidence:'Evidencia sintética'});
 const generate=(v:RecurringView,from='2030-01-31',count=3)=>actOnRecurring(actor,{action:'generate',id:v.id,expectedRevision:v.revision,from,count});
 const request=(body:unknown,headers:Record<string,string>={})=>new Request('https://pilot.example.test/api/recurring-services',{method:'POST',headers:{origin:'https://pilot.example.test','x-tenant-context':tenantId,'content-type':'application/json',...headers},body:JSON.stringify(body)});
 const invoice=async(options:{clientId?:string;owner?:string;subtotal?:string;currency?:string;xml?:string}={})=>{
  const uuid=randomUUID(),proposalId=randomUUID(),quoteId=randomUUID();
  const xml=(options.xml??INVOICE_XML).replaceAll(INVOICE_UUID,uuid).replace('SubTotal="100.00"','SubTotal="'+(options.subtotal??'250.50')+'"').replace('Moneda="MXN"','Moneda="'+(options.currency??'MXN')+'"');
  await db.query('INSERT INTO quotes VALUES($1,$2,$3)',[quoteId,options.owner??tenantId,options.clientId??'synthetic-client']);
  await db.query("INSERT INTO proposals VALUES($1,$2,$3,'stamped',$4,$5,$6,now())",[proposalId,options.owner??tenantId,quoteId,uuid,'draft-'+uuid,Buffer.from(xml).toString('base64')]);
  return {uuid,proposalId};
 };
 const link=(a:RecurringView,source:{uuid:string;proposalId:string},start='2030-01-31',end='2030-02-28',replacesId:string|null=null)=>actOnRecurringBilling(actor,a.id,{action:'link',expectedRevision:a.revision,start,end,expectedUuid:source.uuid,proposalId:source.proposalId,replacesId,evidence:'Mensualidad confirmada en referencia sintética'});
 it('blocks a privileged connection before reading or writing agreements',async()=>{
  m.transaction.mockImplementationOnce(callback=>db.transaction(async tx=>{
   await tx.exec('RESET ROLE');
   return callback({$queryRaw:async(strings:TemplateStringsArray,...values:unknown[])=>(await query(tx)(strings,...values)).rows});
  }));
  await expect(create()).rejects.toMatchObject({status:503});
 });
 it('activates and plans a subscription with optional notice left empty',async()=>{
  const a=await create({...terms(),noticeDays:null});expect(a.missing).not.toContain('Preaviso');
  const active=await state(a,'activate');expect(active.status).toBe('active');expect(active.terms.noticeDays).toBeNull();
  const planned=await generate(active,'2030-01-31',1);expect(planned.periods).toHaveLength(1);
  expect(planned.terms.noticeDays).toBeNull();expect(planned.renewalReview.noticeOn).toBeNull();
 });
 it('rejects an unrecognized runtime role configuration',async()=>{
  vi.stubEnv('COTIZA_RECURRING_RUNTIME_ROLE','neondb_owner');
  await expect(listRecurring(actor)).rejects.toMatchObject({status:503});
 });
 it('uses the configured restricted role only for the subscription transaction',async()=>{
  vi.stubEnv('COTIZA_RECURRING_RUNTIME_ROLE','cotiza_recurring_runtime');
  const before=(await db.query('SELECT current_user')).rows;
  const a=await create();expect((await getRecurring(actor,a.id)).id).toBe(a.id);
  expect((await db.query('SELECT current_user')).rows).toEqual(before);
 });
 it('previews the saved period revision without adding invoices, periods or events',async()=>{
  const a=await state(await create({...terms(),documents:{invoice:true,collectionNotice:false,paymentReceipt:false,delivery:'assigned_contact',recipientContactId:'billing-contact'}}),'activate');
  await generate(a,'2030-01-31',1);
  const before=(await db.query('SELECT (SELECT count(*) FROM recurring_events) AS events,(SELECT count(*) FROM recurring_periods) AS periods,(SELECT count(*) FROM recurring_invoice_links) AS invoices')).rows;
  const preview=await getRecurringPreview(actor,a.id,'2030-01-31');
  expect(preview).toMatchObject({number:a.number,start:'2030-01-31',end:'2030-02-28',recipient:{email:'billing@example.test'},client:{name:'Cliente sintético'}});
  await expect(getRecurringPreview(actor,a.id,'2030-02-28')).rejects.toMatchObject({status:404});
  await expect(getRecurringPreview(actor,a.id,'2030-02-30')).rejects.toMatchObject({status:422});
  await expect(getRecurringPreview({...actor,tenantId:'other'},a.id,'2030-01-31')).rejects.toMatchObject({status:404});
  expect((await db.query('SELECT (SELECT count(*) FROM recurring_events) AS events,(SELECT count(*) FROM recurring_periods) AS periods,(SELECT count(*) FROM recurring_invoice_links) AS invoices')).rows).toEqual(before);
 });
 it('reads an audited fiscal reference without rewriting the saved terms or reusing it for a future revision',async()=>{
  let a=await state(await create(),'activate');await generate(a,'2030-01-31',1);
  const reference={schemaVersion:1,termsRevision:1,issuerRfc:'AAA010101AAA',clientId:'synthetic-client',
   client:{name:'Receptor histórico',rfc:'BBB010101BBB',regime:'601',zip:'01000',use:'G03'},
   lines:[{lineId:'line-1',sku:'TEST-LIC',description:'Licencia mensual',claveProdServ:'81112501',claveUnidad:'E48',objetoImp:'02'}],
   observationPrefix:'Servicio de prueba',source:{system:'CFDI sintético',uuid:randomUUID(),folio:'TEST-1',previousClaveProdServ:'81111801',evidence:'Corrección de referencia autorizada'}};
  await db.query("INSERT INTO recurring_events(event_id,tenant_id,agreement_id,event_type,actor_id,payload) VALUES($1,$2,$3,'preview.fiscal_reference',$4,$5::jsonb)",[randomUUID(),tenantId,a.id,actor.actorId,JSON.stringify(reference)]);
  const before=(await db.query('SELECT count(*) AS n FROM recurring_events')).rows;
  const preview=await getRecurringPreview(actor,a.id,'2030-01-31');
  expect(preview.reference).toEqual(reference);expect(preview.terms).toEqual(a.terms);
  expect((await db.query('SELECT snapshot FROM recurring_agreement_versions WHERE agreement_id=$1',[a.id])).rows[0].snapshot).toEqual(a.terms);
  expect((await db.query('SELECT count(*) AS n FROM recurring_events')).rows).toEqual(before);
  a=await actOnRecurring(actor,{action:'revise',id:a.id,expectedRevision:a.revision,terms:{...a.terms,effectiveFrom:'2030-03-31',lines:[{...a.terms.lines[0],unitPrice:'200'}]}});
  await generate(a,'2030-03-31',1);
  expect((await getRecurringPreview(actor,a.id,'2030-03-31')).reference).toBeUndefined();
  expect((await getRecurringPreview(actor,a.id,'2030-01-31')).reference).toEqual(reference);
 });
 it.each(['client','issuer','lines','malformed'])('rejects a mismatched preview reference: %s',async mismatch=>{
  const a=await state(await create(),'activate');await generate(a,'2030-01-31',1);
  const reference={schemaVersion:1,termsRevision:1,issuerRfc:mismatch==='issuer'?'CCC010101CCC':'AAA010101AAA',clientId:mismatch==='client'?'foreign':'synthetic-client',
   client:{name:'Receptor sintético',rfc:'BBB010101BBB',regime:'601',zip:'01000',use:'G03'},
   lines:[{lineId:mismatch==='lines'?'wrong-line':'line-1',sku:'TEST-LIC',description:'Licencia mensual',claveProdServ:mismatch==='malformed'?'unknown':'81112501',claveUnidad:'E48',objetoImp:'02'}],
   observationPrefix:'Servicio de prueba',source:{system:'CFDI sintético',uuid:randomUUID(),folio:'TEST-1',previousClaveProdServ:'81111801',evidence:'Referencia de prueba'}};
  await db.query("INSERT INTO recurring_events(event_id,tenant_id,agreement_id,event_type,actor_id,payload) VALUES($1,$2,$3,'preview.fiscal_reference',$4,$5::jsonb)",[randomUUID(),tenantId,a.id,actor.actorId,JSON.stringify(reference)]);
  await expect(getRecurringPreview(actor,a.id,'2030-01-31')).rejects.toMatchObject({status:422});
 });
 const enablePreparation=async(overrides:Partial<RecurringTerms>={})=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2030-01-31T18:00:00Z'));
  vi.stubEnv('COTIZA_RECURRING_AUTO_PREPARE_ENABLED','true');vi.stubEnv('COTIZA_RECURRING_RUNTIME_ROLE','cotiza_recurring_runtime');
  const a=await state(await create({...terms(),...overrides}),'activate');
  const work=await actOnRecurringPreparation(actor,a.id,{action:'policy',expectedAgreementRevision:a.revision,expectedPolicyRevision:0,policy:{enabled:true,vatRate:'0.16',paymentMethod:'PUE',paymentForm:'03'}});
  return {a,work};
 };
 const readyInvoice=async(currency:'MXN'|'USD'='MXN',assigned=false,issuerZip:'01000'|'77000'='01000')=>{
  fixtureSequence++;
  await db.exec(`UPDATE tenants SET fiscal_regime='601',fiscal_zip_code='${issuerZip}';UPDATE clients SET fiscal_regime='601',zip_code='01000',cfdi_use='G03';`);
  const {a}=await enablePreparation({currency,...(assigned?{documents:{invoice:true,collectionNotice:false,paymentReceipt:false,delivery:'assigned_contact' as const,recipientContactId:'billing-contact'}}:{})});
  const taken=await actOnRecurringPreparation(actor,a.id,{action:'takeover',start:'2030-01-31',expectedRevision:1});
  const lines=taken.periods[0].draft!.lines.map(l=>({...l,sku:'NP EXACTO 01',claveProdServ:'81112501',claveUnidad:'E48'}));
  await actOnRecurringPreparation(actor,a.id,{action:'save',start:'2030-01-31',expectedRevision:2,lines,vatRate:'0.16',notes:'Servicio enero 2030. Observación conservada.'});
  await actOnRecurringPreparation(actor,a.id,{action:'approve',start:'2030-01-31',expectedRevision:3});
  return a;
 };
 const prepareInvoice=(a:RecurringView)=>actOnRecurringInvoice(actor,a.id,{action:'prepare',start:'2030-01-31',expectedRevision:0,preparationRevision:4});
 const fiscalXml=(uuid=randomUUID(),rfc='BBB010101BBB')=>({uuid,xmlBase64:Buffer.from(INVOICE_XML.replaceAll(INVOICE_UUID,uuid).replace('SubTotal="100.00"','SubTotal="250.50"').replace('Rfc="BBB010101BBB"',`Rfc="${rfc}"`)).toString('base64')});
 const stampedForDelivery=async(assigned=true)=>{
  vi.stubEnv('VERCEL_ENV','production');
  const a=await readyInvoice('MXN',assigned),v=(await prepareInvoice(a)).invoice!,stamped=fiscalXml();
  f.stamp.mockResolvedValue({ok:true,draft:{stampStatus:'stamped'},...stamped});
  await actOnRecurringInvoice(actor,a.id,{action:'stamp',start:v.start,expectedRevision:v.revision,expectedDraftId:v.draftId,confirm:true});
  return a;
 };
 it('sends the exact stamped PDF and XML only to the registered contact after explicit confirmation, with an immutable receipt',async()=>{
  const a=await stampedForDelivery(),before=(await getRecurringInvoice(actor,a.id,'2030-01-31'))!;
  const preview=await getRecurringInvoiceDelivery(actor,a.id,'2030-01-31');
  expect(mail.send).not.toHaveBeenCalled();expect(preview.recipient).toEqual({contactId:'billing-contact',name:'Ana Prueba',email:'billing@example.test'});
  expect(preview.blockedReason).toBeNull();
  expect(preview.message?.text).toMatch(/^Hola, Ana Prueba\./);
  const action={start:'2030-01-31',confirmationKey:preview.confirmationKey,confirm:true};
  const result=await sendRecurringInvoice(actor,a.id,action);
  expect(result.delivery).toMatchObject({status:'sent',providerId:'synthetic-email',recipient:{email:'billing@example.test'},cc:['operator@example.test'],updatedBy:actor.actorId});
  expect(mail.send).toHaveBeenCalledTimes(1);
  const [payload,options]=mail.send.mock.calls[0];expect(payload.to).toEqual(['billing@example.test']);expect(payload.cc).toEqual(['operator@example.test']);
  expect(payload.subject).toBe(preview.message?.subject);expect(payload.text).toBe(preview.message?.text);
  expect(payload.attachments.map((a:{contentType:string})=>a.contentType)).toEqual(['application/pdf','application/xml']);
  expect(payload.attachments[0].content.subarray(0,4).toString()).toBe('%PDF');
  expect(payload.attachments[1].content.toString('base64')).toBe(before.xmlBase64);
  expect(options.idempotencyKey).toMatch(/^recurring-invoice-/);
  await expect(sendRecurringInvoice(actor,a.id,action)).rejects.toMatchObject({status:409});expect(mail.send).toHaveBeenCalledTimes(1);
  expect(await getRecurringInvoice(actor,a.id,'2030-01-31')).toEqual(before);
  const events=(await db.query("SELECT payload FROM recurring_events WHERE agreement_id=$1 AND event_type='period.invoice_delivery' ORDER BY (payload->>'revision')::int",[a.id])).rows;
  expect(events.map(e=>(e.payload as {status:string}).status)).toEqual(['sending','sent']);
  expect(events.map(e=>(e.payload as {message:unknown}).message)).toEqual([preview.message,preview.message]);
 });
 it('addresses an unnamed contact to its company and rechecks the greeting after a name is registered',async()=>{
  const a=await stampedForDelivery();
  try {
   await db.query("UPDATE client_contacts SET first_name='',last_name='' WHERE contact_id='billing-contact'");
   const fallback=await getRecurringInvoiceDelivery(actor,a.id,'2030-01-31');
   expect(fallback.recipient?.name).toBe('Cliente sintético');expect(fallback.message?.text).toMatch(/^Hola, equipo de Cliente sintético\./);
   expect(fallback.message?.text).not.toMatch(/^Hola, equipo\./);
   await db.query("UPDATE client_contacts SET first_name='Jessica',last_name='Registrada' WHERE contact_id='billing-contact'");
   await expect(sendRecurringInvoice(actor,a.id,{start:'2030-01-31',confirmationKey:fallback.confirmationKey,confirm:true})).rejects.toMatchObject({status:409});expect(mail.send).not.toHaveBeenCalled();
   const named=await getRecurringInvoiceDelivery(actor,a.id,'2030-01-31');expect(named.message?.text).toMatch(/^Hola, Jessica Registrada\./);
   await sendRecurringInvoice(actor,a.id,{start:'2030-01-31',confirmationKey:named.confirmationKey,confirm:true});
   expect(mail.send.mock.calls[0][0].text).toBe(named.message?.text);
  }finally{await db.query("UPDATE client_contacts SET first_name='Ana',last_name='Prueba' WHERE contact_id='billing-contact'");}
 });
 it('blocks delivery of a prefactura, missing or changed contacts, payload addresses and foreign tenant access',async()=>{
  const a=await readyInvoice('MXN',true);await prepareInvoice(a);
  vi.stubEnv('VERCEL_ENV','production');
  const unissued=await getRecurringInvoiceDelivery(actor,a.id,'2030-01-31');expect(unissued.blockedReason).toContain('timbrada');
  await expect(sendRecurringInvoice(actor,a.id,{start:'2030-01-31',confirmationKey:unissued.confirmationKey,confirm:true})).rejects.toMatchObject({status:409});
  const b=await stampedForDelivery(),view=await getRecurringInvoiceDelivery(actor,b.id,'2030-01-31');
  await expect(sendRecurringInvoice(actor,b.id,{start:'2030-01-31',confirmationKey:view.confirmationKey,confirm:true,to:'other@example.test'})).rejects.toThrow();
  await db.query("UPDATE client_contacts SET email='updated@example.test' WHERE contact_id='billing-contact'");
  await expect(sendRecurringInvoice(actor,b.id,{start:'2030-01-31',confirmationKey:view.confirmationKey,confirm:true})).rejects.toMatchObject({status:409});
  await expect(getRecurringInvoiceDelivery({...actor,tenantId:'other'},b.id,'2030-01-31')).rejects.toMatchObject({status:404});
  await db.query("UPDATE client_contacts SET email=NULL WHERE contact_id='billing-contact'");
  expect((await getRecurringInvoiceDelivery(actor,b.id,'2030-01-31')).blockedReason).toContain('correo válido');
  expect(mail.send).not.toHaveBeenCalled();
 });
 it('binds the CC to the confirming user and rejects a changed email or browser-supplied copy',async()=>{
  const a=await stampedForDelivery(),view=await getRecurringInvoiceDelivery(actor,a.id,'2030-01-31');
  expect(view.cc).toEqual(['operator@example.test']);
  const action={start:'2030-01-31',confirmationKey:view.confirmationKey,confirm:true};
  await expect(sendRecurringInvoice(actor,a.id,{...action,cc:['outsider@example.test']})).rejects.toThrow();
  await db.query("UPDATE app_users SET email='newoperator@example.test' WHERE user_id=$1",[actor.actorId]);
  await expect(sendRecurringInvoice(actor,a.id,action)).rejects.toMatchObject({status:409});expect(mail.send).not.toHaveBeenCalled();
  const refreshed=await getRecurringInvoiceDelivery(actor,a.id,'2030-01-31');expect(refreshed.cc).toEqual(['newoperator@example.test']);
  await sendRecurringInvoice(actor,a.id,{...action,confirmationKey:refreshed.confirmationKey});
  expect(mail.send.mock.calls[0][0].cc).toEqual(['newoperator@example.test']);
 });
 it('requires a valid actor email and avoids duplicate mailboxes when the actor is also the main recipient',async()=>{
  const a=await stampedForDelivery();await db.query('UPDATE app_users SET email=NULL WHERE user_id=$1',[actor.actorId]);
  const blocked=await getRecurringInvoiceDelivery(actor,a.id,'2030-01-31');expect(blocked.blockedReason).toContain('correo de tu usuario');
  await expect(sendRecurringInvoice(actor,a.id,{start:'2030-01-31',confirmationKey:blocked.confirmationKey,confirm:true})).rejects.toMatchObject({status:409});
  await db.query("UPDATE app_users SET email='BILLING@example.test' WHERE user_id=$1",[actor.actorId]);
  const view=await getRecurringInvoiceDelivery(actor,a.id,'2030-01-31');expect(view.cc).toEqual([]);expect(view.blockedReason).toBeNull();
  await sendRecurringInvoice(actor,a.id,{start:'2030-01-31',confirmationKey:view.confirmationKey,confirm:true});
  expect(mail.send).toHaveBeenCalledTimes(1);expect(mail.send.mock.calls[0][0].to).toEqual(['billing@example.test']);expect(mail.send.mock.calls[0][0].cc).toBeUndefined();
 });
 it('retains an uncertain email response and prevents another send, while allowing only explicit re-sends after confirmed acceptance',async()=>{
  const a=await stampedForDelivery(),view=await getRecurringInvoiceDelivery(actor,a.id,'2030-01-31');
  mail.send.mockRejectedValueOnce(new TypeError('Lost response'));
  await expect(sendRecurringInvoice(actor,a.id,{start:'2030-01-31',confirmationKey:view.confirmationKey,confirm:true})).rejects.toMatchObject({status:502});
  const unknown=await getRecurringInvoiceDelivery(actor,a.id,'2030-01-31');expect(unknown.delivery?.status).toBe('unknown');
  await expect(sendRecurringInvoice(actor,a.id,{start:'2030-01-31',confirmationKey:unknown.confirmationKey,confirm:true})).rejects.toMatchObject({status:409});
  expect(mail.send).toHaveBeenCalledTimes(1);
  const b=await stampedForDelivery(),initial=await getRecurringInvoiceDelivery(actor,b.id,'2030-01-31');
  const sent=await sendRecurringInvoice(actor,b.id,{start:'2030-01-31',confirmationKey:initial.confirmationKey,confirm:true});
  await sendRecurringInvoice(actor,b.id,{start:'2030-01-31',confirmationKey:sent.confirmationKey,confirm:true});
  expect(mail.send).toHaveBeenCalledTimes(3);expect(mail.send.mock.calls[1][1].idempotencyKey).not.toBe(mail.send.mock.calls[2][1].idempotencyKey);
 });
 it('requires production, a configured sender and a valid noncancelled invoice before reserving any email',async()=>{
  const a=await stampedForDelivery(),view=await getRecurringInvoiceDelivery(actor,a.id,'2030-01-31'),action={start:'2030-01-31',confirmationKey:view.confirmationKey,confirm:true};
  vi.stubEnv('VERCEL_ENV','preview');await expect(sendRecurringInvoice(actor,a.id,action)).rejects.toMatchObject({status:403});
  vi.stubEnv('VERCEL_ENV','production');mail.config.mockResolvedValueOnce({client:null,from:''});await expect(sendRecurringInvoice(actor,a.id,action)).rejects.toMatchObject({status:503});
  m.observation.mockResolvedValueOnce({fiscalState:'cancelled'});await expect(sendRecurringInvoice(actor,a.id,action)).rejects.toMatchObject({status:409});
  expect((await getRecurringInvoiceDelivery(actor,a.id,'2030-01-31')).delivery).toBeNull();expect(mail.send).not.toHaveBeenCalled();
 });
 it('protects invoice mail HTTP routes and never sends if audit reservation cannot be persisted',async()=>{
  const a=await stampedForDelivery(),ctx={params:Promise.resolve({id:a.id})},view=await getRecurringInvoiceDelivery(actor,a.id,'2030-01-31'),action={start:'2030-01-31',confirmationKey:view.confirmationKey,confirm:true};
  expect((await deliveryPOST(request(action,{origin:'https://evil.example.test'}),ctx)).status).toBe(403);
  expect((await deliveryPOST(request(action,{'x-tenant-context':'other'}),ctx)).status).toBe(409);
  expect((await deliveryPOST(request({...action,confirm:false}),ctx)).status).toBe(422);
  const read=await deliveryGET(new Request('https://pilot.example.test/api/recurring-services/'+a.id+'/invoice/delivery?start=2030-01-31',{headers:{'x-tenant-context':tenantId}}),ctx);
  expect(read.status).toBe(200);expect((await read.json()).recipient.email).toBe('billing@example.test');
  failAudit=true;await expect(sendRecurringInvoice(actor,a.id,action)).rejects.toThrow();failAudit=false;
  expect(mail.send).not.toHaveBeenCalled();expect((await getRecurringInvoiceDelivery(actor,a.id,'2030-01-31')).delivery).toBeNull();
  m.auth.mockResolvedValue({userId:null});expect((await deliveryPOST(request(action),ctx)).status).toBe(401);
 });
 it('connects a validated period to its exact fiscal draft without creating another proposal or sale',async()=>{
  const a=await readyInvoice();
  const before=(await db.query('SELECT (SELECT count(*) FROM proposals) AS proposals,(SELECT count(*) FROM opportunities) AS sales')).rows;
  const result=await prepareInvoice(a);
  expect(result.invoice).toMatchObject({status:'draft',revision:2,totals:{subtotal:250.5,taxes:40.08,total:290.58}});
  expect(f.create).toHaveBeenCalledTimes(1);expect(f.stamp).not.toHaveBeenCalled();
  expect(f.create.mock.calls[0][0]).toMatchObject({currency:'MXN',customerRfc:'BBB010101BBB',emitterRfc:'AAA010101AAA',paymentMethod:'PUE',paymentForm:'03',
   items:[{sku:'NP EXACTO 01',quantity:2,unitPrice:125.25,taxRate:0.16}]});
  expect(f.create.mock.calls[0][0].notes).toContain('Servicio enero 2030. Observación conservada.');
  expect((await db.query('SELECT (SELECT count(*) FROM proposals) AS proposals,(SELECT count(*) FROM opportunities) AS sales')).rows).toEqual(before);
  await expect(prepareInvoice(a)).rejects.toMatchObject({status:409});expect(f.create).toHaveBeenCalledTimes(1);
  expect((await getRecurringPreparation(actor,a.id)).periods[0].invoicePrepared).toBe(true);
 });
 it('blocks unreviewed, stale and cross-tenant issuance before contacting the fiscal service',async()=>{
  const {a}=await enablePreparation();await expect(prepareInvoice(a)).rejects.toMatchObject({status:409});
  const ready=await readyInvoice();
  await expect(actOnRecurringInvoice({...actor,tenantId:'other'},ready.id,{action:'prepare',start:'2030-01-31',expectedRevision:0,preparationRevision:4})).rejects.toMatchObject({status:404});
  await db.query("UPDATE clients SET company='Nombre actualizado' WHERE client_id='synthetic-client'");
  await expect(prepareInvoice(ready)).rejects.toMatchObject({status:409});expect(f.create).not.toHaveBeenCalled();
 });
 it('revalidates fiscal identity and catalogue before creating a draft',async()=>{
  const a=await readyInvoice();f.validate.mockResolvedValueOnce({valid:false,error:'Clave no vigente'});
  await expect(prepareInvoice(a)).rejects.toMatchObject({status:422});expect(f.create).not.toHaveBeenCalled();
  await db.query("UPDATE clients SET cfdi_use=NULL WHERE client_id='synthetic-client'");
  await expect(prepareInvoice(a)).rejects.toMatchObject({status:409});expect(f.create).not.toHaveBeenCalled();
 });
 it('keeps a prepared fiscal revision immutable until the operator explicitly withdraws the unissued draft',async()=>{
  const a=await readyInvoice(),view=await prepareInvoice(a);
  await expect(actOnRecurringPreparation(actor,a.id,{action:'takeover',start:'2030-01-31',expectedRevision:4})).rejects.toMatchObject({status:409});
  const other=await invoice();await expect(link(a,other)).rejects.toMatchObject({status:409});
  await actOnRecurringInvoice(actor,a.id,{action:'reopen',start:'2030-01-31',expectedRevision:view.invoice!.revision});
  const work=await actOnRecurringPreparation(actor,a.id,{action:'takeover',start:'2030-01-31',expectedRevision:4});
  expect(work.periods[0].draft).toMatchObject({status:'pending_review',revision:5});
  expect((await getRecurringInvoice(actor,a.id,'2030-01-31'))?.status).toBe('discarded');
 });
 it.each(['missing','conflicting'] as const)('uses the explicitly reviewed fiscal receiver while protecting current account data: %s',async scenario=>{
  const a=await readyInvoice();
  const reference={schemaVersion:1,termsRevision:1,issuerRfc:'AAA010101AAA',clientId:'synthetic-client',
   client:{name:'Receptor fiscal revisado',rfc:'BBB010101BBB',regime:'601',zip:'01000',use:'G03'},
   lines:[{lineId:'line-1',sku:'REF-LIC',description:'Servicio de referencia',claveProdServ:'81112501',claveUnidad:'E48',objetoImp:'02'}],
   observationPrefix:'Servicio del periodo',source:{system:'Referencia auditada sintética',uuid:randomUUID(),folio:'SYN-1',previousClaveProdServ:'81111801',evidence:'Referencia documentada del receptor'}};
  await db.query("INSERT INTO recurring_events(event_id,tenant_id,agreement_id,event_type,actor_id,payload) VALUES($1,$2,$3,'preview.fiscal_reference',$4,$5::jsonb)",[randomUUID(),tenantId,a.id,actor.actorId,JSON.stringify(reference)]);
  await db.query('UPDATE clients SET rfc=$1,fiscal_regime=NULL,zip_code=NULL,cfdi_use=NULL WHERE client_id=$2',[scenario==='missing'?null:'XXX010101XXX','synthetic-client']);
  await actOnRecurringPreparation(actor,a.id,{action:'reset',start:'2030-01-31',expectedRevision:4});
  const input={action:'prepare',start:'2030-01-31',expectedRevision:0,preparationRevision:5};
  await expect(actOnRecurringInvoice(actor,a.id,input)).rejects.toMatchObject({status:409});expect(f.create).not.toHaveBeenCalled();
  await actOnRecurringPreparation(actor,a.id,{action:'approve',start:'2030-01-31',expectedRevision:5});
  const reviewed={...input,preparationRevision:6};
  if(scenario==='conflicting'){
   await expect(actOnRecurringInvoice(actor,a.id,reviewed)).rejects.toMatchObject({status:409});expect(f.create).not.toHaveBeenCalled();
  }else{
   expect((await actOnRecurringInvoice(actor,a.id,reviewed)).invoice?.status).toBe('draft');
   expect(f.create.mock.calls[0][0]).toMatchObject({customerName:reference.client.name,customerRfc:reference.client.rfc,customerRegimen:'601',customerZip:'01000',customerUseCfdi:'G03'});
   expect((await db.query('SELECT rfc,fiscal_regime,zip_code,cfdi_use FROM clients WHERE client_id=$1',['synthetic-client'])).rows[0]).toEqual({rfc:null,fiscal_regime:null,zip_code:null,cfdi_use:null});
  }
 });
 it('requires explicit confirmation and refuses a changed remote draft before reserving a stamp',async()=>{
  const a=await readyInvoice(),view=await prepareInvoice(a),v=view.invoice!;
  await expect(actOnRecurringInvoice(actor,a.id,{action:'stamp',start:v.start,expectedRevision:v.revision,expectedDraftId:v.draftId})).rejects.toThrow();
  f.get.mockResolvedValueOnce({...await f.get(),items:[]});
  await expect(actOnRecurringInvoice(actor,a.id,{action:'stamp',start:v.start,expectedRevision:v.revision,expectedDraftId:v.draftId,confirm:true})).rejects.toMatchObject({status:409});
  expect(f.stamp).not.toHaveBeenCalled();
 });
 it('persists an uncertain stamp reservation and recovers the same XML into the period without a second stamp',async()=>{
  const a=await readyInvoice(),v=(await prepareInvoice(a)).invoice!;
  f.stamp.mockRejectedValueOnce(new TypeError('Lost response'));
  const action={action:'stamp',start:v.start,expectedRevision:v.revision,expectedDraftId:v.draftId,confirm:true};
  await expect(actOnRecurringInvoice(actor,a.id,action)).rejects.toMatchObject({status:502});
  await expect(actOnRecurringInvoice(actor,a.id,action)).rejects.toMatchObject({status:409});
  await expect(actOnRecurringInvoice(actor,a.id,{action:'reopen',start:v.start,expectedRevision:v.revision+1})).rejects.toMatchObject({status:409});
  expect((await getRecurringInvoice(actor,a.id,v.start))?.status).toBe('stamping');
  const stamped=fiscalXml();f.result.mockResolvedValue({stampStatus:'stamped',...stamped});
  const recovered=await actOnRecurringInvoice(actor,a.id,{action:'reconcile',start:v.start,expectedDraftId:v.draftId});
  expect(recovered.invoice).toMatchObject({status:'stamped',uuid:stamped.uuid});expect(f.stamp).toHaveBeenCalledTimes(1);
  const billing=await getRecurringBilling(actor,a.id);expect(billing.totalLinked).toBe(1);expect(billing.periods[0].invoice).toMatchObject({uuid:stamped.uuid,subtotal:'250.50'});
  expect(billing.periods[0].invoice!.proposalId).toBe(`recurring:${a.id}:2030-01-31`);
  await expect(prepareInvoice(a)).rejects.toMatchObject({status:409});
 });
 it('records an explicitly successful stamp and keeps unrelated months and agreement terms intact',async()=>{
  const a=await readyInvoice(),v=(await prepareInvoice(a)).invoice!,stamped=fiscalXml();
  f.stamp.mockResolvedValue({ok:true,draft:{stampStatus:'stamped'},...stamped});
  const result=await actOnRecurringInvoice(actor,a.id,{action:'stamp',start:v.start,expectedRevision:v.revision,expectedDraftId:v.draftId,confirm:true});
  expect(result.invoice?.status).toBe('stamped');expect((await getRecurring(actor,a.id)).terms).toEqual(a.terms);
  await prepareRecurringAutomatically(new Date('2030-03-01T18:00:00Z'));
  const later=await getRecurringPreparation(actor,a.id);expect(later.periods[1].invoiceLinked).toBe(false);expect(later.periods[1].draft!.lines[0].sku).toBeNull();
 });
 it('keeps fiscal protection when an XML belongs to another receptor',async()=>{
  const a=await readyInvoice(),v=(await prepareInvoice(a)).invoice!,stamped=fiscalXml(randomUUID(),'XXX010101XXX');
  f.stamp.mockResolvedValue({ok:true,draft:{stampStatus:'stamped'},...stamped});
  await expect(actOnRecurringInvoice(actor,a.id,{action:'stamp',start:v.start,expectedRevision:v.revision,expectedDraftId:v.draftId,confirm:true})).rejects.toMatchObject({status:502});
  expect((await getRecurringInvoice(actor,a.id,v.start))?.status).toBe('stamping');expect((await getRecurringBilling(actor,a.id)).totalLinked).toBe(0);
 });
 it('requires the emission exchange rate for USD and rejects stamping after the issue date changes',async()=>{
  const a=await readyInvoice('USD');await expect(prepareInvoice(a)).rejects.toMatchObject({status:422});
  const v=(await actOnRecurringInvoice(actor,a.id,{action:'prepare',start:'2030-01-31',expectedRevision:0,preparationRevision:4,exchangeRate:'20.1234'})).invoice!;
  expect(f.create.mock.calls[0][0]).toMatchObject({currency:'USD',exchangeRate:'20.1234'});
  vi.setSystemTime(new Date('2030-02-01T18:00:00Z'));
  await expect(actOnRecurringInvoice(actor,a.id,{action:'stamp',start:v.start,expectedRevision:v.revision,expectedDraftId:v.draftId,confirm:true})).rejects.toMatchObject({status:409});
  expect(f.stamp).not.toHaveBeenCalled();
 });
 it('blocks a USD recurring stamp when the issuer local day changes before the central day',async()=>{
  const a=await readyInvoice('USD',false,'77000');
  const v=(await actOnRecurringInvoice(actor,a.id,{action:'prepare',start:'2030-01-31',expectedRevision:0,preparationRevision:4,exchangeRate:'20.1234'})).invoice!;
  vi.setSystemTime(new Date('2030-02-01T05:30:00Z'));
  await expect(actOnRecurringInvoice(actor,a.id,{action:'stamp',start:v.start,expectedRevision:v.revision,expectedDraftId:v.draftId,confirm:true}))
   .rejects.toThrow('La fecha local de expedición no coincide');
  expect(f.stamp).not.toHaveBeenCalled();
 });
 it('sends the reviewed local date with a USD recurring stamp',async()=>{
  const a=await readyInvoice('USD',false,'77000');
  const v=(await actOnRecurringInvoice(actor,a.id,{action:'prepare',start:'2030-01-31',expectedRevision:0,preparationRevision:4,exchangeRate:'20.1234'})).invoice!;
  f.stamp.mockResolvedValue({ok:false,draft:{stampStatus:'rejected'},uuid:null,xmlBase64:null});
  await actOnRecurringInvoice(actor,a.id,{action:'stamp',start:v.start,expectedRevision:v.revision,expectedDraftId:v.draftId,confirm:true});
  expect(f.stamp).toHaveBeenCalledWith(v.draftId,'2030-01-31');
 });
 it('releases a recurring stamp only for a confirmed local date change',async()=>{
  const a=await readyInvoice('USD',false,'77000');
  const v=(await actOnRecurringInvoice(actor,a.id,{action:'prepare',start:'2030-01-31',expectedRevision:0,preparationRevision:4,exchangeRate:'20.1234'})).invoice!;
  f.stamp.mockRejectedValue(new DigestorHttpError('cambio de fecha',422,'LOCAL_ISSUE_DATE_CHANGED'));
  await expect(actOnRecurringInvoice(actor,a.id,{action:'stamp',start:v.start,expectedRevision:v.revision,expectedDraftId:v.draftId,confirm:true})).rejects.toMatchObject({status:409});
  expect((await getRecurringInvoice(actor,a.id,v.start))?.status).toBe('draft');
 });
 it('protects native invoice HTTP mutations and serves the persisted draft PDF without requiring a fabricated proposal',async()=>{
  const a=await readyInvoice(),ctx={params:Promise.resolve({id:a.id})},body={action:'prepare',start:'2030-01-31',expectedRevision:0,preparationRevision:4};
  expect((await invoicePOST(request(body,{origin:'https://evil.example.test'}),ctx)).status).toBe(403);
  expect((await invoicePOST(request(body,{'x-tenant-context':'other'}),ctx)).status).toBe(409);
  expect((await invoicePOST(request({...body,send:true}),ctx)).status).toBe(422);expect(f.create).not.toHaveBeenCalled();
  const response=await invoicePOST(request(body),ctx);expect(response.status).toBe(200);expect((await response.json()).invoice.status).toBe('draft');
  const url=`https://pilot.example.test/api/recurring-services/${a.id}/invoice?start=2030-01-31`;
  const read=await invoiceGET(new Request(url,{headers:{'x-tenant-context':tenantId}}),ctx);expect(read.status).toBe(200);expect((await read.json()).invoice.xmlBase64).toBeUndefined();
  f.pdf.mockResolvedValue(Buffer.from('%PDF-synthetic'));
  const pdf=await invoiceGET(new Request(url+'&document=pdf'),ctx);expect(pdf.status).toBe(200);expect(pdf.headers.get('content-type')).toBe('application/pdf');expect(pdf.headers.get('cache-control')).toBe('no-store');
  expect((await invoiceGET(new Request(url+'&document=xml'),ctx)).status).toBe(404);
  m.auth.mockResolvedValue({userId:null});expect((await invoiceGET(new Request(url+'&document=pdf'),ctx)).status).toBe(401);
 });
 it('automatically prepares one due draft and preserves a manual takeover across retries and the next month',async()=>{
  const {a,work}=await enablePreparation();
  expect(work.periods).toHaveLength(1);expect(work.periods[0].draft).toMatchObject({revision:1,mode:'automatic',status:'pending_review'});
  const taken=await actOnRecurringPreparation(actor,a.id,{action:'takeover',start:'2030-01-31',expectedRevision:1});
  const line={...taken.periods[0].draft!.lines[0],sku:'NP UNO',claveProdServ:'81112501',claveUnidad:'E48',unidad:'Servicio',quantity:'9'};
  const saved=await actOnRecurringPreparation(actor,a.id,{action:'save',start:'2030-01-31',expectedRevision:2,vatRate:'0.16',lines:[line],notes:'Servicio enero 2030.'});
  expect(saved.periods[0].subtotal).toBe('1127.25');
  await prepareRecurringAutomatically(new Date('2030-01-31T18:00:00Z'));
  expect((await getRecurringPreparation(actor,a.id)).periods[0].draft).toEqual(saved.periods[0].draft);
  await prepareRecurringAutomatically(new Date('2030-03-01T18:00:00Z'));
  const later=await getRecurringPreparation(actor,a.id);
  expect(later.periods.map(p=>p.start)).toEqual(['2030-01-31','2030-02-28']);
  expect(later.periods[0].draft!.lines[0].quantity).toBe('9');expect(later.periods[1].draft!.lines[0].quantity).toBe('2');
  expect((await getRecurring(actor,a.id)).terms).toEqual(a.terms);
  const preview=await getRecurringPreview(actor,a.id,'2030-01-31');expect(preview.preparation!.lines[0].sku).toBe('NP UNO');
  expect((await db.query('SELECT * FROM recurring_invoice_links WHERE agreement_id=$1',[a.id])).rows).toHaveLength(0);
  expect((await getRecurringBilling(actor,a.id)).periods[0].subtotal).toBe('1127.25');
  await link(a,await invoice({subtotal:'1127.25'}));
  expect((await getRecurringBilling(actor,a.id)).periods[0].invoice!.subtotal).toBe('1127.25');
 });
 it('allows manual takeover of an unprepared future period without requiring an automatic draft first',async()=>{
  const a=await generate(await state(await create(),'activate'),'2030-01-31',1);
  const work=await actOnRecurringPreparation(actor,a.id,{action:'takeover',start:'2030-01-31',expectedRevision:0});
  expect(work.periods[0].draft).toMatchObject({revision:1,mode:'manual',status:'pending_review'});
 });
 it('offers prior invoice keys after a date-only revision, then prepares a reviewed draft without issuing it',async()=>{
  await db.exec("UPDATE tenants SET fiscal_regime='601',fiscal_zip_code='01000';UPDATE clients SET fiscal_regime='601',zip_code='01000',cfdi_use='G03';");
  let a=await create({...terms(),lines:[{...terms().lines[0],sku:'TEST-LIC'}]});
  const reference={schemaVersion:1,termsRevision:1,issuerRfc:'AAA010101AAA',clientId:'synthetic-client',client:{name:'Cliente sintético',rfc:'BBB010101BBB',regime:'601',zip:'01000',use:'G03'},
   lines:[{lineId:'line-1',sku:'TEST-LIC',description:'Prueba',claveProdServ:'81112501',claveUnidad:'E48',unidad:'Servicio',objetoImp:'02'}],observationPrefix:'Servicio de prueba',
   source:{system:'Factura sintética anterior',uuid:randomUUID(),folio:'TEST-113',previousClaveProdServ:'81112501',evidence:'Datos históricos para revisión'}};
  await db.query("INSERT INTO recurring_events(event_id,tenant_id,agreement_id,event_type,actor_id,payload) VALUES($1,$2,$3,'preview.fiscal_reference',$4,$5::jsonb)",[randomUUID(),tenantId,a.id,actor.actorId,JSON.stringify(reference)]);
  a=await actOnRecurring(actor,{action:'revise',id:a.id,expectedRevision:a.revision,terms:{...a.terms,noticeDays:null}});a=await generate(await state(a,'activate'),'2030-01-31',1);
  let work=await actOnRecurringPreparation(actor,a.id,{action:'takeover',start:'2030-01-31',expectedRevision:0});
  expect(work.periods[0].draft!.lines[0].claveProdServ).toBeNull();
  expect(work.periods[0].fiscalSuggestion).toEqual({sourceFolio:'TEST-113',lines:[{lineId:'line-1',claveProdServ:'81112501',claveUnidad:'E48',unidad:'Servicio'}]});
  const selected={...work.periods[0].draft!.lines[0],claveProdServ:'81112501',claveUnidad:'E48',unidad:'Servicio'};
  work=await actOnRecurringPreparation(actor,a.id,{action:'save_and_approve',start:'2030-01-31',expectedRevision:1,vatRate:'0.16',lines:[selected],notes:'Periodo revisado',paymentMethod:'PUE',paymentForm:'03'});
  expect(work.periods[0].draft).toMatchObject({status:'approved',revision:2});expect(f.create).not.toHaveBeenCalled();
  const invoice=await actOnRecurringInvoice(actor,a.id,{action:'prepare',start:'2030-01-31',expectedRevision:0,preparationRevision:2});
  expect(invoice.invoice?.status).toBe('draft');expect(f.create).toHaveBeenCalledOnce();expect(f.stamp).not.toHaveBeenCalled();expect(mail.send).not.toHaveBeenCalled();
 });
 it.each(['service','recipient','issuer'] as const)('does not suggest prior keys when the %s no longer matches',async changed=>{
  const t={...terms(),lines:[{...terms().lines[0],sku:'TEST-LIC'}]};let a=await create(t);
  const ref={schemaVersion:1,termsRevision:1,issuerRfc:'AAA010101AAA',clientId:'synthetic-client',client:{name:'Cliente sintético',rfc:'BBB010101BBB',regime:'601',zip:'01000',use:'G03'},
   lines:[{lineId:'line-1',sku:'TEST-LIC',description:'Prueba',claveProdServ:'81112501',claveUnidad:'E48',objetoImp:'02'}],observationPrefix:'Servicio',source:{system:'Factura sintética',uuid:randomUUID(),folio:'TEST-1',previousClaveProdServ:'81112501',evidence:'Prueba'}};
  await db.query("INSERT INTO recurring_events(event_id,tenant_id,agreement_id,event_type,actor_id,payload) VALUES($1,$2,$3,'preview.fiscal_reference',$4,$5::jsonb)",[randomUUID(),tenantId,a.id,actor.actorId,JSON.stringify(ref)]);
  a=await actOnRecurring(actor,{action:'revise',id:a.id,expectedRevision:a.revision,terms:{...a.terms,...(changed==='service'?{lines:[{...a.terms.lines[0],description:'Otro servicio'}]}:{noticeDays:null})}});
  if(changed==='recipient')await db.query("UPDATE clients SET rfc='XXX010101XXX' WHERE client_id='synthetic-client'");
  if(changed==='issuer')await db.query("UPDATE tenants SET rfc='CCC010101CCC' WHERE tenant_id=$1",[tenantId]);
  a=await generate(await state(a,'activate'),'2030-01-31',1);
  const work=await actOnRecurringPreparation(actor,a.id,{action:'takeover',start:'2030-01-31',expectedRevision:0});expect(work.periods[0].fiscalSuggestion).toBeUndefined();
  if(changed==='issuer')await db.query("UPDATE tenants SET rfc='AAA010101AAA' WHERE tenant_id=$1",[tenantId]);
 });
 it('does not persist edits or approval when a combined save and validation is incomplete',async()=>{
  const a=await generate(await state(await create(),'activate'),'2030-01-31',1);
  const work=await actOnRecurringPreparation(actor,a.id,{action:'takeover',start:'2030-01-31',expectedRevision:0}),draft=work.periods[0].draft!;
  await expect(actOnRecurringPreparation(actor,a.id,{action:'save_and_approve',start:draft.start,expectedRevision:draft.revision,vatRate:draft.vatRate,lines:draft.lines,notes:'No debe guardarse',paymentMethod:'PUE',paymentForm:'03'})).rejects.toMatchObject({status:422});
  expect((await getRecurringPreparation(actor,a.id)).periods[0].draft).toEqual(draft);
 });
 it('requires a reviewed payment method and form before validating a complete draft',async()=>{
  const {a}=await enablePreparation();const work=await actOnRecurringPreparation(actor,a.id,{action:'takeover',start:'2030-01-31',expectedRevision:1});
  const lines=work.periods[0].draft!.lines.map(l=>({...l,sku:'NP 01',claveProdServ:'81112501',claveUnidad:'E48'}));
  await actOnRecurringPreparation(actor,a.id,{action:'save',start:'2030-01-31',expectedRevision:2,vatRate:'0.16',lines,notes:'Enero',paymentMethod:null,paymentForm:null});
  await expect(actOnRecurringPreparation(actor,a.id,{action:'approve',start:'2030-01-31',expectedRevision:3})).rejects.toMatchObject({status:422});
  expect((await getRecurringPreparation(actor,a.id)).periods[0].draft).toMatchObject({status:'pending_review',paymentMethod:null,paymentForm:null,revision:3});
 });
 it('withdraws prior approval on takeover, rejects stale changes and keeps a version history',async()=>{
  const {a}=await enablePreparation();
  let work=await actOnRecurringPreparation(actor,a.id,{action:'takeover',start:'2030-01-31',expectedRevision:1});
  const lines=work.periods[0].draft!.lines.map(l=>({...l,sku:'NP 01',claveProdServ:'81112501',claveUnidad:'E48'}));
  work=await actOnRecurringPreparation(actor,a.id,{action:'save',start:'2030-01-31',expectedRevision:2,lines,vatRate:'0.16',notes:'Servicio del mes'});
  work=await actOnRecurringPreparation(actor,a.id,{action:'approve',start:'2030-01-31',expectedRevision:3});
  expect(work.periods[0].draft).toMatchObject({status:'approved',revision:4,approvedBy:actor.actorId});
  await expect(actOnRecurringPreparation(actor,a.id,{action:'takeover',start:'2030-01-31',expectedRevision:3})).rejects.toMatchObject({status:409});
  work=await actOnRecurringPreparation(actor,a.id,{action:'takeover',start:'2030-01-31',expectedRevision:4});
  expect(work.periods[0].draft).toMatchObject({status:'pending_review',revision:5,approvedAt:null,approvedBy:null});
  expect((await db.query("SELECT * FROM recurring_events WHERE agreement_id=$1 AND event_type='period.preparation'",[a.id])).rows).toHaveLength(5);
 });
 it('blocks edits to a linked fiscal document and rejects automatic-send injection at the HTTP boundary',async()=>{
  const {a}=await enablePreparation();await link(a,await invoice());
  await expect(actOnRecurringPreparation(actor,a.id,{action:'takeover',start:'2030-01-31',expectedRevision:1})).rejects.toMatchObject({status:409});
  const request=new Request(`https://pilot.example.test/api/recurring-services/${a.id}/preparation`,{method:'POST',headers:{origin:'https://pilot.example.test','x-tenant-context':tenantId,'content-type':'application/json'},body:JSON.stringify({action:'policy',expectedAgreementRevision:a.revision,expectedPolicyRevision:1,policy:{enabled:true,vatRate:'0.16',automaticSend:true}})});
  expect((await preparationPOST(request,{params:Promise.resolve({id:a.id})})).status).toBe(422);
  const foreign=new Request(`https://pilot.example.test/api/recurring-services/${a.id}/preparation`,{headers:{'x-tenant-context':'other'}});
  expect((await preparationGET(foreign,{params:Promise.resolve({id:a.id})})).status).toBe(409);
 });
 it('invalidates review when the source changes and never overwrites a saved manual draft',async()=>{
  const {a}=await enablePreparation();
  const taken=await actOnRecurringPreparation(actor,a.id,{action:'takeover',start:'2030-01-31',expectedRevision:1});
  await db.query("UPDATE clients SET company='Nuevo nombre' WHERE client_id='synthetic-client'");
  try{
   const work=await getRecurringPreparation(actor,a.id);expect(work.periods[0].sourceChanged).toBe(true);
   expect(work.periods[0].draft).toEqual(taken.periods[0].draft);
   await expect(actOnRecurringPreparation(actor,a.id,{action:'approve',start:'2030-01-31',expectedRevision:2})).rejects.toMatchObject({status:409});
  }finally{await db.query("UPDATE clients SET company='Cliente sintético' WHERE client_id='synthetic-client'");}
 });
 it('refuses a disabled scheduler and rolls back draft changes when audit persistence fails',async()=>{
  const {a}=await enablePreparation();vi.stubEnv('COTIZA_RECURRING_AUTO_PREPARE_ENABLED','false');
  await expect(prepareRecurringAutomatically()).rejects.toMatchObject({status:404});
  failAudit=true;await expect(actOnRecurringPreparation(actor,a.id,{action:'takeover',start:'2030-01-31',expectedRevision:1})).rejects.toThrow();failAudit=false;
  expect((await getRecurringPreparation(actor,a.id)).periods[0].draft!.revision).toBe(1);
 });
 it('persists an approximate historical start separately from the first tracked month and preserves both in future revisions',async()=>{
  const t:RecurringTerms={...terms(),startsOn:null,endsOn:null,anchorDay:1,trackingStartsOn:'2030-12-01',effectiveFrom:'2030-12-01',commercialOrigin:{kind:'existing_service',serviceReference:'BEFORE-2024',originalSaleReference:''},serviceHistory:{startedBefore:'2024-01-01',evidence:'Usuario declara servicio anterior a 2024'}};
  const active=await state(await create(t),'activate');
  expect(active.terms.startsOn).toBeNull();expect(active.renewalReview.state).toBe('open_ended');
  const planned=await generate(active,'2030-12-01',1);expect(planned.periods.map(p=>p.start)).toEqual(['2030-12-01']);
  await expect(generate(active,'2023-12-01',1)).rejects.toMatchObject({status:422});
  const revised=await actOnRecurring(actor,{action:'revise',id:active.id,expectedRevision:active.revision,terms:{...t,effectiveFrom:'2031-01-01',lines:[{...t.lines[0],quantity:'3'}]}});
  expect((await generate(revised,'2031-01-01',1)).periods).toHaveLength(2);
  expect((await getRecurring(actor,active.id)).terms).toMatchObject({startsOn:null,trackingStartsOn:'2030-12-01',serviceHistory:t.serviceHistory});
  await expect(actOnRecurring(actor,{action:'revise',id:revised.id,expectedRevision:revised.revision,terms:{...revised.terms,trackingStartsOn:'2030-11-01',effectiveFrom:'2031-02-01'}})).rejects.toMatchObject({status:409});
  const versions=(await db.query('SELECT snapshot FROM recurring_agreement_versions WHERE agreement_id=$1 ORDER BY terms_revision',[active.id])).rows.map(r=>r.snapshot as RecurringTerms);
  expect(versions.every(v=>v.startsOn===null&&v.serviceHistory?.startedBefore==='2024-01-01')).toBe(true);
 });
 it('keeps monthly continuity, price revisions and invoice history in one existing service without adding sales',async()=>{
  const salesBefore=(await db.query('SELECT * FROM opportunities ORDER BY opportunity_id')).rows;
  const origin={kind:'existing_service' as const,serviceReference:'SERVICIO-001',originalSaleReference:''};
  const a=await state(await create({...terms(),commercialOrigin:origin}),'activate');
  await generate(a,'2030-01-31',1);const source=await invoice();await link(a,source);
  const revised=await actOnRecurring(actor,{action:'revise',id:a.id,expectedRevision:a.revision,terms:{...a.terms,effectiveFrom:'2030-02-28',lines:[{...a.terms.lines[0],quantity:'3'}]}});
  await generate(revised,'2030-02-28',2);await generate(revised,'2030-02-28',2);
  const current=await getRecurring(actor,a.id),billing=await getRecurringBilling(actor,a.id);
  expect(current.number).toBe(a.number);expect(current.periods).toHaveLength(3);
  expect(billing.periods.map(p=>p.subtotal)).toEqual(['250.50','375.75','375.75']);
  expect(billing.periods[0].invoice?.uuid).toBe(source.uuid);
  expect((await db.query('SELECT * FROM opportunities ORDER BY opportunity_id')).rows).toEqual(salesBefore);
  expect((await db.query('SELECT snapshot FROM recurring_agreement_versions WHERE agreement_id=$1 ORDER BY terms_revision',[a.id])).rows.map(r=>(r.snapshot as RecurringTerms).commercialOrigin)).toEqual([origin,origin]);
  expect((await db.query("SELECT payload FROM recurring_events WHERE agreement_id=$1 AND event_type='agreement.created'",[a.id])).rows[0].payload).toMatchObject({commercialOrigin:origin});
 });
 it('rejects a second agreement for the same client and stable reference even when its title and price differ',async()=>{
  const original=await create({...terms(),commercialOrigin:{kind:'existing_service',serviceReference:' servicio   estable ',originalSaleReference:''}});
  await expect(create({...terms(),title:'Otra descripción',lines:[{...terms().lines[0],unitPrice:'150'}],commercialOrigin:{kind:'accepted_sale',serviceReference:'SERVICIO ESTABLE',originalSaleReference:'Propuesta distinta'}})).rejects.toMatchObject({status:409});
  const draft=await create({...terms(),title:'Borrador por clasificar'});
  await expect(actOnRecurring(actor,{action:'revise',id:draft.id,expectedRevision:draft.revision,terms:{...draft.terms,commercialOrigin:original.terms.commercialOrigin}})).rejects.toMatchObject({status:409});
  const other=await create({...terms(),clientId:'same-tenant-other-client',commercialOrigin:original.terms.commercialOrigin});expect(other.id).not.toBe(original.id);
 });
 it('requires the chosen origin details before activation and preserves them once active',async()=>{
  const draft=await create({...terms(),commercialOrigin:{kind:'existing_service',serviceReference:'',originalSaleReference:''}});
  await expect(state(draft,'activate')).rejects.toMatchObject({status:422});
  const sale=await create({...terms(),commercialOrigin:{kind:'accepted_sale',serviceReference:'VENTA-001',originalSaleReference:''}});
  await expect(state(sale,'activate')).rejects.toMatchObject({status:422});
  const active=await state(await create({...terms(),commercialOrigin:{kind:'existing_service',serviceReference:'FIJO-001',originalSaleReference:''}}),'activate');
  await expect(actOnRecurring(actor,{action:'revise',id:active.id,expectedRevision:active.revision,terms:{...active.terms,effectiveFrom:'2030-02-28',commercialOrigin:{...active.terms.commercialOrigin!,serviceReference:'CAMBIADO'}}})).rejects.toMatchObject({status:409});
 });
 it('links an existing invoice to its explicit period through HTTP without issuing documents or modifying the sale',async()=>{
  const a=await generate(await state(await create(),'activate')),source=await invoice();
  const before=(await db.query('SELECT * FROM proposals WHERE proposal_id=$1',[source.proposalId])).rows[0];
  const response=await billingPOST(new Request(`https://pilot.example.test/api/recurring-services/${a.id}/billing`,{method:'POST',headers:{origin:'https://pilot.example.test','x-tenant-context':tenantId},body:JSON.stringify({action:'link',expectedRevision:a.revision,start:'2030-01-31',end:'2030-02-28',expectedUuid:source.uuid,proposalId:source.proposalId,replacesId:null,evidence:'Factura del periodo de enero'})}),{params:Promise.resolve({id:a.id})});
  expect(response.status).toBe(200);const data=await response.json();expect(data).toMatchObject({totalPeriods:3,totalLinked:1,nextUnlinkedStart:'2030-02-28'});
  expect(data.periods[0].invoice).toMatchObject({uuid:source.uuid,subtotal:'250.50',fiscalState:'unverified'});
  expect((await db.query('SELECT * FROM proposals WHERE proposal_id=$1',[source.proposalId])).rows[0]).toEqual(before);expect(m.observation).not.toHaveBeenCalled();
 });
 it('recovers the same invoice link on retry and prevents reuse in a second month or agreement',async()=>{
  const a=await generate(await state(await create(),'activate')),source=await invoice(),first=await link(a,source);
  expect((await link(a,source)).periods[0].invoice?.id).toBe(first.periods[0].invoice?.id);
  await expect(link(a,source,'2030-02-28','2030-03-31')).rejects.toMatchObject({status:409});
  const other=await generate(await state(await create({...terms(),title:'Otro contrato'}),'activate'));await expect(link(other,source)).rejects.toMatchObject({status:409});
 });
 it('rejects another client, tenant, mismatched UUID, currency, subtotal and malformed invoice',async()=>{
  const a=await generate(await state(await create(),'activate'));
  for(const options of [{clientId:'same-tenant-other-client'},{clientId:'foreign',owner:'other'},{subtotal:'100.00'},{currency:'USD'},{xml:'<invalid/>'},{xml:INVOICE_XML.replace('AAA010101AAA','CCC010101CCC')}])await expect(link(a,await invoice(options))).rejects.toThrow();
  const source=await invoice();await expect(link(a,{...source,uuid:randomUUID()})).rejects.toMatchObject({status:422});
 });
 it('requires confirmed cancellation before a replacement and retains both invoice links',async()=>{
  const a=await generate(await state(await create(),'activate')),source=await invoice(),first=await link(a,source),replacement=await invoice();
  const oldId=first.periods[0].invoice!.id;
  await expect(link(a,replacement,'2030-01-31','2030-02-28',oldId)).rejects.toMatchObject({status:409});
  m.observation.mockResolvedValue({fiscalState:'cancelled',satCheckedAt:new Date().toISOString(),replacementUuid:replacement.uuid,detail:{synthetic:true}});
  await actOnRecurringBilling(actor,a.id,{action:'refresh',linkId:oldId,expectedRevision:a.revision});
  await expect(link(a,await invoice(),'2030-01-31','2030-02-28',oldId)).rejects.toMatchObject({status:422});
  const result=await link(a,replacement,'2030-01-31','2030-02-28',oldId);expect(result.totalLinked).toBe(1);expect(result.periods[0].invoice).toMatchObject({uuid:replacement.uuid,replacesId:oldId,historyCount:2});expect(result.periods[0].priorInvoices?.[0].uuid).toBe(source.uuid);
  expect((await db.query('SELECT * FROM recurring_invoice_links WHERE agreement_id=$1',[a.id])).rows).toHaveLength(2);
  await expect(db.query('UPDATE recurring_invoice_links SET evidence=$1 WHERE link_id=$2',['Reescritura',oldId])).rejects.toThrow('append-only');
 });
 it('rolls back a link if its event cannot be recorded and refuses stale revisions or unregistered coverage',async()=>{
  const a=await generate(await state(await create(),'activate')),source=await invoice();
  failAudit=true;await expect(link(a,source)).rejects.toThrow();failAudit=false;expect((await getRecurringBilling(actor,a.id)).totalLinked).toBe(0);
  await expect(link({...a,revision:1},source)).rejects.toMatchObject({status:409});await expect(link(a,source,'2029-12-31','2030-01-31')).rejects.toMatchObject({status:422});
 });
 it('protects billing reads at the HTTP identity and tenant boundaries',async()=>{
  const a=await create();const url=`https://pilot.example.test/api/recurring-services/${a.id}/billing`;
  expect((await billingGET(new Request(url,{headers:{'x-tenant-context':'other'}}),{params:Promise.resolve({id:a.id})})).status).toBe(409);
  m.auth.mockResolvedValue({userId:null});expect((await billingGET(new Request(url),{params:Promise.resolve({id:a.id})})).status).toBe(401);
 });
 it('rejects unsupported modalities through HTTP without recording an agreement',async()=>{
  const before=(await db.query('SELECT count(*) AS total FROM recurring_agreements')).rows[0].total;
  const response=await POST(request({action:'create',requestId:randomUUID(),terms:{...terms(),contractKind:'fixed_term',cadence:'monthly'}}));
  expect(response.status).toBe(422);
  expect((await db.query('SELECT count(*) AS total FROM recurring_agreements')).rows[0].total).toBe(before);
 });
 it('persists invoice-only preferences and the assigned administrator without making receipts a requirement',async()=>{
  const t={...terms(),commercialNotes:'Cambios de precio con aviso previo',documents:{invoice:true,collectionNotice:false,paymentReceipt:false,delivery:'assigned_contact' as const,recipientContactId:'billing-contact'}};
  const response=await POST(request({action:'create',requestId:randomUUID(),terms:t}));
  expect(response.status).toBe(200);const a=(await response.json()).agreement;
  const active=await state(a,'activate');expect(active.missing).toEqual([]);
  const planned=await generate(active);expect(planned.periods).toHaveLength(3);
  expect((await getRecurring(actor,a.id)).terms).toEqual(t);
  expect((await db.query('SELECT snapshot FROM recurring_agreement_versions WHERE agreement_id=$1',[a.id])).rows[0].snapshot).toEqual(t);
  expect(planned.periods.every(p=>p.state==='planned')).toBe(true);
 });
 it('searches active accounts by name or RFC without exposing another tenant or changing agreements',async()=>{
  await db.exec("UPDATE clients SET rfc='PAA190121DQ2' WHERE client_id='synthetic-client';UPDATE clients SET active=false WHERE client_id='same-tenant-other-client'");
  const url='https://pilot.example.test/api/recurring-services?';
  const read=async(query:string,selectedClientId='synthetic-client')=>GET(new Request(url+new URLSearchParams({clientsOnly:query,selectedClientId}),{headers:{'x-tenant-context':tenantId}}));
  const before=(await db.query('SELECT count(*) FROM recurring_events')).rows;
  const byRfc=await read('paa190121');expect(byRfc.status).toBe(200);expect(byRfc.headers.get('cache-control')).toBe('no-store');
  expect((await byRfc.json()).clients).toEqual([{id:'synthetic-client',name:'Cliente sintético',rfc:'PAA190121DQ2'}]);
  const empty=await (await read('Otro cliente','foreign')).json();expect(empty.clients).toEqual([]);expect(empty.selectedClient).toBeNull();
  const noMatch=await (await read('Segundo')).json();expect(noMatch.clients).toEqual([]);expect(noMatch.selectedClient.id).toBe('synthetic-client');
  expect((await read('x'.repeat(151))).status).toBe(422);
  expect((await db.query('SELECT count(*) FROM recurring_events')).rows).toEqual(before);
  m.context.mockResolvedValue({id:'other',slug:'other',authMode:'clerk',userId:actor.actorId});expect((await read('')).status).toBe(404);
 });
 it('returns only contacts of the active client in the authorized company and rejects foreign assignments',async()=>{
  const url='https://pilot.example.test/api/recurring-services?contactsFor=';
  const response=await GET(new Request(url+'synthetic-client',{headers:{'x-tenant-context':tenantId}}));
  expect(response.status).toBe(200);expect((await response.json()).contacts.map((c:{id:string})=>c.id).sort()).toEqual(['billing-contact','primary']);
  expect((await GET(new Request(url+'foreign',{headers:{'x-tenant-context':tenantId}}))).status).toBe(422);
  for(const recipientContactId of ['foreign-contact','other-client-contact','without-email']) {
   await expect(create({...terms(),documents:{invoice:true,collectionNotice:false,paymentReceipt:false,delivery:'assigned_contact',recipientContactId}})).rejects.toMatchObject({status:422});
  }
 });
 it('allows a draft before assigning its administrator and revalidates the saved contact on activation',async()=>{
  const documents={invoice:true,collectionNotice:false,paymentReceipt:false,delivery:'assigned_contact' as const,recipientContactId:null as string|null};
  const incomplete=await create({...terms(),documents});expect(incomplete.missing).toContain('Administrador destinatario');
  await expect(state(incomplete,'activate')).rejects.toMatchObject({status:422});
  const a=await create({...terms(),title:'Destinatario por revalidar',documents:{...documents,recipientContactId:'billing-contact'}});
  await db.query("UPDATE client_contacts SET email=NULL WHERE contact_id='billing-contact'");
  try {await expect(state(a,'activate')).rejects.toMatchObject({status:422});}
  finally {await db.query("UPDATE client_contacts SET email='billing@example.test' WHERE contact_id='billing-contact'");}
 });
 it('registers the annual period once without implicitly renewing or billing',async()=>{
  const a=await state(await create({...terms(),contractKind:'fixed_term',cadence:'annual'}),'activate');
  const b=await generate(a,a.terms.startsOn!,12);
  expect(b.periods).toHaveLength(1);expect(b.periods[0]).toMatchObject({start:'2030-01-31',end:'2031-01-31',state:'planned'});
  expect((await generate(a,a.terms.startsOn!,12)).periods).toEqual(b.periods);
  await expect(generate(a,a.terms.endsOn!,1)).rejects.toMatchObject({status:422});
 });
 it('creates once on retry and rejects changed payload for the same key',async()=>{const key=randomUUID(),a=await create(terms(),key);expect((await create(terms(),key)).id).toBe(a.id);await expect(create({...terms(),title:'Contenido distinto'},key)).rejects.toMatchObject({status:409});expect(a.number).toMatch(/^SR-\d{10}$/);});
 it('rejects identical initial terms under a different intake key',async()=>{const a=await create();await expect(create()).rejects.toMatchObject({status:409});expect((await listRecurring(actor)).agreements.filter(v=>v.id===a.id)).toHaveLength(1);});
 it('resumes annual planning today without extending or duplicating its original coverage',async()=>{
  vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2030-06-15T18:00:00Z'));
  let a=await state(await create({...terms(),contractKind:'fixed_term',cadence:'annual'}),'activate');
  a=await generate(a,a.terms.startsOn!,12);a=await state(a,'pause');
  await expect(actOnRecurring(actor,{action:'resume',id:a.id,expectedRevision:a.revision,resumeOn:'2030-06-16',evidence:'Sin programación implícita'})).rejects.toMatchObject({status:409});
  const response=await POST(request({action:'resume',id:a.id,expectedRevision:a.revision,resumeOn:'2030-06-15',evidence:'Reanudar planeación anual'}));
  expect(response.status).toBe(200);a=(await response.json()).agreement;
  const resumed=await generate(a,a.terms.startsOn!,12);
  expect(resumed.status).toBe('active');expect(resumed.terms.endsOn).toBe('2031-01-31');
  expect(resumed.periods).toHaveLength(1);expect(resumed.periods[0]).toMatchObject({start:'2030-01-31',end:'2031-01-31',state:'planned'});
  const events=(await db.query("SELECT payload FROM recurring_events WHERE agreement_id=$1 AND event_type='agreement.resume'",[a.id])).rows;
  expect(events[0].payload).toMatchObject({resumeOn:'2030-06-15',planningOnly:true});
 });
 it('keeps incomplete drafts and refuses activation or a foreign client',async()=>{const a=await create({...terms(),clientId:null,lines:[]});await expect(state(a,'activate')).rejects.toMatchObject({status:422});await expect(create({...terms(),clientId:'foreign'})).rejects.toMatchObject({status:422});});
 it('plans canonical periods exactly once and preserves revision on retry',async()=>{const a=await state(await create(),'activate'),b=await generate(a);expect(b.periods.map(p=>p.end)).toEqual(['2030-02-28','2030-03-31','2030-04-30']);expect((await generate(a)).periods).toEqual(b.periods);expect(b.revision).toBe(a.revision);expect((await listRecurring(actor)).agreements.find(v=>v.id===a.id)?.periods).toEqual(b.periods);});
 it('enforces optimistic revisions and explicit pause/resume floor',async()=>{const a=await state(await create(),'activate');await expect(state({...a,revision:1},'pause')).rejects.toMatchObject({status:409});const p=await state(a,'pause');await expect(generate(p)).rejects.toMatchObject({status:409});const resumed=await actOnRecurring(actor,{action:'resume',id:p.id,expectedRevision:p.revision,resumeOn:'2030-03-31',evidence:'Reanudación acordada'});await expect(generate(resumed)).rejects.toMatchObject({status:409});expect((await generate(resumed,'2030-03-31',1)).periods).toHaveLength(1);});
 it('appends future terms without rewriting existing periods',async()=>{let a=await state(await create(),'activate');a=await generate(a,'2030-01-31',1);const changed={...a.terms,effectiveFrom:'2030-03-31',dueDays:20,lines:[{...a.terms.lines[0],unitPrice:'200'}]};a=await actOnRecurring(actor,{action:'revise',id:a.id,expectedRevision:a.revision,terms:changed});const b=await generate(a,'2030-02-28',2);expect(b.periods.map(p=>p.termsRevision)).toEqual([1,1,2]);expect(b.periods[2].dueOn).toBe('2030-04-20');expect(b.periods[0].dueOn).toBe('2030-02-10');});
 it('rejects schedule changes and revisions into already planned coverage',async()=>{let a=await state(await create(),'activate');a=await generate(a);await expect(actOnRecurring(actor,{action:'revise',id:a.id,expectedRevision:a.revision,terms:{...a.terms,anchorDay:15,effectiveFrom:'2030-05-31'}})).rejects.toMatchObject({status:409});await expect(actOnRecurring(actor,{action:'revise',id:a.id,expectedRevision:a.revision,terms:{...a.terms,effectiveFrom:'2030-02-28'}})).rejects.toMatchObject({status:409});});
 it('rejects a terms revision beyond the contract end',async()=>{const a=await state(await create(),'activate');await expect(actOnRecurring(actor,{action:'revise',id:a.id,expectedRevision:a.revision,terms:{...a.terms,effectiveFrom:a.terms.endsOn}})).rejects.toMatchObject({status:422});});
 it('saves and activates a draft atomically using its existing acceptance reference',async()=>{
  const a=await create({...terms(),basis:null,dueDays:null});
  const next={...a.terms,basis:'advance' as const,dueDays:1,endsOn:null,effectiveFrom:'2029-01-01'};
  const response=await POST(request({action:'activate',id:a.id,expectedRevision:a.revision,terms:next}));
  expect(response.status).toBe(200);const active=(await response.json()).agreement;
  expect(active.status).toBe('active');expect(active.terms).toEqual(next);expect(active.revision).toBe(a.revision+1);expect(active.periods).toEqual([]);
  const versions=(await db.query('SELECT snapshot FROM recurring_agreement_versions WHERE agreement_id=$1 ORDER BY terms_revision',[a.id])).rows;
  expect(versions.map(v=>v.snapshot)).toEqual([a.terms,next]);
  const audit=(await db.query("SELECT payload FROM recurring_events WHERE agreement_id=$1 AND event_type='agreement.activate'",[a.id])).rows;
  expect(audit[0].payload).toMatchObject({evidence:a.terms.acceptanceEvidence});
 });
 it('keeps draft edits and activation together when validation or audit fails',async()=>{
  const a=await create(),changed={...a.terms,title:'Cambio al activar'};
  expect((await POST(request({action:'activate',id:a.id,expectedRevision:a.revision,terms:{...changed,effectiveFrom:'2030-02-28'}}))).status).toBe(422);
  expect((await getRecurring(actor,a.id)).terms).toEqual(a.terms);
  failAudit=true;expect((await POST(request({action:'activate',id:a.id,expectedRevision:a.revision,terms:changed}))).status).toBe(503);failAudit=false;
  expect(await getRecurring(actor,a.id)).toMatchObject({status:'draft',revision:a.revision,terms:a.terms});
  expect((await db.query('SELECT * FROM recurring_agreement_versions WHERE agreement_id=$1',[a.id])).rows).toHaveLength(1);
 });
 it('rolls back revisions and versions if the event cannot be appended',async()=>{const a=await create();failAudit=true;await expect(actOnRecurring(actor,{action:'revise',id:a.id,expectedRevision:a.revision,terms:{...a.terms,title:'No debe guardarse'}})).rejects.toThrow();failAudit=false;expect((await getRecurring(actor,a.id)).terms.title).toBe(a.terms.title);expect((await db.query('SELECT * FROM recurring_agreement_versions WHERE agreement_id=$1',[a.id])).rows).toHaveLength(1);});
 it('closes the agreement and prevents further changes',async()=>{const a=await state(await create(),'end');await expect(state(a,'activate')).rejects.toMatchObject({status:409});await expect(generate(a)).rejects.toMatchObject({status:409});expect((await getRecurring(actor,a.id)).status).toBe('ended');});
 it('derives renewal review on authorized reads without recording events or changing status',async()=>{
  const a=await state(await create(),'activate');
  const before=(await db.query('SELECT count(*) AS total FROM recurring_events')).rows[0].total;
  const loaded=await getRecurring(actor,a.id);
  expect(loaded.renewalReview).toMatchObject({timezone:'America/Mexico_City',endsOn:'2031-01-31',lastCoveredOn:'2031-01-30',noticeOn:'2031-01-01'});
  const response=await GET(new Request('https://pilot.example.test/api/recurring-services',{headers:{'x-tenant-context':tenantId}}));
  expect(response.status).toBe(200);
  expect((await response.json()).agreements.find((v:RecurringView)=>v.id===a.id).renewalReview).toEqual(loaded.renewalReview);
  expect((await db.query('SELECT count(*) AS total FROM recurring_events')).rows[0].total).toBe(before);
  expect(loaded.status).toBe('active');
 });
 it.each(['disabled','revoked','inactive','role','foreign-tenant','not-allowlisted'])('revalidates access: %s',async reason=>{if(reason==='disabled')vi.stubEnv('COTIZA_RECURRING_ENABLED','false');if(reason==='revoked')await db.exec('UPDATE tenant_capabilities SET enabled=false');if(reason==='inactive')await db.exec('UPDATE app_users SET active=false');if(reason==='role')await db.exec("UPDATE app_users SET role='seller'");if(reason==='not-allowlisted')vi.stubEnv('COTIZA_RECURRING_OPERATOR_IDS','someone-else');await expect(listRecurring({...actor,tenantId:reason==='foreign-tenant'?'other':tenantId})).rejects.toMatchObject({status:404});});
 it('rejects mutations at the HTTP authentication, tenant and origin boundaries',async()=>{const body={action:'create',requestId:randomUUID(),terms:terms()};expect((await POST(request(body,{origin:'https://evil.example.test'}))).status).toBe(403);expect((await POST(request(body,{'x-tenant-context':'other'}))).status).toBe(409);m.context.mockResolvedValue({id:tenantId,slug:'sys',authMode:'bootstrap',userId:actor.actorId});expect((await POST(request(body))).status).toBe(404);m.auth.mockResolvedValue({userId:null});expect((await POST(request(body))).status).toBe(401);});
 it('passes real HTTP validation, persistence and request recovery',async()=>{const key=randomUUID();const response=await POST(request({action:'create',requestId:key,terms:terms()}));expect(response.status).toBe(200);const {agreement}=await response.json();const recovered=await GET(new Request(`https://pilot.example.test/api/recurring-services?requestId=${key}`,{headers:{'x-tenant-context':tenantId}}));expect((await recovered.json()).agreement.id).toBe(agreement.id);expect((await POST(request({action:'create',requestId:key,terms:{...terms(),unexpected:1}}))).status).toBe(422);});
 it('enforces SQL overlap, append-only history and client tenant foreign key',async()=>{const a=await generate(await state(await create(),'activate'),'2030-01-31',1);await expect(db.query('UPDATE recurring_agreement_versions SET snapshot=snapshot WHERE agreement_id=$1',[a.id])).rejects.toThrow('append-only');await expect(db.exec('TRUNCATE recurring_events')).rejects.toThrow('append-only');await expect(db.query('UPDATE recurring_agreements SET client_id=$1 WHERE agreement_id=$2',['foreign',a.id])).rejects.toThrow();await expect(db.query(`INSERT INTO recurring_periods(tenant_id,agreement_id,coverage_start,coverage_end,prepare_on,due_on,terms_revision,created_by) VALUES($1,$2,'2030-02-01','2030-03-01','2030-02-01','2030-02-01',1,'test')`,[tenantId,a.id])).rejects.toThrow('overlap');});
 it('hides all recurring rows without the explicit tenant SQL scope for a non-superuser',async()=>{await create();await db.exec('CREATE ROLE recurring_test_reader;GRANT SELECT ON recurring_agreements TO recurring_test_reader;SET ROLE recurring_test_reader;');try{expect((await db.query('SELECT * FROM recurring_agreements')).rows).toHaveLength(0);await db.query("SELECT set_config('app.recurring_tenant_id',$1,false)",[tenantId]);expect((await db.query('SELECT * FROM recurring_agreements')).rows.length).toBeGreaterThan(0);await db.query("SELECT set_config('app.recurring_tenant_id','other',false)");expect((await db.query('SELECT * FROM recurring_agreements')).rows).toHaveLength(0);}finally{await db.exec("RESET ROLE;SELECT set_config('app.recurring_tenant_id','',false)");}});
 describe.skipIf(!postgres)('independent PostgreSQL backends and restricted runtime role',()=>{
  it('dispatches one email for simultaneous confirmations of the same invoice and contact',async()=>{
   const a=await stampedForDelivery(),view=await getRecurringInvoiceDelivery(actor,a.id,'2030-01-31');
   const action={start:'2030-01-31',confirmationKey:view.confirmationKey,confirm:true};
   const results=await Promise.allSettled([sendRecurringInvoice(actor,a.id,action),sendRecurringInvoice(actor,a.id,action)]);
   expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);expect(mail.send).toHaveBeenCalledTimes(1);
   expect((await getRecurringInvoiceDelivery(actor,a.id,'2030-01-31')).delivery?.status).toBe('sent');
  });
  it('serializes competing fiscal preparations without replacing the winning draft',async()=>{
   const a=await readyInvoice();const results=await Promise.allSettled([prepareInvoice(a),prepareInvoice(a)]);
   expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);expect(f.create).toHaveBeenCalledTimes(1);
   expect((await getRecurringInvoice(actor,a.id,'2030-01-31'))?.status).toBe('draft');
  });
  it('submits only one stamp when the same reviewed monthly invoice is confirmed twice',async()=>{
   const a=await readyInvoice(),v=(await prepareInvoice(a)).invoice!,stamped=fiscalXml();
   f.stamp.mockResolvedValue({ok:true,draft:{stampStatus:'stamped'},...stamped});
   const action={action:'stamp',start:v.start,expectedRevision:v.revision,expectedDraftId:v.draftId,confirm:true};
   const results=await Promise.allSettled([actOnRecurringInvoice(actor,a.id,action),actOnRecurringInvoice(actor,a.id,action)]);
   expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);expect(f.stamp).toHaveBeenCalledTimes(1);
   expect((await getRecurringBilling(actor,a.id)).totalLinked).toBe(1);
  });
  it('serializes simultaneous automatic preparation without duplicate periods or rewritten drafts',async()=>{
   const {a}=await enablePreparation();
   await Promise.all([prepareRecurringAutomatically(new Date('2030-03-01T18:00:00Z')),prepareRecurringAutomatically(new Date('2030-03-01T18:00:00Z'))]);
   const work=await getRecurringPreparation(actor,a.id);expect(work.periods).toHaveLength(2);
   expect(work.periods.every(p=>p.draft?.revision===1)).toBe(true);
   expect((await db.query("SELECT * FROM recurring_events WHERE agreement_id=$1 AND event_type='period.preparation'",[a.id])).rows).toHaveLength(2);
  });
  it('serializes concurrent intake of the same service with different request keys and prices',async()=>{
   const commercialOrigin={kind:'existing_service' as const,serviceReference:'CONCURRENT-SERVICE',originalSaleReference:''};
   const results=await Promise.allSettled([create({...terms(),commercialOrigin}),create({...terms(),title:'Otra alta simultánea',commercialOrigin,lines:[{...terms().lines[0],unitPrice:'150'}]})]);
   expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);expect(results.filter(r=>r.status==='rejected')).toHaveLength(1);
  });
  it('serializes competing invoices for one period and enforces invoice-link RLS',async()=>{
   const a=await generate(await state(await create(),'activate')),one=await invoice(),two=await invoice();
   const results=await Promise.allSettled([link(a,one),link(a,two)]);expect(results.filter(r=>r.status==='fulfilled')).toHaveLength(1);
   await db.transaction(async tx=>{
    expect((await tx.query('SELECT * FROM recurring_invoice_links')).rows).toHaveLength(0);
    await tx.query("SELECT set_config('app.recurring_tenant_id','other',true)");expect((await tx.query('SELECT * FROM recurring_invoice_links')).rows).toHaveLength(0);
    await tx.query("SELECT set_config('app.recurring_tenant_id',$1,true)",[tenantId]);expect((await tx.query('SELECT * FROM recurring_invoice_links WHERE agreement_id=$1',[a.id])).rows).toHaveLength(1);
   });
  });
  it('uses independent server connections for simultaneous transactions',async()=>{
   const both=Promise.withResolvers<void>();let entered=0;
   const run=()=>db.transaction(async tx=>{const id=(await tx.query('SELECT pg_backend_pid() AS id')).rows[0].id;if(++entered===2)both.resolve();await both.promise;return id;});
   const ids=await Promise.all([run(),run()]);expect(new Set(ids).size).toBe(2);
  });
  it('serializes simultaneous creates for the same key and rejects competing content',async()=>{
   const key=randomUUID();const [a,b]=await Promise.all([create(terms(),key),create(terms(),key)]);
   expect(a.id).toBe(b.id);expect(a.number).toBe(b.number);
   expect((await db.query('SELECT * FROM recurring_agreements WHERE request_id=$1',[key])).rows).toHaveLength(1);
   const otherKey=randomUUID();const outcomes=await Promise.allSettled([create({...terms(),title:'Contienda A'},otherKey),create({...terms(),title:'Contienda B'},otherKey)]);
   expect(outcomes.filter(r=>r.status==='fulfilled')).toHaveLength(1);
   expect(outcomes.find(r=>r.status==='rejected')).toMatchObject({reason:{status:409}});
  });
  it('rejects simultaneous identical initial terms with different intake keys',async()=>{
   const outcomes=await Promise.allSettled([create(),create()]);
   expect(outcomes.filter(r=>r.status==='fulfilled')).toHaveLength(1);
   expect(outcomes.find(r=>r.status==='rejected')).toMatchObject({reason:{status:409}});
  });
  it('plans a concurrent range once and rejects a competing stale revision',async()=>{
   const a=await state(await create(),'activate');const [b,c]=await Promise.all([generate(a),generate(a)]);
   expect(b.periods).toEqual(c.periods);expect(c.periods).toHaveLength(3);
   expect((await db.query("SELECT * FROM recurring_events WHERE agreement_id=$1 AND event_type='periods.planned'",[a.id])).rows).toHaveLength(1);
   const changes=await Promise.allSettled([state(a,'pause'),state(a,'end')]);
   expect(changes.filter(r=>r.status==='fulfilled')).toHaveLength(1);
   expect(changes.find(r=>r.status==='rejected')).toMatchObject({reason:{status:409}});
  });
  it('waits for an already authorized transaction before revocation then denies new operations',async()=>{
   const reached=Promise.withResolvers<void>(),release=Promise.withResolvers<void>();
   afterAuthorization=async()=>{reached.resolve();await release.promise;};
   const inFlight=listRecurring(actor);await reached.promise;
   let revoked=false;
   const revocation=db.adminQuery!('UPDATE tenant_capabilities SET enabled=false WHERE tenant_id=$1',[tenantId]).then(()=>{revoked=true;});
   try {
    let blocked=false;const deadline=Date.now()+2000;
    while(Date.now()<deadline&&!blocked){
     const rows=(await db.query("SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE 'UPDATE tenant_capabilities SET enabled=false%' ")).rows;
     blocked=rows.length>0;if(!blocked)await new Promise(resolve=>setTimeout(resolve,10));
    }
    expect(blocked).toBe(true);expect(revoked).toBe(false);
   }finally{release.resolve();afterAuthorization=undefined;await Promise.all([inFlight,revocation]);}
   await expect(listRecurring(actor)).rejects.toMatchObject({status:404});
  });
  it('enforces RLS and least privilege without leaking scope to the next transaction',async()=>{
   const a=await create();
   await db.transaction(async tx=>{
    const role=(await tx.query('SELECT rolname,rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user')).rows[0];
    expect(role).toMatchObject({rolname:'recurring_ci_runtime',rolsuper:false,rolbypassrls:false});
    expect((await tx.query('SELECT * FROM recurring_agreements')).rows).toHaveLength(0);
    await tx.query("SELECT set_config('app.recurring_tenant_id',$1,true)",[tenantId]);
    expect((await tx.query('SELECT * FROM recurring_agreements WHERE agreement_id=$1',[a.id])).rows).toHaveLength(1);
    await tx.query("SELECT set_config('app.recurring_tenant_id','other',true)");
    expect((await tx.query('SELECT * FROM recurring_agreements')).rows).toHaveLength(0);
   });
   await db.transaction(async tx=>expect([null,'']).toContain((await tx.query("SELECT current_setting('app.recurring_tenant_id',true) AS scope")).rows[0].scope));
   await expect(db.transaction(tx=>tx.exec('ALTER TABLE recurring_events DISABLE TRIGGER ALL'))).rejects.toThrow();
   await expect(db.transaction(tx=>tx.exec('TRUNCATE recurring_events'))).rejects.toThrow();
   await expect(db.transaction(tx=>tx.exec("UPDATE app_users SET role='superadmin'"))).rejects.toThrow();
  });
 });
});

