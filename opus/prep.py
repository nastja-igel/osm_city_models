"""Turn an Overpass `out geom` dump into the compact JSON drawn by scene.js.

    python prep.py            reads osm/isaac.json, writes data/isaac.json

Coordinates are metres around the landmark: x east, z north. Python 3, no packages.
"""
import json
import math
import os

CITY = {
    "id": "isaac",
    "landmark": "Исаакиевский собор",
    "origin": (59.93408, 30.30616),  # first guess, replaced by the landmark's centroid
    "default_height": 16.0,           # typical 4–5 storey block of the historic centre
    "ext": (-480.0, 480.0, -320.0, 360.0),  # x0, x1, z0, z1
}

ROAD_CLASS = {
    **{k: 3 for k in ("primary", "secondary", "tertiary", "trunk")},
    **{k + "_link": 3 for k in ("primary", "secondary", "tertiary", "trunk")},
    **{k: 2 for k in ("residential", "service", "unclassified", "living_street", "pedestrian")},
    **{k: 1 for k in ("footway", "steps", "path", "cycleway", "track")},
}
# roof:shape -> (code, share of the part height used when roof:height is missing)
ROOF = {
    "flat": (0, 0), "gabled": (1, .3), "hipped": (2, .25), "mansard": (2, .25),
    "half-hipped": (2, .25), "skillion": (3, .15), "pyramidal": (4, .5),
    "dome": (5, .35), "onion": (6, .45), "cone": (7, .6),
}
FORT = {"castle", "fort", "city_walls", "ruins"}


def metres(value):
    """Parse an OSM length such as '12', '12.5 m' or '12,5'; None if absent or odd."""
    try:
        return float(str(value).replace(",", ".").split()[0])
    except (TypeError, ValueError, IndexError):
        return None


def stitch(lines):
    """Join open member ways that share end points into closed rings."""
    pending = [list(line) for line in lines if len(line) > 1]
    rings = []
    while pending:
        ring = pending.pop(0)
        grown = True
        while ring[0] != ring[-1] and grown:
            grown = False
            for i, line in enumerate(pending):
                if line[0] == ring[-1]:
                    ring += line[1:]
                elif line[-1] == ring[-1]:
                    ring += line[-2::-1]
                elif line[-1] == ring[0]:
                    ring = line[:-1] + ring
                elif line[0] == ring[0]:
                    ring = line[:0:-1] + ring
                else:
                    continue
                pending.pop(i)
                grown = True
                break
        if ring[0] == ring[-1] and len(ring) > 3:
            rings.append(ring)
    return rings


def rings_of(element):
    """Closed outer rings of a way or multipolygon, as lists of (lat, lon)."""
    if element["type"] == "way":
        geom = [(p["lat"], p["lon"]) for p in element.get("geometry", [])]
        return [geom] if len(geom) > 3 and geom[0] == geom[-1] else []
    outers = [[(p["lat"], p["lon"]) for p in m.get("geometry", [])]
              for m in element.get("members", []) if m.get("role") == "outer"]
    return stitch(outers)


def line_of(element):
    return [(p["lat"], p["lon"]) for p in element.get("geometry", [])]


class Projection:
    def __init__(self, lat0, lon0):
        self.lat0, self.lon0 = lat0, lon0
        self.kx = math.cos(math.radians(lat0)) * 111320

    def __call__(self, points):
        return [((lon - self.lon0) * self.kx, (lat - self.lat0) * 110540) for lat, lon in points]


def area(poly):
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(poly, poly[1:] + poly[:1])) / 2


def centroid(poly):
    a = area(poly) or 1e-9
    cx = sum((p[0] + q[0]) * (p[0] * q[1] - q[0] * p[1]) for p, q in zip(poly, poly[1:] + poly[:1]))
    cz = sum((p[1] + q[1]) * (p[0] * q[1] - q[0] * p[1]) for p, q in zip(poly, poly[1:] + poly[:1]))
    return cx / (6 * a), cz / (6 * a)


def inside(pt, poly):
    x, z = pt
    hit = False
    for (x1, z1), (x2, z2) in zip(poly, poly[1:] + poly[:1]):
        if (z1 > z) != (z2 > z) and x < x1 + (z - z1) * (x2 - x1) / (z2 - z1):
            hit = not hit
    return hit


def distance_to(pt, poly):
    best = math.inf
    for a, b in zip(poly, poly[1:] + poly[:1]):
        dx, dz = b[0] - a[0], b[1] - a[1]
        t = max(0, min(1, ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dz) / (dx * dx + dz * dz or 1)))
        best = min(best, math.hypot(pt[0] - a[0] - t * dx, pt[1] - a[1] - t * dz))
    return best


