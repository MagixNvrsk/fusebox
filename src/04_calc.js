/* ===== Расчёт автоматики (автосборка) ===== */
function lineCurrent(l){
 // Обычная конечная линия в бытовом щите однофазная, даже если ввод щита
 // трёхфазный: она подключена к одной фазе и N (230 В).
 // Трёхфазный потребитель должен быть явно помечен threePhase=true.
 const voltage=l.threePhase===true?Math.sqrt(3)*400:230;
 return l.w/(voltage*COSF);
}
function pickBreaker(i){ for(const b of BREAKERS){ if(b>=i) return b; } return null; }
function leakOf(l){ return 0.01*lineCurrent(l)+0.001*(l.len||0); } /* мА: ~10 мкА/А + 1 мкА/м */
function sumLeakOk(leak,ma){ return leak<=ma/3; }
/* Номинал группового УЗО проверяется по наибольшему току одной фазы.
   Трёхполюсный автомат проводит свой номинальный ток по каждой фазе,
   а не складывает его трижды в общий ток УЗО. */
function groupPhaseCurrents(lines,phases){
 const currents=[0,0,0];
 for(const x of lines){
  if(x.l?x.l.threePhase===true:x.pole>=3){
   currents[0]+=x.b??x.inA??0;
   currents[1]+=x.b??x.inA??0;
   currents[2]+=x.b??x.inA??0;
  }else{
   const ph=phases===1?0:clampPhase(x.phase??x.ph??x.l?.phase??0);
   currents[ph]+=x.b??x.inA??0;
  }
 }
 return phases===1?currents[0]:Math.max(...currents);
}

