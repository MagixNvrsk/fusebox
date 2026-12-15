/* ===== Свободная сборка щита: SVG-архетипы, произвольные провода, проверка ===== */
var freeCanvasControlsReady=false;
var canvasWireMode=false;
var canvasWireStart=null;
var canvasSelection=null;
var canvasDrag=null;
var canvasEventsBound=false;
var canvasItemSeq=0;

function ensureFreeCanvas(){
 if(!P.canvas||typeof P.canvas!=='object') P.canvas={width:960,height:560,items:[],wires:[]};
 if(!Array.isArray(P.canvas.items)) P.canvas.items=[];
 if(!Array.isArray(P.canvas.wires)) P.canvas.wires=[];
 if(!Number.isFinite(Number(P.canvas.width))||P.canvas.width<400) P.canvas.width=960;
 if(!Number.isFinite(Number(P.canvas.height))||P.canvas.height<300) P.canvas.height=560;
 return P.canvas;
}
function canvasArchetypeDef(type){
 return (typeof window!=='undefined'&&window.SB_SVG_ARCHETYPES&&window.SB_SVG_ARCHETYPES[type])||null;
}
function canvasTerminalTypes(it){
 const def=canvasArchetypeDef(it&&it.type);
 return def&&Array.isArray(def.terminals)&&def.terminals.length?def.terminals:['L1'];
}
function canvasTerminalList(it){
 const types=canvasTerminalTypes(it), out=[];
 types.forEach((t,i)=>{
  out.push({id:'top'+i,side:'top',idx:i,type:t});
  out.push({id:'bot'+i,side:'bot',idx:i,type:t});
 });
 return out;
}
function canvasTerminalGeometry(it,term){
 if(!it) return null;
 const m=/^(top|bot)(\d+)$/.exec(String(term||''));
 if(!m) return null;
 const types=canvasTerminalTypes(it), idx=Number(m[2]);
 if(idx<0||idx>=types.length) return null;
 const def=canvasArchetypeDef(it.type);
 const w=Number(it.w)||((def&&def.width?def.width:2)*64), h=Number(it.h)||180;
 const n=types.length;
 return {
  x:Number(it.x||0)+((idx+0.5)*w/n),
  y:Number(it.y||0)+(m[1]==='top'?0:h),
  type:types[idx],side:m[1],idx:idx
 };
}
function canvasWireColor(type){
 return type==='N'?'#2e6da4':type==='PE'?'#7aa428':type==='L2'?'#4a4a4a':type==='L3'?'#6b7b8c':'#8b4a2b';
}
function canvasWirePath(a,b){
 if(!a||!b) return '';
 if(Math.abs(a.x-b.x)<2) return 'M '+a.x.toFixed(1)+' '+a.y.toFixed(1)+' L '+b.x.toFixed(1)+' '+b.y.toFixed(1);
 const mid=(a.y+b.y)/2;
 return 'M '+a.x.toFixed(1)+' '+a.y.toFixed(1)+' L '+a.x.toFixed(1)+' '+mid.toFixed(1)+
  ' L '+b.x.toFixed(1)+' '+mid.toFixed(1)+' L '+b.x.toFixed(1)+' '+b.y.toFixed(1);
}
/* Проверка свободной схемы: целостность ссылок, дубли, конфликты потенциалов,
   подключённость аппаратов. Номиналы и физическую топологию не подтверждает. */
