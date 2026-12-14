/* ===== Адаптер расширенного каталога к модели основного конструктора =====
 * Не меняет формат сохранённых проектов. Преобразует текущую схему в формат
 * EQUIPMENT_CATALOG только для дополнительных диагностических проверок.
 */
function buildCatalogValidationInput(project){
 const p=project||P;
 const C=SB.categories;
 const raw=(p.built&&p.built.devices)||[];
 const categoryByKind={
  in:C.MAIN_BREAKER, rin:C.RESERVE_BREAKER, mcb:C.GROUP_BREAKER,
  rcd:C.RCD, rcbo:C.RCBO, rn:C.VOLTAGE_RELAY, spd:C.SPD,
  pp:C.RCD, km:C.CONTACTOR, rp:C.CHANGE_OVER, cross:C.CROSS_MODULE
 };
 const lineName=id=>{const l=(p.lines||[]).find(x=>x.id===id);return l?l.name:null;};
 const nameFor=(d,model)=>{
  if(model&&model.name)return model.name;
  if((d.kind==='mcb'||d.kind==='rcbo')&&d.lineId){
   const n=lineName(d.lineId);if(n)return n;
  }
  if(d.kind==='pp')return 'Противопожарное УЗО '+(d.inA||'')+' А / 300 мА';
  if(d.kind==='rcd')return 'УЗО '+(d.inA||'')+' А / '+(d.ma||'')+' мА';
  if(d.kind==='in')return 'Вводной автомат';
  if(d.kind==='rin')return d.label||'Автомат резерва';
  if(d.kind==='rn')return 'Реле напряжения';
  if(d.kind==='spd')return 'УЗИП';
  if(d.kind==='km')return d.label||'Контактор';
  if(d.kind==='rp')return d.label||'Переключатель';
  if(d.kind==='cross')return 'Кросс-модуль';
  return d.label||d.srcName||d.kind;
 };
 const devices=raw.map(d=>{
  const category=categoryByKind[d.kind];
  if(!category) return null;
  const model=d.catalogId&&SB.getById?SB.getById(d.catalogId):null;
  return {
   id:d.id, parent_id:d.parent||null, catalog_id:model?model.id:null, category,
   name:nameFor(d,model),
   manufacturer:model?model.manufacturer:null,
   rated_current:model&&model.rated_current!=null?model.rated_current:(d.inA||null),
   poles:model&&model.poles!=null?model.poles:(d.pole||1),
   width_modules:model&&model.width_modules!=null?model.width_modules:devW(d),
   diff_current:model&&model.diff_current!=null?model.diff_current:(d.ma||null),
   diff_type:model?model.diff_type:null,
   trip_characteristic:model?model.trip_characteristic:null,
   breaking_capacity:model?model.breaking_capacity:null,
   rules:d.kind==='pp'?{fire_rcd:true}:{}
  };
 }).filter(Boolean);
 // Схема конструктора уже рисует общие N- и PE-шины; передаём их как
 // присутствующие элементы модели, не требуя от пользователя отдельного
 // добавления не поддерживаемых пока в UI клеммных блоков.
 devices.push(
  {id:'__rendered_n_bus',category:C.BUSBAR,name:'N-шина схемы',width_modules:0,rules:{bus:'N'}},
  {id:'__rendered_pe_bus',category:C.BUSBAR,name:'PE-шина схемы',width_modules:0,rules:{bus:'PE'}}
 );
 // Порядок аппаратов не сортируем: validateChain проверяет фактическую
 // последовательность ввод -> УЗИП -> реле -> УЗО -> групповые автоматы.
 const lines=(p.lines||[]).map(l=>{
  const breaker=raw.find(d=>d.lineId===l.id&&(d.kind==='mcb'||d.kind==='rcbo'));
  const rcd=breaker?(breaker.kind==='rcbo'?breaker:
   (breaker.parent?raw.find(d=>d.id===breaker.parent&&d.kind==='rcd'):null)):null;
  const breakerModel=breaker&&breaker.catalogId&&SB.getById?SB.getById(breaker.catalogId):null;
  const rcdModel=rcd&&rcd.catalogId&&SB.getById?SB.getById(rcd.catalogId):null;
  const room=(p.rooms||[]).find(r=>r.id===l.room);
  let kind='power';
  if(room&&room.wet) kind='wet';
  else if(l.cat==='sock'||l.cat==='sock_k') kind='socket';
  else if(l.cat==='light'||l.cat==='street') kind='light';
  else if(l.cat==='floor') kind='heating';
  else if(l.cat==='pump') kind='motor';
  return {
   id:l.id,name:l.name,kind,power_w:Number(l.w)||0,
   three_phase:l.threePhase===true,
   cable_mm2:Number(l.c)||null,length_m:Number(l.len)||0,
   // Передаём ID выбранной модели: валидатор должен проверять её реальные
   // характеристики, а не только номинал из упрощённой модели аппарата.
   breaker_id:breakerModel?breakerModel.id:null,
   breaker_current:breakerModel&&breakerModel.rated_current!=null?breakerModel.rated_current:(breaker?breaker.inA:null),
   breaker_poles:breakerModel&&breakerModel.poles!=null?breakerModel.poles:(breaker?Number(breaker.pole)||null:null),
   rcd_diff_current:rcd?(rcdModel&&rcdModel.diff_current!=null?rcdModel.diff_current:rcd.ma):null,
   rcd_rated_current:rcd?(rcdModel&&rcdModel.rated_current!=null?rcdModel.rated_current:rcd.inA):null,
   rcd_type:rcd?(rcdModel?rcdModel.diff_type:null):null,
   // Фаза автомата — источник для ручной схемы; при отсутствии автомата
   // сохраняем только явно заданную фазу линии. "auto" означает, что фаза
   // ещё не назначена и должна быть диагностирована, а не превращена в L1.
   phase:breaker&&breaker.ph!=null?breaker.ph:
    (l.phase==='auto'||l.phase==null||l.phase===''?null:Number(l.phase))
  };
 });
 return {
  devices,lines,phases:Number(p.phases)||1,
  capacity_modules:p.built?p.built.cap:null,
  // Существующая модель хранит источники и переключатели как упрощённые
  // элементы без номиналов контакторов. Не запускаем проверки рейтинга
  // резервного коммутационного аппарата до выбора реальной модели.
  sources:[],links:[],external:[]
 };
}
function validateCatalogProject(project){
 if(typeof SB==='undefined'||!SB.validateLayout) return [];
 return SB.validateLayout(buildCatalogValidationInput(project));
}


