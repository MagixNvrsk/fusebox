'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

function context(extra = {}) {
  const ctx = vm.createContext({
    console: { info() {}, warn() {}, error() {} },
    document: { addEventListener() {} },
    localStorage: { getItem() { return null; }, setItem() {} },
    setTimeout, clearTimeout,
    ...extra
  });
  ctx.window = ctx;
  return ctx;
}

test('конечная линия остаётся однофазной в трёхфазном щите', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  const current = vm.runInContext('P={phases:3}; lineCurrent({w:2300})', ctx);
  assert.ok(Math.abs(current - 10) < 1e-9);
});

test('явно трёхфазный потребитель рассчитывается по 400 В', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  const current = vm.runInContext(
    'P={phases:3}; lineCurrent({w:2300,threePhase:true})', ctx);
  assert.ok(Math.abs(current - (2300 / (Math.sqrt(3) * 400))) < 1e-9);
});

test('fixUid учитывает ID аппаратов и вложенных объектов', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/08_main.js'), ctx);
  const next = vm.runInContext(
    'fixUid({rooms:[{id:"x2"}],lines:[{id:"x7"}],built:{devices:[{id:"x41"}]},sources:[{id:"s1"}]})',
    ctx
  );
  assert.equal(next, 42);
});

test('переход strict -> default сбрасывает пороги профиля', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  vm.runInContext(read('src/global-rules-loader.js'), ctx);
  const result = vm.runInContext(
    'SB.applyProfile("strict"); var strictValue=SB.cfg("thresholds.voltage_drop_warn_pct");' +
    'SB.applyProfile("default"); [strictValue, SB.cfg("thresholds.voltage_drop_warn_pct")]',
    ctx
  );
  assert.equal(result[0], 2);
  assert.equal(result[1], 3);
});

test('глобальные переопределения правил сохраняются при смене профиля', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  vm.runInContext(read('src/global-rules-loader.js'), ctx);
  const result = vm.runInContext(
    'SB.setGlobalRules({rules:{enabled:{panel_capacity:false},custom_messages:{panel_capacity:"Переопределено"}}});' +
    'SB.applyProfile("strict");' +
    '[SB.rulesConfig().rules.enabled.panel_capacity, SB.rulesConfig().rules.custom_messages.panel_capacity]',
    ctx
  );
  assert.equal(result[0], false);
  assert.equal(result[1], 'Переопределено');
});

test('дифференциальный ток УЗО не сравнивается с током автомата', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const issues = vm.runInContext(
    'SB.validateLayout({phases:1,devices:[],lines:[{' +
    'kind:"socket",name:"Розетки",power_w:2300,breaker_current:16,' +
    'rcd_diff_current:30,rcd_rated_current:25,rcd_type:"A"}]})',
    ctx
  );
  assert.equal(issues.some(x => x.code === 'rcd_undercurrent'), false);
});

test('номинальный ток УЗО проверяется отдельно от дифференциальной уставки', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const issues = vm.runInContext(
    'SB.validateLayout({phases:1,devices:[],lines:[{' +
    'kind:"socket",name:"Розетки",power_w:2300,breaker_current:16,' +
    'rcd_diff_current:30,rcd_rated_current:10,rcd_type:"A"}]})',
    ctx
  );
  assert.equal(issues.some(x => x.code === 'rcd_undercurrent'), true);
});

test('адаптер передаёт бытовую линию как 230 В и разделяет характеристики УЗО', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  vm.runInContext(read('src/global-rules-loader.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  vm.runInContext(read('src/09_catalog-validation.js'), ctx);
  const result = vm.runInContext(
    'P={phases:3,rooms:[],lines:[{id:"l1",name:"Розетки",cat:"sock",w:2300,c:"2.5",len:10,rcd:30,room:"r1"}],' +
    'built:{cap:24,devices:[{id:"main",kind:"in",inA:40,pole:4},{id:"diff",kind:"rcbo",inA:16,pole:2,ma:30,lineId:"l1"}]}};' +
    'var input=buildCatalogValidationInput(P);' +
    '[input.lines[0].three_phase,input.lines[0].breaker_current,input.lines[0].rcd_diff_current,' +
    'input.lines[0].rcd_rated_current,SB.validateLayout(input).some(x=>x.code==="rcd_undercurrent")]',
    ctx
  );
  assert.deepEqual(Array.from(result), [false, 16, 30, 16, false]);
});

test('демо-проект проходит через адаптер расширенного валидатора', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  vm.runInContext(read('src/global-rules-loader.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  vm.runInContext(read('src/09_catalog-validation.js'), ctx);
  const result = vm.runInContext(
    'P=demoProject(); assemble(); validateCatalogProject(P)',
    ctx
  );
  assert.ok(Array.isArray(result));
  assert.ok(result.every(x => x && typeof x.code === 'string' && typeof x.message === 'string'));
});

test('глобальный порог минимального тока автомата влияет на валидатор', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  vm.runInContext(read('src/global-rules-loader.js'), ctx);
  const result = vm.runInContext(
    'SB.setGlobalRules({thresholds:{load_breaker_min_margin:1.5}});' +
    'SB.validateLayout({phases:1,devices:[],lines:[{' +
    'kind:"power",name:"Потребитель",power_w:2300,breaker_current:12}]})' +
    '.some(x=>x.code==="load_breaker_low")',
    ctx
  );
  assert.equal(result, true);
});

test('трёхфазный валидатор сообщает о неизвестной фазе через адаптер', () => {
  const ctx = context();
  for (const f of ['src/03_data.js', 'src/equipment-catalog.js', 'src/global-rules-loader.js', 'src/04_calc.js', 'src/09_catalog-validation.js']) {
    vm.runInContext(read(f), ctx);
  }
  const result = vm.runInContext(`
    P={phases:3,rooms:[],lines:[
      {id:'l1',name:'Розетки без фазы',cat:'sock',w:2300,c:'2.5',len:10,rcd:30,phase:'auto'}
    ],built:{cap:24,devices:[
      {id:'main',kind:'in',inA:40,pole:4},
      {id:'b1',kind:'rcbo',inA:16,pole:2,ma:30,lineId:'l1'}
    ]}};
    var input=buildCatalogValidationInput(P);
    ({phase:input.lines[0].phase,issues:SB.validateLayout(input).filter(x=>x.code==='phase_assignment_missing').length})
  `, ctx);
  assert.equal(result.phase, null);
  assert.equal(result.issues, 1);
});

test('некорректная ручная фаза не превращается в L1 при автосборке', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  const result = vm.runInContext(`
    P={phases:3,kW:15,rowW:24,rows:2,inPoles:4,spd:false,rn:0,pp:false,kmSize:0,
      sources:[],rooms:[],lines:[{id:'l1',name:'Линия',w:1000,c:'2.5',len:10,rcd:30,phase:'bad'}]};
    var built=assemble();
    ({phase:built.devs.find(d=>d.lineId==='l1').ph,hasError:built.errs.some(x=>x.includes('неизвестная фаза'))})
  `, ctx);
  assert.equal(result.phase, null);
  assert.equal(result.hasError, true);
});

test('пустая ручная фаза также считается неназначенной', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  const result = vm.runInContext(`
    P={phases:3,kW:15,rowW:24,rows:2,inPoles:4,spd:false,rn:0,pp:false,kmSize:0,
      sources:[],rooms:[],lines:[{id:'l1',name:'Линия',w:1000,c:'2.5',len:10,rcd:30,phase:''}]};
    var built=assemble();
    ({phase:built.devs.find(d=>d.lineId==='l1').ph,hasError:built.errs.some(x=>x.includes('неизвестная фаза'))})
  `, ctx);
  assert.equal(result.phase, null);
  assert.equal(result.hasError, true);
});

test('структурная проверка обнаруживает отсутствующее родительское УЗО', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const issues = vm.runInContext(`
    SB.validateLayout({phases:1,devices:[
      {id:'m1',category:SB.categories.GROUP_BREAKER,name:'Автомат кухни',parent_id:'deleted-rcd'}
    ],lines:[]})
  `, ctx);
  assert.equal(issues.filter(x => x.code === 'rcd_parent_missing').length, 1);
});

test('структурная проверка запрещает привязку группового автомата к не-УЗО', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const issues = vm.runInContext(`
    SB.validateLayout({phases:1,devices:[
      {id:'main',category:SB.categories.MAIN_BREAKER,name:'Ввод'},
      {id:'m1',category:SB.categories.GROUP_BREAKER,name:'Автомат кухни',parent_id:'main'}
    ],lines:[]})
  `, ctx);
  assert.equal(issues.filter(x => x.code === 'rcd_parent_invalid').length, 1);
});

test('трёхфазная линия не может использовать двухполюсный групповой автомат', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const issues = vm.runInContext(`
    SB.validateLayout({phases:3,devices:[],lines:[
      {id:'l3',name:'Трёхфазная нагрузка',three_phase:true,breaker_poles:2}
    ]})
  `, ctx);
  assert.equal(issues.filter(x => x.code === 'line_breaker_poles' && x.severity === 'error').length, 1);
});

test('однофазная линия не может использовать трёх- или четырёхполюсный автомат', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const issues = vm.runInContext(`
    SB.validateLayout({phases:3,devices:[],lines:[
      {id:'l1',name:'Однофазная линия',three_phase:false,breaker_poles:4}
    ]})
  `, ctx);
  assert.equal(issues.filter(x => x.code === 'line_breaker_poles' && x.severity === 'error').length, 1);
});

test('адаптер передаёт фактическое число полюсов автомата линии', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  vm.runInContext(read('src/global-rules-loader.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  vm.runInContext(read('src/09_catalog-validation.js'), ctx);
  const result = vm.runInContext(`
    P={phases:3,rooms:[],lines:[
      {id:'l3',name:'Трёхфазная нагрузка',cat:'power',w:9000,c:'6',len:10,rcd:30,threePhase:true}
    ],built:{cap:24,devices:[
      {id:'main',kind:'in',inA:40,pole:4},
      {id:'b3',kind:'mcb',inA:25,pole:2,lineId:'l3'}
    ]}};
    var input=buildCatalogValidationInput(P);
    ({poles:input.lines[0].breaker_poles,issues:SB.validateLayout(input).filter(x=>x.code==='line_breaker_poles').length})
  `,ctx);
  assert.equal(result.poles, 2);
  assert.equal(result.issues, 1);
});

test('валидатор учитывает перекос фаз и пороги профиля', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  vm.runInContext(read('src/global-rules-loader.js'), ctx);
  const result = vm.runInContext(
    'SB.validateLayout({phases:3,devices:[],lines:[' +
    '{kind:"power",power_w:3000,phase:0},' +
    '{kind:"power",power_w:1000,phase:1},' +
    '{kind:"power",power_w:1000,phase:2}]})' +
    '.some(x=>x.code==="phase_imbalance")',
    ctx
  );
  assert.equal(result, true);
});

test('проверка перекоса пропускается, если фаза хотя бы одной линии не назначена', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  vm.runInContext(read('src/global-rules-loader.js'), ctx);
  const result = vm.runInContext(
    'SB.validateLayout({phases:3,devices:[],lines:[' +
    '{kind:"power",power_w:3000,phase:0},' +
    '{kind:"power",power_w:1000,phase:null}]})' +
    '.some(x=>x.code==="phase_imbalance")',
    ctx
  );
  assert.equal(result, false);
});

test('профили relaxed и strict применяют собственные переопределения', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  vm.runInContext(read('src/global-rules-loader.js'), ctx);
  const result = vm.runInContext(
    'SB.applyProfile("relaxed"); var relaxed=SB.rulesConfig().rules.enabled.load_breaker_high;' +
    'SB.applyProfile("default"); var normal=SB.rulesConfig().rules.enabled.load_breaker_high;' +
    'SB.applyProfile("strict"); [relaxed,normal,SB.rulesConfig().rules.enabled.load_breaker_high]',
    ctx
  );
  assert.equal(result[0], false);
  assert.equal(result[1], undefined);
  assert.equal(result[2], true);
});

test('каталог моделей отдаёт устройства по точной категории и числу полюсов', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const result = vm.runInContext(
    '[SB.byCategory(SB.categories.GROUP_BREAKER).every(x=>x.poles===1),' +
    'SB.byCategory(SB.categories.MAIN_BREAKER).filter(x=>x.id.startsWith("iek_union_c")&&x.id.endsWith("_3p")).length===6,' +
    'SB.byCategory(SB.categories.RCD).some(x=>x.poles===4),' +
    'SB.byCategory(SB.categories.RCBO).some(x=>x.poles===2)]',
    ctx
  );
  assert.deepEqual(Array.from(result), [true, true, true, true]);
});

test('ширина выбранной модели учитывается при раскладке DIN-рейки', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  const width = vm.runInContext(
    'P={phases:1,kmSize:3}; devW({kind:"mcb",pole:1,catalogWidth:2})',
    ctx
  );
  assert.equal(width, 2);
});

test('SVG-чертежи назначены только существующим моделям', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const paths = vm.runInContext(
    '[SB.getById("abb_s201_c16").svg_path,SB.getById("abb_s203_c40").svg_path]',
    ctx
  );
  assert.equal(paths[0], 'svg/Автоматы/ABB_AV_S201.svg');
  assert.equal(paths[1], 'svg/Автоматы/ABB_AV_S203.svg');
  assert.ok(fs.existsSync(path.join(root, paths[0])));
  assert.ok(fs.existsSync(path.join(root, paths[1])));
});

