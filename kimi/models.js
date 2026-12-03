/* Исаакиевский собор, Санкт-Петербург. Постройка Огюста Монферрана, 1818–1858.
 *
 * Модель собрана вручную по источникам:
 *  - Государственный музей-памятник «Исаакиевский собор» (cathedral.ru):
 *    габариты 111,2 × 97,6 м, высота до креста 101,5 м, колонны портиков 17 м,
 *    наружный диаметр купола 25,8 м.
 *  - ru.wikipedia.org / en.wikipedia.org: колоннада на отметке 43 м,
 *    24 колонны по 14 м, четыре угловые звонницы, четыре портика.
 *  - План на Wikimedia Commons «Plan of St. Isaac's cathedral.png»:
 *    на северном и южном фасадах по 16 колонн в три ряда (8+4+4),
 *    на западном и восточном по 8 колонн в один ряд.
 *
 * Оси: u — вдоль длинной оси собора (+u на восток, алтарная сторона),
 * v — поперёк (+v на север). Длинная ось контура OSM повёрнута на 36,1°
 * от востока к северу (плоскость x–z). Начало — центр контура OSM.
 *
 * Расхождение источников: контур OSM (relation 3229838) измеряется
 * примерно 94 × 51 м, что заметно меньше музейных 111,2 × 97,6 м.
 * Модель построена по документированным размерам и поэтому шире контура;
 * вокруг собора — открытая пешеходная площадь, застроенных соседей нет.
 *
 * Допущения (не подтверждены источниками, сняты пропорциями с фотографий):
 * высоты карниза (40 м), аттика (46 м), фронтонов (31 м), звонниц (60 м),
 * барабана (68 м) и фонаря; ширина и число окон; рисунок ступеней;
 * глубина портиков. Скульптуры, барельефы и интерьеры не моделировались.
 */
"use strict";