def simplify(points, tol=0.7):
    """Douglas–Peucker."""
    if len(points) < 3:
        return points
    a, b = points[0], points[-1]
    dx, dz = b[0] - a[0], b[1] - a[1]
    norm = math.hypot(dx, dz)
    dist = [abs(dz * (p[0] - a[0]) - dx * (p[1] - a[1])) / norm if norm else math.hypot(p[0] - a[0], p[1] - a[1])
            for p in points[1:-1]]
    i = max(range(len(dist)), key=dist.__getitem__)
    if dist[i] <= tol:
        return [a, b]
    return simplify(points[:i + 2], tol)[:-1] + simplify(points[i + 1:], tol)


def open_ring(poly):
    return poly[:-1] if len(poly) > 1 and poly[0] == poly[-1] else poly


def clip_polygon(poly, box):
    """Sutherland–Hodgman against an axis-aligned box (x0, x1, z0, z1)."""
    x0, x1, z0, z1 = box
    edges = [(0, x0, 1), (0, x1, -1), (1, z0, 1), (1, z1, -1)]
    for axis, limit, sign in edges:
        out = []
        for p, q in zip(poly, poly[1:] + poly[:1]):
            pin, qin = (p[axis] - limit) * sign >= 0, (q[axis] - limit) * sign >= 0
            if pin:
                out.append(p)
            if pin != qin:
                t = (limit - p[axis]) / (q[axis] - p[axis])
                out.append((p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])))
        poly = out
        if not poly:
            break
    return poly


def clip_segment(p, q, box):
    """Liang–Barsky: the part of segment pq inside the box as (t0, t1), or None."""
    x0, x1, z0, z1 = box
    dx, dz = q[0] - p[0], q[1] - p[1]
    t0, t1 = 0.0, 1.0
    for d, room in ((-dx, p[0] - x0), (dx, x1 - p[0]), (-dz, p[1] - z0), (dz, z1 - p[1])):
        if d == 0:
            if room < 0:
                return None
        elif d > 0:
            t1 = min(t1, room / d)
        else:
            t0 = max(t0, room / d)
        if t0 > t1:
            return None
    return t0, t1


def clip_line(line, box):
    """Split a polyline into the pieces that stay inside the box."""
    pieces, current = [], []
    for p, q in zip(line, line[1:]):
        span = clip_segment(p, q, box)
        if span is None:
            if current:
                pieces.append(current)
            current = []
            continue
        t0, t1 = span
        a = (p[0] + t0 * (q[0] - p[0]), p[1] + t0 * (q[1] - p[1]))
        b = (p[0] + t1 * (q[0] - p[0]), p[1] + t1 * (q[1] - p[1]))
        if current and current[-1] != a:
            pieces.append(current)
            current = []
        current = (current or [a]) + [b]
        if t1 < 1:
            pieces.append(current)
            current = []
    if current:
        pieces.append(current)
    return [piece for piece in pieces if len(piece) > 1]


def flat(points):
    return [round(v, 1) for p in points for v in p]


def house_height(tags, default):
    h = metres(tags.get("height"))
    if h is None and metres(tags.get("building:levels")) is not None:
        h = metres(tags["building:levels"]) * 3.2 + 1.5
    return max(0.6, h if h is not None else default)


def roof_of(tags, height):
    code, share = ROOF.get(tags.get("roof:shape", "flat"), (0, 0))
    rh = metres(tags.get("roof:height"))
    return code, rh if rh is not None else share * min(height, 30)


