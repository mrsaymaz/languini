// "Who are you?" (English League v11.7.0): a student taps their name from the League roster once on this
// device, so each Ulti win the League logs says who earned it. They have already chosen a team and a lesson
// (grade) in setup, so the picker lists only that grade's classes and, in a class, only that team's names.
// A grade with one class (6-C, 7-A, 8-B) goes straight to the names. "Not here? Show everyone" opens every
// grade and team; "Not on the list? Play without a name" plays as before and does not ask again.
// The League gives a named student's wins to their own class grade and League team.
import {TEAMS} from './core.mjs';

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const TEAM_NAMES=Object.freeze(Object.fromEntries(TEAMS.map(t=>[t.id,t.name])));
const teamColor=id=>TEAMS.find(t=>t.id===id)?.color||'#5f7165';
// Turkish alphabetical order: Ç after C, Ğ after G, İ/I, Ö after O, Ş after S, Ü after U.
export const collate=(a,b)=>String(a).localeCompare(String(b),'tr',{sensitivity:'base'});
export const sortStudents=list=>[...list].sort((a,b)=>collate(a.name,b.name)||collate(a.id,b.id));
// The students the picker lists: the chosen team only, unless "everyone" is on.
export const teammates=(students=[],team='',all=false)=>students.filter(p=>all||!team||p.team===team);
// The classes worth showing: those with at least one listed student.
export function pickerClasses(classes=[],students=[],team='',all=false){
  const listed=new Set(teammates(students,team,all).map(p=>p.className));
  return [...new Set([...classes,...listed])].filter(c=>listed.has(c)).sort();
}
// Which step the picker shows. A grade with a single class skips the class step (not in "everyone",
// which has grade tabs and lists every team).
export function pickerStep(p){
  const students=p.roster?.students||[];
  if(p.studentId&&students.some(s=>s.id===p.studentId))return 'confirm';
  if(!p.className&&!p.loading&&!p.all){
    const classes=pickerClasses(p.roster?.classes,students,p.team,false);
    if(classes.length===1){p.className=classes[0];p.autoClass=true;}
  }
  if(p.className)return 'names';
  return p.loading?'loading':'classes';
}
const links=all=>`<div class="student-links">${all?'':'<button type="button" class="student-link" data-student="all">Not here? Show everyone</button>'}<button type="button" class="student-link" data-student="skip">Not on the list? Play without a name</button></div>`;
const ask=text=>`<p class="student-ask">${esc(text)}</p>`;
const dot=team=>`<i class="student-team-dot" style="--team-color:${teamColor(team)}" aria-hidden="true"></i>`;
function gradeTabs(grade){
  return `<div class="student-grades" role="group" aria-label="Grade">${[5,6,7,8].map(g=>`<button type="button" class="student-grade" data-student="grade" data-value="${g}" aria-pressed="${g===grade}">Grade ${g}</button>`).join('')}</div>`;
}
export function classStepMarkup({grade=5,team='',all=false,roster=null,loading=false,offline=false}={}){
  const students=roster?.students||[],shown=pickerClasses(roster?.classes,students,team,all),teamName=TEAM_NAMES[team]||'';
  const question=all||!teamName?'Which class are you in?':`Grade ${grade} ${teamName}! Which class are you in?`;
  const body=loading?'<p class="student-note">Loading the class list…</p>'
    :offline?'<p class="student-note">The class list can\'t be loaded right now.</p><button type="button" class="secondary-button student-retry" data-student="retry">Try again</button>'
    :shown.length?`<div class="student-classes">${shown.map(c=>`<button type="button" class="student-class" data-student="class" data-value="${esc(c)}">${esc(c)}</button>`).join('')}</div>`
    :`<p class="student-note">No names are listed here yet.</p>`;
  return `${ask(question)}${all?gradeTabs(grade):''}${body}${links(all)}`;
}
export function nameStepMarkup({className='',team='',all=false,roster=null,canGoBack=true}={}){
  const teamName=TEAM_NAMES[team]||'';
  const list=sortStudents(teammates(roster?.students||[],team,all).filter(p=>p.className===className))
    .map(p=>`<button type="button" class="student-name" data-student="pick" data-value="${esc(p.id)}">${dot(p.team)}<span>${esc(p.name)}</span></button>`).join('');
  const hello=all||!teamName?`Hello, ${className}!`:`Hello, ${className} ${teamName}!`;
  const back=canGoBack?'<button type="button" class="text-button student-back" data-student="back">◀ Classes</button>':'';
  return `${ask(hello+' Tap your name.')}<div class="student-names">${list||'<p class="student-note">No names in this class yet.</p>'}</div>${back}${links(all)}`;
}
export function confirmMarkup({student}={}){
  const team=TEAM_NAMES[student.team]||student.team,grade=student.className.charAt(0);
  return `${ask(`Are you ${student.name}?`)}<div class="student-card" style="--team-color:${teamColor(student.team)}"><b>${esc(student.name)}</b><span>${esc(student.className)} · ${esc(team)}</span><small>Your wins add Ulti to Grade ${esc(grade)} ${esc(team)}.</small></div><div class="student-row"><button type="button" class="secondary-button" data-student="back-names">No, go back</button><button type="button" class="primary-button" data-student="confirm">Yes, that's me!</button></div>`;
}
// The setup pill: who is playing, with a way to change it (students sharing a tablet).
export function studentPillMarkup(student){
  if(!student)return '<span class="student-pill-icon" aria-hidden="true">👤</span><span class="student-pill-text">Who are you?</span><small>Choose</small>';
  return `${dot(student.team)}<span class="student-pill-text"><em>Playing as </em><b>${esc(student.name)}</b> · ${esc(student.className)}</span><small>Change</small>`;
}
export function studentPillLabel(student){return student?`Playing as ${student.name}, ${student.className}. Change`:'Who are you? Choose your name';}

