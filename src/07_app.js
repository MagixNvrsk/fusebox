/* ===== Сборка, схема: ручной режим, панели ===== */
function buildAll(silent){
 if(P.built&&!P.autoBuilt&&!silent&&
    !confirm('В схеме есть ручные изменения. Автосборка заменит их автоматически рассчитанной схемой. Продолжить?')) return;
 if(!P.lines.length){ if(!silent) toast('Добавьте хотя бы одну линию'); return; }
 assemble(); P.autoBuilt=true; renderShield(); renderProps(); refreshReports(); save();
 if(!silent) switchTab('scheme');
}
function refreshAll(){ fillSettings(); renderSources(); renderRooms(); renderLines(); renderShield(); renderProps(); refreshReports(); save(); }
function refreshReports(){
 renderPhases(); renderBom(); renderCheck();
 el('modCount').textContent=P.built?`— занято ${P.built.used} из ${P.built.cap} модулей`:'';
 const capInfo=el('capInfo');
 if(capInfo){const cap=P.rowW*P.rows;capInfo.textContent=cap+' модулей ('+Math.round(cap*17.5)+' мм)';}
}
function switchTab(t){ const b=document.querySelector(`#tabs button[data-t="${t}"]`); if(b) b.click(); }

/* --- ручное добавление аппарата --- */
function addDevice(type){
 if(!P.built) P.built={devices:[],used:0,cap:P.rowW*P.rows};
 const pole=P.phases==1?2:4;
 const d={id:nid(),kind:type==='mcb1'?'mcb':type==='mcb2'?'mcb':type==='rcd2'?'rcd':type==='rcd4'?'rcd':type==='rcbo2'?'rcbo':'rcbo'};
 if(type==='mcb1'||type==='mcb2') Object.assign(d,{inA:16,pole:type==='mcb2'?2:1});
 if(type==='rcd2'||type==='rcd4') Object.assign(d,{inA:40,ma:30,pole:type==='rcd4'?4:2});
 if(type==='rcbo2'||type==='rcbo4') Object.assign(d,{inA:16,ma:30,pole:type==='rcbo4'?4:2});
 P.built.devices.push(d);
 P.autoBuilt=false;
 renderShield();renderProps();refreshReports();save();
}
/* --- выбор реальной модели оборудования из каталога --- */
const DEVICE_CATALOG_CATEGORY={
 in:'main_breaker',rin:'reserve_breaker',mcb:'group_breaker',
 rcd:'rcd',pp:'rcd',rcbo:'rcbo',rn:'voltage_relay',
 spd:'spd',km:'contactor',rp:'change_over',cross:'cross_module'
};
function catalogModelsFor(d){
 if(typeof SB==='undefined'||!SB.byCategory)return [];
 const category=DEVICE_CATALOG_CATEGORY[d.kind];
 if(!category)return [];
 const poles=d.pole==null?0:Number(d.pole);
 const exact=SB.byCategory(category).filter(x=>Number(x.poles||0)===poles);
 let models=exact;
  if(d.kind==='mcb'&&Number(d.pole||0)===3){
   const threePole=SB.byCategory(SB.categories.MAIN_BREAKER).filter(x=>Number(x.poles||0)===3);
   models=[...exact,...threePole];
  }
  if(d.kind==='pp') models=models.filter(x=>Number(x.diff_current)===300);
 // Сначала показываем модели с подтверждёнными данными, затем —
 // по возрастанию номинала. Это помогает сравнить варианты, но не
 // выбирает аппарат автоматически и не заменяет расчёт защиты.
 return models.slice().sort((a,b)=>{
  const verified=(b.data_status==='verified'?1:0)-(a.data_status==='verified'?1:0);
  if(verified)return verified;
  const ai=Number(a.rated_current),bi=Number(b.rated_current);
  if(Number.isFinite(ai)&&Number.isFinite(bi)&&ai!==bi)return ai-bi;
  if(Number.isFinite(ai)!==Number.isFinite(bi))return Number.isFinite(ai)?-1:1;
  return String(a.manufacturer||'').localeCompare(String(b.manufacturer||''))||
   String(a.name||'').localeCompare(String(b.name||''));
 });
}
/* --- предварительный shortlist автоматов для выбранной линии ---
 * Это фильтр каталога, а не автоматический выбор защиты. Токовая таблица
 * каталога предполагает ограниченные условия прокладки и требует проверки.
 */