def landmark_parts(parts, outline, body_height):
    """building:part inside the landmark (or within 4 m): [h, min_h, roof, roof_h, x, z, …]."""
    chosen, covered = [], 0.0
    for tags, poly in parts:
        c = centroid(poly)
        if not (inside(c, outline) or distance_to(c, outline) < 4):
            continue
        h = house_height(tags, body_height)
        code, rh = roof_of(tags, h)
        chosen.append({"h": h, "low": metres(tags.get("min_height")) or 0.0, "roof": code,
                       "rh": rh, "poly": open_ring(simplify(poly + poly[:1])), "c": c})
        covered += abs(area(poly))
    if chosen and covered < 0.4 * abs(area(outline)):
        chosen.insert(0, {"h": body_height, "low": 0.0, "roof": 0, "rh": 0.0,
                          "poly": outline, "c": centroid(outline)})
    for part in chosen:
        resting = any(o is not part and o["h"] >= part["low"] - 0.5 and inside(part["c"], o["poly"])
                      for o in chosen)
        if part["low"] > 0 and not resting:
            part["low"] = 0.0  # nothing underneath: run the shaft down to the ground
    return [[round(p["h"], 1), round(p["low"], 1), p["roof"], round(p["rh"], 1)] + flat(p["poly"])
            for p in chosen]


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    with open(os.path.join(here, "osm", CITY["id"] + ".json"), encoding="utf-8") as f:
        dump = json.load(f)
    elements = dump["elements"]

    # The landmark: prefer a building contour, then man_made / historic.
    candidates = [e for e in elements if e.get("tags", {}).get("name") == CITY["landmark"] and rings_of(e)]
    candidates.sort(key=lambda e: (0 if "building" in e["tags"] else 1 if {"man_made", "historic"} & e["tags"].keys() else 2))
    if not candidates:
        raise SystemExit("landmark %r not found" % CITY["landmark"])
    landmark = candidates[0]
    rough = Projection(*CITY["origin"])
    outline_ll = max(rings_of(landmark), key=lambda r: abs(area(rough(r))))
    cx, cz = centroid(rough(outline_ll))
    lat0 = CITY["origin"][0] + cz / 110540
    lon0 = CITY["origin"][1] + cx / rough.kx
    proj = Projection(lat0, lon0)
    outline = open_ring(proj(outline_ll))
    landmark_ids = {landmark["id"]} | {m["ref"] for m in landmark.get("members", [])}

    ext = CITY["ext"]
    margin = (ext[0] - 20, ext[1] + 20, ext[2] - 20, ext[3] + 20)
    houses, roads, parks, water, rivers, parts, walls = [], [], [], [], [], [], []

    for e in elements:
        tags = e.get("tags", {})
        if e["id"] in landmark_ids and e is not landmark:
            continue
        if "building:part" in tags and e["type"] == "way":
            ring = rings_of(e)
            if ring:
                parts.append((tags, open_ring(proj(ring[0]))))
            continue
        if "building" in tags and e is not landmark:
            for ring in rings_of(e):
                poly = open_ring(proj(ring))
                c = centroid(poly)
                if not (ext[0] <= c[0] <= ext[1] and ext[2] <= c[1] <= ext[3]):
                    continue
                if inside((0, 0), poly):  # a block wrapped round the landmark would hide it
                    continue
                poly = open_ring(simplify(poly + poly[:1]))
                houses.append([round(house_height(tags, CITY["default_height"]), 1)] + flat(poly))
            continue
        cls = ROAD_CLASS.get(tags.get("highway"))
        if cls and tags.get("tunnel") not in ("yes", "building_passage") and e["type"] == "way":
            for piece in clip_line(proj(line_of(e)), ext):
                roads.append([cls] + flat(simplify(piece)))
            continue
        if tags.get("natural") == "water" or tags.get("waterway") == "riverbank":
            target = water
        elif tags.get("leisure") == "park" or tags.get("landuse") == "grass":
            target = parks
        else:
            target = None
        if target is not None:
            for ring in rings_of(e):
                poly = clip_polygon(open_ring(simplify(proj(ring))), margin)
                if len(poly) > 2:
                    target.append(flat(poly))
            continue
        if tags.get("waterway") in ("river", "canal") and e["type"] == "way":
            for piece in clip_line(proj(line_of(e)), margin):
                rivers.append(flat(simplify(piece)))
            continue
        fortified = (tags.get("barrier") in ("wall", "city_wall") or tags.get("historic") in FORT
                     or tags.get("man_made") == "tower")
        if fortified and e["type"] == "way":
            line = proj(line_of(e))
            if line and min(math.hypot(*p) for p in line) < 120:
                walls.append([round(house_height(tags, 8), 1)] + flat(simplify(line)))

    result = {
        "ext": list(ext),
        "b": houses,
        "r": roads,
        "g": parks,
        "wp": water,
        "wl": rivers,
        "wm": [],  # sea mask from natural=coastline: none in this extract (the Neva is a water polygon)
        "lm": flat(outline),
        "lmparts": landmark_parts(parts, outline, house_height(landmark["tags"], CITY["default_height"])),
        "lmw": walls,
        "meta": {"name": CITY["landmark"], "landmark": "%s/%d" % (landmark["type"], landmark["id"]),
                 "ll": [round(lat0, 7), round(lon0, 7)]},
    }
    os.makedirs(os.path.join(here, "data"), exist_ok=True)
    path = os.path.join(here, "data", CITY["id"] + ".json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, separators=(",", ":"))
    print("%s: %d houses, %d roads, %d parks, %d water, %d rivers, %d parts, %d walls, %.0f KB"
          % (path, len(houses), len(roads), len(parks), len(water), len(rivers),
             len(result["lmparts"]), len(walls), os.path.getsize(path) / 1024))


if __name__ == "__main__":
    main()
