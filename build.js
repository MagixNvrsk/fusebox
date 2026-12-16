#!/usr/bin/env node
/* Сборка самодостаточного fusebox-shield-builder.html из модулей src/ */
const fs = require('fs');
const { execSync } = require('child_process');

const PARTS = ['03_data.js', 'equipment-catalog.js', 'svg-catalog.js', 'svg-archetypes.js', 'global-rules-loader.js', '04_calc.js', '05_render.js', '06_ui.js', '07_app.js', '10_canvas.js', '08_main.js', '09_catalog-validation.js'];
const OUT = 'fusebox-shield-builder.html';
const PAGES_OUT = 'index.html';

const head = fs.readFileSync('src/01_head.html', 'utf8');
const body = fs.readFileSync('src/02_body.html', 'utf8');
const sourceJs = PARTS.map(f => fs.readFileSync('src/' + f, 'utf8')).join('\n') + '\n';
// HTML parser closes an inline script even when </script> appears in a JS comment/string.
// Escaping the slash keeps JavaScript semantics while preventing premature termination.
const js = sourceJs.replace(/<\/script/gi, '<\\/script');

const check = js.replace("'use strict';", '');
fs.writeFileSync('.tmp_all.js', check);
try {
  execSync('node --check .tmp_all.js', { stdio: 'inherit' });
} finally {
  fs.unlinkSync('.tmp_all.js');
}

const html = head + body + '\n<script>\n' + js + '</script>\n</body>\n</html>\n';
fs.writeFileSync(OUT, html);
fs.writeFileSync(PAGES_OUT, html);
const kb = (fs.statSync(OUT).size / 1024).toFixed(1);
console.log('OK: ' + OUT + ' (' + kb + ' KiB)');
