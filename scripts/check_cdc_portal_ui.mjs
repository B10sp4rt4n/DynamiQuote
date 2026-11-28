// Actual React portal, isolated synthetic fixtures. No authentication or source credentials.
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
const out = await mkdtemp(path.join(tmpdir(), 'cdc-portal-ui-'));
const artifacts = path.resolve('artifacts/cdc-portal');
await mkdir(artifacts, { recursive: true });
const base = { opportunityId: null, total: '116.00', currency: 'MXN', purpose: 'Prueba sintética', method: 'PPD',
  commercialStatus: 'approved', outcome: 'won', fiscalAttention: 'document', hasXml: true, cimaTotal: '116.00', cimaCurrency: 'MXN',
  cimaStatus: 'vigente', statusCheckedAt: '2026-11-28T01:00:00Z', issues: [], events: [] };
const operations = [
  { ...base, id: 'test-1', number: 'PROP-TEST-001', client: 'Cliente Uno', subject: 'Operación sintética uno', draftId: 'draft-1',
    uuid: '11111111-2222-4333-8444-555555555555', fiscalStatus: 'Timbrado en el corte', stage: 'XML en CIMA', cancelled: false },
  { ...base, id: 'test-2', number: 'PROP-TEST-002', client: 'Cliente Dos', subject: 'Operación sintética cancelada', draftId: 'draft-2',
    uuid: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', fiscalStatus: 'Cancelación observada', stage: 'Metadatos en CIMA', cancelled: true,
    hasXml: false, cimaTotal: null, cimaCurrency: null, cimaStatus: 'cancelado', fiscalAttention: 'none' },
  { ...base, id: 'test-3', number: 'PROP-TEST-003', client: 'Cliente Tres', subject: 'Propuesta descartada sin factura', draftId: 'draft-3',
    uuid: null, outcome: 'discarded', fiscalStatus: 'Borrador fiscal', stage: 'Borrador en Digestor', cancelled: false,
    hasXml: false, cimaTotal: null, cimaCurrency: null, cimaStatus: null, fiscalAttention: 'none' },
  { ...base, id: 'test-4', number: 'PROP-TEST-004', client: 'Cliente Cuatro', subject: 'Propuesta descartada con documento', draftId: 'draft-4',
    uuid: 'bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee', outcome: 'discarded', fiscalStatus: 'Timbrado en el corte', stage: 'XML en CIMA', cancelled: false },
];
const data = { company: 'Empresa sintética', name: 'Test', role: 'admin', tenantId: 'test-tenant', readAt: '2026-11-28T01:00:00Z',
  cutAt: '2026-11-28T00:00:00Z', hash: 'a'.repeat(64), operations };
await build({ stdin: { contents: `import React from 'react'; import {createRoot} from 'react-dom/client';
import {PortalShell} from ${JSON.stringify(root+'components/suite/portal-shell.tsx')};
import {portalView,portalSelection} from ${JSON.stringify(root+'lib/suite/portal-visibility.ts')};
const query=new URLSearchParams(location.search); const data=${JSON.stringify(data)}; const view=portalView(query.get('vista'));
const selectedId=portalSelection(data.operations,view,query.has('operacion')?query.get('operacion'):undefined);
createRoot(document.getElementById('root')).render(<PortalShell data={data} area={query.get('area')||'Inicio'} selectedId={selectedId} listView={view}/>);`,
  loader: 'tsx', resolveDir: root }, bundle: true, jsx: 'automatic', tsconfig: root+'tsconfig.json',
  outfile: out+'/app.js', define: { 'process.env.NODE_ENV': '"production"' }, plugins: [{ name: 'next-fixtures', setup(b) {
    b.onResolve({ filter: /^next\/(link|navigation)$/ }, args => ({ path: args.path, namespace: 'fixture' }));
    b.onLoad({ filter: /.*/, namespace: 'fixture' }, args => ({ loader: 'jsx', resolveDir: root, contents: args.path.endsWith('link')
      ? 'import React from "react"; export default function Link({children,href,prefetch,...props}) {return <a href={href} {...props}>{children}</a>}'
      : 'export function useRouter(){return {push:href=>location.assign(href),refresh:()=>location.reload()}}' }));
  } }] });
const css = await require('postcss')([require('@tailwindcss/postcss')({ base: root })])
  .process(await readFile(root+'app/globals.css','utf8'), { from: root+'app/globals.css' });
