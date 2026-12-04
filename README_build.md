# Сборка fusebox-shield-builder в репозитории

## Структура
```
src/                       исходники по модулям
build.js                   сборка через node
build.sh                   сборка через bash (node опционально)
fusebox-shield-builder.html  результат сборки
```

## Сборка
```
node build.js      # сборка + проверка синтаксиса
bash build.sh      # без node
```

## Выложить в репозиторий
```
git clone git@git.sourcecraft.dev/magix27/fusebox.git
cd fusebox
cp -r <путь>/src .
cp build.js build.sh package.json .
bash build.sh
git add -A
git commit -m "Исходники по модулям + скрипты сборки"
git push origin main
```

Если репозиторий уже склонирован и заполнен:
```
cd fusebox
git pull
cp -r <путь>/src .
bash build.sh
git add -A && git commit -m "Обновление исходников" && git push
```

## Проверка после сборки
1. Открыть fusebox-shield-builder.html в браузере - демо "Дом в Раевской" собирается автоматически.
2. Клик по клемме на схеме - подсветка пути провода (шины толстые, провода тонкие).
3. "Сохранить проект" в сайдбаре - запись в списке "Проекты", загрузка и удаление.
4. Экспорт/импорт JSON, печать/PDF.
