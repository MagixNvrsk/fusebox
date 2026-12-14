/* ===== Расчёт автоматики (автосборка) ===== */
function lineCurrent(l){
 // Обычная конечная линия в бытовом щите однофазная, даже если ввод щита
 // трёхфазный: она подключена к одной фазе и N (230 В).
 // Трёхфазный потребитель должен быть явно помечен threePhase=true.
 const voltage=l.threePhase===true?Math.sqrt(3)*400:230;
 return (Number(l.w)||0)/(voltage*COSF);
}
function pickBreaker(i){ for(const b of BREAKERS){ if(b>=i) return b; } return null; }
function leakOf(l){ return 0.01*lineCurrent(l)+0.001*(Number(l.len)||0); } /* мА: ~10 мкА/А + 1 мкА/м */
function sumLeakOk(leak,ma){ return leak<=ma/3; }

/* Параметры резервного источника: охват фаз, расчётный ток и полюсность
   автомата резерва. Одна функция для автосборки и проверки, чтобы ток
   источника не расходился между расчётом и диагностикой. */
function sourceCalc(src){
 const phases=Number(P.phases)||1;
 const all=src.scope==='all'||phases===1;
 const three=phases===3&&all;
 const iS=(Number(src.kW)||0)*1000/(three?Math.sqrt(3)*400:230);
 return {all,three,iS,pole:all?(phases===1?2:parseInt(P.inPoles)):2,
  ph:all?null:clampPhase(src.scope)};
}

/* Критичные проверки ввода и резерва. Используются и в assemble(), и в
   crosscheck(), чтобы ошибка не терялась, если автосборка что-то не вернула. */
function supplyIssues(){
 const errs=[];
 if(P.kW==null||P.kW==='') return errs;
 const kw=Number(P.kW)||0;
 if(kw<=0){ errs.push('Не задана выделенная мощность ввода — расчёт вводного автомата невозможен.'); return errs; }
 const phases=Number(P.phases)||1;
 const iIn=phases===1?kw*1000/230:kw*1000/(Math.sqrt(3)*400);
 if(iIn>100) errs.push('Выделенная мощность превышает возможности модульной аппаратуры — распределите нагрузку.');
 for(const src of (Array.isArray(P.sources)?P.sources:[])){
  const {iS}=sourceCalc(src);
  if(iS>100) errs.push(`Источник «${src.name||src.id}»: расчётный ток ${iS.toFixed(1)} А превышает максимальный номинал ряда автоматов 100 А — требуется отдельный расчёт и аппарат соответствующего номинала.`);
 }
 return errs;
}
/* Номинал группового УЗО проверяется по наибольшему току одной фазы.
   Трёхполюсный автомат проводит свой номинальный ток по каждой фазе,
   а не складывает его трижды в общий ток УЗО. */
function groupPhaseCurrents(lines,phases){
 const currents=[0,0,0];
 let unknownPhaseCurrent=0;
 for(const x of lines){
  const rated=Number(x.b??x.inA??0)||0;
  if(x.l?x.l.threePhase===true:x.pole>=3){
   currents[0]+=rated;
   currents[1]+=rated;
   currents[2]+=rated;
  }else if(phases===1){
   currents[0]+=rated;
  }else{
   const rawPhase=x.phase??x.ph??x.l?.phase;
   const phase=rawPhase==null||rawPhase===''||rawPhase==='auto'?NaN:Number(rawPhase);
   if(Number.isInteger(phase)&&phase>=0&&phase<=2) currents[phase]+=rated;
   else unknownPhaseCurrent+=rated;
  }
 }
 // Неизвестную фазу нельзя молча приписывать L1. Для расчёта предела
 // группового УЗО учитываем её консервативно поверх наиболее нагруженной.
 return phases===1?currents[0]:Math.max(...currents)+unknownPhaseCurrent;
}