function validateFreeCanvas(cv){
 const issues=[];
 if(!cv||typeof cv!=='object') return [{level:'i',message:'Полотно свободной сборки пустое.'}];
 const items=Array.isArray(cv.items)?cv.items:[];
 const wires=Array.isArray(cv.wires)?cv.wires:[];
 if(!items.length&&!wires.length) return [{level:'i',message:'Добавьте аппараты из SVG-архетипов и соедините их проводами.'}];
 const byId={}; items.forEach(it=>{if(it&&it.id)byId[it.id]=it;});
 const linked={}; items.forEach(it=>{if(it&&it.id)linked[it.id]=0;});
 const parent={};
 const find=x=>{if(parent[x]==null)parent[x]=x;while(parent[x]!==x){parent[x]=parent[parent[x]];x=parent[x];}return x;};
 const union=(a,b)=>{const ra=find(a),rb=find(b);if(ra!==rb)parent[ra]=rb;};
 const seen=new Set();
 const termInfo=(itemId,term)=>{
  const it=byId[itemId]; if(!it) return null;
  const g=canvasTerminalGeometry(it,term); if(!g) return null;
  return {key:itemId+'|'+term,type:g.type};
 };
 wires.forEach((w,i)=>{
  const from=w&&w.from, to=w&&w.to;
  if(!from||!to){ issues.push({level:'e',message:'Провод '+(i+1)+': не заданы оба конца.'}); return; }
  const a=termInfo(from.itemId,from.term), b=termInfo(to.itemId,to.term);
  if(!a||!b){ issues.push({level:'e',message:'Провод '+(i+1)+' ссылается на отсутствующую клемму или аппарат.'}); return; }
  if(a.key===b.key){ issues.push({level:'e',message:'Провод '+(i+1)+' соединяет клемму саму с собой.'}); return; }
  const pair=[a.key,b.key].sort().join('→');
  if(seen.has(pair)){ issues.push({level:'w',message:'Провод '+(i+1)+' дублирует уже существующее соединение.'}); return; }
  seen.add(pair);
  if(linked[from.itemId]!=null) linked[from.itemId]++;
  if(linked[to.itemId]!=null) linked[to.itemId]++;
  union(a.key,b.key);
 });
 const groups={};
 Object.keys(parent).forEach(k=>{const r=find(k);(groups[r]=groups[r]||[]).push(k);});
 Object.keys(groups).forEach(r=>{
  const keys=groups[r]; if(keys.length<2) return;
  const types={};
  keys.forEach(k=>{const p=k.split('|');const t=termInfo(p[0],p[1]);if(t)types[t.type]=true;});
  const names=Object.keys(types).sort();
  const phases=names.filter(n=>n[0]==='L');
  if(phases.length>1) issues.push({level:'e',message:'Короткое замыкание между фазами: '+phases.join(', ')+'.'});
  if(phases.length&&names.includes('N')) issues.push({level:'e',message:'Соединение фазы и нейтрали (N): '+phases.join(', ')+' ↔ N.'});
  if(phases.length&&names.includes('PE')) issues.push({level:'e',message:'Соединение фазы и PE: '+phases.join(', ')+' ↔ PE.'});
  if(names.includes('N')&&names.includes('PE')) issues.push({level:'e',message:'Недопустимое соединение N и PE.'});
 });
 items.forEach(it=>{
  if(!it||!it.id) return;
  if(!linked[it.id]) issues.push({level:'w',message:'Аппарат «'+(it.label||it.type||it.id)+'» не подключён ни одним проводом.'});
 });
 if(!issues.length) issues.push({level:'i',message:'Проверка свободной схемы: ошибок не найдено. Проверяются только типы клемм и связи, а не номиналы и реальная топология.'});
 return issues;
}

