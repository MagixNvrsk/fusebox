/**
 * ShieldBuilder — Справочник оборудования + правила валидации
 * Версия 2.0.0 · чистый JS (ES2019+), без зависимостей, работает в браузере
 *
 * Что добавлено в 2.0.0:
 *  - расширенный щитовой каталог: вводные/групповые/резервные АВ, УЗО, АВДТ,
 *    реле напряжения, УЗИП (класс II и I+II), контакторы, реверсивные
 *    переключатели, контроллеры АВР, кросс-модули, шины N/PE, гребёнки;
 *  - внешнее оборудование ЗА щитом: генераторы, солнечные инверторы (сетевые
 *    и гибридные), аккумуляторные накопители, зарядные станции EV,
 *    стабилизаторы напряжения, ИБП;
 *  - каталог типовых потребителей (22 позиции) со связкой
 *    «кабель — автомат — УЗО» по нормативу;
 *  - правила валидации: резервные источники и АВР, EV-линии, падение
 *    напряжения на длинных линиях, ёмкость щита, потребители.
 *
 * Нормативная база (для ссылок в подсказках UI, см. RULE_REFERENCES):
 *  - ПУЭ 7 изд.: гл. 1.3, 1.7, 3.1, 7.1;
 *  - СП 256.1325800.2016; ГОСТ 32395-2020; ГОСТ 14254-2015;
 *  - ГОСТ IEC 60898-1 (АВ), 61008-1 (УЗО), 61009-1 (АВДТ);
 *  - ГОСТ IEC 61439-1/2 (НКУ), ГОСТ IEC 61643-11 (УЗИП);
 *  - ГОСТ IEC 60947-3 (переключатели), 60947-4-1 (контакторы),
 *    60947-6-1 (АВР);
 *  - ГОСТ IEC 61851-1 (зарядка EV), ГОСТ IEC 62116 (островной режим).
 *
 * Подключение: <script src="equipment-catalog.js"></script>
 * Доступно: window.EQUIPMENT_CATALOG, window.SB.validateLayout(...)
 */