test('выбор модели записывает её номинал и изготовителя в аппарат схемы', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  vm.runInContext(read('src/07_app.js'), ctx);
  const result = vm.runInContext(
    'P={built:{devices:[{id:"d1",kind:"mcb",pole:1,inA:10}]},autoBuilt:true};' +
    'selDev="d1";renderShield=()=>{};renderProps=()=>{};refreshReports=()=>{};save=()=>{};' +
    'window.setCatalogModel("abb_s201_c16");' +
    '[P.built.devices[0].manufacturer,P.built.devices[0].inA,P.built.devices[0].catalogId,P.autoBuilt]',
    ctx
  );
  assert.deepEqual(Array.from(result), ['ABB', 16, 'abb_s201_c16', false]);
});

test('SVG-библиотека содержит чертежи для ключевых категорий', () => {
  const ctx = context();
  vm.runInContext(read('src/svg-catalog.js'), ctx);
  const result = vm.runInContext(
    '[window.SB_SVG_CATALOG.length,' +
    'window.SB_SVG_CATALOG.some(x=>x.category==="Автоматы"),' +
    'window.SB_SVG_CATALOG.some(x=>x.category==="УЗО"),' +
    'window.SB_SVG_CATALOG.some(x=>x.category==="УЗИП"),' +
    'window.SB_SVG_CATALOG.every(x=>x.path.startsWith("svg/"))]',
    ctx
  );
  assert.ok(result[0] > 1000);
  assert.deepEqual(Array.from(result.slice(1)), [true, true, true, true]);
});

test('выбор SVG-чертежа не меняет электрические характеристики аппарата', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  vm.runInContext(read('src/svg-catalog.js'), ctx);
  vm.runInContext(read('src/07_app.js'), ctx);
  const result = vm.runInContext(
    'P={built:{devices:[{id:"d1",kind:"mcb",pole:1,inA:16}]},autoBuilt:true};' +
    'selDev="d1";renderShield=()=>{};renderProps=()=>{};save=()=>{};' +
    'window.setDeviceSvg("svg/Автоматы/ABB_AV_S201.svg");' +
    '[P.built.devices[0].svgPath,P.built.devices[0].inA,P.built.devices[0].pole,P.autoBuilt]',
    ctx
  );
  assert.deepEqual(Array.from(result), ['svg/Автоматы/ABB_AV_S201.svg', 16, 1, false]);
});

test('SVG-пути каталога указывают на существующие файлы', () => {
  const ctx = context();
  vm.runInContext(read('src/svg-catalog.js'), ctx);
  const paths = vm.runInContext('window.SB_SVG_CATALOG.map(x=>x.path)', ctx);
  assert.equal(paths.length, 1592);
  assert.ok(paths.every(p => fs.existsSync(path.join(root, p))), 'all indexed SVG files must exist');
});


test('характеристики выбранных IEK автоматов сверены с официальными карточками', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const result = vm.runInContext(
    '[SB.getById("iek_vm47_c25_2p").rated_voltage,' +
    'SB.getById("iek_vm47_c25_2p").article,' +
    'SB.getById("iek_vm47_c25_2p").data_status,' +
    'SB.getById("iek_va47_c16_1p").article,' +
    'SB.getById("iek_va47_c16_1p").data_status,' +
    'SB.getById("iek_va47_c50_4p").poles,' +
    'SB.getById("iek_va47_c50_4p").rated_voltage,' +
    'SB.getById("iek_va47_c50_4p").breaking_capacity,' +
    'SB.getById("iek_va47_c50_4p").article,' +
    'SB.getById("iek_vm47_c25_2p").source_url.startsWith("https://www.iek.ru/")]',
    ctx
  );
  assert.deepEqual(Array.from(result), [400, 'MVA20-2-025-C', 'verified',
    'UI-VA20-1-016-C', 'verified', 4, 400, 4.5, 'UI-VA20-4-050-C', true]);
});


test('каталог содержит проверенные IEK UNION модели с корректными полюсами и напряжением', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const result = vm.runInContext(
    '[SB.getById("iek_union_c10_1p").rated_voltage,' +
    'SB.getById("iek_union_c10_1p").article,' +
    'SB.getById("iek_union_c16_2p").poles,' +
    'SB.getById("iek_union_c16_2p").rated_voltage,' +
    'SB.getById("iek_union_c16_2p").article,' +
    'SB.getById("iek_union_c16_4p").poles,' +
    'SB.getById("iek_union_c16_4p").rated_voltage,' +
    'SB.getById("iek_union_c16_4p").article,' +
    '[SB.getById("iek_union_c10_1p"),SB.getById("iek_union_c16_2p"),SB.getById("iek_union_c16_4p")].every(x=>x.data_status==="verified"&&x.source_url.startsWith("https://www.iek.ru/"))]',
    ctx
  );
  assert.deepEqual(Array.from(result), [230, 'UI-VA20-1-010-C', 2, 400,
    'UI-VA20-2-016-C', 4, 400, 'UI-VA20-4-016-C', true]);
});


test('проверенные IEK UNION УЗО имеют подтверждённые полюса, токи и артикулы', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const result = vm.runInContext(
    '[SB.getById("iek_union_vd1_40_30_ac_4p").poles,' +
    'SB.getById("iek_union_vd1_40_30_ac_4p").rated_current,' +
    'SB.getById("iek_union_vd1_40_30_ac_4p").rated_voltage,' +
    'SB.getById("iek_union_vd1_40_30_ac_4p").diff_current,' +
    'SB.getById("iek_union_vd1_40_30_ac_4p").diff_type,' +
    'SB.getById("iek_union_vd1_40_30_ac_4p").conditional_short_circuit_current,' +
    'SB.getById("iek_union_vd1_40_30_ac_4p").article,' +
    'SB.getById("iek_union_vd1_40_30_a_4p").diff_type,' +
    'SB.getById("iek_union_vd1_40_30_a_4p").article,' +
    '[SB.getById("iek_union_vd1_40_30_ac_4p"),SB.getById("iek_union_vd1_40_30_a_4p")].every(x=>x.data_status==="verified"&&x.source_url.startsWith("https://www.iek.ru/"))]',
    ctx
  );
  assert.deepEqual(Array.from(result), [4, 40, 400, 30, 'AC', 6,
    'UI-DV20-4-040-030', 'A', 'UI-DV21-4-040-030', true]);
});


test('проверенные IEK UNION трёхполюсные автоматы имеют точные артикулы и параметры', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const ids = ['iek_union_c10_3p','iek_union_c16_3p','iek_union_c20_3p','iek_union_c25_3p','iek_union_c32_3p','iek_union_c50_3p'];
  const result = vm.runInContext(
    'ids.map(id=>{const x=SB.getById(id);return [x.poles,x.rated_current,x.rated_voltage,x.trip_characteristic,x.breaking_capacity,x.width_modules,x.article,x.data_status,x.source_url.startsWith("https://www.iek.ru/")]})',
    Object.assign(ctx, { ids })
  );
  assert.deepEqual(Array.from(result, row => Array.from(row)), [
    [3,10,400,'C',4.5,3,'UI-VA20-3-010-C','verified',true],
    [3,16,400,'C',4.5,3,'UI-VA20-3-016-C','verified',true],
    [3,20,400,'C',4.5,3,'UI-VA20-3-020-C','verified',true],
    [3,25,400,'C',4.5,3,'UI-VA20-3-025-C','verified',true],
    [3,32,400,'C',4.5,3,'UI-VA20-3-032-C','verified',true],
    [3,50,400,'C',4.5,3,'UI-VA20-3-050-C','verified',true]
  ]);
});


test('трёхфазная конечная линия собирается с четырёхполюсным УЗО и автоматом 3P', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  const result = vm.runInContext(
    'P={phases:3,kW:15,rowW:24,rows:2,inPoles:4,kmSize:0,rn:0,spd:false,pp:false,sources:[],rooms:[],' +
    'lines:[{id:"l3",name:"Варочная панель 3ф",w:6900,c:"6",len:10,rcd:30,threePhase:true,phase:"auto"}]};' +
    'assemble(); P.built.devices.filter(d=>d.lineId==="l3").map(d=>[d.kind,d.pole,d.ph])',
    ctx
  );
  assert.deepEqual(Array.from(result, x => Array.from(x)), [['mcb',3,null]]);
  const protection = vm.runInContext('P.built.devices.filter(d=>d.kind==="rcd").map(d=>d.pole)',ctx);
  assert.deepEqual(Array.from(protection), [4]);
});



test('трёхполюсный конечный автомат получает три отдельные фазные линии', () => {
  const ctx = context();
  vm.runInContext(read('src/05_render.js'), ctx);
  const result = vm.runInContext(`
    P={phases:3,rowW:24,built:{devices:[
      {id:'main',kind:'in',pole:4,intro:1},
      {id:'breaker3',kind:'mcb',pole:3,inA:25,ph:null}
    ]}};
    const row={items:[
      {dev:P.built.devices[0],x:0,w:4,ri:0},
      {dev:P.built.devices[1],x:4,w:3,ri:0}
    ]};
    const items={}; row.items.forEach(x=>items[x.dev.id]=x);
    buildWires([row],items,()=>PAD+34).w;
  `,ctx);
  for (let pole=0;pole<3;pole++) {
    assert.match(result,new RegExp('main:bot:'+pole+'(?:[^0-9]|$)'));
    assert.match(result,new RegExp('breaker3:top:'+pole+'(?:[^0-9]|$)'));
  }
  assert.doesNotMatch(result,/B:BUS:N:OUT:breaker3/);
});

test('при вводном автомате 3P нейтраль подаётся напрямую на входы УЗО', () => {
  const ctx = context();
  vm.runInContext(read('src/05_render.js'), ctx);
  const result = vm.runInContext(`
    P={phases:3,rowW:24,built:{devices:[
      {id:'in',kind:'in',pole:3,intro:1},
      {id:'r1',kind:'rcd',pole:4,inA:40,ma:30},
      {id:'a1',kind:'mcb',pole:1,inA:16,ph:0,parent:'r1'}
    ]}};
    const row={items:[
      {dev:P.built.devices[0],x:0,w:3,ri:0},
      {dev:P.built.devices[1],x:3,w:4,ri:0},
      {dev:P.built.devices[2],x:7,w:1,ri:0}
    ]};
    const items={}; row.items.forEach(x=>items[x.dev.id]=x);
    buildWires([row],items,()=>PAD+34).w;
  `,ctx);
  assert.match(result,/B:BUS:N:IN/);
  assert.match(result,/r1:top:3/,'the incoming N bus must reach the RCD input neutral terminal');
  assert.match(result,/B:BUS:N:OUT:r1/,'the RCD output neutral must remain a separate bus');
});