// The picker dialog. open() resolves true when the student chose a name or chose to play without one,
// and false when the dialog was closed without choosing.
export class StudentPicker{
  constructor({root,body,league,getContext,onOpen,onClose,onChosen}){
    Object.assign(this,{root,body,league,getContext,onOpen,onClose,onChosen});this.state=null;this.resolve=null;
    root.addEventListener('click',e=>{if(e.target===root){this.close();return;}const b=e.target.closest?.('[data-student]');if(b)this.act(b.dataset.student,b.dataset.value);});
  }
  get isOpen(){return !!this.state;}
  // Before Play: asks only when the League is on and nobody has chosen (or skipped) on this device.
  ensure(){
    if(!this.league.enabled||this.league.student()||this.league.studentSkipped())return Promise.resolve(true);
    return this.open({fromPlay:true});
  }
  open({fromPlay=false}={}){
    if(!this.league.enabled)return Promise.resolve(true);
    if(this.state)this.finish(false);
    const {grade,team}=this.getContext();
    this.state={grade:[5,6,7,8].includes(grade)?grade:5,team,all:false,className:null,autoClass:false,studentId:null,roster:null,loading:true,offline:false,fromPlay};
    const done=new Promise(r=>{this.resolve=r;});
    this.load();this.onOpen?.();this.focus();
    return done;
  }
  close(){if(this.state)this.finish(false);}
  finish(ok){const done=this.resolve;this.state=null;this.resolve=null;this.onClose?.();done?.(ok);}
  // The cached list shows at once; a fresh one replaces it when the League answers.
  async load(){
    const p=this.state;if(!p)return;const grade=p.grade;
    p.roster=this.league.cachedRoster(grade);p.loading=!p.roster;p.offline=false;this.render();
    const fresh=await this.league.roster(grade).catch(()=>null);
    if(this.state!==p||p.grade!==grade)return;
    p.roster=fresh||p.roster;p.loading=false;p.offline=!fresh?.online&&!p.roster?.students?.length;
    // A fresh list may no longer hold the chosen class or name.
    if(p.className&&!(p.roster?.students||[]).some(s=>s.className===p.className)){p.className=null;p.autoClass=false;}
    if(p.studentId&&!(p.roster?.students||[]).some(s=>s.id===p.studentId))p.studentId=null;
    // Keep focus where the student is; move it to the first choice only if it was lost with the old list.
    this.render();if(!this.body.contains?.(globalThis.document?.activeElement))this.focus();
  }
  render(){
    const p=this.state;if(!p)return;const step=pickerStep(p);p.step=step;
    const chosen=p.roster?.students?.find(s=>s.id===p.studentId);
    this.body.innerHTML=step==='confirm'?confirmMarkup({student:chosen})
      :step==='names'?nameStepMarkup({className:p.className,team:p.team,all:p.all,roster:p.roster,canGoBack:!p.autoClass})
      :classStepMarkup({grade:p.grade,team:p.team,all:p.all,roster:p.roster,loading:p.loading,offline:p.offline});
    this.body.dataset.step=step;
  }
  // Keyboard and screen-reader users land on the first choice of each step.
  focus(){
    const target=this.body.querySelector?.('.student-class,.student-name,[data-student="confirm"],[data-student="retry"],.student-grade[aria-pressed="true"]');
    target?.focus?.();
  }
  act(action,value){
    const p=this.state;if(!p)return;
    if(action==='grade'){const g=Number(value);if(![5,6,7,8].includes(g))return;Object.assign(p,{grade:g,className:null,autoClass:false,studentId:null});this.load();this.focusGrade();return;}
    if(action==='all'){Object.assign(p,{all:true,className:null,autoClass:false,studentId:null});this.render();this.focus();return;}
    if(action==='retry'){this.load();return;}
    if(action==='class'){if(!(p.roster?.students||[]).some(s=>s.className===value))return;p.className=value;}
    else if(action==='pick'){if(!(p.roster?.students||[]).some(s=>s.id===value))return;p.studentId=value;}
    else if(action==='back')Object.assign(p,{className:null,autoClass:false,studentId:null});
    else if(action==='back-names')p.studentId=null;
    else if(action==='confirm'){const s=p.roster?.students?.find(x=>x.id===p.studentId),chosen=s&&this.league.chooseStudent(s);if(!chosen)return;const fromPlay=p.fromPlay;this.finish(true);this.onChosen?.(chosen,{fromPlay});return;}
    else if(action==='skip'){this.league.skipStudent();this.finish(true);return;}
    else return;
    this.render();this.focus();
  }
  focusGrade(){this.body.querySelector?.('.student-grade[aria-pressed="true"]')?.focus?.();}
}
