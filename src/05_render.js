/* ===== Отрисовка схемы щита: пропорции, клеммы, автопрокладка проводов, трассировка ===== */
const MW=26, MH=124, CH=62, PAD=44;   /* PAD — левое поле: стояки шин и каналы */
const RAILH=34+MH+CH;                  /* высота ряда: подпись + модуль + каналы */
const BUSX={1:PAD-6,2:PAD-13,3:PAD-20}; /* стояки L1,L2,L3 — L1 ближе к модулям */
const NRX=17, PEX=10, LEFTLANE=3;       /* N, PE и резервный жёлоб в левом поле */
const PH_BADGE=['#e2543f','#f0b429','#2f8fd6'];
const PH_COLORS=PH_BADGE; /* алиас для панелей */
const WIREP=['#8b4a2b','#4a4a4a','#6b7b8c'];           /* L1 коричневый, L2 чёрный, L3 серый */
const WIREN='#2e6da4';                                  /* N синий */
const WIREE='#7aa428';                                  /* PE жёлто-зелёный */
const KND={in:'Вводной автомат',rin:'Автомат резерва',rp:'Реверсивный переключатель',rn:'Реле напряжения',km:'Контактор',spd:'УЗИП',pp:'УЗО 300 мА',rcd:'УЗО',rcbo:'Дифавтомат',mcb:'Автомат',cross:'Кросс-модуль'};
let selTerm=null; /* ключ подсвеченной клеммы: devId:side:idx */

