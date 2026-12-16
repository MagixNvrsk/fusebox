#!/usr/bin/env node
'use strict';
/* Генератор компактных SVG-архетипов основных аппаратов и карты для приложения. */
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const outDir = path.join(root, 'svg', 'archetypes');
fs.mkdirSync(outDir, { recursive: true });

const defs = [
  { id: 'mcb_1p', kind: 'mcb', poles: 1, width: 1, label: 'Автомат 1P', terminals: ['L1'], accent: '#4e6a8d', shape: 'breaker' },
  { id: 'mcb_2p', kind: 'mcb', poles: 2, width: 2, label: 'Автомат 2P', terminals: ['L1', 'N'], accent: '#4e6a8d', shape: 'breaker' },
  { id: 'mcb_3p', kind: 'mcb', poles: 3, width: 3, label: 'Автомат 3P', terminals: ['L1', 'L2', 'L3'], accent: '#4e6a8d', shape: 'breaker' },
  { id: 'mcb_4p', kind: 'mcb', poles: 4, width: 4, label: 'Аппарат 4P', terminals: ['L1', 'L2', 'L3', 'N'], accent: '#4e6a8d', shape: 'breaker' },
  { id: 'rcd_2p', kind: 'rcd', poles: 2, width: 2, label: 'УЗО 2P', terminals: ['L1', 'N'], accent: '#2f8a63', shape: 'rcd' },
  { id: 'rcd_4p', kind: 'rcd', poles: 4, width: 4, label: 'УЗО 4P', terminals: ['L1', 'L2', 'L3', 'N'], accent: '#2f8a63', shape: 'rcd' },
  { id: 'rcbo_2p', kind: 'rcbo', poles: 2, width: 2, label: 'Дифавтомат 2P', terminals: ['L1', 'N'], accent: '#2f8a63', shape: 'rcbo' },
  { id: 'rcbo_4p', kind: 'rcbo', poles: 4, width: 4, label: 'Дифавтомат 4P', terminals: ['L1', 'L2', 'L3', 'N'], accent: '#2f8a63', shape: 'rcbo' },
  { id: 'relay', kind: 'rn', poles: 2, width: 2, label: 'Реле напряжения', terminals: ['L1', 'N'], accent: '#446fbe', shape: 'relay' },
  { id: 'contactor', kind: 'km', poles: 3, width: 3, label: 'Контактор', terminals: ['L1', 'L2', 'L3'], accent: '#7357b5', shape: 'contactor' },
  { id: 'spd', kind: 'spd', poles: 2, width: 2, label: 'УЗИП', terminals: ['L1', 'N'], accent: '#b8831f', shape: 'spd' },
  { id: 'changeover', kind: 'rp', poles: 2, width: 2, label: 'Переключатель', terminals: ['L1', 'N'], accent: '#7357b5', shape: 'changeover' },
  { id: 'cross', kind: 'cross', poles: 4, width: 4, label: 'Кросс-модуль', terminals: ['L1', 'L2', 'L3', 'N'], accent: '#7b8798', shape: 'cross' }
];

