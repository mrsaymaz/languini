// "Who are you?" (English League v11.7.0): students tap their name from the League roster once on a device,
// so each Ulti win names who earned it; a named student's wins go to their own class grade and League team.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {Element} from './dom-double.mjs';
import {LEAGUE_URL,createLeague,startRequest,validStudentId,cleanRoster,creditedPool,ultiResultHTML} from '../src/ulti.mjs';
import {StudentPicker,pickerStep,pickerClasses,teammates,sortStudents,collate,classStepMarkup,nameStepMarkup,confirmMarkup,studentPillMarkup} from '../src/student-picker.mjs';
import {BistroGame,TEAMS} from '../src/core.mjs';

const memoryStorage=()=>{const m=new Map();return {getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),map:m};};
const ROSTER5={status:'success',rosterVersion:1,grade:5,classes:['5-A','5-C'],students:[
  {id:'5-A:slytherin:0',name:'Zeynep',className:'5-A',team:'slytherin'},
  {id:'5-A:gryffindor:1',name:'Çağrı',className:'5-A',team:'gryffindor'},
  {id:'5-A:gryffindor:2',name:'Cem',className:'5-A',team:'gryffindor'},
  {id:'5-A:gryffindor:3',name:'<b>Ece</b>',className:'5-A',team:'gryffindor'},
  {id:'5-C:hufflepuff:0',name:'Emir',className:'5-C',team:'hufflepuff'},
  {id:'5-C:gryffindor:0',name:'Ömer',className:'5-C',team:'gryffindor'},
  {id:'bad id!',name:'Bad id',className:'5-A',team:'slytherin'},
  {id:'5-A:x:9',name:'Bad team',className:'5-A',team:'dragons'},
  {id:'5-a:slytherin:8',name:'Bad class',className:'5-a',team:'slytherin'},
  {id:'6-C:slytherin:0',name:'Other grade',className:'6-C',team:'slytherin'},
  {id:'5-A:slytherin:7',name:'   ',className:'5-A',team:'slytherin'},
  {id:'5-A:slytherin:0',name:'Duplicate',className:'5-A',team:'slytherin'}]};
const ROSTER6={status:'success',rosterVersion:1,grade:6,classes:['6-C'],students:[
  {id:'6-C:gryffindor:0',name:'Deniz',className:'6-C',team:'gryffindor'},{id:'6-C:ravenclaw:0',name:'Ece',className:'6-C',team:'ravenclaw'}]};
// A stand-in League: answers roster/start/claim and logs every request body.
function fakeLeague({rosters={5:ROSTER5,6:ROSTER6},claim={status:'success',points:8}}={}){
  const log=[];let offline=false;
  const fetchImpl=async(url,init)=>{const body=JSON.parse(init.body);log.push({url,body});if(offline)throw TypeError('offline');
    const data=body.action==='roster'?rosters[body.grade]||{status:'error'}:body.action==='start'?{status:'success',ticket:'T'+log.length}:body.action==='claim'?claim:{status:'success'};
    return {status:data.status==='error'?400:200,ok:data.status!=='error',json:async()=>data};};
  return {log,fetchImpl,setOffline:v=>{offline=v;}};
}
const make=(f,storage=memoryStorage(),api=LEAGUE_URL)=>createLeague({api,storage,fetchImpl:f.fetchImpl});

test('Student IDs are the roster form only',()=>{
  assert.ok(validStudentId('5-A:slytherin:0'));assert.ok(validStudentId('x'.repeat(100)));
  for(const bad of ['','a b','x'.repeat(101),null,5,'<b>','5-A:slytherin:0;'])assert.equal(validStudentId(bad),false,String(bad));
});