function renderFreeCanvas(){
 const box=document.getElementById('freeCanvas'); if(!box) return;
 initFreeCanvasControls();
 const cv=ensureFreeCanvas();
 const W=cv.width, H=cv.height;
 box.setAttribute('width',W); box.setAttribute('height',H); box.setAttribute('viewBox','0 0 '+W+' '+H);
 box.style.display='block'; box.style.minWidth=W+'px';
 const itemsById={}; cv.items.forEach(it=>{itemsById[it.id]=it;});
 let s='<defs><pattern id="cvGrid" width="20" height="20" patternUnits="userSpaceOnUse">'+
  '<path d="M 20 0 L 0 0 0 20" fill="none" stroke="#e8edf4" stroke-width="1"/></pattern></defs>'+
  '<rect x="0" y="0" width="'+W+'" height="'+H+'" fill="#f8fafc"/>'+
  '<rect x="0" y="0" width="'+W+'" height="'+H+'" fill="url(#cvGrid)"/>';
 cv.wires.forEach(w=>{
  const a=canvasTerminalGeometry(itemsById[w.from&&w.from.itemId],w.from&&w.from.term);
  const b=canvasTerminalGeometry(itemsById[w.to&&w.to.itemId],w.to&&w.to.term);
  if(!a||!b) return;
  const d=canvasWirePath(a,b);
  const sel=canvasSelection&&canvasSelection.type==='wire'&&canvasSelection.id===w.id;
  const color=canvasWireColor(a.type);
  s+='<g class="cv-wire-g">';
  s+='<path class="cv-wire-hit" data-wire="'+esc(w.id)+'" d="'+d+'" fill="none" stroke="transparent" stroke-width="12"/>';
  s+='<path class="cv-wire" pointer-events="none" d="'+d+'" fill="none" stroke="#ffffff" stroke-width="6" stroke-linejoin="round" stroke-linecap="round" opacity="0.8"/>';
  s+='<path class="cv-wire" pointer-events="none" d="'+d+'" fill="none" stroke="'+(sel?'#2f6fed':color)+'" stroke-width="'+(sel?4:2.6)+'" stroke-linejoin="round" stroke-linecap="round"/>';
  s+='</g>';
 });
 cv.items.forEach(it=>{
  const def=canvasArchetypeDef(it.type); if(!def) return;
  const x=Number(it.x||0), y=Number(it.y||0), w=Number(it.w)||def.width*64, h=Number(it.h)||180;
  const sel=canvasSelection&&canvasSelection.type==='item'&&canvasSelection.id===it.id;
  s+='<g class="cv-item'+(canvasDrag&&canvasDrag.id===it.id?' dragging':'')+'" data-id="'+esc(it.id)+'">';
  s+='<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="6" fill="#ffffff" stroke="'+(sel?'#2f6fed':'#aeb9c9')+'" stroke-width="'+(sel?2.4:1.2)+'"/>';
  s+='<image href="'+escSvg(def.path)+'" x="'+(x+4)+'" y="'+(y+4)+'" width="'+(w-8)+'" height="'+(h-8)+'" preserveAspectRatio="xMidYMid meet" pointer-events="none"/>';
  s+='<text x="'+(x+2)+'" y="'+(y+h+13)+'" font-size="10" font-weight="600" fill="#334155" pointer-events="none">'+esc(it.label||def.label)+'</text>';
  canvasTerminalList(it).forEach(t=>{
   const g=canvasTerminalGeometry(it,t.id); if(!g) return;
   const active=canvasWireStart&&canvasWireStart.itemId===it.id&&canvasWireStart.term===t.id;
   if(active) s+='<circle cx="'+g.x.toFixed(1)+'" cy="'+g.y.toFixed(1)+'" r="10" fill="none" stroke="#f0a30a" stroke-width="2" pointer-events="none"/>';
   s+='<circle class="cv-term" pointer-events="none" cx="'+g.x.toFixed(1)+'" cy="'+g.y.toFixed(1)+'" r="4.5" fill="'+canvasWireColor(t.type)+'" stroke="#ffffff" stroke-width="1.5"/>';
   s+='<circle class="cv-term-hit" data-item="'+esc(it.id)+'" data-term="'+esc(t.id)+'" cx="'+g.x.toFixed(1)+'" cy="'+g.y.toFixed(1)+'" r="11" fill="transparent"/>';
  });
  s+='</g>';
 });
 box.innerHTML=s;
 const status=el('canvasStatus');
 if(status) status.textContent='— аппаратов '+cv.items.length+', проводов '+cv.wires.length+
  (canvasWireMode?' · режим провода'+(canvasWireStart?' (выберите вторую клемму)':''):'');
 renderCanvasValidation();
}

