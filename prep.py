"""Rebuild the local map from an OSM geometry extract. Python 3, standard library."""
import json
import math
import re
from pathlib import Path

BASE = Path(__file__).resolve().parent
CITY = dict(origin=(59.93408, 30.30615), names=["Исаакиевский собор"],
            height=16, ext=[-480, 480, -320, 360], name="Санкт-Петербург")
ROADS = {name: rank for rank, names in enumerate([
    "footway steps path cycleway track",
    "residential service unclassified living_street pedestrian",
    "primary secondary tertiary trunk"], 1) for name in names.split()}
ROADS.update({s+"_link": 3 for s, n in list(ROADS.items()) if n == 3})
ROOFS = dict(gabled=1, hipped=2, mansard=2, half_hipped=2, skillion=3,
             pyramidal=4, dome=5, onion=6, cone=7)
FRACTIONS = (0, .3, .25, .15, .5, .35, .45, .6)


def number(value, fallback=0):
    m = re.match(r"[-+]?\d+(?:\.\d+)?", str(value).replace(",", "."))
    return float(m[0]) if m else fallback


def height(tags):
    levels = number(tags.get("building:levels"))
    return max(.6, number(tags.get("height"), levels * 3.2 + 1.5 if levels else CITY["height"]))


def rings(members, role="outer"):
    pending = [m["geometry"][:] for m in members if m.get("geometry")
               and (m.get("role") or "outer") == role]
    while pending:
        line = pending.pop()
        while line[0] != line[-1]:
            for i, p in enumerate(pending):
                if p[0] == line[-1] or p[-1] == line[-1]:
                    pending.pop(i)
                    line.extend(p[1:] if p[0] == line[-1] else p[-2::-1])
                    break
            else:
                break
        if len(line) > 3 and line[0] == line[-1]:
            yield line


def center(p):
    return tuple((min(a)+max(a))/2 for a in zip(*p))


def area(p):
    return abs(sum(x*b-z*a for (x, z), (a, b) in zip(p, p[1:]+p[:1])))/2


def inside(pt, ring):
    x, z = pt
    return sum((b > z) != (d > z) and x < (c-a)*(z-b)/(d-b)+a
               for (a, b), (c, d) in zip(ring, ring[1:]+ring[:1])) % 2 == 1


def distance(p, a, b):
    x, z = p[0]-a[0], p[1]-a[1]
    u, v = b[0]-a[0], b[1]-a[1]
    t = max(0, min(1, (x*u+z*v)/(u*u+v*v or 1)))
    return math.hypot(x-t*u, z-t*v)


def simplify(p):
    if len(p) < 3:
        return p
    d, i = max((distance(q, p[0], p[-1]), i) for i, q in enumerate(p[1:-1], 1))
    return simplify(p[:i+1])[:-1]+simplify(p[i:]) if d > .7 else [p[0], p[-1]]


def flat(p, closed=True):
    if closed and p[0] == p[-1]:
        p = p[:-1]
    if closed and len(p) >= 3:
        q = simplify(p+[p[0]])[:-1]
        if len(q) >= 3:
            p = q
    else:
        p = simplify(p)
    return [int(v) if v.is_integer() else v for pt in p for v in map(lambda n: round(float(n), 1), pt)]


def bounds(extra=0):
    x0, x1, z0, z1 = CITY["ext"]
    return x0-extra, x1+extra, z0-extra, z1+extra


def within(pt, extra=0):
    x0, x1, z0, z1 = bounds(extra)
    return x0 <= pt[0] <= x1 and z0 <= pt[1] <= z1


def clip_polygon(poly):
    for i, bound in enumerate(bounds(20)):
        if not poly:
            break
        k = i//2
        new = []
        a = poly[-1]
        for b in poly:
            ka = (a[k]-bound)*(-1 if i % 2 else 1) >= 0
            kb = (b[k]-bound)*(-1 if i % 2 else 1) >= 0
            if ka != kb:
                s = (bound-a[k])/(b[k]-a[k])
                new.append(tuple(r+s*(t-r) for r, t in zip(a, b)))
            if kb:
                new.append(b)
            a = b
        poly = new
    return poly


def clip_line(p, extra=0):
    line = []
    for a, b in zip(p, p[1:]):
        lo, hi = 0, 1
        for i, edge in enumerate(bounds(extra)):
            k = i//2
            delta = b[k]-a[k]
            if delta == 0:
                if (a[k]-edge)*(-1 if i % 2 else 1) < 0:
                    hi = -1
                continue
            s = (edge-a[k])/delta
            if (delta > 0) != (i % 2 == 1):
                lo = max(lo, s)
            else:
                hi = min(hi, s)
        if lo >= hi:
            continue
        first, last = (tuple(r+(t-r)*s for r, t in zip(a, b)) for s in (lo, hi))
        if line and math.dist(first, line[-1]) > .01:
            yield line
            line = []
        if not line:
            line = [first]
        line.append(last)
    if line:
        yield line