await writeFile(out+'/app.css', css.css);
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
  const file = pathname === '/app.js' ? 'app.js' : pathname === '/app.css' ? 'app.css' : null;
  if (!file && pathname !== '/portal') { res.writeHead(404); res.end(); return; }
  res.setHeader('Content-Type', file?.endsWith('.js') ? 'text/javascript' : file ? 'text/css' : 'text/html');
  res.end(file ? await readFile(out+'/'+file) : '<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><body><div id="root"></div><script src="/app.js"></script></body></html>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:'+server.address().port;
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
let browser;
try {
  browser = await chromium.launch({headless:true});
  for (const width of [1360,390]) {
    const page = await browser.newPage({viewport:{width,height:960}}); const errors=[]; const unexpected=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*', route => {
      if(new URL(route.request().url()).origin !== origin) {unexpected.push(route.request().url()); return route.abort();}
      return route.continue();
    });
    await page.goto(origin+'/portal?area=Inicio&operacion=test-1');
    await page.getByRole('heading',{name:'Una operación. Todo su recorrido.'}).waitFor();
    assert.equal(await page.getByLabel('Operación del listado').inputValue(),'test-1');
    const filters=page.getByRole('navigation',{name:'Estado de las operaciones'});
    assert.deepEqual(await page.locator('#portal-operation option').evaluateAll(options=>options.map(option=>option.value)),['test-1','test-4']);
    await page.getByText('Operaciones del listado',{exact:true}).locator('..').getByText('2',{exact:true}).waitFor();
    await page.screenshot({path:path.join(artifacts,`inicio-${width}.png`),fullPage:true});
    await page.getByRole('navigation',{name:'Secciones del portal'}).getByRole('link',{name:'Fiscal',exact:true}).click();
    await page.getByRole('heading',{name:'Documento fiscal',exact:true}).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('operacion'),'test-1');
    await filters.getByRole('link',{name:/^Descartadas \/ Historial/}).click();
    await page.getByRole('region',{name:'Contexto de la operación'}).getByText('Operación sintética cancelada',{exact:true}).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('vista'),'historial');
    await page.getByLabel('Operación del listado').selectOption('test-2');
    await page.getByRole('region',{name:'Contexto de la operación'}).getByText('Operación sintética cancelada',{exact:true}).waitFor();
    await page.getByRole('navigation',{name:'Secciones del portal'}).getByRole('link',{name:'Inteligencia',exact:true}).click();
    await page.getByRole('heading',{name:'Presencia del documento en CIMA'}).waitFor();
    assert.equal(await page.getByLabel('Operación del listado').inputValue(),'test-2');
    await page.reload(); await page.getByRole('heading',{name:'Presencia del documento en CIMA'}).waitFor();
    assert.equal(await page.getByLabel('Operación del listado').inputValue(),'test-2');
    await page.screenshot({path:path.join(artifacts,`inteligencia-${width}.png`),fullPage:true});
    await page.getByRole('navigation',{name:'Secciones del portal'}).getByRole('link',{name:'Comercial',exact:true}).click();
    const proposalLink=page.getByRole('link',{name:'Abrir propuesta en Cotiza',exact:true}); await proposalLink.waitFor();
    assert.equal(await proposalLink.getAttribute('href'),'/propuestas?proposalId=test-2');
    await page.getByRole('button',{name:'Actualizar lectura'}).click(); await proposalLink.waitFor();
    assert.equal(new URL(page.url()).searchParams.get('operacion'),'test-2');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.getByLabel('Operación del listado').selectOption('test-3');
    await page.getByRole('region',{name:'Contexto de la operación'}).getByText('Propuesta descartada sin factura',{exact:true}).waitFor();
    assert.equal(await proposalLink.getAttribute('href'),'/propuestas?proposalId=test-3');
    await page.reload(); await page.getByRole('region',{name:'Contexto de la operación'}).getByText('Propuesta descartada sin factura',{exact:true}).waitFor();
    assert.equal(new URL(page.url()).searchParams.get('vista'),'historial');
    await page.screenshot({path:path.join(artifacts,`historial-${width}.png`),fullPage:true});
    await filters.getByRole('link',{name:/^Activas/}).click();
    await page.getByLabel('Operación del listado').selectOption('test-4');
    await page.getByRole('region',{name:'Contexto de la operación'}).getByText('Propuesta descartada con documento',{exact:true}).waitFor();
    await page.getByText(/Se conserva en Activas por un documento fiscal vinculado/).waitFor();
    await filters.getByRole('link',{name:/^Todas/}).click();
    await page.getByLabel('Operación del listado').waitFor();
    assert.equal(await page.locator('#portal-operation option').count(),4);
    await page.goto(origin+'/portal?area=Fiscal&vista=activas&operacion=test-3');
    await page.getByRole('status').filter({hasText:'no pertenece a este listado'}).waitFor();
    assert.equal(await page.getByLabel('Operación del listado').inputValue(),'');
    await page.getByRole('status').getByRole('link',{name:'Descartadas / Historial',exact:true}).click();
    await page.getByRole('region',{name:'Contexto de la operación'}).getByText('Propuesta descartada sin factura',{exact:true}).waitFor();
    assert.equal(await page.getByLabel('Operación del listado').inputValue(),'test-3');
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await page.goto(origin+'/portal?area=Fiscal&operacion=unavailable');
    await page.getByRole('alert').filter({hasText:'Esta operación no está disponible'}).waitFor();
    assert.equal(await page.getByLabel('Operación del listado').inputValue(),'');
    assert.deepEqual(errors,[]); assert.deepEqual(unexpected,[]);
    console.log(JSON.stringify({width,contextPreserved:true,activeHistorySeparated:true,discardedFiscalFollowUpPreserved:true,unavailableRejected:true,errors})); await page.close();
  }
} finally {if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
