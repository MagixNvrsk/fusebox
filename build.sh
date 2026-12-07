#!/usr/bin/env bash
# Ручная сборка: простая склейка + проверка синтаксиса (node опционально)
set -euo pipefail
OUT=fusebox-shield-builder.html
cat src/01_head.html src/02_body.html > "$OUT"
printf '\n<script>\n' >> "$OUT"
cat src/03_data.js src/equipment-catalog.js src/global-rules-loader.js src/04_calc.js src/05_render.js src/06_ui.js src/07_app.js src/08_main.js src/09_catalog-validation.js >> "$OUT"
printf '\n</script>\n</body>\n</html>\n' >> "$OUT"
if command -v node >/dev/null; then
  cat src/03_data.js src/equipment-catalog.js src/global-rules-loader.js src/04_calc.js src/05_render.js src/06_ui.js src/07_app.js src/08_main.js src/09_catalog-validation.js | sed "s/'use strict';//" > .tmp_all.js
  node --check .tmp_all.js && rm .tmp_all.js
  echo "OK: $OUT (синтаксис проверен)"
else
  echo "OK: $OUT (node не найден - синтаксис не проверялся)"
fi