function breakerRecommendationsForLine(line, pole){
 if(!line||typeof SB==='undefined'||!SB.tables)return {models:[],reason:'Нет данных каталога'};
 const current=typeof lineCurrent==='function'?Number(lineCurrent(line)):NaN;
 if(!Number.isFinite(current)||current<=0)return {models:[],reason:'Не удалось рассчитать ток нагрузки'};
 const section=Number(line.c);
 if(!Number.isFinite(section)||section<=0)return {models:[],reason:'Не задано сечение кабеля'};
 const allowed=SB.tables.allowedCurrent[String(section)];
 if(!Number.isFinite(Number(allowed)))return {models:[],reason:'Для этого сечения нет токового ограничения в таблице каталога'};
  const minimum=current;
  const candidates=catalogModelsFor({kind:'mcb',pole:Number(pole)});
 const verified=candidates.filter(m=>{
  const nominal=Number(m.rated_current);
  const minSection=SB.tables.minSection[String(nominal)];
  return m.data_status==='verified'&&Number.isFinite(nominal)&&
   nominal>=minimum&&nominal<=Number(allowed)&&
   Number.isFinite(Number(minSection))&&section>=Number(minSection);
 }).sort((x,y)=>Number(x.rated_current)-Number(y.rated_current));
 return {current,minimum,allowed,section,models:verified,
  unverified:candidates.filter(m=>m.data_status!=='verified').length,
  reason:verified.length?'':'Нет проверенной модели, одновременно проходящей фильтр тока, сечения и числа полюсов'};
}
function breakerRecommendationField(device){
 if(!device||device.kind!=='mcb'||!device.lineId)return '';
 const line=lineById(device.lineId);if(!line)return '';
 const pole=line.threePhase===true?3:1;
 const result=breakerRecommendationsForLine(line,pole);
 let html='<div class="fld"><label>Предварительный подбор автомата для линии</label>';
 if(result.current!=null){
  html+='<div class="hint">Расчётный ток: <b>'+result.current.toFixed(1)+' А</b>; минимальный номинал по току: '+result.minimum.toFixed(1)+' А; ограничение таблицы для кабеля '+result.section+' мм²: '+result.allowed+' А; полюса: '+pole+'P.</div>';
 }
 if(result.models.length){
  html+='<div class="hint" style="margin-top:6px">Проверенные записи каталога, удовлетворяющие указанному фильтру:</div><ul style="margin:5px 0 0;padding-left:18px">'+
   result.models.map(m=>'<li>'+esc(m.manufacturer+' '+m.name)+' — '+m.rated_current+' А'+(m.trip_characteristic?' '+m.trip_characteristic:'')+' <button class="btn" type="button" onclick="setCatalogModel(\''+esc(m.id)+'\')">Выбрать модель</button></li>').join('')+'</ul>';
 }else{
  html+='<p class="hint">'+esc(result.reason||'Подходящие модели не найдены')+'. Не выбирайте автомат по этому списку вслепую.</p>';
 }
 if(result.unverified)html+='<p class="hint">Неподтверждённых записей в категории: '+result.unverified+' — они не включены в рекомендации.</p>';
 html+='<p class="hint">Фильтр использует упрощённую таблицу каталога. Он не учитывает способ прокладки, материал и тип изоляции, температуру, группировку кабелей, петлю короткого замыкания, пусковые токи и селективность. Это предварительный список, не проектное решение.</p></div>';
 return html;
}
function selectedCatalogModel(d){
 return d&&d.catalogId&&typeof SB!=='undefined'&&SB.getById?SB.getById(d.catalogId):null;
}
window.setCatalogModel=id=>{
 const d=P.built&&P.built.devices.find(x=>x.id===selDev);
 if(!d)return;
 if(!id){
  ['catalogId','manufacturer','series','catalogName','catalogWidth','trip','breaking'].forEach(k=>delete d[k]);
 }else{
  const model=SB.getById(id);
  const allowed=catalogModelsFor(d);
  if(!model||!allowed.some(x=>x.id===model.id)){toast('Эта модель не подходит по категории или числу полюсов');return;}
  d.catalogId=model.id;
  d.manufacturer=model.manufacturer||'';
  d.series=model.series||'';
  d.catalogName=model.name||'';
  d.catalogWidth=Number(model.width_modules)||null;
  d.trip=model.trip_characteristic||null;
  d.breaking=model.breaking_capacity||null;
  if(model.rated_current!=null)d.inA=Number(model.rated_current);
  if(model.diff_current!=null)d.ma=Number(model.diff_current);
  if(model.poles!=null)d.pole=Number(model.poles);
 }
 P.autoBuilt=false;
 renderShield();renderProps();refreshReports();save();
};
const DEVICE_SVG_CATEGORIES={
 in:['Автоматы'],rin:['Автоматы'],mcb:['Автоматы'],
 rcd:['УЗО'],pp:['УЗО'],rcbo:['Дифавтоматы'],rn:['Реле'],
 spd:['УЗИП'],km:['Контакторы'],rp:['Выключатели_нагрузки','Коммутационные_устройства'],
 cross:['Распределительные_блоки'],busbar:['Шины'],accessory:['Аксессуары_щитов'],
 ats:['Контроллеры']
};
/* Число полюсов, которое можно уверенно прочитать из имени/описания
   чертежа. Нужно, чтобы не предлагать 1P+N рисунок для 4P аппарата. */
