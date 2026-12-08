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
 const devices=raw.map(d=>{
  const category=categoryByKind[d.kind];
  if(!category) return null;
  const model=d.catalogId&&SB.getById?SB.getById(d.catalogId):null;
  return {
   id:d.id, catalog_id:model?model.id:null, category,
   name:model?model.name:(d.label||d.srcName||d.kind),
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
 const rank=d=>{
  if(d.category===C.MAIN_BREAKER)return 0;
  if(d.category===C.SPD)return 1;
  if(d.category===C.VOLTAGE_RELAY)return 2;
  if(d.category===C.RCD&&d.rules&&d.rules.fire_rcd)return 3;
  if(d.category===C.RCD||d.category===C.RCBO)return 4;
  if(d.category===C.GROUP_BREAKER)return 5;
  return 6;
 };
 devices.sort((a,b)=>rank(a)-rank(b));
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
   rcd_diff_current:rcd?(rcdModel&&rcdModel.diff_current!=null?rcdModel.diff_current:rcd.ma):null,
   rcd_rated_current:rcd?(rcdModel&&rcdModel.rated_current!=null?rcdModel.rated_current:rcd.inA):null,
   rcd_type:rcd?(rcdModel?rcdModel.diff_type:null):null,
   phase:breaker&&breaker.ph!=null?breaker.ph:
    (l.phase==='auto'||l.phase==null?null:Number(l.phase))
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
