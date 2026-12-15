/* ===== UI: параметры, помещения, линии, канва ===== */
function el(id){return document.getElementById(id);}
function setActive(t){
 document.querySelectorAll('#tabs button').forEach(x=>x.classList.toggle('on',x.dataset.t===t));
 document.querySelectorAll('.panel').forEach(p=>p.classList.toggle('on',p.dataset.p===t));
 document.querySelectorAll('#navi-panel .side-menu a[data-tab]').forEach(a=>a.classList.toggle('active',a.dataset.tab===t));
 if(t==='canvas'&&typeof renderFreeCanvas==='function') renderFreeCanvas();
 window.scrollTo({top:0,behavior:'smooth'});
}
function toast(msg){const t=el('toast');t.textContent=msg;t.classList.add('on');clearTimeout(t._h);t._h=setTimeout(()=>t.classList.remove('on'),2600);}

function initUI(){
 el('tabs').addEventListener('click',e=>{
  const b=e.target.closest('button[data-t]'); if(!b)return;
  setActive(b.dataset.t);
 });
 document.querySelectorAll('#navi-panel .side-menu a[data-tab]').forEach(a=>a.addEventListener('click',()=>setActive(a.dataset.tab)));
 const bind=['phases','kW','rowW','rows','inPoles','kmSize','rn','spd','pp'];
 bind.forEach(id=>el(id).addEventListener('change',()=>{readSettings();save();refreshAll();}));
 el('pName').addEventListener('input',e=>{P.name=e.target.value;save();});
 el('btnAddRoom').onclick=()=>{P.rooms.push({id:nid(),name:'Помещение '+(P.rooms.length+1),wet:false});save();renderRooms();renderLines();};
 el('btnAddLine').onclick=()=>{if(!P.rooms.length){toast('Сначала добавьте помещение');return;}addLine(P.rooms[0].id,'sock');};
 el('btnBuild').onclick=buildAll;
 el('btnRebuild').onclick=buildAll;
 el('btnAddDev').onclick=()=>{addDevice(el('addDevSel').value);};
 el('btnAddSource').onclick=()=>{(P.sources=P.sources||[]).push({id:nid(),name:'Резерв '+(P.sources.length+1),kind:'gen',sw:'manual',scope:'all',kW:5});save();renderSources();autoRebuildParams();};
 el('btnDemo').onclick=()=>{if(!confirm('Заменить текущий проект демо-примером?'))return;P=demoProject();refreshAll();buildAll(true);save();toast('Загружен демо-проект');};
 el('btnExport').onclick=exportJson;
 el('btnImport').onclick=()=>el('fileImport').click();
 el('fileImport').onchange=e=>{const f=e.target.files[0];if(!f)return;const r=new FileReader();r.onload=()=>{try{const o=parseProjectJson(r.result);P=o;migrate(P);uid=fixUid(P);selDev=null;refreshAll();renderLib();toast('Проект загружен');}catch(err){toast('Не удалось загрузить проект: '+err.message);}finally{e.target.value='';}};r.readAsText(f);};
 el('btnPrint').onclick=()=>window.print();
 el('modalBg').addEventListener('click',e=>{if(e.target===el('modalBg'))el('modalBg').classList.remove('on');});
}
function autoRebuildParams(){ if(P.autoBuilt&&P.lines.length) buildAll(true); }
function renderSources(){
 const tb=document.querySelector('#sourcesTbl tbody');
 if(!tb) return;
 tb.innerHTML=(P.sources||[]).map(s=>`
  <tr data-s="${s.id}">
   <td><input value="${esc(s.name)}" onchange="updSource('${s.id}','name',this.value)"></td>
   <td><select onchange="updSource('${s.id}','kind',this.value)"><option value="gen" ${s.kind==='gen'?'selected':''}>Генератор</option><option value="inv" ${s.kind==='inv'?'selected':''}>Инвертор на батареях</option></select></td>
   <td><select onchange="updSource('${s.id}','sw',this.value)"><option value="manual" ${s.sw==='manual'?'selected':''}>Вручную (РП)</option><option value="avr" ${s.sw==='avr'?'selected':''}>АВР — контактор</option></select></td>
   <td><select onchange="updSource('${s.id}','scope',this.value)"><option value="all" ${s.scope==='all'?'selected':''}>Все фазы</option><option value="0" ${s.scope===0?'selected':''}>Только L1</option><option value="1" ${s.scope===1?'selected':''}>Только L2</option><option value="2" ${s.scope===2?'selected':''}>Только L3</option></select></td>
   <td><input type="number" value="${s.kW}" min="0.5" max="50" step="0.5" onchange="updSource('${s.id}','kW',+this.value)"></td>
   <td><button class="ibtn" onclick="delSource('${s.id}')">✕</button></td>
  </tr>`).join('')||'<tr><td colspan="6"><div class="empty">Резервных источников нет — питание только от сети</div></td></tr>';
}
window.updSource=(id,k,v)=>{const s=(P.sources=P.sources||[]).find(x=>x.id===id);if(!s)return;
 if(k==='scope') v=v==='all'?v:+v;
 s[k]=v;save();renderSources();autoRebuildParams();};
