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
 let mx=1; for(const l of p.lines.concat(p.rooms)) { const n=parseInt((l.id||'x1').slice(1)); if(n>mx)mx=n; }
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
}

/* ===== Старт ===== */
document.addEventListener('DOMContentLoaded',init);