function svgFor(def) {
  const modW = 82, H = 250, pad = 8;
  const W = def.poles * modW + pad * 2;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`;
  s += `<rect x="${pad}" y="6" width="${def.poles * modW}" height="${H - 12}" rx="8" fill="#f7f9fc" stroke="#2d3b4e" stroke-width="2.5"/>`;
  for (let i = 0; i < def.poles; i++) {
    const mx = pad + i * modW;
    const cx = mx + modW / 2;
    if (i > 0) s += `<line x1="${mx}" y1="8" x2="${mx}" y2="${H - 8}" stroke="#b7c3d2" stroke-width="1.4"/>`;
    s += `<rect x="${mx + 6}" y="22" width="${modW - 12}" height="${H - 44}" rx="4" fill="#ffffff" stroke="#c6d0dd" stroke-width="1.2"/>`;
    for (const [ty, sy] of [[10, 18], [H - 26, H - 18]]) {
      s += `<rect x="${mx + 13}" y="${ty}" width="${modW - 26}" height="16" rx="2" fill="#dfe6ef" stroke="#6b7c93" stroke-width="1"/>`;
      s += `<circle cx="${cx}" cy="${sy}" r="4" fill="#9aa9bb" stroke="#4c5a6b" stroke-width="1.2"/>`;
      s += `<line x1="${cx - 2.6}" y1="${sy - 2.6}" x2="${cx + 2.6}" y2="${sy + 2.6}" stroke="#4c5a6b" stroke-width="1"/>`;
    }
    s += `<rect x="${mx + 10}" y="34" width="${modW - 20}" height="5" rx="2" fill="${def.accent}"/>`;
    if (def.shape === 'breaker' || def.shape === 'rcd' || def.shape === 'rcbo') {
      s += `<rect x="${cx - 14}" y="58" width="28" height="42" rx="5" fill="${def.accent}"/>`;
      s += `<rect x="${cx - 8}" y="66" width="16" height="10" rx="2" fill="#ffffff" opacity="0.85"/>`;
    }
    if (def.shape === 'rcd' || def.shape === 'rcbo') {
      s += `<circle cx="${cx}" cy="122" r="7" fill="#ffffff" stroke="${def.accent}" stroke-width="2"/>`;
      s += `<circle cx="${cx}" cy="122" r="2" fill="${def.accent}"/>`;
    } else if (def.shape === 'relay') {
      s += `<rect x="${cx - 18}" y="70" width="36" height="24" rx="3" fill="#eef2fb" stroke="${def.accent}" stroke-width="1.5"/>`;
      s += `<circle cx="${cx}" cy="118" r="5" fill="#4caf50"/>`;
      s += `<text x="${cx}" y="138" font-size="11" font-weight="700" text-anchor="middle" fill="${def.accent}">U</text>`;
    } else if (def.shape === 'contactor') {
      s += `<rect x="${cx - 20}" y="66" width="40" height="32" rx="4" fill="#f1edfb" stroke="${def.accent}" stroke-width="1.5"/>`;
      s += `<line x1="${cx - 10}" y1="112" x2="${cx + 10}" y2="112" stroke="${def.accent}" stroke-width="3" stroke-linecap="round"/>`;
      s += `<line x1="${cx - 10}" y1="126" x2="${cx + 10}" y2="126" stroke="${def.accent}" stroke-width="3" stroke-linecap="round"/>`;
    } else if (def.shape === 'spd') {
      s += `<polygon points="${cx + 3},64 ${cx - 12},108 ${cx - 1},108 ${cx - 5},146 ${cx + 13},98 ${cx + 2},98" fill="${def.accent}"/>`;
    } else if (def.shape === 'changeover') {
      s += `<line x1="${cx - 14}" y1="110" x2="${cx + 12}" y2="78" stroke="${def.accent}" stroke-width="3" stroke-linecap="round"/>`;
      s += `<circle cx="${cx - 14}" cy="110" r="4" fill="${def.accent}"/>`;
      s += `<circle cx="${cx + 12}" cy="78" r="4" fill="${def.accent}"/>`;
      s += `<circle cx="${cx + 12}" cy="132" r="4" fill="${def.accent}"/>`;
    } else if (def.shape === 'cross') {
      s += `<line x1="${cx - 18}" y1="94" x2="${cx + 18}" y2="94" stroke="${def.accent}" stroke-width="4" stroke-linecap="round"/>`;
      s += `<line x1="${cx}" y1="76" x2="${cx}" y2="112" stroke="${def.accent}" stroke-width="4" stroke-linecap="round"/>`;
      s += `<line x1="${cx - 18}" y1="126" x2="${cx + 18}" y2="126" stroke="${def.accent}" stroke-width="4" stroke-linecap="round"/>`;
    }
    s += `<rect x="${mx + 15}" y="${H - 70}" width="${modW - 30}" height="4" rx="2" fill="#dce4ee"/>`;
    s += `<rect x="${mx + 15}" y="${H - 61}" width="${modW - 30}" height="4" rx="2" fill="#dce4ee"/>`;
    s += `<rect x="${mx + 15}" y="${H - 52}" width="${(modW - 30) * 0.65}" height="4" rx="2" fill="#dce4ee"/>`;
  }
  s += '</svg>\n';
  return s;
}

const map = {};
for (const d of defs) {
  const def = {
    id: d.id,
    path: 'svg/archetypes/' + d.id + '.svg',
    kind: d.kind,
    poles: d.poles,
    width: d.width,
    label: d.label,
    terminals: d.terminals
  };
  fs.writeFileSync(path.join(outDir, d.id + '.svg'), svgFor(d), 'utf8');
  map[d.id] = def;
}

const js = `/* Сгенерировано tools/build_svg_archetypes.js — не редактировать вручную. */
window.SB_SVG_ARCHETYPES = ${JSON.stringify(map, null, 2)};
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
`;
fs.writeFileSync(path.join(root, 'src', 'svg-archetypes.js'), js, 'utf8');
console.log('Generated ' + defs.length + ' SVG archetypes in svg/archetypes and src/svg-archetypes.js');