def coast_mask(coasts):
    # OSM coastline direction keeps land on the left. Store sea as row runs.
    if not coasts:
        return []
    edges = [(a, b) for p in coasts for a, b in zip(p, p[1:]) if a != b]
    runs = []
    x0, x1, z0, z1 = bounds(20)
    for z in range(z0, z1, 6):
        start = None
        for x in range(x0, x1+6, 6):
            a, b = min(edges, key=lambda e: distance((x, z), *e))
            sea = x < x1 and (b[0]-a[0])*(z-a[1]) < (b[1]-a[1])*(x-a[0])
            if sea and start is None:
                start = x
            if not sea and start is not None:
                runs.append([z, start, x])
                start = None
    return runs


def main():
    source = json.loads((BASE/"osm/spb.json").read_text(encoding="utf8"))
    if source.get("remark") or not isinstance(source.get("elements"), list):
        raise ValueError("Invalid OSM response")
    features = []
    for e in source["elements"]:
        t = e.get("tags", {})
        polys = rings(e.get("members", [])) if e["type"] == "relation" else [e.get("geometry", [])]
        for path in polys:
            if len(path) >= 2:
                features.append((e, t, [(v["lon"], v["lat"]) for v in path]))
    candidates = [(int("building" in t), area(p), e, p) for e, t, p in features
                  if t.get("name") in CITY["names"] and any(k in t for k in ("building", "historic", "man_made"))]
    if not candidates:
        raise ValueError("No named landmark footprint in extract")
    _, _, landmark, outline = max(candidates, key=lambda c: c[:2])
    lon, lat = center(outline)
    if math.dist((lat, lon), CITY["origin"]) > .001:
        raise ValueError("Landmark outside expected neighbourhood")
    scale = math.cos(math.radians(lat))*111320

    def project(p):
        return [((x-lon)*scale, (z-lat)*110540) for x, z in p]

    contour = project(outline)
    data = {key: [] for key in "b r g wp wl wm lm lmparts lmw".split()}
    data.update(ext=CITY["ext"], lm=flat(contour),
                meta=dict(name=CITY["name"], landmark=landmark["tags"]["name"],
                          ll=[round(lat, 8), round(lon, 8)], osm=landmark["id"]))
    coasts, parts = [], []
    outer_ids = {m["ref"] for e in source["elements"] if "building" in e.get("tags", {})
                 for m in e.get("members", []) if m.get("role") == "outer"}
    for e, t, coords in features:
        p = project(coords)
        mid = center(p)
        closed = len(p) > 3 and p[0] == p[-1]
        if e is landmark:
            continue
        if closed and t.get("building:part", "no") != "no":
            if inside(mid, contour) or min(distance(mid, a, b) for a, b in zip(contour, contour[1:])) <= 4:
                h, base = height(t), number(t.get("min_height"))
                code = ROOFS.get(t.get("roof:shape"), 0)
                roof = number(t.get("roof:height"), min(30, h)*FRACTIONS[code])
                parts.append((p, [round(h, 1), base, code, round(roof, 1)]))
        elif closed and t.get("building", "no") != "no" and within(mid) and not inside((0, 0), p):
            if not (e["type"] == "way" and e["id"] in outer_ids):
                data["b"].append([round(height(t), 1), *flat(p)])
        rank = ROADS.get(t.get("highway"))
        if rank and t.get("tunnel", "no") == "no":
            for line in clip_line(p):
                i = min(range(len(line)), key=lambda j: math.hypot(*line[j]))
                for half in (line[i::-1], line[i:]):
                    if len(half) > 1:
                        data["r"].append([rank, *flat(half, False)])
        water = t.get("natural") == "water" or t.get("waterway") == "riverbank"
        if closed and (water or t.get("leisure") == "park" or t.get("landuse") == "grass"):
            poly = clip_polygon(p)
            if len(poly) >= 3 and area(poly) > .3:
                data["wp" if water else "g"].append(flat(poly))
        if t.get("waterway") in ("river", "canal", "stream"):
            data["wl"].extend(flat(l, False) for l in clip_line(p, 20))
        if t.get("natural") == "coastline":
            coasts.append(p)
        if math.hypot(*mid) <= 120 and (t.get("barrier") in ("wall", "city_wall") or
                t.get("historic") in ("castle", "fort", "city_walls", "ruins") or t.get("man_made") == "tower"):
            data["lmw"].append([height(t), *flat(p, False)])
    if sum(area(p) for p, _ in parts) < .4*area(contour):
        parts.append((contour, [height(landmark["tags"]), 0, 0, 0]))
    for p, spec in parts:
        if spec[1] and not any(q is not p and other[0] >= spec[1] and other[1] < spec[1]
                               and inside(center(p), q) for q, other in parts):
            data["lmparts"].append([spec[1], 0, 0, 0, *flat(p)])
        data["lmparts"].append(spec+flat(p))
    data["wm"] = coast_mask(coasts)
    path = BASE/"data/spb.json"
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf8")
    print(data["meta"], {k: len(v) for k, v in data.items() if isinstance(v, list)}, path.stat().st_size)


if __name__ == "__main__":
    main()