function assemble(){
 const errs=[],warns=[];
 const devs=[]; const add=d=>(d.id=nid(),devs.push(d),d);
 const cap=P.rowW*P.rows;
 /* --- вводная часть --- */
 const totW=P.lines.reduce((s,l)=>s+l.w,0);
 const iIn=P.phases==1? P.kW*1000/230 : P.kW*1000/(Math.sqrt(3)*400);
 const inA=pickBreaker(iIn)||100;
 if(iIn>100) errs.push('Выделенная мощность превышает возможности модульной аппаратуры — распределите нагрузку.');
 add({kind:'in',pole:P.phases==1?2:parseInt(P.inPoles),inA,label:'Вводной автомат',intro:1});
 /* --- резервные источники: автомат резерва + переключатель --- */
 for(const src of (P.sources||[])){
  const all=src.scope==='all'||P.phases==1;
  const iS=P.phases==1||!all? src.kW*1000/230 : src.kW*1000/(Math.sqrt(3)*400);
  const srcA=pickBreaker(iS)||100;
  if(iS>100) errs.push(`Источник «${src.name}»: расчётный ток ${iS.toFixed(1)} А превышает максимальный номинал ряда автоматов 100 А — требуется отдельный расчёт и аппарат соответствующего номинала.`);
  const pole=all?(P.phases==1?2:parseInt(P.inPoles)):2;
  const ph=all?null:(clampPhase(src.scope));
  add({kind:'rin',pole,inA:srcA,ph,label:'Автомат резерва: '+src.name,intro:1});
  if(src.sw==='manual') add({kind:'rp',pole,ph,srcName:src.name,label:'РП: '+src.name,intro:1});
  else add({kind:'km',pole,ph,srcName:src.name,label:'АВР: '+src.name,intro:1});
 }
 if(P.rn){ if(P.phases==1) add({kind:'rn',pole:2,intro:1});
  else if(P.rn==1) add({kind:'rn',pole:4,intro:1});
  else [0,1,2].forEach(ph=>add({kind:'rn',pole:2,intro:1,ph})); }
 if(P.spd) add({kind:'spd',pole:P.phases==1?2:4,intro:1});
 if(P.pp){ const ppA=pickBreaker(iIn)||100; add({kind:'pp',pole:P.phases==1?2:4,inA:ppA,ma:300,label:'Противопожарное УЗО 300 мА (S)',intro:1}); }
 if(P.kmSize>0) add({kind:'cross',intro:1});
 /* --- расчёт линий --- */
 const calcLines=P.lines.map(l=>{
  const I=lineCurrent(l);
  let b=pickBreaker(I);
  const maxB=CABLE_AMP[l.c]||16;
  if(b==null){ errs.push(`«${l.name}»: мощность ${l.w} Вт превышает максимальный номинал — разделите линию на две.`); b=63; }
  else if(b>maxB){ errs.push(`«${l.name}»: для кабеля ${l.c} мм² автомат ${b} А недопустим — увеличьте сечение кабеля.`); b=maxB; }
  return {l,I,b,maxB,leak:leakOf(l)};
 });
 /* --- распределение по фазам (auto) --- */
 if(P.phases==3){
  const auto=calcLines.filter(x=>!x.l.threePhase&&(x.l.phase==='auto'||x.l.phase==null)).sort((a,b)=>b.l.w-a.l.w);
  const load=[0,0,0];
  calcLines.filter(x=>x.l.threePhase).forEach(x=>{load[0]+=x.l.w/3;load[1]+=x.l.w/3;load[2]+=x.l.w/3;});
  for(const x of auto){ const f=load.indexOf(Math.min(...load)); x.phase=f; load[f]+=x.l.w; }
  calcLines.forEach(x=>{ if(x.l.threePhase)x.phase=null; else if(x.l.phase!=='auto'&&x.l.phase!=null) x.phase=clampPhase(x.l.phase); });
 }
 /* --- группировка линий под УЗО --- */
 const groups=[]; const used=new Set();
 const sorted=[...calcLines].sort((a,b)=>(b.l.rcd-a.l.rcd)||(b.I-a.I));
 for(const x of sorted){
  if(used.has(x.l.id)) continue;
  used.add(x.l.id);
  const grp={ma:x.l.rcd,lines:[x]};
  for(const y of sorted){
   if(used.has(y.l.id)||y.l.rcd!==grp.ma) continue;
   const candidateLines=[...grp.lines,y];
   const newSum=groupPhaseCurrents(candidateLines,P.phases);
   const newLeak=grp.lines.reduce((s,g2)=>s+g2.leak,0)+y.leak;
   const rcdPick=RCD_ROW.find(r=>r>=newSum&&r<=(grp.ma===10?63:100));
   if(rcdPick&&sumLeakOk(newLeak,grp.ma)){ grp.lines.push(y); used.add(y.l.id); }
  }
  groups.push(grp);
 }
 /* --- создание устройств --- */
 const pole=P.phases==1?2:4;
 for(const g of groups){
  const sumIn=groupPhaseCurrents(g.lines,P.phases);
  const sumLeak=g.lines.reduce((s,x)=>s+x.leak,0);
  const rcdA=RCD_ROW.find(r=>r>=sumIn&&r<=(g.ma===10?63:100))||63;
  if(g.lines.length===1&&!g.lines[0].l.threePhase){
   const x=g.lines[0];
   add({kind:'rcbo',pole:P.phases==1?2:2,inA:x.b,ma:g.ma,lineId:x.l.id,ph:P.phases==3?x.phase:null});
   if(sumLeak>g.ma/3) warns.push(`«${x.l.name}»: расчётная утечка ${sumLeak.toFixed(2)} мА близка к порогу УЗО ${g.ma} мА.`);
  }else{
   const rcd=add({kind:'rcd',pole,inA:rcdA,ma:g.ma});
   if(sumLeak>g.ma/3) warns.push(`УЗО ${rcdA} А / ${g.ma} мА: суммарная утечка линий ${sumLeak.toFixed(2)} мА превышает треть номинала — разнесите линии по разным УЗО.`);
   for(const x of g.lines) add({kind:'mcb',pole:x.l.threePhase?3:1,inA:x.b,lineId:x.l.id,parent:rcd.id,ph:(!x.l.threePhase&&P.phases==3)?x.phase:null});
  }
 }
 /* --- упаковка по рейкам --- */
 const ordered=devs.slice();
 let m=0; for(const d of ordered) m+=devW(d);
 P.built={devices:ordered,used:m,cap};
 if(m>cap) errs.push(`Занято ${m} модулей из ${cap} — увеличьте число рядов или ширину щита.`);
 else if(m>cap*0.9) warns.push(`Занято ${m} из ${cap} модулей (${Math.round(m/cap*100)}%) — осталось мало запаса.`);
 if(totW>P.kW*1500) warns.push(`Суммарная установленная мощность ${(totW/1000).toFixed(1)} кВт заметно превышает выделенные ${P.kW} кВт — при одновременной работе всех потребителей возможен перегруз ввода.`);
 return {devs:ordered,errs,warns};
}
function clampPhase(p){ p=parseInt(p); return [0,1,2].includes(p)?p:0; }
function devW(d){
 if(d.catalogWidth!=null&&Number.isFinite(Number(d.catalogWidth))&&Number(d.catalogWidth)>0)
  return Number(d.catalogWidth);
 switch(d.kind){
  case 'mcb': return d.pole||1;
  case 'rcbo': case 'rcd': return d.pole>=3?4:2;
  case 'in': case 'rin': return d.pole||2;
  case 'rp': return d.pole>=3?4:2;
  case 'rn': return d.pole>=3?3:2;
  case 'km': return d.pole>=3?3:2;
  case 'spd': return d.pole>=3?4:2;
  case 'pp': return d.pole>=3?4:2;
  case 'cross': return KM_W[P.kmSize]||1;
 }
 return 1;
}

