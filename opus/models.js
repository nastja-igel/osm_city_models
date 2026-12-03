"use strict";

// Deterministic jitter (mulberry32), so the model is the same on every load.
function seeded(seed) {
  return function () {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Local frame of a building: u runs along `bearing` (compass degrees), v 90° clockwise
// from it, y up. u0…u1 and v0…v1 are the extents of the OSM contour `lm` ([x, z, …]).
function buildingFrame(lm, bearing) {
  const a = bearing * Math.PI / 180, su = Math.sin(a), cu = Math.cos(a);
  const uv = (x, z) => [x * su + z * cu, x * cu - z * su];
  const frame = { uv, u0: Infinity, u1: -Infinity, v0: Infinity, v1: -Infinity,
    pt: (u, y, v) => [u * su + v * cu, y, u * cu - v * su] };
  for (let i = 0; i < lm.length; i += 2) {
    const [u, v] = uv(lm[i], lm[i + 1]);
    frame.u0 = Math.min(frame.u0, u); frame.u1 = Math.max(frame.u1, u);
    frame.v0 = Math.min(frame.v0, v); frame.v1 = Math.max(frame.v1, v);
  }
  return frame;
}

// Drawing helpers. Every point is given as [u, y, v] relative to `origin` (a [u, v] in the
// frame). Lines are sampled at d · lineScale points per metre; fills scatter dens points per m².
// Triangles passed as solid also go to `solids`, which the scene uses to hide points
// that lie behind stonework.
function pen(frame, origin, rand, lineScale = 1) {
  const pts = [], solids = [];
  const world = p => frame.pt(p[0] + origin[0], p[1], p[2] + origin[1]);
  const put = p => pts.push(world(p));

  function L(a, b, d = 2) {
    const n = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * d * lineScale));
    for (let i = 0; i < n; i++) {
      const t = (i + rand()) / n;
      put([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  function tri(a, b, c, dens, solid = true) {
    if (solid) solids.push([world(a), world(b), world(c)]);
    const ab = b.map((x, i) => x - a[i]), ac = c.map((x, i) => x - a[i]);
    const area = Math.hypot(ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2],
      ab[0] * ac[1] - ab[1] * ac[0]) / 2;
    const n = Math.floor(area * dens + rand());
    for (let i = 0; i < n; i++) {
      let r = rand(), s = rand();
      if (r + s > 1) { r = 1 - r; s = 1 - s; }
      put(a.map((x, k) => x + ab[k] * r + ac[k] * s));
    }
  }
  function quad(a, b, c, d, dens, solid) {
    tri(a, b, c, dens, solid); tri(a, c, d, dens, solid);
  }
  function ring(cu, cv, r, y, d = 2, from = 0, to = 2 * Math.PI) {
    const n = Math.max(6, Math.ceil(r * Math.abs(to - from) * d * lineScale));
    for (let i = 0; i < n; i++) {
      const a = from + (to - from) * (i + rand()) / n;
      put([cu + r * Math.cos(a), y, cv + r * Math.sin(a)]);
    }
  }
  // Wall over the ground segment A→B ([u, v] each): sill, top, the corner at A,
  // horizontal bands at the given heights and a light stipple.
  function wall(A, B, y0, y1, bands = [], dens = .13, d = 2) {
    const at = (p, y) => [p[0], y, p[1]];
    L(at(A, y0), at(B, y0), d); L(at(A, y1), at(B, y1), d); L(at(A, y0), at(A, y1), 2.4);
    for (const y of bands) L(at(A, y), at(B, y), d * .85);
    quad(at(A, y0), at(B, y0), at(B, y1), at(A, y1), dens);
  }
  // Surface of revolution: n meridians along the radius profile k(t), t = 0 at the
  // springing and 1 at the top; base ring and a stipple.
  function profile(cu, cv, y0, h, rad, k, n, d = 2.2, dens = .27) {
    const rows = Math.max(4, Math.ceil(h / 1.4));
    const at = (i, j) => {
      const a = 2 * Math.PI * i / n, r = rad * k(j / rows);
      return [cu + r * Math.cos(a), y0 + h * j / rows, cv + r * Math.sin(a)];
    };
    for (let i = 0; i < n; i++) for (let j = 0; j < rows; j++) {
      L(at(i, j), at(i, j + 1), d);
      quad(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1), dens);
    }
    ring(cu, cv, rad * k(0), y0, d);
  }
  // Upright cylinder with rings at the given heights.
  function drum(cu, cv, r, y0, y1, bands = [], dens = .13, n = 48) {
    for (let i = 0; i < n; i++) {
      const a = 2 * Math.PI * i / n, b = 2 * Math.PI * (i + 1) / n;
      const p = (t, y) => [cu + r * Math.cos(t), y, cv + r * Math.sin(t)];
      quad(p(a, y0), p(b, y0), p(b, y1), p(a, y1), dens);
    }
    for (const y of [y0, y1, ...bands]) ring(cu, cv, r, y);
  }
  return { put, L, tri, quad, ring, wall, profile, drum, points: pts, solids };
}

// Mirror a quarter plan (from the +v axis round to the +u axis) into a closed outline,
// dropping repeated and collinear vertices.
function mirrorPlan(q) {
  const flip = (su, sv, list) => list.map(([u, v]) => [su * u, sv * v]);
  const all = [...q, ...flip(1, -1, q).reverse(), ...flip(-1, -1, q), ...flip(-1, 1, q).reverse()];
  const out = [];
  for (const p of all) if (!out.length || out[out.length - 1][0] !== p[0] || out[out.length - 1][1] !== p[1]) out.push(p);
  if (out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
  return out.filter((p, i) => {
    const a = out[(i + out.length - 1) % out.length], b = out[(i + 1) % out.length];
    return Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) > 1e-6;
  });
}

/*
 * St Isaac's Cathedral (Исаакиевский собор), Saint Petersburg. Auguste de Montferrand, 1818–1858.
 *
 * Built from:
 *  - OSM relation 3229838 for the position and axis. u → 53.6° (the altar/east front),
 *    v → 143.6° (the south front on St Isaac's Square). The model is centred on the contour.
 *  - The plan on Wikimedia Commons ("Plan of St. Isaac's cathedral.png"), scaled to the official
 *    111.3 × 97.6 m. Its 21.8 m inner dome matches the scale. From it: body 90.3 × 52.6 m, corner
 *    blocks, portico depth, column grid (N/S: 8 in front + 4 + 4 at 5.33 m; W/E: 8 at 5.49 m)
 *    and the flights of steps. The OSM contour is ~7 % smaller; the published figures win.
 *  - Wikipedia (ru): height 101.5 m, outer dome Ø 25.8 m, 16- and 8-column porticoes,
 *    entrance in the west portico and none in the east, 24-column colonnade at 43 m with
 *    14 m columns, 12 drum windows, octagonal lantern, 112 columns in all
 *    (48 + 24 + 4 × 8 belfry + 8 lantern).
 *  - A frontal photo of the south front (Commons, "Saint Isaac's Cathedral in SPB.jpeg") for
 *    storey heights, the two-tier attic, belfries, 24 attic windows, ≈24 dome ribs, lantern.
 *
 * Assumptions: heights between the known marks are proportions read off the photo (±1–2 m),
 * calibrated on the 17 m portico columns; the belfries' plan position is estimated from the
 * same photo. Not modelled: sculpture, reliefs, the angel torch-bearers, statues on the drum.
 */
function stIsaac(lm) {
  const F = buildingFrame(lm, 53.6);
  // lineScale keeps the whole model near 40k points, enough to read every column.
  const P = pen(F, [(F.u0 + F.u1) / 2, (F.v0 + F.v1) / 2], seeded(1858), .8);
  const { L, tri, quad, ring, wall, profile, drum } = P;
  const TAU = 2 * Math.PI, SIGNS = [-1, 1];

  // Heights above the square, m.
  const G = 2.4, CAP = 19.4, ARCH = 21, CORN = 23.2, ENT = 24.6, APEX = 33, ATT = 32, ROOF = 36;
  // Plan, m from the centre: main body, corner blocks.
  const BU = 45.15, BV = 26.3, KU0 = 19, KU1 = 29.2, KV = 33;

  function column(cu, cv, r, y0, y1, lines = 4, d = 1.5) {
    const neck = y1 - 1.3 * r;
    for (let i = 0; i < lines; i++) {
      const a = .4 + TAU * i / lines, c = Math.cos(a), s = Math.sin(a);
      L([cu + c * r, y0 + .5 * r, cv + s * r], [cu + c * r * .86, neck, cv + s * r * .86], d);
      L([cu + c * r * .86, neck, cv + s * r * .86], [cu + c * r * 1.35, y1, cv + s * r * 1.35], 2.4);
    }
    ring(cu, cv, r * 1.3, y0, 1.8); ring(cu, cv, r, y0 + .5 * r, 1.8);
    ring(cu, cv, r * .86, neck, 1.8); ring(cu, cv, r * 1.35, y1, 1.8);
  }
  // Arched opening in a vertical plane: at(a, y) maps the along-wall offset and height.
  function arch(at, half, y0, spring, closed = true) {
    for (const s of SIGNS) L(at(s * half, y0), at(s * half, spring), 2.4);
    for (let i = 0; i < 10; i++) {
      const p = t => at(half * Math.cos(t), spring + half * Math.sin(t));
      L(p(Math.PI * i / 10), p(Math.PI * (i + 1) / 10), 2.6);
    }
    if (closed) L(at(-half, y0), at(half, y0), 2.4);
  }
  function frame(at, half, y0, y1) {
    L(at(-half, y0), at(-half, y1), 2.4); L(at(half, y0), at(half, y1), 2.4);
    L(at(-half, y1), at(half, y1), 2.4); L(at(-half, y0), at(half, y0), 2.4);
  }

  // Stylobate with its flights of steps (plan: 4 treads at the N/S porticoes, 6 at W/E).
  const plinth = mirrorPlan([[0, 44.5], [21.9, 44.5], [21.9, KV + .8], [KU1 + .8, KV + .8],
    [KU1 + .8, BV + .8], [BU + .8, BV + .8], [BU + .8, 21.3], [51.7, 21.3], [51.7, 0]]);
  plinth.forEach((a, i) => wall(a, plinth[(i + 1) % plinth.length], 0, G, [], .08, 1.6));
  function flight(at, half, from, to, back, side, n) {
    for (let k = 1; k <= n; k++) {
      const b = from + (to - from) * k / n, a = half + side * k / n, y = G * (1 - k / n);
      L(at(-a, y, b), at(a, y, b), 1.5);
      for (const s of SIGNS) L(at(s * a, y, back), at(s * a, y, b), 1.5);
    }
  }
  for (const s of SIGNS) {
    flight((a, y, b) => [a, y, s * b], 21.9, 44.5, 48.3, KV + .8, 2.7, 4);
    flight((a, y, b) => [s * b, y, a], 21.3, 51.7, 55.7, BU + .8, 3.7, 6);
  }

  // Main body to the entablature, corner blocks with their lean-to roofs, pilasters.
  const body = mirrorPlan([[0, BV], [KU0, BV], [KU0, KV], [KU1, KV], [KU1, BV], [BU, BV], [BU, 0]]);
  body.forEach((a, i) => {
    const b = body[(i + 1) % body.length];
    wall(a, b, G, ENT, [G + 1.1, CAP, ARCH, CORN]);
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), du = (b[0] - a[0]) / len, dv = (b[1] - a[1]) / len;
    for (const [p, s] of [[a, 1], [b, -1]]) {
      L([p[0] + s * du * 1.1, G + 1.1, p[1] + s * dv * 1.1], [p[0] + s * du * 1.1, CAP, p[1] + s * dv * 1.1], 1.6);
    }
  });
  for (const su of SIGNS) for (const sv of SIGNS) {
    const p = (u, y, v) => [su * u, y, sv * v];
    quad(p(KU0, ENT, KV), p(KU1, ENT, KV), p(KU1, ENT + 1.6, BV), p(KU0, ENT + 1.6, BV), .22);
    L(p(KU0, ENT + 1.6, BV), p(KU1, ENT + 1.6, BV), 2);
    for (const u of [KU0, KU1]) L(p(u, ENT, KV), p(u, ENT + 1.6, BV), 2);
  }

  // Two-tier attic over the whole body, flat roof behind it.
  const rect = (hu, hv) => mirrorPlan([[0, hv], [hu, hv], [hu, 0]]);
  const attic = rect(BU, BV), upper = rect(BU - .5, BV - .5);
  attic.forEach((a, i) => wall(a, attic[(i + 1) % 4], ENT, ATT, [ENT + .7, ATT - .8], .12, 1.7));
  upper.forEach((a, i) => wall(a, upper[(i + 1) % 4], ATT, ROOF, [ROOF - .6], .12, 1.7));
  quad([-BU + .5, ROOF, -BV + .5], [BU - .5, ROOF, -BV + .5], [BU - .5, ROOF, BV - .5], [-BU + .5, ROOF, BV - .5], .02);

  // Wing windows: arched window in an aedicule with small columns and a segmental pediment.
  function aedicule(at) {
    arch(at, 1.4, G + 4.6, G + 10.6);
    for (const s of SIGNS) L(at(s * 2.3, G + 4.2), at(s * 2.3, G + 12.6), 2.4);
    L(at(-2.9, G + 4.2), at(2.9, G + 4.2), 2.4);
    for (const y of [G + 12.6, G + 13.3]) L(at(-2.9, y), at(2.9, y), 2.4);
    for (let i = 0; i < 8; i++) {
      const x = t => -2.9 + 5.8 * t, y = t => G + 13.3 + 1.3 * Math.sin(Math.PI * t);
      L(at(x(i / 8), y(i / 8)), at(x((i + 1) / 8), y((i + 1) / 8)), 2.6);
    }
  }
  for (const su of SIGNS) for (const sv of SIGNS) aedicule((a, y) => [su * 37.2 + a, y, sv * (BV + .15)]);

  // Entablature, pediment and gabled roof of a portico. at(a, y, b): a along the front,
  // b outwards from the centre; the portico spans |a| ≤ half and runs from back to front.
  function porticoTop(at, half, front, back) {
    for (const y of [CAP, ARCH, CORN, ENT]) {
      L(at(-half, y, front), at(half, y, front), 1.8);
      for (const s of SIGNS) L(at(s * half, y, back), at(s * half, y, front), 1.8);
    }
    quad(at(-half, CAP, front), at(half, CAP, front), at(half, ENT, front), at(-half, ENT, front), .14);
    for (const s of SIGNS) {
      L(at(s * half, CAP, front), at(s * half, ENT, front), 2.4);
      quad(at(s * half, CAP, back), at(s * half, CAP, front), at(s * half, ENT, front), at(s * half, ENT, back), .1);
      // raking cornice, the tympanum edge inside it, roof slope with seams
      L(at(s * half, ENT, front), at(0, APEX, front), 2.6);
      L(at(s * (half - 2), ENT + .8, front), at(0, APEX - 1, front), 2.2);
      quad(at(s * half, ENT, front), at(0, APEX, front), at(0, APEX, back), at(s * half, ENT, back), .2);
      for (let b = front - 3.5; b > back + 1; b -= 3.5) L(at(0, APEX, b), at(s * half, ENT, b), 1.2);
    }
    L(at(-(half - 2), ENT + .8, front), at(half - 2, ENT + .8, front), 2.2);
    tri(at(-half, ENT, front), at(half, ENT, front), at(0, APEX, front), .18);
    L(at(0, APEX, front), at(0, APEX, back), 2.2);
  }
  function door(at, b) {
    frame((a, y) => at(a, y, b + .1), 3.1, G, G + 12.6);
    frame((a, y) => at(a, y, b + .1), 3.7, G, G + 13.4);
  }

  for (const s of SIGNS) {
    // North and south porticoes: 8 + 4 + 4 columns, door and two niches behind.
    const ns = (a, y, b) => [a, y, s * b];
    [42.6, 37.5, 32.3].forEach((v, row) => {
      for (let i = 0; i < 8; i++) {
        if (row === 0 || [0, 2, 5, 7].includes(i)) column((i - 3.5) * 5.33, s * v, .93, G, CAP);
      }
    });
    porticoTop(ns, 21.2, 43.8, BV);
    quad(ns(-21.9, G, BV), ns(21.9, G, BV), ns(21.9, G, 44.5), ns(-21.9, G, 44.5), .05);
    door(ns, BV);
    for (const k of SIGNS) arch((a, y) => ns(k * 14.8 + a, y, BV + .1), 1.9, G + 3.2, G + 11.5);

    // West and east porticoes: one row of 8; the entrance is on the west only.
    const we = (a, y, b) => [s * b, y, a];
    for (let i = 0; i < 8; i++) column(s * 49.9, (i - 3.5) * 5.49, .93, G, CAP);
    porticoTop(we, 21.7, 51, BU);
    quad(we(-21.3, G, BU), we(21.3, G, BU), we(21.3, G, 51.7), we(-21.3, G, 51.7), .05);
    if (s < 0) door(we, BU);
  }

  // Belfry: pedestal, 8 columns paired at the corners round an arched core, entablature,
  // a pediment on each face, drum, gilded cupola, lantern and cross.
  function belfry(cu, cv) {
    const box = (h, y0, y1, bands, dens) => {
      const sq = rect(h, h).map(([u, v]) => [cu + u, cv + v]);
      sq.forEach((a, i) => wall(a, sq[(i + 1) % 4], y0, y1, bands, dens));
    };
    box(5.8, ROOF, ROOF + 2, [ROOF + 1.4], .14);
    for (const s of SIGNS) for (const t of SIGNS) {
      column(cu + 4.8 * s, cv + 3.3 * t, .42, ROOF + 2, 46.2, 3, 1.6);
      column(cu + 3.3 * s, cv + 4.8 * t, .42, ROOF + 2, 46.2, 3, 1.6);
    }
    box(3.5, ROOF + 2, 46.2, [], .1);
    for (const s of SIGNS) {
      arch((a, y) => [cu + a, y, cv + s * 3.55], 1.5, ROOF + 2, 43.6, false);
      arch((a, y) => [cu + s * 3.55, y, cv + a], 1.5, ROOF + 2, 43.6, false);
    }
    box(5.5, 46.2, 48.2, [47, 47.6], .14);
    for (const s of SIGNS) for (const side of [false, true]) {
      const at = (a, y) => side ? [cu + s * 5.5, y, cv + a] : [cu + a, y, cv + s * 5.5];
      L(at(-5.5, 48.2), at(0, 50.4), 2.6); L(at(5.5, 48.2), at(0, 50.4), 2.6);
      tri(at(-5.5, 48.2), at(5.5, 48.2), at(0, 50.4), .22);
      // cross-gabled roof: from each eave corner up to this face's apex and the centre
      for (const k of SIGNS) tri(at(k * 5.5, 48.2), at(0, 50.4), [cu, 50.4, cv], .2);
      L(at(0, 50.4), [cu, 50.4, cv], 2);
    }
    drum(cu, cv, 3.7, 48.2, 50.8, [50.2], .16, 20);
    profile(cu, cv, 50.8, 3.3, 3.6, t => Math.sqrt(1 - t * t), 12, 2.4, .32);
    drum(cu, cv, .75, 54.1, 55.3, [], .2, 8);
    profile(cu, cv, 55.3, .8, .85, t => Math.sqrt(1 - t * t), 6, 3, .3);
    L([cu, 56.1, cv], [cu, 58.3, cv], 4); L([cu - .6, 57.6, cv], [cu + .6, 57.6, cv], 4);
  }
  for (const su of SIGNS) for (const sv of SIGNS) belfry(su * 22.6, sv * 21);

  // Drum: pedestal, peristyle of 24 columns round a wall with 12 arched windows,
  // entablature with a balustrade, attic with 24 windows, ribbed dome, octagonal lantern.
  drum(0, 0, 18, ROOF, 42.4, [41.6], .13, 64);
  ring(0, 0, 18.4, 42.4); ring(0, 0, 18.2, 43);
  drum(0, 0, 13.9, 43, 57, [], .11, 48);
  for (let i = 0; i < 24; i++) {
    const a = TAU * i / 24, c = Math.cos(a), s = Math.sin(a);
    column(16.8 * c, 16.8 * s, .7, 43, 57, 4, 1.5);
    if (i % 2 === 0) {
      const w = a + TAU / 48, wc = Math.cos(w), ws = Math.sin(w);
      arch((t, y) => [14 * wc - t * ws, y, 14 * ws + t * wc], 1.25, 45.8, 52);
    }
  }
  for (const [r, y] of [[17.6, 57], [17.6, 58.4], [17.7, 59.6], [17.9, 60.6], [17.5, 61.9]]) ring(0, 0, r, y, 2);
  for (let i = 0; i < 48; i++) {
    const a = TAU * i / 48, b = TAU * (i + 1) / 48, p = (t, r, y) => [r * Math.cos(t), y, r * Math.sin(t)];
    quad(p(a, 17.6, 57), p(b, 17.6, 57), p(b, 17.9, 60.6), p(a, 17.9, 60.6), .12);
    quad(p(a, 13.9, 57), p(b, 13.9, 57), p(b, 17.6, 57), p(a, 17.6, 57), 0);
    if (i % 2 === 0) L(p(a, 17.5, 60.6), p(a, 17.5, 61.9), 2.4);
  }
  drum(0, 0, 14.3, 60.6, 71.4, [61.2, 70.4], .1, 48);
  for (let i = 0; i < 24; i++) {
    const a = TAU * (i + .5) / 24, c = Math.cos(a), s = Math.sin(a);
    frame((t, y) => [14.4 * c - t * s, y, 14.4 * s + t * c], .75, 63.2, 66.6);
  }
  drum(0, 0, 13.4, 71.4, 72.2, [], .2, 48);
  profile(0, 0, 72.2, 12.9, 12.9, t => Math.sqrt(1 - t * t), 24, 2.2, .26);
  drum(0, 0, 4, 85.1, 86.4, [], .2, 16);
  for (let i = 0; i < 8; i++) {
    const a = TAU * i / 8, b = TAU * (i + 1) / 8, m = (a + b) / 2;
    const p = (t, y) => [2.6 * Math.cos(t), y, 2.6 * Math.sin(t)];
    quad(p(a, 86.4), p(b, 86.4), p(b, 92.6), p(a, 92.6), .14);
    L(p(a, 86.4), p(a, 92.6), 2.6);
    column(3.4 * Math.cos(a), 3.4 * Math.sin(a), .26, 86.4, 92.6, 3, 2);
    const half = 2.6 * Math.sin(TAU / 16) * .5, r = 2.6 * Math.cos(TAU / 16) + .05;
    arch((t, y) => [r * Math.cos(m) - t * Math.sin(m), y, r * Math.sin(m) + t * Math.cos(m)], half, 87.4, 90.8, false);
  }
  drum(0, 0, 3.7, 92.6, 93.6, [], .2, 16);
  profile(0, 0, 93.6, 2.9, 3.3, t => Math.sqrt(1 - t * t), 8, 2.6, .3);
  profile(0, 0, 96.5, 1, .55, t => .1 + .9 * Math.sin(Math.PI * t), 6, 3, .3);
  L([0, 97.5, 0], [0, 101.5, 0], 4); L([-1.2, 100.2, 0], [1.2, 100.2, 0], 4);

  return { points: P.points, solids: P.solids };
}