test('на схеме нейтрали выходы разных УЗО изолированы от входной N-шины', () => {
  const ctx = context();
  vm.runInContext(read('src/05_render.js'), ctx);
  const result = vm.runInContext(`
    P={phases:3,rowW:24,built:{devices:[
      {id:'in',kind:'in',pole:4,intro:1},
      {id:'r1',kind:'rcd',pole:4,inA:40,ma:30},
      {id:'a1',kind:'mcb',pole:1,inA:16,ph:0,parent:'r1'},
      {id:'r2',kind:'rcd',pole:4,inA:40,ma:30},
      {id:'a2',kind:'mcb',pole:1,inA:16,ph:1,parent:'r2'}
    ]}};
    const row={items:[
      {dev:P.built.devices[0],x:0,w:4,ri:0},
      {dev:P.built.devices[1],x:4,w:4,ri:0},
      {dev:P.built.devices[2],x:8,w:1,ri:0},
      {dev:P.built.devices[3],x:9,w:4,ri:0},
      {dev:P.built.devices[4],x:13,w:1,ri:0}
    ]};
    const items={}; row.items.forEach(x=>items[x.dev.id]=x);
    buildWires([row],items,()=>PAD+34).w;
  `,ctx);
  assert.match(result,/B:BUS:N:IN/);
  assert.match(result,/B:BUS:N:OUT:r1/);
  assert.match(result,/B:BUS:N:OUT:r2/);
  assert.doesNotMatch(result,/B:BUS:N(?:['"|])/);
});

test('N-ветви группы УЗО сохраняют привязку к шине при переносе детей в следующий ряд', () => {
 const ctx=context();
 vm.runInContext(read('src/05_render.js'),ctx);
 const wires=vm.runInContext(`
  P={phases:3,rowW:8,lines:[
   {id:'l1',threePhase:false},{id:'l2',threePhase:false}
  ],built:{devices:[
   {id:'in',kind:'in',pole:4,intro:1},
   {id:'r1',kind:'rcd',pole:4,inA:40,ma:30},
   {id:'a1',kind:'mcb',pole:1,ph:0,parent:'r1',lineId:'l1'},
   {id:'a2',kind:'mcb',pole:2,ph:1,parent:'r1',lineId:'l2'}
  ]}};
  const rows=[
   {items:[
    {dev:P.built.devices[0],x:0,w:4,ri:0},
    {dev:P.built.devices[1],x:4,w:4,ri:0}
   ]},
   {items:[
    {dev:P.built.devices[2],x:0,w:1,ri:1},
    {dev:P.built.devices[3],x:1,w:2,ri:1}
   ]}
  ];
  const items={};rows.forEach(row=>row.items.forEach(x=>items[x.dev.id]=x));
  buildWires(rows,items,ri=>PAD+ri*RAILH+34).wires
 `,ctx);
 const r1Bus='B:BUS:N:OUT:r1';
 for(const id of ['l1','l2']){
  const endpoint=Array.from(wires).find(w=>w.keys.includes('LINE:N:'+id));
  assert.ok(endpoint,'line '+id+' must have a neutral endpoint');
  const owners=endpoint.keys.filter(k=>k.indexOf('B:BUS:N:OUT:')===0);
  assert.deepEqual(Array.from(owners),[r1Bus],'line '+id+' must belong to exactly one output N bus');
 }
 const topTap=Array.from(wires).find(w=>w.keys.includes(r1Bus)&&w.keys.includes('a2:top:1'));
 assert.ok(topTap,'the 2P breaker N input must be tapped from the RCD bus in the second row');
 const outTap=Array.from(wires).find(w=>w.keys.includes('LINE:N:l2'));
 assert.ok(outTap.keys.includes('a2:bot:1'),'the 2P breaker N output must feed its line marker');
 assert.ok(outTap.keys.includes(r1Bus),'the outgoing neutral must retain the RCD group identity');
 assert.equal(outTap.pts[1][1]-outTap.pts[0][1],8,'the N output marker must start at the lower N terminal');
});

test('нейтраль каждой линии подключается к выходу своего УЗО или дифавтомата', () => {
 const ctx=context();
 vm.runInContext(read('src/05_render.js'),ctx);
 const wires=vm.runInContext(`
  P={phases:3,rowW:24,lines:[
   {id:'l1',threePhase:false},{id:'l2',threePhase:false},
   {id:'l3',threePhase:false},{id:'l4',threePhase:true}
  ],built:{devices:[
   {id:'in',kind:'in',pole:4,intro:1},
   {id:'r1',kind:'rcd',pole:4,inA:40,ma:30},
   {id:'a1',kind:'mcb',pole:1,ph:0,parent:'r1',lineId:'l1'},
   {id:'a2',kind:'mcb',pole:2,ph:1,parent:'r1',lineId:'l2'},
   {id:'rcbo',kind:'rcbo',pole:2,ph:2,lineId:'l3'},
   {id:'r2',kind:'rcd',pole:4,inA:40,ma:30},
   {id:'a3',kind:'mcb',pole:3,parent:'r2',lineId:'l4'}
  ]}};
  const row={items:[
   {dev:P.built.devices[0],x:0,w:4,ri:0},
   {dev:P.built.devices[1],x:4,w:4,ri:0},
   {dev:P.built.devices[2],x:8,w:1,ri:0},
   {dev:P.built.devices[3],x:9,w:2,ri:0},
   {dev:P.built.devices[4],x:11,w:2,ri:0},
   {dev:P.built.devices[5],x:13,w:4,ri:0},
   {dev:P.built.devices[6],x:17,w:3,ri:0}
  ]};
  const items={};row.items.forEach(x=>items[x.dev.id]=x);
  buildWires([row],items,()=>PAD+34).wires
 `,ctx);
 const find=(key)=>Array.from(wires).filter(w=>w.keys.includes(key));
 const onePhase=find('LINE:N:l1');
 assert.equal(onePhase.length,1);
 assert.ok(onePhase[0].keys.includes('B:BUS:N:OUT:r1'),'1P line N must come from its parent RCD output');
 const twoPoleInput=Array.from(wires).find(w=>w.keys.includes('B:BUS:N:OUT:r1')&&w.keys.includes('a2:top:1'));
 assert.ok(twoPoleInput,'2P breaker N input must connect to its parent RCD output bus');
 const twoPoleOutput=find('LINE:N:l2');
 assert.equal(twoPoleOutput.length,1);
 assert.ok(twoPoleOutput[0].keys.includes('a2:bot:1'),'2P line N must leave through the breaker N output pole');
 const rcboOutput=find('LINE:N:l3');
 assert.equal(rcboOutput.length,1);
 assert.ok(rcboOutput[0].keys.includes('B:BUS:N:OUT:rcbo'),'RCBO load-side N must use its own output');
 assert.equal(find('LINE:N:l4').length,0,'a 3P three-phase line must not get an invented neutral');
 for(const key of ['LINE:N:l1','LINE:N:l2','LINE:N:l3']){
  const related=find(key);
  assert.ok(related.every(w=>!w.keys.some(k=>k==='B:BUS:N:OUT:r2')),'neutral paths must not cross between RCD groups');
 }
});

test('номинал 4P УЗО для смешанной группы рассчитывается по наиболее нагруженной фазе', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  const result = vm.runInContext(
    'P={phases:3,kW:30,rowW:36,rows:2,inPoles:4,kmSize:0,rn:0,spd:false,pp:false,sources:[],rooms:[],' +
    'lines:[' +
    '{id:"l3",name:"Трёхфазная нагрузка",w:11000,c:"6",len:10,rcd:30,threePhase:true},' +
    '{id:"l1",name:"Фаза L1",w:3680,c:"2.5",len:10,rcd:30,phase:0},' +
    '{id:"l2",name:"Фаза L2",w:3680,c:"2.5",len:10,rcd:30,phase:1},' +
    '{id:"l4",name:"Фаза L3",w:3680,c:"2.5",len:10,rcd:30,phase:2}]};' +
    'assemble(); [P.built.devices.find(d=>d.kind==="rcd").inA,' +
    'P.built.devices.filter(d=>d.parent).length,crosscheck().filter(x=>x[0]==="e").length]',
    ctx
  );
  assert.deepEqual(Array.from(result), [40, 4, 0]);
});

test('проверка УЗО учитывает трёхполюсный автомат на каждой фазе, а не суммирует три полюса', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  const result = vm.runInContext(
    'P={phases:3,rooms:[],lines:[],built:{cap:36,devices:[' +
    '{id:"r",kind:"rcd",pole:4,inA:40,ma:30},' +
    '{id:"a",kind:"mcb",pole:3,inA:32,parent:"r"},' +
    '{id:"b",kind:"mcb",pole:1,inA:16,parent:"r",ph:0}]}};' +
    'crosscheck().filter(x=>x[0]==="e").map(x=>x[1])',
    ctx
  );
  assert.equal(Array.from(result).length, 1);
  assert.match(String(result[0]), /наиболее нагруженной фазе 48 А/);
});

test('однофазная линия в трёхфазном щите сохраняет двухполюсный дифавтомат и фазу', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  const result = vm.runInContext(
    'P={phases:3,kW:15,rowW:24,rows:2,inPoles:4,kmSize:0,rn:0,spd:false,pp:false,sources:[],rooms:[],' +
    'lines:[{id:"l1",name:"Розетки",w:2300,c:"2.5",len:10,rcd:30,phase:"auto"}]};' +
    'assemble(); P.built.devices.filter(d=>d.lineId==="l1").map(d=>[d.kind,d.pole,d.ph])',
    ctx
  );
  assert.deepEqual(Array.from(result, x => Array.from(x)), [['rcbo',2,0]]);
});


test('для трёхполюсного автомата конечной линии доступны проверенные модели 3P IEK', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  vm.runInContext(read('src/07_app.js'), ctx);
  const models = vm.runInContext('catalogModelsFor({kind:"mcb",pole:3}).map(x=>[x.id,x.poles])', ctx);
  const ids = Array.from(models, x => x[0]);
  const expected = [
    'iek_union_c10_3p','iek_union_c16_3p','iek_union_c20_3p',
    'iek_union_c25_3p','iek_union_c32_3p','iek_union_c50_3p'
  ];
  assert.ok(expected.every(id => Array.from(ids).includes(id)));
  assert.ok(Array.from(models).every(model => model[1] === 3));
});