function svgPoleCount(x){
 const s=[x.model,x.description,x.characteristics,x.path].filter(Boolean).join(' ');
 const plus=s.match(/(?:^|[^0-9])([13])\s*[PР]\s*\+\s*N/i);
 if(plus)return Number(plus[1])+1;
 const p=s.match(/(?:^|[^0-9])([1-4])\s*[PР](?![A-Za-zА-Яа-я])/i);
 if(p)return Number(p[1]);
 const r=s.match(/(?:^|[^0-9])([1-4])\s*[RР](?![A-Za-zА-Яа-я])/i);
 if(r)return Number(r[1]);
 return null;
}
function svgCandidatesFor(d){
 const cats=DEVICE_SVG_CATEGORIES[d.kind]||[];
 if(!window.SB_SVG_CATALOG||!cats.length)return [];
 const all=window.SB_SVG_CATALOG.filter(x=>cats.includes(x.category));
 const pole=Number(d.pole)||0;
 const exact=all.filter(x=>pole&&svgPoleCount(x)===pole);
 const unknown=all.filter(x=>svgPoleCount(x)==null);
 const base=exact.length?[...exact,...unknown]:unknown.length?unknown:all;
 const model=selectedCatalogModel(d);
 if(model&&model.manufacturer){
  const byManufacturer=base.filter(x=>String(x.manufacturer||'').toLowerCase().replace(/_/g,' ')===String(model.manufacturer).toLowerCase());
  if(byManufacturer.length)return byManufacturer;
 }
 return base;
}
function svgOptionLabel(x){
 return (x.manufacturer?x.manufacturer.replace(/_/g,' ')+' · ':'')+
  (x.model||x.description||x.path.split('/').pop())+
  (x.characteristics?' ['+x.characteristics+']':'');
}
window.setDeviceSvg=function(path){
 const d=P.built&&P.built.devices.find(x=>x.id===selDev);if(!d)return;
 const allowed=svgCandidatesFor(d);
 if(path&&!allowed.some(x=>x.path===path)){toast('Чертёж не относится к категории этого аппарата');return;}
 const entry=path&&window.SB_SVG_CATALOG?window.SB_SVG_CATALOG.find(x=>x.path===path):null;
 const poles=entry?svgPoleCount(entry):null;
 if(poles!=null&&Number(d.pole)&&poles!==Number(d.pole)){
  toast('Чертёж на '+poles+'P не подходит для аппарата '+d.pole+'P');return;
 }
 if(path)d.svgPath=path;else delete d.svgPath;
 P.autoBuilt=false;renderShield();renderProps();save();
};
window.filterDeviceSvg=function(query){
 const d=P.built&&P.built.devices.find(x=>x.id===selDev);if(!d)return;
 const select=el('deviceSvgSelect');if(!select)return;
 const q=String(query||'').toLowerCase().trim();
 const rows=svgCandidatesFor(d).filter(x=>!q||[x.manufacturer,x.model,x.description,x.characteristics,x.path].join(' ').toLowerCase().includes(q));
 const selected=d.svgPath||'';
 const shown=rows.slice(0,80);
 if(selected&&!shown.some(x=>x.path===selected)){
  const current=svgCandidatesFor(d).find(x=>x.path===selected);if(current)shown.unshift(current);
 }
 select.innerHTML='<option value="">— без отдельного чертежа —</option>'+shown.map(x=>'<option value="'+esc(x.path)+'" '+(x.path===selected?'selected':'')+'>'+esc(svgOptionLabel(x))+'</option>').join('');
 const status=el('deviceSvgCount');if(status)status.textContent=rows.length>80?'Найдено: '+rows.length+'. Показаны первые 80 — уточните поиск.':'Найдено: '+rows.length;
};
function deviceSvgField(d){
 const cats=DEVICE_SVG_CATEGORIES[d.kind]||[];
 if(!cats.length||!window.SB_SVG_CATALOG)return '';
 const all=svgCandidatesFor(d),selected=d.svgPath||'';
 const current=all.find(x=>x.path===selected);
 const initial=all.slice(0,80);
 if(current&&!initial.some(x=>x.path===selected))initial.unshift(current);
 let html='<div class="fld"><label>Графический чертёж из SVG-библиотеки</label>'+
  '<input type="search" placeholder="Поиск: производитель, серия, модель…" oninput="filterDeviceSvg(this.value)">'+
  '<select id="deviceSvgSelect" size="5" style="height:auto;min-height:110px" onchange="setDeviceSvg(this.value)">'+
  '<option value="">— без отдельного чертежа —</option>'+
  initial.map(x=>'<option value="'+esc(x.path)+'" '+(x.path===selected?'selected':'')+'>'+esc(svgOptionLabel(x))+'</option>').join('')+
  '</select><span class="hint" id="deviceSvgCount">В категории найдено: '+all.length+'. Выбор чертежа не меняет электрические характеристики аппарата.</span>';
 if(current)html+='<img src="'+esc(current.path)+'" alt="'+esc(svgOptionLabel(current))+'" style="display:block;width:100%;max-width:230px;max-height:190px;object-fit:contain;background:#fff;border:1px solid #e1e6ee;border-radius:6px;padding:6px;margin-top:7px">';
 html+='<span class="hint">Важно: графика из библиотеки может относиться к серии или похожему исполнению. Перед выпуском проекта сверьте точную модель с паспортом производителя.</span></div>';
 return html;
}
function catalogModelField(d){
 const models=catalogModelsFor(d);
 const selected=d.catalogId||'';
 let html='<div class="fld"><label>Конкретная модель из каталога</label><select onchange="setCatalogModel(this.value)"><option value="">— не выбрана —</option>';
 html+=models.map(m=>'<option value="'+esc(m.id)+'" '+(m.id===selected?'selected':'')+'>'+esc((m.manufacturer?m.manufacturer+' ':'')+(m.series?m.series+' · ':'')+m.name)+(m.data_status==='verified'?' · проверено':' · источник не указан')+'</option>').join('');
 html+='</select>';
 if(!models.length){
  const p=d.pole==null?0:d.pole;
  html+='<span class="hint">В каталоге пока нет модели этой категории с точным числом полюсов ('+p+'P). Не подставляю похожую модель автоматически.</span>';
 }else{
  html+='<span class="hint">'+(d.kind==='mcb'&&Number(d.pole||0)===3?'Для автомата 3P конечной линии доступны модели 3P из каталога вводных автоматов.':'Показаны только модели с совпадающей категорией и числом полюсов.')+'</span>';
 }
 html+='</div>';
 const m=selectedCatalogModel(d);
 if(m){
  const details=[
   ['Производитель',m.manufacturer],['Серия',m.series],['Артикул',m.article],
   ['Количество полюсов',m.poles!=null?m.poles+'P':null],['Номинальное напряжение',m.rated_voltage!=null?m.rated_voltage+' В':null],
   ['Номинальный ток',m.rated_current!=null?m.rated_current+' А':null],
   ['Характеристика',m.trip_characteristic],
   ['Отключающая способность',m.breaking_capacity!=null?m.breaking_capacity+' кА':null],
   ['Дифференциальный ток',m.diff_current!=null?m.diff_current+' мА':null],
   ['Тип УЗО',m.diff_type],['Ширина',m.width_modules+' мод.']
  ].filter(x=>x[1]!=null&&x[1]!=='');
  html+='<div class="hint" style="margin:6px 0 10px;padding:8px;background:#f5f7fa;border-radius:6px">'+details.map(x=>'<div><b>'+esc(x[0])+':</b> '+esc(String(x[1]))+'</div>').join('')+
   (m.standards&&m.standards.length?'<div><b>Стандарт:</b> '+esc(m.standards.join(', '))+'</div>':'')+
   (m.source_url?'<div><b>Источник:</b> <a href="'+esc(m.source_url)+'" target="_blank" rel="noopener">официальная карточка производителя</a></div>':'')+'</div>'+
   (m.data_status==='verified'?'<p class="hint">Основные характеристики сверены с официальной карточкой производителя. Перед проектированием проверьте актуальную редакцию документации.</p>':'<p class="hint" style="color:#9a5b00">Источник характеристик пока не привязан. Не используйте эту запись как подтверждение совместимости или окончательный выбор аппарата — требуется сверка с паспортом производителя.</p>');
  if(m.svg_path)html+='<div class="fld"><label>Чертёж аппарата из SVG-библиотеки</label><img src="'+esc(m.svg_path)+'" alt="'+esc(m.name)+'" style="display:block;width:100%;max-width:220px;max-height:180px;object-fit:contain;background:#fff;border:1px solid #e1e6ee;border-radius:6px;padding:6px"></div>';
 }
 return html;
}
/* --- панель свойств выбранного модуля --- */
function renderProps(){
 const box=el('props');
 if(!selDev){ box.innerHTML='<h4>Модуль не выбран</h4><p class="hint">Кликните по аппарату на схеме, чтобы изменить его параметры или привязать автомат к УЗО.</p>'; return; }
 const d=P.built.devices.find(x=>x.id===selDev);
 if(!d){selDev=null;box.innerHTML='';return;}
 const isMc=d.kind==='mcb', isRcd=d.kind==='rcd', isRcbo=d.kind==='rcbo';
 const rcds=P.built.devices.filter(x=>x.kind==='rcd');
 let html='<h4>'+(KND[d.kind]||'Аппарат')+'</h4>';
 html+=breakerRecommendationField(d);
 html+=catalogModelField(d);
 html+=deviceSvgField(d);
 if(isMc||isRcbo){
  html+=`<div class="fld"><label>Номинал, А</label><select onchange="setProp('inA',+this.value)">${BREAKERS.map(b=>`<option ${b===d.inA?'selected':''}>${b}</option>`).join('')}</select></div>`;
  if(P.lines.length) html+=`<div class="fld"><label>Подключённая линия</label><select onchange="setProp('lineId',this.value)"><option value="">— нет —</option>${P.lines.map(l=>`<option value="${l.id}" ${l.id===d.lineId?'selected':''}>${esc(l.name)}</option>`).join('')}</select></div>`;
  if(isMc) html+=`<div class="fld"><label>Родительское УЗО</label><select onchange="setProp('parent',this.value)"><option value="">Напрямую (без УЗО)</option>${rcds.map(r=>`<option value="${r.id}" ${r.id===d.parent?'selected':''}>УЗО ${r.inA} А / ${r.ma} мА</option>`).join('')}</select></div>`;
 }
 if(isRcd){
  html+=`<div class="fld"><label>Номинал, А</label><select onchange="setProp('inA',+this.value)">${RCD_ROW.map(b=>`<option ${b===d.inA?'selected':''}>${b}</option>`).join('')}</select></div>
  <div class="fld"><label>Уставка утечки</label><select onchange="setProp('ma',+this.value)"><option value="10" ${d.ma===10?'selected':''}>10 мА</option><option value="30" ${d.ma===30?'selected':''}>30 мА</option><option value="300" ${d.ma===300?'selected':''}>300 мА</option></select></div>`;
 }
 if(isRcbo){ html+=`<div class="fld"><label>Уставка утечки</label><select onchange="setProp('ma',+this.value)"><option value="10" ${d.ma===10?'selected':''}>10 мА</option><option value="30" ${d.ma===30?'selected':''}>30 мА</option></select></div>`; }
 if(d.kind==='pp') html+=`<div class="fld"><label>Противопожарное УЗО</label><div class="hint">${d.inA||'—'} А / 300 мА. Уставка 300 мА не редактируется; номинал задаётся по вводу. Класс селективности S проверьте по карточке выбранной модели.</div></div>`;
 if(P.phases==3&&(isMc||isRcbo)&&Number(d.pole||0)<3) html+=`<div class="fld"><label>Фаза</label><select onchange="setProp('ph',this.value===''?'':+this.value)"><option value="">нет</option><option value="0" ${d.ph===0?'selected':''}>L1</option><option value="1" ${d.ph===1?'selected':''}>L2</option><option value="2" ${d.ph===2?'selected':''}>L3</option></select></div>`;
 if(isRcd&&P.phases==3&&Number(d.pole||0)===2) html+=`<div class="fld"><label>Фаза двухполюсного УЗО</label><select onchange="setProp('ph',this.value===''?'':+this.value)"><option value="">нет</option><option value="0" ${d.ph===0?'selected':''}>L1</option><option value="1" ${d.ph===1?'selected':''}>L2</option><option value="2" ${d.ph===2?'selected':''}>L3</option></select></div>`;
 html+=`<div class="fld"><label>Перемещение</label><div class="row"><button class="btn" style="padding:4px 12px" onclick="moveDev('${d.id}',-1)">← раньше</button><button class="btn" style="padding:4px 12px" onclick="moveDev('${d.id}',1)">позже →</button></div><span class="hint">Или перетащите модуль мышью прямо на схеме.</span></div>`;
 html+=`<button class="del" onclick="delDevice('${d.id}')">Удалить аппарат</button>`;
 box.innerHTML=html;
}
window.setProp=(k,v)=>{
 const d=P.built.devices.find(x=>x.id===selDev);if(!d)return;
 d[k]=v===''?null:v;
 if(['inA','ma','pole'].includes(k)&&d.catalogId){
  const model=selectedCatalogModel(d);
  if(model&&((k==='inA'&&Number(model.rated_current)!==Number(d.inA))||
    (k==='ma'&&Number(model.diff_current)!==Number(d.ma))||
    (k==='pole'&&Number(model.poles)!==Number(d.pole)))){
   ['catalogId','manufacturer','series','catalogName','catalogWidth','trip','breaking'].forEach(x=>delete d[x]);
  }
 }
 P.autoBuilt=false;renderShield();renderProps();refreshReports();save();
};
window.delDevice=id=>{P.built.devices=P.built.devices.filter(x=>x.id!==id&&x.parent!==id);P.autoBuilt=false;selDev=null;renderShield();renderProps();refreshReports();save();};

