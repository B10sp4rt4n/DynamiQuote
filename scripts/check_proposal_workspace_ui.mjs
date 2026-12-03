/** Real proposal components, local routing and synthetic HTTP only. */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../cotiza-web/',import.meta.url));
const require=createRequire(root+'package.json');
const {build}=require(process.env.ESBUILD_MODULE||'esbuild');
const out=await mkdtemp(path.join(tmpdir(),'proposal-workspace-'));
const artifacts=path.resolve(process.env.PROPOSAL_WORKSPACE_SCREENSHOTS||'artifacts/proposal-workspace');
await mkdir(artifacts,{recursive:true});
const summary=(n)=>({proposalId:'p-'+n,createdAt:'2026-12-03T12:00:00Z',origin:'quote-'+n,status:'draft',totalPrice:24500,outcome:null,
 formal:{proposalNumber:'PROP-TEST-'+n,proposalDocId:'doc-'+n,quoteId:'quote-'+n,currency:'MXN',subject:'Fregadora · Tienda '+n,recipientCompany:'Cuenta de prueba '+n,recipientContactName:'Contacto',recipientContactTitle:'Administración',recipientEmail:'contacto@example.test',issuerCompany:'Empresa sintética',issuerContactName:'Vendedor',issuerEmail:'vendedor@example.test',issuerPhone:'',issuedDate:'2026-12-03',validUntil:null,customIntro:null,objective:null,termsAndConditions:'',status:'draft'}});