test('выходная N-шина УЗО продолжается в следующий ряд без объединения с другими группами', () => {
  const ctx = context();
  vm.runInContext(read('src/05_render.js'), ctx);
  const result = vm.runInContext(`
    P={phases:3,rowW:6,built:{devices:[
      {id:'in',kind:'in',pole:4,intro:1},
      {id:'r1',kind:'rcd',pole:4,inA:40,ma:30},
      {id:'a1',kind:'mcb',pole:1,inA:16,ph:0,parent:'r1'},
      {id:'a2',kind:'mcb',pole:1,inA:16,ph:1,parent:'r1'},
      {id:'r2',kind:'rcd',pole:4,inA:40,ma:30},
      {id:'b1',kind:'mcb',pole:1,inA:16,ph:2,parent:'r2'}
    ]}};
    const rows=[
      {items:[
        {dev:P.built.devices[0],x:0,w:4,ri:0},
        {dev:P.built.devices[1],x:4,w:4,ri:0},
        {dev:P.built.devices[2],x:8,w:1,ri:0}
      ]},
      {items:[
        {dev:P.built.devices[3],x:0,w:1,ri:1},
        {dev:P.built.devices[4],x:1,w:4,ri:1},
        {dev:P.built.devices[5],x:5,w:1,ri:1}
      ]}
    ];
    const items={}; rows.forEach(row=>row.items.forEach(x=>items[x.dev.id]=x));
    buildWires(rows,items,ri=>PAD+ri*RAILH+34).w;
  `,ctx);
  assert.match(result,/B:BUS:N:OUT:r1/);
  assert.match(result,/B:BUS:N:OUT:r2/);
  assert.match(result,/B:BUS:N:IN/);
  const r1Paths=[...result.matchAll(/data-t="[^"]*B:BUS:N:OUT:r1[^"]*" d="([^"]*)"/g)].map(x=>x[1]);
  assert.ok(r1Paths.some(d=>d.includes(' L ')), 'RCD r1 must have a routed output-neutral path');
  assert.doesNotMatch(result,/B:BUS:N:OUT:r1[^"]*B:BUS:N:OUT:r2/);
});


test('перетаскивание не отделяет автомат от родительского УЗО при изменении порядка устройств', () => {
  const ctx = context();
  vm.runInContext(read('src/05_render.js'), ctx);
  const result = vm.runInContext(`
    P={rowW:12,built:{devices:[
      {id:'a',kind:'mcb',pole:1,parent:'r'},
      {id:'other',kind:'mcb',pole:1},
      {id:'r',kind:'rcd',pole:4},
      {id:'b',kind:'mcb',pole:1,parent:'r'}
    ]}};
    devW=d=>d.kind==='rcd'?4:1;
    railLayout().map(row=>row.items.map(x=>x.dev.id))
  `,ctx);
  const ids=Array.from(result).flatMap(row=>Array.from(row));
  assert.deepEqual(ids,['other','r','a','b']);
  assert.equal(ids.filter(id=>id==='a').length,1);
  assert.equal(ids.filter(id=>id==='b').length,1);
});


test('реальный pointer drag сохраняет автомат в группе УЗО и перестраивает схему', () => {
  const listeners = {};
  const docListeners = {};
  let renderCount = 0, saveCount = 0;
  const makeNode = (id, x) => ({
    dataset: {id, x:String(x), y:'100'}, style: {}, handlers: {},
    addEventListener(name, fn) { this.handlers[name] = fn; },
    closest(selector) { return selector === '.mod' ? this : null; }
  });
  const nodes = ['a','other','r','b'].map((id,i)=>makeNode(id,i*2));
  const svg = {
    handlers: {},
    querySelectorAll(selector) {
      if(selector === '.term-hit') return [];
      if(selector === '.mod') return nodes;
      return [];
    },
    addEventListener(name, fn) { this.handlers[name] = fn; },
    getBoundingClientRect() { return {left:0,top:0}; },
    appendChild(node) { this.ghost = node; }
  };
  const document = {
    querySelector(selector) { return selector === '#shield svg' ? svg : null; },
    addEventListener(name, fn) { docListeners[name] = fn; },
    removeEventListener(name) { delete docListeners[name]; },
    createElementNS() {
      return {attrs:{},setAttribute(k,v){this.attrs[k]=v;},remove(){this.removed=true;}};
    },
    elementFromPoint() { return nodes[1]; }
  };
  const ctx = context({document});
  vm.runInContext(read('src/05_render.js'), ctx);
  vm.runInContext(`
    P={rowW:12,rows:2,built:{devices:[
      {id:'a',kind:'mcb',pole:1,parent:'r'},
      {id:'other',kind:'mcb',pole:1},
      {id:'r',kind:'rcd',pole:4},
      {id:'b',kind:'mcb',pole:1,parent:'r'}
    ]}};
    devW=d=>d.kind==='rcd'?4:1;
    renderShield=()=>{renderCount++};
    save=()=>{saveCount++};
  `,ctx);
  ctx.renderCount = 0;
  ctx.saveCount = 0;
  vm.runInContext('bindShieldDnD()',ctx);
  nodes[0].handlers.pointerdown({
    button:0,isPrimary:true,pointerId:7,preventDefault(){},clientX:10,clientY:10
  });
  assert.equal(typeof docListeners.pointermove,'function');
  docListeners.pointermove({pointerId:8,clientX:1,clientY:1});
  assert.equal(svg.ghost,undefined,'a second pointer must not control the active drag');
  docListeners.pointermove({pointerId:7,clientX:12,clientY:11});
  assert.equal(svg.ghost,undefined,'small finger movement must not start an accidental drag');
  docListeners.pointermove({pointerId:7,clientX:200,clientY:100});
  assert.equal(svg.ghost.attrs.x, String(44+2*26-1.5), 'preview must align with the hovered module insertion edge');
  assert.equal(svg.ghost.attrs.y, '100', 'preview must use the target module row, not pointer coordinates');
  assert.equal(svg.ghost.attrs.width, '3', 'preview must be an insertion marker, not a guessed module position');
  docListeners.pointerup({pointerId:8});
  assert.equal(typeof docListeners.pointerup,'function','a second pointer must not finish the active drag');
  docListeners.pointerup({pointerId:7});
  const state=vm.runInContext(`
    ({
      order:P.built.devices.map(d=>d.id),
      rows:railLayout().map(row=>row.items.map(it=>it.dev.id))
    })
  `,ctx);
  assert.deepEqual(Array.from(state.order),['other','a','r','b']);
  assert.deepEqual(Array.from(state.rows).map(row=>Array.from(row)),[['other','r','a','b']]);
  assert.equal(ctx.renderCount,1,'drag must redraw the shield and its wire routes');
  assert.equal(ctx.saveCount,1,'drag must persist the new device order');
  assert.equal(svg.ghost.removed,true,'drag preview must be removed after drop');
});



test('касание клеммы выбирает её без запуска перетаскивания аппарата', () => {
  const docListeners = {};
  let renderCount = 0, prevented = false, stopped = false;
  const terminal = {
    dataset: {key:'device:top:0'},
    addEventListener(name, fn) { this.handlers = this.handlers || {}; this.handlers[name] = fn; }
  };
  const module = {
    dataset: {id:'device'},
    handlers: {},
    addEventListener(name, fn) { this.handlers[name] = fn; }
  };
  const svg = {
    querySelectorAll(selector) {
      if(selector === '.term-hit') return [terminal];
      if(selector === '.mod') return [module];
      return [];
    },
    addEventListener() {}
  };
  const document = {
    querySelector(selector) { return selector === '#shield svg' ? svg : null; },
    addEventListener(name, fn) { docListeners[name] = fn; },
    removeEventListener(name) { delete docListeners[name]; }
  };
  const ctx = context({document});
  vm.runInContext(read('src/05_render.js'), ctx);
  vm.runInContext(`
    selTerm=null;
    renderShield=()=>{renderCount++};
  `,ctx);
  ctx.renderCount=0;
  vm.runInContext('bindShieldDnD()',ctx);
  module.handlers.pointerdown({
    target:{closest(selector){return selector==='.term-hit'?terminal:null;}},
    button:0,isPrimary:true,pointerId:3,clientX:10,clientY:10,
    preventDefault(){prevented=true;}
  });
  assert.equal(prevented,false,'terminal tap must not be cancelled by module drag');
  assert.equal(docListeners.pointermove,undefined,'terminal tap must not start a drag session');
  terminal.handlers.click({stopPropagation(){stopped=true;}});
  assert.equal(stopped,true,'terminal click must not bubble to module selection');
  assert.equal(vm.runInContext('selTerm',ctx),'device:top:0');
  assert.equal(ctx.renderCount,1,'terminal selection must redraw wire highlighting');
});


test('многорядная разводка не заводит прямые участки проводов внутрь корпусов аппаратов', () => {
  const ctx = context();
  vm.runInContext(read('src/05_render.js'), ctx);
  const result = vm.runInContext(`
    P={phases:3,rowW:15,built:{devices:[
      {id:'in',kind:'in',pole:4,intro:1},
      {id:'r1',kind:'rcd',pole:4,inA:40,ma:30},
      {id:'a1',kind:'mcb',pole:1,inA:16,ph:0,parent:'r1'},
      {id:'a2',kind:'mcb',pole:1,inA:16,ph:1,parent:'r1'},
      {id:'r2',kind:'rcd',pole:4,inA:40,ma:30},
      {id:'b1',kind:'mcb',pole:1,inA:16,ph:2,parent:'r2'}
    ]}};
    const rows=[
      {items:[
        {dev:P.built.devices[0],x:0,w:4,ri:0},
        {dev:P.built.devices[1],x:4,w:4,ri:0},
        {dev:P.built.devices[2],x:8,w:1,ri:0}
      ]},
      {items:[
        {dev:P.built.devices[3],x:0,w:1,ri:1},
        {dev:P.built.devices[4],x:1,w:4,ri:1},
        {dev:P.built.devices[5],x:5,w:1,ri:1}
      ]}
    ];
    const items={}; rows.forEach(row=>row.items.forEach(x=>items[x.dev.id]=x));
    const routed=buildWires(rows,items,ri=>PAD+ri*RAILH+34).wires;
    const bands=rows.flatMap((row,ri)=>row.items.map(it=>({
      id:it.dev.id,x0:PAD+it.x*MW,x1:PAD+(it.x+it.w)*MW-3,
      y0:PAD+ri*RAILH+34,y1:PAD+ri*RAILH+34+MH
    })));
    const hits=[];
    for(const wire of routed) for(let i=0;i<wire.pts.length-1;i++){
      const a=wire.pts[i],b=wire.pts[i+1];
      for(const box of bands){
        const insideX=x=>x>box.x0+0.5&&x<box.x1-0.5;
        const insideY=y=>y>box.y0+0.5&&y<box.y1-0.5;
        if(Math.abs(a[1]-b[1])<0.01&&insideY(a[1])&&
           Math.max(Math.min(a[0],b[0]),box.x0)<Math.min(Math.max(a[0],b[0]),box.x1))
          hits.push({device:box.id,segment:[a,b]});
        if(Math.abs(a[0]-b[0])<0.01&&insideX(a[0])&&
           Math.max(Math.min(a[1],b[1]),box.y0)<Math.min(Math.max(a[1],b[1]),box.y1))
          hits.push({device:box.id,segment:[a,b]});
      }
    }
    hits
  `,ctx);
  assert.deepEqual(Array.from(result), [], 'wire segments must remain outside device bodies');
});

test('изолированные N-шины разных групп не пересекаются при многорядной разводке', () => {
  const ctx = context();
  vm.runInContext(read('src/05_render.js'), ctx);
  const result = vm.runInContext(`
    P={phases:3,rowW:6,built:{devices:[
      {id:'in',kind:'in',pole:4,intro:1},
      {id:'r1',kind:'rcd',pole:4,inA:40,ma:30},
      {id:'a1',kind:'mcb',pole:1,inA:16,ph:0,parent:'r1'},
      {id:'a2',kind:'mcb',pole:1,inA:16,ph:1,parent:'r1'},
      {id:'r2',kind:'rcd',pole:4,inA:40,ma:30},
      {id:'b1',kind:'mcb',pole:1,inA:16,ph:2,parent:'r2'}
    ]}};
    const rows=[
      {items:[
        {dev:P.built.devices[0],x:0,w:4,ri:0},
        {dev:P.built.devices[1],x:4,w:4,ri:0},
        {dev:P.built.devices[2],x:8,w:1,ri:0}
      ]},
      {items:[
        {dev:P.built.devices[3],x:0,w:1,ri:1},
        {dev:P.built.devices[4],x:1,w:4,ri:1},
        {dev:P.built.devices[5],x:5,w:1,ri:1}
      ]}
    ];
    const items={}; rows.forEach(row=>row.items.forEach(x=>items[x.dev.id]=x));
    const routed=buildWires(rows,items,ri=>PAD+ri*RAILH+34).wires;
    const neutral=routed.filter(w=>w.pts.length>1&&w.keys.some(k=>k.startsWith('B:BUS:N:')));
    const busOf=w=>w.keys.find(k=>k.startsWith('B:BUS:N:'));
    const between=(v,a,b)=>v>=Math.min(a,b)-0.01&&v<=Math.max(a,b)+0.01;
    const intersects=(a,b,c,d)=>{
      const ah=Math.abs(a[1]-b[1])<0.01, ch=Math.abs(c[1]-d[1])<0.01;
      if(ah&&ch) return Math.abs(a[1]-c[1])<0.01&&
        Math.max(Math.min(a[0],b[0]),Math.min(c[0],d[0]))<=
        Math.min(Math.max(a[0],b[0]),Math.max(c[0],d[0]))+0.01;
      if(!ah&&!ch) return Math.abs(a[0]-c[0])<0.01&&
        Math.max(Math.min(a[1],b[1]),Math.min(c[1],d[1]))<=
        Math.min(Math.max(a[1],b[1]),Math.max(c[1],d[1]))+0.01;
      const h=ah?{p:a,q:b}:{p:c,q:d};
      const v=ah?{p:c,q:d}:{p:a,q:b};
      return between(v.p[0],h.p[0],h.q[0])&&between(h.p[1],v.p[1][1],v.q[1]);
    };
    const collisions=[];
    for(let i=0;i<neutral.length;i++) for(let j=i+1;j<neutral.length;j++){
      if(busOf(neutral[i])===busOf(neutral[j])) continue;
      for(let a=0;a<neutral[i].pts.length-1;a++) for(let b=0;b<neutral[j].pts.length-1;b++){
        if(intersects(neutral[i].pts[a],neutral[i].pts[a+1],neutral[j].pts[b],neutral[j].pts[b+1]))
          collisions.push({first:busOf(neutral[i]),second:busOf(neutral[j]),
            segments:[neutral[i].pts[a],neutral[i].pts[a+1],neutral[j].pts[b],neutral[j].pts[b+1]]});
      }
    }
    collisions
  `,ctx);
  assert.deepEqual(Array.from(result), [], 'different neutral buses must not touch or cross');
});


test('pointercancel отменяет перетаскивание без перестановки, сохранения и утечки предпросмотра', () => {
  const docListeners = {};
  let renderCount = 0, saveCount = 0;
  const makeNode = (id, x) => ({
    dataset:{id,x:String(x),y:'100'},style:{},handlers:{},
    addEventListener(name,fn){this.handlers[name]=fn;},
    closest(selector){return selector==='.mod'?this:null;}
  });
  const nodes=[makeNode('a',0),makeNode('b',2)];
  const svg={
    querySelectorAll(selector){return selector==='.mod'?nodes:[];},
    addEventListener(){},
    appendChild(node){this.ghost=node;}
  };
  const document={
    querySelector(selector){return selector==='#shield svg'?svg:null;},
    addEventListener(name,fn){docListeners[name]=fn;},
    removeEventListener(name){delete docListeners[name];},
    createElementNS(){return {attrs:{},setAttribute(k,v){this.attrs[k]=v;},remove(){this.removed=true;}};},
    elementFromPoint(){return nodes[1];}
  };
  const ctx=context({document});
  vm.runInContext(read('src/05_render.js'),ctx);
  vm.runInContext(`
    P={rowW:12,rows:2,built:{devices:[{id:'a',kind:'mcb'},{id:'b',kind:'mcb'}]}};
    renderShield=()=>{renderCount++}; save=()=>{saveCount++};
  `,ctx);
  vm.runInContext('bindShieldDnD()',ctx);
  nodes[0].handlers.pointerdown({button:0,isPrimary:true,pointerId:5,preventDefault(){}});
  docListeners.pointermove({pointerId:5,clientX:100,clientY:100});
  assert.ok(svg.ghost,'preview should appear while hovering a drop target');
  docListeners.pointercancel({pointerId:6});
  assert.equal(typeof docListeners.pointercancel,'function','a second pointer must not cancel the active drag');
  docListeners.pointercancel({pointerId:5});
  const order=vm.runInContext('P.built.devices.map(d=>d.id)',ctx);
  assert.deepEqual(Array.from(order),['a','b']);
  assert.equal(renderCount,0,'cancel must not redraw');
  assert.equal(saveCount,0,'cancel must not save');
  assert.equal(svg.ghost.removed,true,'cancel must remove preview');
  assert.equal(nodes[1].style.outline,'','cancel must clear target highlight');
  assert.equal(Object.keys(docListeners).length,0,'cancel must remove all document listeners');
});


test('сборка экранирует закрывающие script-теги внутри встроенного JavaScript', () => {
  const build = read('build.js');
  assert.match(build, /sourceJs\.replace/);
  const parts = [
    '03_data.js','equipment-catalog.js','svg-catalog.js','global-rules-loader.js',
    '04_calc.js','05_render.js','06_ui.js','07_app.js','08_main.js','09_catalog-validation.js'
  ];
  const sourceJs = parts.map(file => read('src/' + file)).join('\n') + '\n';
  const safeJs = sourceJs.replace(/<\/script/gi, '<\\/script');
  assert.ok((sourceJs.match(/<\/script/gi) || []).length > 0, 'fixture must contain a closing script sequence');
  assert.equal((safeJs.match(/<\/script/gi) || []).length, 0, 'inline script must not contain raw closing script tags');
  assert.match(safeJs, /<\\\/script>/i, 'the escaped example remains readable in the source');
});

test('мобильная компоновка освобождает место для схемы и панели свойств', () => {
  const css = read('src/01_head.html');
  assert.match(css, /@media\s*\(max-width:\s*760px\)/);
  assert.match(css, /\.top-block\{[^}]*flex-wrap:wrap/);
  assert.match(css, /\.top-btns\{[^}]*overflow-x:auto/);
  assert.match(css, /main\{padding:116px 10px 28px\}/);
  assert.match(css, /\.props\{position:static;float:none;width:auto/);
  assert.match(css, /\.shield-wrap\{max-height:70vh;padding:8px/);
  assert.match(css, /@media\s*\(min-width:\s*761px\)\s*and\s*\(max-width:\s*1100px\)/);
});


test('смешанная группа под 4P УЗО сохраняет отдельные 3P и однофазные автоматы с фазами', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  const result = vm.runInContext(
    'P={phases:3,kW:30,rowW:36,rows:2,inPoles:4,kmSize:0,rn:0,spd:false,pp:false,sources:[],rooms:[],' +
    'lines:[' +
    '{id:"l3",name:"Трёхфазная нагрузка",w:11000,c:"6",len:10,rcd:30,threePhase:true},' +
    '{id:"l1",name:"Фаза L1",w:3680,c:"2.5",len:10,rcd:30,phase:0},' +
    '{id:"l2",name:"Фаза L2",w:3680,c:"2.5",len:10,rcd:30,phase:1},' +
    '{id:"l4",name:"Фаза L3",w:3680,c:"2.5",len:10,rcd:30,phase:2}]};' +
    'assemble(); ({rcd:P.built.devices.filter(d=>d.kind==="rcd").map(d=>[d.pole,d.inA]),' +
    'children:P.built.devices.filter(d=>d.parent).map(d=>[d.lineId,d.kind,d.pole,d.ph]),' +
    'errors:crosscheck().filter(x=>x[0]==="e")})',
    ctx
  );
  assert.deepEqual(Array.from(result.rcd, x => Array.from(x)), [[4,40]]);
  assert.deepEqual(
    Array.from(result.children, x => Array.from(x)).sort((a,b)=>a[0].localeCompare(b[0])),
    [['l1','mcb',1,0],['l2','mcb',1,1],['l3','mcb',3,null],['l4','mcb',1,2]]
  );
  assert.deepEqual(Array.from(result.errors), []);
});

test('проверка выявляет неправильные полюса и неназначенную фазу в смешанной группе', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  const errors = vm.runInContext(
    'P={phases:3,rooms:[],lines:[' +
    '{id:"l3",name:"Трёхфазная нагрузка",threePhase:true,w:11000,c:"6"},' +
    '{id:"l1",name:"Однофазная линия",w:2300,c:"2.5"}],' +
    'built:{cap:36,used:8,devices:[' +
    '{id:"r",kind:"rcd",pole:4,inA:40,ma:30},' +
    '{id:"a3",kind:"mcb",pole:1,inA:16,lineId:"l3",parent:"r",ph:0},' +
    '{id:"a1",kind:"mcb",pole:1,inA:16,lineId:"l1",parent:"r",ph:null}]}};' +
    'crosscheck().filter(x=>x[0]==="e").map(x=>x[1])',
    ctx
  );
  const messages = Array.from(errors);
  assert.equal(messages.length, 3);
  assert.ok(messages.some(x => x.includes('нужен автомат 3P или 4P')));
  assert.ok(messages.some(x => x.includes('не должен быть закреплён за одной фазой')));
  assert.ok(messages.some(x => x.includes('нужно назначить фазу')));
});

test('двухполюсное УЗО в трёхфазном щите требует фазу и не принимает трёхфазную линию', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  const errors = vm.runInContext(
    'P={phases:3,rooms:[],lines:[' +
    '{id:"l3",name:"Трёхфазная нагрузка",threePhase:true,w:11000,c:"6"},' +
    '{id:"l1",name:"Однофазная линия",w:2300,c:"2.5"}],' +
    'built:{cap:36,used:8,devices:[' +
    '{id:"r",kind:"rcd",pole:2,inA:40,ma:30,ph:0},' +
    '{id:"a3",kind:"mcb",pole:3,inA:16,lineId:"l3",parent:"r"},' +
    '{id:"a1",kind:"mcb",pole:1,inA:16,lineId:"l1",parent:"r",ph:0}]}};' +
    'crosscheck().filter(x=>x[0]==="e").map(x=>x[1])',
    ctx
  );
  const messages = Array.from(errors);
  assert.equal(messages.length, 1);
  assert.ok(messages[0].includes('трёхфазную линию нельзя подключить под двухполюсное УЗО'));
});

test('двухполюсное УЗО без фазы получает ошибку', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  const errors = vm.runInContext(
    'P={phases:3,rooms:[],lines:[{id:"l1",name:"Розетки",w:2300,c:"2.5"}],' +
    'built:{cap:36,devices:[{id:"r",kind:"rcd",pole:2,inA:40,ma:30},' +
    '{id:"a1",kind:"mcb",pole:1,inA:16,lineId:"l1",parent:"r",ph:0}]}};' +
    'crosscheck().filter(x=>x[0]==="e").map(x=>x[1])',
    ctx
  );
  assert.ok(Array.from(errors).some(x => x.includes('двухполюсному УЗО')));
});


