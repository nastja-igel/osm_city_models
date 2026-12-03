/* Сцена «Санкт-Петербург · Исаакиевский собор»: камера, карта, анимация.
 * Чистый Canvas 2D, без зависимостей. */
"use strict";

(function () {
  var canvas = document.getElementById("scene");
  var ctx = canvas.getContext("2d");
  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var W = 0, H = 0, DPR = 1;
  var data = null, pts = [], grid = [];
  var houses = [], roads = [], water = [], waterLines = [], green = [];
  var cam = {};
  var S = 1, zoom = 1.25;
  var view = 45;                  // камера к юго-западу: главный (западный) фасад и южный бок
  var pitch = 0.42;
  var t0 = performance.now();
  var mouse = { x: -1e9, y: -1e9, inside: false };
  var mix = 0, touchOn = false, isTouch = false;
  var lmScreen = { x: 0, y: 0 };

  /* ---------- камера ---------- */
  function setupCamera() {
    var min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
    for (var i = 0; i < pts.length; i++) {
      for (var k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], pts[i][k]);
        max[k] = Math.max(max[k], pts[i][k]);
      }
    }
    var T = [(min[0] + max[0]) / 2, (max[1] - min[1]) * 0.38, (min[2] + max[2]) / 2];
    S = Math.max(max[0] - min[0], max[2] - min[2], (max[1] - min[1]) * 1.25, 30);
    var dist = Math.max(400, S * 6) / zoom;
    var mobile = Math.min(W, H) < 700;
    var F = H * (mobile ? 0.3 : 0.46) * dist / S;
    cam = { T: T, D: dist, F: F, cx: W * 0.5, cy: H * 0.5 };
  }
  function updateOrbit(t) {
    var a = (view + (reduced ? 0 : Math.sin(t / 9000) * 7)) * Math.PI / 180;
    cam.sv = Math.sin(a); cam.cv = Math.cos(a);
    cam.sp = Math.sin(pitch); cam.cp = Math.cos(pitch);
  }
  function pj(x, y, z) {
    var dx = x - cam.T[0], dy = y - cam.T[1], dz = z - cam.T[2];
    var xr = dx * cam.cv - dz * cam.sv, zr = dx * cam.sv + dz * cam.cv;
    var y2 = dy * cam.cp + zr * cam.sp, z2 = zr * cam.cp - dy * cam.sp;
    var f = cam.F / (cam.D + z2);
    return [cam.cx + xr * f, cam.cy - y2 * f, z2];
  }

  /* ---------- подготовка данных ---------- */
  function unpack(flat, stride, offset) {
    var out = [];
    for (var i = offset; i < flat.length; i += stride) out.push([flat[i], flat[i + 1]]);
    return out;
  }
  function distOf(line) {
    var d = 0;
    for (var i = 0; i < line.length; i++) d += Math.hypot(line[i][0], line[i][1]);
    return d / line.length;
  }

  function init() {
    houses = data.b.map(function (b) {
      var ring = unpack(b, 2, 1);
      var cx = 0, cz = 0;
      ring.forEach(function (p) { cx += p[0]; cz += p[1]; });
      cx /= ring.length; cz /= ring.length;
      return { h: b[0], ring: ring, cx: cx, cz: cz, dist: Math.hypot(cx, cz) };
    });
    roads = data.r.map(function (r) {
      var line = unpack(r, 2, 1);
      return { cls: r[0], line: line, dist: distOf(line) };
    });
    water = data.wp.map(function (w) { return unpack(w, 2, 0); });
    waterLines = data.wl.map(function (w) { return unpack(w, 2, 0); });
    green = data.g.map(function (g) { return unpack(g, 2, 0); });

    pts = buildLandmark();
    setupCamera();  // сначала автокамера: от S зависит шаг решётки структуры
    var step = Math.max(1.2, S / 40);
    grid = pts.map(function (p) {
      var q = [Math.round(p[0] / step) * step,
               Math.round(p[1] / (step * 0.8)) * (step * 0.8),
               Math.round(p[2] / step) * step];
      var k = Math.floor(Math.random() * 3);
      q[k] = p[k];
      return q;
    });
    // стартовые позиции точек — случайные места экрана
    starts = pts.map(function () {
      return { x: Math.random(), y: Math.random(), delay: 1300 + Math.random() * 700 };
    });
  }
  var starts = [];

  /* ---------- отрисовка ---------- */
  function drawGround(t) {
    var a = reduced ? 1 : Math.min(1, t / 900);
    ctx.fillStyle = "rgba(200,206,214," + (0.16 * a) + ")";
    var ext = data.ext;
    for (var x = Math.ceil(ext[0] / 20) * 20; x <= ext[1]; x += 20) {
      for (var z = Math.ceil(ext[2] / 20) * 20; z <= ext[3]; z += 20) {
        var p = pj(x, 0, z);
        if (p[0] < -10 || p[0] > W + 10 || p[1] < -10 || p[1] > H + 10) continue;
        ctx.fillRect(p[0] - 0.6, p[1] - 0.6, 1.2, 1.2);
      }
    }
  }
  function pathPoly(ring, close) {
    ctx.beginPath();
    for (var i = 0; i < ring.length; i++) {
      var p = pj(ring[i][0], 0, ring[i][1]);
      if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
    }
    if (close) ctx.closePath();
  }
  function drawWaterAndGreen() {
    green.forEach(function (ring) {
      pathPoly(ring, true);
      ctx.fillStyle = "rgba(90,120,90,.10)";
      ctx.fill();
    });
    water.forEach(function (ring) {
      pathPoly(ring, true);
      ctx.fillStyle = "rgba(70,86,130,.22)";
      ctx.fill();
      ctx.strokeStyle = "rgba(185,200,255,.3)";
      ctx.lineWidth = 1;
      ctx.stroke();
    });
    waterLines.forEach(function (line) {
      pathPoly(line, false);
      ctx.strokeStyle = "rgba(185,200,255,.3)";
      ctx.lineWidth = 2;
      ctx.stroke();
    });
  }
  function drawRoads(t) {
    var alpha = { 1: 0.13, 2: 0.26, 3: 0.48 };
    ctx.lineWidth = 1;
    roads.forEach(function (r) {
      var delay = 150 + r.dist * 0.9;
      var s = reduced ? 1 : Math.max(0, Math.min(1, (t - delay) / 500));
      if (s <= 0) return;
      ctx.strokeStyle = "rgba(205,211,219," + alpha[r.cls] + ")";
      var total = 0, lens = [];
      for (var i = 0; i < r.line.length - 1; i++) {
        var l = Math.hypot(r.line[i + 1][0] - r.line[i][0], r.line[i + 1][1] - r.line[i][1]);
        lens.push(l); total += l;
      }
      var remain = total * s;
      ctx.beginPath();
      var started = false;
      for (var i = 0; i < r.line.length - 1 && remain > 0; i++) {
        var a = r.line[i], b = r.line[i + 1];
        var f = Math.min(1, remain / lens[i]);
        var p0 = pj(a[0], 0, a[1]);
        var p1 = pj(a[0] + (b[0] - a[0]) * f, 0, a[1] + (b[1] - a[1]) * f);
        if (!started) { ctx.moveTo(p0[0], p0[1]); started = true; }
        ctx.lineTo(p1[0], p1[1]);
        remain -= lens[i];
      }
      ctx.stroke();
    });
  }
  function houseShade(nx, nz) {
    var sh = 0.5 + 0.5 * (nx * 0.55 + nz * 0.83);
    var g = Math.round(16 + sh * 16);
    return g;
  }
  function drawHouse(ho, t, hot) {
    var delay = 450 + ho.dist * 1.15;
    var s = reduced ? 1 : Math.max(0, Math.min(1, (t - delay) / 900));
    if (s <= 0) return;
    var h = ho.h * s, ring = ho.ring, n = ring.length;
    // грани, обращённые к камере
    var faces = [];
    for (var i = 0; i < n; i++) {
      var a = ring[i], b = ring[(i + 1) % n];
      var mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      var ex = b[0] - a[0], ez = b[1] - a[1];
      // нормаль наружу (кольцо может идти в любую сторону): проверяем через центр
      var nx = ez, nz = -ex;
      var l = Math.hypot(nx, nz) || 1;
      nx /= l; nz /= l;
      if ((ho.cx - mx) * nx + (ho.cz - mz) * nz > 0) { nx = -nx; nz = -nz; }
      // горизонтальное направление от цели к камере — против оси глубины
      var toCamX = -cam.sv, toCamZ = -cam.cv;
      if (nx * toCamX + nz * toCamZ <= 0.02) continue;
      var pa = pj(a[0], 0, a[1]), pb = pj(b[0], 0, b[1]);
      var ta = pj(a[0], h, a[1]), tb = pj(b[0], h, b[1]);
      faces.push({ ax: a[0], az: a[1], bx: b[0], bz: b[1],
                   pa: pa, pb: pb, ta: ta, tb: tb, nx: nx, nz: nz, z: (pa[2] + pb[2]) / 2 });
    }
    if (!faces.length) return;
    // отсечение домов за краем кадра
    var anyVisible = faces.some(function (f) {
      return [f.pa, f.pb, f.ta, f.tb].some(function (p) {
        return p[0] > -40 && p[0] < W + 40 && p[1] > -40 && p[1] < H + 40;
      });
    });
    if (!anyVisible) return;

    faces.sort(function (a, b) { return b.z - a.z; });
    var wallA = hot ? 0.45 : 1;
    faces.forEach(function (f) {
      var g = houseShade(f.nx, f.nz);
      ctx.fillStyle = "rgba(" + g + "," + (g + 2) + "," + (g + 5) + "," + wallA + ")";
      ctx.beginPath();
      ctx.moveTo(f.pa[0], f.pa[1]); ctx.lineTo(f.pb[0], f.pb[1]);
      ctx.lineTo(f.tb[0], f.tb[1]); ctx.lineTo(f.ta[0], f.ta[1]);
      ctx.closePath(); ctx.fill();
      if (hot) {
        // проступают плиты перекрытий каждые 3,4 м
        ctx.strokeStyle = "rgba(185,200,255,.28)";
        ctx.lineWidth = 0.7;
        for (var y = 3.4; y < h; y += 3.4) {
          var q0 = pj(f.ax, y, f.az), q1 = pj(f.bx, y, f.bz);
          ctx.beginPath(); ctx.moveTo(q0[0], q0[1]); ctx.lineTo(q1[0], q1[1]); ctx.stroke();
        }
      }
    });
    // вертикальные рёбра
    if (ho.h > 6) {
      ctx.strokeStyle = "rgba(225,230,238,.10)";
      ctx.lineWidth = 1;
      for (var i = 0; i < n; i++) {
        var p0 = pj(ring[i][0], 0, ring[i][1]), p1 = pj(ring[i][0], h, ring[i][1]);
        ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke();
      }
    }
    // крыша
    ctx.beginPath();
    for (var i = 0; i < n; i++) {
      var p = pj(ring[i][0], h, ring[i][1]);
      if (i === 0) ctx.moveTo(p[0], p[1]); else ctx.lineTo(p[0], p[1]);
    }
    ctx.closePath();
    ctx.fillStyle = "rgb(30,33,38)";
    ctx.fill();
    ctx.strokeStyle = hot ? "rgba(185,200,255,.85)" :
      "rgba(225,230,238," + (ho.h < 6 ? 0.16 : 0.3) + ")";
    ctx.lineWidth = 1;
    ctx.stroke();
    if (hot) {
      // колонны по углам
      ctx.strokeStyle = "rgba(185,200,255,.35)";
      for (var i = 0; i < n; i++) {
        var p0 = pj(ring[i][0], 0, ring[i][1]), p1 = pj(ring[i][0], h, ring[i][1]);
        ctx.beginPath(); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.stroke();
      }
    }
  }
  function drawLandmark(t) {
    var n = pts.length;
    var ps = Math.min(W, H) < 700 ? 1.2 : 1.5;
    var r = Math.round(240 + (185 - 240) * mix);
    var g = Math.round(243 + (200 - 243) * mix);
    var b = Math.round(248 + (255 - 248) * mix);
    ctx.fillStyle = "rgba(" + r + "," + g + "," + b + ",.9)";
    for (var i = 0; i < n; i++) {
      var st = starts[i];
      var target = pts[i], alt = grid[i];
      var mx = target[0] + (alt[0] - target[0]) * mix;
      var my = target[1] + (alt[1] - target[1]) * mix;
      var mz = target[2] + (alt[2] - target[2]) * mix;
      var p = pj(mx, my, mz);
      var x, y;
      if (reduced) {
        x = p[0]; y = p[1];
      } else {
        var s = (t - st.delay) / 1700;
        if (s <= 0) continue;
        s = Math.min(1, s);
        if (st.px === undefined) { st.px = st.x * W; st.py = st.y * H; }
        // полёт с ускорением: P += (цель − P)·(0,06 + 0,3·s)·s
        var k = (0.06 + 0.3 * s) * s;
        st.px += (p[0] - st.px) * k;
        st.py += (p[1] - st.py) * k;
        x = st.px; y = st.py;
      }
      if (x < -4 || x > W + 4 || y < -4 || y > H + 4) continue;
      ctx.fillRect(x - ps / 2, y - ps / 2, ps, ps);
    }
  }

  function vignettes() {
    var g;
    g = ctx.createLinearGradient(0, 0, 0, H * 0.16);
    g.addColorStop(0, "#0C0D0F"); g.addColorStop(1, "rgba(12,13,15,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H * 0.16);
    g = ctx.createLinearGradient(0, H * 0.7, 0, H);
    g.addColorStop(0, "rgba(12,13,15,0)"); g.addColorStop(1, "#0C0D0F");
    ctx.fillStyle = g; ctx.fillRect(0, H * 0.7, W, H * 0.3);
    g = ctx.createLinearGradient(0, 0, W * 0.1, 0);
    g.addColorStop(0, "#0C0D0F"); g.addColorStop(1, "rgba(12,13,15,0)");
    ctx.fillStyle = g; ctx.fillRect(0, 0, W * 0.1, H);
    g = ctx.createLinearGradient(W * 0.9, 0, W, 0);
    g.addColorStop(0, "rgba(12,13,15,0)"); g.addColorStop(1, "#0C0D0F");
    ctx.fillStyle = g; ctx.fillRect(W * 0.9, 0, W * 0.1, H);
  }

  /* ---------- кадр ---------- */
  var houseOrder = [];
  function frame(now) {
    var t = reduced ? 20000 : now - t0;
    updateOrbit(t);
    ctx.fillStyle = "#0C0D0F";
    ctx.fillRect(0, 0, W, H);

    // центр здания на экране — для наведения
    var c = pj(0, 40, 0);
    lmScreen.x = c[0]; lmScreen.y = c[1];

    // mix: наведение / тап / разовая подсказка 3,8–6,2 с
    var near = Math.hypot(mouse.x - lmScreen.x, mouse.y - lmScreen.y) < 0.16 * Math.min(W, H);
    var want = (isTouch ? touchOn : (mouse.inside && near)) ? 1 : 0;
    var hint = 0;
    if (!reduced && t > 3800 && t < 6200) hint = Math.sin((t - 3800) / 2400 * Math.PI);
    mix += ((Math.max(want, hint)) - mix) * 0.08;
    if (reduced) mix = want;

    drawGround(t);
    drawWaterAndGreen();
    drawRoads(t);

    // дома и собор в порядке глубины
    var hotR = 0.17 * Math.min(W, H);
    var items = houses.map(function (ho) {
      var p = pj(ho.cx, ho.h / 2, ho.cz);
      var hot = mouse.inside && Math.hypot(mouse.x - p[0], mouse.y - p[1]) < hotR;
      return { kind: 0, z: p[2], ho: ho, hot: hot };
    });
    var lc = pj(0, 45, 0);
    items.push({ kind: 1, z: lc[2] });
    items.sort(function (a, b) { return b.z - a.z; });
    items.forEach(function (it) {
      if (it.kind === 0) drawHouse(it.ho, t, it.hot);
      else drawLandmark(t);
    });

    vignettes();
  }

  var raf = null;
  function loop(now) {
    frame(now);
    raf = requestAnimationFrame(loop);
  }
  function start() {
    if (raf === null && !document.hidden) raf = requestAnimationFrame(loop);
  }
  function stop() {
    if (raf !== null) { cancelAnimationFrame(raf); raf = null; }
  }
  document.addEventListener("visibilitychange", function () {
    if (document.hidden) stop(); else start();
  });

  function resize() {
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    canvas.width = Math.round(W * DPR);
    canvas.height = Math.round(H * DPR);
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    if (data) setupCamera();
    // если цикл остановлен (reduced motion или скрытая вкладка), перерисовать кадр сразу
    if (data && raf === null) frame(performance.now());
  }
  window.addEventListener("resize", resize);

  window.addEventListener("pointermove", function (e) {
    if (e.pointerType === "touch") return;
    isTouch = false;
    mouse.x = e.clientX; mouse.y = e.clientY; mouse.inside = true;
    if (reduced && data) frame(performance.now());
  });
  window.addEventListener("pointerleave", function () { mouse.inside = false; });
  window.addEventListener("pointerdown", function (e) {
    if (e.pointerType === "touch") {
      isTouch = true;
      touchOn = !touchOn;
      mouse.x = e.clientX; mouse.y = e.clientY; mouse.inside = true;
      if (reduced && data) frame(performance.now());
    }
  });

  resize();
  fetch("data/spb.json").then(function (r) { return r.json(); }).then(function (d) {
    data = d;
    init();
    resize();
    if (reduced) { frame(performance.now()); } else { start(); }
  });
})();