function termPoles(d){
 if(d.kind==='cross') return [];
 const ph=devPoleName(d)||'?';
 const map={1:[ph],2:[ph,'N'],3:['L1','L2','L3'],4:['L1','L2','L3','N']};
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
 if(d.ph!=null&&d.ph!==''){
  const phase=Number(d.ph);
  return Number.isInteger(phase)&&phase>=0&&phase<=2?'L'+(phase+1):null;
 }
 // В трёхфазном щите неизвестную фазу нельзя молча рисовать как L1.
 // Однофазный щит сохраняет прежнее поведение по умолчанию.
 return typeof P!=='undefined'&&P.phases===3?null:'L1';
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
   /* Дети принадлежат УЗО независимо от порядка в массиве:
      drag-and-drop может переставить запись ребёнка перед родителем. */
   for(const k of devs){
    if(k.parent===d.id){ unit.push(k); consumed.add(k.id); }
   }
   units.push(unit);
  } else if(d.parent&&devs.some(x=>x.id===d.parent&&x.kind==='rcd')){
   /* Не размещаем ребёнка отдельно, даже если он оказался раньше родителя. */
   consumed.add(d.id);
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
 return d.catalogName||d.label||KND[d.kind]||'';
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
  s+=`<text x="${PAD}" y="${top-64}" font-size="11" fill="#66758a">Ряд ${ri+1} — занято ${row.used} из ${P.rowW} модулей (${Math.round(row.used*17.5)} мм)</text>`;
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
 let s=`<g class="mod${d.intro?' intro':''}" data-id="${d.id}" data-x="${it.x}" data-y="${y}" data-w="${it.w}">`;
 s+=`<rect x="${x}" y="${y}" width="${w}" height="${MH}" rx="3" fill="${fill}" stroke="${stroke}" stroke-width="${selDev===d.id?2.4:1.3}"/>`;
 const svgEntry=d.svgPath&&window.SB_SVG_CATALOG&&window.SB_SVG_CATALOG.find(v=>v.path===d.svgPath);
 const archPath=!svgEntry&&typeof svgArchetypeFor==='function'?svgArchetypeFor(d):'';
 const svgHref=svgEntry?svgEntry.path:archPath;
 if(svgHref){
  s+=`<image href="${escSvg(svgHref)}" x="${x+2}" y="${y+7}" width="${Math.max(1,w-4)}" height="${MH-14}" preserveAspectRatio="xMidYMid meet"/>`;
 }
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
 if(t1){
  if(svgHref){
   // Чертёж не должен скрывать фактический номинал аппарата.
   const bw=Math.max(18,Math.min(w-4,38));
   s+=`<rect x="${x+w/2-bw/2}" y="${y+MH-27}" width="${bw}" height="12" rx="2" fill="#fff" opacity="0.9"/>`;
   s+=`<text x="${x+w/2}" y="${y+MH-18}" font-size="7.5" font-weight="700" text-anchor="middle" fill="#1d2733">${t1}</text>`;
  }else s+=`<text x="${x+w/2}" y="${y+(n?24:16)}" font-size="11" font-weight="700" text-anchor="middle" fill="#1d2733">${t1}</text>`;
 }
 if(t2&&!svgHref) s+=`<text x="${x+w/2}" y="${y+(n?34:26)}" font-size="8" text-anchor="middle" fill="#66758a">${t2}</text>`;
 if(d.ph!=null&&d.ph!==''&&d.kind!=='cross'){
  const by=y+(n?40:32);
  s+=`<rect x="${x+w-11}" y="${by}" width="8" height="8" rx="2" fill="${PH_BADGE[d.ph]}"/>`;
  s+=`<text x="${x+w-7}" y="${by+6.4}" font-size="6.5" font-weight="700" text-anchor="middle" fill="#fff">${d.ph===0?'L1':d.ph===1?'L2':'L3'}</text>`;
 }
 const lbl=modLabel(d);
 if(lbl&&!svgHref){
  const t=lbl.length>22?lbl.slice(0,21)+'…':lbl;
  s+=`<text transform="translate(${x+w/2+4},${y+MH-16}) rotate(-90)" font-size="8" fill="#43506b">${escSvg(t)}</text>`;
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
/*
 Геометрия каналов (координаты в px):
 - левое поле PAD=44: стояки шин справа налево — L1 (PAD-6), L2 (PAD-13),
   L3 (PAD-20), N (NRX), PE (PEX); резервный жёлоб LEFTLANE=3 — в него уходят
   вертикали к первой колонке, чтобы не проходить сквозь модули.
 - над каждым рядом: фидерные линии фаз feedY(ri,pi)=top-24-8*pi (L1 выше всех).
 - под каждым рядом: стволы гребёнок trunkY(ri,pi)=bottom+8+10*pi (ствол L1
   самый верхний), N-шина chN0(ri)=bottom+36, PE-шина chPE(ri)=bottom+46.
 - межмодульный жёлоб: gutterX(it)=PAD+it.x*MW-1.5 (для x=0 — LEFTLANE).
 Порядок прокладки важен: сначала шлейф вводной части, затем питающие шины,
 затем гребёнки, затем N и PE. X-пересечения рисуются дугой-«прыжком» у более
 позднего сегмента (радиус HOPR=3.4); если вертикали негде прыгнуть (узкий
 жёлоб — прыжок попал бы в модуль), прыгает горизонтальная линия от ближайшего
 края модулей. Ключи: devId:top|bot:idx — реальная клемма; B:BUS:L1/L2/L3/N/PE
 — псевдоключ всей шины (подсветка шины целиком). PE-клеммы аппаратов
 не моделируются: отдельные ветви PE идут от общей шины к маркерам отходящих
 линий и не проходят через автоматы/УЗО. Маркеры не доказывают непрерывность
 кабеля до нагрузки, сечение или качество защитного соединения.
*/
function buildWires(rows,items,itemTop){
 const wires=[];
 const seg=(pts,color,keys,bus)=>wires.push({pts,color,keys:keys||[],bus:!!bus});
 const devs=P.built.devices;
 const intro=devs.filter(d=>d.intro);
 const feedIntro=intro.filter(d=>termPoles(d).length);
 const lastIntro=feedIntro.length?items[feedIntro[feedIntro.length-1].id]:null;
 const nPh=(P.phases===1)?1:3;
 const feedY=(ri,pi)=>itemTop(ri)-24-8*pi;
 const trunkY=(ri,pi)=>itemTop(ri)+MH+8+10*pi;
 const chN0=ri=>itemTop(ri)+MH+36;
 const chPE=ri=>itemTop(ri)+MH+46;
 const gutterX=it=>it.x>0?PAD+it.x*MW-1.5:LEFTLANE;
 const poleOf=pi=>'L'+(pi+1);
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
    const gapX=x2>x1?gutterX(B):gutterX(A);
    seg([[x1,y1],[x1,y1+7],[gapX,y1+7],[gapX,y2-9],[x2,y2-9],[x2,y2]],col,keys);
   }
  }
 }
 /* 2) питающие шины: стояк на каждую фазу от последнего intro с этим полюсом,
       затем фидерные линии над рядами и отводы к головным приборам */
 if(lastIntro){
  const deepRi=rows.length-1;
  for(let pi=0;pi<nPh;pi++){
   const pt=poleOf(pi);
   let tap=null;
   for(const d of feedIntro){ if(poleIdx(d,pt)>=0) tap=d; }
   if(!tap) continue;
   const it=items[tap.id]; if(!it) continue;
   const tp=termPoles(tap);
   const tx=termX(it,poleIdx(tap,pt),tp.length), ty=itemTop(it.ri)+MH;
   const bx=BUSX[pi+1];
   seg([[tx,ty],[tx,ty+8],[bx,ty+8],[bx,feedY(deepRi,pi)]],WIREP[pi],['B:BUS:'+pt,tap.id+':bot:'+poleIdx(tap,pt)],true);
  }
  for(let ri=0;ri<rows.length;ri++){
   const groupDevs=rows[ri].items.filter(it=>!it.dev.intro&&!it.dev.parent);
   if(!groupDevs.length) continue;
   for(let pi=0;pi<nPh;pi++){
    const pt=poleOf(pi);
    const gi=groupDevs.filter(it=>poleIdx(it.dev,pt)>=0);
    if(!gi.length) continue;
    const y=feedY(ri,pi), bx=BUSX[pi+1];
    const xs=gi.map(it=>{const tp=termPoles(it.dev); return termX(it,poleIdx(it.dev,pt),tp.length);});
    const maxX=Math.max(...xs);
    const keys=['B:BUS:'+pt,...gi.map(it=>it.dev.id+':top:'+poleIdx(it.dev,pt))];
    seg([[bx,y],[maxX,y]],WIREP[pi],keys,true);
    for(let q=0;q<gi.length;q++){
     if(Math.abs(xs[q]-maxX)<1) continue;
     seg([[xs[q],y],[xs[q],itemTop(ri)]],WIREP[pi],[gi[q].dev.id+':top:'+poleIdx(gi[q].dev,pt),'B:BUS:'+pt],true);
    }
   }
  }
 }
 /* 3) гребёнки УЗО: ствол на каждую фазу группы, дети подключаются своей фазой */
 const byId={}; rows.forEach(row=>row.items.forEach(it=>byId[it.dev.id]=it));
 for(const d of devs){
  if(d.kind!=='rcd') continue;
  const r=byId[d.id];
  if(!r) continue;
  const kids=devs.filter(x=>x.parent===d.id).map(x=>byId[x.id]).filter(Boolean);
  if(!kids.length) continue;
  for(let pi=0;pi<nPh;pi++){
   const pt=poleOf(pi);
   const pIdx=poleIdx(d,pt);
   if(pIdx<0) continue;
   const ki=kids.filter(k=>poleIdx(k.dev,pt)>=0);
   if(!ki.length) continue;
   const x0=termX(r,pIdx,termPoles(d).length);
   const y0=itemTop(r.ri)+MH;
   const ty=trunkY(r.ri,pi);
   const col=WIREP[pi];
   if(ki.every(k=>k.ri===r.ri)){
    const xs=ki.map(k=>{const tp=termPoles(k.dev); return termX(k,poleIdx(k.dev,pt),tp.length);});
    const gutters=ki.map(k=>gutterX(k));
    const hL=Math.min(x0,...gutters), hR=Math.max(x0,...xs);
    const keys=[d.id+':bot:'+pIdx,...ki.map(k=>k.dev.id+':top:'+poleIdx(k.dev,pt))];
    seg([[x0,y0],[x0,ty]],col,keys,true);
    seg([[hL,ty],[hR,ty]],col,keys,true);
    for(let q=0;q<ki.length;q++){
     const k=ki[q], vx=gutters[q], xk=xs[q], kTop=itemTop(k.ri), vIdx=poleIdx(k.dev,pt);
     seg([[vx,ty],[vx,kTop-8],[xk,kTop-8],[xk,kTop]],col,[d.id+':bot:'+pIdx,k.dev.id+':top:'+vIdx],true);
    }
   }else{
    for(const k of ki){
     const tp=termPoles(k.dev), xk=termX(k,poleIdx(k.dev,pt),tp.length), yTop=itemTop(k.ri);
     const vx=gutterX(k), vIdx=poleIdx(k.dev,pt);
     const path=[[x0,y0],[x0,ty],[vx,ty]];
     for(let rr=r.ri;rr<k.ri;rr++) path.push([vx,chN0(rr)+2],[vx,trunkY(rr+1,pi)]);
     path.push([vx,yTop-8],[xk,yTop-8],[xk,yTop]);
     seg(path,col,[d.id+':bot:'+pIdx,k.dev.id+':top:'+vIdx],true);
    }
   }
  }
 }
 /* 4) Нейтраль: вход N до защитных аппаратов и отдельные выходные N-шины.
    Нельзя объединять N после разных УЗО/дифавтоматов: это обходит дифференциальную защиту. */
 const nIntro=intro.filter(d=>poleIdx(d,'N')>=0);
 const firstNIntro=nIntro.length?nIntro[0]:null;
 const lastNIntro=nIntro.length?nIntro[nIntro.length-1]:null;
 /* Вход N подаётся на верхнюю клемму первого аппарата с N-полюсом.
    Отдельный уровень трассы не позволяет замкнуть вход на выходную N-шину. */
 if(firstNIntro&&items[firstNIntro.id]){
  const first=items[firstNIntro.id], idx=poleIdx(firstNIntro,'N');
  const x=termX(first,idx,termPoles(firstNIntro).length);
  const y=feedY(first.ri,4);
  seg([[NRX,y],[x,y],[x,itemTop(first.ri)]],WIREN,
      ['B:BUS:N:SUPPLY',firstNIntro.id+':top:'+idx],true);
 }
 if(lastNIntro&&items[lastNIntro.id]){
  const it=items[lastNIntro.id], idx=poleIdx(lastNIntro,'N');
  const cx=termX(it,idx,termPoles(lastNIntro).length), cy=itemTop(it.ri)+MH;
  const ny=feedY(0,3), nx=NRX;
  seg([[cx,cy],[cx,cy+8],[nx,cy+8],[nx,ny]],WIREN,['B:BUS:N:IN',lastNIntro.id+':bot:'+idx],true);
  for(let ri=0;ri<rows.length;ri++){
   const heads=rows[ri].items.filter(x=>!x.dev.intro&&!x.dev.parent&&poleIdx(x.dev,'N')>=0);
   if(!heads.length) continue;
   const xs=heads.map(x=>termX(x,poleIdx(x.dev,'N'),termPoles(x.dev).length));
   const y=feedY(ri,3);
   seg([[nx,y],[Math.max(nx,...xs),y]],WIREN,['B:BUS:N:IN',...heads.map(x=>x.dev.id+':top:'+poleIdx(x.dev,'N'))],true);
   for(const h of heads){
    const hx=termX(h,poleIdx(h.dev,'N'),termPoles(h.dev).length);
    seg([[hx,y],[hx,itemTop(ri)]],WIREN,['B:BUS:N:IN',h.dev.id+':top:'+poleIdx(h.dev,'N')],true);
   }
  }
 }else{
  /* При вводном автомате 3P нейтраль не проходит через него:
     подаём N напрямую на входные клеммы головных УЗО/дифавтоматов. */
  const nx=NRX;
  for(let ri=0;ri<rows.length;ri++){
   const heads=rows[ri].items.filter(x=>!x.dev.intro&&!x.dev.parent&&poleIdx(x.dev,'N')>=0);
   if(!heads.length) continue;
   const xs=heads.map(x=>termX(x,poleIdx(x.dev,'N'),termPoles(x.dev).length));
   const y=feedY(ri,3);
   const keys=['B:BUS:N:IN',...heads.map(x=>x.dev.id+':top:'+poleIdx(x.dev,'N'))];
   seg([[nx,y],[Math.max(nx,...xs),y]],WIREN,keys,true);
   for(const h of heads){
    const hx=termX(h,poleIdx(h.dev,'N'),termPoles(h.dev).length);
    seg([[hx,y],[hx,itemTop(ri)]],WIREN,['B:BUS:N:IN',h.dev.id+':top:'+poleIdx(h.dev,'N')],true);
   }
  }
 }
 /* Выходная нейтраль каждой группы УЗО остаётся изолированной от входной N-шины
    и от выходов других УЗО. Горизонтальный участок — условное обозначение N-шины группы. */
 const nLabels=[];
 const addNeutralEndpoint=(lineId,x,y,keys)=>{
  if(!lineId) return;
  wires.push({pts:[[x,y],[x,y+8]],color:WIREN,
    keys:keys.concat(['LINE:N:'+lineId]),bus:false,endpoint:true});
 };
 for(const d of devs){
  if(d.kind==='rcd'){
   const r=byId[d.id];
   if(!r) continue;
   const nIdx=poleIdx(d,'N');
   if(nIdx<0) continue;
   const kids=devs.filter(x=>x.parent===d.id).map(x=>byId[x.id]).filter(Boolean);
   if(!kids.length) continue;
   const y=chN0(r.ri), x0=termX(r,nIdx,termPoles(d).length);
   const busKey='B:BUS:N:OUT:'+d.id;
   const sameRow=kids.filter(k=>k.ri===r.ri);
   const sameXs=sameRow.map(k=>PAD+k.x*MW+k.w*MW/2);
   const sameRight=Math.max(x0,...sameXs);
   seg([[x0,itemTop(r.ri)+MH],[x0,y],[sameRight,y]],WIREN,[d.id+':bot:'+nIdx,busKey],true);
   if(sameXs.length) nLabels.push({x:(Math.min(x0,...sameXs)+sameRight)/2,y:y-5});
   /* Если группа не помещается в один ряд, продолжаем её собственную N-шину
      через межрядный жёлоб. Не подключаем её к входной N или соседним группам. */
   const otherRows=[...new Set(kids.filter(k=>k.ri!==r.ri).map(k=>k.ri))].sort((a,b)=>a-b);
   for(const ri of otherRows){
    const rowKids=kids.filter(k=>k.ri===ri);
    const xs=rowKids.map(k=>PAD+k.x*MW+k.w*MW/2);
    const vx=gutterX(rowKids[0]);
    const targetY=chN0(ri), targetX=Math.max(vx,...xs);
    const path=[[x0,y],[vx,y]];
    for(let rr=r.ri;rr<ri;rr++) path.push([vx,chN0(rr)+2],[vx,chN0(rr+1)]);
    path.push([vx,targetY],[targetX,targetY]);
    seg(path,WIREN,[d.id+':bot:'+nIdx,busKey],true);
    nLabels.push({x:(Math.min(vx,...xs)+targetX)/2,y:targetY-5});
   }
   // Нейтральная сторона нагрузки: для 1P автомата N идёт с шины прямо
   // в отходящий кабель; для 2P/4P проходит через N-полюс автомата.
   kids.forEach(k=>{
    const child=k.dev;
    if(!child.lineId) return;
    const childN=poleIdx(child,'N');
    if(childN>=0){
     const xN=termX(k,childN,termPoles(child).length);
     const top=itemTop(k.ri), bottom=top+MH, vx=gutterX(k);
     seg([[vx,chN0(k.ri)],[vx,top-8],[xN,top-8],[xN,top]],
       WIREN,[busKey,child.id+':top:'+childN],true);
     addNeutralEndpoint(child.lineId,xN,bottom,[busKey,child.id+':bot:'+childN]);
    }else{
     const line=(P.lines||[]).find(l=>l.id===child.lineId);
     if(!line||line.threePhase===true) return;
     const x=PAD+(k.x+k.w/2)*MW;
     addNeutralEndpoint(child.lineId,x,chN0(k.ri),[busKey]);
    }
   });
  }else if(d.kind==='rcbo'){
   const it=byId[d.id], nIdx=poleIdx(d,'N');
   if(!it||nIdx<0) continue;
   const x=termX(it,nIdx,termPoles(d).length), y=chN0(it.ri);
   const busKey='B:BUS:N:OUT:'+d.id;
   seg([[x,itemTop(it.ri)+MH],[x,y],[x+Math.max(12,it.w*MW/2),y]],WIREN,[d.id+':bot:'+nIdx,busKey],true);
   nLabels.push({x:x+Math.max(12,it.w*MW/4),y:y-5});
   if(d.lineId){
    const markerX=PAD+(it.x+it.w/2)*MW;
    addNeutralEndpoint(d.lineId,markerX,y,[busKey]);
   }
  }
 }
 for(const p of nLabels) wires.push({pts:[],color:WIREN,keys:[],label:'N',x:p.x,y:p.y});
 /* 5) Общая PE-шина и отдельные отходящие PE-ветви.
    PE идёт напрямую к кабелю линии, не через рабочие полюса аппарата.
    Конец ветви — условный маркер отходящего кабеля, а не клемма автомата. */
 const wEnd=Math.max(PEX+20,P.rowW*MW+PAD);
 for(let ri=0;ri<rows.length;ri++) seg([[PEX,chPE(ri)],[wEnd,chPE(ri)]],WIREE,['B:BUS:PE'],true);
 if(rows.length>1) seg([[PEX,chPE(0)],[PEX,chPE(rows.length-1)]],WIREE,['B:BUS:PE'],true);
 const peLineIds=new Set();
 for(const d of devs){
  if((d.kind!=='mcb'&&d.kind!=='rcbo')||!d.lineId||peLineIds.has(d.lineId)) continue;
  const it=byId[d.id];
  if(!it) continue;
  peLineIds.add(d.lineId);
  const x=PAD+(it.x+it.w)*MW-5, y=chPE(it.ri);
  wires.push({pts:[[x,y],[x,y+8]],color:WIREE,
    keys:['B:BUS:PE','LINE:PE:'+d.lineId],bus:false,endpoint:true});
 }
 wires.push({pts:[],color:WIREE,keys:[],label:'PE',x:P.rowW*MW+PAD*2-30,y:chPE(0)-6});
 /* 6) дуги-прыжки на X-пересечениях: прыгает более поздний сегмент */
 const HOPR=3.4, K=HOPR*4/3;
 const pieces=[];
 wires.forEach((x,wi)=>{
  x._pieces=[];
  for(let i=0;i<x.pts.length-1;i++){ const pc={pts:[x.pts[i],x.pts[i+1]],ord:pieces.length}; x._pieces.push(pc); pieces.push(pc); }
 });
 const modBands=rows.map((row,ri)=>({x0:PAD,x1:PAD+P.rowW*MW,y0:itemTop(ri),y1:itemTop(ri)+MH}));
 const hPieces=pieces.filter(p=>Math.abs(p.pts[0][1]-p.pts[1][1])<0.01);
 const vPieces=pieces.filter(p=>Math.abs(p.pts[0][0]-p.pts[1][0])<0.01);
 const hopMap=new Map();
 const addHop=(piece,c,sg)=>{ if(!hopMap.has(piece)) hopMap.set(piece,[]); hopMap.get(piece).push({c,sg}); };
 for(const v of vPieces){
  const vx=v.pts[0][0];
  for(const h of hPieces){
   const hy=h.pts[0][1];
   const loX=Math.min(h.pts[0][0],h.pts[1][0]), hiX=Math.max(h.pts[0][0],h.pts[1][0]);
   if(!(vx>loX+1&&vx<hiX-1)) continue;
   const loY=Math.min(v.pts[0][1],v.pts[1][1]), hiY=Math.max(v.pts[0][1],v.pts[1][1]);
   if(!(hy>loY+1&&hy<hiY-1)) continue;
   const latVert=Math.abs(v.pts[0][0]-v.pts[1][0])<0.01&&v.ord>h.ord;
   const later=latVert?v:h;
   let done=false;
   if(latVert){
    for(const sg of [1,-1]){
     const xa=vx+sg*HOPR;
     if(!modBands.some(b=>xa>b.x0-0.4&&xa<b.x1+0.4&&hy>b.y0&&hy<b.y1)){ addHop(later,hy,sg); done=true; break; }
    }
   }
   if(!done){
    /* прыжок горизонтальной линии в точке пересечения: от ближайшего края модулей */
    let nearest=0,bd=1e9;
    for(let ri=0;ri<rows.length;ri++){ const dist=Math.abs(hy-(itemTop(ri)+MH/2)); if(dist<bd){bd=dist;nearest=ri;} }
    const sg=hy<itemTop(nearest)+MH/2?-1:1;
    const ya=hy+sg*HOPR;
    const blockedByMod=modBands.some(b=>vx>b.x0-0.4&&vx<b.x1+0.4&&ya>b.y0&&ya<b.y1);
    const blockedByLine=hPieces.some(p=>p!==h&&Math.abs(p.pts[0][1]-ya)<=HOPR+0.5&&vx>Math.min(p.pts[0][0],p.pts[1][0])-HOPR&&vx<Math.max(p.pts[0][0],p.pts[1][0])+HOPR);
    if(!blockedByMod&&!blockedByLine) addHop(h,vx,sg);
   }
  }
 }
 /* сборка path: прямые участки + дуги вместо прямых в местах прыжков */
 const piecePath=(pc,hs)=>{
  const a=pc.pts[0], b=pc.pts[1];
  const vert=Math.abs(a[0]-b[0])<0.01;
  const dir=vert?(b[1]>=a[1]?1:-1):(b[0]>=a[0]?1:-1);
  const fixed=vert?a[0]:a[1];
  const start=vert?a[1]:a[0], end=vert?b[1]:b[0];
  const lo=Math.min(start,end), hi=Math.max(start,end);
  let d='M '+a[0].toFixed(1)+' '+a[1].toFixed(1);
  const list=hs.slice().sort((x,y)=>dir>0?x.c-y.c:y.c-x.c);
  let last=-1e9;
  for(const h of list){
   if(Math.abs(h.c-last)<=2*HOPR+1) continue;  /* слишком близко — рисуем прямо */
   if(h.c-lo<=HOPR+0.8||hi-h.c<=HOPR+0.8) continue;
   last=h.c;
   const s0=h.c-HOPR*dir, s1=h.c+HOPR*dir;
   if(vert){
    d+=' L '+fixed.toFixed(1)+' '+s0.toFixed(1);
    d+=' C '+(fixed+h.sg*K).toFixed(1)+' '+s0.toFixed(1)+' '+(fixed+h.sg*K).toFixed(1)+' '+s1.toFixed(1)+' '+fixed.toFixed(1)+' '+s1.toFixed(1);
   }else{
    d+=' L '+s0.toFixed(1)+' '+fixed.toFixed(1);
    d+=' C '+s0.toFixed(1)+' '+(fixed+h.sg*K).toFixed(1)+' '+s1.toFixed(1)+' '+(fixed+h.sg*K).toFixed(1)+' '+s1.toFixed(1)+' '+fixed.toFixed(1);
   }
  }
  if(vert) d+=' L '+fixed.toFixed(1)+' '+b[1].toFixed(1);
  else d+=' L '+b[0].toFixed(1)+' '+fixed.toFixed(1);
  return d;
 };
 /* подсветка: кликнутая клемма + её парная (top↔bot того же прибора) */
 const hotKeys=new Set();
 const match=selTerm?new Set([selTerm,twinKey(selTerm)]):null;
 for(const x of wires){
  if(match&&x.keys.some(k=>match.has(k))) x.keys.forEach(k=>hotKeys.add(k));
 }
 let w='';
 for(const x of wires){
  if(x.label){ w+=`<text x="${x.x}" y="${x.y}" font-size="8" font-weight="700" fill="${x.color}" text-anchor="middle">${x.label}</text>`; continue; }
  const hot=match&&x.keys.some(k=>match.has(k));
  const cls=match?(hot?'w-hot':'w-dim'):(x.bus?' w-bus':'');
  const dAttr=`d="${x._pieces.map(pc=>piecePath(pc,hopMap.get(pc)||[])).join(' ')}"`;
  if(x.bus){
   const dim=match&&!hot;
   w+=`<path class="wire wire-halo${dim?' w-dim':''}" ${dAttr} fill="none" stroke="#ffffff" stroke-width="8" stroke-linejoin="round" stroke-linecap="round" opacity="${dim?0.08:0.8}"/>`;
   w+=`<path class="wire wire-bus-core${cls}" data-t="${x.keys.join('|')}" ${dAttr} fill="none" stroke="${x.color}" stroke-width="${hot?5.8:4.2}" stroke-linejoin="round" stroke-linecap="round" opacity="${dim?0.12:hot?1:0.97}"/>`;
   if(!dim) w+=`<path class="wire wire-shine" ${dAttr} fill="none" stroke="#ffffff" stroke-width="0.9" stroke-linejoin="round" stroke-linecap="round" opacity="0.34"/>`;
  }else{
   const dim=match&&!hot;
   w+=`<path class="wire wire-halo${dim?' w-dim':''}" ${dAttr} fill="none" stroke="#ffffff" stroke-width="3.8" stroke-linejoin="round" stroke-linecap="round" opacity="${dim?0.04:0.78}"/>`;
   w+=`<path class="wire${cls}" data-t="${x.keys.join('|')}" ${dAttr} fill="none" stroke="${x.color}" stroke-width="${hot?3.1:2}" stroke-linejoin="round" stroke-linecap="round" opacity="${dim?0.1:hot?1:0.96}"/>`;
  }
  if(x.endpoint&&x.pts.length){
   const end=x.pts[x.pts.length-1];
   w+=`<circle cx="${end[0].toFixed(1)}" cy="${end[1].toFixed(1)}" r="2.7" fill="${x.color}" stroke="#ffffff" stroke-width="1"/>`;
  }
 }
 return {w,hotKeys,wires};
}