window.delSource=id=>{P.sources=(P.sources||[]).filter(x=>x.id!==id);save();renderSources();autoRebuildParams();};

function readSettings(){
 P.phases=parseInt(el('phases').value);
 P.kW=parseFloat(el('kW').value)||15;
 P.rowW=parseInt(el('rowW').value);
 P.rows=parseInt(el('rows').value)||1;
 P.inPoles=el('inPoles').value;
 P.kmSize=parseInt(el('kmSize').value);
 P.rn=parseInt(el('rn').value);
 P.spd=el('spd').value==='1';
 P.pp=el('pp').value==='1';
}
function fillSettings(){
 el('phases').value=P.phases;el('kW').value=P.kW;el('rowW').value=P.rowW;el('rows').value=P.rows;
 el('inPoles').value=P.inPoles;el('kmSize').value=P.kmSize;el('rn').value=P.rn;
 el('spd').value=P.spd?'1':'0';el('pp').value=P.pp?'1':'0';
 el('pName').value=P.name;el('thPhase').style.display=P.phases==3?'':'none';el('thThreePhase').style.display=P.phases==3?'':'none';
}

/* --- помещения --- */
function renderRooms(){
 el('roomsBox').innerHTML=P.rooms.map(r=>`
  <div class="fld" data-r="${r.id}"><div class="row" style="align-items:center;justify-content:space-between">
   <input value="${esc(r.name)}" onchange="updRoom('${r.id}','name',this.value)" style="flex:1">
   <button class="ibtn" onclick="delRoom('${r.id}')" title="Удалить">✕</button></div>
   <label><input type="checkbox" ${r.wet?'checked':''} onchange="updRoom('${r.id}','wet',this.checked)"> Повышенная влажность</label>
   <span class="chip ${r.wet?'wet':'dry'}">${r.wet?'влажное':'сухое'}</span>
  </div>`).join('')||'<div class="empty" style="grid-column:1/-1">Добавьте первое помещение</div>';
}
window.updRoom=(id,k,v)=>{const r=roomById(id);if(!r)return;r[k]=v;
 if(k==='wet'&&v===true)P.lines.filter(l=>l.room===id&&Number(l.rcd)===30).forEach(l=>{l.rcd=10;});
 save();renderRooms();renderLines();
 if(k==='wet'&&P.autoBuilt)buildAll(true);else refreshReports();};
window.delRoom=id=>{if(!confirm('Удалить помещение и его линии?'))return;
 const lineIds=P.lines.filter(l=>l.room===id).map(l=>l.id);
 P.rooms=P.rooms.filter(r=>r.id!==id);P.lines=P.lines.filter(l=>l.room!==id);
 if(P.autoBuilt)buildAll(true);else{removeLineDevices(lineIds);refreshAll();}};

