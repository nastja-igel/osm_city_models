"use strict";

(function () {
  const canvas = document.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");

  const BG = "#0C0D0F";
  const DOT = [240, 243, 248], BLUE = [185, 200, 255];
  const LIGHT = [.55, .83];          // light direction in the x–z plane
  const VIEW = -18, PITCH = .38;     // looking NNW: the south front on the square, the west portico aside
  const SWAY = 7 * Math.PI / 180;
  const DONE = 1e6;                  // a time past every reveal (reduced motion)

  const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t);
  const pairs = (a, from) => {
    const out = [];
    for (let i = from; i < a.length; i += 2) out.push([a[i], a[i + 1]]);
    return out;
  };

  fetch("data/isaac.json")
    .then(r => {
      if (!r.ok) throw new Error("data/isaac.json: HTTP " + r.status);
      return r.json();
    })
    .then(start);

  function start(map) {
    // ---- landmark ---------------------------------------------------------------------
    const model = stIsaac(map.lm);
    const pts = model.points, count = pts.length;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const p of pts) for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]);
    }
    const S = Math.max(hi[0] - lo[0], hi[2] - lo[2], (hi[1] - lo[1]) * 1.25, 30);
    const cam = {
      T: [(lo[0] + hi[0]) / 2, lo[1] + (hi[1] - lo[1]) * .38, (lo[2] + hi[2]) / 2],
      D: Math.max(400, S * 6), F: 1, cx: 0, cy: 0, sv: 0, cv: 1,
      sp: Math.sin(PITCH), cp: Math.cos(PITCH), zoom: 1.1,
    };

    // The same point snapped to a lattice: the "structure" pose.
    function gridOf(list, step) {
      return list.map(p => {
        const q = [Math.round(p[0] / step) * step, Math.round(p[1] / (step * .8)) * (step * .8),
          Math.round(p[2] / step) * step];
        const k = Math.floor(Math.random() * 3);
        q[k] = p[k];
        return q;
      });
    }
    const grid = gridOf(pts, Math.max(1.2, S / 40));
    const delay = new Float32Array(count), px = new Float32Array(count), py = new Float32Array(count);
    const sx = new Float32Array(count), sy = new Float32Array(count), seen = new Uint8Array(count);
    const rank = new Float32Array(count);  // points with rank above `share` are skipped on small screens
    for (let i = 0; i < count; i++) { delay[i] = 1300 + Math.random() * 700; rank[i] = Math.random(); }

    // ---- map --------------------------------------------------------------------------
    const [x0, x1, z0, z1] = map.ext;
    const ground = [];
    for (let x = Math.ceil(x0 / 20) * 20; x <= x1; x += 20) {
      for (let z = Math.ceil(z0 / 20) * 20; z <= z1; z += 20) ground.push([x, z]);
    }
    const water = map.wp.map(a => pairs(a, 0)), parks = map.g.map(a => pairs(a, 0));
    const rivers = map.wl.map(a => pairs(a, 0));
    const roads = map.r.map(a => {
      const line = pairs(a, 1), acc = [0];
      for (let i = 1; i < line.length; i++) {
        acc.push(acc[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
      }
      const near = Math.min(...line.map(p => Math.hypot(p[0], p[1])));
      return { cls: a[0], line, acc, delay: 150 + near * .9 };
    });
    const houses = map.b.map(a => {
      const poly = pairs(a, 1);
      let area = 0;
      poly.forEach((p, i) => { const q = poly[(i + 1) % poly.length]; area += p[0] * q[1] - q[0] * p[1]; });
      if (area < 0) poly.reverse();  // counter-clockwise, so (dz, −dx) points outwards
      const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
      const cz = poly.reduce((s, p) => s + p[1], 0) / poly.length;
      const sides = poly.map((p, i) => {
        const q = poly[(i + 1) % poly.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
        const nx = (q[1] - p[1]) / len, nz = (p[0] - q[0]) / len;
        const g = Math.round(16 + 16 * (.5 + .5 * (nx * LIGHT[0] + nz * LIGHT[1])));
        return { nx, nz, mx: (p[0] + q[0]) / 2, mz: (p[1] + q[1]) / 2, fill: `rgb(${g},${g + 2},${g + 5})` };
      });
      const r = Math.max(...poly.map(p => Math.hypot(p[0] - cx, p[1] - cz)));
      return { h: a[0], poly, sides, cx, cz, r, delay: 450 + Math.hypot(cx, cz) * 1.15 };
    });
    const landmark = { landmark: true, cx: cam.T[0], cz: cam.T[2] };
    const scene = houses.concat(landmark);

    // ---- camera -----------------------------------------------------------------------
    function pj(x, y, z) {
      const dx = x - cam.T[0], dy = y - cam.T[1], dz = z - cam.T[2];
      const xr = dx * cam.cv - dz * cam.sv, zr = dx * cam.sv + dz * cam.cv;
      const y2 = dy * cam.cp + zr * cam.sp, z2 = zr * cam.cp - dy * cam.sp, f = cam.F / (cam.D + z2);
      return [cam.cx + xr * f, cam.cy - y2 * f, z2];
    }

    let W = 0, H = 0, dot = 1.5, share = 1, vignettes = [], started = false;
    function resize() {
      W = innerWidth; H = innerHeight;
      const dpr = Math.min(2, devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cam.F = Math.min(H * (W < 700 ? .3 : .46), W * .78) * cam.D / S * cam.zoom;
      cam.cx = W * .5; cam.cy = H * .5;
      // When the model is drawn small, fewer and finer points keep the columns apart.
      const pxPerMetre = cam.F / cam.D;
      dot = Math.max(1, Math.min(1.5, .45 * pxPerMetre));
      share = Math.min(1, .35 + .2 * pxPerMetre);
      const fade = (ax, ay, bx, by) => {
        const g = ctx.createLinearGradient(ax, ay, bx, by);
        g.addColorStop(0, BG); g.addColorStop(1, "rgba(12,13,15,0)");
        return g;
      };
      vignettes = [fade(0, 0, 0, H * .16), fade(0, H, 0, H * .7), fade(0, 0, W * .1, 0), fade(W, 0, W * .9, 0)];
      if (!started) {
        for (let i = 0; i < count; i++) { px[i] = Math.random() * W; py[i] = Math.random() * H; }
        started = true;
      }
      depthAngle = NaN;
    }

    // ---- hidden points ----------------------------------------------------------------
    // The model's solid faces are rasterised into a coarse depth buffer; a point farther
    // than the nearest face at its pixel is drawn faint. Rebuilt only when the camera turns.
    let depthAngle = NaN;
    function updateVisibility(angle) {
      if (Math.abs(angle - depthAngle) < .0015) return;
      depthAngle = angle;
      const tris = model.solids.map(t => t.map(p => pj(p[0], p[1], p[2])));
      let l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
      for (const tr of tris) for (const p of tr) {
        l = Math.min(l, p[0]); r = Math.max(r, p[0]); t = Math.min(t, p[1]); b = Math.max(b, p[1]);
      }
      const cell = Math.max(1.5, (r - l) / 260), cols = Math.ceil((r - l) / cell) + 2, rows = Math.ceil((b - t) / cell) + 2;
      const depth = new Float32Array(cols * rows).fill(Infinity);
      for (const [a, p, q] of tris) {
        const ax = (a[0] - l) / cell, ay = (a[1] - t) / cell, bx = (p[0] - l) / cell, by = (p[1] - t) / cell;
        const qx = (q[0] - l) / cell, qy = (q[1] - t) / cell;
        const det = (bx - ax) * (qy - ay) - (qx - ax) * (by - ay);
        if (Math.abs(det) < 1e-6) continue;
        const c0 = Math.max(0, Math.floor(Math.min(ax, bx, qx))), c1 = Math.min(cols - 1, Math.ceil(Math.max(ax, bx, qx)));
        const r0 = Math.max(0, Math.floor(Math.min(ay, by, qy))), r1 = Math.min(rows - 1, Math.ceil(Math.max(ay, by, qy)));
        for (let y = r0; y <= r1; y++) for (let x = c0; x <= c1; x++) {
          const u = ((x - ax) * (qy - ay) - (qx - ax) * (y - ay)) / det;
          const v = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / det;
          if (u < -.02 || v < -.02 || u + v > 1.02) continue;
          const z = a[2] + u * (p[2] - a[2]) + v * (q[2] - a[2]), k = y * cols + x;
          if (z < depth[k]) depth[k] = z;
        }
      }
      const slack = 1 + 2 * cell * cam.D / cam.F;  // metres: one face's spread over a cell
      for (let i = 0; i < count; i++) {
        const [x, y, z] = pj(pts[i][0], pts[i][1], pts[i][2]);
        const c = Math.round((x - l) / cell), rr = Math.round((y - t) / cell);
        seen[i] = c < 0 || rr < 0 || c >= cols || rr >= rows || z <= depth[rr * cols + c] + slack ? 1 : 0;
      }
    }

    // ---- drawing ----------------------------------------------------------------------
    function path(list, close) {
      ctx.beginPath();
      list.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
      if (close) ctx.closePath();
    }
    const flat = p => pj(p[0], 0, p[1]);

    function drawGround(t) {
      ctx.globalAlpha = ease(t / 900);
      ctx.fillStyle = "rgba(200,206,214,.16)";
      for (const [x, z] of ground) {
        const p = pj(x, 0, z);
        ctx.fillRect(p[0] - .6, p[1] - .6, 1.2, 1.2);
      }
      ctx.save();
      path([[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(flat), true);
      ctx.clip();
      ctx.fillStyle = "rgba(120,150,135,.045)";
      for (const p of parks) { path(p.map(flat), true); ctx.fill(); }
      ctx.fillStyle = "rgba(70,86,130,.22)"; ctx.strokeStyle = "rgba(185,200,255,.3)"; ctx.lineWidth = 1;
      for (const p of water) { path(p.map(flat), true); ctx.fill(); ctx.stroke(); }
      ctx.strokeStyle = "rgba(185,200,255,.18)";
      for (const p of rivers) { path(p.map(flat), false); ctx.stroke(); }
      ctx.restore();
      ctx.globalAlpha = 1;
    }

    function drawRoads(t) {
      ctx.strokeStyle = "rgb(205,211,219)"; ctx.lineWidth = 1;
      for (const [cls, alpha] of [[1, .13], [2, .26], [3, .48]]) {
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        for (const road of roads) {
          if (road.cls !== cls || t <= road.delay) continue;
          const { line, acc } = road, reach = ease((t - road.delay) / 500) * acc[acc.length - 1];
          let a = flat(line[0]);
          ctx.moveTo(a[0], a[1]);
          for (let i = 1; i < line.length; i++) {
            const b = flat(line[i]);
            if (acc[i] > reach) {
              const k = (reach - acc[i - 1]) / (acc[i] - acc[i - 1] || 1);
              ctx.lineTo(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k);
              break;
            }
            ctx.lineTo(b[0], b[1]);
            a = b;
          }
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    function drawHouse(house, t, eye, focus) {
      if (t <= house.delay) return;
      const h = house.h * ease((t - house.delay) / 900);
      const mid = pj(house.cx, h / 2, house.cz), reach = (house.r + h) * cam.F / Math.max(1, cam.D + mid[2] - house.r);
      if (mid[0] < -reach || mid[0] > W + reach || mid[1] < -reach || mid[1] > H + reach) return;
      const base = house.poly.map(flat), top = house.poly.map(p => pj(p[0], h, p[1]));
      const near = focus ? ease((1 - Math.hypot(focus[0] - mid[0], focus[1] - mid[1]) / (.17 * Math.min(W, H))) * 2) : 0;
      const n = base.length;
      ctx.globalAlpha = 1 - .75 * near;
      for (let i = 0; i < n; i++) {
        const s = house.sides[i];
        if ((eye[0] - s.mx) * s.nx + (eye[1] - s.mz) * s.nz <= 0) continue;  // faces away
        const j = (i + 1) % n;
        path([base[i], base[j], top[j], top[i]], true);
        ctx.fillStyle = s.fill; ctx.fill();
        if (house.h > 6) {
          ctx.strokeStyle = "rgba(225,230,238,.10)";
          path([base[i], top[i]], false); ctx.stroke();
          path([base[j], top[j]], false); ctx.stroke();
        }
      }
      path(top, true);
      ctx.fillStyle = "rgb(30,33,38)"; ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = house.h > 6 ? "rgba(225,230,238,.3)" : "rgba(225,230,238,.16)";
      ctx.stroke();
      if (near > .01) {
        // Structure of the block: slabs every 3.4 m, columns at the corners, blue outline.
        ctx.globalAlpha = near;
        ctx.strokeStyle = "rgb(185,200,255)"; ctx.stroke();
        ctx.strokeStyle = "rgba(185,200,255,.35)";
        for (let y = 3.4; y < h - .3; y += 3.4) { path(house.poly.map(p => pj(p[0], y, p[1])), true); ctx.stroke(); }
        ctx.strokeStyle = "rgba(185,200,255,.5)";
        for (let i = 0; i < n; i++) { path([base[i], top[i]], false); ctx.stroke(); }
        ctx.globalAlpha = 1;
      }
    }

    function drawLandmark(t, dt, angle) {
      if (t < 1300) return;
      updateVisibility(angle);
      for (let i = 0; i < count; i++) {
        if (t < delay[i]) { sx[i] = NaN; continue; }
        const a = pts[i], g = grid[i];
        const p = pj(a[0] + (g[0] - a[0]) * mix, a[1] + (g[1] - a[1]) * mix, a[2] + (g[2] - a[2]) * mix);
        const s = (t - delay[i]) / 1700;
        if (s < 1) {
          // accelerate towards the target: P += (target − P)·(0.06 + 0.3·s)·s per 60 fps frame
          const k = 1 - Math.pow(1 - (.06 + .3 * s) * s, dt / 16.7);
          px[i] += (p[0] - px[i]) * k; py[i] += (p[1] - py[i]) * k;
        } else {
          px[i] = p[0]; py[i] = p[1];
        }
        sx[i] = px[i]; sy[i] = py[i];
      }
      const rgb = DOT.map((c, k) => Math.round(c + (BLUE[k] - c) * mix));
      ctx.fillStyle = `rgb(${rgb})`;
      const half = dot / 2;
      for (const [pass, alpha] of [[0, .07 + .18 * mix], [1, .9]]) {
        ctx.globalAlpha = alpha;
        for (let i = 0; i < count; i++) {
          if (seen[i] === pass && rank[i] < share && !Number.isNaN(sx[i])) ctx.fillRect(sx[i] - half, sy[i] - half, dot, dot);
        }
      }
      ctx.globalAlpha = 1;
    }

    // ---- interaction ------------------------------------------------------------------
    let mouse = null, pinned = false, tapPoint = null, interacted = false, mix = 0;
    const centre = () => pj(cam.T[0], cam.T[1], cam.T[2]);
    const overLandmark = p => {
      const c = centre();
      return Math.hypot(p[0] - c[0], p[1] - c[1]) < .16 * Math.min(W, H);
    };
    canvas.addEventListener("pointermove", e => {
      if (e.pointerType !== "mouse") return;
      mouse = [e.clientX, e.clientY];
      if (overLandmark(mouse)) interacted = true;
      wake();
    });
    canvas.addEventListener("pointerleave", e => {
      if (e.pointerType === "mouse") { mouse = null; wake(); }
    });
    canvas.addEventListener("pointerup", e => {
      if (e.pointerType === "mouse" || !e.isPrimary) return;
      pinned = !pinned; interacted = true;
      tapPoint = pinned ? [e.clientX, e.clientY] : null;
      wake();
    });

    // ---- loop -------------------------------------------------------------------------
    let raf = 0, last = 0, clock = 0;
    function frame(now) {
      raf = 0;
      const still = reduced.matches;
      const dt = last ? Math.min(50, now - last) : 16.7;
      last = now;
      clock = still ? DONE : clock + dt;
      const t = clock;
      const angle = VIEW * Math.PI / 180 + (still ? 0 : SWAY * Math.sin(t / 9000));
      cam.sv = Math.sin(angle); cam.cv = Math.cos(angle);

      const hint = !interacted && !still && t > 3800 && t < 6200 ? Math.sin(Math.PI * (t - 3800) / 2400) : 0;
      const goal = pinned || (mouse && overLandmark(mouse)) ? 1 : hint;
      mix = still ? goal : mix + (goal - mix) * (1 - Math.exp(-dt / 200));

      ctx.globalAlpha = 1;
      ctx.fillStyle = BG; ctx.fillRect(0, 0, W, H);
      drawGround(t);
      drawRoads(t);
      const eye = [cam.T[0] - cam.sv * cam.D * cam.cp, cam.T[2] - cam.cv * cam.D * cam.cp];
      for (const item of scene) item.depth = (item.cx - cam.T[0]) * cam.sv + (item.cz - cam.T[2]) * cam.cv;
      scene.sort((a, b) => b.depth - a.depth);
      const focus = mouse || tapPoint;
      for (const item of scene) {
        if (item.landmark) drawLandmark(t, dt, angle);
        else drawHouse(item, t, eye, focus);
      }
      for (const g of vignettes) { ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
      if (!still) wake();
    }
    function wake() {
      if (!raf && !document.hidden) raf = requestAnimationFrame(frame);
    }

    document.addEventListener("visibilitychange", () => {
      if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else { last = 0; wake(); }
    });
    reduced.addEventListener("change", () => { last = 0; wake(); });
    addEventListener("resize", () => { resize(); wake(); });
    resize();
    wake();
  }
})();
