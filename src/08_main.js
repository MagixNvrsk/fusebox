/* ===== Сохранение, инициализация ===== */
const LS_KEY='shieldbuilder.project.v1';
let saveT=null;
function save(){
 clearTimeout(saveT);
 saveT=setTimeout(()=>{try{localStorage.setItem(LS_KEY,JSON.stringify(P));}catch(e){}},300);
}
function load(){
 try{const s=localStorage.getItem(LS_KEY);if(s){const o=JSON.parse(s);if(o&&o.lines!==undefined)return o;}}catch(e){}
 return null;
}
/* миграция проектов из старых версий */
function migrate(p){
 if(!Array.isArray(p.sources)) p.sources=[];
 if(!Array.isArray(p.rooms)) p.rooms=[];
 if(!Array.isArray(p.lines)) p.lines=[];
 if(!p.kmSize) p.kmSize=3;
 if(p.rn==null) p.rn=0;
 if(p.pp==null) p.pp=1;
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
 return project;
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
 initUI(); refreshAll(); renderLib();
 // На GitHub Pages загружаем внешний JSON с порогами; при file:// или
 // офлайн-открытии загрузчик оставляет встроенные безопасные значения.
 if(typeof SB!=='undefined'&&SB.loadGlobalRules){
  SB.loadGlobalRules('src/global-rules.json').then(()=>refreshReports());
 }
}

/* ===== Старт ===== */
document.addEventListener('DOMContentLoaded',init);