test('панель выбора модели автомата открывается для 1P и 3P без ошибки области видимости', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  vm.runInContext(read('src/07_app.js'), ctx);
  vm.runInContext('esc=value=>String(value)', ctx);
  const result = vm.runInContext(
    '[catalogModelField({kind:"mcb",pole:1}).includes("совпадающей категорией"),' +
    'catalogModelField({kind:"mcb",pole:3}).includes("модели 3P из каталога вводных автоматов")]',
    ctx
  );
  assert.deepEqual(Array.from(result), [true, true]);
});


test('проверка селективности не считает разницу номиналов доказательством селективности', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const result = vm.runInContext(
    'SB.validateLayout({phases:1,devices:[' +
    '{id:"main",category:SB.categories.MAIN_BREAKER,rated_current:63},' +
    '{id:"group",category:SB.categories.GROUP_BREAKER,rated_current:16}],lines:[]})' +
    '.filter(x=>x.code==="selectivity").map(x=>x.severity)',
    ctx
  );
  assert.deepEqual(Array.from(result), ['warning']);
});

test('проверка селективности выдаёт ошибку, если вводной номинал не выше группового', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const result = vm.runInContext(
    'SB.validateLayout({phases:1,devices:[' +
    '{id:"main",category:SB.categories.MAIN_BREAKER,rated_current:25},' +
    '{id:"group",category:SB.categories.GROUP_BREAKER,rated_current:32}],lines:[]})' +
    '.filter(x=>x.code==="selectivity").map(x=>x.severity)',
    ctx
  );
  assert.deepEqual(Array.from(result), ['error']);
});


test('импорт JSON принимает корректный проект старого формата', () => {
  const ctx = context();
  vm.runInContext(read('src/08_main.js'), ctx);
  const result = vm.runInContext(
    'parseProjectJson(JSON.stringify({lines:[{id:"l1"}]}))',
    ctx
  );
  assert.equal(result.lines.length, 1);
});

test('импорт JSON отклоняет неверную структуру до замены проекта', () => {
  const ctx = context();
  vm.runInContext(read('src/08_main.js'), ctx);
  const errors = vm.runInContext(
    '[{lines:{}} ,{lines:[],rooms:{}},{lines:[],built:{devices:{}}},' +
    '{lines:[null]}].map(x=>{try{parseProjectJson(JSON.stringify(x));return false;}catch(e){return true;}})',
    ctx
  );
  assert.deepEqual(Array.from(errors), [true,true,true,true]);
});

test('импорт JSON сохраняет вложенные аппараты и проверяет их записи', () => {
  const ctx = context();
  vm.runInContext(read('src/08_main.js'), ctx);
  const result = vm.runInContext(
    'parseProjectJson(JSON.stringify({lines:[],rooms:[],sources:[],' +
    'built:{devices:[{id:"x12",kind:"mcb"}]}})).built.devices[0].id',
    ctx
  );
  assert.equal(result, 'x12');
  const invalid = vm.runInContext(
    '(()=>{try{parseProjectJson(JSON.stringify({lines:[],built:{devices:[null]}}));return false;}catch(e){return true;}})()',
    ctx
  );
  assert.equal(invalid, true);
});