/* --- перемещение модулей --- */
window.moveDev=(id,dir)=>{
 const arr=P.built&&P.built.devices;
 if(!arr) return;
 const i=arr.findIndex(d=>d.id===id), j=i+dir;
 if(i<0||j<0||j>=arr.length) return;
 [arr[i],arr[j]]=[arr[j],arr[i]];
 P.autoBuilt=false;
 renderShield();renderProps();save();
};

/* --- баланс фаз --- */
function renderPhases(){
 const box=el('phasesBox');
 if(!P.lines.length){box.innerHTML='<h2>Баланс фаз</h2><div class="empty">Нет линий для расчёта</div>';return;}
 let html='<h2>Баланс фаз</h2>';
 if(P.phases==1){
  const tot=P.lines.reduce((s,l)=>s+l.w,0);
  const I=tot/(230*COSF);
  html+=`<p>Однофазная сеть: суммарная расчётная мощность <b>${(tot/1000).toFixed(2)} кВт</b>, ток <b>${I.toFixed(1)} А</b>. Вводной автомат: <b>${P.built?P.built.devices.find(d=>d.kind==='in')?.inA||'—':'—'} А</b>.</p>`;
  html+=linesTable(null);
 }else{
  const ph=[[],[],[]], seen=new Set();
  if(P.built) for(const d of P.built.devices){
   if((d.kind==='mcb'||d.kind==='rcbo')&&d.lineId){
    const l=lineById(d.lineId); if(!l||seen.has(l.id))continue;
    seen.add(l.id);
    if(l.threePhase===true) ph.forEach(arr=>arr.push(l));
    else ph[clampPhase(d.ph??0)].push(l);
   }
  }
  for(const l of P.lines) if(!seen.has(l.id)){
   if(l.threePhase===true)ph.forEach(arr=>arr.push(l));
   else ph[clampPhase(l.phase==='auto'?0:l.phase)].push(l);
  }
  const capK=P.kW/3;
  html+='<table><tr><th>Фаза</th><th>Мощность</th><th>Загрузка от 1/3 выделенной</th></tr>';
  ph.forEach((arr,i)=>{
   const w=arr.reduce((s,l)=>s+(l.threePhase===true?l.w/3:l.w),0);
   const pct=Math.round(w/(capK*1000)*100);
   html+=`<tr><td><span class="chip" style="background:${PH_COLORS[i]}22;color:${PH_COLORS[i]}">L${i+1}</span></td><td class="num">${(w/1000).toFixed(2)} кВт</td><td class="num">${pct}%</td></tr>`;
  });
  html+='</table><h3>Распределение линий</h3>';
  ph.forEach((arr,i)=>{ html+=`<h3><span class="chip" style="background:${PH_COLORS[i]}22;color:${PH_COLORS[i]}">L${i+1}</span></h3>`+linesTable(i); });
 }
 box.innerHTML=html;
}
function linesTable(ph){
 const rows=P.lines.filter(l=>{
  if(ph==null)return true;
  if(l.threePhase===true)return true;
  if(P.built){ const d=P.built.devices.find(x=>x.lineId===l.id); if(d)return clampPhase(d.ph??0)===ph; }
  return clampPhase(l.phase==='auto'?0:l.phase)===ph;
 });
 if(!rows.length)return '<p class="hint">Нет линий на этой фазе</p>';
 return '<table><tr><th>Линия</th><th>Помещение</th><th>Мощн., Вт</th><th>Автомат</th></tr>'+rows.map(l=>{
  const I=lineCurrent(l),b=pickBreaker(I)||63;
  const d=P.built?.devices.find(x=>x.lineId===l.id);
  const power=l.threePhase===true?Math.round(l.w/3):l.w;
  const breaker=d?(d.pole===3?'3P C'+d.inA:(d.pole===4?'4P C':'C')+d.inA):('C'+b);
  return `<tr><td>${esc(l.name)}${l.threePhase===true?' <span class="hint">(3 фазы)</span>':''}</td><td>${esc(roomById(l.room)?.name||'')}</td><td class="num">${power}</td><td class="num">${breaker}</td></tr>`;
 }).join('')+'</table>';
}