(function (global) {
  'use strict';

  var CATALOG_VERSION = '2.0.0';

  // ======================================================================
  // 1. КАТЕГОРИИ ОБОРУДОВАНИЯ
  // ======================================================================
  var CATEGORY = Object.freeze({
    // --- аппараты внутри щита ---
    MAIN_BREAKER:    'main_breaker',     // вводной автомат
    GROUP_BREAKER:   'group_breaker',    // групповой автомат
    RESERVE_BREAKER: 'reserve_breaker',  // автомат резерва (ввод рез. источника)
    RCD:             'rcd',              // УЗО (ВДТ)
    RCBO:            'rcbo',             // дифавтомат (АВДТ)
    VOLTAGE_RELAY:   'voltage_relay',    // реле напряжения
    SPD:             'spd',              // УЗИП
    ATS_CONTROLLER:  'ats_controller',   // контроллер АВР (БМР, блок контроля фаз)
    CONTACTOR:       'contactor',        // контактор АВР
    CHANGE_OVER:     'change_over',      // реверсивный переключатель (ручной резерв)
    CROSS_MODULE:    'cross_module',     // кросс-модуль / распределительный блок
    BUSBAR:          'busbar',           // шины N/PE, гребёнки
    ACCESSORY:       'accessory',        // заглушки, ограничители, маркировка
    // --- внешнее оборудование (за щитом) ---
    EXT_GENERATOR:       'ext_generator',        // генератор
    EXT_SOLAR_INVERTER:  'ext_solar_inverter',   // солнечный инвертор
    EXT_BATTERY:         'ext_battery',          // аккумуляторный накопитель
    EXT_EV_CHARGER:      'ext_ev_charger',       // зарядная станция EV
    EXT_STABILIZER:      'ext_stabilizer',       // стабилизатор напряжения
    EXT_UPS:             'ext_ups'               // ИБП
  });

  var EXTERNAL_CATEGORIES = [
    CATEGORY.EXT_GENERATOR, CATEGORY.EXT_SOLAR_INVERTER, CATEGORY.EXT_BATTERY,
    CATEGORY.EXT_EV_CHARGER, CATEGORY.EXT_STABILIZER, CATEGORY.EXT_UPS
  ];

  // ======================================================================
  // 2. НОРМАТИВНЫЕ ТАБЛИЦЫ
  // ======================================================================

  // Стандартный ряд номиналов АВ (ГОСТ IEC 60898-1).
  var BREAKER_CURRENTS = [6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100];

  // Максимальный длительно допустимый ток медного кабеля (А).
  // ВАЖНО: это та же консервативная таблица, что CABLE_AMP в 03_data.js.
  // Одна таблица на весь проект, чтобы рекомендации и проверки не спорили.
  // Условия: медь, бытовая скрытая/открытая прокладка без поправочных
  // коэффициентов; для других условий требуется отдельный расчёт.
  var ALLOWED_CURRENT_BY_SECTION = {
    1.5: 10, 2.5: 16, 4: 25, 6: 32, 10: 50, 16: 63, 25: 100, 35: 125
  };

  // Минимальное сечение под номинал АВ выводится из той же таблицы,
  // а не задаётся вторым независимым справочником.
  var MIN_SECTION_BY_CURRENT = {};
  BREAKER_CURRENTS.forEach(function (nominal) {
    var sections = Object.keys(ALLOWED_CURRENT_BY_SECTION).map(Number)
      .sort(function (a, b) { return a - b; });
    var found = sections[sections.length - 1];
    for (var i = 0; i < sections.length; i++) {
      if (ALLOWED_CURRENT_BY_SECTION[sections[i]] >= nominal) {
        found = sections[i];
        break;
      }
    }
    MIN_SECTION_BY_CURRENT[nominal] = found;
  });

  // Характеристики расцепления (ГОСТ IEC 60898-1).
  var TRIP_CHARACTERISTICS = {
    B: { label: 'B (3-5×In)',   use: ['освещение', 'длинные линии с малыми пусковыми токами'] },
    C: { label: 'C (5-10×In)',  use: ['розетки', 'бытовые нагрузки — базовый выбор'] },
    D: { label: 'D (10-20×In)', use: ['двигатели', 'компрессоры', 'сварка', 'насосы'] }
  };

  // Ряд дифференциальных токов УЗО, мА.
  var RCD_CURRENTS = [10, 30, 100, 300];

  // Политика УЗО по типу линии (СП 256, ПУЭ 7.1.71-7.1.88).
  var RCD_POLICY = {
    wet:     { diffCurrent: 10, type: 'A', note: 'влажные помещения: УЗО 10 мА, тип A' },
    socket:  { diffCurrent: 30, type: 'A', note: 'розеточные группы: УЗО 30 мА' },
    light:   { diffCurrent: 30, type: 'A', note: 'освещение: УЗО 30 мА или без УЗО' },
    power:   { diffCurrent: 30, type: 'A', note: 'мощные потребители: УЗО 30 мА (100 мА по расчёту)' },
    ev:      { diffCurrent: 30, type: 'B', note: 'зарядка EV: УЗО 30 мА типа B или типа A с RDC-DD (обнаружение постоянного тока 6 мА)' },
    motor:   { diffCurrent: 30, type: 'A', note: 'двигатели и насосы: УЗО 30 мА, тип A' },
    heating: { diffCurrent: 10, type: 'A', note: 'тёплый пол и обогрев во влажных зонах: УЗО 10 мА' }
  };

  // Типы УЗО по характеру тока утечки.
  var RCD_TYPES = {
    AC: { label: 'AC — только синусоидальный ток утечки' },
    A:  { label: 'A — синусоидальный + пульсирующий (LED, электроника) — стандарт' },
    B:  { label: 'B — дополнительно постоянная составляющая (EV, ЧП, инверторы)' }
  };

  // Типы резервных источников.
  var SOURCE_TYPES = Object.freeze({
    MAINS:    'mains',     // сеть
    GENERATOR:'generator', // генератор
    SOLAR:    'solar',     // солнечные панели через инвертор
    BATTERY:  'battery',   // аккумуляторный накопитель
    UPS:      'ups'        // ИБП
  });

  // ======================================================================
  // 3. СПРАВОЧНИК УСТРОЙСТВ ЩИТА
  // ======================================================================
  function D(o) {
    return Object.assign({
      manufacturer: '', series: '', poles: 1, rated_current: null,
      trip_characteristic: null, rated_voltage: 230, breaking_capacity: null,
      diff_current: null, diff_type: null, width_modules: 1,
      mounting: 'din_rail', standards: [], compatible_with: [],
      recommended_for: [], rules: {}
    }, o);
  }

  var DEVICES = [

    // ---------- Вводные автоматы ----------
    D({ id: 'iek_vm47_c25_2p', category: 'main_breaker',
      name: 'Автомат вводной IEK ВА47-29 2P C25 4.5кА (1ф до 5.5 кВт)',
      manufacturer: 'IEK', series: 'ВА47-29', poles: 2, rated_current: 25,
      trip_characteristic: 'C', rated_voltage: 400, breaking_capacity: 4.5,
      width_modules: 2, article: 'MVA20-2-025-C', data_status: 'verified',
      source_url: 'https://www.iek.ru/products/catalog/modulnoe_oborudovanie/modulnoe_oborudovanie_karat/modulnye_avtomaticheskie_vyklyuchateli_karat/modulnye_avtomaticheskie_vyklyuchateli_va47_29/modulnye_avtomaticheskie_vyklyuchateli_va47_29_khar_ka_c/karat_avtomaticheskiy_vyklyuchatel_va47_29_2p_c_25a_4_5ka_iek',
      standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['ввод 1ф 5.5 кВт'],
      rules: { position: 'first' } }),
    D({ id: 'iek_vm47_c32_2p', category: 'main_breaker',
      name: 'Автомат вводной IEK ВА47-29 2P C32 4.5кА (1ф до 7 кВт)',
      manufacturer: 'IEK', series: 'ВА47-29', poles: 2, rated_current: 32,
      trip_characteristic: 'C', rated_voltage: 230, breaking_capacity: 4.5,
      width_modules: 2, standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['ввод 1ф 7 кВт'],
      rules: { position: 'first' } }),
    D({ id: 'iek_vm47_c40_2p', category: 'main_breaker',
      name: 'Автомат вводной IEK ВА47-29 2P C40 6кА (1ф до 9 кВт)',
      manufacturer: 'IEK', series: 'ВА47-29', poles: 2, rated_current: 40,
      trip_characteristic: 'C', rated_voltage: 230, breaking_capacity: 6,
      width_modules: 2, standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['ввод 1ф 9 кВт'],
      rules: { position: 'first' } }),
    D({ id: 'iek_vm47_c40_3p', category: 'main_breaker',
      name: 'Автомат вводной IEK ВМ47-29 3P C40 10кА',
      manufacturer: 'IEK', series: 'ВМ47-29', poles: 3, rated_current: 40,
      trip_characteristic: 'C', rated_voltage: 400, breaking_capacity: 10,
      width_modules: 3, standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['ввод 3ф до 25 кВт'],
      rules: { position: 'first' } }),
    D({ id: 'iek_vm47_c50_3p', category: 'main_breaker',
      name: 'Автомат вводной IEK ВМ47-29 3P C50 10кА',
      manufacturer: 'IEK', series: 'ВМ47-29', poles: 3, rated_current: 50,
      trip_characteristic: 'C', rated_voltage: 400, breaking_capacity: 10,
      width_modules: 3, standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['ввод 3ф до 32 кВт'],
      rules: { position: 'first' } }),
    D({ id: 'iek_vm47_c63_3p', category: 'main_breaker',
      name: 'Автомат вводной IEK ВМ47-29 3P C63 10кА',
      manufacturer: 'IEK', series: 'ВМ47-29', poles: 3, rated_current: 63,
      trip_characteristic: 'C', rated_voltage: 400, breaking_capacity: 10,
      width_modules: 3, standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['ввод 3ф до 40 кВт'],
      rules: { position: 'first' } }),
    D({ id: 'abb_s203_c40', category: 'main_breaker',
      name: 'Автомат вводной ABB S203 C40 3P 6кА',
      manufacturer: 'ABB', series: 'S200', poles: 3, rated_current: 40,
      trip_characteristic: 'C', rated_voltage: 400, breaking_capacity: 6,
      width_modules: 3, standards: ['ГОСТ IEC 60898-1'], svg_path: 'svg/Автоматы/ABB_AV_S203.svg',
      recommended_for: ['ввод 3ф, повышенная отключающая способность'],
      rules: { position: 'first' } }),

    D({ id: 'iek_va47_c50_4p', category: 'main_breaker',
      name: 'Автомат вводной IEK ВА47-29 4P C50 4,5кА',
      manufacturer: 'IEK', series: 'ВА47-29', poles: 4, rated_current: 50,
      trip_characteristic: 'C', rated_voltage: 400, breaking_capacity: 4.5,
      width_modules: 4, article: 'UI-VA20-4-050-C', data_status: 'verified',
      source_url: 'https://www.iek.ru/products/catalog/modulnoe_oborudovanie/modulnoe_oborudovanie_union/modulnye_avtomaticheskie_vyklyuchateli_union/modulnye_avtomaticheskie_vyklyuchateli_va47_29/modulnye_avtomaticheskie_vyklyuchateli_va47_29_khar_ka_c/avtomaticheskiy_vyklyuchatel_va47_29_4p_c_50a_4_5ka_union_iek',
      standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['ввод 3ф с нейтралью, 4P'],
      rules: { position: 'first' } }),

    D({ id: 'iek_union_c10_1p', category: 'group_breaker',
      name: 'Автомат IEK ВА47-29 UNION 1P C10 4,5кА',
      manufacturer: 'IEK', series: 'ВА47-29 UNION', poles: 1, rated_current: 10,
      trip_characteristic: 'C', rated_voltage: 230, breaking_capacity: 4.5,
      width_modules: 1, article: 'UI-VA20-1-010-C', data_status: 'verified',
      source_url: 'https://www.iek.ru/products/catalog/modulnoe_oborudovanie/modulnoe_oborudovanie_union/modulnye_avtomaticheskie_vyklyuchateli_union/modulnye_avtomaticheskie_vyklyuchateli_va47_29/modulnye_avtomaticheskie_vyklyuchateli_va47_29_khar_ka_c/avtomaticheskiy_vyklyuchatel_va47_29_1p_c_10a_4_5ka_union_iek',
      standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['однофазные линии освещения'],
      rules: { position: 'group' } }),

    D({ id: 'iek_union_c16_2p', category: 'main_breaker',
      name: 'Автомат IEK ВА47-29 UNION 2P C16 4,5кА',
      manufacturer: 'IEK', series: 'ВА47-29 UNION', poles: 2, rated_current: 16,
      trip_characteristic: 'C', rated_voltage: 400, breaking_capacity: 4.5,
      width_modules: 2, article: 'UI-VA20-2-016-C', data_status: 'verified',
      source_url: 'https://www.iek.ru/products/catalog/modulnoe_oborudovanie/modulnoe_oborudovanie_union/modulnye_avtomaticheskie_vyklyuchateli_union/modulnye_avtomaticheskie_vyklyuchateli_va47_29/modulnye_avtomaticheskie_vyklyuchateli_va47_29_khar_ka_c/avtomaticheskiy_vyklyuchatel_va47_29_2p_c_16a_4_5ka_union_iek',
      standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['двухполюсная защита однофазной цепи'],
      rules: { position: 'first' } }),

    D({ id: 'iek_union_c16_4p', category: 'main_breaker',
      name: 'Автомат IEK ВА47-29 UNION 4P C16 4,5кА',
      manufacturer: 'IEK', series: 'ВА47-29 UNION', poles: 4, rated_current: 16,
      trip_characteristic: 'C', rated_voltage: 400, breaking_capacity: 4.5,
      width_modules: 4, article: 'UI-VA20-4-016-C', data_status: 'verified',
      source_url: 'https://www.iek.ru/products/catalog/modulnoe_oborudovanie/modulnoe_oborudovanie_union/modulnye_avtomaticheskie_vyklyuchateli_union/modulnye_avtomaticheskie_vyklyuchateli_va47_29/modulnye_avtomaticheskie_vyklyuchateli_va47_29_khar_ka_c/avtomaticheskiy_vyklyuchatel_va47_29_4p_c_16a_4_5ka_union_iek',
      standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['четырёхполюсная защита трёхфазной цепи с нейтралью'],
      rules: { position: 'first' } }),

    // ---------- Групповые автоматы ----------
    D({ id: 'iek_va47_c6_1p', category: 'group_breaker',
      name: 'Автомат IEK ВА47-29 1P C6 4.5кА',
      manufacturer: 'IEK', series: 'ВА47-29', poles: 1, rated_current: 6,
      trip_characteristic: 'C', rated_voltage: 230, breaking_capacity: 4.5,
      width_modules: 1, standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['слаботочные линии, сигнализация'],
      rules: { position: 'group' } }),
    D({ id: 'iek_va47_c10_1p', category: 'group_breaker',
      name: 'Автомат IEK ВА47-29 1P C10 4.5кА',
      manufacturer: 'IEK', series: 'ВА47-29', poles: 1, rated_current: 10,
      trip_characteristic: 'C', rated_voltage: 230, breaking_capacity: 4.5,
      width_modules: 1, standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['освещение'],
      rules: { position: 'group' } }),
    D({ id: 'iek_va47_c16_1p', category: 'group_breaker',
      name: 'Автомат IEK ВА47-29 1P C16 4.5кА',
      manufacturer: 'IEK', series: 'ВА47-29', poles: 1, rated_current: 16,
      trip_characteristic: 'C', rated_voltage: 230, breaking_capacity: 4.5,
      width_modules: 1, article: 'UI-VA20-1-016-C', data_status: 'verified',
      source_url: 'https://www.iek.ru/products/catalog/modulnoe_oborudovanie/modulnoe_oborudovanie_union/modulnye_avtomaticheskie_vyklyuchateli_union/modulnye_avtomaticheskie_vyklyuchateli_va47_29/modulnye_avtomaticheskie_vyklyuchateli_va47_29_khar_ka_c/avtomaticheskiy_vyklyuchatel_va47_29_1p_c_16a_4_5ka_union_iek',
      standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['розеточные группы', 'стандартные линии'],
      rules: { position: 'group' } }),
    D({ id: 'iek_va47_c20_1p', category: 'group_breaker',
      name: 'Автомат IEK ВА47-29 1P C20 4.5кА',
      manufacturer: 'IEK', series: 'ВА47-29', poles: 1, rated_current: 20,
      trip_characteristic: 'C', rated_voltage: 230, breaking_capacity: 4.5,
      width_modules: 1, standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['усиленные розеточные группы'],
      rules: { position: 'group' } }),
    D({ id: 'iek_va47_c25_1p', category: 'group_breaker',
      name: 'Автомат IEK ВА47-29 1P C25 4.5кА',
      manufacturer: 'IEK', series: 'ВА47-29', poles: 1, rated_current: 25,
      trip_characteristic: 'C', rated_voltage: 230, breaking_capacity: 4.5,
      width_modules: 1, standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['варочная панель', 'духовка', 'бойлер'],
      rules: { position: 'group' } }),
    D({ id: 'iek_va47_c32_1p', category: 'group_breaker',
      name: 'Автомат IEK ВА47-29 1P C32 4.5кА',
      manufacturer: 'IEK', series: 'ВА47-29', poles: 1, rated_current: 32,
      trip_characteristic: 'C', rated_voltage: 230, breaking_capacity: 4.5,
      width_modules: 1, standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['варочная панель 7 кВт', 'зарядка EV 1ф'],
      rules: { position: 'group' } }),
    D({ id: 'iek_va47_c40_1p', category: 'group_breaker',
      name: 'Автомат IEK ВА47-29 1P C40 6кА',
      manufacturer: 'IEK', series: 'ВА47-29', poles: 1, rated_current: 40,
      trip_characteristic: 'C', rated_voltage: 230, breaking_capacity: 6,
      width_modules: 1, standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['сауна', 'мощные однофазные потребители'],
      rules: { position: 'group' } }),
    D({ id: 'iek_va47_d16_1p', category: 'group_breaker',
      name: 'Автомат IEK ВА47-29 1P D16 4.5кА',
      manufacturer: 'IEK', series: 'ВА47-29', poles: 1, rated_current: 16,
      trip_characteristic: 'D', rated_voltage: 230, breaking_capacity: 4.5,
      width_modules: 1, standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['насос', 'компрессор', 'двигательные нагрузки'],
      rules: { position: 'group' } }),
    D({ id: 'iek_va47_d25_1p', category: 'group_breaker',
      name: 'Автомат IEK ВА47-29 1P D25 4.5кА',
      manufacturer: 'IEK', series: 'ВА47-29', poles: 1, rated_current: 25,
      trip_characteristic: 'D', rated_voltage: 230, breaking_capacity: 4.5,
      width_modules: 1, standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['сварочный аппарат', 'крупные двигатели'],
      rules: { position: 'group' } }),
    D({ id: 'abb_s201_c10', category: 'group_breaker',
      name: 'Автомат ABB S201 C10 6кА',
      manufacturer: 'ABB', series: 'S200', poles: 1, rated_current: 10,
      trip_characteristic: 'C', rated_voltage: 230, breaking_capacity: 6,
      width_modules: 1, standards: ['ГОСТ IEC 60898-1'], svg_path: 'svg/Автоматы/ABB_AV_S201.svg',
      recommended_for: ['освещение, премиум-серия'],
      rules: { position: 'group' } }),
    D({ id: 'abb_s201_c16', category: 'group_breaker',
      name: 'Автомат ABB S201 C16 6кА',
      manufacturer: 'ABB', series: 'S200', poles: 1, rated_current: 16,
      trip_characteristic: 'C', rated_voltage: 230, breaking_capacity: 6,
      width_modules: 1, standards: ['ГОСТ IEC 60898-1'], svg_path: 'svg/Автоматы/ABB_AV_S201.svg',
      compatible_with: ['abb_comb_guide'],
      recommended_for: ['розеточные группы, 6 кА'],
      rules: { position: 'group' } }),
    D({ id: 'abb_s201_c20', category: 'group_breaker',
      name: 'Автомат ABB S201 C20 6кА',
      manufacturer: 'ABB', series: 'S200', poles: 1, rated_current: 20,
      trip_characteristic: 'C', rated_voltage: 230, breaking_capacity: 6,
      width_modules: 1, standards: ['ГОСТ IEC 60898-1'], svg_path: 'svg/Автоматы/ABB_AV_S201.svg',
      recommended_for: ['усиленные розеточные группы'],
      rules: { position: 'group' } }),

    // ---------- Автоматы резерва ----------
    D({ id: 'iek_res_c25_2p', category: 'reserve_breaker',
      name: 'Автомат резерва IEK ВА47-29 2P C25 4.5кА',
      manufacturer: 'IEK', series: 'ВА47-29', poles: 2, rated_current: 25,
      trip_characteristic: 'C', rated_voltage: 230, breaking_capacity: 4.5,
      width_modules: 2, standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['резерв 1ф до 5.5 кВт'],
      rules: { position: 'input' } }),
    D({ id: 'iek_res_c40_3p', category: 'reserve_breaker',
      name: 'Автомат резерва IEK ВА47-29 3P C40 6кА',
      manufacturer: 'IEK', series: 'ВА47-29', poles: 3, rated_current: 40,
      trip_characteristic: 'C', rated_voltage: 400, breaking_capacity: 6,
      width_modules: 3, standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['резерв 3ф до 25 кВт'],
      rules: { position: 'input' } }),
    D({ id: 'iek_res_c63_3p', category: 'reserve_breaker',
      name: 'Автомат резерва IEK ВА47-29 3P C63 6кА',
      manufacturer: 'IEK', series: 'ВА47-29', poles: 3, rated_current: 63,
      trip_characteristic: 'C', rated_voltage: 400, breaking_capacity: 6,
      width_modules: 3, standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['резерв 3ф до 40 кВт'],
      rules: { position: 'input' } }),

    // Проверенные трёхполюсные автоматы IEK ВА47-29 UNION.
    D({ id: 'iek_union_c10_3p', category: 'main_breaker',
      name: 'Автомат IEK ВА47-29 UNION 3P C10 4,5кА',
      manufacturer: 'IEK', series: 'ВА47-29 UNION', poles: 3, rated_current: 10,
      trip_characteristic: 'C', rated_voltage: 400, breaking_capacity: 4.5,
      width_modules: 3, article: 'UI-VA20-3-010-C', data_status: 'verified',
      source_url: 'https://www.iek.ru/products/catalog/modulnoe_oborudovanie/modulnoe_oborudovanie_union/modulnye_avtomaticheskie_vyklyuchateli_union/modulnye_avtomaticheskie_vyklyuchateli_va47_29/modulnye_avtomaticheskie_vyklyuchateli_va47_29_khar_ka_c/avtomaticheskiy_vyklyuchatel_va47_29_3p_c_10a_4_5ka_union_iek',
      standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['трёхфазные вводные и распределительные линии; номинал проверять по кабелю и нагрузке'],
      rules: { position: 'first' } }),
    D({ id: 'iek_union_c16_3p', category: 'main_breaker',
      name: 'Автомат IEK ВА47-29 UNION 3P C16 4,5кА',
      manufacturer: 'IEK', series: 'ВА47-29 UNION', poles: 3, rated_current: 16,
      trip_characteristic: 'C', rated_voltage: 400, breaking_capacity: 4.5,
      width_modules: 3, article: 'UI-VA20-3-016-C', data_status: 'verified',
      source_url: 'https://www.iek.ru/products/catalog/modulnoe_oborudovanie/modulnoe_oborudovanie_union/modulnye_avtomaticheskie_vyklyuchateli_union/modulnye_avtomaticheskie_vyklyuchateli_va47_29?page=eJyLVgqvci33rSzPTAnPMYoM8Sz3zXI09HX3zYwIVIoFAKHcChI',
      standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['трёхфазные вводные и распределительные линии; номинал проверять по кабелю и нагрузке'],
      rules: { position: 'first' } }),
    D({ id: 'iek_union_c32_3p', category: 'main_breaker',
      name: 'Автомат IEK ВА47-29 UNION 3P C32 4,5кА',
      manufacturer: 'IEK', series: 'ВА47-29 UNION', poles: 3, rated_current: 32,
      trip_characteristic: 'C', rated_voltage: 400, breaking_capacity: 4.5,
      width_modules: 3, article: 'UI-VA20-3-032-C', data_status: 'verified',
      source_url: 'https://www.iek.ru/products/catalog/modulnoe_oborudovanie/modulnoe_oborudovanie_union/modulnye_avtomaticheskie_vyklyuchateli_union/modulnye_avtomaticheskie_vyklyuchateli_va47_29/modulnye_avtomaticheskie_vyklyuchateli_va47_29_khar_ka_c/avtomaticheskiy_vyklyuchatel_va47_29_3p_c_32a_4_5ka_union_iek',
      standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['трёхфазные вводные и распределительные линии; номинал проверять по кабелю и нагрузке'],
      rules: { position: 'first' } }),

    D({ id: 'iek_union_c20_3p', category: 'main_breaker',
      name: 'Автомат IEK ВА47-29 UNION 3P C20 4,5кА',
      manufacturer: 'IEK', series: 'ВА47-29 UNION', poles: 3, rated_current: 20,
      trip_characteristic: 'C', rated_voltage: 400, breaking_capacity: 4.5,
      width_modules: 3, article: 'UI-VA20-3-020-C', data_status: 'verified',
      source_url: 'https://www.iek.ru/products/catalog/modulnoe_oborudovanie/modulnoe_oborudovanie_union/modulnye_avtomaticheskie_vyklyuchateli_union/modulnye_avtomaticheskie_vyklyuchateli_va47_29/modulnye_avtomaticheskie_vyklyuchateli_va47_29_khar_ka_c/avtomaticheskiy_vyklyuchatel_va47_29_3p_c_20a_4_5ka_union_iek',
      standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['трёхфазные вводные и распределительные линии; номинал проверять по кабелю и нагрузке'],
      rules: { position: 'first' } }),
    D({ id: 'iek_union_c25_3p', category: 'main_breaker',
      name: 'Автомат IEK ВА47-29 UNION 3P C25 4,5кА',
      manufacturer: 'IEK', series: 'ВА47-29 UNION', poles: 3, rated_current: 25,
      trip_characteristic: 'C', rated_voltage: 400, breaking_capacity: 4.5,
      width_modules: 3, article: 'UI-VA20-3-025-C', data_status: 'verified',
      source_url: 'https://www.iek.ru/products/catalog/modulnoe_oborudovanie/modulnoe_oborudovanie_union/modulnye_avtomaticheskie_vyklyuchateli_union/modulnye_avtomaticheskie_vyklyuchateli_va47_29/modulnye_avtomaticheskie_vyklyuchateli_va47_29_khar_ka_c/avtomaticheskiy_vyklyuchatel_va47_29_3p_c_25a_4_5ka_union_iek',
      standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['трёхфазные вводные и распределительные линии; номинал проверять по кабелю и нагрузке'],
      rules: { position: 'first' } }),
    D({ id: 'iek_union_c50_3p', category: 'main_breaker',
      name: 'Автомат IEK ВА47-29 UNION 3P C50 4,5кА',
      manufacturer: 'IEK', series: 'ВА47-29 UNION', poles: 3, rated_current: 50,
      trip_characteristic: 'C', rated_voltage: 400, breaking_capacity: 4.5,
      width_modules: 3, article: 'UI-VA20-3-050-C', data_status: 'verified',
      source_url: 'https://www.iek.ru/products/catalog/modulnoe_oborudovanie/modulnoe_oborudovanie_union/modulnye_avtomaticheskie_vyklyuchateli_union/modulnye_avtomaticheskie_vyklyuchateli_va47_29/modulnye_avtomaticheskie_vyklyuchateli_va47_29_khar_ka_c/avtomaticheskiy_vyklyuchatel_va47_29_3p_c_50a_4_5ka_union_iek',
      standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['трёхфазные вводные и распределительные линии; номинал проверять по кабелю и нагрузке'],
      rules: { position: 'first' } }),
    // ---------- УЗО ----------
    // Проверенные модели IEK UNION по официальным карточкам производителя.
    D({ id: 'iek_union_vd1_40_30_ac_4p', category: 'rcd',
      name: 'УЗО IEK ВД1-63 UNION 4P 40А 30мА тип AC 6кА',
      manufacturer: 'IEK', series: 'ВД1-63 UNION', poles: 4, rated_current: 40,
      rated_voltage: 400, diff_current: 30, diff_type: 'AC',
      conditional_short_circuit_current: 6, width_modules: 4,
      article: 'UI-DV20-4-040-030', data_status: 'verified',
      source_url: 'https://www.iek.ru/products/catalog/modulnoe_oborudovanie/modulnoe_oborudovanie_union/ustroystva_differentsialnoy_zashchity_union/vyklyuchateli_differentsialnye_vd_uzo/vyklyuchateli_differentsialnogo_toka_uzo_vd1_63_tip_ac_6ka/vyklyuchatel_differentsialnogo_toka_uzo_vd1_63_4p_40a_30ma_6ka_tip_ac_union_iek',
      standards: ['ГОСТ IEC 61008-1'],
      recommended_for: ['трёхфазные цепи с нейтралью; нагрузка без выраженной пульсирующей составляющей'],
      rules: { position: 'after_main_before_groups' } }),
    D({ id: 'iek_union_vd1_40_30_a_4p', category: 'rcd',
      name: 'УЗО IEK ВД1-63 UNION 4P 40А 30мА тип A 6кА',
      manufacturer: 'IEK', series: 'ВД1-63 UNION', poles: 4, rated_current: 40,
      rated_voltage: 400, diff_current: 30, diff_type: 'A',
      conditional_short_circuit_current: 6, width_modules: 4,
      article: 'UI-DV21-4-040-030', data_status: 'verified',
      source_url: 'https://www.iek.ru/products/catalog/modulnoe_oborudovanie/modulnoe_oborudovanie_union/ustroystva_differentsialnoy_zashchity_union/vyklyuchateli_differentsialnye_vd_uzo/vyklyuchateli_differentsialnogo_toka_uzo_vd1_63_tip_a_6ka/vyklyuchatel_differentsialnogo_toka_uzo_vd1_63_4p_40a_30ma_6ka_tip_a_union_iek',
      standards: ['ГОСТ IEC 61008-1'],
      recommended_for: ['трёхфазные цепи с нейтралью; бытовая электроника и импульсные блоки питания'],
      rules: { position: 'after_main_before_groups' } }),
    D({ id: 'iek_vd1_25_10a', category: 'rcd',
      name: 'УЗО IEK ВД1-63 2P 25А 10мА тип A',
      manufacturer: 'IEK', series: 'ВД1-63', poles: 2, rated_current: 25,
      diff_current: 10, diff_type: 'A', width_modules: 2,
      standards: ['ГОСТ IEC 61008-1'],
      recommended_for: ['влажные помещения', 'детские комнаты'],
      rules: { position: 'after_main_before_groups' } }),
    D({ id: 'iek_vd1_40_30a', category: 'rcd',
      name: 'УЗО IEK ВД1-63 2P 40А 30мА тип A',
      manufacturer: 'IEK', series: 'ВД1-63', poles: 2, rated_current: 40,
      diff_current: 30, diff_type: 'A', width_modules: 2,
      standards: ['ГОСТ IEC 61008-1'],
      recommended_for: ['групповые линии 1ф'],
      rules: { position: 'after_main_before_groups' } }),
    D({ id: 'iek_vd1_63_30a', category: 'rcd',
      name: 'УЗО IEK ВД1-63 2P 63А 30мА тип A',
      manufacturer: 'IEK', series: 'ВД1-63', poles: 2, rated_current: 63,
      diff_current: 30, diff_type: 'A', width_modules: 2,
      standards: ['ГОСТ IEC 61008-1'],
      recommended_for: ['групповые линии 1ф, большой суммарный ток'],
      rules: { position: 'after_main_before_groups' } }),
    D({ id: 'iek_vd1_63_300s', category: 'rcd',
      name: 'УЗО IEK ВД1-63 4P 63А 300мА тип S (селективное, противопожарное)',
      manufacturer: 'IEK', series: 'ВД1-63', poles: 4, rated_current: 63,
      diff_current: 300, diff_type: 'S', rated_voltage: 400,
      width_modules: 4, standards: ['ГОСТ IEC 61008-1'],
      recommended_for: ['ввод 3ф, противопожарное УЗО'],
      rules: { position: 'after_relay_before_groups', fire_rcd: true } }),
    D({ id: 'iek_vd1_80_300s', category: 'rcd',
      name: 'УЗО IEK ВД1-63 4P 80А 300мА тип S (противопожарное)',
      manufacturer: 'IEK', series: 'ВД1-63', poles: 4, rated_current: 80,
      diff_current: 300, diff_type: 'S', rated_voltage: 400,
      width_modules: 4, standards: ['ГОСТ IEC 61008-1'],
      recommended_for: ['ввод 3ф до 50 кВт, противопожарное УЗО'],
      rules: { position: 'after_relay_before_groups', fire_rcd: true } }),

    // ---------- Дифавтоматы ----------
    D({ id: 'iek_avdt32_c10_30a', category: 'rcbo',
      name: 'Дифавтомат IEK АВДТ32 1P+N C10 30мА тип A',
      manufacturer: 'IEK', series: 'АВДТ32', poles: 2, rated_current: 10,
      diff_current: 30, diff_type: 'A', trip_characteristic: 'C',
      breaking_capacity: 4.5, width_modules: 2,
      standards: ['ГОСТ IEC 61009-1'],
      recommended_for: ['освещение с защитой от утечек'],
      rules: { position: 'group' } }),
    D({ id: 'iek_avdt32_c16_30a', category: 'rcbo',
      name: 'Дифавтомат IEK АВДТ32 1P+N C16 30мА тип A',
      manufacturer: 'IEK', series: 'АВДТ32', poles: 2, rated_current: 16,
      diff_current: 30, diff_type: 'A', trip_characteristic: 'C',
      breaking_capacity: 4.5, width_modules: 2,
      standards: ['ГОСТ IEC 61009-1'],
      recommended_for: ['одиночная линия вместо пары АВ+УЗО'],
      rules: { position: 'group' } }),
    D({ id: 'iek_avdt32_c25_30a', category: 'rcbo',
      name: 'Дифавтомат IEK АВДТ32 1P+N C25 30мА тип A',
      manufacturer: 'IEK', series: 'АВДТ32', poles: 2, rated_current: 25,
      diff_current: 30, diff_type: 'A', trip_characteristic: 'C',
      breaking_capacity: 4.5, width_modules: 2,
      standards: ['ГОСТ IEC 61009-1'],
      recommended_for: ['варочная панель, бойлер'],
      rules: { position: 'group' } }),

    // ---------- Реле напряжения ----------
    D({ id: 'iek_rn104', category: 'voltage_relay',
      name: 'Реле напряжения IEK РН-104 40А (1ф)',
      manufacturer: 'IEK', series: 'РН-104', poles: 1, rated_current: 40,
      width_modules: 3, standards: ['СП 256.1325800.2016'],
      recommended_for: ['защита от скачков 1ф'],
      rules: { position: 'after_counter_before_groups' } }),
    D({ id: 'iek_rn104m_3p', category: 'voltage_relay',
      name: 'Реле напряжения IEK РН-104М 3ф 63А',
      manufacturer: 'IEK', series: 'РН-104М', poles: 3, rated_current: 63,
      rated_voltage: 400, width_modules: 4,
      standards: ['СП 256.1325800.2016'],
      recommended_for: ['защита от скачков и перекоса фаз 3ф'],
      rules: { position: 'after_counter_before_groups' } }),
    D({ id: 'digtop_v_protect_3p', category: 'voltage_relay',
      name: 'Реле напряжения DigiTOP V-protect 3ф 50А',
      manufacturer: 'DigiTOP', series: 'V-protect', poles: 3, rated_current: 50,
      rated_voltage: 400, width_modules: 4,
      standards: ['СП 256.1325800.2016'],
      recommended_for: ['защита от скачков 3ф'],
      rules: { position: 'after_counter_before_groups' } }),

    // ---------- УЗИП ----------
    D({ id: 'iek_oin_v20_c_1p', category: 'spd',
      name: 'УЗИП IEK ОИН В20-С 1P 275В (класс II)',
      manufacturer: 'IEK', series: 'ОИН', poles: 1, spd_class: 'II',
      rated_voltage: 275, width_modules: 1,
      standards: ['ГОСТ IEC 61643-11'],
      recommended_for: ['защита от импульсных перенапряжений, ВЛИ'],
      rules: { position: 'after_main_before_relay', needs_upstream_breaker: true } }),
    D({ id: 'iek_oin_v20_c_3p', category: 'spd',
      name: 'УЗИП IEK ОИН В20-С 3P 275В (класс II)',
      manufacturer: 'IEK', series: 'ОИН', poles: 3, spd_class: 'II',
      rated_voltage: 275, width_modules: 3,
      standards: ['ГОСТ IEC 61643-11'],
      recommended_for: ['защита 3ф от импульсных перенапряжений'],
      rules: { position: 'after_main_before_relay', needs_upstream_breaker: true } }),
    D({ id: 'iek_oin_class1ii', category: 'spd',
      name: 'УЗИП IEK ОИНП класс I+II (дом с ВЛИ, воздушный ввод)',
      manufacturer: 'IEK', series: 'ОИНП', poles: 1, spd_class: 'I+II',
      rated_voltage: 275, width_modules: 2,
      standards: ['ГОСТ IEC 61643-11'],
      recommended_for: ['воздушная линия электропередачи, частые грозы'],
      rules: { position: 'after_main_before_relay', needs_upstream_breaker: true } }),

    // ---------- Контроллеры АВР ----------
    D({ id: 'iek_bmr_1p', category: 'ats_controller',
      name: 'Блок модульного реле IEK БМР (контроллер АВР 1ф)',
      manufacturer: 'IEK', series: 'БМР', poles: 1, rated_current: 16,
      width_modules: 2, standards: ['ГОСТ IEC 60947-6-1'],
      recommended_for: ['управление контактором при АВР 1ф'],
      rules: { position: 'input' } }),
    D({ id: 'iek_ats_3p', category: 'ats_controller',
      name: 'Блок АВР IEK 3ф (контроль всех фаз, автозапуск генератора)',
      manufacturer: 'IEK', series: 'АВР', poles: 3, rated_current: 63,
      width_modules: 4, standards: ['ГОСТ IEC 60947-6-1'],
      recommended_for: ['АВР 3ф с автозапуском генератора'],
      rules: { position: 'input' } }),

    // ---------- Контакторы (АВР) ----------
    D({ id: 'iek_kn202_25a', category: 'contactor',
      name: 'Контактор IEK КН202 25А 2P (АВР 1ф)',
      manufacturer: 'IEK', series: 'КН', poles: 2, rated_current: 25,
      width_modules: 2, standards: ['ГОСТ IEC 60947-4-1'],
      recommended_for: ['АВР резервного источника 1ф'],
      rules: { position: 'input', requires_reserve_breaker: true } }),
    D({ id: 'iek_kn360_40a', category: 'contactor',
      name: 'Контактор IEK КН360 40А 3P (АВР)',
      manufacturer: 'IEK', series: 'КН', poles: 3, rated_current: 40,
      width_modules: 3, standards: ['ГОСТ IEC 60947-4-1'],
      recommended_for: ['АВР резервного источника 3ф'],
      rules: { position: 'input', requires_reserve_breaker: true } }),
    D({ id: 'iek_kn360_63a', category: 'contactor',
      name: 'Контактор IEK КН360 63А 3P (АВР)',
      manufacturer: 'IEK', series: 'КН', poles: 3, rated_current: 63,
      width_modules: 3, standards: ['ГОСТ IEC 60947-4-1'],
      recommended_for: ['АВР резервного источника 3ф до 40 кВт'],
      rules: { position: 'input', requires_reserve_breaker: true } }),

    // ---------- Реверсивные переключатели (ручной резерв) ----------
    D({ id: 'iek_mip_25_1p', category: 'change_over',
      name: 'Реверсивный переключатель IEK МИП 25А 1ф (ручной резерв)',
      manufacturer: 'IEK', series: 'МИП', poles: 2, rated_current: 25,
      width_modules: 3, standards: ['ГОСТ IEC 60947-3'],
      recommended_for: ['ручное переключение на резерв 1ф'],
      rules: { position: 'input', requires_reserve_breaker: true } }),
    D({ id: 'iek_revers_40a', category: 'change_over',
      name: 'Реверсивный переключатель IEK 40А 3P (ручной резерв)',
      manufacturer: 'IEK', series: 'МИП', poles: 3, rated_current: 40,
      rated_voltage: 400, width_modules: 4,
      standards: ['ГОСТ IEC 60947-3'],
      recommended_for: ['ручное переключение на резерв 3ф'],
      rules: { position: 'input', requires_reserve_breaker: true } }),
    D({ id: 'iek_revers_63a', category: 'change_over',
      name: 'Реверсивный переключатель IEK 63А 3P (ручной резерв)',
      manufacturer: 'IEK', series: 'МИП', poles: 3, rated_current: 63,
      rated_voltage: 400, width_modules: 4,
      standards: ['ГОСТ IEC 60947-3'],
      recommended_for: ['ручное переключение на резерв 3ф до 40 кВт'],
      rules: { position: 'input', requires_reserve_breaker: true } }),
    D({ id: 'abb_otm_c63', category: 'change_over',
      name: 'Рубильник-переключатель ABB OTM C63 3P (ручной резерв)',
      manufacturer: 'ABB', series: 'OTM', poles: 3, rated_current: 63,
      rated_voltage: 400, width_modules: 4,
      standards: ['ГОСТ IEC 60947-3'],
      recommended_for: ['ручное переключение, премиум-серия'],
      rules: { position: 'input', requires_reserve_breaker: true } }),

    // ---------- Кросс-модули ----------
    D({ id: 'iek_cross_12', category: 'cross_module',
      name: 'Кросс-модуль IEK, 12 модулей',
      manufacturer: 'IEK', series: 'Кросс-модуль', poles: 0,
      rated_current: 63, width_modules: 12,
      standards: ['ГОСТ 32395-2020'],
      recommended_for: ['разводка фаз и нулей'],
      rules: { position: 'any' } }),
    D({ id: 'iek_cross_24', category: 'cross_module',
      name: 'Кросс-модуль IEK, 24 модуля',
      manufacturer: 'IEK', series: 'Кросс-модуль', poles: 0,
      rated_current: 100, width_modules: 24,
      standards: ['ГОСТ 32395-2020'],
      recommended_for: ['разводка фаз и нулей в больших щитах'],
      rules: { position: 'any' } }),

    // ---------- Шины ----------
    D({ id: 'iek_bus_n_12', category: 'busbar',
      name: 'Шина N (ноль) IEK, 12 отверстий',
      manufacturer: 'IEK', series: 'ШинN', poles: 0, rated_current: 63,
      width_modules: 1, mounting: 'din_rail_or_panel',
      standards: ['ГОСТ 32395-2020'],
      recommended_for: ['разделение рабочих нулей'],
      rules: { position: 'any', bus: 'N' } }),
    D({ id: 'iek_bus_n_24', category: 'busbar',
      name: 'Шина N (ноль) IEK, 24 отверстия',
      manufacturer: 'IEK', series: 'ШинN', poles: 0, rated_current: 63,
      width_modules: 1, mounting: 'din_rail_or_panel',
      standards: ['ГОСТ 32395-2020'],
      recommended_for: ['разделение рабочих нулей в больших щитах'],
      rules: { position: 'any', bus: 'N' } }),
    D({ id: 'iek_bus_pe_12', category: 'busbar',
      name: 'Шина PE (заземление) IEK, 12 отверстий',
      manufacturer: 'IEK', series: 'ШинPE', poles: 0, rated_current: 63,
      width_modules: 1, mounting: 'panel',
      standards: ['ГОСТ 32395-2020', 'ПУЭ гл. 1.7'],
      recommended_for: ['шина защитного заземления'],
      rules: { position: 'any', bus: 'PE' } }),
    D({ id: 'iek_bus_pe_24', category: 'busbar',
      name: 'Шина PE (заземление) IEK, 24 отверстия',
      manufacturer: 'IEK', series: 'ШинPE', poles: 0, rated_current: 63,
      width_modules: 1, mounting: 'panel',
      standards: ['ГОСТ 32395-2020', 'ПУЭ гл. 1.7'],
      recommended_for: ['шина защитного заземления в больших щитах'],
      rules: { position: 'any', bus: 'PE' } }),
    D({ id: 'iek_comb_1p', category: 'busbar',
      name: 'Гребёнка IEK 1P, 12 модулей, 63А',
      manufacturer: 'IEK', series: 'Гребёнка', poles: 1, rated_current: 63,
      width_modules: 12, mounting: 'din_rail',
      standards: ['ГОСТ IEC 60898-1'],
      compatible_with: ['iek_va47_c16_1p', 'iek_va47_c25_1p', 'abb_s201_c16'],
      recommended_for: ['распределение фазы между автоматами'],
      rules: { position: 'any' } }),
    D({ id: 'iek_comb_3p', category: 'busbar',
      name: 'Гребёнка IEK 3P, 12 модулей, 100А',
      manufacturer: 'IEK', series: 'Гребёнка', poles: 3, rated_current: 100,
      width_modules: 12, mounting: 'din_rail',
      standards: ['ГОСТ IEC 60898-1'],
      recommended_for: ['распределение трёх фаз между автоматами'],
      rules: { position: 'any' } }),

    // ---------- Аксессуары ----------
    D({ id: 'iek_blind_1m', category: 'accessory',
      name: 'Заглушка IEK на 1 модуль',
      manufacturer: 'IEK', series: 'Заглушка', poles: 0, rated_current: null,
      width_modules: 1, standards: ['ГОСТ 32395-2020'],
      recommended_for: ['закрытие свободных мест на DIN-рейке'],
      rules: { position: 'any' } })
  ];

  // ======================================================================
  // 4. ВНЕШНЕЕ ОБОРУДОВАНИЕ (ЗА ЩИТОМ)
  // ======================================================================
  // Поля: type — тип источника/нагрузки, power_w — мощность (Вт),
  // three_phase — трёхфазный ли, current — рабочий ток (А),
  // hybrid — для инверторов: умеет ли работать автономно (островной режим).
  // rules.connection: 'changeover' — через реверсивный переключатель/контактор,
  // 'panel_breaker' — через отдельный автомат щита,
  // 'via_inverter' — только через гибридный инвертор.
  function E(o) { return D(Object.assign({ external: true }, o)); }

  var EXTERNAL_EQUIPMENT = [

    // ---------- Генераторы ----------
    E({ id: 'gen_petrol_3kw', type: 'generator', category: 'ext_generator',
      name: 'Генератор бензиновый 3 кВт, 1ф (Huter DY3000L и аналоги)',
      manufacturer: 'Huter', power_w: 3000, three_phase: false,
      current: 13.0, width_modules: 0, mounting: 'floor',
      standards: ['ГОСТ IEC 60947-6-1'],
      recommended_for: ['резерв 1ф: свет, холодильник, котёл, насос'],
      rules: { connection: 'changeover', needs_switch: true } }),
    E({ id: 'gen_diesel_6kw', type: 'generator', category: 'ext_generator',
      name: 'Генератор дизельный 6 кВт, 1ф',
      manufacturer: 'DDE', power_w: 6000, three_phase: false,
      current: 26.1, width_modules: 0, mounting: 'floor',
      standards: ['ГОСТ IEC 60947-6-1'],
      recommended_for: ['резерв 1ф: почти весь дом без сауны'],
      rules: { connection: 'changeover', needs_switch: true } }),
    E({ id: 'gen_diesel_10kw_3p', type: 'generator', category: 'ext_generator',
      name: 'Генератор дизельный 10 кВт, 3ф',
      manufacturer: 'TSS', power_w: 10000, three_phase: true,
      current: 14.4, width_modules: 0, mounting: 'floor',
      standards: ['ГОСТ IEC 60947-6-1'],
      recommended_for: ['резерв 3ф: дом с трёхфазными потребителями'],
      rules: { connection: 'changeover', needs_switch: true } }),

    // ---------- Солнечные инверторы ----------
    E({ id: 'hyb_inv_5kw_1p', type: 'solar_inverter', category: 'ext_solar_inverter',
      name: 'Гибридный солнечный инвертор 5 кВт, 1ф (с АКБ)',
      manufacturer: 'generic', power_w: 5000, three_phase: false,
      current: 21.7, hybrid: true, width_modules: 0, mounting: 'wall',
      standards: ['ГОСТ IEC 62116'],
      recommended_for: ['солнечная генерация с резервом от АКБ'],
      rules: { connection: 'panel_breaker', rcd_type_required: 'B' } }),
    E({ id: 'hyb_inv_10kw_3p', type: 'solar_inverter', category: 'ext_solar_inverter',
      name: 'Гибридный солнечный инвертор 10 кВт, 3ф (с АКБ)',
      manufacturer: 'generic', power_w: 10000, three_phase: true,
      current: 14.4, hybrid: true, width_modules: 0, mounting: 'wall',
      standards: ['ГОСТ IEC 62116'],
      recommended_for: ['солнечная генерация с резервом от АКБ, 3ф'],
      rules: { connection: 'panel_breaker', rcd_type_required: 'B' } }),
    E({ id: 'grid_inv_5kw_1p', type: 'solar_inverter', category: 'ext_solar_inverter',
      name: 'Сетевой солнечный инвертор 5 кВт, 1ф (без АКБ)',
      manufacturer: 'generic', power_w: 5000, three_phase: false,
      current: 21.7, hybrid: false, width_modules: 0, mounting: 'wall',
      standards: ['ГОСТ IEC 62116'],
      recommended_for: ['экономия на счёте, без автономного режима'],
      rules: { connection: 'panel_breaker', rcd_type_required: 'B' } }),

    // ---------- Аккумуляторные накопители ----------
    E({ id: 'batt_5kwh', type: 'battery', category: 'ext_battery',
      name: 'Литий-ионный накопитель 5 кВт·ч (10 кВт пик)',
      manufacturer: 'generic', power_w: 10000, three_phase: false,
      current: 43.5, width_modules: 0, mounting: 'wall',
      recommended_for: ['ночной резерв, работа с гибридным инвертором'],
      rules: { connection: 'via_inverter' } }),
    E({ id: 'batt_10kwh', type: 'battery', category: 'ext_battery',
      name: 'Литий-ионный накопитель 10 кВт·ч (10 кВт пик)',
      manufacturer: 'generic', power_w: 10000, three_phase: false,
      current: 43.5, width_modules: 0, mounting: 'wall',
      recommended_for: ['полный вечер-ночь без сети'],
      rules: { connection: 'via_inverter' } }),

    // ---------- Зарядные станции EV ----------
    E({ id: 'ev_7kw_1p', type: 'ev_charger', category: 'ext_ev_charger',
      name: 'Зарядная станция EV 7.4 кВт, 1ф 32А',
      manufacturer: 'generic', power_w: 7400, three_phase: false,
      current: 32.0, width_modules: 0, mounting: 'wall',
      standards: ['ГОСТ IEC 61851-1'],
      recommended_for: ['ночная зарядка от 1ф ввода'],
      rules: { connection: 'panel_breaker', min_breaker_a: 32, min_cable_mm2: 6, rcd_type_required: 'B' } }),
    E({ id: 'ev_11kw_3p', type: 'ev_charger', category: 'ext_ev_charger',
      name: 'Зарядная станция EV 11 кВт, 3ф 16А',
      manufacturer: 'generic', power_w: 11000, three_phase: true,
      current: 16.0, width_modules: 0, mounting: 'wall',
      standards: ['ГОСТ IEC 61851-1'],
      recommended_for: ['балансированная зарядка на 3ф'],
      rules: { connection: 'panel_breaker', min_breaker_a: 16, min_cable_mm2: 4, rcd_type_required: 'B' } }),
    E({ id: 'ev_22kw_3p', type: 'ev_charger', category: 'ext_ev_charger',
      name: 'Зарядная станция EV 22 кВт, 3ф 32А',
      manufacturer: 'generic', power_w: 22000, three_phase: true,
      current: 32.0, width_modules: 0, mounting: 'wall',
      standards: ['ГОСТ IEC 61851-1'],
      recommended_for: ['максимальная скорость, нужен ввод 3ф 15+ кВт'],
      rules: { connection: 'panel_breaker', min_breaker_a: 32, min_cable_mm2: 6, rcd_type_required: 'B' } }),

    // ---------- Стабилизаторы и ИБП ----------
    E({ id: 'stab_10kva', type: 'stabilizer', category: 'ext_stabilizer',
      name: 'Стабилизатор напряжения 10 кВА, 1ф',
      manufacturer: 'generic', power_w: 8000, three_phase: false,
      current: 34.8, width_modules: 0, mounting: 'floor',
      recommended_for: ['слабая сеть: стабилизация всего дома'],
      rules: { connection: 'panel_breaker' } }),
    E({ id: 'ups_3kva', type: 'ups', category: 'ext_ups',
      name: 'ИБП онлайн 3 кВА (газовый котёл, сервер, сигнализация)',
      manufacturer: 'generic', power_w: 2400, three_phase: false,
      current: 10.4, width_modules: 0, mounting: 'floor',
      recommended_for: ['критические нагрузки с мгновенным резервом'],
      rules: { connection: 'panel_breaker' } })
  ];

  // ======================================================================
  // 5. КАТАЛОГ ТИПОВЫХ ПОТРЕБИТЕЛЕЙ
  // ======================================================================
  // Связка «кабель — автомат — УЗО» по ПУЭ гл. 1.3 и СП 256.1325800.2016.
  // Поля: kind — тип линии для RCD_POLICY, wet — влажное помещение,
  // three_phase — трёхфазная линия. Мощность типовая; уточняйте по паспортам.
  var LOAD_CATALOG = [
    { id: 'light_living',   name: 'Свет гостиной и спальни',   kind: 'light',   power_w: 300,  cable_mm2: 1.5, breaker_a: 10, characteristic: 'C', rcd_diff: 30,  rcd_type: 'A', wet: false, three_phase: false },
    { id: 'light_kitchen',  name: 'Свет кухни и коридора',     kind: 'light',   power_w: 400,  cable_mm2: 1.5, breaker_a: 10, characteristic: 'C', rcd_diff: 30,  rcd_type: 'A', wet: false, three_phase: false },
    { id: 'light_outdoor',  name: 'Уличное освещение',         kind: 'light',   power_w: 300,  cable_mm2: 1.5, breaker_a: 10, characteristic: 'C', rcd_diff: 30,  rcd_type: 'A', wet: true,  three_phase: false },
    { id: 'socket_living',  name: 'Розетки гостиной',          kind: 'socket',  power_w: 2500, cable_mm2: 2.5, breaker_a: 16, characteristic: 'C', rcd_diff: 30,  rcd_type: 'A', wet: false, three_phase: false },
    { id: 'socket_kitchen', name: 'Розетки кухни (силовые)',   kind: 'socket',  power_w: 2500, cable_mm2: 2.5, breaker_a: 16, characteristic: 'C', rcd_diff: 30,  rcd_type: 'A', wet: false, three_phase: false },
    { id: 'socket_bath',    name: 'Розетки санузла',           kind: 'wet',     power_w: 2000, cable_mm2: 2.5, breaker_a: 16, characteristic: 'C', rcd_diff: 10,  rcd_type: 'A', wet: true,  three_phase: false },
    { id: 'washing',        name: 'Стиральная машина',         kind: 'wet',     power_w: 2500, cable_mm2: 2.5, breaker_a: 16, characteristic: 'C', rcd_diff: 10,  rcd_type: 'A', wet: true,  three_phase: false },
    { id: 'dishwasher',     name: 'Посудомоечная машина',      kind: 'wet',     power_w: 2200, cable_mm2: 2.5, breaker_a: 16, characteristic: 'C', rcd_diff: 10,  rcd_type: 'A', wet: true,  three_phase: false },
    { id: 'water_heater',   name: 'Водонагреватель накопительный', kind: 'wet', power_w: 2000, cable_mm2: 2.5, breaker_a: 16, characteristic: 'C', rcd_diff: 10,  rcd_type: 'A', wet: true,  three_phase: false },
    { id: 'hob',            name: 'Варочная панель 7 кВт',     kind: 'power',   power_w: 7000, cable_mm2: 6,   breaker_a: 32, characteristic: 'C', rcd_diff: 30,  rcd_type: 'A', wet: false, three_phase: false },
    { id: 'oven',           name: 'Духовка',                   kind: 'power',   power_w: 3500, cable_mm2: 2.5, breaker_a: 16, characteristic: 'C', rcd_diff: 30,  rcd_type: 'A', wet: false, three_phase: false },
    { id: 'boiler_pump',    name: 'Насос бойлера косвенного',  kind: 'motor',   power_w: 300,  cable_mm2: 1.5, breaker_a: 10, characteristic: 'C', rcd_diff: 30,  rcd_type: 'A', wet: false, three_phase: false },
    { id: 'fridge',         name: 'Холодильник',               kind: 'motor',   power_w: 300,  cable_mm2: 2.5, breaker_a: 16, characteristic: 'C', rcd_diff: 30,  rcd_type: 'A', wet: false, three_phase: false },
    { id: 'aircon',         name: 'Кондиционер',               kind: 'motor',   power_w: 1500, cable_mm2: 2.5, breaker_a: 16, characteristic: 'C', rcd_diff: 30,  rcd_type: 'A', wet: false, three_phase: false },
    { id: 'well_pump',      name: 'Насос скважинный',          kind: 'motor',   power_w: 1100, cable_mm2: 2.5, breaker_a: 16, characteristic: 'D', rcd_diff: 30,  rcd_type: 'A', wet: true,  three_phase: false },
    { id: 'septic_pump',    name: 'Насос септика',             kind: 'motor',   power_w: 500,  cable_mm2: 2.5, breaker_a: 10, characteristic: 'D', rcd_diff: 30,  rcd_type: 'A', wet: true,  three_phase: false },
    { id: 'underfloor',     name: 'Тёплый пол (ванная, кухня)', kind: 'heating', power_w: 3000, cable_mm2: 2.5, breaker_a: 16, characteristic: 'C', rcd_diff: 10, rcd_type: 'A', wet: true,  three_phase: false },
    { id: 'sauna',          name: 'Сауна, электрокаменка 9 кВт', kind: 'power',  power_w: 9000, cable_mm2: 10,  breaker_a: 40, characteristic: 'C', rcd_diff: 10,  rcd_type: 'A', wet: true,  three_phase: false },
    { id: 'gas_boiler',     name: 'Газовый котёл (насос, автоматика)', kind: 'motor', power_w: 200, cable_mm2: 1.5, breaker_a: 10, characteristic: 'C', rcd_diff: 10, rcd_type: 'A', wet: true, three_phase: false },
    { id: 'ev_home_7kw',    name: 'Зарядка электромобиля 7.4 кВт', kind: 'ev',  power_w: 7400, cable_mm2: 6,   breaker_a: 32, characteristic: 'C', rcd_diff: 30,  rcd_type: 'B', wet: false, three_phase: false },
    { id: 'ev_home_22kw',   name: 'Зарядка электромобиля 22 кВт (3ф)', kind: 'ev', power_w: 22000, cable_mm2: 6, breaker_a: 32, characteristic: 'C', rcd_diff: 30,  rcd_type: 'B', wet: false, three_phase: true },
    { id: 'welder',         name: 'Сварочный аппарат (гараж)', kind: 'motor',   power_w: 5000, cable_mm2: 4,   breaker_a: 25, characteristic: 'D', rcd_diff: 30,  rcd_type: 'A', wet: false, three_phase: false }
  ];

  // ======================================================================
  // 6. ДВИЖОК ВАЛИДАЦИИ
  // ======================================================================
  // Дескриптор линии (line): {
  //   name, kind: 'light'|'socket'|'wet'|'power'|'ev'|'motor'|'heating',
  //   power_w, cable_mm2, length_m, breaker_current, rcd_current, rcd_type,
  //   wet, three_phase, critical (для расчёта резерва)
  // }
  // Дескриптор источника (source): {
  //   id, name, type: 'mains'|'generator'|'solar'|'battery'|'ups',
  //   power_w, switch_mode: 'ats'|'manual'|'none', coverage: 'all'|'L1'...
  // }
  // Панель (panel): { devices, lines, phases, capacity_modules, sources,
  //   links, external } — devices упорядочены по позиции на DIN-рейке.

  function push(issues, severity, code, message, devId) {
    issues.push({ severity: severity, code: code, message: message,
                  device_id: devId || null });
  }

  function round1(x) { return Math.round(x * 10) / 10; }

  // Пороги берутся из глобальной конфигурации, если загрузчик подключён.
  function threshold(name, fallback) {
    var sb = global.SB;
    return sb && typeof sb.cfg === 'function'
      ? sb.cfg('thresholds.' + name, fallback) : fallback;
  }

  function loadCurrent(powerW, threePhase) {
    return powerW / (threePhase ? Math.sqrt(3) * 400 : 230);
  }

  function sourceCurrent(powerW, threePhase) {
    return loadCurrent(powerW, threePhase);
  }

  function pickStandard(list, value) {
    for (var i = 0; i < list.length; i++) {
      if (list[i] >= value) return list[i];
    }
    return list[list.length - 1];
  }

  // --- Правило 1: кабель vs номинал АВ (ПУЭ гл. 1.3) ---
  function validateCable(dev, line, issues) {
    if (!dev || !line || !line.cable_mm2 || !dev.rated_current) return;
    var minS = MIN_SECTION_BY_CURRENT[dev.rated_current];
    if (!minS) return;
    if (line.cable_mm2 < minS) {
      push(issues, 'error', 'cable_section',
        'Кабель ' + line.cable_mm2 + ' мм2 меньше минимально допустимого ' +
        minS + ' мм2 для автомата ' + dev.rated_current + ' А (ПУЭ гл. 1.3). ' +
        'Линия: ' + (line.name || '?'), dev.id);
    } else if (dev.rated_current >= 20 && line.cable_mm2 < 2.5 &&
               line.kind === 'socket') {
      push(issues, 'warning', 'cable_section_soft',
        'Для розеточной группы 20 А и выше рекомендуется медь 2.5 мм2. ' +
        'Линия: ' + (line.name || '?'), dev.id);
    }
  }

  // --- Правило 2: предварительная проверка селективности АВ ---
  // Сравнение номиналов не доказывает селективность: для подтверждения нужны
  // времятоковые кривые, ток КЗ в точке установки и таблицы координации изготовителя.
  // Проверяем каждую групповую ветвь, а не только аппарат с максимальным In.
  function validateSelectivity(devices, issues) {
    var all = devices || [];
    var mains = all.filter(function (d) {
      return d.category === CATEGORY.MAIN_BREAKER;
    });
    var groups = all.filter(function (d) {
      return d.category === CATEGORY.GROUP_BREAKER;
    });
    if (!groups.length) return;

    groups.forEach(function (group) {
      var groupCurrent = Number(group.rated_current);
      if (!Number.isFinite(groupCurrent) || groupCurrent <= 0) {
        push(issues, 'warning', 'selectivity_data_missing',
          'Не задан корректный номинальный ток группового автомата «' +
          (group.name || group.id) + '». Предварительное сравнение селективности невозможно; ' +
          'уточните характеристики аппарата.', group.id);
        return;
      }

      if (mains.length !== 1) {
        push(issues, 'warning', 'selectivity_upstream_ambiguous',
          mains.length === 0
            ? 'Для группового автомата «' + (group.name || group.id) +
              '» не найден вводной автомат. Нельзя определить вышестоящую ступень защиты.'
            : 'Для группового автомата «' + (group.name || group.id) +
              '» найдено несколько вводных автоматов. Связь аппаратов по ветвям не задана, ' +
              'поэтому нельзя достоверно выбрать вышестоящий аппарат для сравнения.',
          group.id);
        return;
      }

      var main = mains[0];
      var mainCurrent = Number(main.rated_current);
      if (!Number.isFinite(mainCurrent) || mainCurrent <= 0) {
        push(issues, 'warning', 'selectivity_data_missing',
          'Не задан корректный номинальный ток вводного автомата «' +
          (main.name || main.id) + '». Предварительное сравнение с группой «' +
          (group.name || group.id) + '» невозможно.', group.id);
        return;
      }

      if (mainCurrent <= groupCurrent) {
        push(issues, 'error', 'selectivity',
          'Вводной автомат ' + mainCurrent + ' А не выше группового автомата «' +
          (group.name || group.id) + '» ' + groupCurrent + ' А. Номиналы не образуют ' +
          'ожидаемую ступень защиты; при коротком замыкании возможно отключение вводного ' +
          'аппарата. Проверьте схему и характеристики обоих аппаратов.', group.id);
      } else {
        push(issues, 'warning', 'selectivity',
          'Вводной автомат ' + mainCurrent + ' А выше группового автомата «' +
          (group.name || group.id) + '» ' + groupCurrent + ' А. Это только предварительное ' +
          'соотношение номиналов и не подтверждает селективность. Сверьте времятоковые ' +
          'характеристики, ожидаемый ток КЗ и таблицы координации производителя для этой пары.',
          group.id);
      }
    });
  }

  // --- Правило 3: УЗО линии — номинал, тип, дифток ---
  function validateRcdForLine(line, issues) {
    if (!line) return;
    var policy = RCD_POLICY[line.kind];
    // Дифференциальный ток (мА) и номинальный ток контактов (А) —
    // разные характеристики. Старое поле rcd_current оставлено как
    // совместимый источник только для дифференциальной уставки.
    var rcdDiff = line.rcd_diff_current || line.rcd_current;
    var rcdRated = line.rcd_rated_current;
    var rcdT = line.rcd_type;
    var mandatory = { wet: 1, socket: 1, ev: 1, heating: 1 };
    if (!rcdDiff) {
      if (mandatory[line.kind]) {
        push(issues, 'error', 'load_rcd_missing',
          'Линия «' + (line.name || line.kind) + '» обязана иметь УЗО ' +
          (policy ? policy.diffCurrent : 30) + ' мА (ПУЭ 7.1.71, СП 256). ' +
          (policy ? policy.note : ''), null);
      } else if (line.kind === 'motor') {
        push(issues, 'warning', 'load_rcd_missing',
          'Для двигательной линии «' + (line.name || '?') +
          '» рекомендуется УЗО 30 мА (наружные насосы — обязательно).', null);
      }
      return;
    }
    if (policy && rcdDiff > policy.diffCurrent) {
      push(issues, 'warning', 'rcd_diff_current',
        'Для «' + line.kind + '» рекомендуется УЗО ' + policy.diffCurrent +
        ' мА, установлено ' + rcdDiff + ' мА. ' + policy.note +
        '. Линия: ' + (line.name || '?'), null);
    }
    if (rcdT === 'AC' && policy) {
      push(issues, 'warning', 'rcd_type_ac',
        'УЗО типа AC может не срабатывать с импульсными блоками питания и ' +
        'LED. Рекомендуется тип A' + (line.kind === 'ev' ? ' или B' : '') +
        '. Линия: ' + (line.name || '?'), null);
    }
    if (line.kind === 'ev' && rcdT !== 'B') {
      push(issues, 'warning', 'ev_rcd',
        'Для зарядки EV нужен тип B или тип A с RDC-DD (обнаружение ' +
        'постоянного тока утечки 6 мА) — ГОСТ IEC 61851-1.', null);
    }
    if (line.breaker_current && rcdRated &&
        rcdRated < line.breaker_current * threshold('rcd_margin_over_breaker', 1.0)) {
      push(issues, 'error', 'rcd_undercurrent',
        'Номинальный ток УЗО (' + rcdRated + ' А) меньше номинала автомата линии (' +
        line.breaker_current + ' А). Контакты УЗО могут перегреваться — ' +        'возьмите УЗО с номиналом не ниже автомата.', null);
    }
  }

  // --- Правило 4: автомат линии vs мощность потребителя ---
  function validateLoad(line, issues) {
    if (!line || !line.power_w) return;
    var iCalc = loadCurrent(line.power_w, !!line.three_phase);
    var b = line.breaker_current;
    if (!b) {
      push(issues, 'warning', 'no_breaker',
        'Линия «' + (line.name || '?') + '» без автомата — добавьте защиту ' +
        'от перегрузки и короткого замыкания (ПУЭ гл. 3.1).', null);
      return;
    }
    if (b < iCalc * threshold('load_breaker_min_margin', 1.0)) {
      push(issues, 'error', 'load_breaker_low',
        'Номинал автомата ' + b + ' А меньше расчётного тока линии ' +
        round1(iCalc) + ' А (мощность ' + line.power_w + ' Вт): автомат ' +
        'будет отключаться в штатном режиме (ПУЭ гл. 3.1). ' +
        'Линия: ' + (line.name || '?'), null);
    } else if (b > iCalc * threshold('load_breaker_high_factor', 2.5) &&
               line.kind !== 'motor' && iCalc >= 4 && b > 10) {
      // Минимальный стандартный номинал 6/10 А для освещения и мелких
      // нагрузок — это не «ослабленная защита», поэтому не шумим.
      push(issues, 'warning', 'load_breaker_high',
        'Номинал автомата ' + b + ' А заметно выше расчётного тока ' +
        round1(iCalc) + ' А: защита от перегрузки ослаблена. ' +
        'Линия: ' + (line.name || '?'), null);
    }
    // Падение напряжения на длинной линии (СП 256.1325800.2016).
    if (line.length_m && line.cable_mm2 && iCalc > 0) {
      var u = line.three_phase ? 400 : 230;
      var drop = (line.three_phase ? 1.73 : 2) * 0.0175 * line.length_m *
                 iCalc / line.cable_mm2 / u * 100;
      var dropError = threshold('voltage_drop_error_pct', 5);
      var dropWarn = threshold('voltage_drop_warn_pct', 3);
      if (drop > dropError) {
        push(issues, 'error', 'voltage_drop',
          'Падение напряжения на линии «' + (line.name || '?') + '» около ' +
          round1(drop) + '% (>5%). Увеличьте сечение или сократите длину.',
          null);
      } else if (drop > dropWarn) {
        push(issues, 'warning', 'voltage_drop',
          'Падение напряжения на линии «' + (line.name || '?') + '» около ' +
          round1(drop) + '% — близко к пределу 5%. Проверьте сечение.',
          null);
      }
    }
  }

  // --- Согласование числа полюсов группового автомата с линией ---
  // Проверяем только явно известное число полюсов; тип аппарата и схема
  // подключения должны подтверждаться отдельной проверкой клемм.
  function validateLinePoles(line, issues) {
    if (!line) return;
    var poles = Number(line.breaker_poles);
    if (!Number.isInteger(poles) || poles < 1) return;
    if (line.three_phase === true && poles < 3) {
      push(issues, 'error', 'line_breaker_poles',
        'Трёхфазная линия «' + (line.name || line.id || '?') +
        '» связана с автоматом ' + poles +
        'P. Для трёхфазной линии нужен аппарат не менее чем с тремя силовыми полюсами; ' +
        'проверьте выбранную модель и схему.', line.id || null);
    } else if (line.three_phase !== true && poles > 2) {
      push(issues, 'error', 'line_breaker_poles',
        'Однофазная линия «' + (line.name || line.id || '?') +
        '» связана с автоматом ' + poles +
        'P. Проверьте соответствие числа полюсов фазности линии.', line.id || null);
    }
  }

  // --- Правило 5: последовательность в цепи (ввод -> щит) ---
  var CHAIN_ORDER = [
    CATEGORY.MAIN_BREAKER, CATEGORY.SPD, CATEGORY.VOLTAGE_RELAY,
    CATEGORY.RCD, CATEGORY.RCBO, CATEGORY.GROUP_BREAKER
  ];
  function chainIndex(dev) {
    if (!dev) return -1;
    var i = CHAIN_ORDER.indexOf(dev.category);
    if (dev.category === CATEGORY.RCD && dev.diff_current &&
        dev.diff_current <= 100 && !(dev.rules || {}).fire_rcd) {
      i = CHAIN_ORDER.indexOf(CATEGORY.RCBO); // обычное УЗО — не противопожарное
    }
    return i;
  }
  function validateChain(devices, issues) {
    for (var i = 1; i < devices.length; i++) {
      var prev = devices[i - 1], curr = devices[i];
      // Ребёнок группового УЗО завершает свою ветвь; следующий аппарат —
      // начало новой группы, а не нарушение порядка вводной части.
      if (prev.parent_id) continue;
      var a = chainIndex(prev), b = chainIndex(curr);
      if (a === -1 || b === -1) continue;
      if (b < a) {
        push(issues, 'warning', 'chain_order',
          'Нарушен порядок установки: ' + (curr.name || curr.category) +
          ' стоит выше, чем ' + (prev.name || prev.category) +
          '. Ожидаемая последовательность: вводной АВ -> УЗИП -> реле ' +
          'напряжения -> противопожарное УЗО -> групповые аппараты.', curr.id);
      }
    }
  }

  // --- Проверка защиты УЗО от сверхтока со стороны ввода ---
  // Номинал УЗО по дифференциальному току (мА) не заменяет его
  // номинальный ток контактов (А). Если вводной автомат выше In УЗО,
  // наличие подходящей защиты от перегрузки не подтверждено.
  function validateRcdOvercurrentProtection(devices, issues) {
    var mains = (devices || []).filter(function (d) {
      return d.category === CATEGORY.MAIN_BREAKER &&
        Number.isFinite(Number(d.rated_current)) && Number(d.rated_current) > 0;
    });
    if (!mains.length) return;
    var upstream = mains[mains.length - 1];
    (devices || []).forEach(function (d) {
      if (d.category !== CATEGORY.RCD ||
          !Number.isFinite(Number(d.rated_current)) ||
          Number(d.rated_current) <= 0) return;
      // Если нижестоящие автоматы ограничивают ток через УЗО, оно защищено
      // ими; сравнивать только с вводом в этом случае не нужно.
      var children = (devices || []).filter(function (x) {
        return x.parent_id === d.id;
      });
      var maxChild = 0;
      children.forEach(function (x) {
        maxChild = Math.max(maxChild, Number(x.rated_current) || 0);
      });
      if (children.length && maxChild <= Number(d.rated_current)) return;
      if (Number(upstream.rated_current) > Number(d.rated_current)) {
        push(issues, 'warning', 'rcd_upstream_overcurrent',
          'Номинал вводного автомата (' + upstream.rated_current +
          ' А) выше номинального тока УЗО «' + (d.name || d.id) +
          '» (' + d.rated_current + ' А). По этим данным не подтверждена ' +
          'защита УЗО от перегрузки. Проверьте допустимую защиту и координацию ' +
          'по документации производителя; может потребоваться отдельная ' +
          'защита или другой номинал УЗО.', d.id);
      }
    });
  }

  // --- Правило 6: шины N и PE (ПУЭ гл. 1.7, ГОСТ 32395-2020) ---
  function validateBuses(panel, issues) {
    var hasN = false, hasPE = false;
    (panel.devices || []).forEach(function (d) {
      if (d.category === CATEGORY.BUSBAR) {
        if (d.rules && d.rules.bus === 'N') hasN = true;
        if (d.rules && d.rules.bus === 'PE') hasPE = true;
      }
    });
    if (!hasN) push(issues, 'error', 'no_n_bus',
      'В щите нет шины N (рабочего нуля). ГОСТ 32395-2020 требует ' +
      'отдельные шины N и PE.');
    if (!hasPE) push(issues, 'error', 'no_pe_bus',
      'В щите нет шины PE (защитного заземления). Объединение N и PE после ' +
      'точки разделения запрещено (ПУЭ гл. 1.7).');
  }

  // --- Связность групповых аппаратов с УЗО (логическая модель) ---
  // parent_id задаёт принадлежность группового автомата конкретному УЗО.
  // Это проверка структуры проекта, а не физической трассировки N-проводника:
  // геометрические провода SVG не входят в модель validateLayout.
  function validateRcdGroups(devices, issues) {
    var all = devices || [];
    var byId = Object.create(null);
    all.forEach(function (d) {
      if (d && d.id) byId[d.id] = d;
    });
    all.forEach(function (d) {
      if (!d || d.category !== CATEGORY.GROUP_BREAKER || !d.parent_id) return;
      var parent = byId[d.parent_id];
      if (!parent) {
        push(issues, 'error', 'rcd_parent_missing',
          'Для группового автомата «' + (d.name || d.id) +
          '» указана несуществующая родительская группа «' + d.parent_id +
          '». Проверьте связь с УЗО или удалите устаревшую привязку.', d.id);
        return;
      }
      if (parent.category !== CATEGORY.RCD) {
        push(issues, 'error', 'rcd_parent_invalid',
          'Групповой автомат «' + (d.name || d.id) +
          '» привязан к «' + (parent.name || parent.id) +
          '», но родительский аппарат не является УЗО. ' +
          'Каждая группа должна быть связана с корректным аппаратом защиты.', d.id);
      }
    });
  }

  // --- Правило 7: фазность вводного автомата ---
  function validatePhases(panel, issues) {
    var is3f = panel.phases === 3;
    (panel.devices || []).forEach(function (d) {
      if (d.category !== CATEGORY.MAIN_BREAKER) return;
      if (is3f && d.poles < 3) {
        push(issues, 'error', 'phase_poles',
          'В трёхфазном щите вводной автомат должен быть 3P/4P, найден ' +
          d.poles + 'P. Аппарат: ' + (d.name || d.id), d.id);
      }
      if (!is3f && d.poles > 2) {
        push(issues, 'error', 'phase_poles',
          'В однофазном щите вводной автомат должен быть 1P/2P. ' +
          'Аппарат: ' + (d.name || d.id), d.id);
      }
    });
  }

  // Проверка баланса нагрузок: трёхфазная мощность распределяется
  // равномерно, однофазные линии учитываются только при явном назначении.
  // Неизвестную фазу не приписываем автоматически к L1.
  function validatePhaseBalance(panel, issues) {
    if (panel.phases !== 3 || !panel.lines || !panel.lines.length) return;
    var totals = [0, 0, 0], missing = [];
    panel.lines.forEach(function (line) {
      var power = Number(line.power_w) || 0;
      if (line.three_phase === true) {
        var perPhase = power / 3;
        totals[0] += perPhase;
        totals[1] += perPhase;
        totals[2] += perPhase;
        return;
      }

      var phase = line.phase === null || line.phase === undefined ||
        line.phase === '' ? NaN : Number(line.phase);
      if (phase !== 0 && phase !== 1 && phase !== 2) {
        missing.push(line);
        return;
      }
      totals[phase] += power;
    });

    missing.forEach(function (line) {
      push(issues, 'warning', 'phase_assignment_missing',
        'Для однофазной линии «' + (line.name || line.id || '?') +
        '» не назначена корректная фаза L1/L2/L3. Назначьте фазу, чтобы ' +
        'проверка распределения нагрузки по фазам была достоверной.',
        line.id || null);
    });
    if (missing.length) return;

    var total = totals[0] + totals[1] + totals[2];
    if (!total) return;
    var average = total / 3;
    var imbalance = (Math.max.apply(Math, totals) -
      Math.min.apply(Math, totals)) / average * 100;
    var warn = threshold('phase_imbalance_warn_pct', 15);
    var error = threshold('phase_imbalance_error_pct', 25);
    if (imbalance > error) {
      push(issues, 'error', 'phase_imbalance',
        'Перекос фаз около ' + round1(imbalance) +
        '% превышает допустимый порог ' + error +
        '%. Перераспределите однофазные нагрузки.', null);
    } else if (imbalance > warn) {
      push(issues, 'warning', 'phase_imbalance',
        'Перекос фаз около ' + round1(imbalance) +
        '% превышает рекомендуемый порог ' + warn +
        '%. По возможности перераспределите нагрузки.', null);
    }
  }

  // --- Правило 8: УЗИП требует аппарат перед ним ---
  function validateSpd(devices, issues) {
    (devices || []).forEach(function (d, i) {
      if (d.category !== CATEGORY.SPD) return;
      if (i === 0) {
        push(issues, 'error', 'spd_no_upstream',
          'УЗИП стоит первым в щите. Нужен автомат или предохранитель ' +
          'перед ним (ГОСТ IEC 61643-11).', d.id);
      }
    });
  }

  // --- Правило 9: резервные источники и переключатели ---
  function sourceName(s) { return s.name || s.id || s.type || 'источник'; }

  function validateReserve(panel, issues) {
    var devices = panel.devices || [];
    var sources = panel.sources || [];
    var contactors = devices.filter(function (d) {
      return d.category === CATEGORY.CONTACTOR; });
    var changeovers = devices.filter(function (d) {
      return d.category === CATEGORY.CHANGE_OVER; });
    var atsCtrl = devices.filter(function (d) {
      return d.category === CATEGORY.ATS_CONTROLLER; });
    var reserveBreakers = devices.filter(function (d) {
      return d.category === CATEGORY.RESERVE_BREAKER; });
    var nonMains = sources.filter(function (s) {
      return s.type && s.type !== SOURCE_TYPES.MAINS; });

    if (nonMains.length > 0 &&
        contactors.length + changeovers.length === 0) {
      push(issues, 'error', 'reserve_switch_required',
        'В проекте есть резервные источники (' +
        nonMains.map(sourceName).join(', ') + '), но в щите нет ни контактора, ' +
        'ни реверсивного переключателя. Прямая связь резервного источника с ' +
        'сетью запрещена (ГОСТ IEC 60947-6-1).', null);
    }

    nonMains.forEach(function (s) {
      var three = panel.phases === 3 && (!s.coverage || s.coverage === 'all');
      var iSrc = sourceCurrent(s.power_w || 0, three);

      if (s.switch_mode === 'ats' && contactors.length === 0) {
        push(issues, 'error', 'reserve_switch_required',
          'Источник «' + sourceName(s) + '» настроен на АВР, но в щите нет ' +
          'контактора. Добавьте контактор (ГОСТ IEC 60947-6-1).', null);
      }
      if (s.switch_mode === 'ats' && contactors.length > 0 &&
          atsCtrl.length === 0) {
        push(issues, 'warning', 'ats_controller_missing',
          'Для автоматического переключения нужен контроллер АВР: БМР или ' +
          'блок АВР с контролем фаз (ГОСТ IEC 60947-6-1).', null);
      }
      if (s.switch_mode === 'manual' && changeovers.length === 0) {
        push(issues, 'error', 'reserve_switch_required',
          'Источник «' + sourceName(s) + '» настроен на ручное переключение, ' +
          'но в щите нет реверсивного переключателя (ГОСТ IEC 60947-3).', null);
      }

      var swList = contactors.concat(changeovers);
      if (swList.length > 0) {
        var maxSw = 0;
        swList.forEach(function (x) {
          if ((x.rated_current || 0) > maxSw) maxSw = x.rated_current;
        });
        if (iSrc > maxSw) {
          push(issues, 'error', 'reserve_rating',
            'Ток источника «' + sourceName(s) + '» около ' + round1(iSrc) +
            ' А превышает номинал коммутирующего аппарата ' + maxSw +
            ' А. Возьмите переключатель/контактор на ступень выше ' +
            '(ГОСТ IEC 60947-3, 60947-4-1).', null);
        }
      }

      if (reserveBreakers.length === 0) {
        push(issues, 'warning', 'reserve_breaker_required',
          'Для источника «' + sourceName(s) + '» рекомендован автомат резерва ' +
          'перед переключателем (ПУЭ гл. 3.1).', null);
      }

      if (s.type === SOURCE_TYPES.GENERATOR) {
        var total = 0;
        (panel.lines || []).forEach(function (l) {
          total += (l.power_w || 0) * (l.critical ? 1 : threshold('generator_coverage_factor', 0.4));
        });
        if (s.power_w && total > s.power_w * 0.8) {
          push(issues, 'warning', 'generator_power',
            'Мощность генератора ' + round1(s.power_w / 1000) + ' кВт мала для ' +
            'расчётной нагрузки ' + round1(total / 1000) + ' кВт (критические ' +
            'линии считаются полностью, остальные с коэффициентом ' + threshold('generator_coverage_factor', 0.4) + '). ' +
            'Оставьте критические линии или возьмите генератор мощнее.', null);
        }
      }

      (panel.links || []).forEach(function (lk) {
        if (lk.kind === 'direct' && (lk.from === s.id || lk.to === s.id)) {
          push(issues, 'error', 'generator_direct',
            'Источник «' + sourceName(s) + '» подключён напрямую, без ' +
            'переключателя. Прямая связь генератора и сети опасна: при ' +
            'восстановлении сети возможно включение на параллельную работу. ' +
            'Нужен реверсивный переключатель или контактор с блокировкой.',
            null);
        }
      });
    });
  }

  // --- Правило 10: внешнее оборудование за щитом ---
  function validateExternal(panel, issues) {
    var ext = panel.external || [];
    var hasHybridInverter = ext.some(function (e) {
      return e.type === 'solar_inverter' && e.hybrid; });
    var hasSolar = ext.some(function (e) {
      return e.type === 'solar_inverter'; });

    ext.forEach(function (e) {
      if (e.type === 'solar_inverter' && !e.hybrid) {
        push(issues, 'warning', 'solar_anti_islanding',
          'Сетевой инвертор «' + (e.name || e.id) + '» отключается при ' +
          'пропадании сети и не совместим с генератором: он заглушается по ' +
          'островному режиму (ГОСТ IEC 62116). Для автономного режима нужен ' +
          'гибридный инвертор с АКБ.', null);
      }
      if (e.type === 'battery' && !hasHybridInverter) {
        push(issues, 'warning', 'battery_no_inverter',
          'Аккумулятор «' + (e.name || e.id) + '» подключается только через ' +
          'гибридный инвертор или отдельный инвертор 12/48В -> 230В. Без ' +
          'инвертора АКБ не отдаст энергию в сеть.', null);
      }
      if (e.type === 'generator' && hasSolar) {
        push(issues, 'warning', 'solar_generator_conflict',
          'Генератор и сетевой солнечный инвертор в одной схеме: инвертор ' +
          'должен мгновенно глушиться при переходе на генератор (островной ' +
          'режим, ГОСТ IEC 62116). Проверьте настройку анти-айлендинга.', null);
      }
      if (e.type === 'ev_charger') {
        var evLines = (panel.lines || []).filter(function (l) {
          return l.kind === 'ev'; });
        if (evLines.length === 0) {
          push(issues, 'warning', 'ev_line_missing',
            'Зарядная станция есть во внешнем оборудовании, но линии типа ' +
            '«ev» в щите нет. Добавьте выделенную линию: кабель от ' +
            (e.rules.min_cable_mm2 || 6) + ' мм2, автомат от ' +
            (e.rules.min_breaker_a || 32) + ' А, УЗО 30 мА типа B или A с ' +
            'RDC-DD (ГОСТ IEC 61851-1).', null);
        } else {
          evLines.forEach(function (l) {
            var needB = Math.max(e.rules.min_breaker_a || 32, threshold('ev_min_breaker_a', 20));
            var needS = e.rules.min_cable_mm2 || 6;
            if (l.breaker_current && l.breaker_current < needB) {
              push(issues, 'error', 'ev_cable',
                'Автомат линии EV ' + l.breaker_current + ' А меньше ' +
                'требуемого для станции «' + (e.name || e.id) + '» (' + needB +
                ' А). Линия: ' + (l.name || '?'), null);
            }
            if (l.cable_mm2 && l.cable_mm2 < needS) {
              push(issues, 'error', 'ev_cable',
                'Кабель линии EV ' + l.cable_mm2 + ' мм2 меньше требуемого ' +
                needS + ' мм2 для станции «' + (e.name || e.id) + '». ' +
                'Линия: ' + (l.name || '?'), null);
            }
          });
        }
      }
      if (e.type === 'stabilizer' && hasSolar) {
        push(issues, 'info', 'stabilizer_solar',
          'Стабилизатор и солнечный инвертор: инвертор обычно подключают ' +
          'после стабилизатора или напрямую к вводу — уточните по документации.', null);
      }
    });

    // УЗО типа AC несовместимо с инверторной генерацией.
    if (hasSolar) {
      (panel.lines || []).forEach(function (l) {
        if (l.rcd_type === 'AC') {
          push(issues, 'warning', 'solar_rcd_type',
            'При солнечной генерации УЗО типа AC в линии «' +
            (l.name || '?') + '» может пропустить утечку постоянной ' +
            'составляющей. Используйте тип A/B (ГОСТ IEC 61008-1).', null);
        }
      });
    }
  }

  // --- Правило 11: ёмкость щита (ГОСТ IEC 61439-1) ---
  function validateCapacity(panel, issues) {
    if (!panel.capacity_modules) return;
    var used = 0;
    (panel.devices || []).forEach(function (d) {
      if (EXTERNAL_CATEGORIES.indexOf(d.category) !== -1) return;
      used += d.width_modules || 0;
    });
    if (used > panel.capacity_modules) {
      push(issues, 'error', 'panel_capacity',
        'Занято ' + used + ' модулей при ёмкости щита ' +
        panel.capacity_modules + '. Превышение монтажного и теплового ' +
        'лимита НКУ (ГОСТ IEC 61439-1).', null);
    } else if (used > 0 && panel.capacity_modules - used < threshold('capacity_free_modules_min', 2)) {
      push(issues, 'warning', 'panel_capacity',
        'Осталось меньше 2 свободных модулей: запаса под расширение нет.', null);
    }
  }

  // ======================================================================
  // 7. АГРЕГАТОР ВАЛИДАЦИИ
  // ======================================================================
  function validateLayout(input) {
    input = input || {};
    var panel = {
      devices: input.devices || [],
      lines: input.lines || [],
      phases: input.phases || 1,
      capacity_modules: input.capacity_modules || null,
      sources: input.sources || [],
      links: input.links || [],
      external: input.external || []
    };
    var issues = [];

    // Линии и потребители.
    (panel.lines || []).forEach(function (line) {
      var dev = line.breaker_id ? getById(line.breaker_id) : null;
      if (!dev && line.breaker_current) {
        dev = { id: 'virtual_breaker', category: CATEGORY.GROUP_BREAKER,
                rated_current: line.breaker_current, name: 'Автомат линии' };
      }
      validateCable(dev, line, issues);
      validateLinePoles(line, issues);
      validateLoad(line, issues);
      validateRcdForLine(line, issues);
    });

    // Щитовые аппараты.
    validateSelectivity(panel.devices, issues);
    validateChain(panel.devices, issues);
    validateRcdOvercurrentProtection(panel.devices, issues);
    validateBuses(panel, issues);
    validateRcdGroups(panel.devices, issues);
    validatePhases(panel, issues);
    validatePhaseBalance(panel, issues);
    validateSpd(panel.devices, issues);
    validateCapacity(panel, issues);

    // Резерв и внешнее оборудование.
    validateReserve(panel, issues);
    validateExternal(panel, issues);

    return issues;
  }

  // ======================================================================
  // 8. ССЫЛКИ НА НОРМАТИВЫ (для подсказок в UI)
  // ======================================================================
  var RULE_REFERENCES = {
    cable_section: 'ПУЭ, 7-е изд., гл. 1.3 (допустимые токи проводников)',
    cable_section_soft: 'СП 256.1325800.2016, разд. 10',
    selectivity: 'ПУЭ, 7-е изд., п. 3.1.8-3.1.9',
    rcd_undercurrent: 'ГОСТ IEC 61008-1; практика: In УЗО >= In АВ',
    rcd_type_ac: 'ПУЭ п. 7.1.88; СП 256.1325800.2016',
    rcd_diff_current: 'ПУЭ п. 7.1.71-7.1.88; СП 256.1325800.2016',
    load_rcd_missing: 'ПУЭ п. 7.1.71-7.1.88; СП 256.1325800.2016',
    chain_order: 'СП 256.1325800.2016; типовые схемы ввода',
    no_n_bus: 'ГОСТ 32395-2020; ПУЭ гл. 1.7',
    no_pe_bus: 'ПУЭ гл. 1.7',
    rcd_parent_missing: 'Структурная проверка групп УЗО',
    rcd_parent_invalid: 'Структурная проверка групп УЗО',
    phase_poles: 'ГОСТ IEC 60898-1',
    line_breaker_poles: 'ГОСТ IEC 60898-1; проверка соответствия полюсности линии',
    spd_no_upstream: 'ГОСТ IEC 61643-11',
    panel_capacity: 'ГОСТ IEC 61439-1/-2',
    reserve_switch_required: 'ГОСТ IEC 60947-6-1 (переключатели резерва)',
    reserve_breaker_required: 'ПУЭ гл. 3.1',
    reserve_rating: 'ГОСТ IEC 60947-3 (переключатели), 60947-4-1 (контакторы)',
    ats_controller_missing: 'ГОСТ IEC 60947-6-1',
    generator_direct: 'ГОСТ IEC 60947-6-1; запрет параллельной работы с сетью',
    generator_power: 'СП 256.1325800.2016; методика расчёта резерва',
    solar_anti_islanding: 'ГОСТ IEC 62116 (островной режим инверторов)',
    solar_rcd_type: 'ГОСТ IEC 61008-1 (типы УЗО)',
    solar_generator_conflict: 'ГОСТ IEC 62116; документация инвертора',
    battery_no_inverter: 'требования производителей гибридных инверторов',
    ev_cable: 'ГОСТ IEC 61851-1',
    ev_rcd: 'ГОСТ IEC 61851-1; СП 256.1325800.2016',
    ev_line_missing: 'ГОСТ IEC 61851-1',
    load_breaker_low: 'ПУЭ гл. 3.1 (защита от перегрузки)',
    load_breaker_high: 'ПУЭ гл. 3.1',
    no_breaker: 'ПУЭ гл. 3.1',
    voltage_drop: 'СП 256.1325800.2016 (падение напряжения)',
    stabilizer_solar: 'документация производителя инвертора'
  };

  function ruleReference(code) {
    return RULE_REFERENCES[code] || 'без привязки к нормативу';
  }

  // ======================================================================
  // 9. СЕРВИСНЫЕ ФУНКЦИИ
  // ======================================================================
  function getById(id) {
    if (!id) return null;
    for (var i = 0; i < DEVICES.length; i++) {
      if (DEVICES[i].id === id) return DEVICES[i];
    }
    for (var j = 0; j < EXTERNAL_EQUIPMENT.length; j++) {
      if (EXTERNAL_EQUIPMENT[j].id === id) return EXTERNAL_EQUIPMENT[j];
    }
    return null;
  }

  function byCategory(cat) {
    return DEVICES.filter(function (d) { return d.category === cat; });
  }

  function byGroup(group) {
    if (group === 'external') return EXTERNAL_EQUIPMENT.slice();
    if (group === 'loads') return LOAD_CATALOG.slice();
    return DEVICES.slice();
  }

  function externalDevices() { return EXTERNAL_EQUIPMENT.slice(); }

  function loadCatalog() { return LOAD_CATALOG.slice(); }

  function loadById(id) {
    for (var i = 0; i < LOAD_CATALOG.length; i++) {
      if (LOAD_CATALOG[i].id === id) return LOAD_CATALOG[i];
    }
    return null;
  }

  // Рекомендованный номинал АВ под мощность: ближайший стандартный номинал
  // сверху по расчётному току, без отдельного «запаса 15%», чтобы не
  // расходиться с pickBreaker() основной автосборки.
  function suggestBreakerForLoad(powerW, threePhase) {
    if (!powerW) return null;
    return pickStandard(BREAKER_CURRENTS,
      Math.ceil(loadCurrent(powerW, !!threePhase)));
  }

  // Минимальное сечение кабеля под ток автомата (ПУЭ гл. 1.3).
  function suggestCableFor(current) {
    if (!current) return null;
    var nominal = pickStandard(BREAKER_CURRENTS, current);
    return MIN_SECTION_BY_CURRENT[nominal] || null;
  }

  // Рекомендованное УЗО под линию: дифток и тип по назначению,
  // номинал — на ступень выше автомата линии (ГОСТ IEC 61008-1).
  function suggestRcdFor(line) {
    if (!line) return null;
    var policy = RCD_POLICY[line.kind];
    if (!policy) return null;
    var breaker = line.breaker_current ||
      suggestBreakerForLoad(line.power_w, line.three_phase) || 16;
    var rcdCurrent = pickStandard([25, 40, 63, 80], breaker);
    return {
      diff_current: policy.diffCurrent,
      type: policy.type,
      rated_current: rcdCurrent,
      note: policy.note
    };
  }

  // Рекомендация по переключателю резервного источника.
  function suggestReserveSwitch(source, panelPhases) {
    if (!source || source.type === SOURCE_TYPES.MAINS) return null;
    var three = panelPhases === 3 && (!source.coverage ||
      source.coverage === 'all');
    var iSrc = sourceCurrent(source.power_w || 0, three);
    var swCurrent = pickStandard(BREAKER_CURRENTS,
      Math.ceil(iSrc * 1.25));
    var result = { current: swCurrent, source_current: round1(iSrc) };
    if (source.switch_mode === 'ats') {
      result.contactor_ids = byCategory(CATEGORY.CONTACTOR).filter(function (c) {
        return c.rated_current >= swCurrent; }).map(function (c) {
          return c.id; });
      result.ats_controller_ids = byCategory(CATEGORY.ATS_CONTROLLER)
        .map(function (c) { return c.id; });
    } else {
      result.change_over_ids = byCategory(CATEGORY.CHANGE_OVER).filter(
        function (c) { return c.rated_current >= swCurrent; })
        .map(function (c) { return c.id; });
    }
    return result;
  }

  // ======================================================================
  // 10. ЭКСПОРТ
  // ======================================================================
  var SB = {
    version: function () { return CATALOG_VERSION; },
    categories: CATEGORY,
    validateLayout: validateLayout,
    getById: getById,
    byCategory: byCategory,
    byGroup: byGroup,
    loadById: loadById,
    suggestBreakerForLoad: suggestBreakerForLoad,
    suggestCableFor: suggestCableFor,
    suggestRcdFor: suggestRcdFor,
    suggestReserveSwitch: suggestReserveSwitch,
    externalDevices: externalDevices,
    loadCatalog: loadCatalog,
    ruleReference: ruleReference,
    tables: {
      minSection: MIN_SECTION_BY_CURRENT,
      allowedCurrent: ALLOWED_CURRENT_BY_SECTION,
      breakerCurrents: BREAKER_CURRENTS,
      rcdCurrents: RCD_CURRENTS,
      rcdPolicy: RCD_POLICY,
      rcdTypes: RCD_TYPES,
      tripCharacteristics: TRIP_CHARACTERISTICS,
      sourceTypes: SOURCE_TYPES
    }
  };

  global.EQUIPMENT_CATALOG = {
    version: CATALOG_VERSION,
    categories: CATEGORY,
    devices: DEVICES,
    external: EXTERNAL_EQUIPMENT,
    loads: LOAD_CATALOG,
    ruleReferences: RULE_REFERENCES
  };
  global.SB = SB;
})(typeof window !== 'undefined' ? window : this);