test('the roster is asked for without a key, checked, cached per grade, and shown from the cache offline',async()=>{
  const f=fakeLeague(),storage=memoryStorage(),league=make(f,storage);
  assert.equal(league.cachedRoster(5),null);
  const r=await league.roster(5);
  assert.deepEqual(f.log[0].body,{action:'roster',grade:5});assert.equal(f.log[0].url,LEAGUE_URL);
  assert.equal(r.online,true);assert.deepEqual(r.classes,['5-A','5-C']);
  assert.deepEqual(r.students.map(s=>s.id),['5-A:slytherin:0','5-A:gryffindor:1','5-A:gryffindor:2','5-A:gryffindor:3','5-C:hufflepuff:0','5-C:gryffindor:0'],'bad ids, classes, teams, other grades, blank names and duplicates are dropped');
  assert.equal(r.students[1].name,'Çağrı','Turkish letters are kept');
  // Shown at once from the cache on the next launch; offline, roster() falls back to the cache.
  f.setOffline(true);const again=make(f,storage);
  assert.equal(again.cachedRoster(5).students.length,6);assert.equal(again.cachedRoster(5).online,false);
  const cached=await again.roster(5);assert.equal(cached.online,false);assert.equal(cached.students.length,6);
  assert.equal(await again.roster(7),null,'nothing cached and offline: no list');
  // A tampered cache is checked again when read.
  const raw=JSON.parse(storage.getItem('languini-league.v1'));raw.rosters[5].students.push({id:'x y',name:'Hack',className:'5-A',team:'slytherin'});storage.setItem('languini-league.v1',JSON.stringify(raw));
  assert.equal(make(f,storage).cachedRoster(5).students.length,6);
  // An unknown grade is refused by the League and never asked for by the game.
  f.setOffline(false);const fresh=make(f);assert.equal(await fresh.roster(9),null);assert.equal(f.log.some(x=>x.body.grade===9),false);
  assert.equal(await fresh.roster(8),null,'{status:"error"} gives no list');
  assert.deepEqual(cleanRoster(5,null),{classes:[],students:[]});
});

test('the student id goes into start only when it is valid; without it start is unchanged',async()=>{
  const base={id:'s1',eligible:true,grade:5,unit:'g5u1',team:'gryffindor',arena:'courtyard',difficulty:'relaxed'};
  assert.deepEqual(startRequest({...base,student:'5-A:slytherin:0'}),{grade:5,team:'gryffindor',arena:0,pace:'relaxed',unit:'g5u1',student:'5-A:slytherin:0'});
  for(const bad of [undefined,'','bad id!','x'.repeat(101),42])assert.equal('student' in startRequest({...base,student:bad}),false,String(bad));
  const f=fakeLeague(),league=make(f);
  await league.start({...base,student:'5-A:slytherin:0'});await league.start({...base,id:'s2'});await league.start({...base,id:'s3',student:'<script>'});
  const device=league.device(),starts=f.log.filter(x=>x.body.action==='start').map(x=>x.body);
  assert.deepEqual(starts[0],{action:'start',game:'languini',grade:5,team:'gryffindor',arena:0,pace:'relaxed',unit:'g5u1',student:'5-A:slytherin:0',device});
  assert.deepEqual(starts[1],{action:'start',game:'languini',grade:5,team:'gryffindor',arena:0,pace:'relaxed',unit:'g5u1',device});
  assert.equal('student' in starts[2],false);assert.ok(starts.every(b=>b.game==='languini'),'always this game\'s own League id');
  // The shift freezes the student when it opens; demonstrations carry none.
  const bank=JSON.parse(fs.readFileSync(new URL('../public/data/language.json',import.meta.url))),tasks=bank[0].units[0].tasks,config={grade:5,unit:'g5u1',team:'gryffindor',arena:'courtyard',difficulty:'relaxed'};
  const game=new BistroGame({...config,student:'5-A:slytherin:0'},tasks);assert.equal(game.shift.student,'5-A:slytherin:0');assert.ok(Object.isFrozen(game.shift));
  assert.equal('student' in new BistroGame({...config,student:''},tasks).shift,false);
  assert.equal('student' in new BistroGame({...config,student:'5-A:slytherin:0'},tasks,{demoSetting:'tablet'}).shift,false);
});