const proposals=Array.from({length:20},(_,i)=>summary(i+21));
const detail=(n)=>({...summary(n),outcomeAt:null,salesOwner:'Vendedor',issuanceStatus:'normal',approvals:[],approvalGate:{canAuthorizeFinal:false,missingRoles:['owner']},items:[{itemNumber:1,sku:'SKU-TEST',description:'Servicio sintético',quantity:1,costUnit:20000,priceUnit:24500,subtotalCost:20000,subtotalPrice:24500,componentType:'product',origin:'manual',status:'active'}]});
await writeFile(out+'/navigation.tsx',`import{useMemo,useSyncExternalStore}from'react';
const listeners=new Set<()=>void>();const snapshot=()=>window.location.href;
export function navigate(url:string,replace=false){window.history[replace?'replaceState':'pushState']({},'',url);listeners.forEach(fn=>fn());window.scrollTo(0,0);}
window.addEventListener('popstate',()=>listeners.forEach(fn=>fn()));
const router={replace:(url:string)=>navigate(url,true),push:navigate,refresh:()=>{}};
export const useRouter=()=>router;
export function useLocation(){return useSyncExternalStore(fn=>{listeners.add(fn);return()=>listeners.delete(fn);},snapshot,snapshot);}
export const usePathname=()=>{useLocation();return window.location.pathname;};
export const useSearchParams=()=>{const href=useLocation();return useMemo(()=>new URL(href).searchParams,[href]);};`);
await writeFile(out+'/link.tsx',`import React from'react';import{navigate}from'./navigation';export default function Link({children,onClick,href,...props}:React.ComponentProps<'a'>){return <a {...props} href={href} onClick={e=>{onClick?.(e);if(!e.defaultPrevented&&!e.metaKey&&!e.ctrlKey){e.preventDefault();navigate(String(href));}}}>{children}</a>;}`);
await build({stdin:{contents:`import React from'react';import{createRoot}from'react-dom/client';import{useLocation}from${JSON.stringify(out+'/navigation.tsx')};import Link from'next/link';
import{ProposalList}from${JSON.stringify(root+'components/propuestas/proposal-list.tsx')};import{ProposalEditor}from${JSON.stringify(root+'components/propuestas/proposal-shell.tsx')};import{ProposalDetailView}from${JSON.stringify(root+'components/propuestas/proposal-detail-view.tsx')};import{proposalListReturnTo,proposalWorkspaceHref}from${JSON.stringify(root+'lib/domain/proposal-navigation.ts')};
const proposals=${JSON.stringify(proposals)},details=${JSON.stringify(proposals.map((_,i)=>detail(i+21)))};
function App(){const href=useLocation();const url=new URL(href);const id=url.pathname.split('/')[2];const proposal=proposals.find(p=>p.proposalId===id);const returnTo=proposalListReturnTo(url.searchParams.get('returnTo'));const record=details.find(p=>p.proposalId===id);
return <main className="mx-auto max-w-7xl p-4"><p className="mb-4 text-xs text-zinc-600">Ensayo sintético · Sin datos reales</p>{!id?<ProposalList proposals={proposals} counts={{all:62,draft:20,in_review:3,approved:39,won:8,lost:2,discarded:4,blocked_margin:1}} hasMore tenantName="Empresa sintética" scopeKey="synthetic:seller"/>:url.pathname.endsWith('/editar')?<ProposalEditor key={id} proposal={proposal} tenantName="Empresa sintética" canForceIssuance={false} returnTo={returnTo}/>:<><nav className="mb-4 flex justify-between"><Link href={returnTo}>Volver a Propuestas</Link><Link href={proposalWorkspaceHref(id,returnTo,true)}>Editar</Link></nav><ProposalDetailView proposal={record} derivationInfo={{basedOn:null,supersededBy:null}} tenantName="Empresa sintética" tenantAddress={null} tenantRfc={null} tenantWebsite={null} digestorFiscalEnabled editorHref={proposalWorkspaceHref(id,returnTo,true)} history={<p>Historial sintético</p>}/></>}</main>;}
createRoot(document.getElementById('root')).render(<App/>);`,loader:'tsx',resolveDir:root},bundle:true,jsx:'automatic',nodePaths:[path.join(root,'node_modules'),path.resolve(root,'../node_modules')],tsconfig:root+'tsconfig.json',outfile:out+'/app.js',alias:{'next/navigation':out+'/navigation.tsx','next/link':out+'/link.tsx'},define:{'process.env.NODE_ENV':'"production"'}});
const css=await require('postcss')([require('@tailwindcss/postcss')({base:root})]).process('@import "tailwindcss";',{from:root+'app/globals.css'});
await writeFile(out+'/app.css',css.css);
const server=createServer(async(req,res)=>{const pathname=new URL(req.url,'http://127.0.0.1').pathname;const file=pathname==='/app.js'?'app.js':pathname==='/app.css'?'app.css':null;res.setHeader('Content-Type',file?.endsWith('.js')?'text/javascript':file?'text/css':'text/html');res.end(file?await readFile(out+'/'+file):'<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/app.css"><body style="font-family:Arial;background:#fafafa"><div id="root"></div><script src="/app.js"></script></body></html>');});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');let browser;const results=[];
try{
 browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 for(const width of [1360,390]){
  const page=await browser.newPage({viewport:{width,height:900}}),errors=[],unexpected=[],writes=[],reads=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{const req=route.request(),url=new URL(req.url());if(url.origin!==origin){unexpected.push(url.origin);return route.abort();}if(!url.pathname.startsWith('/api/'))return route.continue();reads.push(url.pathname);
   if(url.pathname==='/api/commercial-context')return route.fulfill({json:{context:{opportunityId:'opp-test',opportunityNumber:'OPP-TEST',title:'Negocio sintético',proposalId:url.searchParams.get('proposalId')}}});
   if(/^\/api\/proposals\/p-\d+$/.test(url.pathname)){const n=Number(url.pathname.split('-').at(-1));const data=detail(n);if(req.method()==='PUT'){const body=req.postDataJSON();writes.push({path:url.pathname,body});Object.assign(data.formal,body);data.items=body.items??data.items;}return route.fulfill({json:{proposal:data}});}
   unexpected.push(req.method()+' '+url.pathname);return route.abort();
  });
  const list='/propuestas?status=draft&page=2&q=Fregadora';
  await page.goto(origin+list);await page.getByRole('heading',{name:'Propuestas',exact:true}).waitFor();
  assert.deepEqual(reads,[]);assert.equal(await page.locator('#proposal-subject').count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:path.join(artifacts,`list-${width}.png`),fullPage:false});
  const chosen=page.getByRole('link',{name:'PROP-TEST-31',exact:true});await chosen.scrollIntoViewIfNeeded();const scroll=await page.evaluate(()=>scrollY);await chosen.click();
  await page.getByRole('heading',{name:'PROP-TEST-31',exact:true}).waitFor();assert.equal(await page.locator('#proposal-subject').count(),0);assert.equal(await page.getByRole('tab',{name:'Resumen',exact:true}).getAttribute('aria-selected'),'true');
  await page.getByRole('tab',{name:'Contenido',exact:true}).click();assert.equal(await page.getByText('Servicio sintético',{exact:true}).isVisible(),true);
  await page.getByRole('tab',{name:'Historial',exact:true}).click();await page.getByText('Historial sintético',{exact:true}).waitFor();
  await page.getByRole('tab',{name:'Resumen',exact:true}).click();await page.screenshot({path:path.join(artifacts,`dossier-${width}.png`),fullPage:false});
  await page.getByRole('link',{name:'Editar',exact:true}).click();await page.getByRole('heading',{name:'Editar propuesta',exact:true}).waitFor();await page.locator('#proposal-subject:enabled').waitFor();
  assert.equal(await page.getByRole('table').getByRole('link',{name:/PROP-TEST/}).count(),0);
  await page.locator('#proposal-subject').fill('Cambio pendiente de revisión');
  page.once('dialog',dialog=>dialog.dismiss());await page.getByRole('link',{name:'Volver al expediente',exact:true}).click();assert.match(page.url(),/\/editar/);assert.deepEqual(writes,[]);
  await page.getByRole('button',{name:'Guardar cambios',exact:true}).click();await page.getByText('Cambios guardados correctamente.',{exact:true}).waitFor();assert.equal(writes.length,1);assert.equal(writes[0].path,'/api/proposals/p-31');
  await page.screenshot({path:path.join(artifacts,`editor-${width}.png`),fullPage:false});
  await page.getByRole('link',{name:'Volver al expediente',exact:true}).click();await page.getByRole('link',{name:'Volver a Propuestas',exact:true}).click();
  await page.getByRole('heading',{name:'Propuestas',exact:true}).waitFor();assert.equal(new URL(page.url()).searchParams.get('page'),'2');assert.equal(new URL(page.url()).searchParams.get('q'),'Fregadora');
  await page.waitForFunction(expected=>Math.abs(scrollY-expected)<5,scroll);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);results.push({width,writes:writes.length,restoredPage:2,restoredScroll:true,errors,unexpected});await page.close();
 }
 await writeFile(path.join(artifacts,'result.json'),JSON.stringify({synthetic:true,results},null,2));console.log(JSON.stringify({synthetic:true,results}));
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