function buildLandmark() {
  var A = 36.1 * Math.PI / 180, CU = Math.cos(A), SU = Math.sin(A);
  var U = 55.6, V = 48.8;          // половина длины и ширины, м
  var YB = 1.5;                    // уровень стилобата
  var CORN = 40, ATTIC = 46;       // главный карниз и верх аттика
  var o = [];

  function pt(u, y, v) { return [u * CU - v * SU, y, u * SU + v * CU]; }
  function put(p) { o.push(p); }
  function seg(a, b, d) {
    var L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    var n = Math.max(2, Math.ceil(L * (d || 2)));
    for (var i = 0; i < n; i++) {
      var t = (i + Math.random()) / n;
      o.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  function L(a, b, d) { seg(a, b, d); }
  function ring(u0, u1, v0, v1, y, d) {  // прямоугольное кольцо в плане
    var a = pt(u0, y, v0), b = pt(u1, y, v0), c = pt(u1, y, v1), e = pt(u0, y, v1);
    L(a, b, d); L(b, c, d); L(c, e, d); L(e, a, d);
  }
  function circle(r, y, d, cu, cv) {   // горизонтальное кольцо вокруг оси собора
    cu = cu || 0; cv = cv || 0;
    var n = Math.max(16, Math.ceil(2 * Math.PI * r * (d || 2)));
    var prev = null, first = null;
    for (var i = 0; i <= n; i++) {
      var a = i / n * 2 * Math.PI;
      var p = pt(cu + r * Math.cos(a), y, cv + r * Math.sin(a));
      if (prev) L(prev, p, d || 2); else first = p;
      prev = p;
    }
  }
  function quad(a, b, c, d, dens) {   // лёгкая заливка четырёхугольника
    var area = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) *
               Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    var n = Math.max(4, Math.round(area * dens));
    for (var i = 0; i < n; i++) {
      var s = Math.random(), t = Math.random();
      o.push([a[0] + (b[0] - a[0]) * s + (d[0] - a[0]) * t + (c[0] - b[0] - d[0] + a[0]) * s * t,
              a[1] + (b[1] - a[1]) * s + (d[1] - a[1]) * t + (c[1] - b[1] - d[1] + a[1]) * s * t,
              a[2] + (b[2] - a[2]) * s + (d[2] - a[2]) * t + (c[2] - b[2] - d[2] + a[2]) * s * t]);
    }
  }
  function tri(a, b, c, dens) {
    var n = Math.max(3, Math.round(0.5 * Math.hypot(b[0] - a[0], b[2] - a[2]) *
                                   Math.hypot(c[0] - a[0], c[1] - a[1]) * dens));
    for (var i = 0; i < n; i++) {
      var s = Math.random(), t = Math.random();
      if (s + t > 1) { s = 1 - s; t = 1 - t; }
      o.push([a[0] + (b[0] - a[0]) * s + (c[0] - a[0]) * t,
              a[1] + (b[1] - a[1]) * s + (c[1] - a[1]) * t,
              a[2] + (b[2] - a[2]) * s + (c[2] - a[2]) * t]);
    }
  }
  // Локальный фасад: a — вдоль фасада, b — наружу, y — вверх.
  function facade(u0, v0, tu, tv, nu, nv) {
    return function (a, y, b) { return pt(u0 + tu * a + nu * b, y, v0 + tv * a + nv * b); };
  }
  // Полукруглое арочное окно на стене: w — ширина, y0..ys — прямые косяки.
  function archwin(F, a, b, w, y0, ys, d) {
    var r = w / 2;
    L(F(a - r, y0, b), F(a - r, ys, b), d);
    L(F(a + r, y0, b), F(a + r, ys, b), d);
    L(F(a - r, y0, b), F(a + r, y0, b), d);
    var prev = null;
    for (var i = 0; i <= 10; i++) {
      var t = Math.PI * i / 10;
      var p = F(a + r * Math.cos(t), ys + r * Math.sin(t), b);
      if (prev) L(prev, p, d || 2);
      prev = p;
    }
  }
  function column(F, a, b, y0, y1, r) {
    L(F(a - r, y0, b), F(a - r, y1, b), 2.2);
    L(F(a + r, y0, b), F(a + r, y1, b), 2.2);
    // кольца базы и капители
    for (var k = 0; k < 2; k++) {
      var y = k ? y1 : y0, prev = null;
      for (var i = 0; i <= 10; i++) {
        var t = i / 10 * 2 * Math.PI;
        var p = F(a + r * Math.cos(t), y, b + r * Math.sin(t));
        if (prev) L(prev, p, 2);
        prev = p;
      }
    }
  }

  /* ---- стилобат и ступени ---- */
  for (var s = 0; s < 3; s++) {
    ring(-U - 2.4 + s * 0.9, U + 2.4 - s * 0.9, -V - 2.4 + s * 0.9, V + 2.4 - s * 0.9, 0.4 + s * 0.45, 1.6);
  }

  /* ---- основной объём: стены, цоколь, карниз, аттик ---- */
  var walls = [
    { F: facade(0, V, 1, 0, 0, 1), len: 2 * U, port: 26 },   // север
    { F: facade(0, -V, 1, 0, 0, -1), len: 2 * U, port: 26 }, // юг
    { F: facade(U, 0, 0, 1, 1, 0), len: 2 * V, port: 26 },   // восток
    { F: facade(-U, 0, 0, 1, -1, 0), len: 2 * V, port: 26 }  // запад, главный фасад
  ];
  walls.forEach(function (w) {
    var F = w.F, half = w.len / 2;
    L(F(-half, YB, 0), F(half, YB, 0), 2.2);                  // низ стены
    L(F(-half, 6, 0.05), F(half, 6, 0.05), 1.6);              // пояс цоколя
    L(F(-half, 38.4, 0.2), F(half, 38.4, 0.2), 2);            // антаблемент
    L(F(-half, CORN, 0.3), F(half, CORN, 0.3), 2.4);          // главный карниз
    L(F(-half, YB, 0), F(-half, CORN, 0), 2.4);               // углы
    L(F(half, YB, 0), F(half, CORN, 0), 2.4);
    // окна: нижний ярус прямоугольный, верхний арочный; за портиком не рисуем
    for (var a = -half + 6; a <= half - 6; a += 8) {
      if (Math.abs(a) < w.port) continue;
      L(F(a - 1.3, 8, 0.1), F(a - 1.3, 15, 0.1), 1.8);
      L(F(a + 1.3, 8, 0.1), F(a + 1.3, 15, 0.1), 1.8);
      L(F(a - 1.3, 8, 0.1), F(a + 1.3, 8, 0.1), 1.8);
      L(F(a - 1.3, 15, 0.1), F(a + 1.3, 15, 0.1), 1.8);
      archwin(F, a, 0.1, 3.0, 20, 29, 1.8);
      // пилястра между окнами
      L(F(a + 4, 6, 0.15), F(a + 4, 38.4, 0.15), 1.2);
    }
    // заливка стены
    quad(F(-half, YB, 0), F(half, YB, 0), F(half, CORN, 0), F(-half, CORN, 0), 0.12);
    // аттик: чуть утоплен внутрь
    L(F(-half + 1.5, ATTIC, -1.5), F(half - 1.5, ATTIC, -1.5), 2.2);
    quad(F(-half + 1.5, CORN, -1.5), F(half - 1.5, CORN, -1.5),
         F(half - 1.5, ATTIC, -1.5), F(-half + 1.5, ATTIC, -1.5), 0.1);
  });
  // крыша — плоская палуба под аттиком
  quad(pt(-U + 1.5, 44.5, -V + 1.5), pt(U - 1.5, 44.5, -V + 1.5),
       pt(U - 1.5, 44.5, V - 1.5), pt(-U + 1.5, 44.5, V - 1.5), 0.07);

  /* ---- портики ---- */
  function portico(F, rows) {
    var half = 24;                       // полуширина портика
    var front = 6;                       // вынос переднего ряда колонн
    var yc0 = 3, yc1 = 20;               // колонны 17 м
    rows.forEach(function (row) {
      row.a.forEach(function (a) { column(F, a, row.b, yc0, yc1, 0.9); });
    });
    // антаблемент и фронтон
    L(F(-half, 23.5, front + 2), F(half, 23.5, front + 2), 2.4);
    L(F(-half, 20, front + 2), F(half, 20, front + 2), 1.6);
    L(F(-half, 23.5, front + 2), F(-half, 23.5, -2), 2);
    L(F(half, 23.5, front + 2), F(half, 23.5, -2), 2);
    L(F(-half, 23.5, front + 2), F(0, 31, front + 2), 2.4);   // скаты фронтона
    L(F(half, 23.5, front + 2), F(0, 31, front + 2), 2.4);
    L(F(-half + 2, 24.4, front + 2), F(0, 30, front + 2), 1.4); // внутренняя рама тимпана
    L(F(half - 2, 24.4, front + 2), F(0, 30, front + 2), 1.4);
    L(F(-half + 2, 24.4, front + 2), F(half - 2, 24.4, front + 2), 1.4);
    L(F(0, 31, front + 2), F(0, 31, -2), 2);                  // конёк кровли портика
    L(F(-half, 23.5, front + 2), F(-half, 23.5, -2), 1.4);
    L(F(half, 23.5, front + 2), F(half, 23.5, -2), 1.4);
    quad(F(-half, 23.5, front + 2), F(half, 23.5, front + 2), F(0, 31, -2), F(0, 31, front + 2), 0.22);
    quad(F(half, 23.5, front + 2), F(-half, 23.5, front + 2), F(0, 31, front + 2), F(0, 31, -2), 0.22);
    // широкая лестница перед портиком
    for (var i = 0; i < 6; i++) {
      L(F(-half, yc0 - i * 0.5, front + 2 + i), F(half, yc0 - i * 0.5, front + 2 + i), 1.6);
    }
  }
  var frontRow = [], midRow = [];
  for (var i = 0; i < 8; i++) frontRow.push(-19.25 + i * 5.5);
  [-13.75, -8.25, 8.25, 13.75].forEach(function (a) { midRow.push(a); });
  portico(facade(0, V, 1, 0, 0, 1), [{ a: frontRow, b: 6 }, { a: midRow, b: 2 }, { a: midRow, b: -1.5 }]);
  portico(facade(0, -V, 1, 0, 0, -1), [{ a: frontRow, b: 6 }, { a: midRow, b: 2 }, { a: midRow, b: -1.5 }]);
  portico(facade(U, 0, 0, 1, 1, 0), [{ a: frontRow, b: 6 }]);
  portico(facade(-U, 0, 0, 1, -1, 0), [{ a: frontRow, b: 6 }]);

  /* ---- четыре угловые звонницы ---- */
  [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(function (sgn) {
    var cu = sgn[0] * (U - 9), cv = sgn[1] * (V - 9), h = 7; // половина ширины башни
    var y0 = 40, y1 = 52;
    var corners = [[cu - h, cv - h], [cu + h, cv - h], [cu + h, cv + h], [cu - h, cv + h]];
    for (var i = 0; i < 4; i++) {
      var a = corners[i], b = corners[(i + 1) % 4];
      L(pt(a[0], y0, a[1]), pt(a[0], y1, a[1]), 2.2);
      L(pt(a[0], y1, a[1]), pt(b[0], y1, b[1]), 2.2);
      L(pt(a[0], y0, a[1]), pt(b[0], y0, b[1]), 1.4);
      // арочный проём звонницы на каждой грани
      var m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      var F = facade(m[0], m[1], (b[0] - a[0]) / (2 * h), (b[1] - a[1]) / (2 * h), 0, 0);
      archwin(F, 0, 0, 3.4, 44, 49, 1.8);
      quad(pt(a[0], y0, a[1]), pt(b[0], y0, b[1]), pt(b[0], y1, b[1]), pt(a[0], y1, a[1]), 0.12);
    }
    // барабан и позолоченная главка
    circle(4.6, y1, 2, cu, cv);
    circle(4.6, y1 + 3, 2, cu, cv);
    for (var k = 0; k < 8; k++) {
      var t = k / 8 * 2 * Math.PI;
      L(pt(cu + 4.6 * Math.cos(t), y1, cv + 4.6 * Math.sin(t)),
        pt(cu + 4.6 * Math.cos(t), y1 + 3, cv + 4.6 * Math.sin(t)), 2);
    }
    dome(4.9, y1 + 3, 4.6, 8, cu, cv, 0.25);
    L(pt(cu, y1 + 7.6, cv), pt(cu, y1 + 9.2, cv), 3);   // шпиль-навершие
  });

  /* ---- центральный барабан с колоннадой (43 м, 24 колонны по 14 м) ---- */
  circle(13.8, 43, 2);                       // край смотровой площадки
  circle(13.8, 44.2, 1.6);                   // перила ограждения
  for (var i = 0; i < 48; i++) {
    var t = i / 48 * 2 * Math.PI;
    L(pt(13.8 * Math.cos(t), 43, 13.8 * Math.sin(t)),
      pt(13.8 * Math.cos(t), 44.2, 13.8 * Math.sin(t)), 2);
  }
  for (var k = 0; k < 24; k++) {
    var a = k / 24 * 2 * Math.PI;
    var Fc = function (x, y, b) {
      return pt(13.2 * Math.cos(a) + x, y, 13.2 * Math.sin(a) + b);
    };
    column(Fc, 0, 0, 43, 57, 0.65);
  }
  circle(13.6, 57, 2.2);                     // антаблемент колоннады
  circle(13.6, 59, 2.2);
  // верхний барабан с арочными окнами
  circle(11.2, 59, 2);
  circle(11.4, 68, 2.4);
  circle(11.2, 44, 1.4);
  for (var k = 0; k < 12; k++) {
    var a = k / 12 * 2 * Math.PI;
    var F = facade(11.2 * Math.cos(a), 11.2 * Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0);
    archwin(F, 0, 0, 3.0, 60, 65.5, 1.8);
  }
  // лёгкая заливка барабана
  for (var k = 0; k < 12; k++) {
    var a0 = k / 12 * 2 * Math.PI, a1 = (k + 1) / 12 * 2 * Math.PI;
    quad(pt(11.2 * Math.cos(a0), 59, 11.2 * Math.sin(a0)),
         pt(11.2 * Math.cos(a1), 59, 11.2 * Math.sin(a1)),
         pt(11.2 * Math.cos(a1), 68, 11.2 * Math.sin(a1)),
         pt(11.2 * Math.cos(a0), 68, 11.2 * Math.sin(a0)), 0.18);
    quad(pt(11.2 * Math.cos(a0), 44, 11.2 * Math.sin(a0)),
         pt(11.2 * Math.cos(a1), 44, 11.2 * Math.sin(a1)),
         pt(11.2 * Math.cos(a1), 59, 11.2 * Math.sin(a1)),
         pt(11.2 * Math.cos(a0), 59, 11.2 * Math.sin(a0)), 0.1);
  }

  /* ---- купол: 24 ребра, диаметр 25,8 м ---- */
  dome(12.9, 68, 14, 24, 0, 0, 0.25);

  /* ---- восьмигранный фонарь и крест, вершина 101,5 м ---- */
  var LR = 3.4;
  for (var k = 0; k < 8; k++) {
    var a0 = k / 8 * 2 * Math.PI, a1 = (k + 1) / 8 * 2 * Math.PI;
    var p0 = pt(LR * Math.cos(a0), 82, LR * Math.sin(a0));
    var p1 = pt(LR * Math.cos(a1), 82, LR * Math.sin(a1));
    L(p0, p1, 2.2);
    L(pt(LR * Math.cos(a0), 82, LR * Math.sin(a0)), pt(LR * Math.cos(a0), 89, LR * Math.sin(a0)), 2.2);
    L(pt(LR * Math.cos(a0), 89, LR * Math.sin(a0)), pt(LR * Math.cos(a1), 89, LR * Math.sin(a1)), 2.2);
    var F = facade(LR * 0.92 * Math.cos((a0 + a1) / 2), LR * 0.92 * Math.sin((a0 + a1) / 2),
                   -Math.sin((a0 + a1) / 2), Math.cos((a0 + a1) / 2), 0, 0);
    archwin(F, 0, 0, 1.1, 83, 87.5, 2);
  }
  dome(3.8, 89, 4.2, 8, 0, 0, 0.3);
  L(pt(0, 93.2, 0), pt(0, 101.5, 0), 3);      // крест
  L(pt(-1.6, 98.5, 0), pt(1.6, 98.5, 0), 3);
  L(pt(-0.8, 100.3, 0), pt(0.8, 100.3, 0), 3);
  L(pt(-1.0, 95.9, 0), pt(1.0, 95.1, 0), 3);  // косая перекладина

  // Купола и главки: меридианы по полусферическому профилю, два кольца, заливка.
  function dome(r, y0, h, nMer, cu, cv, dens) {
    function prof(t) { return Math.sqrt(Math.max(0, 1 - t * t)); }
    for (var k = 0; k < nMer; k++) {
      var a = k / nMer * 2 * Math.PI, prev = null;
      for (var i = 0; i <= 16; i++) {
        var t = i / 16;
        var p = pt(cu + r * prof(t) * Math.cos(a), y0 + h * t, cv + r * prof(t) * Math.sin(a));
        if (prev) L(prev, p, 2.2);
        prev = p;
      }
    }
    circle(r, y0, 2.2, cu, cv);
    circle(r * prof(0.55), y0 + h * 0.55, 1.2, cu, cv);
    // заливка поверхности
    var area = 2 * Math.PI * r * Math.sqrt(r * r + h * h) / 2;
    var n = Math.round(area * dens);
    for (var i = 0; i < n; i++) {
      var t = Math.random(), a = Math.random() * 2 * Math.PI;
      o.push(pt(cu + r * prof(t) * Math.cos(a), y0 + h * t, cv + r * prof(t) * Math.sin(a)));
    }
  }

  return o;
}