test('адаптер передаёт выбранную модель автомата в валидатор каталога', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  vm.runInContext(read('src/global-rules-loader.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  vm.runInContext(read('src/09_catalog-validation.js'), ctx);
  const result = vm.runInContext(
    'P={phases:1,rooms:[],lines:[{id:"l1",name:"Проверочная линия",cat:"light",w:300,c:"1.0",len:10,rcd:30,room:"r1"}],' +
    'built:{cap:24,devices:[{id:"main",kind:"in",inA:40,pole:2},{id:"a1",kind:"mcb",pole:1,inA:16,lineId:"l1",catalogId:"iek_va47_c16_1p"}]}};' +
    'var input=buildCatalogValidationInput(P);' +
    '[input.lines[0].breaker_id,SB.getById(input.lines[0].breaker_id).rated_current,' +
    'SB.validateLayout(input).some(x=>x.code==="cable_section")]',
    ctx
  );
  assert.deepEqual(Array.from(result), ['iek_va47_c16_1p', 16, true]);
});


test('список моделей сначала показывает проверенные записи и сортирует их по номиналу', () => {
  const ctx = context();
  vm.runInContext(read('src/07_app.js'), ctx);
  vm.runInContext(`
    SB={
      categories:{GROUP_BREAKER:'group_breaker',MAIN_BREAKER:'main_breaker'},
      byCategory(category){
        return category==='group_breaker'?[
          {id:'u32',poles:1,rated_current:32,data_status:'unverified',name:'U32'},
          {id:'v20',poles:1,rated_current:20,data_status:'verified',name:'V20'},
          {id:'v10',poles:1,rated_current:10,data_status:'verified',name:'V10'}
        ]:[];
      }
    };
  `,ctx);
  const ids=vm.runInContext('catalogModelsFor({kind:"mcb",pole:1}).map(x=>x.id)',ctx);
  assert.deepEqual(Array.from(ids),['v10','v20','u32']);
});


test('предварительный подбор автомата фильтрует по току, кабелю, полюсам и подтверждённости', () => {
 const ctx=context();
 vm.runInContext(read('src/03_data.js'),ctx);
 vm.runInContext(read('src/equipment-catalog.js'),ctx);
 vm.runInContext(read('src/04_calc.js'),ctx);
 vm.runInContext(read('src/07_app.js'),ctx);
 const result=vm.runInContext(`
  P={phases:1};
  var line={w:2300,c:'2.5',threePhase:false};
  var pick=breakerRecommendationsForLine(line,1);
  [pick.current,pick.minimum,pick.allowed,pick.models.map(x=>x.id),
   pick.models.every(x=>x.data_status==='verified'&&x.poles===1)]
 `,ctx);
  assert.equal(result[0],10);
  assert.equal(result[1],10);
  assert.equal(result[2],16);
  assert.deepEqual(Array.from(result[3]),['iek_union_c10_1p','iek_va47_c16_1p']);
 assert.equal(result[4],true);
});

test('предварительный подбор не рекомендует модели при неизвестном сечении', () => {
 const ctx=context();
 vm.runInContext(read('src/equipment-catalog.js'),ctx);
 vm.runInContext(read('src/07_app.js'),ctx);
 vm.runInContext('lineCurrent=()=>10; var pick=breakerRecommendationsForLine({w:2300,c:"99"},1)',ctx);
 assert.equal(vm.runInContext('pick.models.length',ctx),0);
 assert.match(vm.runInContext('pick.reason',ctx),/нет токового ограничения/);
});


test('адаптер передаёт реальные характеристики выбранных моделей УЗО и автомата', () => {
 const ctx=context();
 vm.runInContext(read('src/03_data.js'),ctx);
 vm.runInContext(read('src/equipment-catalog.js'),ctx);
 vm.runInContext(read('src/04_calc.js'),ctx);
 vm.runInContext(read('src/09_catalog-validation.js'),ctx);
 const result=vm.runInContext(`
  P={phases:1,rooms:[],lines:[{id:'l1',name:'Розетки',cat:'sock',w:2300,c:'2.5',len:10,rcd:30,room:'r1'}],
   built:{cap:24,devices:[
    {id:'main',kind:'in',inA:40,pole:2},
    {id:'r',kind:'rcd',inA:25,ma:10,pole:2,catalogId:'iek_vd1_40_30a'},
    {id:'a1',kind:'mcb',pole:1,inA:20,lineId:'l1',parent:'r',catalogId:'iek_va47_c16_1p'}
   ]}};
  var input=buildCatalogValidationInput(P);
  var r=input.devices.find(x=>x.id==='r');
  var a=input.devices.find(x=>x.id==='a1');
  [input.lines[0].rcd_type,input.lines[0].rcd_rated_current,input.lines[0].rcd_diff_current,input.lines[0].breaker_current,
   r.catalog_id,r.diff_type,a.catalog_id,a.rated_current,a.poles,
   SB.validateLayout(input).filter(x=>x.code==='rcd_type_ac').length]
 `,ctx);
 assert.deepEqual(Array.from(result),['A',40,30,16,'iek_vd1_40_30a','A','iek_va47_c16_1p',16,1,0]);
});


test('адаптер передаёт тип AC выбранного УЗО и запускает профильное предупреждение', () => {
 const ctx=context();
 vm.runInContext(read('src/03_data.js'),ctx);
 vm.runInContext(read('src/equipment-catalog.js'),ctx);
 vm.runInContext(read('src/04_calc.js'),ctx);
 vm.runInContext(read('src/09_catalog-validation.js'),ctx);
 const result=vm.runInContext(`
  P={phases:3,rooms:[],lines:[{id:'l1',name:'Трёхфазная нагрузка',cat:'power',w:11000,c:'6',len:10,rcd:30,threePhase:true}],
   built:{cap:24,devices:[
    {id:'r',kind:'rcd',inA:40,ma:30,pole:4,catalogId:'iek_union_vd1_40_30_ac_4p'},
    {id:'a1',kind:'mcb',pole:3,inA:16,lineId:'l1',parent:'r'}
   ]}};
  [buildCatalogValidationInput(P).lines[0].rcd_type,
   validateCatalogProject(P).filter(x=>x.code==='rcd_type_ac').length]
 `,ctx);
 assert.deepEqual(Array.from(result),['AC',1]);
});



test('входная N подключается к первому 4P аппарату после вводного автомата 3P', () => {
 const ctx=context();
 vm.runInContext(read('src/05_render.js'),ctx);
 const result=vm.runInContext(`
  P={phases:3,rowW:24,built:{devices:[
   {id:'main3p',kind:'in',pole:3,intro:1},
   {id:'relay4p',kind:'rn',pole:4,intro:1},
   {id:'rcd4p',kind:'rcd',pole:4,parent:null},
   {id:'load',kind:'mcb',pole:1,ph:0,parent:'rcd4p'}
  ]}};
  const row={items:[
   {dev:P.built.devices[0],x:0,w:3,ri:0},
   {dev:P.built.devices[1],x:3,w:2,ri:0},
   {dev:P.built.devices[2],x:5,w:4,ri:0},
   {dev:P.built.devices[3],x:9,w:1,ri:0}
  ]};
  const items={};row.items.forEach(x=>items[x.dev.id]=x);
  buildWires([row],items,()=>PAD+34).wires;
 `,ctx);
 const supply=Array.from(result).find(w=>w.keys.includes('B:BUS:N:SUPPLY'));
 assert.ok(supply,'a distinct incoming N supply path must exist');
 assert.ok(supply.keys.includes('relay4p:top:3'),'supply must reach the first N-capable intro device');
 assert.ok(!supply.keys.includes('main3p:top:3'),'a 3P device has no N terminal');
 const output=Array.from(result).find(w=>w.keys.includes('B:BUS:N:IN'));
 assert.ok(output,'downstream N distribution must remain separate');
 assert.ok(output.keys.includes('relay4p:bot:3'),'downstream N must leave from the last N-capable intro device');
});



test('при вводном автомате 4P входная N проходит через его верхнюю клемму', () => {
 const ctx=context();
 vm.runInContext(read('src/05_render.js'),ctx);
 const result=vm.runInContext(`
  P={phases:3,rowW:24,built:{devices:[
   {id:'main4p',kind:'in',pole:4,intro:1},
   {id:'r1',kind:'rcd',pole:4},
   {id:'a1',kind:'mcb',pole:1,ph:0,parent:'r1'}
  ]}};
  const row={items:[
   {dev:P.built.devices[0],x:0,w:4,ri:0},
   {dev:P.built.devices[1],x:4,w:4,ri:0},
   {dev:P.built.devices[2],x:8,w:1,ri:0}
  ]};
  const items={};row.items.forEach(x=>items[x.dev.id]=x);
  buildWires([row],items,()=>PAD+34).wires;
 `,ctx);
 const supply=Array.from(result).find(w=>w.keys.includes('B:BUS:N:SUPPLY'));
 assert.ok(supply);
 assert.ok(supply.keys.includes('main4p:top:3'));
 const downstream=Array.from(result).find(w=>w.keys.includes('B:BUS:N:IN'));
 assert.ok(downstream);
 assert.ok(downstream.keys.includes('main4p:bot:3'));
});


test('выходная N дифавтомата имеет собственную шину и не объединяется с N-входом', () => {
 const ctx=context();
 vm.runInContext(read('src/05_render.js'),ctx);
 const result=vm.runInContext(`
  P={phases:3,rowW:24,built:{devices:[
   {id:'in',kind:'in',pole:4,intro:1},
   {id:'rcbo1',kind:'rcbo',pole:2,inA:16,ma:30,ph:0},
   {id:'r1',kind:'rcd',pole:4,inA:40,ma:30},
   {id:'a1',kind:'mcb',pole:1,inA:16,ph:1,parent:'r1'}
  ]}};
  const row={items:[
   {dev:P.built.devices[0],x:0,w:4,ri:0},
   {dev:P.built.devices[1],x:4,w:2,ri:0},
   {dev:P.built.devices[2],x:6,w:4,ri:0},
   {dev:P.built.devices[3],x:10,w:1,ri:0}
  ]};
  const items={};row.items.forEach(x=>items[x.dev.id]=x);
  buildWires([row],items,()=>PAD+34).wires;
 `,ctx);
 const incoming=Array.from(result).filter(w=>w.keys.includes('B:BUS:N:IN'));
 const outgoing=Array.from(result).find(w=>w.keys.includes('B:BUS:N:OUT:rcbo1'));
 assert.ok(incoming.some(w=>w.keys.includes('rcbo1:top:1')),
  'incoming N must reach the RCBO upper neutral terminal');
 assert.ok(outgoing,'the RCBO must have its own outgoing neutral bus');
 assert.ok(outgoing.keys.includes('rcbo1:bot:1'));
 assert.ok(!outgoing.keys.includes('B:BUS:N:IN'),
  'the RCBO output must not share the incoming N bus key');
 assert.ok(!outgoing.keys.includes('B:BUS:N:OUT:r1'),
  'the RCBO output must not share another RCD output bus');
});


test('входная нейтраль последовательно проходит через несколько вводных аппаратов с N-полюсом', () => {
 const ctx=context();
 vm.runInContext(read('src/05_render.js'),ctx);
 const result=vm.runInContext(`
  P={phases:3,rowW:24,built:{devices:[
   {id:'main',kind:'in',pole:4,intro:1},
   {id:'relay',kind:'rn',pole:4,intro:1},
   {id:'r1',kind:'rcd',pole:4,inA:40,ma:30},
   {id:'a1',kind:'mcb',pole:1,inA:16,ph:0,parent:'r1'}
  ]}};
  const row={items:[
   {dev:P.built.devices[0],x:0,w:4,ri:0},
   {dev:P.built.devices[1],x:4,w:4,ri:0},
   {dev:P.built.devices[2],x:8,w:4,ri:0},
   {dev:P.built.devices[3],x:12,w:1,ri:0}
  ]};
  const items={};row.items.forEach(x=>items[x.dev.id]=x);
  buildWires([row],items,()=>PAD+34).wires;
 `,ctx);
 const supply=Array.from(result).find(w=>w.keys.includes('B:BUS:N:SUPPLY'));
 assert.ok(supply&&supply.keys.includes('main:top:3'));
 const chain=Array.from(result).find(w=>w.keys.includes('main:bot:3')&&w.keys.includes('relay:top:3'));
 assert.ok(chain,'N must continue from the first 4P device output to the next 4P device input');
 const downstream=Array.from(result).find(w=>w.keys.includes('B:BUS:N:IN'));
 assert.ok(downstream&&downstream.keys.includes('relay:bot:3'),
  'the downstream neutral bus must leave the last N-capable intro device');
});


test('PE-шина сохраняет общую непрерывную трассу между рядами схемы', () => {
 const ctx=context();
 vm.runInContext(read('src/05_render.js'),ctx);
 const result=vm.runInContext(`
  P={phases:3,rowW:8,built:{devices:[
   {id:'in',kind:'in',pole:4,intro:1},
   {id:'r1',kind:'rcd',pole:4},
   {id:'a1',kind:'mcb',pole:1,ph:0,parent:'r1'},
   {id:'a2',kind:'mcb',pole:1,ph:1,parent:'r1'}
  ]}};
  const rows=[
   {items:[{dev:P.built.devices[0],x:0,w:4,ri:0},{dev:P.built.devices[1],x:4,w:4,ri:0}]},
   {items:[{dev:P.built.devices[2],x:0,w:1,ri:1},{dev:P.built.devices[3],x:1,w:1,ri:1}]}
  ];
  const items={};rows.forEach(row=>row.items.forEach(x=>items[x.dev.id]=x));
  buildWires(rows,items,ri=>PAD+ri*RAILH+34).wires
 `,ctx);
 const pe=Array.from(result).filter(w=>w.keys.includes('B:BUS:PE')&&w.pts.length>1);
 assert.equal(pe.length,3,'two row rails and one vertical PE riser are expected');
 const ys=pe.filter(w=>Math.abs(w.pts[0][1]-w.pts[1][1])<0.01);
 const xs=pe.filter(w=>Math.abs(w.pts[0][0]-w.pts[1][0])<0.01);
 assert.equal(ys.length,2,'each row must have its own horizontal PE rail');
 assert.equal(xs.length,1,'multi-row layout must have one shared vertical PE riser');
 assert.equal(xs[0].pts[0][0],xs[0].pts[1][0],'the PE riser must be vertical');
 assert.equal(xs[0].pts[0][1],ys[0].pts[0][1],'the riser must start at the first row PE rail');
 assert.equal(xs[0].pts[1][1],ys[1].pts[0][1],'the riser must end at the last row PE rail');
 assert.ok(pe.every(w=>w.color==='#7aa428'),'PE path must retain the PE conductor color');
});


test('PE-шина имеет отдельные ветви к отходящим линиям, не через аппараты', () => {
 const ctx=context();
 vm.runInContext(read('src/05_render.js'),ctx);
 const result=vm.runInContext(`
  P={phases:3,rowW:16,built:{devices:[
   {id:'in',kind:'in',pole:4,intro:1},
   {id:'r1',kind:'rcd',pole:4,inA:40,ma:30},
   {id:'a1',kind:'mcb',pole:1,ph:0,parent:'r1',lineId:'line1'},
   {id:'a2',kind:'rcbo',pole:2,ph:1,lineId:'line2'}
  ]}};
  const row={items:[
   {dev:P.built.devices[0],x:0,w:4,ri:0},
   {dev:P.built.devices[1],x:4,w:4,ri:0},
   {dev:P.built.devices[2],x:8,w:1,ri:0},
   {dev:P.built.devices[3],x:9,w:2,ri:0}
  ]};
  const items={};row.items.forEach(x=>items[x.dev.id]=x);
  buildWires([row],items,()=>PAD+34).wires
 `,ctx);
 const branches=Array.from(result).filter(w=>w.keys.some(k=>k.indexOf('LINE:PE:')===0));
 assert.equal(branches.length,2,'each protected outgoing circuit must have one PE branch marker');
 assert.ok(branches.some(w=>w.keys.includes('LINE:PE:line1')));
 assert.ok(branches.some(w=>w.keys.includes('LINE:PE:line2')));
 for(const branch of branches){
  assert.ok(branch.keys.includes('B:BUS:PE'));
  assert.equal(branch.color,'#7aa428');
  assert.equal(branch.pts.length,2);
  assert.equal(branch.pts[0][0],branch.pts[1][0],'PE branch must be vertical');
  assert.equal(branch.pts[1][1]-branch.pts[0][1],8,'PE branch must end at a distinct cable marker');
  assert.ok(!branch.keys.some(k=>/:(top|bot):/.test(k)),'PE must not use a fictitious device terminal');
 }
});

test('валидатор предупреждает, если вводной автомат выше номинала контактов УЗО', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const issues = vm.runInContext(`
    SB.validateLayout({phases:3,devices:[
      {id:'main',category:'main_breaker',name:'Вводной автомат',rated_current:63,poles:4},
      {id:'rcd',category:'rcd',name:'Групповое УЗО',rated_current:40,diff_current:30,poles:4},
      {id:'mcb',category:'group_breaker',rated_current:16,poles:1}
    ],lines:[]})
  `,ctx);
  const issue=Array.from(issues).find(x=>x.code==='rcd_upstream_overcurrent');
  assert.ok(issue,'the validator must flag unconfirmed overload protection of the RCD');
  assert.equal(issue.severity,'warning');
  assert.equal(issue.device_id,'rcd');
});

test('валидатор не предупреждает, если номинал вводного автомата не выше номинала УЗО', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const issues = vm.runInContext(`
    SB.validateLayout({phases:3,devices:[
      {id:'main',category:'main_breaker',rated_current:32,poles:4},
      {id:'rcd',category:'rcd',rated_current:40,diff_current:30,poles:4},
      {id:'mcb',category:'group_breaker',rated_current:16,poles:1}
    ],lines:[]})
  `,ctx);
  assert.equal(Array.from(issues).filter(x=>x.code==='rcd_upstream_overcurrent').length,0);
});


