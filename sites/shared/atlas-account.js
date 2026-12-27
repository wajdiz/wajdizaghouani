/* Atlas Series accounts: one sign-in for every site under wajdizaghouani.com/sites.
   Use on a page:
   <script src="/sites/shared/atlas-account.js" data-collection="ai_progress"
     data-keys="aiAtlasSaved,aiAtlasRead,aiAtlasNotes,aiAtlasReview21" data-site="AI Atlas"
     data-mount="header nav"></script>
   data-collection: the site's progress collection on the accounts server (one row per user).
   data-keys: localStorage keys to sync (JSON values: arrays, objects or plain values).
   data-mount: where to put the button (CSS selector); default: top right corner.
   data-keeps: optional, what the account keeps besides name and email (default "learning progress").
   data-delete-warn: optional extra sentence shown before an account is deleted.
   Sign-in is shared through localStorage key "mind-atlas-auth" (same origin for all sites). */
(function(){
 const me=document.currentScript;if(!me)return;
 const API=(window.ATLAS_API||me.dataset.api||'https://atlas-api.wajdizaghouani.com').replace(/\/$/,'');
 const COL=me.dataset.collection,FIXED=(me.dataset.keys||'').split(',').map(s=>s.trim()).filter(Boolean),PREF=(me.dataset.prefixes||'').split(',').map(s=>s.trim()).filter(Boolean),SITE=me.dataset.site||'this site',KEEPS=me.dataset.keeps||'learning progress',DELWARN=me.dataset.deleteWarn?' '+me.dataset.deleteWarn:'';
 if(!COL||!(FIXED.length||PREF.length))return;
 // keys to sync: the fixed list plus every localStorage key starting with a listed prefix (and any such key the server has)
 let KEYS=[];function scanKeys(extra){const set=new Set(FIXED);try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);if(k&&PREF.some(p=>k.startsWith(p)))set.add(k)}}catch(e){}for(const k of extra||[])if(PREF.some(p=>k.startsWith(p))||FIXED.includes(k))set.add(k);KEYS=[...set]}
 scanKeys();
 const AK='mind-atlas-auth',BASE='atlas-base-'+COL,RL='atlas-reloads-'+COL,SY='atlas-synced-'+COL;
 const ls={get:k=>{try{return localStorage.getItem(k)}catch(e){return null}},set:(k,v)=>{try{localStorage.setItem(k,v)}catch(e){}},del:k=>{try{localStorage.removeItem(k)}catch(e){}}};
 const ss={get:k=>{try{return sessionStorage.getItem(k)}catch(e){return null}},set:(k,v)=>{try{sessionStorage.setItem(k,v)}catch(e){}},del:k=>{try{sessionStorage.removeItem(k)}catch(e){}}};
 const h=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let auth=null,online=false,progId=null,lastSent='',busy=false,timer=null;
 try{auth=JSON.parse(ls.get(AK)||'null')}catch(e){auth=null}

 async function api(path,opt={}){
  const o={method:opt.method||'GET',headers:{'Content-Type':'application/json'}};
  if(auth&&auth.token&&opt.auth!==false)o.headers.Authorization=auth.token;
  if(opt.body)o.body=JSON.stringify(opt.body);
  const r=await fetch(API+path,o);let j=null;try{j=await r.json()}catch(e){}
  if(!r.ok){const err=new Error(msgOf(j,r.status));err.status=r.status;throw err}
  return j}
 function msgOf(j,st){
  if(j&&j.data){for(const k in j.data){const f=j.data[k];if(f&&f.message){
   if(f.code==='validation_not_unique'||/unique/i.test(f.message))return 'An account with this email already exists. Try signing in.';
   return ({email:'Email',password:'Password',passwordConfirm:'Password check',name:'Name'}[k]||k)+': '+f.message}}}
  if(st===400&&j&&/authenticate/i.test(j.message||''))return 'Wrong email or password.';
  if(st===429)return 'Too many tries. Please wait a minute and try again.';
  return (j&&j.message)||'Something went wrong. Please try again.'}

 /* ---------- progress: read, three-way merge, write ---------- */
 const parse=s=>{try{return JSON.parse(s)}catch(e){return null}};
 function localBundle(){scanKeys();const o={};for(const k of KEYS){const r=ls.get(k);if(r===null)continue;let v;try{v=JSON.parse(r)}catch(e){v={$raw:r}}if(v!==null&&v!==undefined)o[k]=v}return o}
 const stable=v=>Array.isArray(v)?'['+v.map(stable).join(',')+']':v&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}':JSON.stringify(v===undefined?null:v);
 const sig=b=>{const o={};for(const k of KEYS){let v=b[k];if(Array.isArray(v))v=[...v].map(stable).sort();o[k]=v}return stable(o)};
 const same=(a,b)=>stable(a)===stable(b);
 // base = what this browser and the server agreed on last time; removals since then stick.
 function merge3(L,S,B){
  const out={};
  for(const k of KEYS){const l=L[k],s=S[k],b=B[k];
   if(Array.isArray(l)||Array.isArray(s)){
    const la=Array.isArray(l)?l:[],sa=Array.isArray(s)?s:[],ba=Array.isArray(b)?b:[];
    const key=stable,lk=new Set(la.map(key)),sk=new Set(sa.map(key));
    const gone=new Set(ba.map(key).filter(x=>!lk.has(x)||!sk.has(x)));
    const seen=new Set(),res=[];for(const x of [...la,...sa]){const q=key(x);if(gone.has(q)||seen.has(q))continue;seen.add(q);res.push(x)}
    out[k]=res}
   else if((l&&typeof l==='object')||(s&&typeof s==='object')){
    const lo=l&&typeof l==='object'?l:{},so=s&&typeof s==='object'?s:{},bo=b&&typeof b==='object'?b:{},res={};
    for(const q of new Set([...Object.keys(lo),...Object.keys(so),...Object.keys(bo)])){
     const inL=q in lo,inS=q in so,inB=q in bo;
     const lChanged=inB?(!inL||!same(lo[q],bo[q])):inL;
     if(lChanged){if(inL)res[q]=lo[q]}
     else if(inS){res[q]=so[q]}
    }
    out[k]=res}
   else{const v=(l!==undefined&&!same(l,b))?l:(s!==undefined?s:l);if(v!==undefined)out[k]=v}
  }
  return out}
 function writeLocal(b){for(const k of KEYS){const v=b[k];if(v===undefined)ls.del(k);else ls.set(k,v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===1&&'$raw' in v?v.$raw:JSON.stringify(v))}}

 async function pull(){
  const uid=auth.record.id;
  const r=await api('/api/collections/'+COL+'/records?perPage=1&filter='+encodeURIComponent("user='"+uid+"'"));
  const row=r&&r.items&&r.items[0],local=localBundle();
  if(!row){const c=await api('/api/collections/'+COL+'/records',{method:'POST',body:{user:uid,data:local}});progId=c.id;lastSent=sig(local);ls.set(BASE,JSON.stringify(local));return false}
  progId=row.id;const server=row.data&&typeof row.data==='object'?row.data:{};scanKeys(Object.keys(server));
  const base=parse(ls.get(BASE))||{};
  const m=merge3(local,server,base);
  if(sig(m)!==sig(server))await api('/api/collections/'+COL+'/records/'+progId,{method:'PATCH',body:{data:m}});
  lastSent=sig(m);ls.set(BASE,JSON.stringify(m));
  if(sig(m)!==sig(local)){writeLocal(m);const n=+(ss.get(RL)||0);if(n<2){ss.set(RL,String(n+1));ss.set(SY,'1');location.reload();return true}}
  return false}
 async function push(){if(!auth||!progId||busy)return;const b=localBundle(),s=sig(b);if(s===lastSent)return;busy=true;
  try{await api('/api/collections/'+COL+'/records/'+progId,{method:'PATCH',body:{data:b}});lastSent=s;ls.set(BASE,JSON.stringify(b));setStatus('Saved to your account')}
  catch(e){if(e.status===401||e.status===403)signOut(true);else setStatus('Not synced yet (offline?)')}
  finally{busy=false}}
 function startSync(){clearInterval(timer);timer=setInterval(push,15000)}
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')push()});
 window.addEventListener('pagehide',push);

 /* ---------- session ---------- */
 function saveAuth(r){auth={token:r.token,record:{id:r.record.id,email:r.record.email,name:r.record.name||'',verified:!!r.record.verified}};ls.set(AK,JSON.stringify(auth))}
 async function refresh(){try{saveAuth(await api('/api/collections/users/auth-refresh',{method:'POST'}));return true}catch(e){if(e.status===401||e.status===403||e.status===404)signOut(true);return false}}
 function signOut(quiet){auth=null;progId=null;lastSent='';ls.del(AK);ls.del(BASE);clearInterval(timer);paint();if(!quiet)toast('Signed out. Your progress stays in this browser too.')}

 /* ---------- UI ---------- */
 const css=`.acct9{display:inline-flex;align-items:center;gap:7px;margin-left:auto;border:1px solid #d9d3c7;background:#fff;color:#1d1d1b;border-radius:999px;padding:7px 13px;font:600 14px/1 system-ui,sans-serif;cursor:pointer;white-space:nowrap}
.acct9.float9{position:fixed;top:12px;right:14px;z-index:9000;box-shadow:0 4px 16px #0002}.acct9.float9.bottom9{top:auto;bottom:16px}
.acct9 i{width:22px;height:22px;border-radius:50%;display:grid;place-items:center;background:#52674a;color:#fff;font-style:normal;font-size:12px;font-weight:800}
.acct9[hidden]{display:none}
.dlg9{border:0;border-radius:20px;padding:0;width:min(430px,94vw);box-shadow:0 30px 80px #0005;color:#1d1d1b;background:#fffdf8;font:15px/1.45 system-ui,sans-serif}
.dlg9::backdrop{background:#1d1d1b88;backdrop-filter:blur(3px)}
.dlg9 .in9{padding:26px 26px 22px;position:relative}.dlg9 h3{margin:0 0 4px;font-size:24px}.dlg9 p{margin:0 0 14px;color:#5b5a55;font-size:14.5px}
.dlg9 .tabs9{display:flex;gap:6px;margin:0 0 16px;background:#efe9dd;padding:4px;border-radius:12px}.dlg9 .tabs9 button{flex:1;border:0;background:none;padding:9px;border-radius:9px;font:600 14px system-ui,sans-serif;cursor:pointer;color:#5b5a55}.dlg9 .tabs9 button[aria-selected=true]{background:#fff;color:#1d1d1b;box-shadow:0 1px 4px #0002}
.dlg9 label{display:block;font-size:13.5px;font-weight:600;margin:0 0 10px}.dlg9 input{display:block;width:100%;box-sizing:border-box;margin-top:5px;padding:11px 12px;border:1px solid #d9d3c7;border-radius:10px;font:15px system-ui,sans-serif;background:#fff;color:#1d1d1b}
.dlg9 input:focus{outline:2px solid #52674a;outline-offset:1px}
.dlg9 .go9{width:100%;margin-top:6px;border:0;border-radius:11px;background:#52674a;color:#fff;font:700 15px system-ui,sans-serif;padding:12px;cursor:pointer}.dlg9 .go9[disabled]{opacity:.6;cursor:wait}
.dlg9 .ln9{background:none;border:0;color:#52674a;font:600 13.5px system-ui,sans-serif;cursor:pointer;padding:6px 0;text-decoration:underline}
.dlg9 .msg9{min-height:20px;font-size:13.5px;margin:8px 0 0}.dlg9 .msg9.err{color:#b3261e}.dlg9 .msg9.ok{color:#2e7d32}
.dlg9 .x9{position:absolute;right:12px;top:10px;border:0;background:none;font-size:24px;cursor:pointer;color:#5b5a55;line-height:1}
.dlg9 .fine9{font-size:12.5px;color:#77756e;margin-top:12px}
.dlg9 .row9{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.dlg9 .sec9{border:1px solid #d9d3c7;background:#fff;color:#1d1d1b;border-radius:10px;padding:9px 12px;font:600 14px system-ui,sans-serif;cursor:pointer}
.dlg9 .danger9{color:#b3261e}
.toast9{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);background:#1d1d1b;color:#fff;padding:10px 16px;border-radius:10px;font:14px system-ui,sans-serif;z-index:9999;opacity:0;transition:opacity .3s;pointer-events:none}.toast9.on{opacity:1}
@media(max-width:720px){.acct9 span{display:none}.acct9{padding:6px 8px}}`;
 const st=document.createElement('style');st.textContent=css;document.head.appendChild(st);
 const btn=document.createElement('button');btn.className='acct9';btn.type='button';btn.hidden=true;
 const mount=me.dataset.mount&&document.querySelector(me.dataset.mount);
 if(mount)mount.appendChild(btn);else{btn.classList.add('float9');if(me.dataset.float==='bottom')btn.classList.add('bottom9');document.body.appendChild(btn)}
 const dlg=document.createElement('dialog');dlg.className='dlg9';dlg.setAttribute('aria-labelledby','dlgT9');document.body.appendChild(dlg);
 const tst=document.createElement('div');tst.className='toast9';tst.setAttribute('role','status');document.body.appendChild(tst);
 let tab='in',status='';
 function toast(t){tst.textContent=t;tst.classList.add('on');clearTimeout(toast.t);toast.t=setTimeout(()=>tst.classList.remove('on'),2800)}
 function setStatus(t){status=t;const s=dlg.querySelector('#sync9');if(s)s.textContent=t}
 function paint(){btn.hidden=!online;
  if(auth){const n=(auth.record.name||auth.record.email||'?').trim();btn.innerHTML=`<i aria-hidden="true">${h(n[0].toUpperCase())}</i><span>${h(n.split(/[\s@]/)[0])}</span>`;btn.setAttribute('aria-label','Your account')}
  else{btn.innerHTML=`<i aria-hidden="true">→</i><span>Sign in</span>`;btn.setAttribute('aria-label','Sign in or create an account')}}
 function form(){
  if(auth){const r=auth.record;dlg.innerHTML=`<div class="in9"><button class="x9" aria-label="Close">×</button><h3 id="dlgT9">Your account</h3><p>${h(r.name||'')}${r.name?'<br>':''}${h(r.email)}</p>
   ${r.verified?'':`<p class="msg9">Please confirm your email: we sent you a link. <button class="ln9" data-a="verify">Send it again</button></p>`}
   <p>One account for all the Atlas sites. Your ${h(SITE)} progress, saved items and reviews follow you to any device where you sign in.</p><p class="msg9 ok" id="sync9">${h(status||'Synced')}</p>
   <div class="row9"><button class="sec9" data-a="syncnow">Sync now</button><button class="sec9" data-a="out">Sign out</button><a class="sec9" href="/sites/" style="text-decoration:none">All sites</a></div>
   <p class="fine9">We keep only your name, email and ${h(KEEPS)}. <button class="ln9 danger9" data-a="delete">Delete my account</button></p><p class="msg9" id="m9"></p></div>`;return}
  dlg.innerHTML=`<div class="in9"><button class="x9" aria-label="Close">×</button><h3 id="dlgT9">${tab==='up'?'Create your free account':tab==='reset'?'Forgot your password?':'Welcome back'}</h3>
  <p>${tab==='reset'?'Enter your email and we will send you a link to choose a new password.':'One account for all the Atlas sites. Keep your progress, saved items and reviews on every device.'}</p>
  ${tab==='reset'?'':`<div class="tabs9" role="tablist"><button role="tab" aria-selected="${tab==='in'}" data-t="in">Sign in</button><button role="tab" aria-selected="${tab==='up'}" data-t="up">Create account</button></div>`}
  <form novalidate>${tab==='up'?'<label>Name<input name="name" autocomplete="name" maxlength="80" required></label>':''}
  <label>Email<input name="email" type="email" autocomplete="email" required></label>
  ${tab==='reset'?'':`<label>Password<input name="password" type="password" autocomplete="${tab==='up'?'new-password':'current-password'}" minlength="8" required></label>`}
  <button class="go9" type="submit">${{in:'Sign in',up:'Create account',reset:'Reset password'}[tab]}</button></form>
  <p class="msg9" id="m9" role="alert"></p>
  ${tab==='in'?'<button class="ln9" data-t="reset">Forgot your password?</button>':tab==='reset'?'<button class="ln9" data-t="in">Back to sign in</button>':'<p class="fine9">Password: at least 8 characters. We keep only your name, email and '+h(KEEPS)+', never sell it, and you can delete your account at any time. Without an account, progress stays in this browser.</p>'}</div>`}
 function say(t,ok){const m=dlg.querySelector('#m9');if(m){m.textContent=t;m.className='msg9 '+(ok?'ok':'err')}}
 function open(){form();if(!dlg.open)dlg.showModal();const f=dlg.querySelector('input');if(f)f.focus()}
 btn.addEventListener('click',()=>{tab='in';open()});
 dlg.addEventListener('click',async e=>{if(e.target===dlg){dlg.close();return}const b=e.target.closest('button');if(!b)return;
  if(b.classList.contains('x9')){dlg.close();return}
  if(b.dataset.t){tab=b.dataset.t;open();return}
  const a=b.dataset.a;if(!a)return;
  try{
   if(a==='out'){await push();signOut();dlg.close()}
   else if(a==='syncnow'){lastSent='';await push();setStatus('Synced just now')}
   else if(a==='verify'){await api('/api/collections/users/request-verification',{method:'POST',body:{email:auth.record.email},auth:false});say('Sent. Check your inbox and spam folder.',true)}
   else if(a==='delete'){if(!confirm('Delete your account and the progress stored in it for every Atlas site?'+DELWARN+' Progress in this browser stays. This cannot be undone.'))return;
    await api('/api/collections/users/records/'+auth.record.id,{method:'DELETE'});signOut(true);dlg.close();toast('Your account was deleted.')}
  }catch(err){say(err.message)}});
 dlg.addEventListener('submit',async e=>{e.preventDefault();const f=e.target,go=f.querySelector('.go9'),v=n=>(f.elements[n]?f.elements[n].value:'').trim();
  const email=v('email'),pw=f.elements.password?f.elements.password.value:'';
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){say('Please enter a valid email.');return}
  if(tab!=='reset'&&pw.length<8){say('The password needs at least 8 characters.');return}
  if(tab==='up'&&!v('name')){say('Please enter your name.');return}
  go.disabled=true;say('');
  try{
   if(tab==='reset'){await api('/api/collections/users/request-password-reset',{method:'POST',body:{email},auth:false});say('If this email has an account, a reset link is on its way. Check your spam folder too.',true);return}
   if(tab==='up'){await api('/api/collections/users/records',{method:'POST',body:{name:v('name'),email,password:pw,passwordConfirm:pw},auth:false});
    try{await api('/api/collections/users/request-verification',{method:'POST',body:{email},auth:false})}catch(_){}}
   saveAuth(await api('/api/collections/users/auth-with-password',{method:'POST',body:{identity:email,password:pw},auth:false}));
   paint();say(tab==='up'?'Account created. We sent you a link to confirm your email.':'Signed in.',true);
   const re=await pull();if(!re){startSync();setTimeout(()=>{if(dlg.open)dlg.close()},900);toast(tab==='up'?'Account created. Your progress is now saved to it.':'Signed in. Your progress is synced.')}
  }catch(err){say(err.message)}finally{go.disabled=false}});

 /* ---------- start: show the button only when the server and this site's collection exist ---------- */
 (async()=>{
  try{const r=await fetch(API+'/api/collections/'+COL+'/records?perPage=1',{cache:'no-store'});online=r.ok}catch(e){online=false}
  paint();if(!online)return;
  if(ss.get(SY)){ss.del(SY);setTimeout(()=>toast('Your progress from your account is loaded.'),600)}else ss.del(RL);
  if(auth&&await refresh()){paint();try{if(!await pull())startSync()}catch(e){startSync()}}
 })();
 window.AtlasAccount={open,push,get user(){return auth&&auth.record}};
})();