/* --- линии --- */
function addLine(roomId,cat){
 const c=CATALOG.find(x=>x.id===cat)||CATALOG[0];
 const room=roomById(roomId);
 const rcd=room&&room.wet?10:c.rcd;
 P.lines.push({id:nid(),room:roomId,cat:c.id,name:c.name,c:c.c,w:c.w,len:10,rcd,phase:'auto'});
 save();renderLines();
 if(P.autoBuilt)buildAll(true);else refreshReports();
}
function renderLines(){
 el('linesTbl').querySelector('tbody').innerHTML=P.lines.map(l=>`
  <tr data-l="${l.id}">
   <td><select onchange="updLine('${l.id}','room',this.value)">${P.rooms.map(r=>`<option value="${r.id}" ${r.id===l.room?'selected':''}>${esc(r.name)}</option>`).join('')}</select></td>
   <td><input value="${esc(l.name)}" onchange="updLine('${l.id}','name',this.value)"></td>
   <td><select onchange="applyCat('${l.id}',this.value)">${CATALOG.map(c=>`<option value="${c.id}" ${c.id===l.cat?'selected':''}>${c.name}</option>`).join('')}</select></td>
   <td><input type="number" value="${l.w}" min="100" step="50" onchange="updLine('${l.id}','w',+this.value)"></td>
   ${P.phases==3?`<td><select aria-label="Фазность линии" onchange="updLine('${l.id}','threePhase',this.value==='3')"><option value="1" ${l.threePhase!==true?'selected':''}>1 фаза</option><option value="3" ${l.threePhase===true?'selected':''}>3 фазы</option></select></td>`:''}
   <td><select onchange="updLine('${l.id}','c',this.value)">${Object.keys(CABLE_AMP).map(k=>`<option ${k===l.c?'selected':''}>${k}</option>`).join('')}</select></td>
   <td><input type="number" value="${l.len}" min="1" onchange="updLine('${l.id}','len',+this.value)"></td>
   <td><select onchange="updLine('${l.id}','rcd',+this.value)"><option value="10" ${l.rcd===10?'selected':''}>10 мА</option><option value="30" ${l.rcd===30?'selected':''}>30 мА</option></select></td>
   ${P.phases==3?`<td>${l.threePhase===true?'<span class="hint">L1 + L2 + L3</span>':`<select onchange="updLine('${l.id}','phase',this.value)"><option value="auto" ${l.phase==='auto'?'selected':''}>Авто</option><option value="0" ${l.phase===0?'selected':''}>L1</option><option value="1" ${l.phase===1?'selected':''}>L2</option><option value="2" ${l.phase===2?'selected':''}>L3</option></select>`}</td>`:''}
   <td><button class="ibtn" onclick="delLine('${l.id}')">✕</button></td>
  </tr>`).join('')||'<tr><td colspan="9"><div class="empty">Линий пока нет</div></td></tr>';
}
window.updLine=(id,k,v)=>{const l=lineById(id);if(!l)return;l[k]=v;save();
 if(k==='threePhase')renderLines();
 if(P.autoBuilt)buildAll(true);else{renderShield();renderProps();refreshReports();}};
window.applyCat=(id,cat)=>{const l=lineById(id),c=CATALOG.find(x=>x.id===cat);if(!c)return;
 const nameWas=CATALOG.find(x=>x.id===l.cat)?.name;
 const room=roomById(l.room);
 l.cat=cat; if(!l.name||l.name===nameWas) l.name=c.name;
 l.w=c.w;l.c=c.c;l.rcd=room&&room.wet?10:c.rcd;save();renderLines();
 if(P.autoBuilt)buildAll(true);else{renderShield();renderProps();refreshReports();}};
function removeLineDevices(lineIds){
 if(!P.built||!lineIds.length)return;
 const gone=new Set(lineIds);
 const kept=P.built.devices.filter(d=>!gone.has(d.lineId));
 const ids=new Set(kept.map(d=>d.id));
 P.built.devices=kept.filter(d=>!(d.kind==='rcd'&&!kept.some(x=>x.parent===d.id)));
 if(selDev&&!P.built.devices.some(d=>d.id===selDev))selDev=null;
 P.built.used=P.built.devices.reduce((s,d)=>s+devW(d),0);
}
window.delLine=id=>{P.lines=P.lines.filter(l=>l.id!==id);save();
 if(P.autoBuilt)buildAll(true);else{removeLineDevices([id]);refreshAll();}};
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');}