function renderCanvasValidation(){
 const box=document.getElementById('canvasCheck'); if(!box) return;
 const issues=validateFreeCanvas(ensureFreeCanvas());
 let html='<h3 style="margin-bottom:8px">Проверка свободной схемы</h3>';
 issues.forEach(x=>{
  const color=x.level==='e'?'#b42318':x.level==='w'?'#b7791f':'#3a5a80';
  const label=x.level==='e'?'Ошибка':x.level==='w'?'Предупреждение':'Информация';
  html+='<div style="padding:4px 0;color:'+color+'">'+label+': '+esc(x.message)+'</div>';
 });
 box.innerHTML=html;
}

function initFreeCanvasControls(){
 if(freeCanvasControlsReady) return;
 const sel=document.getElementById('canvasPalette');
 if(sel&&typeof window!=='undefined'&&Array.isArray(window.SB_SVG_ARCHETYPE_LIST)){
  sel.innerHTML=window.SB_SVG_ARCHETYPE_LIST.map(d=>'<option value="'+esc(d.id)+'">'+esc(d.label)+' · '+d.width+'М</option>').join('');
 }
 const add=document.getElementById('btnCanvasAdd'); if(add) add.onclick=()=>addCanvasItem(sel&&sel.value);
 const wire=document.getElementById('btnCanvasWire'); if(wire) wire.onclick=toggleCanvasWireMode;
 const del=document.getElementById('btnCanvasDelete'); if(del) del.onclick=deleteCanvasSelection;
 const clear=document.getElementById('btnCanvasClear'); if(clear) clear.onclick=clearFreeCanvas;
 const canvas=document.getElementById('freeCanvas');
 if(canvas) canvas.addEventListener('pointerdown',onCanvasPointerDown);
 if(typeof window!=='undefined'&&window.addEventListener&&!canvasEventsBound){
  window.addEventListener('pointermove',onCanvasPointerMove);
  window.addEventListener('pointerup',onCanvasPointerUp);
  canvasEventsBound=true;
 }
 freeCanvasControlsReady=true;
}

