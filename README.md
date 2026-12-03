# OSM City Models — Санкт-Петербург · Исаакиевский собор

Три независимые реализации одной сцены от разных моделей ИИ: кусок карты
Санкт-Петербурга из OpenStreetMap на тёмном фоне и точечная 3D-модель
Исаакиевского собора. Чистый HTML + Canvas 2D + JS, без зависимостей и сборки.

**Живой сайт: [nastja-igel.github.io/osm_city_models](https://nastja-igel.github.io/osm_city_models/)**

## Вкладки

### Astra — [открыть](https://nastja-igel.github.io/osm_city_models/#astra)

![Вкладка Astra](preview/astra-tab.png)

### Opus — [открыть](https://nastja-igel.github.io/osm_city_models/#opus)

![Вкладка Opus](preview/opus-tab.png)

### Kimi — [открыть](https://nastja-igel.github.io/osm_city_models/#kimi)

![Вкладка Kimi](preview/kimi-tab.png)

## Что умеет сцена

- улицы прорисовываются от собора наружу, дома вырастают волной от центра;
- собор собирается из точек, слетающихся со всего экрана;
- камера медленно покачивается;
- при наведении на собор точки перестраиваются в голубую решётку-«структуру»
  (на телефоне — по тапу, второй тап возвращает модель);
- через 4–6 секунд решётка один раз проявляется сама как подсказка;
- у домов под курсором проступают перекрытия и колонны;
- `prefers-reduced-motion`: сразу итоговый кадр, без анимации;
- рендер останавливается на скрытой вкладке, DPR ограничен двумя.

## Запуск локально

```sh
npm run dev          # http://127.0.0.1:7100/ (Node 18+, без npm install)
```

или без Node:

```sh
python -m http.server 8000
```

Автономная копия сцены Astra со встроенными данными и шрифтом —
`Saint-Petersburg.html`, открывается двойным кликом без сервера.

## Структура

| путь | содержимое |
|---|---|
| `index.html` | страница вкладок Astra / Opus / Kimi и статистика запусков |
| `astra.html`, `models.js`, `scene.js`, `prep.py`, `data/`, `osm/` | версия Astra |
| `opus/` | версия Opus (свои scene.js, models.js, prep.py, данные) |
| `kimi/` | версия Kimi (свои scene.js, models.js, prep.py, данные) |
| `Saint-Petersburg.html` | автономная копия сцены Astra |
| `fonts/` | IBM Plex Mono (OFL) |
| `preview/` | скриншоты проверок |
| `serve.js`, `package.json` | статический сервер предпросмотра |

`prep.py` в каждой версии превращает выгрузку OSM в компактный JSON
(проекция в метры, высоты домов, классы дорог, вода и зелень): `python prep.py`.

## Данные и источники

- Карта: © OpenStreetMap contributors, ODbL 1.0;
  объект собора — [relation 3229838](https://www.openstreetmap.org/relation/3229838),
  имя в OSM — «Исаакиевский собор».
- Архитектура: [музей-памятник «Исаакиевский собор»](https://www.cathedral.ru/ru/isaac/architecture),
  [ru.wikipedia](https://ru.wikipedia.org/wiki/Исаакиевский_собор),
  [en.wikipedia](https://en.wikipedia.org/wiki/Saint_Isaac%27s_Cathedral),
  план и фотографии на Wikimedia Commons.
- Постройка Огюста Монферрана, 1818–1858; габариты 111,2 × 97,6 м,
  высота до креста 101,5 м, колоннада на 43 м (24 колонны по 14 м),
  купол Ø 25,8 м. Высоты карнизов, аттика, звонниц и ритм окон в моделях
  частично приблизительны; скульптуры и интерьеры не моделируются.
- Зафиксированное расхождение: контур OSM ≈ 94 × 51 м против музейных
  111,2 × 97,6 м; модель Kimi построена по музейным размерам (подробности
  в `README.txt` и комментарии в `kimi/models.js`).

Подробные заметки о данных, допущениях и проверках — в `README.txt`.