/* Проверка целостности SVG-справочника. Повтор одного пути допустим,
 * если один чертёж намеренно используется несколькими моделями одного
 * производителя в одной категории. Конфликтующие алиасы запрещены.
 */
function validateSvgCatalogIntegrity(catalog){
 const entries=Array.isArray(catalog)?catalog:
  (typeof window!=='undefined'&&Array.isArray(window.SB_SVG_CATALOG)?window.SB_SVG_CATALOG:null);
 const issues=[];
 if(!Array.isArray(entries)){
  return [{code:'svg_catalog_missing',message:'SVG-каталог не загружен'}];
 }
 const owners=new Map();
 entries.forEach((entry,index)=>{
  if(!entry||typeof entry!=='object'){
   issues.push({code:'svg_entry_invalid',index,message:'Некорректная запись SVG-каталога'});
   return;
  }
  const path=entry.path;
  const category=entry.category;
  const manufacturer=entry.manufacturer;
  const parts=typeof path==='string'?path.split('/'):[];
  if(typeof path!=='string'||parts.length!==3||parts[0]!=='svg'||!parts[1]||
   !parts[2].toLowerCase().endsWith('.svg')||path.includes('\\')||parts.includes('..')){
   issues.push({code:'svg_path_invalid',index,path,message:'Некорректный или небезопасный путь SVG'});
   return;
  }
  if(typeof category!=='string'||!category.trim()||parts[1]!==category){
   issues.push({code:'svg_category_mismatch',index,path,message:'Категория SVG не совпадает с папкой файла'});
  }
  if(typeof manufacturer!=='string'||!manufacturer.trim()){
   issues.push({code:'svg_manufacturer_missing',index,path,message:'У SVG не указан производитель'});
  }
  const owner=String(category||'')+'|'+String(manufacturer||'');
  const previous=owners.get(path);
  if(previous&&previous!==owner){
   issues.push({code:'svg_path_conflict',index,path,message:'Один SVG-путь назначен разным категориям или производителям'});
  }else if(!previous){
   owners.set(path,owner);
  }
 });
 return issues;
}
