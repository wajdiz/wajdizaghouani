/* Guided interval workouts (station style): timers, 3D demo of each move, beeps for the last 5 seconds, voice cues.
   Uses window.MP3D from index.html: T3 (the 680 exercises) and D3SRC (Form check's 3D demo module). */
(function(){
'use strict';
const T3=(window.MP3D&&window.MP3D.T3)||[], D3SRC=(window.MP3D&&window.MP3D.D3SRC)||'https://wajdiz.github.io/form-check/js/demo3d.js';
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const KC='muscle-program-guided-custom', KL='muscle-program-guided-log', KO='muscle-program-guided-opts';
const read=(k,d)=>{try{const v=JSON.parse(localStorage.getItem(k));return v==null?d:v}catch(e){return d}};
const write=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
const NAME={};for(const t of T3)NAME[t[0]]=t[1];
const nm=id=>NAME[id]||id;

const PRESETS=[
 {id:'burn',name:'Full body burner',note:'No equipment. Cardio and strength mixed.',work:45,rest:15,rounds:3,brk:60,ex:['jumping-jack','bodyweight-squat','push-up','mountain-climber','bodyweight-reverse-lunge','glute-bridge','burpee','high-knees-running','front-plank-on-elbows']},
 {id:'db',name:'Dumbbell strength circuit',note:'One pair of dumbbells. Pick a weight you can move well for the whole interval.',work:40,rest:20,rounds:3,brk:60,ex:['dumbbell-goblet-squat','floor-press','dumbbell-single-arm-row','dumbbell-reverse-lunge','standing-dumbbell-overhead-press','dumbbell-stiff-leg-deadlift','dumbbell-curl','dumbbell-tricep-kickback']},
 {id:'gym',name:'Gym machines circuit',note:'Move from machine to machine. Set each one up before you start.',work:45,rest:20,rounds:3,brk:90,ex:['machine-leg-press','machine-chest-press','lat-pulldown','machine-lateral-raise','seated-leg-curl','cable-rope-pushdown','cable-rope-face-pulls','machine-crunch']},
 {id:'legs',name:'Lower body intervals',note:'No equipment. Legs and glutes, with some jumping.',work:40,rest:20,rounds:3,brk:60,ex:['jump-squats','bodyweight-reverse-lunge','glute-bridge','skater-bound','wall-sit','bodyweight-alternating-lateral-lunge','tuck-jump','single-leg-glute-bridge']},
 {id:'upper',name:'Upper body, no equipment',note:'Push-ups, dips on a bench or chair, and back work on the floor.',work:40,rest:20,rounds:3,brk:60,ex:['push-up','pike-push-up','bench-dips','supermans','wide-push-up','prone-y-t-raises','diamond-push-ups','bear-crawl']},
 {id:'core',name:'Core 15',note:'No equipment. Short and steady.',work:30,rest:15,rounds:2,brk:45,ex:['crunches','dead-bug','bodyweight-russian-twist','reverse-crunch','elbow-side-plank','v-up','hollow-body-hold','front-plank-on-elbows']},
 {id:'easy',name:'Low impact, joint friendly',note:'No jumping. Good for a first try or a lighter day.',work:40,rest:20,rounds:2,brk:60,ex:['bodyweight-box-squat','incline-push-up','glute-bridge','bodyweight-step-up','dead-bug','bodyweight-reverse-lunge','supermans','wall-sit']}
];
const fmt=s=>{s=Math.max(0,Math.ceil(s));return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')};
const total=w=>10+w.rounds*(w.ex.length*w.work+(w.ex.length-1)*w.rest)+(w.rounds-1)*w.brk;

let root=null, view='list', cur=null, opts=Object.assign({beeps:true,voice:true},read(KO,{})), q='', draft=null;
let run=null, timer=null, lock=null, ac=null, demo=null, demoClip='', d3=null;

function el(){ if(root) return root;
  root=document.createElement('div'); root.id='gw'; root.hidden=true; root.setAttribute('role','dialog'); root.setAttribute('aria-modal','true'); root.setAttribute('aria-label','Guided workouts');
  document.body.appendChild(root);
  root.addEventListener('click',onClick); root.addEventListener('input',onInput);
  return root; }
function open(){ el().hidden=false; document.documentElement.classList.add('gwopen'); view='list'; paint(); }
function close(){ stop(); el().hidden=true; document.documentElement.classList.remove('gwopen'); }

/* ---------- screens ---------- */
function customs(){ const c=read(KC,[]); return Array.isArray(c)?c.filter(w=>w&&Array.isArray(w.ex)&&w.ex.length&&w.ex.every(i=>NAME[i])):[] }
function paint(){
  if(view==='run') return;
  const r=el();
  if(view==='list'){
    const log=read(KL,[]).slice(-5).reverse();
    r.innerHTML=head('Guided workouts')+'<div class="gwbody"><p class="note">Station workouts: each exercise runs for a set time, then a short rest, round after round. The timer counts down in minutes and seconds, a 3D figure shows each move, beeps mark the last 5 seconds, and a voice tells you what comes next.</p>'+
      PRESETS.concat(customs()).map(w=>'<button type="button" class="gwcard" data-w="'+esc(w.id)+'"><b>'+esc(w.name)+'</b><span>'+Math.round(total(w)/60)+' min, '+w.ex.length+' exercises, '+w.rounds+' round'+(w.rounds>1?'s':'')+'</span><small>'+esc(w.note||'Your own workout')+'</small></button>').join('')+
      '<button type="button" class="btn pri wide" data-new>Build your own</button>'+
      (log.length?'<h3>Recent</h3><ul class="gwlog">'+log.map(l=>'<li>'+esc(l.d)+': '+esc(l.name)+', '+l.mins+' min'+(l.full?'':' (stopped early)')+'</li>').join('')+'</ul>':'')+'</div>';
  } else if(view==='setup'){
    const w=cur;
    r.innerHTML=head(w.name,true)+'<div class="gwbody"><p class="note">'+esc(w.note||'')+'</p>'+
      '<div class="gwset">'+step('work','Work',w.work,'s')+step('rest','Rest',w.rest,'s')+step('rounds','Rounds',w.rounds,'')+step('brk','Break between rounds',w.brk,'s')+'</div>'+
      '<p class="gwtot">Total time: <b>'+fmt(total(w))+'</b> (includes a 10 second start)</p>'+
      '<div class="gwtog"><label><input type="checkbox" data-opt="beeps"'+(opts.beeps?' checked':'')+'> Beeps</label><label><input type="checkbox" data-opt="voice"'+(opts.voice?' checked':'')+'> Voice</label></div>'+
      '<ol class="gwlist">'+w.ex.map(i=>'<li>'+esc(nm(i))+'</li>').join('')+'</ol>'+
      '<p class="note">On iPhone, turn the ring switch off silent mode to hear the beeps. The screen stays on during the workout.</p>'+
      (w.custom?'<button type="button" class="btn quiet" data-edit>Edit exercises</button> <button type="button" class="btn quiet" data-del>Delete this workout</button>':'')+
      '</div><div class="gwfoot"><button type="button" class="btn pri wide big" data-start>Start</button></div>';
  } else if(view==='build'){
    const d=draft, qs=q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hits=qs.length?T3.filter(t=>qs.every(x=>(t[1]+' '+t[2]+' '+t[3]).toLowerCase().includes(x))).slice(0,30):[];
    r.innerHTML=head('Build your own',true)+'<div class="gwbody"><label class="gwlab">Name<input id="gwname" value="'+esc(d.name)+'" maxlength="40"></label>'+
      '<h3>Exercises, in order ('+d.ex.length+')</h3>'+(d.ex.length?'<ol class="gwlist ed">'+d.ex.map((i,n)=>'<li><span>'+esc(nm(i))+'</span><button type="button" class="btn quiet sm" data-up="'+n+'" aria-label="Move up">↑</button><button type="button" class="btn quiet sm" data-rm="'+n+'" aria-label="Remove">✕</button></li>').join('')+'</ol>':'<p class="note">Add at least two exercises.</p>')+
      '<label class="gwlab">Add from the 680<input id="gwq" type="search" value="'+esc(q)+'" placeholder="Search: squat, row, plank"></label><div id="gwhits">'+hitsHtml(hits,qs)+'</div></div>'+
      '<div class="gwfoot"><button type="button" class="btn pri wide big" data-save'+(d.ex.length<2?' disabled':'')+'>Save workout</button></div>';
  } else if(view==='done'){
    const s=run.summary;
    r.innerHTML=head('Well done',false,true)+'<div class="gwbody"><p class="gwbig">'+fmt(s.secs)+'</p><p class="gwtot">'+esc(s.name)+': '+s.work+' work intervals'+(s.full?'.':', stopped early.')+'</p><button type="button" class="btn pri wide big" data-again>Back to guided workouts</button></div>';
  }
}
function hitsHtml(hits,qs){ return qs.length?(hits.length?hits.map(t=>'<button type="button" class="gwhit" data-add="'+esc(t[0])+'"><span>'+esc(t[1])+'</span><small>'+esc(t[2])+'</small></button>').join(''):'<p class="note">No match. Try a shorter word.</p>'):'' }
function head(t,back,noclose){ return '<div class="gwhead">'+(back?'<button type="button" class="btn quiet" data-back>‹ Back</button>':'<span></span>')+'<h2>'+esc(t)+'</h2>'+(noclose?'<span></span>':'<button type="button" class="btn quiet" data-close>Close</button>')+'</div>' }
function step(k,l,v,u){ return '<div class="gwstep"><span>'+l+'</span><div><button type="button" class="btn" data-dec="'+k+'" aria-label="Less '+l+'">−</button><b>'+v+(u?' '+u:'')+'</b><button type="button" class="btn" data-inc="'+k+'" aria-label="More '+l+'">+</button></div></div>' }
const LIM={work:[10,180,5],rest:[0,120,5],rounds:[1,8,1],brk:[0,300,15]};

function onInput(e){
  if(e.target.id==='gwq'){ q=e.target.value; const qs=q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    document.getElementById('gwhits').innerHTML=hitsHtml(qs.length?T3.filter(t=>qs.every(x=>(t[1]+' '+t[2]+' '+t[3]).toLowerCase().includes(x))).slice(0,30):[],qs); }
  if(e.target.id==='gwname' && draft) draft.name=e.target.value;
  if(e.target.dataset && e.target.dataset.opt){ opts[e.target.dataset.opt]=e.target.checked; write(KO,opts); }
}
function onClick(e){
  const b=e.target.closest('button'); if(!b) return; const d=b.dataset;
  if('close' in d){ close(); return; }
  if('back' in d){ if(view==='build'&&draft&&draft.from){cur=draft.from;view='setup'} else view='list'; paint(); return; }
  if(d.w){ const w=PRESETS.concat(customs()).find(x=>x.id===d.w); if(!w) return; const saved=read('muscle-program-guided-set-'+w.id,{});
    cur=Object.assign({},w,{ex:w.ex.slice()},pick(saved)); view='setup'; paint(); return; }
  if(d.dec||d.inc){ const k=d.dec||d.inc,[lo,hi,st]=LIM[k]; cur[k]=Math.min(hi,Math.max(lo,cur[k]+(d.inc?st:-st)));
    write('muscle-program-guided-set-'+cur.id,pick(cur)); paint(); return; }
  if('start' in d){ start(); return; }
  if('new' in d){ draft={name:'My workout',ex:[],from:null}; q=''; view='build'; paint(); return; }
  if('edit' in d){ draft={name:cur.name,ex:cur.ex.slice(),from:cur,id:cur.id}; q=''; view='build'; paint(); return; }
  if('del' in d){ write(KC,customs().filter(w=>w.id!==cur.id)); view='list'; paint(); return; }
  if(d.add){ draft.ex.push(d.add); const keep=q; paint(); const i=document.getElementById('gwq'); if(i){i.value=keep;} return; }
  if(d.rm){ draft.ex.splice(+d.rm,1); paint(); return; }
  if(d.up){ const n=+d.up; if(n>0){ [draft.ex[n-1],draft.ex[n]]=[draft.ex[n],draft.ex[n-1]]; } paint(); return; }
  if('save' in d){ if(draft.ex.length<2) return; const list=customs(); const id=draft.id||('c'+Date.now());
    const w={id,custom:true,name:(draft.name||'My workout').trim().slice(0,40)||'My workout',note:'Your own workout',work:40,rest:20,rounds:3,brk:60,ex:draft.ex.slice()};
    const i=list.findIndex(x=>x.id===id); if(i>=0){ Object.assign(w,pick(list[i])); list[i]=w; } else list.push(w);
    write(KC,list); cur=Object.assign({},w,pick(read('muscle-program-guided-set-'+id,{}))); view='setup'; paint(); return; }
  if('again' in d){ view='list'; paint(); return; }
  if('pause' in d){ pauseToggle(); return; }
  if('skip' in d){ jump(+1); return; }
  if('prev' in d){ jump(-1); return; }
  if('end' in d){ finish(false); return; }
}
function pick(o){ const r={}; for(const k of ['work','rest','rounds','brk']) if(Number.isFinite(o[k])) r[k]=Math.min(LIM[k][1],Math.max(LIM[k][0],o[k])); return r; }

/* ---------- the workout itself ---------- */
function plan(w){
  const P=[{t:'ready',s:10,i:0,r:1}];
  for(let r=1;r<=w.rounds;r++){
    w.ex.forEach((id,i)=>{
      P.push({t:'work',s:w.work,i,r});
      const last=i===w.ex.length-1;
      if(!last && w.rest>0) P.push({t:'rest',s:w.rest,i:i+1,r});
      if(last && r<w.rounds && w.brk>0) P.push({t:'break',s:w.brk,i:0,r:r+1});
    });
  }
  return P;
}
function start(){
  unlockSound();
  run={w:cur,P:plan(cur),k:0,end:0,left:0,paused:false,lastSec:null,began:Date.now(),works:0};
  view='run'; layoutRun(); enter(0);
  timer=setInterval(tick,100);
  wake(); document.addEventListener('visibilitychange',onVis);
}
function layoutRun(){
  el().innerHTML='<div class="gwrun"><div class="gwtop"><span class="gwph" id="gwph"></span><span id="gwpos"></span><button type="button" class="btn quiet" data-end>End</button></div>'+
   '<div class="gwdemo" id="gwdemo"></div>'+
   '<div class="gwmid"><p class="gwex" id="gwex"></p><p class="gwclock" id="gwclock" aria-live="off"></p><div class="gwbar"><i id="gwbar"></i></div><p class="gwnext" id="gwnext"></p></div>'+
   '<div class="gwctl"><button type="button" class="btn" data-prev>Back</button><button type="button" class="btn pri" data-pause id="gwpause">Pause</button><button type="button" class="btn" data-skip>Skip</button></div>'+
   '<p class="gwleft" id="gwleft"></p></div>';
}
function enter(k){
  const r=run; r.k=k; const p=r.P[k]; if(!p){ finish(true); return; }
  r.end=Date.now()+p.s*1000; r.lastSec=null; r.paused=false;
  const w=r.w, id=w.ex[p.i], ph=document.getElementById('gwph');
  el().querySelector('.gwrun').dataset.ph=p.t;
  ph.textContent={ready:'Get ready',work:'Work',rest:'Rest',break:'Round break'}[p.t];
  document.getElementById('gwpos').textContent='Exercise '+(p.i+1)+' of '+w.ex.length+', round '+p.r+' of '+w.rounds;
  document.getElementById('gwex').textContent=(p.t==='work'?'':'Next: ')+nm(id);
  const nx=r.P.slice(k+1).find(x=>x.t==='work');
  document.getElementById('gwnext').textContent=p.t==='work'?(nx?'Then: '+nm(w.ex[nx.i]):'Last one, finish strong'):'';
  document.getElementById('gwpause').textContent='Pause';
  showDemo(id);
  if(nx) prefetch(w.ex[nx.i]);
  if(p.t==='work'){ r.works++; beep(1320,.45); say(nm(id)+'. Go!'); }
  else if(p.t==='rest'){ beep(660,.35); say('Rest. Next: '+nm(id)); }
  else if(p.t==='break'){ beep(660,.35); say('Round '+(p.r-1)+' done. Take a breather. Next round starts with '+nm(id)); }
  else say('Get ready. First up: '+nm(id));
  draw();
}
function tick(){
  const r=run; if(!r||r.paused) return;
  while(Date.now()>=r.end){ const over=Date.now()-r.end; enter(r.k+1); if(!run||view!=='run') return; r.end-=over; if(over<1500) break; }
  draw();
}
function draw(){
  const r=run, p=r.P[r.k]; const left=r.paused?r.left:(r.end-Date.now())/1000;
  const sec=Math.ceil(left);
  document.getElementById('gwclock').textContent=fmt(left);
  document.getElementById('gwbar').style.width=Math.max(0,Math.min(100,100*(1-left/p.s)))+'%';
  let rest=Math.max(0,left); for(const x of r.P.slice(r.k+1)) rest+=x.s;
  document.getElementById('gwleft').textContent='Time left in the workout: '+fmt(rest);
  if(!r.paused && sec!==r.lastSec){ r.lastSec=sec; if(sec>=1&&sec<=5) beep(sec===1?1100:880,.12); if(p.t==='work'&&p.s>=30&&sec===Math.ceil(p.s/2)) say('Halfway'); }
}
function pauseToggle(){
  const r=run; if(!r) return;
  if(r.paused){ r.end=Date.now()+r.left*1000; r.paused=false; document.getElementById('gwpause').textContent='Pause'; demoPlay(true); say('Go'); }
  else { r.left=Math.max(0,(r.end-Date.now())/1000); r.paused=true; document.getElementById('gwpause').textContent='Resume'; demoPlay(false); stopVoice(); }
  draw();
}
function jump(dir){
  const r=run; if(!r) return; let k=r.k+dir;
  if(dir<0){ while(k>0 && r.P[k].t!=='work') k--; if(r.P[r.k].t==='work' && Date.now()-(r.end-r.P[r.k].s*1000)>3000) k=r.k; }
  if(k<0) k=0; stopVoice(); enter(k); if(k>=r.P.length) return;
}
function finish(full){
  if(!run) return; const r=run, secs=(Date.now()-r.began)/1000;
  stop();
  if(r.works>0){ const l=read(KL,[]); l.push({d:(()=>{const t=new Date();return t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-'+String(t.getDate()).padStart(2,'0')})(),name:r.w.name,mins:Math.max(1,Math.round(secs/60)),full}); write(KL,l.slice(-50)); }
  run={summary:{name:r.w.name,secs,work:r.works,full}};
  if(full){ beep(1320,.6); say('Workout complete. Great work!'); }
  view='done'; paint();
}
function stop(){
  clearInterval(timer); timer=null; stopVoice();
  if(demo){ try{demo.dispose()}catch(e){} demo=null; demoClip=''; }
  if(lock){ try{lock.release()}catch(e){} lock=null; }
  document.removeEventListener('visibilitychange',onVis);
}
function onVis(){ if(document.visibilityState==='visible'&&run&&timer){ wake(); tick(); } }
function wake(){ if(navigator.wakeLock) navigator.wakeLock.request('screen').then(l=>{lock=l}).catch(()=>{}); }

/* ---------- 3D demo ---------- */
async function showDemo(id){
  if(id===demoClip) return; demoClip=id;
  const host=document.getElementById('gwdemo'); if(!host) return;
  try{ d3=d3||await import(D3SRC); }catch(e){ host.innerHTML='<p class="note">The 3D demo couldn\'t load. The timer still works.</p>'; return; }
  if(demoClip!==id||view!=='run') return;
  if(demo){ try{demo.dispose()}catch(e){} }
  let sex='male'; try{ sex=localStorage.getItem('muscle-program-3dbody')==='female'?'female':'male' }catch(e){}
  demo=d3.mountDemo(host,id,{sex});
}
function demoPlay(on){ const b=document.querySelector('#gwdemo [data-play]'); if(b&&((b.textContent==='Pause')===!on)) b.click(); }
function prefetch(id){ let sex='male'; try{ sex=localStorage.getItem('muscle-program-3dbody')==='female'?'female':'male' }catch(e){}
  try{ fetch(new URL('../3d/clips/'+id+'-'+sex+'.bin',D3SRC).href).catch(()=>{}) }catch(e){} }

/* ---------- sound ---------- */
function unlockSound(){
  try{ if(navigator.audioSession) navigator.audioSession.type='playback'; }catch(e){}
  try{ const C=window.AudioContext||window.webkitAudioContext; if(C&&!ac) ac=new C(); if(ac&&ac.state==='suspended') ac.resume(); beep(1,.01); }catch(e){}
  try{ if(opts.voice&&'speechSynthesis' in window){ const u=new SpeechSynthesisUtterance(' '); u.volume=0; speechSynthesis.speak(u); } }catch(e){}
}
function beep(f,d){
  if(!opts.beeps||!ac) return;
  try{ if(ac.state==='suspended') ac.resume(); const o=ac.createOscillator(), g=ac.createGain(), t=ac.currentTime;
    o.type='sine'; o.frequency.value=f; g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime(0.6,t+0.01); g.gain.exponentialRampToValueAtTime(0.0001,t+d);
    o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t+d+0.02); }catch(e){}
}
function say(t){
  if(!opts.voice||!('speechSynthesis' in window)) return;
  try{ speechSynthesis.cancel(); const u=new SpeechSynthesisUtterance(t); u.lang='en-GB'; u.rate=1.02; speechSynthesis.speak(u); }catch(e){}
}
function stopVoice(){ try{ if('speechSynthesis' in window) speechSynthesis.cancel(); }catch(e){} }

document.addEventListener('click',e=>{ const b=e.target.closest&&e.target.closest('[data-guided]'); if(b){ e.preventDefault(); e.stopPropagation(); open(); } },true);
window.addEventListener('pagehide',()=>{ if(run&&timer) stop(); });
window.GuidedWorkouts={open,close};
})();
