/* Сгенерировано tools/build_svg_archetypes.js — не редактировать вручную. */
window.SB_SVG_ARCHETYPES = {
  "mcb_1p": {
    "id": "mcb_1p",
    "path": "svg/archetypes/mcb_1p.svg",
    "kind": "mcb",
    "poles": 1,
    "width": 1,
    "label": "Автомат 1P",
    "terminals": [
      "L1"
    ]
  },
  "mcb_2p": {
    "id": "mcb_2p",
    "path": "svg/archetypes/mcb_2p.svg",
    "kind": "mcb",
    "poles": 2,
    "width": 2,
    "label": "Автомат 2P",
    "terminals": [
      "L1",
      "N"
    ]
  },
  "mcb_3p": {
    "id": "mcb_3p",
    "path": "svg/archetypes/mcb_3p.svg",
    "kind": "mcb",
    "poles": 3,
    "width": 3,
    "label": "Автомат 3P",
    "terminals": [
      "L1",
      "L2",
      "L3"
    ]
  },
  "mcb_4p": {
    "id": "mcb_4p",
    "path": "svg/archetypes/mcb_4p.svg",
    "kind": "mcb",
    "poles": 4,
    "width": 4,
    "label": "Аппарат 4P",
    "terminals": [
      "L1",
      "L2",
      "L3",
      "N"
    ]
  },
  "rcd_2p": {
    "id": "rcd_2p",
    "path": "svg/archetypes/rcd_2p.svg",
    "kind": "rcd",
    "poles": 2,
    "width": 2,
    "label": "УЗО 2P",
    "terminals": [
      "L1",
      "N"
    ]
  },
  "rcd_4p": {
    "id": "rcd_4p",
    "path": "svg/archetypes/rcd_4p.svg",
    "kind": "rcd",
    "poles": 4,
    "width": 4,
    "label": "УЗО 4P",
    "terminals": [
      "L1",
      "L2",
      "L3",
      "N"
    ]
  },
  "rcbo_2p": {
    "id": "rcbo_2p",
    "path": "svg/archetypes/rcbo_2p.svg",
    "kind": "rcbo",
    "poles": 2,
    "width": 2,
    "label": "Дифавтомат 2P",
    "terminals": [
      "L1",
      "N"
    ]
  },
  "rcbo_4p": {
    "id": "rcbo_4p",
    "path": "svg/archetypes/rcbo_4p.svg",
    "kind": "rcbo",
    "poles": 4,
    "width": 4,
    "label": "Дифавтомат 4P",
    "terminals": [
      "L1",
      "L2",
      "L3",
      "N"
    ]
  },
  "relay": {
    "id": "relay",
    "path": "svg/archetypes/relay.svg",
    "kind": "rn",
    "poles": 2,
    "width": 2,
    "label": "Реле напряжения",
    "terminals": [
      "L1",
      "N"
    ]
  },
  "contactor": {
    "id": "contactor",
    "path": "svg/archetypes/contactor.svg",
    "kind": "km",
    "poles": 3,
    "width": 3,
    "label": "Контактор",
    "terminals": [
      "L1",
      "L2",
      "L3"
    ]
  },
  "spd": {
    "id": "spd",
    "path": "svg/archetypes/spd.svg",
    "kind": "spd",
    "poles": 2,
    "width": 2,
    "label": "УЗИП",
    "terminals": [
      "L1",
      "N"
    ]
  },
  "changeover": {
    "id": "changeover",
    "path": "svg/archetypes/changeover.svg",
    "kind": "rp",
    "poles": 2,
    "width": 2,
    "label": "Переключатель",
    "terminals": [
      "L1",
      "N"
    ]
  },
  "cross": {
    "id": "cross",
    "path": "svg/archetypes/cross.svg",
    "kind": "cross",
    "poles": 4,
    "width": 4,
    "label": "Кросс-модуль",
    "terminals": [
      "L1",
      "L2",
      "L3",
      "N"
    ]
  }
};
window.SB_SVG_ARCHETYPE_LIST = Object.keys(window.SB_SVG_ARCHETYPES).map(function (k) { return window.SB_SVG_ARCHETYPES[k]; });
window.svgArchetypeFor = function (device) {
  if (!device) return '';
  var kind = device.kind;
  var poles = Number(device.pole) || 2;
  var id = '';
  if (kind === 'mcb' || kind === 'in' || kind === 'rin') id = 'mcb_' + Math.max(1, Math.min(4, poles)) + 'p';
  else if (kind === 'rcd' || kind === 'pp') id = 'rcd_' + (poles >= 4 ? 4 : 2) + 'p';
  else if (kind === 'rcbo') id = 'rcbo_' + (poles >= 4 ? 4 : 2) + 'p';
  else if (kind === 'rn') id = 'relay';
  else if (kind === 'km') id = 'contactor';
  else if (kind === 'spd') id = 'spd';
  else if (kind === 'rp') id = 'changeover';
  else if (kind === 'cross') id = 'cross';
  return id && window.SB_SVG_ARCHETYPES[id] ? window.SB_SVG_ARCHETYPES[id].path : '';
};