// Проверка селективности должна проходить по каждой групповой ветви.
test('проверка селективности отдельно оценивает каждую групповую ветвь', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const result = vm.runInContext(
    'SB.validateLayout({phases:1,devices:[' +
    '{id:"main",category:SB.categories.MAIN_BREAKER,rated_current:63},' +
    '{id:"small",category:SB.categories.GROUP_BREAKER,rated_current:16},' +
    '{id:"large",category:SB.categories.GROUP_BREAKER,rated_current:80}],lines:[]})' +
    '.filter(x=>x.code==="selectivity").map(x=>[x.device_id,x.severity])',
    ctx
  );
  assert.deepEqual(Array.from(result, x => Array.from(x)), [
    ['small','warning'], ['large','error']
  ]);
});

test('при нескольких вводных автоматах валидатор не угадывает вышестоящую пару', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const result = vm.runInContext(
    'SB.validateLayout({phases:3,devices:[' +
    '{id:"main1",category:SB.categories.MAIN_BREAKER,rated_current:63},' +
    '{id:"main2",category:SB.categories.MAIN_BREAKER,rated_current:40},' +
    '{id:"group",category:SB.categories.GROUP_BREAKER,rated_current:16}],lines:[]})' +
    '.filter(x=>x.code==="selectivity_upstream_ambiguous").map(x=>x.device_id)',
    ctx
  );
  assert.deepEqual(Array.from(result), ['group']);
});

test('проверка селективности сообщает об отсутствующем номинале аппарата', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const result = vm.runInContext(
    'SB.validateLayout({phases:1,devices:[' +
    '{id:"main",category:SB.categories.MAIN_BREAKER,rated_current:63},' +
    '{id:"group",category:SB.categories.GROUP_BREAKER,rated_current:null}],lines:[]})' +
    '.filter(x=>x.code==="selectivity_data_missing").map(x=>x.device_id)',
    ctx
  );
  assert.deepEqual(Array.from(result), ['group']);
});


test('неназначенная однофазная клемма в трёхфазном щите не маскируется под L1', () => {
  const ctx = context();
  vm.runInContext(read('src/05_render.js'), ctx);
  const result = vm.runInContext(
    'P={phases:3}; var d={id:"a1",kind:"mcb",pole:1,ph:null};' +
    '[termPoles(d),poleIdx(d,"L1"),poleIdx(d,"L2"),devPoleName(d)]',
    ctx
  );
  assert.deepEqual(Array.from(result[0]), ['?']);
  assert.equal(result[1], -1);
  assert.equal(result[2], -1);
  assert.equal(result[3], null);
});

test('двухполюсный аппарат без назначения фазы сохраняет N, но не подключается к L1', () => {
  const ctx = context();
  vm.runInContext(read('src/05_render.js'), ctx);
  const result = vm.runInContext(
    'P={phases:3}; var d={id:"a1",kind:"mcb",pole:2,ph:null};' +
    '[termPoles(d),poleIdx(d,"L1"),poleIdx(d,"N")]',
    ctx
  );
  assert.deepEqual(Array.from(result[0]), ['?','N']);
  assert.equal(result[1], -1);
  assert.equal(result[2], 1);
});

test('однофазный щит сохраняет подключение L1 по умолчанию', () => {
  const ctx = context();
  vm.runInContext(read('src/05_render.js'), ctx);
  const result = vm.runInContext(
    'P={phases:1}; var d={id:"a1",kind:"mcb",pole:1};' +
    '[termPoles(d),poleIdx(d,"L1")]',
    ctx
  );
  assert.deepEqual(Array.from(result[0]), ['L1']);
  assert.equal(result[1], 0);
});


test('предварительный подбор позволяет назначить рекомендованную модель явным действием', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  vm.runInContext(read('src/07_app.js'), ctx);
  vm.runInContext(
    'P={phases:1,lines:[{id:"l1",w:2300,c:"2.5",threePhase:false}]};' +
    'esc=value=>String(value);',
    ctx
  );
  const html = vm.runInContext(
    'breakerRecommendationField({kind:"mcb",lineId:"l1"})',
    ctx
  );
  assert.match(html, /setCatalogModel\('iek_va47_c16_1p'\)/);
  assert.match(html, /Выбрать модель/);
});


test('проверка баланса требует назначить фазу каждой однофазной линии', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const issues = vm.runInContext(`
    SB.validateLayout({phases:3,devices:[],lines:[
      {id:'l1',name:'Освещение',power_w:800,three_phase:false,phase:0},
      {id:'l2',name:'Розетки',power_w:1800,three_phase:false,phase:null}
    ]})
  `, ctx);
  const issue = Array.from(issues).find(x => x.code === 'phase_assignment_missing');
  assert.ok(issue);
  assert.equal(issue.device_id, 'l2');
  assert.equal(Array.from(issues).filter(x => x.code === 'phase_imbalance').length, 0,
    'do not calculate balance from incomplete phase assignments');
});

test('трёхфазная нагрузка распределяется поровну по фазам при расчёте баланса', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const issues = vm.runInContext(`
    SB.validateLayout({phases:3,devices:[],lines:[
      {id:'motor',name:'Двигатель',power_w:9000,three_phase:true,phase:null},
      {id:'light',name:'Освещение',power_w:1000,three_phase:false,phase:0},
      {id:'socket',name:'Розетки',power_w:1000,three_phase:false,phase:1},
      {id:'pump',name:'Насос',power_w:1000,three_phase:false,phase:2}
    ]})
  `, ctx);
  assert.equal(Array.from(issues).filter(x => x.code === 'phase_assignment_missing').length, 0);
  assert.equal(Array.from(issues).filter(x => x.code === 'phase_imbalance').length, 0,
    'balanced three-phase load must contribute equally to all three phase totals');
});

test('некорректное значение фазы не игнорируется валидатором', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  const issues = vm.runInContext(`
    SB.validateLayout({phases:3,devices:[],lines:[
      {id:'bad',name:'Линия с неверной фазой',power_w:1200,phase:7}
    ]})
  `, ctx);
  const issue = Array.from(issues).find(x => x.code === 'phase_assignment_missing');
  assert.ok(issue);
  assert.equal(issue.device_id, 'bad');
});

test('crosscheck показывает переполнение ввода и резерва, а не теряет диагностику', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  const result = vm.runInContext(`
    P={phases:3,kW:100,rowW:24,rows:2,inPoles:4,kmSize:0,rn:0,spd:false,pp:true,
      sources:[{id:'s',name:'Генератор',kind:'gen',sw:'manual',scope:'all',kW:150}],
      rooms:[],lines:[{id:'l1',name:'Линия',w:1000,c:'2.5',len:10,rcd:30,phase:'auto'}]};
    assemble();
    ({inA:P.built.devices.find(d=>d.kind==='in').inA,
      pp:P.built.devices.find(d=>d.kind==='pp').inA,
      errs:crosscheck().filter(x=>x[0]==='e').map(x=>x[1])})
  `, ctx);
  assert.equal(result.inA, 100);
  assert.equal(result.pp, 100);
  assert.ok(result.errs.some(x => x.includes('Выделенная мощность')));
  assert.ok(result.errs.some(x => x.includes('Генератор') && x.includes('100 А')));
});

test('crosscheck ловит заниженный ввод и противопожарное УЗО', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  const errors = vm.runInContext(`
    P={phases:3,kW:50,rowW:24,rows:3,lines:[],rooms:[],
      built:{used:8,cap:72,devices:[
        {id:'in',kind:'in',pole:4,inA:25,ma:null,ph:null},
        {id:'pp',kind:'pp',pole:4,inA:16,ma:300,ph:null}]}};
    crosscheck().filter(x=>x[0]==='e').map(x=>x[1])
  `, ctx);
  assert.ok(Array.from(errors).some(x => x.includes('Вводной автомат 25 А меньше расчётного')));
  assert.ok(Array.from(errors).some(x => x.includes('Противопожарное УЗО 16 А ниже вводного')));
});

test('crosscheck ловит завышенный ручной автомат по кабелю', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  const errors = vm.runInContext(`
    P={phases:1,kW:15,rowW:24,rows:2,kmSize:0,rn:0,spd:false,pp:false,sources:[],rooms:[],
      lines:[{id:'l1',name:'Розетки',w:2200,c:'2.5',len:10,rcd:30,phase:'auto'}],
      built:{cap:48,devices:[{id:'a',kind:'mcb',pole:1,inA:32,lineId:'l1'}]}};
    crosscheck().filter(x=>x[0]==='e').map(x=>x[1])
  `, ctx);
  assert.ok(Array.from(errors).some(x => x.includes('автомат 32 А превышает')));
});

test('нормальный автомат 10 А на 2,2 кВт не считается ошибкой', () => {
  const ctx = context();
  vm.runInContext(read('src/equipment-catalog.js'), ctx);
  vm.runInContext(read('src/global-rules-loader.js'), ctx);
  const result = vm.runInContext(`
    var issues=SB.validateLayout({phases:1,devices:[],lines:[
      {id:'l1',name:'Розетки',kind:'socket',power_w:2200,cable_mm2:2.5,length_m:10,breaker_current:10},
      {id:'l2',name:'Варочная',kind:'power',power_w:7000,cable_mm2:6,length_m:10,breaker_current:32},
      {id:'l3',name:'Свет',kind:'light',power_w:300,cable_mm2:1.5,length_m:10,breaker_current:6}
    ]});
    ({low:issues.filter(x=>x.code==='load_breaker_low').length,
      high:issues.filter(x=>x.code==='load_breaker_high').length})
  `, ctx);
  assert.equal(result.low, 0);
  assert.equal(result.high, 0);
});

test('демо: насос 1000 Вт, варочная 3-фазная, влажный свет 10 мА', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  const result = vm.runInContext(`
    P=demoProject();
    var wet=P.rooms.find(r=>r.wet);
    ({pump:P.lines.find(l=>l.cat==='pump').w,
      hob:P.lines.find(l=>l.cat==='hob').threePhase,
      wetLight:P.lines.find(l=>l.cat==='light'&&l.room===wet.id).rcd})
  `, ctx);
  assert.equal(result.pump, 1000);
  assert.equal(result.hob, true);
  assert.equal(result.wetLight, 10);
});

test('демо не даёт ложных ошибок кабеля, порядка и защиты УЗО', () => {
  const ctx = context();
  for (const f of ['src/03_data.js', 'src/equipment-catalog.js', 'src/global-rules-loader.js', 'src/04_calc.js', 'src/09_catalog-validation.js']) {
    vm.runInContext(read(f), ctx);
  }
  const result = vm.runInContext(`
    P=demoProject(); assemble();
    var issues=validateCatalogProject(P);
    ({low:issues.filter(x=>x.code==='load_breaker_low').length,
      high:issues.filter(x=>x.code==='load_breaker_high').length,
      chain:issues.filter(x=>x.code==='chain_order').length,
      rcdUp:issues.filter(x=>x.code==='rcd_upstream_overcurrent').length})
  `, ctx);
  assert.equal(result.low, 0);
  assert.equal(result.high, 0);
  assert.equal(result.chain, 0);
  assert.equal(result.rcdUp, 0);
});

test('svgPoleCount понимает P/N/R и не подставляет 1P+N вместо 4P', () => {
  const ctx = context();
  vm.runInContext(read('src/07_app.js'), ctx);
  const result = vm.runInContext(`
    [svgPoleCount({model:'ВДТ_2Р_AC_RX3'}),
     svgPoleCount({model:'3P+N'}),
     svgPoleCount({path:'svg/Автоматы/1P+N_10kA_Chint.svg'}),
     svgPoleCount({characteristics:'4P'}),
     svgPoleCount({model:'без полюсов'})]
  `, ctx);
  assert.deepEqual(Array.from(result), [2, 4, 2, 4, null]);
});

test('normalizeProject приводит числа, ID и ссылки', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/08_main.js'), ctx);
  const result = vm.runInContext(`
    var p=normalizeProject({phases:'3',kW:'15',rowW:'24',rows:'2',
      rooms:[{id:'r 1',name:'Кухня',wet:'1'}],
      lines:[{id:'l 1',room:'r 1',cat:'sock',w:'2200',c:'2.5',len:'10',rcd:'10',phase:'0'}],
      sources:[],built:{devices:[{id:'a 1',kind:'mcb',pole:'1',inA:'16',lineId:'l 1',parent:'r 1'}]}});
    var l=p.lines[0],r=p.rooms[0],d=p.built.devices[0];
    ({phases:p.phases,w:l.w,roomMatch:l.room===r.id,lineMatch:d.lineId===l.id,
      parent:d.parent,safe:/^[A-Za-z0-9_-]+$/.test(d.id),wet:r.wet,phase:l.phase})
  `, ctx);
  assert.equal(result.phases, 3);
  assert.equal(result.w, 2200);
  assert.equal(result.roomMatch, true);
  assert.equal(result.lineMatch, true);
  assert.equal(result.parent, null);
  assert.equal(result.safe, true);
  assert.equal(result.wet, true);
  assert.equal(result.phase, 0);
});

test('новая линия во влажном помещении получает УЗО 10 мА', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/06_ui.js'), ctx);
  vm.runInContext('save=function(){}; renderLines=function(){}; refreshReports=function(){}; buildAll=function(){};', ctx);
  const rcd = vm.runInContext(
    'P={rooms:[{id:"r1",name:"Санузел",wet:true}],lines:[],autoBuilt:false};' +
    'addLine("r1","light"); P.lines[0].rcd', ctx);
  assert.equal(rcd, 10);
});

