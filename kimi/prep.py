# Подготовка карты для сцены «Санкт-Петербург · Исаакиевский собор».
# Читает osm/spb.json (элементы OSM с геометрией, формат out geom)
# и пишет компактный data/spb.json в метрах относительно центра собора.
# Python 3, только стандартная библиотека: python prep.py
import json
import math
import os

CFG = {
    "origin": [59.93407301, 30.30608972],  # уточняется центром контура собора
    "name": "Исаакиевский собор",           # точный тег name в OSM
    "landmark": "Исаакиевский собор",
    "default_height": 16.0,
    "ext": [-480, 480, -320, 360],          # рамка обрезки, м: x0, x1, z0, z1
}

HERE = os.path.dirname(os.path.abspath(__file__))


def load():
    with open(os.path.join(HERE, "osm", "spb.json"), encoding="utf-8") as f:
        return json.load(f)["elements"]


def key(p):
    return (round(p["lat"], 7), round(p["lon"], 7))


def stitch(members):
    """Склейка внешних линий отношения в замкнутые кольца."""
    segs = [m["geometry"] for m in members
            if m.get("role") == "outer" and m.get("geometry")]
    rings = []
    while segs:
        ring = segs.pop(0)[:]
        while key(ring[-1]) != key(ring[0]):
            end = key(ring[-1])
            for i, s in enumerate(segs):
                if key(s[0]) == end:
                    ring += s[1:]
                    segs.pop(i)
                    break
                if key(s[-1]) == end:
                    ring += list(reversed(s[:-1]))
                    segs.pop(i)
                    break
            else:
                break  # разрыв: кольцо не замыкается, берём что есть
        rings.append(ring)
    return rings


class Projector:
    """x — восток, z — север, y — высота; начало — центр контура собора."""

    def __init__(self, lat0, lon0):
        self.lat0, self.lon0 = lat0, lon0
        self.kx = math.cos(math.radians(lat0)) * 111320.0

    def __call__(self, p):
        return [(p["lon"] - self.lon0) * self.kx, (p["lat"] - self.lat0) * 110540.0]


def centroid(ring):
    return (sum(p["lat"] for p in ring) / len(ring),
            sum(p["lon"] for p in ring) / len(ring))


def ring_center_xy(ring):
    xs = [p[0] for p in ring]
    zs = [p[1] for p in ring]
    return [(min(xs) + max(xs)) / 2, (min(zs) + max(zs)) / 2]


def inside(pt, ring):
    """Точка внутри кольца (луч по +x)."""
    x, z = pt
    hit = False
    for i in range(len(ring)):
        a, b = ring[i], ring[(i + 1) % len(ring)]
        if (a[1] > z) != (b[1] > z):
            xi = a[0] + (z - a[1]) / (b[1] - a[1]) * (b[0] - a[0])
            if x < xi:
                hit = not hit
    return hit


def dist_to_ring(pt, ring):
    x, z = pt
    best = 1e9
    for i in range(len(ring)):
        a, b = ring[i], ring[(i + 1) % len(ring)]
        dx, dz = b[0] - a[0], b[1] - a[1]
        L2 = dx * dx + dz * dz
        t = 0 if L2 == 0 else max(0, min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / L2))
        d = math.hypot(x - a[0] - t * dx, z - a[1] - t * dz)
        best = min(best, d)
    return best


def height_of(tags):
    h = tags.get("height")
    if h:
        try:
            return max(0.6, float(str(h).replace("m", "").strip().replace(",", ".")))
        except ValueError:
            pass
    lv = tags.get("building:levels")
    if lv:
        try:
            return max(0.6, float(lv) * 3.2 + 1.5)
        except ValueError:
            pass
    return CFG["default_height"]