function canvasPointFromEvent(svg,e){
 const r=svg.getBoundingClientRect(), cv=ensureFreeCanvas();
 const sx=r.width?cv.width/r.width:1, sy=r.height?cv.height/r.height:1;
 return {x:(e.clientX-r.left)*sx,y:(e.clientY-r.top)*sy};
}
function toggleCanvasWireMode(){
 canvasWireMode=!canvasWireMode; canvasWireStart=null;
 const btn=document.getElementById('btnCanvasWire');
 if(btn) btn.classList.toggle('pri',canvasWireMode);
 renderFreeCanvas();
 if(typeof toast==='function') toast(canvasWireMode?'Режим провода включён: выберите две клеммы':'Режим провода выключен');
}
function handleCanvasTerminalClick(itemId,term){
 const cv=ensureFreeCanvas();
 if(!canvasWireMode){ if(typeof toast==='function') toast('Включите «Режим провода», чтобы соединить клеммы'); return; }
 const it=cv.items.find(x=>x.id===itemId), g=canvasTerminalGeometry(it,term);
 if(!it||!g) return;
 if(!canvasWireStart){ canvasWireStart={itemId:itemId,term:term}; renderFreeCanvas(); return; }
 if(canvasWireStart.itemId===itemId&&canvasWireStart.term===term){ canvasWireStart=null; renderFreeCanvas(); return; }
 const start=canvasWireStart; canvasWireStart=null;
 const x=start.itemId+'|'+start.term, y=itemId+'|'+term;
 const dup=cv.wires.some(w=>{
  const a=w.from.itemId+'|'+w.from.term, b=w.to.itemId+'|'+w.to.term;
  return (a===x&&b===y)||(a===y&&b===x);
 });
 if(dup){ if(typeof toast==='function') toast('Такое соединение уже есть'); renderFreeCanvas(); return; }
 const id='cw'+(cv.wires.length+1)+'_'+Date.now().toString(36);
 cv.wires.push({id:id,from:{itemId:start.itemId,term:start.term},to:{itemId:itemId,term:term}});
 canvasSelection={type:'wire',id:id};
 if(typeof save==='function') save();
 renderFreeCanvas();
}
function addCanvasItem(type){
 const cv=ensureFreeCanvas(), def=canvasArchetypeDef(type);
 if(!def){ if(typeof toast==='function') toast('Неизвестный тип аппарата'); return; }
 const w=def.width*64, h=180, idx=cv.items.length;
 const x=Math.max(8,Math.min(cv.width-w-8,24+(idx%5)*78));
 const y=Math.max(8,Math.min(cv.height-h-24,24+Math.floor(idx/5)*212));
 const id='ci'+(++canvasItemSeq)+'_'+Date.now().toString(36);
 cv.items.push({id:id,type:type,x:x,y:y,w:w,h:h,label:def.label});
 canvasSelection={type:'item',id:id};
 if(typeof save==='function') save();
 renderFreeCanvas();
}
function deleteCanvasSelection(){
 const cv=ensureFreeCanvas();
 if(!canvasSelection){ if(typeof toast==='function') toast('Выберите аппарат или провод'); return; }
 if(canvasSelection.type==='item'){
  const id=canvasSelection.id;
  cv.items=cv.items.filter(it=>it.id!==id);
  cv.wires=cv.wires.filter(w=>w.from.itemId!==id&&w.to.itemId!==id);
 }else if(canvasSelection.type==='wire'){
  const id=canvasSelection.id;
  cv.wires=cv.wires.filter(w=>w.id!==id);
 }
 canvasSelection=null; canvasWireStart=null;
 if(typeof save==='function') save();
 renderFreeCanvas();
}
function clearFreeCanvas(){
 if(typeof confirm==='function'&&!confirm('Очистить свободную сборку щита?')) return;
 const cv=ensureFreeCanvas();
 cv.items=[]; cv.wires=[]; canvasSelection=null; canvasWireStart=null;
 if(typeof save==='function') save();
 renderFreeCanvas();
}
function onCanvasPointerDown(e){
 const svg=document.getElementById('freeCanvas'); if(!svg) return;
 const termEl=e.target.closest('[data-item][data-term]');
 if(termEl){ e.preventDefault(); handleCanvasTerminalClick(termEl.getAttribute('data-item'),termEl.getAttribute('data-term')); return; }
 const wireEl=e.target.closest('[data-wire]');
 if(wireEl){ e.preventDefault(); canvasSelection={type:'wire',id:wireEl.getAttribute('data-wire')}; canvasWireStart=null; renderFreeCanvas(); return; }
 const itemEl=e.target.closest('.cv-item');
 if(itemEl){
  e.preventDefault();
  const id=itemEl.getAttribute('data-id'); canvasSelection={type:'item',id:id};
  const cv=ensureFreeCanvas(), it=cv.items.find(x=>x.id===id); if(!it) return;
  const p=canvasPointFromEvent(svg,e);
  canvasDrag={id:id,dx:p.x-Number(it.x||0),dy:p.y-Number(it.y||0)};
  renderFreeCanvas();
 }
}
function onCanvasPointerMove(e){
 if(!canvasDrag) return;
 const svg=document.getElementById('freeCanvas'); if(!svg) return;
 const cv=ensureFreeCanvas(), it=cv.items.find(x=>x.id===canvasDrag.id);
 if(!it){ canvasDrag=null; return; }
 const p=canvasPointFromEvent(svg,e);
 const w=Number(it.w)||128, h=Number(it.h)||180;
 it.x=Math.max(8,Math.min(cv.width-w-8,Math.round(p.x-canvasDrag.dx)));
 it.y=Math.max(8,Math.min(cv.height-h-24,Math.round(p.y-canvasDrag.dy)));
 renderFreeCanvas();
}
function onCanvasPointerUp(){
 if(!canvasDrag) return;
 canvasDrag=null;
 if(typeof save==='function') save();
 renderFreeCanvas();
}
