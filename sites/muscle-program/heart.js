/* Heart health: weekly cardio target, cardio and guided workout history, VO2 max tests, blood fats, and the 5-day plan's cardio.
   Data lives under muscle-program-cardio and muscle-program-fit, so it syncs to the Atlas account like the rest of the log.
   Uses from index.html: window.MP = {save, weekStart, today, addD, toDate, split, rerender, curDate}. */
(function(){
'use strict';
const KC='muscle-program-cardio', KF='muscle-program-fit';
const obj=k=>{try{const v=JSON.parse(localStorage.getItem(k));return v&&typeof v==='object'&&!Array.isArray(v)?v:{}}catch(e){return {}}};
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=(v,lo,hi)=>{const n=parseFloat(String(v).replace(',','.'));return Number.isFinite(n)&&n>=lo&&n<=hi?n:null};
const isoD=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)?s:null;
const MP=()=>window.MP;
let CAR=obj(KC), FIT=obj(KF);
const put=(k,v)=>{ if(MP()&&MP().save) MP().save(k,v); else try{localStorage.setItem(k,JSON.stringify(v))}catch(e){} };
const id=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const GOAL=150, HARD=2;

/* one-time move of the old phone-only guided list into the synced cardio history */
try{ const old=JSON.parse(localStorage.getItem('muscle-program-guided-log'));
  if(Array.isArray(old)&&old.length&&!localStorage.getItem('muscle-program-guided-moved')){
    for(const l of old) if(l&&isoD(l.d)) CAR[id()]={d:l.d,name:String(l.name||'Guided workout').slice(0,60),mins:Math.max(1,Math.min(300,+l.mins||1)),hard:0,src:'guided',full:l.full?1:0};
    localStorage.setItem('muscle-program-guided-moved','1'); put(KC,CAR); } }catch(e){}

function clean(){ const out=[]; for(const [k,e] of Object.entries(CAR)) if(e&&isoD(e.d)&&Number.isFinite(+e.mins)) out.push(Object.assign({id:k},e)); return out.sort((a,b)=>a.d<b.d?1:a.d>b.d?-1:0); }
function week(){ const m=MP(), ws=m.weekStart(m.today()), we=m.addD(ws,6); const list=clean().filter(e=>e.d>=ws&&e.d<=we);
  return {ws,we,list,mins:list.reduce((a,e)=>a+(e.count===0?0:+e.mins),0),hard:list.filter(e=>e.hard).length}; }

/* Called by guided.js when a workout ends. */
function addGuided(w){
  const cardio=['Cardio','HIIT','Tabata'].includes(w.focus);
  const hard=w.focus==='Tabata'||w.recov||(w.focus==='HIIT'&&w.level!=='Beginner')||(w.focus==='Cardio'&&w.level==='Advanced');
  CAR[id()]={d:MP().today(),name:String(w.name).slice(0,60),mins:Math.max(1,Math.round(w.mins)),hard:hard&&w.mins>=4?1:0,count:cardio?1:0,src:'guided',focus:w.focus||'',full:w.full?1:0,reps:w.reps||undefined};
  put(KC,CAR);
}
function recent(n){ return clean().slice(0,n); }

/* ---------- 5-day plan: today's cardio ---------- */
const PLAN={6:['s4tab','Upper 1 day: a 4-minute Tabata finisher after your weights.'],0:['s15walk','Lower 1 day: a 15-minute brisk walk to cool down.'],
  1:['tcard8','Upper 2 day: an 8-minute Tabata cardio finisher.'],2:['s15walk','Lower 2 day: a 15-minute brisk walk to cool down.'],
  3:['c44bike','Upper 3 is the lighter day, so this is your VO2 max session: 4x4 intervals on the bike (about 25 minutes).'],
  4:['cz2long','Rest from weights. Steady cardio at talking pace for 30 to 45 minutes, or your Pump class.'],5:[null,'Full rest day. An easy walk is fine.']};
function planCard(){ const m=MP(); if(m.split()!=='ul5') return '';
  const p=PLAN[m.toDate(m.today()).getDay()]; if(!p) return '';
  return '<div class="hplan"><b>Today\'s cardio</b><p>'+esc(p[1])+'</p>'+(p[0]?'<button type="button" class="btn pri" data-gopen="'+p[0]+'">Start it</button>':'')+'</div>'; }

/* ---------- Log tab: weekly target ---------- */
let formOpen=false;
function weekCard(){
  const w=week(), pc=(a,b)=>Math.max(0,Math.min(100,Math.round(a/b*100)));
  return '<div class="card hcard"><h3>Heart health this week</h3>'+
   '<div class="bars"><div><div class="barl"><span>Cardio</span><span>'+w.mins+' of '+GOAL+' min</span></div><div class="barx"><i style="width:'+pc(w.mins,GOAL)+'%"></i></div></div>'+
   '<div><div class="barl"><span>Hard interval sessions</span><span>'+w.hard+' of '+HARD+'</span></div><div class="barx"><i style="width:'+pc(w.hard,HARD)+'%"></i></div></div></div>'+
   (w.list.length?'<p class="hnote">'+w.list.map(e=>esc(e.name)+' '+e.mins+' min'+(e.hard?' (hard)':'')).join(', ')+'</p>':'<p class="hnote">Nothing yet this week. Guided workouts count automatically; add classes, walks and runs below.</p>')+
   planCard()+
   (formOpen?'<div class="hform"><label>What<select id="hType">'+['Pump class','Brisk walk','Run','Bike','Swim','Rower','Elliptical','Stair climber','Other cardio'].map(t=>'<option>'+t+'</option>').join('')+'</select></label>'+
     '<label>Minutes<input id="hMin" type="number" inputmode="numeric" min="1" max="300" value="30"></label>'+
     '<label class="hchk"><input id="hHard" type="checkbox"> Hard intervals (could only say a few words)</label>'+
     '<div class="hrow"><button type="button" class="btn pri" data-hadd>Save</button><button type="button" class="btn quiet" data-hform>Cancel</button></div><p class="hmsg" id="hMsg" role="status"></p></div>'
     :'<button type="button" class="btn quiet" data-hform>+ Add cardio or a class</button>')+'</div>';
}
/* ---------- History tab ---------- */
function historyCard(){ const l=clean().slice(0,40); if(!l.length) return '';
  return '<h2>Cardio and guided workouts</h2><div class="card"><ul class="hlist">'+l.map(e=>'<li><span><b>'+esc(e.name)+'</b> '+e.mins+' min'+(e.hard?', hard':'')+(e.full===0&&e.src==='guided'?', stopped early':'')+(e.reps?', '+e.reps+' reps counted':'')+'<small>'+esc(e.d)+'</small></span><button type="button" class="btn quiet sm" data-hdel="'+esc(e.id)+'" aria-label="Delete '+esc(e.name)+' on '+esc(e.d)+'">Delete</button></li>').join('')+'</ul></div>'; }

/* ---------- Body tab: VO2 max and blood fats ---------- */
const COOPER=m=>(m-504.9)/44.73;                 // 12-minute run or walk distance in metres (Cooper 1968)
const UTH=(age,rhr)=>15.3*(208-0.7*age)/rhr;      // resting heart rate method (Uth et al. 2004), max HR by Tanaka
function tests(){ const t=FIT.tests&&typeof FIT.tests==='object'?FIT.tests:{}; return Object.entries(t).map(([k,v])=>Object.assign({id:k},v)).filter(v=>isoD(v.d)&&Number.isFinite(+v.vo2)).sort((a,b)=>a.d<b.d?-1:1); }
function bloods(){ const t=FIT.blood&&typeof FIT.blood==='object'?FIT.blood:{}; return Object.entries(t).map(([k,v])=>Object.assign({id:k},v)).filter(v=>isoD(v.d)).sort((a,b)=>a.d<b.d?-1:1); }
const unit=()=>FIT.unit==='mg'?'mg':'mmol';
const CH=38.67, TGF=88.57;
const show=(v,tg)=>v==null?'':unit()==='mg'?String(Math.round(v*(tg?TGF:CH))):(Math.round(v*100)/100).toFixed(2);
function chart(pts,label){ if(pts.length<2) return '';
  const W=320,H=120,P=24, xs=pts.map(p=>MP().toDate(p.d).getTime()), ys=pts.map(p=>p.v), x0=Math.min(...xs), x1=Math.max(...xs), y0=Math.min(...ys), y1=Math.max(...ys), dy=(y1-y0)||1, dx=(x1-x0)||1;
  const pt=pts.map((p,i)=>[P+(xs[i]-x0)/dx*(W-2*P), H-P-(ys[i]-y0)/dy*(H-2*P)]);
  return '<svg class="hchart" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+esc(label)+'"><polyline points="'+pt.map(p=>p.join(',')).join(' ')+'" fill="none" stroke="currentColor" stroke-width="2.5"/>'+pt.map((p,i)=>'<circle cx="'+p[0]+'" cy="'+p[1]+'" r="3.5" fill="currentColor"><title>'+esc(pts[i].d)+': '+pts[i].v.toFixed(1)+'</title></circle>').join('')+
   '<text x="'+P+'" y="'+(H-4)+'" class="hax">'+esc(pts[0].d)+'</text><text x="'+(W-P)+'" y="'+(H-4)+'" text-anchor="end" class="hax">'+esc(pts[pts.length-1].d)+'</text></svg>'; }
function bodyCard(){
  const t=tests(), b=bloods(), last=t[t.length-1], u=unit(), U=u==='mg'?'mg/dL':'mmol/L';
  const age=Number.isFinite(+FIT.age)?+FIT.age:'';
  const arrow=(a,b,good)=>a==null||b==null||a===b?'':(a>b)===good?' <span class="hup">better</span>':' <span class="hdown">worse</span>';
  let h='<h2>Heart fitness</h2><div class="card hcard">';
  h+=last?'<p class="hbig">VO2 max about <b>'+last.vo2.toFixed(1)+'</b> ml/kg/min</p><p class="hnote">From your '+(last.kind==='cooper'?'12-minute test':'resting heart rate')+' on '+esc(last.d)+'. These are estimates: compare tests of the same kind, done the same way.</p>'+chart(t.map(x=>({d:x.d,v:+x.vo2})),'VO2 max over time')
     :'<p class="hnote">Log a simple test every 1 to 2 months to see your VO2 max change.</p>';
  h+='<div class="hform"><label>Test<select id="vKind"><option value="cooper">12-minute run or walk: distance</option><option value="rhr">Resting heart rate on waking</option></select></label>'+
   '<label id="vValL">Distance in metres<input id="vVal" type="number" inputmode="numeric" placeholder="for example 2100"></label>'+
   '<label>Your age (for the heart rate test)<input id="vAge" type="number" inputmode="numeric" min="18" max="99" value="'+age+'"></label>'+
   '<label>Date<input id="vDate" type="date" value="'+MP().today()+'" max="'+MP().today()+'"></label>'+
   '<div class="hrow"><button type="button" class="btn pri" data-vadd>Save test</button></div><p class="hmsg" id="vMsg" role="status"></p></div>';
  if(t.length) h+='<ul class="hlist">'+t.slice().reverse().slice(0,8).map(x=>'<li><span>'+x.vo2.toFixed(1)+' ml/kg/min <small>'+esc(x.d)+', '+(x.kind==='cooper'?Math.round(x.val)+' m in 12 minutes':Math.round(x.val)+' beats a minute at rest')+'</small></span><button type="button" class="btn quiet sm" data-vdel="'+esc(x.id)+'">Delete</button></li>').join('')+'</ul>';
  h+='</div><h2>Blood fats</h2><div class="card hcard">';
  if(b.length){ const L=b[b.length-1], P=b[b.length-2]||{};
    h+='<table class="htab"><tr><th></th><th>'+esc(L.d)+'</th>'+(P.d?'<th>'+esc(P.d)+'</th>':'')+'</tr>'+
     [['LDL','ldl',false,0],['HDL','hdl',true,0],['Triglycerides','tg',false,1],['Total cholesterol','tc',false,0]].filter(r=>L[r[1]]!=null||P[r[1]]!=null).map(r=>'<tr><th>'+r[0]+'</th><td>'+show(L[r[1]],r[3])+arrow(L[r[1]],P[r[1]],r[2])+'</td>'+(P.d?'<td>'+show(P[r[1]],r[3])+'</td>':'')+'</tr>').join('')+'</table>'+
     '<p class="hnote">Values in '+U+'. Lower LDL and triglycerides and higher HDL are better; your doctor sets your own targets.</p>'+chart(b.filter(x=>x.ldl!=null).map(x=>({d:x.d,v:+x.ldl})),'LDL over time');
  } else h+='<p class="hnote">Enter your results each time you have a blood test, to see how training and food are working.</p>';
  h+='<div class="hform"><div class="seg hunit" role="group" aria-label="Units"><button type="button" data-unit="mmol" aria-pressed="'+(u==='mmol')+'">mmol/L</button><button type="button" data-unit="mg" aria-pressed="'+(u==='mg')+'">mg/dL</button></div>'+
   ['LDL','HDL','Triglycerides','Total cholesterol (optional)'].map((l,i)=>'<label>'+l+'<input id="b'+i+'" type="number" step="any" inputmode="decimal"></label>').join('')+
   '<label>Date of the test<input id="bDate" type="date" value="'+MP().today()+'" max="'+MP().today()+'"></label>'+
   '<div class="hrow"><button type="button" class="btn pri" data-badd>Save results</button></div><p class="hmsg" id="bMsg" role="status"></p></div>';
  if(b.length) h+='<ul class="hlist">'+b.slice().reverse().slice(0,8).map(x=>'<li><span>'+esc(x.d)+' <small>LDL '+show(x.ldl,0)+', HDL '+show(x.hdl,0)+', TG '+show(x.tg,1)+'</small></span><button type="button" class="btn quiet sm" data-bdel="'+esc(x.id)+'">Delete</button></li>').join('')+'</ul>';
  return h+'</div>';
}

/* ---------- hook into the page ---------- */
function after(tab,view){
  try{
    if(tab==='today'){ const d=document.createElement('div'); d.id='hWeek'; d.innerHTML=weekCard(); const g=view.querySelector('.gwentry'); if(g) g.after(d); else view.prepend(d); }
    else if(tab==='history'){ view.insertAdjacentHTML('beforeend',historyCard()); }
    else if(tab==='body'){ view.insertAdjacentHTML('beforeend',bodyCard()); }
  }catch(e){}
}
function repaint(){ const m=MP(); if(m&&m.rerender) m.rerender(); }
const msg=(id,t)=>{const e=document.getElementById(id); if(e) e.textContent=t;};
document.addEventListener('change',e=>{ if(e.target.id==='vKind'){ const c=e.target.value==='cooper', l=document.getElementById('vValL');
  if(l) l.firstChild.textContent=c?'Distance in metres':'Resting heart rate (beats a minute)'; const v=document.getElementById('vVal'); if(v) v.placeholder=c?'for example 2100':'for example 62'; } });
document.addEventListener('click',e=>{
  const b=e.target.closest&&e.target.closest('button'); if(!b) return; const d=b.dataset;
  if('hform' in d){ formOpen=!formOpen; repaint(); return; }
  if('hadd' in d){ const mins=num(document.getElementById('hMin').value,1,300); if(mins==null){ msg('hMsg','Enter minutes between 1 and 300.'); return; }
    CAR[id()]={d:MP().today(),name:document.getElementById('hType').value,mins:Math.round(mins),hard:document.getElementById('hHard').checked?1:0,count:1,src:'manual'};
    put(KC,CAR); formOpen=false; repaint(); return; }
  if(d.hdel){ delete CAR[d.hdel]; put(KC,CAR); repaint(); return; }
  if(d.gopen){ e.preventDefault(); e.stopPropagation(); if(window.GuidedWorkouts) window.GuidedWorkouts.openWorkout(d.gopen); return; }
  if('vadd' in d){ const kind=document.getElementById('vKind').value, val=num(document.getElementById('vVal').value,kind==='cooper'?600:30,kind==='cooper'?5000:120),
      age=num(document.getElementById('vAge').value,18,99), dt=isoD(document.getElementById('vDate').value);
    if(val==null){ msg('vMsg',kind==='cooper'?'Enter the distance in metres, between 600 and 5000.':'Enter your resting heart rate, between 30 and 120.'); return; }
    if(kind==='rhr'&&age==null){ msg('vMsg','Enter your age for the heart rate test.'); return; }
    if(!dt){ msg('vMsg','Pick the date of the test.'); return; }
    const vo2=kind==='cooper'?COOPER(val):UTH(age,val);
    FIT.tests=FIT.tests&&typeof FIT.tests==='object'?FIT.tests:{}; FIT.tests[id()]={d:dt,kind,val,vo2:Math.round(vo2*10)/10}; if(age!=null) FIT.age=age;
    put(KF,FIT); repaint(); return; }
  if(d.vdel){ if(FIT.tests) delete FIT.tests[d.vdel]; put(KF,FIT); repaint(); return; }
  if(d.unit){ FIT.unit=d.unit; put(KF,FIT); repaint(); return; }
  if('badd' in d){ const mg=unit()==='mg', f=(i,tg)=>{const v=num(document.getElementById('b'+i).value,0.01,mg?(tg?5000:1000):(tg?60:30));return v==null?null:Math.round((mg?v/(tg?TGF:CH):v)*100)/100};
    const r={ldl:f(0),hdl:f(1),tg:f(2,1),tc:f(3)}, dt=isoD(document.getElementById('bDate').value);
    if(r.ldl==null&&r.hdl==null&&r.tg==null){ msg('bMsg','Enter at least one of LDL, HDL or triglycerides.'); return; }
    if(!dt){ msg('bMsg','Pick the date of the test.'); return; }
    FIT.blood=FIT.blood&&typeof FIT.blood==='object'?FIT.blood:{}; FIT.blood[id()]=Object.assign({d:dt},r); put(KF,FIT); repaint(); return; }
  if(d.bdel){ if(FIT.blood) delete FIT.blood[d.bdel]; put(KF,FIT); repaint(); return; }
});
/* the account may replace the data after a sync */
window.addEventListener('storage',()=>{CAR=obj(KC);FIT=obj(KF);});
function reload(){ CAR=obj(KC); FIT=obj(KF); }
window.MPHeart={after,addGuided,recent,week,reload};
/* the page drew itself before this file loaded, so draw once more with the heart sections */
try{ if(window.MP) window.MP.rerender(); }catch(e){}
})();
