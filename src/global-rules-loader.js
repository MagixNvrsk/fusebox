/**
 * ShieldBuilder — Загрузчик глобальных правил (global-rules.json)
 * Версия 1.0.0 · чистый JS (ES2019+), без зависимостей
 *
 * Слой конфигурации ПОВЕРХ equipment-catalog.js:
 *  - thresholds: пороги правил (действуют после патча каталога, см. ниже);
 *  - rcd_policy: политика УЗО — применяется сразу (патч по ссылке);
 *  - profiles:   строгость relaxed / default / strict;
 *  - rules:      отключение правил, переопределение severity и текстов.
 *
 * Подключение (после equipment-catalog.js):
 *   <script src="equipment-catalog.js"></script>
 *   <script src="global-rules-loader.js"></script>
 *
 * API:
 *   SB.loadGlobalRules('global-rules.json')  — Promise, загрузка с сервера
 *   SB.setGlobalRules(obj)                   — применить объект конфига вручную
 *   SB.applyProfile('strict')                — переключить профиль строгости
 *   SB.cfg('thresholds.voltage_drop_warn_pct', 3) — прочитать порог с fallback
 *   SB.activeProfile()                       — имя активного профиля
 */
(function (global) {
  'use strict';

  // Встроенный fallback: совпадает с global-rules.json. Нужен, чтобы валидатор
  // работал даже если JSON не доступен (открытие index.html через file://).
  var DEFAULT_CONFIG = {
    version: '1.0.0',
    active_profile: 'default',
    thresholds: {
      load_breaker_min_margin: 1.1,
      load_breaker_high_factor: 2.5,
      voltage_drop_warn_pct: 3,
      voltage_drop_error_pct: 5,
      phase_imbalance_warn_pct: 15,
      phase_imbalance_error_pct: 25,
      capacity_free_modules_min: 2,
      generator_coverage_factor: 0.4,
      selectivity_min_ratio: 1.6,
      rcd_margin_over_breaker: 1.0,
      ev_min_breaker_a: 20
    },
    rcd_policy: {
      wet:     { diffCurrent: 10, type: 'A', note: 'влажные помещения: УЗО 10 мА, тип A' },
      socket:  { diffCurrent: 30, type: 'A', note: 'розеточные группы: УЗО 30 мА' },
      light:   { diffCurrent: 30, type: 'A', note: 'освещение: УЗО 30 мА или без УЗО' },
      power:   { diffCurrent: 30, type: 'A', note: 'мощные потребители: УЗО 30 мА (100 мА по расчёту)' },
      ev:      { diffCurrent: 30, type: 'B', note: 'зарядка EV: УЗО 30 мА типа B или типа A с RDC-DD' },
      motor:   { diffCurrent: 30, type: 'A', note: 'двигатели и насосы: УЗО 30 мА, тип A' },
      heating: { diffCurrent: 10, type: 'A', note: 'тёплый пол и обогрев во влажных зонах: УЗО 10 мА' }
    },
    profiles: {
      relaxed: { description: 'Мягкий режим',
        rules: { enabled: { load_breaker_high: false, rcd_diff_current: false },
          severity_overrides: { chain_order: 'info', rcd_type_ac: 'info' } } },
      default: { description: 'Штатный режим', rules: { enabled: {}, severity_overrides: {} } },
      strict:  { description: 'Строгий режим',
        thresholds: { load_breaker_min_margin: 1.15, voltage_drop_warn_pct: 2,
          phase_imbalance_warn_pct: 10, capacity_free_modules_min: 4 },
        rules: { enabled: { load_breaker_high: true, rcd_diff_current: true },
          severity_overrides: { rcd_type_ac: 'error', solar_anti_islanding: 'error' } } }
    },
    rules: { enabled: {}, severity_overrides: {}, custom_messages: {} }
  };

  var config = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
  // Профили строятся от базовой конфигурации, а не от предыдущего профиля.
  var baseThresholds = JSON.parse(JSON.stringify(DEFAULT_CONFIG.thresholds));
  var baseRules = JSON.parse(JSON.stringify(DEFAULT_CONFIG.rules));
  var baseValidate = null; // оригинальный validateLayout

  function isObj(x) { return x && typeof x === 'object' && !Array.isArray(x); }

  // Глубокий merge: patch перекрывает target, массивы заменяются целиком.
  function deepMerge(target, patch) {
    if (!isObj(patch)) return target;
    Object.keys(patch).forEach(function (k) {
      if (k.charAt(0) === '_') return; // поля _doc и т.п. не применяем
      if (isObj(patch[k]) && isObj(target[k])) {
        deepMerge(target[k], patch[k]);
      } else if (patch[k] !== undefined) {
        target[k] = patch[k];
      }
    });
    return target;
  }

  // Профиль: его thresholds и rules накладываются поверх базовых значений.
  function applyProfileInternal(name, silent) {
    var prof = config.profiles && config.profiles[name];
    if (!prof) {
      if (!silent) console.warn('[SB] Профиль не найден: ' + name);
      return config;
    }
    config.active_profile = name;
    config.thresholds = JSON.parse(JSON.stringify(baseThresholds));
    if (prof.thresholds) deepMerge(config.thresholds, prof.thresholds);
    var profRules = prof.rules || {};
    config.rules.enabled = deepMerge(
      deepMerge({}, baseRules.enabled || {}), profRules.enabled || {});
    config.rules.severity_overrides = deepMerge(
      deepMerge({}, baseRules.severity_overrides || {}), profRules.severity_overrides || {});
    config.rules.custom_messages = deepMerge({}, baseRules.custom_messages || {});
    if (!silent) console.info('[SB] Профиль правил: ' + name);
    return config;
  }

  // Применение конфига к каталогу.
  function applyToCatalog() {
    var sb = global.SB || {};
    // 1) Политика УЗО: tables.rcdPolicy — живая ссылка на RCD_POLICY каталога.
    if (sb.tables && sb.tables.rcdPolicy && config.rcd_policy) {
      Object.keys(config.rcd_policy).forEach(function (kind) {
        if (sb.tables.rcdPolicy[kind] && isObj(config.rcd_policy[kind])) {
          deepMerge(sb.tables.rcdPolicy[kind], config.rcd_policy[kind]);
        } else if (config.rcd_policy[kind]) {
          sb.tables.rcdPolicy[kind] = config.rcd_policy[kind];
        }
      });
    }
    // 2) Обёртка validateLayout: фильтрация по enabled, смена severity, свои тексты.
    if (typeof sb.validateLayout === 'function' && sb.validateLayout !== wrapped) {
      baseValidate = sb.validateLayout;
      sb.validateLayout = wrapped;
    }
  }

  function wrapped(input) {
    var issues = baseValidate(input);
    var enabled = config.rules.enabled || {};
    var sev = config.rules.severity_overrides || {};
    var msgs = config.rules.custom_messages || {};
    var result = [];
    for (var i = 0; i < issues.length; i++) {
      var it = issues[i];
      if (enabled[it.code] === false) continue;
      if (sev[it.code]) it.severity = sev[it.code];
      if (msgs[it.code]) it.message = String(msgs[it.code]);
      result.push(it);
    }
    return result;
  }

  // Чтение порога: SB.cfg('thresholds.voltage_drop_warn_pct', 3)
  function cfg(path, fallback) {
    var parts = (path || '').split('.');
    var cur = config;
    for (var i = 0; i < parts.length; i++) {
      if (!isObj(cur)) return fallback;
      cur = cur[parts[i]];
    }
    return cur === undefined || cur === null ? fallback : cur;
  }

  var SB = global.SB = global.SB || {};
  SB.setGlobalRules = function (patch) {
    patch = patch || {};
    if (isObj(patch.thresholds)) deepMerge(baseThresholds, patch.thresholds);
    if (isObj(patch.rules)) deepMerge(baseRules, patch.rules);
    deepMerge(config, patch);
    applyProfileInternal(config.active_profile || 'default', true);
    applyToCatalog();
    return config;
  };
  SB.applyProfile = function (name) {
    applyProfileInternal(name, false);
    applyToCatalog();
    return config;
  };
  SB.activeProfile = function () { return config.active_profile; };
  SB.cfg = cfg;
  SB.rulesConfig = function () { return config; };
  SB.loadGlobalRules = function (url) {
    return fetch(url || 'global-rules.json')
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (json) {
        SB.setGlobalRules(json);
        console.info('[SB] Глобальные правила загружены: ' +
          (json.version || '?') + ', профиль ' + config.active_profile);
        return config;
      })
      .catch(function (e) {
        console.warn('[SB] global-rules.json недоступен (' + e.message +
          '), работаем на встроенных дефолтах.');
        applyToCatalog();
        return config;
      });
  };

  // Автоприменение дефолтов сразу после загрузки лоадера.
  applyToCatalog();
})(typeof window !== 'undefined' ? window : this);
