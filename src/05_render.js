/* ===== Отрисовка схемы щита: пропорции, клеммы, автопрокладка проводов, трассировка ===== */
const MW=26, MH=124, CH=50, PAD=16;
const PH_BADGE=['#e2543f','#f0b429','#2f8fd6'];
const PH_COLORS=PH_BADGE; /* алиас для панелей */
const WIREP=['#8b4a2b','#4a4a4a','#6b7b8c'];           /* L1 коричневый, L2 чёрный, L3 серый */
const WIREN='#2e6da4';                                  /* N синий */
const KND={in:'Вводной автомат',rin:'Автомат резерва',rp:'Реверсивный переключатель',rn:'Реле напряжения',km:'Контактор',spd:'УЗИП',pp:'УЗО 300 мА',rcd:'УЗО',rcbo:'Дифавтомат',mcb:'Автомат',cross:'Кросс-модуль'};
let selTerm=null; /* ключ подсвеченной клеммы: devId:side:idx */

function termPoles(d){
 if(d.kind==='cross') return [];
 const map={1:['L'],2:['L','N'],3:['L1','L2','L3'],4:['L1','L2','L3','N']};
 return map[Math.min(d.pole||2,4)]||['L','N'];
}
function wireColor(dev,pi){
 const t=termPoles(dev)[pi]||'L';
 if(t==='N') return WIREN;
 if(dev.ph!=null&&dev.ph!==''&&WIREP[dev.ph]) return WIREP[dev.ph];
 return WIREP[0];
}
function termX(it,pi,n){
 if(!n) return NaN;
 const x=PAD+it.x*MW, w=it.w*MW-3;
 return x+(pi+1)*(w)/(n+1);
}
/* реальный полюс клеммы прибора: 'L1'/'L2'/'L3'/'N' по индексу клеммы */
function devPoleName(d){
 return d.ph!=null?('L'+(d.ph+1)):'L1';
}
function poleIdx(d,pt){
 const tp=termPoles(d);
 if(!tp.length) return -1;
 if(pt==='N') return tp.indexOf('N');
 if(tp.length>=3) return pt==='L1'?0:pt==='L2'?1:pt==='L3'?2:-1;
 return devPoleName(d)===pt?0:-1;
}
const POLE_COL={L1:0,L2:1,L3:2};
function railLayout(){
 const devs=P.built.devices;
 const units=[]; const consumed=new Set(); let i=0;
 while(i<devs.length){
  const d=devs[i];
  if(consumed.has(d.id)){ i++; continue; }
  if(d.kind==='rcd'){
   const unit=[d]; consumed.add(d.id);
   for(let j=i+1;j<devs.length;j++){ const k=devs[j];
    if(k.parent===d.id&&!consumed.has(k.id)){ unit.push(k); consumed.add(k.id); } }
   units.push(unit);
  } else { units.push([d]); }
  i++;
 }
 const rows=[]; let r={items:[],used:0}; rows.push(r);
 for(const u of units){
  const wu=u.reduce((s,d)=>s+devW(d),0);
  if(wu>P.rowW){ for(const d of u){ const w=devW(d);
   if(r.used+w>P.rowW){ r={items:[],used:0}; rows.push(r); }
   r.items.push({dev:d,x:r.used,w}); r.used+=w; } continue; }
  if(r.used+wu>P.rowW){ r={items:[],used:0}; rows.push(r); }
  for(const d of u){ r.items.push({dev:d,x:r.used,w:devW(d)}); r.used+=devW(d); }
 }
 return rows;
}
function ptsSvg(pts){ return 'M '+pts.map(p=>p[0].toFixed(1)+' '+p[1].toFixed(1)).join(' L '); }
function escSvg(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}
function modLabel(d){
 const l=d.lineId?lineById(d.lineId):null;
 if(l) return l.name;
 return d.label||KND[d.kind]||'';
}
function renderShield(){
 const box=document.getElementById('shield');
 if(!P.built||!P.built.devices.length){ box.innerHTML='<div class="empty">Щит ещё не собран — задайте линии и нажмите «Собрать щит автоматически», либо добавьте аппараты вручную.</div>'; return; }
 const RAILH=34+MH+CH;
 const rows=railLayout();
 const items={}; rows.forEach((row,ri)=>row.items.forEach(it=>{it.ri=ri; items[it.dev.id]=it;}));
 const itemTop=ri=>PAD+ri*RAILH+34;
 const H=PAD+rows.length*RAILH+8;
 const W=P.rowW*MW+PAD*2;
 const BW=buildWires(rows,items,itemTop);
 let s=`<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" style="display:block;min-width:${W}px" xmlns="http://www.w3.org/2000/svg">`;
 s+=`<rect class="svgbg" x="0" y="0" width="${W}" height="${H}" fill="#fbfcfe"/>`;
 s+=BW.w;
 rows.forEach((row,ri)=>{
  const top=itemTop(ri);
  s+=`<text x="${PAD}" y="${top-12}" font-size="11" fill="#66758a">Ряд ${ri+1} — занято ${row.used} из ${P.rowW} модулей (${Math.round(row.used*17.5)} мм)</text>`;
  for(const it of row.items) s+=renderMod(it,top,BW.hotKeys);
 });
 s+='</svg>';
 box.innerHTML=s;
 bindShieldDnD();
}
function renderMod(it,top,hotKeys){
 const d=it.dev;
 const x=PAD+it.x*MW, w=it.w*MW-3, y=top;
 let fill='#ffffff',stroke='#b9c4d4';
 if(d.intro){fill='#e9eef6';stroke='#9fb2cc';}
 if(d.kind==='rcd'||d.kind==='rcbo'){fill='#e9f6ef';stroke='#8fd0ac';}
 if(d.kind==='pp'){fill='#fdeef0';stroke='#e2a6b1';}
 if(d.kind==='rn'){fill='#eef4ff';stroke='#a9c4ee';}
 if(d.kind==='km'){fill='#f4efff';stroke='#c2ade8';}
 if(d.kind==='spd'){fill='#fff6e6';stroke='#ddc48f';}
 if(d.kind==='cross'){fill='#eceff4';stroke='#b4bfce';}
 if(selDev===d.id){stroke='#2f6fed';}
 const tp=termPoles(d), n=tp.length;
 let s=`<g class="mod${d.intro?' intro':''}" data-id="${d.id}" data-x="${it.x}" data-w="${it.w}">`;
 s+=`<rect x="${x}" y="${y}" width="${w}" height="${MH}" rx="3" fill="${fill}" stroke="${stroke}" stroke-width="${selDev===d.id?2.4:1.3}"/>`;
 for(let k=0;k<n;k++){
  const cx=termX(it,k,n), key=d.id+':top:'+k, hot=hotKeys&&hotKeys.has(key);
  s+=`<circle class="term" data-key="${key}" cx="${cx}" cy="${y}" r="3" fill="#39424e" stroke="${hot?'#f0a30a':'none'}" stroke-width="${hot?2.6:0}"/>`;
  s+=`<circle class="term-hit" data-key="${key}" cx="${cx}" cy="${y}" r="7" fill="transparent"/>`;
  s+=`<text x="${cx}" y="${y+11}" font-size="7.5" font-weight="700" text-anchor="middle" fill="#39424e">${tp[k]}</text>`;
  const kb=d.id+':bot:'+k, hotb=hotKeys&&hotKeys.has(kb);
  s+=`<circle class="term" data-key="${kb}" cx="${cx}" cy="${y+MH}" r="3" fill="#39424e" stroke="${hotb?'#f0a30a':'none'}" stroke-width="${hotb?2.6:0}"/>`;
  s+=`<circle class="term-hit" data-key="${kb}" cx="${cx}" cy="${y+MH}" r="7" fill="transparent"/>`;
  s+=`<text x="${cx}" y="${y+MH-6}" font-size="7.5" font-weight="700" text-anchor="middle" fill="#39424e">${tp[k]}</text>`;
 }
 const t1=(d.kind==='mcb'||d.kind==='rcbo'||d.kind==='in'||d.kind==='rin')?'C'+d.inA:(d.kind==='rcd'||d.kind==='pp')?d.inA+'А':'';
 const t2=(d.kind==='rcd'||d.kind==='rcbo'||d.kind==='pp')?d.ma+' мА':(d.kind==='cross')?P.kmSize+' мод.':(d.kind==='rin'||d.kind==='rp'||d.kind==='km')?(d.ph!=null?'L'+(d.ph+1):''):'';
 if(t1) s+=`<text x="${x+w/2}" y="${y+(n?24:16)}" font-size="11" font-weight="700" text-anchor="middle" fill="#1d2733">${t1}</text>`;
 if(t2) s+=`<text x="${x+w/2}" y="${y+(n?34:26)}" font-size="8" text-anchor="middle" fill="#66758a">${t2}</text>`;
 if(d.ph!=null&&d.ph!==''&&d.kind!=='cross'){
  const by=y+(n?40:32);
  s+=`<rect x="${x+w-11}" y="${by}" width="8" height="8" rx="2" fill="${PH_BADGE[d.ph]}"/>`;
  s+=`<text x="${x+w-7}" y="${by+6.4}" font-size="6.5" font-weight="700" text-anchor="middle" fill="#fff">${d.ph===0?'L1':d.ph===1?'L2':'L3'}</text>`;
 }
 const lbl=modLabel(d);
 if(lbl){
  s+=`<text transform="translate(${x+w/2+4},${y+MH-16}) rotate(-90)" font-size="8" fill="#43506b">${escSvg(lbl).slice(0,22)}</text>`;
 }
 if(d.kind==='cross'){
  s+=`<text x="${x+w/2}" y="${y+MH/2-8}" font-size="7.5" text-anchor="middle" fill="#66758a">Кросс</text>`;
 }
 s+='</g>';
 return s;
}
/* --- автопрокладка проводов + привязка к клеммам --- */
/*
 Логика трассировки:
 1) Шлейф вводной части — для КАЖДОГО полюса (L1,L2,L3,N) отдельная цепочка:
    последовательно bot предыдущего intro-прибора → top следующего, у которого
    этот полюс есть. Приборы без полюса (однофазные на другой фазе, кросс-модуль)
    обходятся стороной (провод их «перепрыгивает»).
 2) Питающая шина: от нижней клеммы последнего вводного прибора с фазными клеммами
    вниз по левому краю и горизонтальные фидерные линии в каждый ряд. К шине
    подключаются только головные приборы (УЗО-группы, дифавтоматы, одиночные
    автоматы) — дети УЗО питаются от гребёнки своего УЗО, а не от шины.
 3) Гребёнка: магистраль от нижней клеммы УЗО до крайнего автомата группы + отводы
    к каждому автомату группы (в пределах ряда — общая линия; через ряды — отдельный
    путь каждому). Каждому сегменту присваиваются ключи обеих соединяемых клемм.
 4) N-шина: в каждом ряду горизонтальная линия + вертикальные отводы от N-клемм.
 Подсветка: клик по клемме подсвечивает все сегменты, у которых эта клемма или её
 «парная» клемма того же прибора (top↔bot) входит в ключи — так путь виден
 насквозь, включая подвод питания к самому прибору.
*/
function twinKey(k){
 const p=k.split(':');
 const side=p[p.length-2];
 p[p.length-2]=side==='top'?'bot':'top';
 return p.join(':');
}
function buildWires(rows,items,itemTop){
 const wires=[];
 const seg=(pts,color,keys,bus)=>wires.push({pts,color,keys:keys||[],bus:!!bus});
 const devs=P.built.devices;
 const intro=devs.filter(d=>d.intro);
 const feedIntro=intro.filter(d=>termPoles(d).length);
 const lastIntro=feedIntro.length?items[feedIntro[feedIntro.length-1].id]:null;
 const busX=PAD-10;
 const chY=ri=>itemTop(ri)+MH+22;
 const chN=ri=>itemTop(ri)+MH+40;
 /* 1) шлейф вводной части — цепочка по каждому полюсу */
 for(const pt of ['L1','L2','L3','N']){
  const chain=[];
  for(const d of intro){ const idx=poleIdx(d,pt); if(idx>=0&&items[d.id]) chain.push({it:items[d.id],idx}); }
  for(let k=0;k<chain.length-1;k++){
   const A=chain[k].it, B=chain[k+1].it;
   const ta=termPoles(A.dev), tb=termPoles(B.dev);
   const x1=termX(A,chain[k].idx,ta.length), y1=itemTop(A.ri)+MH;
   const x2=termX(B,chain[k+1].idx,tb.length), y2=itemTop(B.ri);
   const keys=[A.dev.id+':bot:'+chain[k].idx,B.dev.id+':top:'+chain[k+1].idx];
   const col=pt==='N'?WIREN:WIREP[POLE_COL[pt]];
   if(Math.abs(x1-x2)<6){ seg([[x1,y1],[x2,y2]],col,keys); }
   else{
    const gapX=x2>x1?PAD+(B.x)*MW-2:PAD+(A.x)*MW-2;
    seg([[x1,y1],[x1,y1+7],[gapX,y1+7],[gapX,y2-9],[x2,y2-9],[x2,y2]],col,keys);
   }
  }
 }
 /* 2) питающая шина от последнего вводного прибора с фазными клеммами */
 if(lastIntro){
  const li=lastIntro;
  const startX=termX(li,0,termPoles(li.dev).length);
  const yStart=itemTop(li.ri)+MH;
  const busKeys=['B:BUS',li.dev.id+':bot:0'];
  seg([[startX,yStart],[startX,yStart+8],[busX,yStart+8],[busX,chN(rows.length-1)]],WIREP[0],busKeys,true);
  for(let ri=li.ri;ri<rows.length;ri++){
   const groupDevs=rows[ri].items.filter(it=>!it.dev.intro&&!it.dev.parent);
   if(!groupDevs.length) continue;
   const y=chY(ri);
   const maxX=Math.max(...groupDevs.map(it=>termX(it,0,termPoles(it.dev).length)));
   const feedKeys=['B:BUS',...groupDevs.map(it=>it.dev.id+':top:0')];
   seg([[busX,y],[maxX,y]],WIREP[0],feedKeys,true);
   for(const it of groupDevs){
    const cx=termX(it,0,termPoles(it.dev).length);
    if(Math.abs(cx-maxX)<1) continue;
    seg([[cx,y],[cx,itemTop(ri)]],wireColor(it.dev,0),[it.dev.id+':top:0','B:BUS'],true);
   }
  }
 }
 /* 3) гребёнки от УЗО к автоматам группы */
 const byId={}; rows.forEach(row=>row.items.forEach(it=>byId[it.dev.id]=it));
 for(const d of devs){
  if(d.kind!=='rcd') continue;
  const r=byId[d.id];
  if(!r) continue;
  const kids=devs.filter(x=>x.parent===d.id).map(x=>byId[x.id]).filter(Boolean);
  if(!kids.length) continue;
  const x0=termX(r,0,termPoles(d).length);
  const y0=itemTop(r.ri)+MH;
  if(kids.every(k=>k.ri===r.ri)){
   const y=chY(r.ri)-6;
   const xs=kids.map(k=>termX(k,0,termPoles(k.dev).length));
   const xMax=Math.max(...xs);
   const trunkKeys=[d.id+':bot:0',...kids.map(k=>k.dev.id+':top:0')];
   seg([[x0,y0],[x0,y],[xMax,y]],wireColor(kids[0].dev,0),trunkKeys,true);
   for(let ki=0;ki<kids.length;ki++)
    seg([[xs[ki],y],[xs[ki],itemTop(kids[ki].ri)]],wireColor(kids[ki].dev,0),[d.id+':bot:0',kids[ki].dev.id+':top:0'],true);
  }else{
   for(const k of kids){
    const xk=termX(k,0,termPoles(k.dev).length), yTop=itemTop(k.ri);
    const vx=k.x*MW+PAD-6;
    const path=[[x0,y0],[x0,chY(r.ri)],[vx,chY(r.ri)]];
    for(let rr=r.ri;rr<k.ri;rr++) path.push([vx,chN(rr)+2],[vx,chY(rr+1)]);
    path.push([vx,yTop-8],[xk,yTop-8],[xk,yTop]);
    seg(path,wireColor(k.dev,0),[d.id+':bot:0',k.dev.id+':top:0'],true);
   }
  }
 }
 /* 4) N-шина */
 for(let ri=0;ri<rows.length;ri++){
  const nDevs=rows[ri].items.filter(it=>termPoles(it.dev).some(t=>t==='N'));
  if(!nDevs.length) continue;
  const y=chN(ri);
  const xs=nDevs.map(it=>{const tp=termPoles(it.dev); return termX(it,tp.indexOf('N'),tp.length);});
  const keys=nDevs.map(it=>it.dev.id+':bot:'+termPoles(it.dev).indexOf('N'));
  seg([[Math.min(...xs),y],[Math.max(...xs),y]],WIREN,keys,true);
  for(const it of nDevs){
   const tp=termPoles(it.dev), cx=termX(it,tp.indexOf('N'),tp.length), key=it.dev.id+':bot:'+tp.indexOf('N');
   seg([[cx,itemTop(ri)+MH],[cx,y]],WIREN,[key],true);
  }
  wires.push({pts:[[PAD-10,y+3]],color:WIREN,keys:[],label:'N',y:y+3});
 }
 /* подсветка: кликнутая клемма + её парная (top↔bot того же прибора) */
 const hotKeys=new Set();
 const match=selTerm?new Set([selTerm,twinKey(selTerm)]):null;
 for(const x of wires){
  if(match&&x.keys.some(k=>match.has(k))) x.keys.forEach(k=>hotKeys.add(k));
 }
 let w='';
 for(const x of wires){
  if(x.label){ w+=`<text x="${PAD-10}" y="${x.y}" font-size="8" font-weight="700" fill="${x.color}" text-anchor="middle">N</text>`; continue; }
  const hot=match&&x.keys.some(k=>match.has(k));
  const cls=match?(hot?'w-hot':'w-dim'):(x.bus?' w-bus':'');
  const dAttr=`d="${ptsSvg(x.pts)}"`;
  if(x.bus){
   const dim=match&&!hot;
   w+=`<path class="wire${dim?' w-dim':''}" ${dAttr} fill="none" stroke="#ffffff" stroke-width="6.4" stroke-linejoin="round" stroke-linecap="round" opacity="${dim?0.1:0.5}"/>`;
   w+=`<path class="wire${cls}" data-t="${x.keys.join('|')}" ${dAttr} fill="none" stroke="${x.color}" stroke-width="${hot?5.4:3.6}" stroke-linejoin="round" stroke-linecap="round" opacity="${dim?0.12:hot?1:0.97}"/>`;
  }else{
   w+=`<path class="wire${cls}" data-t="${x.keys.join('|')}" ${dAttr} fill="none" stroke="${x.color}" stroke-width="${hot?3.2:1.7}" stroke-linejoin="round" opacity="${hot?0.98:match?0.12:0.92}"/>`;
  }
 }
 return {w,hotKeys};
}
/* --- перетаскивание модулей и трассировка клемм (pointer events) --- */
function bindShieldDnD(){
 const svg=document.querySelector('#shield svg');
 if(!svg) return;
 /* клик по клемме: подсветка проводов */
 svg.querySelectorAll('.term-hit').forEach(c=>{
  c.addEventListener('click',e=>{
   e.stopPropagation();
   const key=c.dataset.key;
   selTerm=(selTerm===key)?null:key;
   renderShield();
  });
 });
 /* клик по фону: сброс подсветки */
 svg.addEventListener('click',e=>{
  if(selTerm&&!(e.target.closest&&e.target.closest('.term-hit'))){ selTerm=null; renderShield(); }
 });
 svg.querySelectorAll('.mod').forEach(g=>{
  g.addEventListener('pointerdown',e=>{
   if(e.button) return;
   e.preventDefault();
   const dragId=g.dataset.id;
   let hover=null;
   const move=ev=>{
    const el=document.elementFromPoint(ev.clientX,ev.clientY);
    const gm=el&&el.closest?el.closest('.mod'):null;
    if(hover&&hover!==gm) hover.style.outline='';
    hover=gm;
    if(gm&&gm.dataset.id!==dragId) gm.style.outline='2px dashed #2f6fed';
   };
   const up=()=>{
    document.removeEventListener('pointermove',move);
    document.removeEventListener('pointerup',up);
    if(hover) hover.style.outline='';
    if(hover&&hover.dataset.id!==dragId){
     const arr=P.built.devices;
     const from=arr.findIndex(d=>d.id===dragId), to=arr.findIndex(d=>d.id===hover.dataset.id);
     if(from>=0&&to>=0&&from!==to){ arr.splice(to,0,arr.splice(from,1)[0]); renderShield(); save(); }
    }
    hover=null;
   };
   document.addEventListener('pointermove',move);
   document.addEventListener('pointerup',up);
  });
  g.addEventListener('click',()=>{ selDev=g.dataset.id; selTerm=null; renderShield(); renderProps(); });
 });
}