/* ===== Crosscheck ===== */
function crosscheck(){
 const out=[];
 if(!P.built){ out.push(['i','Щит ещё не собран — задайте линии и нажмите «Собрать щит автоматически».']); return out; }
 const c=P.built;
 out.push(['w','PE-шина показана только условно: защитные проводники отходящих линий не моделируются и не проверяются. Схема не является монтажной документацией; подключение PE необходимо отдельно спроектировать и проверить.']);
 if(c.used>c.cap) out.push(['e',`Ёмкость щита: занято ${c.used} из ${c.cap} модулей.`]);
 for(const l of P.lines){
  if(l.threePhase===true&&P.phases!==3) out.push(['e',`«${l.name}»: трёхфазную линию нельзя подключить к однофазному щиту.`]);
  const I=lineCurrent(l), b=pickBreaker(I);
  if(b){ const maxB=CABLE_AMP[l.c]||16;
   if(b>maxB) out.push(['e',`«${l.name}»: автомат ${b} А превышает допустимый ток кабеля ${l.c} мм² (${maxB} А).`]);
  } else out.push(['e',`«${l.name}»: ток ${I.toFixed(1)} А — нужен автомат больше 63 А, разделите линию.`]);
 }
 for(const d of c.devices){
  if(d.kind==='rcd'){
   const kids=c.devices.filter(x=>x.parent===d.id);
   const sumIn=groupPhaseCurrents(kids.map(x=>({pole:x.pole,inA:x.inA,ph:x.ph})),P.phases);
   if(sumIn>d.inA) out.push(['e',`УЗО ${d.inA} А: расчётная сумма номиналов на наиболее нагруженной фазе ${sumIn} А превышает номинал УЗО.`]);
   if(!kids.length) out.push(['w',`УЗО ${d.inA} А / ${d.ma} мА: к нему не подключён ни один автомат.`]);
    if(P.phases===3){
     if(d.pole!==4) out.push(['e',`УЗО ${d.inA} А / ${d.ma} мА: в трёхфазном щите групповое УЗО должно быть четырёхполюсным (4P).`]);
     for(const k of kids){
      if(k.kind!=='mcb') continue;
      const line=lineById(k.lineId);
      const three=line?line.threePhase===true:k.pole>=3;
      const expectedPole=three?3:1;
      const label=line?line.name:(k.lineId||k.id);
      if(k.pole!==expectedPole) out.push(['e',`«${label}»: для ${three?'трёхфазной':'однофазной'} линии под групповым УЗО нужен автомат ${expectedPole}P, сейчас ${k.pole}P.`]);
      if(three&&k.ph!=null&&k.ph!=='') out.push(['e',`«${label}»: трёхфазный автомат не должен быть закреплён за одной фазой — он занимает L1, L2 и L3.`]);
      if(!three&&(k.ph==null||k.ph===''||![0,1,2].includes(Number(k.ph)))) out.push(['e',`«${label}»: однофазному автомату под четырёхполюсным УЗО нужно назначить фазу L1, L2 или L3.`]);
     }
    }
  }
  if(d.kind==='rin'&&d.ph!=null) out.push(['i',`Резервный автомат ${d.inA} А питает только фазу L${d.ph+1} — при переключении на резерв остальные фазы останутся без питания.`]);
 }
 for(const r of P.rooms){ if(!P.lines.some(l=>l.room===r.id)) out.push(['i',`В помещении «${r.name}» нет ни одной линии.`]); }
 if(!P.lines.length) out.push(['i','Добавьте помещения и линии, затем соберите щит автоматически.']);
 return out;
}