/* --- смета --- */
const PRICE={mcb:[250,700],rcd:[1500,4500],rcbo:[3000,8000],in:[700,2500],rin:[800,2500],pp:[2500,7000],rn:[2000,6000],km:[2500,7000],rp:[3000,9000],spd:[1500,5000],cross:[300,1200]};
function renderBom(){
 const box=el('bomBox');
 if(!P.built){box.innerHTML='<h2>Смета</h2><div class="empty">Соберите щит, чтобы увидеть смету</div>';return;}
 const cat={};
 for(const d of P.built.devices){ const k=d.kind==='mcb'?'mcb':d.kind==='rcbo'?'rcbo':d.kind==='rcd'?'rcd':d.kind==='pp'?'pp':d.kind==='in'?'in':d.kind; (cat[k]=cat[k]||{n:0,kind:d.kind}); cat[k].n++; }
 const names={mcb:'Автоматические выключатели',rcd:'УЗО',rcbo:'Дифавтоматы (АВДТ)',in:'Вводные автоматы',rin:'Автоматы резерва',pp:'Противопожарные УЗО 300 мА',rn:'Реле напряжения',km:'Контакторы (АВР)',rp:'Реверсивные переключатели',spd:'УЗИП',cross:'Кросс-модули'};
 const items=Object.entries(cat).filter(([k])=>k!=='cross'||P.kmSize>0);
 let sum0=0,sum1=0;
 let html='<h2>Смета аппаратуры</h2><table><tr><th>Категория</th><th>Кол-во</th><th>Цена от, ₽</th><th>Цена до, ₽</th></tr>';
 for(const [k,v] of items){ const pr=PRICE[k]||[0,0]; sum0+=pr[0]*v.n; sum1+=pr[1]*v.n;
  html+=`<tr><td>${names[k]||k}</td><td class="num">${v.n}</td><td class="num">${pr[0]*v.n}</td><td class="num">${pr[1]*v.n}</td></tr>`; }
 html+=`<tr><th>Итого (ориентировочно)</th><th></th><th class="num">${sum0}</th><th class="num">${sum1}</th></tr></table>
 <p class="hint" style="margin-top:8px">Цены ориентировочные, для ориентира по бюджету. Кабель, щит, крепёж и монтажные работы не учтены.</p>`;
 const selected=P.built.devices.filter(d=>d.catalogId&&selectedCatalogModel(d));
 if(selected.length){
  html+='<h3 style="margin-top:18px">Выбранные модели из каталога</h3><table><tr><th>Кол-во</th><th>Модель</th><th>Номинал</th><th>Модули</th></tr>';
  selected.forEach(d=>{
   const m=selectedCatalogModel(d);
   const nominal=m.rated_current!=null?m.rated_current+' А':(m.diff_current!=null?m.diff_current+' мА':'—');
   html+='<tr><td class="num">1</td><td>'+esc(m.name)+'</td><td>'+esc(nominal)+'</td><td class="num">'+esc(String(m.width_modules||'—'))+'</td></tr>';
  });
  html+='</table><p class="hint">Модели указаны по каталогу оборудования. Актуальные цены и наличие пока не привязаны к каталогу; итоговый диапазон выше остаётся ориентировочной оценкой по категориям.</p>';
 }else{
  html+='<p class="hint">Конкретные модели пока не выбраны. Их можно назначить, выбрав аппарат на схеме.</p>';
 }
 box.innerHTML=html;
}

