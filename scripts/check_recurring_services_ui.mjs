// Real React panels, synthetic HTTP responses only. No operational data or emails.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../cotiza-web/', import.meta.url));
const require = createRequire(root + 'package.json');
const { build } = require(process.env.ESBUILD_MODULE || 'esbuild');
const out = await mkdtemp(path.join(tmpdir(), 'cotiza-recurring-ui-'));
const artifacts = path.resolve(process.env.RECURRING_UI_SCREENSHOTS || 'artifacts/recurring-services');
await mkdir(artifacts, { recursive: true });
await build({ stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';
import {RecurringServicesPanel} from ${JSON.stringify(root + 'components/servicios/recurring-services-panel.tsx')};
createRoot(document.getElementById('root')).render(<main className="mx-auto max-w-5xl p-4"><RecurringServicesPanel tenantId="synthetic-tenant"/></main>);`, loader: 'tsx', resolveDir: root }, bundle: true, jsx: 'automatic', tsconfig: root + 'tsconfig.json', outfile: out + '/app.js',
  define: { 'process.env.NODE_ENV': '"production"' }, plugins: [{name:'next-link',setup(builder){builder.onResolve({filter:/^next\/link$/},()=>({path:'link',namespace:'synthetic-next'}));builder.onLoad({filter:/.*/,namespace:'synthetic-next'},()=>({contents:`import React from 'react';export default function Link(props){return React.createElement('a',props);}`,resolveDir:root}));}}] });
const css = await require('postcss')([require('@tailwindcss/postcss')({ base: root })]).process('@import "tailwindcss";', { from: root + 'app/globals.css' });
await writeFile(out + '/app.css', css.css);
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const file = url.pathname === '/app.js' ? 'app.js' : url.pathname === '/app.css' ? 'app.css' : null;
  if (!file && url.pathname !== '/') { res.writeHead(404); res.end(); return; }
  res.setHeader('Content-Type', file?.endsWith('.js') ? 'text/javascript' : file ? 'text/css' : 'text/html');
  res.end(file ? await readFile(out + '/' + file) : '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><body style="background:#f4f4f5;font-family:Arial"><div id="root"></div><script src="/app.js"></script></body></html>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const results=[];let browser;
try {
 for(const width of [1360,390]) {
  browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{}),args:['--no-sandbox','--disable-dev-shm-usage',...(process.env.RECURRING_CHROMIUM_SINGLE_PROCESS?['--single-process','--no-zygote','--no-process-singleton']:[])]});
  const page=await browser.newPage({viewport:{width,height:1000},timezoneId:'America/Mexico_City'}),errors=[],writes=[];
  await page.clock.setFixedTime(new Date('2030-06-15T18:00:00Z'));
  page.on('pageerror',error=>errors.push(error.message));let agreement=null,drop=false,sequence=0,billingLinked=false;const billingWrites=[];let prepared=null,preparationPolicy=null,policyRevision=0,monthlyInvoice=null;const preparationWrites=[],invoiceWrites=[];
  const invoiceUuid='cccccccc-dddd-4eee-8fff-000000000000';let emailReceipt=null;const emailWrites=[];
  const emailMessage={subject:'Factura QA-119 · enero de 2030 · Emisor sintético',text:'Hola, Administradora sintética.\n\nAdjuntamos la factura del servicio correspondiente a enero de 2030 en PDF y XML.'};
  const emailView=()=>({recipient:{contactId:'billing-contact',name:'Administradora sintética',email:'admin@example.test'},cc:['operator@example.test'],confirmationKey:(emailReceipt?'b':'a').repeat(64),blockedReason:null,
   invoice:{uuid:invoiceUuid,number:'QA-119',currency:'MXN',total:435.87},message:emailMessage,delivery:emailReceipt});
  const billingData=()=>({periods:[{start:'2030-01-31',end:'2030-02-28',prepareOn:'2030-01-31',termsRevision:1,subtotal:prepared?.lines[0].quantity==='3'?'375.75':'250.50',currency:'MXN',invoice:billingLinked?{id:'bbbbbbbb-cccc-4ddd-8eee-000000000000',uuid:invoiceUuid,proposalId:'synthetic-proposal',number:'A-1',issuedAt:'2030-03-02T10:00:00',subtotal:prepared?.lines[0].quantity==='3'?'375.75':'250.50',currency:'MXN',linkedAt:'2030-03-03T10:00:00Z',replacesId:null,fiscalState:'unverified',checkedAt:null,satCheckedAt:null,replacementUuid:null,historyCount:1}:null}],totalPeriods:1,totalLinked:billingLinked?1:0,nextUnlinkedStart:billingLinked?null:'2030-01-31',candidates:[{proposalId:'synthetic-proposal',uuid:invoiceUuid,number:'A-1',issuedAt:'2030-03-02T10:00:00',subtotal:prepared?.lines[0].quantity==='3'?'375.75':'250.50',currency:'MXN'}],candidatesTruncated:false});
  await page.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());assert.equal(url.origin,origin);
   if(!url.pathname.startsWith('/api/'))return route.continue();
   assert.equal(req.headers()['x-tenant-context'],'synthetic-tenant');
   if(url.pathname.endsWith('/invoice/delivery')){
    if(req.method()==='POST'){
     const body=req.postDataJSON();assert.deepEqual(body,{start:'2030-01-31',confirmationKey:'a'.repeat(64),confirm:true});emailWrites.push(body);
     emailReceipt={revision:2,status:'sent',providerId:'synthetic-email',updatedAt:'2030-01-31T18:00:00Z',updatedBy:'synthetic-operator',recipient:emailView().recipient,cc:['operator@example.test'],message:emailMessage};
    }
    return route.fulfill({json:emailView()});
   }
   if(url.pathname.endsWith('/invoice')) {
    if(req.method()==='POST'){
     const body=req.postDataJSON();invoiceWrites.push(body);assert.equal(body.start,'2030-01-31');
     if(body.action==='prepare'){
      assert.equal(prepared.status,'approved');assert.equal(body.preparationRevision,prepared.revision);
      assert.equal(body.expectedRevision,monthlyInvoice?.revision??0);
      monthlyInvoice={start:body.start,end:'2030-02-28',revision:2,status:'draft',draftId:'synthetic-monthly-draft',uuid:null,missingFields:[],readyToStamp:true,totals:{subtotal:375.75,taxes:60.12,total:435.87},exchangeRateDate:null,currency:'MXN'};
     }else if(body.action==='reopen')monthlyInvoice={...monthlyInvoice,revision:3,status:'discarded',draftId:null,readyToStamp:false,totals:null};
     else throw Error('This browser fixture must not submit a stamp');
    }
    return route.fulfill({json:{invoice:monthlyInvoice}});
   }
   if(url.pathname.endsWith('/preparation')) {
    if(req.method()==='POST'){
     const body=req.postDataJSON();preparationWrites.push(body);
     if(body.action==='policy'){
      preparationPolicy=body.policy;policyRevision++;
      if(body.policy.enabled&&!prepared)prepared={schemaVersion:1,start:'2030-01-31',end:'2030-02-28',termsRevision:1,revision:1,mode:'automatic',status:'pending_review',vatRate:body.policy.vatRate,paymentMethod:body.policy.paymentMethod,paymentForm:body.policy.paymentForm,
       lines:[{...agreement.terms.lines[0],claveProdServ:'81112501',claveUnidad:'E48',unidad:'Servicio',objetoImp:'02'}],notes:'Servicio enero 2030.',sourceFingerprint:'a'.repeat(64),updatedAt:'2030-01-31T14:00:00Z',updatedBy:'system:recurring-preparation',approvedAt:null,approvedBy:null};
     }else{
      assert.equal(body.expectedRevision,prepared.revision);prepared={...prepared,revision:prepared.revision+1,updatedBy:'synthetic-operator'};
      if(body.action==='takeover')prepared={...prepared,mode:'manual',status:'pending_review',approvedAt:null,approvedBy:null,lines:prepared.lines.map(line=>({...line,claveProdServ:null,claveUnidad:null}))};
      if(body.action==='save'||body.action==='save_and_approve')prepared={...prepared,lines:body.lines,notes:body.notes,vatRate:body.vatRate,paymentMethod:body.paymentMethod,paymentForm:body.paymentForm};
      if(body.action==='approve'||body.action==='save_and_approve')prepared={...prepared,status:'approved',approvedAt:'2030-01-31T16:00:00Z',approvedBy:'synthetic-operator'};
     }
    }
    return route.fulfill({json:{policy:preparationPolicy,policyRevision,schedulerEnabled:true,periods:(agreement?.periods??[]).map(p=>({...p,invoiceLinked:billingLinked,invoicePrepared:!!monthlyInvoice&&!['discarded','prepare_failed'].includes(monthlyInvoice.status),draft:prepared,sourceChanged:false,subtotal:prepared?.lines[0].quantity==='3'?'375.75':'250.50',currency:'MXN',
     ...(prepared?.mode==='manual'&&!prepared.lines[0].claveProdServ?{fiscalSuggestion:{sourceFolio:'QA-113',lines:[{lineId:prepared.lines[0].lineId,claveProdServ:'81112501',claveUnidad:'E48',unidad:'Servicio'}]}}:{})}))}});
   }
   if(url.pathname.endsWith('/billing')) {
    if(req.method()==='POST'){const body=req.postDataJSON();billingWrites.push(body);assert.equal(body.action,'link');assert.equal(body.start,'2030-01-31');assert.equal(body.expectedUuid,invoiceUuid);billingLinked=true;}
    return route.fulfill({json:billingData()});
   }
   if(req.method()==='GET'&&url.searchParams.has('contactsFor'))return route.fulfill({json:{contacts:[{id:'billing-contact',name:'Administradora sintética',email:'admin@example.test'}]}});
   if(req.method()==='GET'&&url.searchParams.has('clientsOnly'))return route.fulfill({json:{clients:url.searchParams.get('clientsOnly')==='RFC999999AAA'?[{id:'remote-client',name:'Cuenta encontrada por RFC',rfc:'RFC999999AAA'}]:url.searchParams.get('clientsOnly')===''?[{id:'synthetic-client',name:'Cliente sintético'}]:[],selectedClient:url.searchParams.get('selectedClientId')==='synthetic-client'?{id:'synthetic-client',name:'Cliente sintético'}:null,clientsTruncated:false}});
   if(req.method()==='GET')return route.fulfill({json:url.pathname.endsWith('/api/recurring-services')&&!url.searchParams.has('requestId')?{agreements:agreement?[agreement]:[],clients:[{id:'synthetic-client',name:'Cliente sintético'}],hasMore:false,clientsTruncated:false}:{agreement}});
   assert.equal(url.pathname,'/api/recurring-services');const body=req.postDataJSON();writes.push(body);
   if(body.action==='create'){prepared=null;preparationPolicy=null;policyRevision=0;monthlyInvoice=null;}
   if(body.action==='create')agreement={id:++sequence===1?'11111111-1111-4111-8111-111111111111':'22222222-2222-4222-8222-222222222222',number:'SR-'+String(sequence).padStart(10,'0'),revision:1,status:'draft',terms:body.terms,missing:[],periods:[],createdAt:'2030-01-01T00:00:00Z',updatedAt:'2030-01-01T00:00:00Z'};
   else if(body.action==='generate')agreement.periods=agreement.terms.cadence==='annual'?[{start:'2030-01-01',end:'2031-01-01',prepareOn:'2030-01-01',dueOn:'2030-01-11',termsRevision:1,state:'planned'}]:[{start:'2030-01-31',end:'2030-02-28',prepareOn:'2030-01-31',dueOn:'2030-02-10',termsRevision:1,state:'planned'}];
   else {assert.equal(body.expectedRevision,agreement.revision);if(body.action==='activate'&&body.terms)agreement.terms=body.terms;agreement.revision++;agreement.status={activate:'active',pause:'paused',resume:'active',end:'ended'}[body.action];}
   agreement.renewalReview={state:agreement.status==='draft'?'draft':agreement.status==='ended'?'ended':'t30',asOf:'2031-01-01',timezone:'America/Mexico_City',endsOn:'2031-01-31',lastCoveredOn:'2031-01-30',daysToEnd:30,noticeOn:agreement.terms.noticeDays===null?null:'2031-01-01',noticeDue:agreement.terms.noticeDays!==null,autoRenew:false};
   if(drop){drop=false;return route.abort('failed');}return route.fulfill({json:{agreement}});
  });
  const capture=async name=>{assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'Overflow '+width+' '+name);await page.screenshot({path:path.join(artifacts,`recurring-${width}-${name}.png`),fullPage:true});};
  await page.goto(origin);await page.getByText('Aún no hay acuerdos.',{exact:false}).waitFor();await capture('empty');
  assert.deepEqual(await page.locator('input[type="checkbox"]').evaluateAll(inputs=>inputs.map(input=>input.checked)),[false,false,false]);
  await page.getByRole('button',{name:'Incorporar servicio existente',exact:true}).click();
  assert.equal(await page.getByRole('listbox',{name:'Cuentas disponibles'}).count(),0);
  await page.getByRole('combobox',{name:'Buscar cuenta',exact:true}).fill('RFC999999AAA');
  await page.getByRole('option',{name:'Cuenta encontrada por RFC · RFC999999AAA',exact:true}).waitFor();
  assert.equal(writes.length,0);await capture('account-search');
  await page.getByRole('option',{name:'Cuenta encontrada por RFC · RFC999999AAA',exact:true}).click();
  await page.getByText('Cuenta seleccionada: Cuenta encontrada por RFC',{exact:true}).waitFor();
  assert.equal(await page.getByRole('listbox',{name:'Cuentas disponibles'}).count(),0);
  assert.equal(await page.getByRole('combobox',{name:'Buscar cuenta',exact:true}).inputValue(),'Cuenta encontrada por RFC');await capture('account-selected');
  assert.equal(await page.getByLabel('Origen comercial',{exact:true}).inputValue(),'existing_service');
  await page.getByLabel('Nombre del servicio',{exact:true}).fill('Servicio sintético');
  await page.getByRole('button',{name:'Elegir o cambiar cuenta',exact:true}).click();
  await page.getByRole('option',{name:'Cliente sintético',exact:true}).click();
  assert.equal(await page.getByRole('combobox',{name:'Buscar cuenta',exact:true}).inputValue(),'Cliente sintético');
  assert.equal(await page.getByRole('listbox',{name:'Cuentas disponibles'}).count(),0);
  await page.getByRole('button',{name:'Elegir o cambiar cuenta',exact:true}).click();
  await page.getByRole('option',{name:'Cliente sintético',exact:true}).click();
  assert.equal(await page.getByRole('listbox',{name:'Cuentas disponibles'}).count(),0);
  await page.getByLabel('Referencia estable del servicio',{exact:true}).fill('SERVICIO-SINTETICO-001');
  await page.getByLabel('Frecuencia de facturación',{exact:true}).selectOption('monthly');assert.equal(await page.getByLabel('Plazo contractual',{exact:true}).inputValue(),'');await page.getByLabel('Plazo contractual',{exact:true}).selectOption('month_to_month');await page.getByLabel('Renovación pactada',{exact:true}).selectOption('false');
  await page.getByLabel('Inicio del contrato',{exact:true}).fill('2030-01-31');await page.getByLabel('Último día del contrato',{exact:true}).fill('2031-01-30');await page.getByLabel('Condiciones vigentes desde',{exact:true}).fill('2030-01-31');
  await page.getByLabel('Cuándo se factura el periodo',{exact:true}).selectOption('advance');await page.getByLabel('Día en que inicia cada periodo',{exact:true}).fill('31');await page.getByLabel('Plazo de pago en días',{exact:true}).fill('10');await page.getByLabel('Moneda',{exact:true}).selectOption('MXN');
  await page.getByRole('button',{name:'Agregar partida',exact:true}).click();await page.getByLabel('Descripción',{exact:true}).fill('Servicio de prueba');await page.getByLabel('Cantidad',{exact:true}).fill('2');await page.getByLabel('SKU opcional',{exact:true}).fill('NP EXACTO 01');await page.getByLabel('Precio unitario',{exact:true}).fill('125.2500');await page.getByLabel('Referencia de aceptación o contratación',{exact:true}).fill('Contrato sintético');
  await page.getByRole('button',{name:'Usar sólo factura para el administrador',exact:true}).click();await page.getByLabel('Administrador destinatario',{exact:true}).selectOption('billing-contact');
  await page.getByRole('button',{name:'Agregar aviso sobre cambios de precio',exact:true}).click();
  assert.deepEqual(await page.locator('input[type="checkbox"]').evaluateAll(inputs=>inputs.map(input=>input.checked)),[true,false,false]);
  await page.getByRole('button',{name:'Guardar borrador',exact:true}).click();await page.getByRole('heading',{name:'SR-0000000001 · Borrador · Servicio sintético',exact:true}).waitFor();assert.match(writes[0].requestId,/^[0-9a-f-]{36}$/);assert.equal(writes[0].terms.clientId,'synthetic-client');assert.equal(writes[0].terms.lines[0].unitPrice,'125.2500');assert.equal(writes[0].terms.endsOn,'2031-01-31');await capture('draft');
  assert.deepEqual(writes[0].terms.documents,{invoice:true,collectionNotice:false,paymentReceipt:false,delivery:'assigned_contact',recipientContactId:'billing-contact'});assert.match(writes[0].terms.commercialNotes,/precios están sujetos a cambios/);
  await page.getByLabel('Plazo de pago en días',{exact:true}).fill('');assert.equal(await page.getByRole('button',{name:'Ver qué falta para activar',exact:true}).isEnabled(),true);
  assert.match(await page.getByRole('region',{name:'Siguiente paso para facturar',exact:true}).innerText(),/Indica cuántos días hay para pagar/);await page.getByLabel('Plazo de pago en días',{exact:true}).fill('10');
  await page.getByLabel('Servicio iniciado antes de',{exact:true}).fill('2030-01-31');await page.getByLabel('Evidencia del antecedente histórico',{exact:true}).fill('Antecedente sintético');
  assert.match(await page.getByRole('region',{name:'Siguiente paso para facturar',exact:true}).innerText(),/El inicio del contrato es el 31\/01\/2030, pero registraste que el servicio comenzó antes del 31\/01\/2030/);
  await page.getByRole('button',{name:'Revisar «servicio iniciado antes de»',exact:true}).click();assert.equal(await page.getByLabel('Servicio iniciado antes de',{exact:true}).evaluate(el=>el===document.activeElement),true);await capture('activation-guidance');
  await page.getByLabel('Servicio iniciado antes de',{exact:true}).fill('2030-02-01');
  assert.equal(await page.getByRole('button',{name:'Ver qué falta para activar',exact:true}).count(),0);assert.equal(writes.length,1);
  await page.getByLabel('Nombre del servicio',{exact:true}).fill('Cambios sin guardar');assert.equal(await page.getByRole('button',{name:'Guardar y activar',exact:true}).isDisabled(),false);await page.getByLabel('Nombre del servicio',{exact:true}).fill('Servicio sintético');
  await page.getByLabel('Referencia de aceptación o contratación',{exact:true}).fill('Contrato sintético confirmado para activación.');
  assert.equal(await page.getByLabel('Nota para el historial',{exact:true}).count(),0);await page.getByRole('button',{name:'Guardar y activar',exact:true}).click();assert.equal(writes.at(-1).action,'activate');assert.equal(writes.at(-1).terms.acceptanceEvidence,'Contrato sintético confirmado para activación.');assert.equal(writes.at(-1).evidence,undefined);await page.getByRole('heading',{name:'SR-0000000001 · Activo · Servicio sintético',exact:true}).waitFor();
  await page.getByText('Renovación · próximos 30 días',{exact:true}).first().waitFor();assert.equal(await page.getByRole('link',{name:'Ver ficha del cliente',exact:true}).getAttribute('href'),'/clientes/synthetic-client');
  await page.getByRole('button',{name:'Registrar y continuar a factura',exact:true}).click();await page.getByRole('cell',{name:'28/02/2030',exact:true}).waitFor();await capture('calendar');
  assert.equal(writes[0].terms.commercialOrigin.kind,'existing_service');
  assert.equal(writes[0].terms.commercialOrigin.originalSaleReference,'');
  assert.equal(agreement.number,'SR-0000000001');
  assert.equal(await page.getByLabel('Referencia estable del servicio',{exact:true}).isDisabled(),true);
  await page.getByRole('button',{name:'Preparar borrador de este mes',exact:true}).waitFor();
  assert.equal(preparationWrites.length,0);await page.getByRole('button',{name:'Preparar factura de enero de 2030',exact:true}).click();
  await page.getByRole('button',{name:'Preparar borrador de este mes',exact:true}).waitFor();
  await page.getByText('Preparación automática (opcional)',{exact:true}).click();
  await page.getByLabel('Preparar automáticamente cuando corresponda cada periodo',{exact:true}).check();
  await page.getByLabel('Método de pago habitual',{exact:true}).selectOption('PUE');await page.getByLabel('Forma de pago habitual',{exact:true}).selectOption('03');
  await page.getByRole('button',{name:'Guardar preparación automática',exact:true}).click();
  await page.getByText('Preparado automáticamente · pendiente de revisión',{exact:true}).waitFor();
  assert.equal(await page.getByLabel('Cantidad del periodo 1',{exact:true}).isDisabled(),true);
  await page.getByRole('button',{name:'Tomar control',exact:true}).click();await page.getByLabel('Cantidad del periodo 1',{exact:true}).fill('3');
  assert.equal(await page.getByRole('button',{name:'Validar este previo',exact:true}).isDisabled(),true);
  await page.getByRole('button',{name:'Guardar ajustes de este periodo',exact:true}).click();
  assert.equal(prepared.lines[0].quantity,'3');assert.equal(agreement.terms.lines[0].quantity,'2');assert.equal(prepared.lines[0].sku,'NP EXACTO 01');await capture('manual-takeover');
  await page.getByText('Encontramos estos datos en la factura anterior QA-113.',{exact:false}).waitFor();await page.getByRole('button',{name:'Usar estas claves para revisión',exact:true}).click();
  await page.getByRole('button',{name:'Guardar y validar este periodo',exact:true}).click();await page.getByText('Previo validado · sin timbrar ni enviar',{exact:true}).waitFor();await capture('prepared-reviewed');
  assert.equal(preparationWrites.length,4);
  assert.equal(preparationWrites[3].action,'save_and_approve');assert.equal(preparationWrites[3].lines[0].claveProdServ,'81112501');
  await page.getByRole('button',{name:'Generar prefactura',exact:true}).click();await page.getByText('Prefactura lista para revisión',{exact:true}).waitFor();
  assert.equal(invoiceWrites.length,1);assert.equal(invoiceWrites[0].action,'prepare');
  assert.equal(await page.getByRole('link',{name:'Ver prefactura PDF',exact:true}).getAttribute('href'),`/api/recurring-services/${agreement.id}/invoice?start=2030-01-31&document=pdf`);
  assert.equal(await page.getByRole('button',{name:'Tomar control y volver a editar',exact:true}).isDisabled(),true);
  await capture('monthly-prefactura');
  assert.equal(await page.getByRole('button',{name:'Enviar factura al contacto',exact:true}).isDisabled(),true);
  await page.getByRole('button',{name:'Retirar prefactura para editar el periodo',exact:true}).click();await page.getByText('Prefactura retirada para editar el periodo',{exact:true}).waitFor();
  // Display an already-stamped synthetic state; this fixture never submits a stamp or live email.
  const withdrawn=monthlyInvoice;monthlyInvoice={...monthlyInvoice,status:'stamped',draftId:'synthetic-saved-stamp',uuid:invoiceUuid,totals:{subtotal:375.75,taxes:60.12,total:435.87}};
  await page.getByRole('button',{name:'Actualizar estado de factura',exact:true}).click();await page.getByRole('link',{name:'Ver factura PDF',exact:true}).waitFor();
  await page.getByRole('button',{name:'Enviar factura al contacto',exact:true}).click();await page.getByRole('region',{name:'Revisar envío de factura',exact:true}).getByText('Administradora sintética · admin@example.test',{exact:false}).waitFor();
  assert.equal(emailWrites.length,0);assert.match(await page.getByRole('region',{name:'Revisar envío de factura',exact:true}).innerText(),/Copia para quien confirma el envío:\s*operator@example.test/);
  assert.match(await page.getByRole('region',{name:'Vista previa del correo',exact:true}).innerText(),/Hola, Administradora sintética\./);await capture('invoice-delivery-review');
  await page.getByRole('button',{name:'Confirmar envío',exact:true}).click();await page.getByText('Envío aceptado por el proveedor de correo',{exact:true}).waitFor();
  assert.equal(emailWrites.length,1);await capture('invoice-delivery-accepted');
  monthlyInvoice=withdrawn;await page.getByRole('button',{name:'Actualizar estado de factura',exact:true}).click();await page.getByText('Prefactura retirada para editar el periodo',{exact:true}).waitFor();
  await page.getByText('Vincular factura ya emitida (opcional)',{exact:true}).click();
  await page.getByRole('button',{name:'Ver facturación por periodo',exact:true}).click();await page.getByRole('button',{name:'Elegir factura para 31/01/2030',exact:true}).click();
  await page.getByLabel('Factura existente del cliente',{exact:true}).selectOption('synthetic-proposal');await page.getByLabel('Evidencia del periodo que cubre la factura',{exact:true}).fill('Mensualidad sintética de enero');
  await page.getByRole('button',{name:'Guardar vínculo de factura',exact:true}).click();await page.getByText('Factura vinculada · vigencia por verificar',{exact:true}).waitFor();await capture('invoice-linked');
  assert.equal(await page.getByRole('link',{name:'Ver documento de origen',exact:true}).getAttribute('href'),'/propuestas?proposalId=synthetic-proposal');assert.equal(billingWrites.length,1);
  await page.getByLabel('Nota para el historial',{exact:true}).fill('Pausa acordada');drop=true;await page.getByRole('button',{name:'Pausar',exact:true}).click();await page.getByRole('alert').waitFor();assert.equal(await page.getByRole('button',{name:'Registrar y continuar a factura',exact:true}).isDisabled(),true);assert.equal(await page.getByRole('button',{name:'Nuevo acuerdo',exact:true}).isDisabled(),true);await capture('uncertain');
  await page.getByRole('button',{name:'Consultar resultado antes de continuar',exact:true}).click();await page.getByRole('heading',{name:'SR-0000000001 · Pausado · Servicio sintético',exact:true}).waitFor();assert.equal(await page.getByRole('button',{name:'Registrar y continuar a factura',exact:true}).isDisabled(),true);
  await page.getByLabel('Nota para el historial',{exact:true}).fill('Reanudación acordada');await page.getByLabel('Inicio de periodo o reanudación',{exact:true}).fill('2030-03-31');await page.getByRole('button',{name:'Reanudar desde fecha seleccionada',exact:true}).click();await page.getByRole('heading',{name:'SR-0000000001 · Activo · Servicio sintético',exact:true}).waitFor();await capture('resumed');
  agreement.renewalReview={...agreement.renewalReview,state:'expired',asOf:'2031-02-01',daysToEnd:-1};await page.reload();await page.getByText('Vigencia contractual cumplida · revisar continuidad',{exact:true}).waitFor();await capture('expired');
  await page.getByRole('button',{name:'Abrir acuerdo',exact:true}).click();
  assert.equal(new URL(page.url()).searchParams.get('agreementId'),agreement.id);
  assert.equal(await page.locator('#detalle-acuerdo').evaluate(el=>document.activeElement===el),true);
  const detailBounds=await page.locator('#detalle-acuerdo').boundingBox();assert.ok(detailBounds.y>=0&&detailBounds.y<1000,'Opened agreement must be in view');

  assert.equal(writes.length,5);
  await page.getByRole('button',{name:'Nuevo acuerdo',exact:true}).click();
  assert.deepEqual(await page.locator('input[type="checkbox"]').evaluateAll(inputs=>inputs.map(input=>input.checked)),[false,false,false]);
  await page.getByLabel('Nombre del servicio',{exact:true}).fill('Anual sintético');await page.getByRole('button',{name:'Elegir o cambiar cuenta',exact:true}).click();await page.getByRole('option',{name:'Cliente sintético',exact:true}).click();
  await page.getByLabel('Plazo contractual',{exact:true}).selectOption('fixed_term');assert.equal(await page.getByLabel('Frecuencia de facturación',{exact:true}).inputValue(),'');await page.getByLabel('Frecuencia de facturación',{exact:true}).selectOption('annual');await page.getByLabel('Renovación pactada',{exact:true}).selectOption('false');
  await page.getByLabel('Inicio del contrato',{exact:true}).fill('2030-01-01');await page.getByLabel('Último día del contrato',{exact:true}).fill('2030-12-31');await page.getByLabel('Condiciones vigentes desde',{exact:true}).fill('2030-01-01');await page.getByLabel('Preaviso en días (opcional)',{exact:true}).fill('30');
  await page.getByLabel('Cuándo se factura el periodo',{exact:true}).selectOption('advance');await page.getByLabel('Día en que inicia cada periodo',{exact:true}).fill('1');await page.getByLabel('Plazo de pago en días',{exact:true}).fill('10');await page.getByLabel('Moneda',{exact:true}).selectOption('MXN');
  await page.getByRole('button',{name:'Agregar partida',exact:true}).click();await page.getByLabel('Descripción',{exact:true}).fill('Servicio anual');await page.getByLabel('Cantidad',{exact:true}).fill('1');await page.getByLabel('Precio unitario',{exact:true}).fill('12000.0000');await page.getByLabel('Referencia de aceptación o contratación',{exact:true}).fill('Contrato anual sintético');
  await page.getByRole('button',{name:'Guardar borrador',exact:true}).click();await page.getByRole('heading',{name:'SR-0000000002 · Borrador · Anual sintético',exact:true}).waitFor();
  assert.equal(writes[5].terms.cadence,'annual');assert.equal(writes[5].terms.contractKind,'fixed_term');assert.equal(writes[5].terms.endsOn,'2031-01-01');
  assert.equal(await page.getByLabel('Nota para el historial',{exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:'Activar acuerdo',exact:true}).isDisabled(),false,await page.getByRole('region',{name:'Siguiente paso para facturar',exact:true}).innerText());await page.getByRole('button',{name:'Activar acuerdo',exact:true}).click();await page.getByRole('heading',{name:'SR-0000000002 · Activo · Anual sintético',exact:true}).waitFor();
  await page.getByRole('button',{name:'Registrar y continuar a factura',exact:true}).click();await page.getByRole('cell',{name:'01/01/2031',exact:true}).waitFor();assert.equal(agreement.periods.length,1);await capture('annual-calendar');
  await page.getByLabel('Nota para el historial',{exact:true}).fill('Pausa de planeación anual');await page.getByRole('button',{name:'Pausar',exact:true}).click();await page.getByRole('heading',{name:'SR-0000000002 · Pausado · Anual sintético',exact:true}).waitFor();
  assert.equal(await page.getByLabel('Fecha de reanudación anual',{exact:true}).inputValue(),'2030-06-15');
  await page.getByLabel('Nota para el historial',{exact:true}).fill('Reanudación de planeación anual');await page.getByRole('button',{name:'Reanudar vigencia anual',exact:true}).click();await page.getByRole('heading',{name:'SR-0000000002 · Activo · Anual sintético',exact:true}).waitFor();
  assert.equal(writes.at(-1).resumeOn,'2030-06-15');assert.equal(agreement.terms.endsOn,'2031-01-01');assert.equal(agreement.periods.length,1);await capture('annual-resumed');
  assert.deepEqual(errors,[]);assert.equal(writes.length,10);results.push({width,errors,mutations:writes.length,billingMutations:billingWrites.length,modalities:['monthly','annual']});await browser.close();browser=null;
 }
 await writeFile(path.join(artifacts,'results.json'),JSON.stringify({synthetic:true,results},null,2));console.log(JSON.stringify({ok:true,results}));
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}