def simplify(line, tol=0.7):
    """Дуглас — Пекер по уже спроецированной линии."""
    if len(line) < 3:
        return line
    a, b = line[0], line[-1]
    dx, dz = b[0] - a[0], b[1] - a[1]
    L = math.hypot(dx, dz)
    worst, wi = 0.0, 0
    for i in range(1, len(line) - 1):
        p = line[i]
        if L == 0:
            d = math.hypot(p[0] - a[0], p[1] - a[1])
        else:
            d = abs((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / L
        if d > worst:
            worst, wi = d, i
    if worst <= tol:
        return [a, b]
    return simplify(line[:wi + 1], tol)[:-1] + simplify(line[wi:], tol)


def clip_segment(a, b, ext):
    """Лянг — Барски: отрезок внутри прямоугольника ext или None."""
    x0, x1, z0, z1 = ext
    t0, t1 = 0.0, 1.0
    dx, dz = b[0] - a[0], b[1] - a[1]
    for p, q in ((-dx, a[0] - x0), (dx, x1 - a[0]),
                 (-dz, a[1] - z0), (dz, z1 - a[1])):
        if p == 0:
            if q < 0:
                return None
        else:
            t = q / p
            if p < 0:
                t0 = max(t0, t)
            else:
                t1 = min(t1, t)
            if t0 > t1:
                return None
    return [[a[0] + t0 * dx, a[1] + t0 * dz], [a[0] + t1 * dx, a[1] + t1 * dz]]


def clip_line(line, ext):
    """Линия режется на куски по рамке."""
    out, cur = [], []
    for i in range(len(line) - 1):
        seg = clip_segment(line[i], line[i + 1], ext)
        if seg is None:
            if len(cur) > 1:
                out.append(cur)
            cur = []
            continue
        if cur and cur[-1] == seg[0]:
            cur.append(seg[1])
        else:
            if len(cur) > 1:
                out.append(cur)
            cur = seg[:]
    if len(cur) > 1:
        out.append(cur)
    return out


def clip_poly(ring, ext):
    """Сазерленд — Ходжман по четырём сторонам рамки."""
    x0, x1, z0, z1 = ext

    def clip(points, axis, val, keep_greater):
        res = []
        for i in range(len(points)):
            a, b = points[i], points[(i + 1) % len(points)]
            ain = a[axis] >= val if keep_greater else a[axis] <= val
            bin_ = b[axis] >= val if keep_greater else b[axis] <= val
            if ain:
                res.append(a)
            if ain != bin_:
                t = (val - a[axis]) / (b[axis] - a[axis])
                res.append([a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])])
        return res

    pts = ring[:]
    for axis, val, kg in ((0, x0, True), (0, x1, False), (1, z0, True), (1, z1, False)):
        if len(pts) < 3:
            return []
        pts = clip(pts, axis, val, kg)
    return pts if len(pts) >= 3 else []


ROAD_CLASS = {
    "primary": 3, "secondary": 3, "tertiary": 3, "trunk": 3,
    "primary_link": 3, "secondary_link": 3, "tertiary_link": 3, "trunk_link": 3,
    "residential": 2, "service": 2, "unclassified": 2,
    "living_street": 2, "pedestrian": 2,
    "footway": 1, "steps": 1, "path": 1, "cycleway": 1, "track": 1,
}

ROOF_CODE = {"flat": 0, "gabled": 1, "hipped": 2, "mansard": 2, "half-hipped": 2,
             "skillion": 3, "pyramidal": 4, "dome": 5, "onion": 6, "cone": 7}
ROOF_SHARE = {1: 0.3, 2: 0.25, 3: 0.15, 4: 0.5, 5: 0.35, 6: 0.45, 7: 0.6}