/* Структурная проверка построенного графа проводов. Ключи клемм и шин —
   идентификаторы электрических связей; одно лишь пересечение координат
   сегментов контактом не считается. */
function validateWireTopology(rowsOverride,wiresOverride){
 if(!P.built||!Array.isArray(P.built.devices)) return [];
 const devs=P.built.devices, errors=[];
 let rows=rowsOverride;
 if(!rows){ rows=railLayout(); rows.forEach((row,ri)=>row.items.forEach(it=>{it.ri=ri;})); }
 const items={};
 rows.forEach((row,ri)=>row.items.forEach(it=>{it.ri=ri;items[it.dev.id]=it;}));
 const wires=wiresOverride||buildWires(rows,items,ri=>PAD+ri*RAILH+34).wires;
 const lineByIdLocal=new Map((Array.isArray(P.lines)?P.lines:[]).map(line=>[line.id,line]));
 const busPrefix='B:BUS:N:OUT:';
 const nBusKeys=wire=>(wire.keys||[]).filter(key=>key.indexOf(busPrefix)===0);
 const terminalKeys=wire=>(wire.keys||[]).filter(key=>/:(top|bot):\d+$/.test(key));
 const lineDevices=devs.filter(d=>(d.kind==='mcb'||d.kind==='rcbo')&&d.lineId);
 const lineIds=[...new Set(lineDevices.map(d=>d.lineId))];
 if(wires.some(w=>nBusKeys(w).length>1))
  errors.push('На схеме обнаружено соединение, одновременно принадлежащее нескольким выходным N-шинам УЗО/дифавтоматов.');
 for(const lineId of lineIds){
  const devices=lineDevices.filter(d=>d.lineId===lineId);
  const line=lineByIdLocal.get(lineId);
  const threePhase=!!(line&&line.threePhase===true)||devices.every(d=>Number(d.pole)>=3);
  const nEndpoints=wires.filter(w=>w.endpoint&&(w.keys||[]).includes('LINE:N:'+lineId));
  const peEndpoints=wires.filter(w=>w.endpoint&&(w.keys||[]).includes('LINE:PE:'+lineId));
  if(threePhase){
   if(nEndpoints.length) errors.push('Линия «'+lineId+'»: для трёхфазной линии без нейтрали построена лишняя N-ветвь.');
  }else if(nEndpoints.length!==1){
   errors.push('Линия «'+lineId+'»: ожидалась одна выходная N-ветвь, найдено '+nEndpoints.length+'.');
  }else{
   const endpoint=nEndpoints[0], owners=nBusKeys(endpoint);
   if(owners.length!==1) errors.push('Линия «'+lineId+'»: выходная N-ветвь должна принадлежать ровно одной выходной N-шине.');
   const device=devices.length===1?devices[0]:null;
   const expectedBus=device?(device.kind==='rcbo'?busPrefix+device.id:(device.parent?busPrefix+device.parent:null)):null;
   if(expectedBus&&owners.length===1&&owners[0]!==expectedBus)
    errors.push('Линия «'+lineId+'»: N-ветвь подключена не к выходной шине своего УЗО/дифавтомата.');
   if(device&&device.kind==='mcb'&&Number(device.pole)>=2){
    const nIdx=poleIdx(device,'N'), lower=device.id+':bot:'+nIdx, upper=device.id+':top:'+nIdx;
    if(nIdx<0||!(endpoint.keys||[]).includes(lower))
     errors.push('Линия «'+lineId+'»: выход N должен сниматься с нижней N-клеммы группового автомата.');
    if(expectedBus&&!wires.some(w=>(w.keys||[]).includes(expectedBus)&&(w.keys||[]).includes(upper)))
     errors.push('Линия «'+lineId+'»: верхняя N-клемма автомата не подключена к выходной шине своего УЗО.');
   }else if(device&&device.kind==='rcbo'){
    const nIdx=poleIdx(device,'N'), lower=device.id+':bot:'+nIdx, upper=device.id+':top:'+nIdx;
    if(nIdx<0||!wires.some(w=>(w.keys||[]).includes(expectedBus)&&(w.keys||[]).includes(lower)))
     errors.push('Линия «'+lineId+'»: выход N дифавтомата не связан с его нижней N-клеммой.');
    if(nIdx<0||!wires.some(w=>(w.keys||[]).includes('B:BUS:N:IN')&&(w.keys||[]).includes(upper)))
     errors.push('Линия «'+lineId+'»: вход N дифавтомата не связан с входной N-шиной.');
   }else if(device&&device.kind==='mcb'&&Number(device.pole)===1&&terminalKeys(endpoint).length){
    errors.push('Линия «'+lineId+'»: у 1P автомата нейтраль должна идти с выходной N-шины напрямую, без фиктивной N-клеммы аппарата.');
   }
  }
  if(peEndpoints.length!==1) errors.push('Линия «'+lineId+'»: ожидалась одна отдельная PE-ветвь, найдено '+peEndpoints.length+'.');
  else{
   const pe=peEndpoints[0];
   if(!(pe.keys||[]).includes('B:BUS:PE')) errors.push('Линия «'+lineId+'»: PE-ветвь не связана с общей PE-шиной.');
   if(terminalKeys(pe).length) errors.push('Линия «'+lineId+'»: PE-ветвь ошибочно проведена через клемму рабочего полюса аппарата.');
  }
 }
 return [...new Set(errors)];
}