test('отметка влажного помещения переводит существующие линии 30 мА на 10 мА', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/06_ui.js'), ctx);
  vm.runInContext('save=function(){}; renderRooms=function(){}; renderLines=function(){}; refreshReports=function(){}; buildAll=function(){};', ctx);
  const rcd = vm.runInContext(
    'P={rooms:[{id:"r1",name:"Санузел",wet:false}],lines:[{id:"l1",room:"r1",rcd:30}],autoBuilt:false};' +
    'updRoom("r1","wet",true); P.lines[0].rcd', ctx);
  assert.equal(rcd, 10);
});

test('удаление линии в ручном режиме убирает её аппарат', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  vm.runInContext('function save(){} function renderLines(){} function renderShield(){} function renderProps(){} function refreshReports(){} function buildAll(){} function refreshAll(){}', ctx);
  vm.runInContext(read('src/06_ui.js'), ctx);
  const result = vm.runInContext(
    'P={rooms:[],lines:[{id:"l1"}],autoBuilt:false,' +
    'built:{cap:24,devices:[{id:"a",kind:"mcb",lineId:"l1"},{id:"r",kind:"rcd"}]}};' +
    'delLine("l1"); [P.lines.length,P.built.devices.length]', ctx);
  assert.deepEqual(Array.from(result), [0, 0]);
});


test('crosscheck явно предупреждает, что PE-проводники отходящих линий не моделируются', () => {
  const ctx = context();
  vm.runInContext(read('src/03_data.js'), ctx);
  vm.runInContext(read('src/04_calc.js'), ctx);
  const result = vm.runInContext(
    'P={phases:1,lines:[],rooms:[],built:{devices:[],used:0,cap:24}}; crosscheck()',
    ctx
  );
  const warning = Array.from(result).find(x => x[0] === 'w' && x[1].includes('защитных проводников'));
  assert.ok(warning);
});


test('SVG-каталог имеет корректные пути и согласованные метаданные', () => {
  const ctx = context();
  vm.runInContext(read('src/svg-catalog.js'), ctx);
  vm.runInContext(read('src/09_catalog-validation.js'), ctx);
  const issues = vm.runInContext('validateSvgCatalogIntegrity()', ctx);
  assert.deepEqual(Array.from(issues), []);
});

test('SVG-валидатор допускает алиасы одного чертежа, но ловит конфликтующие ссылки', () => {
  const ctx = context();
  vm.runInContext(read('src/09_catalog-validation.js'), ctx);
  const code = [
    "validateSvgCatalogIntegrity([",
    "{path:'svg/УЗО/ABB_F202_A.svg',category:'УЗО',manufacturer:'ABB',model:'F202_A'},",
    "{path:'svg/УЗО/ABB_F202_A.svg',category:'УЗО',manufacturer:'ABB',model:'F202A'},",
    "{path:'svg/УЗО/shared.svg',category:'УЗО',manufacturer:'ABB',model:'A'},",
    "{path:'svg/УЗО/shared.svg',category:'УЗО',manufacturer:'Другой',model:'B'},",
    "{path:'../unsafe.svg',category:'УЗО',manufacturer:'ABB',model:'C'}",
    "])"
  ].join('');
  const result = vm.runInContext(code, ctx);
  assert.equal(Array.from(result).filter(x => x.code === 'svg_path_conflict').length, 1);
  assert.equal(Array.from(result).filter(x => x.code === 'svg_path_invalid').length, 1);
  assert.equal(Array.from(result).filter(x => x.code === 'svg_category_mismatch').length, 0);
});


test('проверка топологии подтверждает раздельные N-шины, клеммы и PE-ветвь',()=>{
 const ctx=context(); vm.runInContext(read('src/05_render.js'),ctx);
 const issues=vm.runInContext(`
  P={phases:3,rowW:16,lines:[{id:'l1',threePhase:false}],built:{devices:[
   {id:'in',kind:'in',pole:4,intro:1},{id:'r1',kind:'rcd',pole:4},
   {id:'a1',kind:'mcb',pole:2,parent:'r1',lineId:'l1',ph:0}
  ]}};
  const row={items:[
   {dev:P.built.devices[0],x:0,w:4,ri:0},{dev:P.built.devices[1],x:4,w:4,ri:0},
   {dev:P.built.devices[2],x:8,w:2,ri:0}]};
  validateWireTopology([row]);
 `,ctx);
 assert.deepEqual(Array.from(issues),[]);
});

test('проверка топологии находит отсутствующий N endpoint и ошибочный N-полюс',()=>{
 const ctx=context(); vm.runInContext(read('src/05_render.js'),ctx);
 const result=vm.runInContext(`
  P={phases:3,rowW:16,lines:[{id:'l1',threePhase:false}],built:{devices:[
   {id:'in',kind:'in',pole:4,intro:1},{id:'r1',kind:'rcd',pole:4},
   {id:'a1',kind:'mcb',pole:2,parent:'r1',lineId:'l1',ph:0}
  ]}};
  const row={items:[
   {dev:P.built.devices[0],x:0,w:4,ri:0},{dev:P.built.devices[1],x:4,w:4,ri:0},
   {dev:P.built.devices[2],x:8,w:2,ri:0}]};
  const items={in:row.items[0],r1:row.items[1],a1:row.items[2]};
  const wires=buildWires([row],items,()=>PAD+34).wires;
  const missing=validateWireTopology([row],wires.filter(w=>!(w.endpoint&&(w.keys||[]).includes('LINE:N:l1'))));
  const endpoint=wires.find(w=>w.endpoint&&(w.keys||[]).includes('LINE:N:l1'));
  endpoint.keys=endpoint.keys.filter(k=>k!=='a1:bot:1');
  const wrong=validateWireTopology([row],wires);
  [missing.some(x=>x.includes('выходная N-ветвь')),wrong.some(x=>x.includes('нижней N-клеммы'))];
 `,ctx);
 assert.deepEqual(Array.from(result),[true,true]);
});

test('проверка топологии обнаруживает смешение N-шин разных УЗО',()=>{
 const ctx=context(); vm.runInContext(read('src/05_render.js'),ctx);
 const result=vm.runInContext(`
  P={phases:3,rowW:24,lines:[{id:'l1',threePhase:false}],built:{devices:[
   {id:'in',kind:'in',pole:4,intro:1},{id:'r1',kind:'rcd',pole:4},
   {id:'a1',kind:'mcb',pole:1,parent:'r1',lineId:'l1',ph:0}
  ]}};
  const row={items:[
   {dev:P.built.devices[0],x:0,w:4,ri:0},{dev:P.built.devices[1],x:4,w:4,ri:0},
   {dev:P.built.devices[2],x:8,w:1,ri:0}]};
  const items={in:row.items[0],r1:row.items[1],a1:row.items[2]};
  const wires=buildWires([row],items,()=>PAD+34).wires;
  const endpoint=wires.find(w=>w.endpoint&&(w.keys||[]).includes('LINE:N:l1'));
  endpoint.keys.push('B:BUS:N:OUT:other');
  validateWireTopology([row],wires).some(x=>x.includes('нескольким выходным N-шинам'));
 `,ctx);
 assert.equal(result,true);
});

test('трёхфазная 3P-линия не получает N endpoint, но PE проверяется отдельно',()=>{
 const ctx=context(); vm.runInContext(read('src/05_render.js'),ctx);
 const issues=vm.runInContext(`
  P={phases:3,rowW:16,lines:[{id:'l3',threePhase:true}],built:{devices:[
   {id:'in',kind:'in',pole:4,intro:1},{id:'a3',kind:'mcb',pole:3,lineId:'l3'}
  ]}};
  const row={items:[
   {dev:P.built.devices[0],x:0,w:4,ri:0},{dev:P.built.devices[1],x:4,w:3,ri:0}]};
  validateWireTopology([row]);
 `,ctx);
 assert.deepEqual(Array.from(issues),[]);
});

test('SVG-архетипы покрывают основные аппараты, а файлы существуют и компактны', () => {
 const ctx = context();
 vm.runInContext(read('src/svg-archetypes.js'), ctx);
 const result = vm.runInContext(
  '[Object.keys(window.SB_SVG_ARCHETYPES).length,' +
  'svgArchetypeFor({kind:"mcb",pole:1}),' +
  'svgArchetypeFor({kind:"rcd",pole:4}),' +
  'svgArchetypeFor({kind:"spd",pole:2}),' +
  'window.SB_SVG_ARCHETYPE_LIST.every(x=>x.path.startsWith("svg/archetypes/"))]', ctx);
 assert.ok(result[0] >= 12);
 assert.deepEqual(Array.from(result.slice(1)), [
  'svg/archetypes/mcb_1p.svg','svg/archetypes/rcd_4p.svg','svg/archetypes/spd.svg',true
 ]);
 const files = vm.runInContext('window.SB_SVG_ARCHETYPE_LIST.map(x=>x.path)', ctx);
 assert.equal(files.length, 13);
 assert.ok(files.every(p => fs.existsSync(path.join(root, p))));
 assert.ok(files.every(p => fs.statSync(path.join(root, p)).size < 6000), 'archetype SVGs must stay compact');
});

test('свободная сборка: корректное соединение одноимённых фаз проходит проверку', () => {
 const ctx = context();
 vm.runInContext(read('src/svg-archetypes.js'), ctx);
 vm.runInContext(read('src/10_canvas.js'), ctx);
 const issues = vm.runInContext(
  'validateFreeCanvas({items:[' +
  '{id:"a",type:"mcb_2p",x:20,y:20,w:128,h:180,label:"A"},' +
  '{id:"b",type:"mcb_2p",x:220,y:20,w:128,h:180,label:"B"}],' +
  'wires:[{id:"w1",from:{itemId:"a",term:"bot0"},to:{itemId:"b",term:"top0"}}]})', ctx);
 assert.equal(issues.length, 1);
 assert.equal(issues[0].level, 'i');
});

test('свободная сборка: валидация ловит смешение фазы с N, само-провод и дубль', () => {
 const ctx = context();
 vm.runInContext(read('src/svg-archetypes.js'), ctx);
 vm.runInContext(read('src/10_canvas.js'), ctx);
 const issues = vm.runInContext(
  'validateFreeCanvas({items:[' +
  '{id:"a",type:"mcb_2p",x:20,y:20,w:128,h:180,label:"A"},' +
  '{id:"b",type:"mcb_2p",x:220,y:20,w:128,h:180,label:"B"}],' +
  'wires:[' +
  '{id:"w1",from:{itemId:"a",term:"bot0"},to:{itemId:"b",term:"top1"}},' +
  '{id:"w2",from:{itemId:"a",term:"top0"},to:{itemId:"a",term:"top0"}},' +
  '{id:"w3",from:{itemId:"b",term:"top1"},to:{itemId:"a",term:"bot0"}}]})', ctx);
 const msgs = Array.from(issues).map(x => x.message).join('\n');
 assert.match(msgs, /фазы и нейтрали/);
 assert.match(msgs, /саму с собой/);
 assert.match(msgs, /дублирует/);
});

test('свободная сборка: предупреждает о неподключённом аппарате и битой ссылке', () => {
 const ctx = context();
 vm.runInContext(read('src/svg-archetypes.js'), ctx);
 vm.runInContext(read('src/10_canvas.js'), ctx);
 const issues = vm.runInContext(
  'validateFreeCanvas({items:[{id:"a",type:"rcd_2p",x:20,y:20,w:128,h:180,label:"УЗО"}],' +
  'wires:[{id:"w1",from:{itemId:"a",term:"bot0"},to:{itemId:"missing",term:"top0"}}]})', ctx);
 assert.ok(Array.from(issues).some(x => x.level === 'e' && x.message.includes('отсутствующую клемму')));
 assert.ok(Array.from(issues).some(x => x.level === 'w' && x.message.includes('не подключён')));
});

test('вкладка свободной сборки и новые модули включены в сборку', () => {
 const body = read('src/02_body.html');
 assert.match(body, /data-tab="canvas"/);
 assert.match(body, /data-t="canvas"/);
 assert.match(body, /id="freeCanvas"/);
 const build = read('build.js');
 assert.match(build, /svg-archetypes\.js/);
 assert.match(build, /10_canvas\.js/);
});

test('общая вкладка «Проверка» показывает замечания свободной сборки', () => {
 const ctx = context();
 vm.runInContext(read('src/03_data.js'), ctx);
 vm.runInContext(read('src/svg-archetypes.js'), ctx);
 vm.runInContext(read('src/10_canvas.js'), ctx);
 vm.runInContext(read('src/07_app.js'), ctx);
 const html = vm.runInContext(`
  P={canvas:{items:[
   {id:'a',type:'mcb_2p',x:20,y:20,w:128,h:180,label:'A'},
   {id:'b',type:'mcb_2p',x:220,y:20,w:128,h:180,label:'B'}],
   wires:[{id:'w1',from:{itemId:'a',term:'bot0'},to:{itemId:'b',term:'top1'}}]}};
  var box={innerHTML:''};
  function el(){return box;} function crosscheck(){return [];}
  function validateCatalogProject(){return [];} function esc(s){return String(s);}
  renderCheck(); box.innerHTML;
 `, ctx);
 assert.match(html, /Свободная сборка щита/);
 assert.match(html, /фазы и нейтрали/);
});