function assemble(){
 const errs=[],warns=[];
 const devs=[]; const add=d=>(d.id=nid(),devs.push(d),d);
 const cap=P.rowW*P.rows;
 /* --- вводная часть --- */
 errs.push(...supplyIssues());
 const kw=Number(P.kW)||0;
 const iIn=P.phases==1? kw*1000/230 : kw*1000/(Math.sqrt(3)*400);
 const inA=pickBreaker(iIn)||100;
 add({kind:'in',pole:P.phases==1?2:parseInt(P.inPoles),inA,label:'Вводной автомат',intro:1});
 /* --- резервные источники: автомат резерва + переключатель --- */
 for(const src of (Array.isArray(P.sources)?P.sources:[])){
  const {iS,pole,ph}=sourceCalc(src);
  const srcA=pickBreaker(iS)||100;
  const srcName=src.name||src.id||'резерв';
  add({kind:'rin',pole,inA:srcA,ph,label:'Автомат резерва: '+srcName,intro:1});
  if(src.sw==='manual') add({kind:'rp',pole,ph,srcName,label:'РП: '+srcName,intro:1});
  else add({kind:'km',pole,ph,srcName,label:'АВР: '+srcName,intro:1});
 }
 if(P.spd) add({kind:'spd',pole:P.phases==1?2:4,intro:1});
 if(P.rn){ if(P.phases==1) add({kind:'rn',pole:2,intro:1});
  else if(P.rn==1) add({kind:'rn',pole:4,intro:1});
  else [0,1,2].forEach(ph=>add({kind:'rn',pole:2,intro:1,ph})); }
 if(P.pp){ const ppA=pickBreaker(iIn)||100; add({kind:'pp',pole:P.phases==1?2:4,inA:ppA,ma:300,label:'Противопожарное УЗО 300 мА (S)',intro:1}); }
 if(P.kmSize>0) add({kind:'cross',intro:1});
 /* --- расчёт линий --- */
 const calcLines=P.lines.map(l=>{
  const I=lineCurrent(l);
  let b=pickBreaker(I);
  const maxB=Number(CABLE_AMP[String(l.c)]);
  if(b==null){ errs.push(`«${l.name}»: мощность ${l.w} Вт превышает максимальный номинал — разделите линию на две.`); b=63; }
  else if(!Number.isFinite(maxB)){ errs.push(`«${l.name}»: неизвестное сечение кабеля ${l.c} мм² — проверка допустимого тока не выполнена.`); }
  else if(b>maxB){ errs.push(`«${l.name}»: для кабеля ${l.c} мм² автомат ${b} А недопустим — увеличьте сечение кабеля.`); b=maxB; }
  return {l,I,b,maxB,leak:leakOf(l)};
 });
 /* --- распределение по фазам (auto) --- */
 if(P.phases==3){
  const wl=x=>Number(x.l.w)||0;
  const auto=calcLines.filter(x=>!x.l.threePhase&&(x.l.phase==='auto'||x.l.phase==null)).sort((a,b)=>wl(b)-wl(a));
  const load=[0,0,0];
  calcLines.filter(x=>x.l.threePhase).forEach(x=>{load[0]+=wl(x)/3;load[1]+=wl(x)/3;load[2]+=wl(x)/3;});
  for(const x of auto){ const f=load.indexOf(Math.min(...load)); x.phase=f; load[f]+=wl(x); }
  calcLines.forEach(x=>{
  if(x.l.threePhase){x.phase=null;return;}
  if(x.l.phase==='auto'||x.l.phase==null)return;
  const phase=x.l.phase===''?NaN:Number(x.l.phase);
  if(Number.isInteger(phase)&&phase>=0&&phase<=2)x.phase=phase;
  else{
   x.phase=null;
   errs.push(`«${x.l.name}»: указана неизвестная фаза «${x.l.phase}». Допустимы только L1, L2 или L3 (значения 0, 1, 2).`);
  }
 });
 }
 /* --- группировка линий под УЗО --- */
 const groups=[]; const used=new Set();
 const sorted=[...calcLines].sort((a,b)=>(Number(b.l.rcd)||0)-(Number(a.l.rcd)||0)||(b.I-a.I));
 for(const x of sorted){
  if(used.has(x.l.id)) continue;
  used.add(x.l.id);
  const grp={ma:Number(x.l.rcd)||30,lines:[x]};
  for(const y of sorted){
   if(used.has(y.l.id)||(Number(y.l.rcd)||30)!==grp.ma) continue;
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
 if(typeof validateWireTopology==='function') out.push(...validateWireTopology().map(e=>['e',e]));
 out.push(['w','PE-шина соединена на схеме с условными маркерами отходящих линий, но непрерывность защитных проводников до нагрузок, сечение, качество контактов и параметры заземления не моделируются и не проверяются. Схема не является монтажной документацией; PE необходимо отдельно спроектировать и проверить.']);
 out.push(...supplyIssues().map(e=>['e',e]));
 const kw=Number(P.kW)||0;
 if(kw>0){
  const phases=Number(P.phases)||1;
  const iIn=phases===1?kw*1000/230:kw*1000/(Math.sqrt(3)*400);
  const main=c.devices.find(d=>d.kind==='in');
  if(main&&Number(main.inA)>0&&Number(main.inA)<iIn)
   out.push(['e',`Вводной автомат ${main.inA} А меньше расчётного тока ввода ${iIn.toFixed(1)} А — он будет отключаться под нагрузкой.`]);
  const fire=c.devices.find(d=>d.kind==='pp');
  if(fire&&main&&Number(fire.inA)>0&&Number(fire.inA)<Number(main.inA))
   out.push(['e',`Противопожарное УЗО ${fire.inA} А ниже вводного автомата ${main.inA} А — номинал контактов УЗО недостаточен.`]);
 }
 if(c.used>c.cap) out.push(['e',`Ёмкость щита: занято ${c.used} из ${c.cap} модулей.`]);
 for(const l of P.lines){
  if(l.threePhase===true&&P.phases!==3) out.push(['e',`«${l.name}»: трёхфазную линию нельзя подключить к однофазному щиту.`]);
  const I=lineCurrent(l);
  const auto=pickBreaker(I);
  const dev=c.devices.find(d=>(d.kind==='mcb'||d.kind==='rcbo')&&d.lineId===l.id);
  const b=dev&&Number.isFinite(Number(dev.inA))&&Number(dev.inA)>0?Number(dev.inA):auto;
  const maxB=Number(CABLE_AMP[String(l.c)]);
  if(auto==null) out.push(['e',`«${l.name}»: ток ${I.toFixed(1)} А превышает 100 А — разделите линию на две.`]);
  if(!dev) out.push(['w',`«${l.name}»: линия не подключена к автомату — проверьте схему.`]);
  if(!Number.isFinite(maxB)) out.push(['e',`«${l.name}»: неизвестное сечение кабеля ${l.c} мм² — проверка допустимого тока не выполнена.`]);
  else if(b!=null&&b>maxB) out.push(['e',`«${l.name}»: автомат ${b} А превышает допустимый ток кабеля ${l.c} мм² (${maxB} А).`]);
 }
 for(const d of c.devices){
  if(d.kind==='rcd'){
   const kids=c.devices.filter(x=>x.parent===d.id);
   const sumIn=groupPhaseCurrents(kids.map(x=>({pole:x.pole,inA:x.inA,ph:x.ph})),P.phases);
   if(sumIn>d.inA) out.push(['e',`УЗО ${d.inA} А: расчётная сумма номиналов на наиболее нагруженной фазе ${sumIn} А превышает номинал УЗО.`]);
   if(!kids.length) out.push(['w',`УЗО ${d.inA} А / ${d.ma} мА: к нему не подключён ни один автомат.`]);
   if(P.phases===3){
    const pole=Number(d.pole);
    if(pole===4){
     for(const k of kids){
      if(k.kind!=='mcb') continue;
      const line=lineById(k.lineId);
      const three=line?line.threePhase===true:Number(k.pole)>=3;
      const allowed=three?[3,4]:[1,2];
      const label=line?line.name:(k.lineId||k.id);
      if(!allowed.includes(Number(k.pole))) out.push(['e',`«${label}»: для ${three?'трёхфазной':'однофазной'} линии под групповым УЗО нужен автомат ${three?'3P или 4P':'1P или 2P'}, сейчас ${k.pole}P.`]);
      if(three&&k.ph!=null&&k.ph!=='') out.push(['e',`«${label}»: трёхфазный автомат не должен быть закреплён за одной фазой — он занимает L1, L2 и L3.`]);
      if(!three&&(k.ph==null||k.ph===''||![0,1,2].includes(Number(k.ph)))) out.push(['e',`«${label}»: однофазному автомату под четырёхполюсным УЗО нужно назначить фазу L1, L2 или L3.`]);
     }
    }else if(pole===2){
     const rcdPh=Number(d.ph);
     const hasRcdPh=[0,1,2].includes(rcdPh);
     if(!hasRcdPh) out.push(['e',`УЗО ${d.inA} А / ${d.ma} мА: двухполюсному УЗО в трёхфазном щите нужно назначить фазу L1, L2 или L3.`]);
     for(const k of kids){
      if(k.kind!=='mcb') continue;
      const line=lineById(k.lineId);
      const three=line?line.threePhase===true:Number(k.pole)>=3;
      const label=line?line.name:(k.lineId||k.id);
      if(three){
       out.push(['e',`«${label}»: трёхфазную линию нельзя подключить под двухполюсное УЗО — нужен 4P аппарат.`]);
       continue;
      }
      if(![1,2].includes(Number(k.pole))) out.push(['e',`«${label}»: под двухполюсным УЗО допустим автомат 1P или 2P, сейчас ${k.pole}P.`]);
      if(hasRcdPh&&Number(k.ph)!==rcdPh) out.push(['e',`«${label}»: автомат на фазе L${Number(k.ph)+1}, а двухполюсное УЗО назначено на L${rcdPh+1}.`]);
     }
    }else{
     out.push(['e',`УЗО ${d.inA} А / ${d.ma} мА: в трёхфазном щите групповое УЗО должно быть 2P или 4P.`]);
    }
   }
  }
  if(d.kind==='rin'&&d.ph!=null) out.push(['i',`Резервный автомат ${d.inA} А питает только фазу L${d.ph+1} — при переключении на резерв остальные фазы останутся без питания.`]);
 }
 for(const r of P.rooms){ if(!P.lines.some(l=>l.room===r.id)) out.push(['i',`В помещении «${r.name}» нет ни одной линии.`]); }
 if(!P.lines.length) out.push(['i','Добавьте помещения и линии, затем соберите щит автоматически.']);
 return out;
}
