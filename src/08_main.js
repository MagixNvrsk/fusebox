/* ===== Сохранение, инициализация ===== */
const LS_KEY='shieldbuilder.project.v1';
let saveT=null;
function save(){
 clearTimeout(saveT);
 saveT=setTimeout(()=>{
  try{localStorage.setItem(LS_KEY,JSON.stringify(P));}
  catch(e){if(typeof toast==='function')toast('Не удалось сохранить проект: хранилище переполнено. Экспортируйте JSON.');}
 },300);
}
function load(){
 try{const s=localStorage.getItem(LS_KEY);if(s){const o=JSON.parse(s);if(o&&o.lines!==undefined)return o;}}catch(e){}
 return null;
}
/* Приведение проекта к безопасному виду: числа, булевы, ID и ссылки.
   Импортированный JSON не должен ломать расчёт строками или внедрять
   разметку через id. Функция идемпотентна и используется при загрузке,
   импорте и чтении из библиотеки. */
const ID_RE=/^[A-Za-z0-9_-]{1,64}$/;
function isObj(v){return !!v&&typeof v==='object'&&!Array.isArray(v);}
function numOr(v,d){const n=Number(v);return Number.isFinite(n)?n:d;}
function clampNum(n,a,b){return Math.min(b,Math.max(a,n));}
function normalizeProject(p){
 if(!isObj(p)) throw new Error('Корневой объект проекта отсутствует');
 const catalog=typeof CATALOG!=='undefined'&&Array.isArray(CATALOG)
  ?CATALOG:[{id:'custom',name:'Потребитель',w:1500,c:'2.5',rcd:30}];
 const cables=typeof CABLE_AMP!=='undefined'&&CABLE_AMP
  ?CABLE_AMP:{'2.5':16};
 /* максимальный существующий xN, чтобы новые ID не столкнулись со старыми */
 let maxId=0;
 const stack=[p],seen=new Set();
 while(stack.length){
  const v=stack.pop();
  if(!v||typeof v!=='object'||seen.has(v))continue;
  seen.add(v);
  if(typeof v.id==='string'){const m=/^x(\d+)$/.exec(v.id);if(m)maxId=Math.max(maxId,Number(m[1]));}
  Object.keys(v).forEach(k=>{const c=v[k];if(c&&typeof c==='object')stack.push(c);});
 }
 let seq=maxId;
 const used=new Set(),idMap=new Map();
 const fresh=()=>{let id;do{id='x'+(++seq);}while(used.has(id));used.add(id);return id;};
 const normId=raw=>{
  const s=raw==null?'':String(raw).trim();
  if(s&&ID_RE.test(s)&&!used.has(s)){used.add(s);if(!idMap.has(s))idMap.set(s,s);return s;}
  const id=fresh();
  if(s&&!idMap.has(s))idMap.set(s,id);
  return id;
 };
 const bool=v=>v===true||v===1||v==='1'||v==='true';
 const nameOr=(v,d)=>typeof v==='string'&&v.trim()?v:d;

 p.name=nameOr(p.name,'Мой дом');
 p.phases=Number(p.phases)===3?3:1;
 const rawKw=numOr(p.kW,15);
 p.kW=rawKw>0?clampNum(rawKw,1,1000):0;
 p.rowW=[12,16,18,24].includes(Number(p.rowW))?Number(p.rowW):24;
 p.rows=clampNum(Math.round(numOr(p.rows,2)),1,20);
 p.inPoles=Number(p.inPoles)===3?3:4;
 p.kmSize=[0,1,3,5].includes(Number(p.kmSize))?Number(p.kmSize):3;
 p.rn=[0,1,3].includes(Number(p.rn))?Number(p.rn):0;
 p.spd=bool(p.spd);
 p.pp=p.pp==null?true:bool(p.pp);

 const rawLines=Array.isArray(p.lines)?p.lines.filter(isObj):[];
 p.rooms=(Array.isArray(p.rooms)?p.rooms.filter(isObj):[]).map((r,i)=>({
  id:normId(r.id),name:nameOr(r.name,'Помещение '+(i+1)),wet:bool(r.wet)
 }));
 if(!p.rooms.length&&rawLines.length)
  p.rooms.push({id:normId('__room'),name:'Импортированные линии',wet:false});
 const roomIds=new Set(p.rooms.map(r=>r.id));

 p.lines=rawLines.map(l=>{
  const c0=catalog.find(x=>x.id===l.cat)||catalog.find(x=>x.id==='custom')||catalog[0];
  const c=String(l.c==null?c0.c:l.c);
  const w=numOr(l.w,c0.w),len=numOr(l.len,10),rcd=numOr(l.rcd,c0.rcd);
  let phase='auto';
  if(p.phases===3&&l.phase!=='auto'&&l.phase!=null&&l.phase!==''&&[0,1,2].includes(Number(l.phase)))phase=Number(l.phase);
  const mappedRoom=idMap.get(String(l.room));
  return {id:normId(l.id),room:roomIds.has(mappedRoom)?mappedRoom:p.rooms[0].id,
   cat:c0.id,name:nameOr(l.name,c0.name),w:w>0?w:c0.w,c:cables[c]?c:c0.c,
   len:len>0?len:10,rcd:[10,30,100,300].includes(rcd)?rcd:c0.rcd,
   phase,threePhase:l.threePhase===true};
 });

 p.sources=(Array.isArray(p.sources)?p.sources.filter(isObj):[]).map(s=>({
  id:normId(s.id),name:nameOr(s.name,'Резерв'),
  kind:s.kind==='inv'?'inv':'gen',
  sw:s.sw==='avr'?'avr':'manual',
  scope:s.scope==='all'||s.scope==null?'all':([0,1,2].includes(Number(s.scope))?Number(s.scope):'all'),
  kW:clampNum(numOr(s.kW,5),0.5,100)
 }));

 const kinds=['in','rin','rp','km','rn','spd','pp','cross','rcd','rcbo','mcb'];
 const rawDevices=isObj(p.built)&&Array.isArray(p.built.devices)?p.built.devices.filter(isObj):[];
 const devices=rawDevices.map(d=>{
  if(!kinds.includes(d.kind))return null;
  const kind=d.kind,id=normId(d.id);
  const pole=clampNum(Math.round(numOr(d.pole,kind==='mcb'?1:2)),1,4);
  let inA=numOr(d.inA,null);if(inA!=null)inA=clampNum(Math.round(inA),1,160);
  if(inA==null){
   if(kind==='mcb'||kind==='rcbo')inA=16;
   else if(kind==='rcd')inA=40;
   else if(kind==='in'||kind==='rin')inA=25;
   else if(kind==='pp')inA=63;
  }
  let ma=[10,30,100,300].includes(Number(d.ma))?Number(d.ma):null;
  if(kind==='pp')ma=300;
  if((kind==='rcd'||kind==='rcbo')&&ma==null)ma=30;
  const ph=d.ph==null||d.ph===''?null:([0,1,2].includes(Number(d.ph))?Number(d.ph):null);
  const out={id,kind,pole,inA,ma,ph,lineId:d.lineId,parent:d.parent};
  if(d.intro)out.intro=true;
  ['label','srcName','catalogId','catalogName','manufacturer','series','trip','breaking','svgPath'].forEach(k=>{
   if(typeof d[k]==='string')out[k]=d[k];
  });
  if(d.catalogWidth!=null&&Number.isFinite(Number(d.catalogWidth))&&Number(d.catalogWidth)>0)
   out.catalogWidth=Number(d.catalogWidth);
  return out;
 }).filter(Boolean);

 if(isObj(p.built)){
  p.built.devices=devices;
  p.built.cap=clampNum(Math.round(numOr(p.built.cap,p.rowW*p.rows)),1,1000);
  p.built.used=typeof devW==='function'?devices.reduce((s,d)=>s+devW(d),0):clampNum(numOr(p.built.used,0),0,1000);
 }else p.built=null;

 const lineIds=new Set(p.lines.map(l=>l.id));
 const byId=new Map(devices.map(d=>[d.id,d]));
 for(const d of devices){
  const lid=idMap.get(String(d.lineId));
  d.lineId=(d.kind==='mcb'||d.kind==='rcbo')&&lineIds.has(lid)?lid:null;
  const pid=idMap.get(String(d.parent));
  const par=byId.get(pid);
  d.parent=d.kind==='mcb'&&par&&par.kind==='rcd'?pid:null;
 }
 return p;
}
/* миграция проектов из старых версий */
function migrate(p){
 if(!isObj(p))return p;
 normalizeProject(p);
 return p;
}
function fixUid(p){
 // IDs вида xN могут находиться в помещениях, линиях, аппаратах и
 // вложенных объектах проекта. Обходим всё дерево, чтобы новые ID не совпали.
 let mx=0;
 const stack=[p], seen=new Set();
 while(stack.length){
  const value=stack.pop();
  if(!value||typeof value!=='object'||seen.has(value)) continue;
  seen.add(value);
  if(typeof value.id==='string'){
   const match=/^x(\d+)$/.exec(value.id);
   if(match) mx=Math.max(mx,Number(match[1]));
  }
  Object.keys(value).forEach(key=>{
   const child=value[key];
   if(child&&typeof child==='object') stack.push(child);
  });
 }
 return mx+1;
}
/* --- библиотека сохранённых проектов --- */
const LIB_KEY='shieldbuilder.library.v1';
function libGet(){try{return JSON.parse(localStorage.getItem(LIB_KEY))||[];}catch(e){return[];}}
function libSet(a){try{localStorage.setItem(LIB_KEY,JSON.stringify(a));}catch(e){toast('Не удалось сохранить: переполнено хранилище');}}
window.saveToLib=()=>{
 const name=(P.name||'').trim()||'Без названия';
 const lib=libGet();
 const ex=lib.find(p=>p.name===name);
 if(ex&&!confirm('Проект «'+name+'» уже сохранён. Перезаписать?'))return;
 const entry={id:ex?ex.id:'p'+Date.now(),name,date:new Date().toLocaleString('ru-RU',{day:'2-digit',month:'2-digit',year:'2-digit',hour:'2-digit',minute:'2-digit'}),data:JSON.stringify(P)};
 const idx=lib.findIndex(p=>p.id===entry.id);
 if(idx>=0)lib[idx]=entry; else lib.push(entry);
 libSet(lib);renderLib();toast('Проект сохранён: '+name);
};
window.loadFromLib=id=>{
 const e=libGet().find(p=>p.id===id);if(!e)return;
 try{
  P=JSON.parse(e.data);migrate(P);uid=fixUid(P);refreshAll();renderLib();
  toast('Проект загружен: '+e.name);
 }catch(err){toast('Ошибка чтения сохранённого проекта');}
};
window.delLib=id=>{
 if(!confirm('Удалить сохранённый проект?'))return;
 libSet(libGet().filter(p=>p.id!==id));renderLib();toast('Проект удалён из библиотеки');
};
function renderLib(){
 const box=el('libBox');if(!box)return;
 const lib=libGet();
 box.innerHTML=lib.map(p=>`<li class="lib-item"><a onclick="loadFromLib('${p.id}')" title="${esc(p.name)} · сохранён ${esc(p.date)}"><span class="t">${esc(p.name)}</span><span class="d">${esc(p.date)}</span></a><button class="ibtn" onclick="delLib('${p.id}')" title="Удалить">✕</button></li>`).join('')
  ||'<li class="lib-empty">Пока нет сохранённых проектов</li>';
}
function parseProjectJson(raw){
 const project=JSON.parse(raw);
 if(!project||typeof project!=='object'||Array.isArray(project))
  throw new Error('Корневой объект проекта отсутствует');
 if(!Array.isArray(project.lines))
  throw new Error('В проекте должен быть массив линий');
 ['rooms','sources'].forEach(key=>{
  if(project[key]!=null&&!Array.isArray(project[key]))
   throw new Error('Поле «'+key+'» должно быть массивом');
  if(Array.isArray(project[key])&&project[key].some(item=>!item||typeof item!=='object'||Array.isArray(item)))
   throw new Error('В поле «'+key+'» обнаружена некорректная запись');
 });
 if(project.lines.some(item=>!item||typeof item!=='object'||Array.isArray(item)))
  throw new Error('В списке линий обнаружена некорректная запись');
 if(project.built!=null){
  if(typeof project.built!=='object'||Array.isArray(project.built))
   throw new Error('Раздел схемы имеет неверный формат');
  if(project.built.devices!=null&&!Array.isArray(project.built.devices))
   throw new Error('Список аппаратов должен быть массивом');
  if(Array.isArray(project.built.devices)&&project.built.devices.some(item=>!item||typeof item!=='object'||Array.isArray(item)))
   throw new Error('В списке аппаратов обнаружена некорректная запись');
 }
 return normalizeProject(project);
}
function exportJson(){
 const blob=new Blob([JSON.stringify(P,null,2)],{type:'application/json'});
 const a=document.createElement('a');a.href=URL.createObjectURL(blob);
 a.download=(P.name||'проект').replace(/[^\wа-яё\- ]/gi,'')+'.json';a.click();
 setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
function init(){
 P=load()||demoProject();
 migrate(P);
 uid=fixUid(P);
 initUI(); refreshAll();
 // Старый проект без сохранённой схемы (или первый запуск демо) сразу
 // собираем, чтобы пользователь не видел пустую «Схему щита».
 if(!P.built&&P.lines.length) buildAll(true);
 renderLib();
 // На GitHub Pages загружаем внешний JSON с порогами; при file:// или
 // офлайн-открытии загрузчик оставляет встроенные безопасные значения.
 if(typeof SB!=='undefined'&&SB.loadGlobalRules){
  SB.loadGlobalRules('src/global-rules.json').then(()=>refreshReports());
 }
}

/* ===== Старт ===== */
document.addEventListener('DOMContentLoaded',init);