/* --- перетаскивание модулей и трассировка клемм (pointer events) --- */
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
   /* Клеммы выбираются касанием; pointerdown не должен запускать drag
      родительского аппарата и отменять синтетический click на телефоне. */
   if(e.target&&e.target.closest&&e.target.closest('.term-hit')) return;
   if(e.button||e.isPrimary===false) return;
   e.preventDefault();
   const pointerId=e.pointerId;
   const dragId=g.dataset.id;
   const startX=e.clientX, startY=e.clientY;
   let dragging=false, hover=null, ghost=null;
   const removePreview=()=>{
    if(ghost){ ghost.remove(); ghost=null; }
    if(hover) hover.style.outline='';
    hover=null;
   };
   const move=ev=>{
    if(pointerId!==undefined&&ev.pointerId!==pointerId) return;
    if(!dragging){
     const dx=ev.clientX-startX, dy=ev.clientY-startY;
     if(dx*dx+dy*dy<36) return;
     dragging=true;
    }
    const el=document.elementFromPoint?document.elementFromPoint(ev.clientX,ev.clientY):null;
    const gm=el&&el.closest?el.closest('.mod'):null;
    if(hover&&hover!==gm) hover.style.outline='';
    hover=gm&&gm.dataset.id!==dragId?gm:null;
    if(hover){
     hover.style.outline='2px dashed #2f6fed';
     /* Вертикальная метка показывает реальную точку вставки — перед целью.
        Координаты берём из самой отрисованной группы, а не из указателя. */
     if(!ghost){
      ghost=document.createElementNS('http://www.w3.org/2000/svg','rect');
      ghost.setAttribute('fill','#2f6fed');
      ghost.setAttribute('fill-opacity','0.9');
      ghost.setAttribute('pointer-events','none');
      svg.appendChild(ghost);
     }
     const x=Number(hover.dataset.x), y=Number(hover.dataset.y);
     ghost.setAttribute('x',String(PAD+x*MW-1.5));
     ghost.setAttribute('y',String(y));
     ghost.setAttribute('width','3');
     ghost.setAttribute('height',String(MH));
    }else if(ghost){
     ghost.remove();
     ghost=null;
    }
   };
   const cleanup=()=>{
    document.removeEventListener('pointermove',move);
    document.removeEventListener('pointerup',up);
    document.removeEventListener('pointercancel',cancel);
    removePreview();
   };
   const up=ev=>{
    if(pointerId!==undefined&&ev.pointerId!==pointerId) return;
    const target=hover;
    cleanup();
    if(target){
     const arr=P.built.devices;
     const from=arr.findIndex(d=>d.id===dragId), to=arr.findIndex(d=>d.id===target.dataset.id);
     if(from>=0&&to>=0&&from!==to){ arr.splice(to,0,arr.splice(from,1)[0]); renderShield(); save(); }
    }
   };
   const cancel=ev=>{
    if(pointerId!==undefined&&ev.pointerId!==pointerId) return;
    cleanup();
   };
   document.addEventListener('pointermove',move);
   document.addEventListener('pointerup',up);
   document.addEventListener('pointercancel',cancel);
  });
  g.addEventListener('click',()=>{ selDev=g.dataset.id; selTerm=null; renderShield(); renderProps(); });
 });
}