test('the win message uses the grade and team the League credited, else the shift\'s own',async()=>{
  const shift={id:'s1',eligible:true,grade:6,unit:'g6u1',team:'gryffindor',arena:'courtyard',difficulty:'relaxed',student:'5-A:slytherin:0'};
  const f=fakeLeague({claim:{status:'success',points:8,grade:5,team:'slytherin',student:{id:'5-A:slytherin:0',name:'Zeynep',className:'5-A'}}}),league=make(f);
  await league.start(shift);const result=await league.claim('s1');
  assert.equal(result.state,'counted');assert.equal(result.grade,5);assert.equal(result.team,'slytherin');
  const name=id=>TEAMS.find(t=>t.id===id).name;
  assert.equal(ultiResultHTML(result,shift,name),'<b>+8 Ulti</b><span>for Grade 5 Slytherin!</span>');
  assert.equal(ultiResultHTML({state:'counted',points:6},shift,name),'<b>+6 Ulti</b><span>for Grade 6 Gryffindor!</span>','no credited pool: the game\'s own grade and team');
  assert.deepEqual(creditedPool({grade:9,team:'dragons'},shift),{grade:6,team:'gryffindor'},'invalid credited values are ignored');
  const plain=fakeLeague({claim:{status:'success',points:4}}),other=make(plain);await other.start({...shift,id:'s2'});
  assert.deepEqual(await other.claim('s2'),{state:'counted',points:4,requested:undefined,deviceWins:undefined,reason:null,duplicate:false});
});