def main():
    elements = load()
    ways = [e for e in elements if e["type"] == "way"]
    relations = [e for e in elements if e["type"] == "relation"]

    # 1. Контур собора: сначала relation с building, затем way.
    lm_ring = None
    for rel in relations:
        t = rel.get("tags", {})
        if t.get("name") == CFG["name"] and (t.get("building") or t.get("man_made") or t.get("historic")):
            rings = stitch(rel["members"])
            if rings:
                lm_ring = max(rings, key=len)
            break
    if lm_ring is None:
        for w in ways:
            if w.get("tags", {}).get("name") == CFG["name"]:
                lm_ring = w["geometry"]
                break
    if lm_ring is None:
        raise SystemExit("Контур собора не найден")

    # 2. Начало координат — центр контура.
    lat0, lon0 = centroid(lm_ring)
    pj = Projector(lat0, lon0)
    lm = [pj(p) for p in lm_ring]
    if len(lm) > 1 and lm[0] == lm[-1]:
        lm = lm[:-1]
    c = ring_center_xy(lm)
    shift = Projector(lat0, lon0)
    # сдвигаем начало в центр рамки контура (уже в метрах): просто вычитаем c
    def P(p):
        q = shift(p)
        return [q[0] - c[0], q[1] - c[1]]
    lm = [[round(q[0] - c[0], 1), round(q[1] - c[1], 1)] for q in lm]
    # ll в meta — реальный центр рамки контура
    lat_c = lat0 + c[1] / 110540.0
    lon_c = lon0 + c[0] / shift.kx

    ext = CFG["ext"]
    ext_soft = [ext[0] - 20, ext[1] + 20, ext[2] - 20, ext[3] + 20]

    # 3. Отношения: мультиполигоны зданий и воды.
    rel_buildings, rel_water = [], []
    for rel in relations:
        t = rel.get("tags", {})
        if t.get("name") == CFG["name"]:
            continue
        if t.get("building"):
            for ring in stitch(rel["members"]):
                rel_buildings.append((t, [P(p) for p in ring]))
        elif t.get("natural") == "water":
            for ring in stitch(rel["members"]):
                rel_water.append([P(p) for p in ring])

    # 4. Дома.
    buildings = []
    entries = [(w.get("tags", {}), [P(p) for p in w["geometry"]])
               for w in ways if w.get("tags", {}).get("building") and w.get("geometry")]
    entries += rel_buildings
    for tags, ring in entries:
        if len(ring) < 4:
            continue
        if ring[0] == ring[-1]:
            ring = ring[:-1]
        if tags.get("name") == CFG["name"]:
            continue
        cx = sum(p[0] for p in ring) / len(ring)
        cz = sum(p[1] for p in ring) / len(ring)
        if not (ext[0] <= cx <= ext[1] and ext[2] <= cz <= ext[3]):
            continue
        if inside([cx, cz], lm) or inside([0, 0], ring):
            continue  # контур собора и дом, накрывающий его центр
        flat = [height_of(tags)]
        for p in ring:
            flat += [round(p[0], 1), round(p[1], 1)]
        buildings.append(flat)

    # 5. Дороги.
    roads = []
    for w in ways:
        t = w.get("tags", {})
        hw = t.get("highway")
        if hw not in ROAD_CLASS or not w.get("geometry"):
            continue
        if t.get("tunnel") and t["tunnel"] != "no":
            continue
        line = [P(p) for p in w["geometry"]]
        for piece in clip_line(line, ext):
            piece = simplify(piece)
            flat = [ROAD_CLASS[hw]]
            for p in piece:
                flat += [round(p[0], 1), round(p[1], 1)]
            roads.append(flat)

    # 6. Вода и зелень.
    water_poly, water_line, green = [], [], []
    for w in ways:
        t = w.get("tags", {})
        if not w.get("geometry"):
            continue
        is_water_poly = t.get("natural") == "water" or t.get("waterway") == "riverbank"
        is_water_line = t.get("waterway") in ("river", "canal", "stream", "ditch")
        is_green = t.get("leisure") == "park" or t.get("landuse") == "grass"
        if not (is_water_poly or is_water_line or is_green):
            continue
        ring = [P(p) for p in w["geometry"]]
        if ring and ring[0] == ring[-1]:
            ring = ring[:-1]
        if is_water_poly and len(ring) >= 3:
            water_poly.append(ring)
        elif is_water_line:
            water_line.append(ring)
        elif is_green and len(ring) >= 3:
            green.append(ring)
    water_poly += rel_water

    def finish_polygons(polys):
        out = []
        for ring in polys:
            clipped = clip_poly(ring, ext_soft)
            if not clipped:
                continue
            clipped = simplify(clipped + [clipped[0]])[:-1]
            flat = []
            for p in clipped:
                flat += [round(p[0], 1), round(p[1], 1)]
            out.append(flat)
        return out

    wp = finish_polygons(water_poly)
    g = finish_polygons(green)
    wl = []
    for line in water_line:
        for piece in clip_line(line, ext_soft):
            piece = simplify(piece)
            flat = []
            for p in piece:
                flat += [round(p[0], 1), round(p[1], 1)]
            wl.append(flat)

    # 7. Части здания и крепостные стены/башни рядом с собором.
    lmparts = []
    for w in ways:
        t = w.get("tags", {})
        if "building:part" not in t or not w.get("geometry"):
            continue
        ring = [P(p) for p in w["geometry"]]
        if ring and ring[0] == ring[-1]:
            ring = ring[:-1]
        if len(ring) < 3:
            continue
        cx = sum(p[0] for p in ring) / len(ring)
        cz = sum(p[1] for p in ring) / len(ring)
        if not inside([cx, cz], lm) and dist_to_ring([cx, cz], lm) > 4:
            continue
        h = height_of(t)
        try:
            min_h = float(t.get("min_height", 0))
        except ValueError:
            min_h = 0.0
        code = ROOF_CODE.get(t.get("roof:shape"), 0)
        rh = t.get("roof:height")
        if rh:
            roof_h = float(str(rh).replace("m", "").strip())
        else:
            roof_h = min(h, 30.0) * ROOF_SHARE.get(code, 0.0)
        flat = [h, min_h, code, round(roof_h, 1)]
        for p in ring:
            flat += [round(p[0], 1), round(p[1], 1)]
        lmparts.append(flat)
    # если части покрывают меньше 40 % площади контура — основной объём по контуру
    def area(ring):
        s = 0.0
        for i in range(len(ring)):
            a, b = ring[i], ring[(i + 1) % len(ring)]
            s += a[0] * b[1] - b[0] * a[1]
        return abs(s) / 2
    lm_area = area(lm)
    part_area = 0.0
    for p in lmparts:
        coords = p[4:]
        ring = [[coords[i], coords[i + 1]] for i in range(0, len(coords), 2)]
        part_area += area(ring)
    if part_area < 0.4 * lm_area:
        flat = [height_of({"height": "40"}), 0.0, 0, 0.0]  # стены собора до главного карниза
        for p in lm:
            flat += p
        lmparts.append(flat)

    lmw = []
    for w in ways:
        t = w.get("tags", {})
        is_wall = t.get("barrier") in ("wall", "city_wall")
        is_fort = t.get("historic") in ("castle", "fort", "city_walls", "ruins")
        is_tower = t.get("man_made") == "tower"
        if not (is_wall or is_fort or is_tower) or not w.get("geometry"):
            continue
        line = [P(p) for p in w["geometry"]]
        cx = sum(p[0] for p in line) / len(line)
        cz = sum(p[1] for p in line) / len(line)
        if math.hypot(cx, cz) > 120:
            continue
        flat = [height_of(t)]
        for p in line:
            flat += [round(p[0], 1), round(p[1], 1)]
        lmw.append(flat)

    out = {
        "ext": ext,
        "b": buildings,
        "r": roads,
        "g": g,
        "wp": wp,
        "wl": wl,
        "wm": [],  # моря в рамке нет
        "lm": [v for p in lm for v in p],
        "lmparts": lmparts,
        "lmw": lmw,
        "meta": {"name": CFG["name"], "landmark": CFG["landmark"], "ll": [round(lat_c, 7), round(lon_c, 7)]},
    }
    dst = os.path.join(HERE, "data", "spb.json")
    with open(dst, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    print("origin:", out["meta"]["ll"])
    print("buildings:", len(buildings), "roads:", len(roads),
          "green:", len(g), "water polygons:", len(wp), "water lines:", len(wl),
          "parts:", len(lmparts), "walls:", len(lmw))
    print("size KB:", round(os.path.getsize(dst) / 1024, 1))


if __name__ == "__main__":
    main()