/* --- проверка --- */
function renderCheck(){
 const box=el('checkBox');
 const ck=crosscheck();
 const advanced=typeof validateCatalogProject==='function'?validateCatalogProject():[];
 const hasFreeCanvas=P.canvas&&((Array.isArray(P.canvas.items)&&P.canvas.items.length)||(Array.isArray(P.canvas.wires)&&P.canvas.wires.length));
 const canvasIssues=hasFreeCanvas&&typeof validateFreeCanvas==='function'?validateFreeCanvas(P.canvas):[];
 if(!ck.length&&!advanced.length&&!canvasIssues.length){
  box.innerHTML='<h2>Проверка проекта</h2><div class="ck i"><b>✔</b>Замечаний нет.</div>';return;
 }
 const lvName=lv=>lv==='e'?'✕ ошибка':lv==='w'?'⚠ внимание':'i инфо';
 const advLv=s=>s==='error'?'e':s==='warning'?'w':'i';
 const count=[0,0,0];
 ck.forEach(([lv])=>count[lv==='e'?0:lv==='w'?1:2]++);
 advanced.forEach(x=>count[advLv(x.severity)==='e'?0:advLv(x.severity)==='w'?1:2]++);
 canvasIssues.forEach(x=>count[x.level==='e'?0:x.level==='w'?1:2]++);
 let html='<h2>Проверка проекта</h2><p class="hint">Ошибок: '+count[0]+', предупреждений: '+count[1]+', информационных: '+count[2]+'.</p>';
 if(ck.length){
  html+='<h3>Базовые проверки</h3>'+ck.map(([lv,t])=>`<div class="ck ${lv}"><b>${lvName(lv)}</b><span>${esc(t)}</span></div>`).join('');
 }
 if(advanced.length){
  const groups=new Map();
  for(const issue of advanced){
   const lv=advLv(issue.severity);
   const key=lv+'|'+issue.code;
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push(issue);
  }
  html+='<h3>Дополнительные проверки оборудования</h3>';
  for(const items of groups.values()){
   const first=items[0],lv=advLv(first.severity);
   const ref=SB.ruleReference(first.code)||'без привязки к нормативу';
   const more=items.length>1
    ?`<details><summary class="hint">Ещё ${items.length-1} замечаний этого типа</summary><ul style="margin:6px 0 0;padding-left:18px">${items.slice(1).map(x=>`<li>${esc(x.message)}</li>`).join('')}</ul></details>`
    :'';
   html+=`<div class="ck ${lv}"><b>${lvName(lv)}</b><div>${esc(first.message)}${more}<small class="hint" style="display:block;margin-top:4px">${esc(ref)}</small></div></div>`;
  }
 }
 if(canvasIssues.length){
  html+='<h3>Свободная сборка щита</h3>'+canvasIssues.map(x=>`<div class="ck ${x.level}"><b>${lvName(x.level)}</b><span>${esc(x.message)}</span></div>`).join('');
 }
 box.innerHTML=html;
}