const team=id=>({gryffindor:'Gryffindor'}[id]);
test('only the chosen team\'s names and classes are listed; "Show everyone" lists every team with grade tabs',()=>{
  const roster=cleanRoster(5,ROSTER5.students);
  assert.deepEqual(pickerClasses(roster.classes,roster.students,'slytherin'),['5-A'],'5-C has no Slytherin names');
  assert.deepEqual(pickerClasses(roster.classes,roster.students,'gryffindor'),['5-A','5-C']);
  assert.deepEqual(pickerClasses(roster.classes,roster.students,'hufflepuff'),['5-C']);
  assert.deepEqual(pickerClasses(roster.classes,roster.students,'gryffindor',true),['5-A','5-C']);
  assert.equal(teammates(roster.students,'slytherin').length,1);assert.equal(teammates(roster.students,'slytherin',true).length,6);
  const names=nameStepMarkup({className:'5-A',team:'gryffindor',roster});
  assert.match(names,/Hello, 5-A Gryffindor! Tap your name\./);assert.doesNotMatch(names,/Zeynep/);assert.match(names,/Cem/);
  assert.match(names,/Not here\? Show everyone/);assert.match(names,/Not on the list\? Play without a name/);
  const everyone=nameStepMarkup({className:'5-A',team:'gryffindor',all:true,roster});assert.match(everyone,/Zeynep/);assert.doesNotMatch(everyone,/Show everyone/);assert.match(everyone,/Play without a name/);
  const classes=classStepMarkup({grade:5,team:'gryffindor',all:true,roster});
  assert.equal((classes.match(/data-student="grade"/g)||[]).length,4);assert.match(classes,/data-value="5" aria-pressed="true"/);assert.match(classes,/>5-C</);
  assert.match(classStepMarkup({grade:5,team:'gryffindor',offline:true}),/The class list can't be loaded right now\.[\s\S]*Try again[\s\S]*Play without a name/);
  assert.match(classStepMarkup({grade:5,team:'gryffindor',loading:true}),/Loading the class list/);
});

test('a grade with one class goes straight to the names, without a way back to classes',()=>{
  const one={grade:6,team:'gryffindor',all:false,className:null,autoClass:false,studentId:null,roster:cleanRoster(6,ROSTER6.students),loading:false};
  assert.equal(pickerStep(one),'names');assert.equal(one.className,'6-C');assert.equal(one.autoClass,true);
  assert.doesNotMatch(nameStepMarkup({className:'6-C',team:'gryffindor',roster:one.roster,canGoBack:!one.autoClass}),/Classes/);
  // In a two-class grade, a team with names in only one class also goes straight to its names.
  const single={...one,grade:5,className:null,autoClass:false,roster:cleanRoster(5,ROSTER5.students),team:'hufflepuff'};assert.equal(pickerStep(single),'names');assert.equal(single.className,'5-C');
  const two={...one,grade:5,className:null,autoClass:false,roster:cleanRoster(5,ROSTER5.students),team:'slytherin',all:true};
  assert.equal(pickerStep(two),'classes','not in "everyone", which has grade tabs');
  assert.equal(pickerStep({...two,all:false,team:''}),'classes','two classes: the class step stays');
  assert.equal(pickerStep({...one,className:null,loading:true,roster:null}),'loading');
});

test('names sort in Turkish alphabetical order and are always escaped',()=>{
  const names=['Şule','Selin','Zeynep','Çağrı','Cem','İpek','Irmak','Ömer','Oğuz','Ümit','Uğur','Gül','Göktuğ','ece','Emir'];
  assert.deepEqual(sortStudents(names.map((name,i)=>({id:'5-A:gryffindor:'+i,name}))).map(s=>s.name),['Cem','Çağrı','ece','Emir','Göktuğ','Gül','Irmak','İpek','Oğuz','Ömer','Selin','Şule','Uğur','Ümit','Zeynep']);
  assert.ok(collate('Çağrı','Cem')>0&&collate('Çağrı','Dilek')<0);
  const roster=cleanRoster(5,ROSTER5.students),html=nameStepMarkup({className:'5-A',team:'gryffindor',roster});
  assert.ok(html.includes('&lt;b&gt;Ece&lt;/b&gt;'));assert.equal(html.includes('<b>Ece</b>'),false);
  assert.ok(html.indexOf('Cem')<html.indexOf('Çağrı'));
  const card=confirmMarkup({student:{id:'5-A:slytherin:0',name:'<i>Zeynep</i>',className:'5-A',team:'slytherin'}});
  assert.match(card,/Are you &lt;i&gt;Zeynep&lt;\/i&gt;\?/);assert.match(card,/5-A · Slytherin/);assert.match(card,/Your wins add Ulti to Grade 5 Slytherin\./);assert.match(card,/No, go back/);assert.match(card,/Yes, that's me!/);
  assert.match(studentPillMarkup(null),/Who are you\?[\s\S]*Choose/);assert.match(studentPillMarkup({name:'<x>',className:'5-A',team:'slytherin'}),/Playing as <\/em><b>&lt;x&gt;<\/b> · 5-A[\s\S]*Change/);
});

// The dialog with the game's DOM stand-in.
function pickerFor(league,context={grade:5,team:'gryffindor'}){
  const root=new Element('section'),body=new Element('div');root.append(body);const events=[];
  const picker=new StudentPicker({root,body,league,getContext:()=>context,onOpen:()=>{root.hidden=false;events.push('open');},onClose:()=>{root.hidden=true;events.push('close');},onChosen:s=>events.push('chosen:'+s.id)});
  const tap=(selector,text)=>{const b=body.querySelectorAll(selector).find(n=>text===undefined||n.textContent.includes(text));assert.ok(b,`${selector} ${text??''} in ${body.innerHTML}`);b.click();};
  return {root,body,picker,events,tap};
}
const settle=()=>new Promise(r=>setTimeout(r,0));

test('Play asks once: choosing a name saves it on the device and is not asked again',async()=>{
  const f=fakeLeague(),storage=memoryStorage(),league=make(f,storage),{body,picker,events,tap}=pickerFor(league);
  const asked=picker.ensure();await settle();
  assert.equal(body.dataset.step,'classes');assert.deepEqual(body.querySelectorAll('.student-class').map(b=>b.textContent),['5-A','5-C'],'classes with Gryffindor names');
  tap('.student-class','5-A');assert.equal(body.dataset.step,'names');
  assert.deepEqual(body.querySelectorAll('.student-name').map(b=>b.textContent),['<b>Ece</b>','Cem','Çağrı']);
  tap('[data-student="all"]');assert.equal(body.dataset.step,'classes');tap('.student-class','5-A');
  assert.ok(body.querySelectorAll('.student-name').some(b=>b.textContent==='Zeynep'),'everyone: other teams too');
  tap('.student-name','Zeynep');assert.equal(body.dataset.step,'confirm');assert.match(body.textContent,/Your wins add Ulti to Grade 5 Slytherin\./);
  tap('[data-student="back-names"]');assert.equal(body.dataset.step,'names');tap('.student-name','Zeynep');tap('[data-student="confirm"]');
  assert.equal(await asked,true);assert.deepEqual(events,['open','close','chosen:5-A:slytherin:0']);
  const reloaded=make(f,storage);assert.deepEqual(reloaded.student(),{id:'5-A:slytherin:0',name:'Zeynep',className:'5-A',team:'slytherin',grade:5});
  assert.equal(await pickerFor(reloaded).picker.ensure(),true,'not asked again on this device');
  // Reopened from the menu pill: the cached list shows at once and is refreshed in the background.
  const second=pickerFor(reloaded),reopened=second.picker.open();
  assert.equal(second.body.dataset.step,'classes','no "Loading" wait with a cached list');assert.equal(f.log.filter(x=>x.body.action==='roster').length,2);
  second.picker.close();assert.equal(await reopened,false);assert.equal(reloaded.student().id,'5-A:slytherin:0','closing keeps the saved name');
});

test('"Show everyone" grade tabs, closing without choosing, and playing without a name',async()=>{
  const f=fakeLeague(),league=make(f),{body,picker,events,tap}=pickerFor(league,{grade:5,team:'ravenclaw'});
  let asked=picker.ensure();await settle();
  assert.match(body.textContent,/No names are listed here yet/,'no Ravenclaw names in Grade 5');
  tap('[data-student="all"]');tap('.student-grade','Grade 6');await settle();
  assert.deepEqual(body.querySelectorAll('.student-class').map(b=>b.textContent),['6-C']);assert.ok(f.log.some(x=>x.body.action==='roster'&&x.body.grade===6));
  picker.close();assert.equal(await asked,false,'closing returns to the menu without playing');assert.equal(league.student(),null);assert.equal(league.studentSkipped(),false);
  asked=picker.ensure();await settle();assert.equal(events.filter(e=>e==='open').length,2,'Play asks again next time');
  tap('[data-student="skip"]');assert.equal(await asked,true);assert.equal(league.studentSkipped(),true);assert.equal(league.student(),null);
  assert.equal(await picker.ensure(),true);assert.equal(events.filter(e=>e==='open').length,2,'not asked again after playing without a name');
  // The menu pill still reopens it, so students sharing a tablet can switch.
  const reopened=picker.open();await settle();assert.equal(events.filter(e=>e==='open').length,3);tap('[data-student="all"]');tap('.student-class','5-A');tap('.student-name','Cem');tap('[data-student="confirm"]');
  assert.equal(await reopened,true);assert.equal(league.student().id,'5-A:gryffindor:2');assert.equal(league.studentSkipped(),false);
});

test('offline with nothing cached: a Try again button, and play is never blocked',async()=>{
  const f=fakeLeague(),league=make(f),{body,picker,tap}=pickerFor(league);f.setOffline(true);
  const asked=picker.ensure();assert.match(body.textContent,/Loading the class list/);await settle();
  assert.match(body.textContent,/The class list can't be loaded right now\./);
  f.setOffline(false);tap('[data-student="retry"]');await settle();assert.equal(body.dataset.step,'classes');
  f.setOffline(true);tap('[data-student="skip"]');assert.equal(await asked,true);
});

test('no picker, roster request or student when ultiApi is empty',async()=>{
  const f=fakeLeague(),league=make(f,memoryStorage(),''),{picker,events}=pickerFor(league);
  assert.equal(await picker.ensure(),true);assert.equal(await picker.open(),true);assert.deepEqual(events,[]);
  assert.equal(await league.roster(5),null);assert.equal(league.cachedRoster(5),null);assert.equal(league.student(),null);assert.equal(f.log.length,0);
  const app=fs.readFileSync(new URL('../src/app.mjs',import.meta.url),'utf8'),html=fs.readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
  assert.match(html,/id="setup-student"[^>]*hidden/,'the pill stays hidden until the League is known to be on');
  assert.match(app,/const on=league\.enabled;pill\.hidden=!on;/);
  assert.match(app,/async function play\(\)\{if\(studentPicker&&!\(await studentPicker\.ensure\(\)\)\)return;requestService\(\);\}/);
  assert.match(app,/\$\('setup-form'\)\.addEventListener\('submit',e=>\{e\.preventDefault\(\);play\(\);\}\);/);
  assert.match(app,/new BistroGame\(\{\.\.\.config,student:league\.student\(\)\?\.id\|\|''\}/);
  assert.match(html,/<div class="setup-footer"><button id="setup-student"[^>]*><\/button><button id="setup-design"/,'the pill shares the Design row');
});
