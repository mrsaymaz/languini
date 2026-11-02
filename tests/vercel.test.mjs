// Vercel deployment: vercel.json must publish the same folder, with the same header, redirect and rewrite
// rules, as netlify.toml and any _headers/_redirects files, so both hosts serve the same game.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read=path=>{try{return fs.readFileSync(new URL('../'+path,import.meta.url),'utf8');}catch{return null;}};
const vercel=JSON.parse(read('vercel.json')),netlify=read('netlify.toml')||'';
// Netlify path patterns in Vercel's form: "/*" → "/(.*)"; ":name" placeholders are the same on both.
const toVercelPath=path=>path.replace(/\*/g,'(.*)').replace(/:splat/g,'$1');
// The parts of netlify.toml these checks need: [build] keys, [[headers]] and [[redirects]] tables.
function parseNetlifyToml(text){
  const out={build:{},headers:[],redirects:[]};let table=null,values=null;
  for(const raw of text.split('\n')){
    const line=raw.replace(/\s+#.*$/,'').trim();if(!line||line.startsWith('#'))continue;
    if(line==='[build]'){table=out.build;values=null;continue;}
    if(line==='[[headers]]'){table={values:{}};out.headers.push(table);values=null;continue;}
    if(line==='[headers.values]'){values=table.values;continue;}
    if(line==='[[redirects]]'){table={};out.redirects.push(table);values=null;continue;}
    if(line.startsWith('[')){table=null;values=null;continue;}
    const m=/^([\w.-]+|"[^"]+")\s*=\s*(.+)$/.exec(line);if(!m||!table)continue;
    const key=m[1].replace(/^"|"$/g,''),value=JSON.parse(m[2].replace(/^'(.*)'$/,'"$1"'));
    (values||table)[key]=value;
  }
  return out;
}
// _headers: a path line, then indented "Name: value" lines.
function parseHeadersFile(text){
  const rules=[];let rule=null;
  for(const raw of (text||'').split('\n')){
    if(!raw.trim()||raw.trim().startsWith('#'))continue;
    if(!/^\s/.test(raw)){rule={for:raw.trim(),values:{}};rules.push(rule);continue;}
    const m=/^\s+([^:]+):\s*(.*)$/.exec(raw);if(m&&rule)rule.values[m[1].trim()]=m[2].trim();
  }
  return rules;
}
// _redirects: "from to [status]".
const parseRedirectsFile=text=>(text||'').split('\n').map(l=>l.trim()).filter(l=>l&&!l.startsWith('#')).map(l=>{const [from,to,status]=l.split(/\s+/);return {from,to,status:status?Number(status.replace('!','')):301};});

const toml=parseNetlifyToml(netlify);
const netlifyHeaders=[...toml.headers,...parseHeadersFile(read('_headers')),...parseHeadersFile(read('public/_headers'))]
  .map(h=>({source:toVercelPath(h.for),headers:Object.entries(h.values).map(([key,value])=>({key,value}))}));
const netlifyRedirects=[...toml.redirects,...parseRedirectsFile(read('_redirects')),...parseRedirectsFile(read('public/_redirects'))];
const sortRules=rules=>rules.map(r=>JSON.stringify(r)).sort();

test('vercel.json builds with the same command and publishes the same folder as netlify.toml',()=>{
  assert.equal(vercel.framework,null,'plain static output, no framework preset');
  assert.equal(vercel.buildCommand,toml.build.command);assert.equal(vercel.outputDirectory,toml.build.publish);
  assert.equal(vercel.outputDirectory,'dist');assert.equal(vercel.buildCommand,'npm run build');
  // Netlify's NODE_VERSION becomes package.json "engines", which Vercel reads.
  const pkg=JSON.parse(read('package.json'));assert.equal(pkg.engines?.node,`${toml.build.environment?.NODE_VERSION??'22'}.x`);
});

test('vercel.json has the same header rules as the Netlify files',()=>{
  assert.ok(Array.isArray(vercel.headers));
  const ours=vercel.headers.map(h=>({source:h.source,headers:h.headers.map(({key,value})=>({key,value}))}));
  assert.deepEqual(sortRules(ours),sortRules(netlifyHeaders));
  // A service worker or offline file list must always be revalidated, so new versions reach students.
  for(const file of ['sw.js','service-worker.js'])if(fs.existsSync(new URL('../public/'+file,import.meta.url))){
    const rule=vercel.headers.find(h=>h.source==='/'+file);assert.ok(rule?.headers.some(h=>/^cache-control$/i.test(h.key)&&/no-cache/.test(h.value)),file);
  }
});

test('vercel.json has the same redirects and rewrites as the Netlify files',()=>{
  const ours=[...(vercel.redirects||[]).map(r=>({from:r.source,to:r.destination,status:r.statusCode??(r.permanent===false?302:301)})),...(vercel.rewrites||[]).map(r=>({from:r.source,to:r.destination,status:200}))];
  const theirs=netlifyRedirects.map(r=>({from:toVercelPath(r.from),to:toVercelPath(r.to),status:Number(r.status??301)}));
  assert.deepEqual(sortRules(ours),sortRules(theirs));
});

test('nothing in the game needs Netlify itself; the League stays on its Netlify address',()=>{
  assert.equal(fs.existsSync(new URL('../netlify/functions',import.meta.url)),false,'no Netlify Functions');
  assert.equal(fs.existsSync(new URL('../netlify/edge-functions',import.meta.url)),false,'no Edge Functions');
  const files=['public/index.html','public/phone-preview.html','public/startup.js','public/phone-preview.js','public/config.js',...fs.readdirSync(new URL('../src',import.meta.url)).map(f=>'src/'+f)];
  for(const file of files){
    const text=read(file);
    assert.doesNotMatch(text,/\/\.netlify\//,file+': no /.netlify/ paths');assert.doesNotMatch(text,/data-netlify|netlify-identity/i,file+': no Netlify Forms or Identity');
    assert.doesNotMatch(text.replaceAll('https://mrsaymaz.netlify.app/api/ulti',''),/netlify/i,file+': only the English League address mentions Netlify');
  }
  assert.match(read('public/config.js'),/ultiApi: 'https:\/\/mrsaymaz\.netlify\.app\/api\/ulti'/);
});

test('the release packager makes a Vercel drag-and-drop folder with only the hosting rules',()=>{
  const script=read('scripts/package-split-release.py');
  assert.match(script,/for kind in \['Ready-to-Play','Complete-Source','Vercel'\]/);
  assert.match(script,/drop=\{'headers':config\.get\('headers',\[\]\)\}/);assert.match(script,/for key in \['redirects','rewrites'\]/);
  assert.match(script,/put\(z,prefix\+'vercel\.json',vercel_drop_config\(\)\.encode\(\)\)/);
});
