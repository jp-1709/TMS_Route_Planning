"""Builds the bundled street map of northern Oman and the road network behind the drawn routes.

Sources: Overture Maps (roads, places and land use from OpenStreetMap, ODbL) and Natural Earth for the area around it.
The output works without a map service. Run it again for fresher roads or when outlets open in a new region:

    pip install pyarrow shapely scipy numpy
    python scripts/build-map.py <release, for example 2026-12-16.0> [download folder]

Writes src/components/map/data/{oman,streets,network}.json. All coordinates are whole numbers of 1/100,000 degree
(about one metre). Each line starts with a position, followed by the steps to the next points.
"""
import json, os, re, sys
from collections import defaultdict
from pathlib import Path

import numpy as np
import pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.parquet as pq
import shapely
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from scipy.spatial import cKDTree
from shapely.ops import linemerge, unary_union

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'src/components/map/data'
RELEASE = sys.argv[1]
CACHE = Path(sys.argv[2] if len(sys.argv) > 2 else '/tmp/ils-map')
AREA = (55.95, 22.2, 59.95, 24.8)
# Places with outlets. Side streets are kept only here.
TOWNS = [(57.78, 23.46, 58.66, 23.79), (57.35, 23.77, 57.53, 23.9), (56.62, 24.26, 56.8, 24.45), (59.42, 22.5, 59.6, 22.62), (56.43, 23.17, 56.6, 23.29), (57.45, 22.85, 57.62, 23.0)]
SPEED = {'motorway': 110, 'trunk': 95, 'primary': 75, 'secondary': 60, 'tertiary': 50, 'unclassified': 40, 'residential': 30, 'living_street': 15}
MAIN = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary']
GREEN = {'park', 'orchard', 'farmland', 'grass', 'garden', 'meadow', 'golf_course', 'forest', 'wood', 'grassland', 'cemetery'}
BUILT = {'residential', 'commercial', 'retail'}
WORKS = {'industrial', 'airport', 'port', 'military', 'quarry', 'warehouse'}


def load(theme, kind, columns, keep=None):
    path = CACHE / f'{kind}.parquet'
    if not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        s3 = fs.S3FileSystem(anonymous=True, region='us-west-2', proxy_options=os.environ.get('HTTPS_PROXY'), tls_ca_file_path=os.environ.get('SSL_CERT_FILE'))
        f = ds.field
        box = (f('bbox', 'xmin') < AREA[2]) & (f('bbox', 'xmax') > AREA[0]) & (f('bbox', 'ymin') < AREA[3]) & (f('bbox', 'ymax') > AREA[1])
        table = ds.dataset(f'overturemaps-us-west-2/release/{RELEASE}/theme={theme}/type={kind}/', filesystem=s3, format='parquet').to_table(columns=columns, filter=box & keep if keep is not None else box)
        pq.write_table(table, path)
    rows = pq.read_table(path).to_pylist()
    for r in rows:
        r['shape'] = shapely.from_wkb(r.pop('geometry'))
    return rows


def english(names):
    """The English name, or the plain name when it is written in Latin letters."""
    if not names:
        return ''
    name = dict(names.get('common') or {}).get('en') or names.get('primary') or ''
    return name if re.fullmatch(r"[\x20-\x7e\u00c0-\u024f\u2018\u2019]+", name) else ''


def steps(coords):
    q = np.round(np.asarray(coords)[:, :2] * 1e5).astype(int)
    q = q[np.r_[True, np.any(np.diff(q, axis=0) != 0, axis=1)]]
    return np.vstack([q[:1], np.diff(q, axis=0)]).ravel().tolist() if len(q) > 1 else None


def lines_of(shape):
    return [g for g in getattr(shape, 'geoms', [shape]) if g.geom_type == 'LineString' and len(g.coords) > 1]


def polygons_of(shape):
    return [g for g in getattr(shape, 'geoms', [shape]) if g.geom_type == 'Polygon' and not g.is_empty]


def rings(shape, smallest):
    out = []
    for p in polygons_of(shape):
        if p.area >= smallest:
            out.append([r for r in (steps(ring.coords) for ring in [p.exterior, *(i for i in p.interiors if shapely.Polygon(i).area >= smallest)]) if r])
    return [p for p in out if p]


class Names(dict):
    """Each name is written once. 0 means no name."""
    def __missing__(self, key):
        self[key] = len(self)
        return self[key]


def merged(segments, tolerance):
    """Joins the pieces of a road that share class, name and number."""
    groups = defaultdict(list)
    for key, shape in segments:
        groups[key].extend(lines_of(shape))
    for key in sorted(groups):
        joined = linemerge(groups[key]) if len(groups[key]) > 1 else groups[key][0]
        for line in lines_of(joined):
            s = steps(line.simplify(tolerance).coords)
            if s:
                yield [*key, s]


def write(name, data):
    OUT.mkdir(exist_ok=True)
    path = OUT / f'{name}.json'
    path.write_text(json.dumps(data, separators=(',', ':'), ensure_ascii=False))
    print(name, round(path.stat().st_size / 1e6, 2), 'MB')


area = shapely.box(*AREA)
f = ds.field
road = load('transportation', 'segment', ['id', 'geometry', 'names', 'subtype', 'class', 'routes', 'connectors', 'access_restrictions'], f('subtype') == 'road')

# ---- Land, water and use of the land ----
around = json.loads((ROOT / 'scripts/surroundings.json').read_text())
outside = unary_union([shapely.make_valid(shapely.geometry.shape(x['geometry'])) for x in around['land']['features']]).difference(area)
inside = unary_union([shapely.make_valid(x['shape']) for x in load('base', 'land', ['geometry', 'subtype', 'class', 'names']) if x['class'] in ('land', 'islet', 'island') and polygons_of(x['shape'])]).intersection(area)
use = load('base', 'land_use', ['geometry', 'subtype', 'class', 'names'])
growing = [x for x in load('base', 'land', ['geometry', 'subtype', 'class', 'names']) if x['class'] in GREEN]


def cover(rows, classes, smallest, tolerance=0.0002):
    shapes = [shapely.make_valid(x['shape']) for x in rows if x['class'] in classes and x['shape'].geom_type.endswith('Polygon')]
    joined = unary_union(shapes).intersection(area).buffer(0.0002).buffer(-0.0002)
    return rings(joined.simplify(tolerance), smallest)


water = [x for x in load('base', 'water', ['geometry', 'subtype', 'class', 'names']) if x['subtype'] not in ('ocean', 'human_made') and x['class'] not in ('sea', 'bay', 'strait') and x['shape'].area < 0.05]
borders = [g for x in load('divisions', 'division_boundary', ['geometry', 'subtype', 'class'], f('subtype') == 'country') if x['class'] == 'land' for g in lines_of(x['shape'].intersection(area))]

names = Names({'': 0})
number = lambda x: next((r['ref'] for r in x['routes'] or [] if r.get('ref')), '')
main = [((MAIN.index(x['class']), names[english(x['names'])], names[number(x)]), x['shape'].intersection(area)) for x in road if x['class'] in MAIN and x['shape'].intersects(area)]

# ---- Places ----
RANK = {('locality', 'city'): 1, ('locality', 'town'): 2, ('locality', 'village'): 4, ('macrohood', None): 3, ('neighborhood', None): 5}
places = []
for x in sorted(load('divisions', 'division', ['geometry', 'names', 'subtype', 'class', 'country', 'population']), key=lambda x: (RANK.get((x['subtype'], x['class']), 9), -(x['population'] or 0))):
    rank, name, at = RANK.get((x['subtype'], x['class'])), english(x['names']), x['shape']
    if not rank or not name or not area.contains(at) or re.match(r'(Block|\d)', name):
        continue
    plain = re.sub(r'[^a-z]|^(al|ad|as|ash|ar|an)[ -]', '', name.lower())
    if any(p[0] == plain and p[1].distance(at) < 0.06 for p in places):
        continue
    places.append((plain, at, 0 if name == 'Muscat' else rank, name[0].upper() + name[1:]))
write('oman', {
    'land': rings(outside, 0) + rings(inside.simplify(0.00025), 2e-7),
    'built': cover(use, BUILT, 2e-6), 'works': cover(use, WORKS, 3e-6), 'green': cover(use + growing, GREEN, 3e-6),
    'water': cover(water, {x['class'] for x in water}, 3e-6),
    'wadis': [s for x in water if x['class'] == 'river' for g in lines_of(x['shape'].intersection(area)) if (s := steps(g.simplify(0.0006).coords))],
    'borders': [s for g in borders if (s := steps(g.simplify(0.0006).coords))],
    'roads': list(merged(main, 0.00018)), 'names': list(names),
    'places': [[round(p.x * 1e5), round(p.y * 1e5), rank, name] for _, p, rank, name in places],
})

# ---- Side streets of the towns ----
names = Names({'': 0})
town = unary_union([shapely.box(*b) for b in TOWNS])
side = [((0 if x['class'] == 'unclassified' else 1, names[english(x['names'])]), x['shape']) for x in road if x['class'] in ('unclassified', 'residential', 'living_street') and x['shape'].intersects(town)]
write('streets', {'streets': list(merged(side, 0.00003)), 'names': list(names)})

# ---- Road network: every road that lies on a best way between two known places ----
node = {}
ends, points, weight, shape_of = [], [], [], []
for x in road:
    if x['class'] not in SPEED or not x['connectors'] or not x['shape'].intersects(area):
        continue
    line = x['shape']
    stops = sorted((c['at'], c['connector_id']) for c in x['connectors'])
    single = any(r['access_type'] == 'denied' and (w := r.get('when') or {}).get('heading') == 'backward' and not w.get('mode') and not w.get('during') for r in x['access_restrictions'] or [])
    for (a, na), (b, nb) in zip(stops, stops[1:]):
        if na == nb or b <= a:
            continue
        part = line if a == 0 and b == 1 else shapely.ops.substring(line, a, b, normalized=True)
        if part.geom_type != 'LineString':
            continue
        u, v = (node.setdefault(n, len(node)) for n in (na, nb))
        xy = np.asarray(part.coords)[:, :2]
        km = np.hypot(np.diff(xy[:, 0]) * 101.9, np.diff(xy[:, 1]) * 110.8).sum()
        ends += [(u, v)] if single else [(u, v), (v, u)]
        shape_of += [xy] if single else [xy, xy[::-1]]
        weight += [km / SPEED[x['class']]] * (1 if single else 2)
ends, weight = np.array(ends), np.maximum(np.array(weight), 1e-7)
where = np.zeros((len(node), 2))
for (u, v), xy in zip(ends, shape_of):
    where[u], where[v] = xy[0], xy[-1]
best = {}
for i, (u, v) in enumerate(ends.tolist()):
    if (u, v) not in best or weight[i] < weight[best[u, v]]:
        best[u, v] = i
picked = np.array(list(best.values()))
graph = csr_matrix((weight[picked], (ends[picked, 0], ends[picked, 1])), shape=(len(node),) * 2)
_, part = connected_components(graph, connection='strong')
reach = np.flatnonzero(part == np.bincount(part).argmax())
masters = (ROOT / 'src/services/mock/masters.ts').read_text()
spots = [(float(b), float(a)) for a, b in re.findall(r"(\d\d\.\d{3,}), (?:longitude: )?(\d\d\.\d{3,})", masters.replace('latitude: ', ''))]
flat = np.array([101.9, 110.8])
off, near = cKDTree(where[reach] * flat).query(np.array(spots) * flat)
print(len(spots), 'places, farthest from a road:', round(off.max(), 2), 'km')
near = reach[near]
used = set()
_, before = dijkstra(graph, indices=near, return_predecessors=True)
for row in before:
    done = set()  # The way back to the start is shared, but only among goals of the same start.
    for goal in near.tolist():
        while goal not in done and (prev := int(row[goal])) >= 0:
            done.add(goal)
            used.add((prev, goal))
            goal = prev
# Points where nothing branches off are joined to one line.
into, out = defaultdict(set), defaultdict(set)
for u, v in used:
    out[u].add(v)
    into[v].add(u)
fixed = set(near.tolist())
def keep(n):
    others = into[n] | out[n]
    if n in fixed or len(others) != 2:
        return True
    return not ((len(into[n]) == len(out[n]) == 1) or into[n] == out[n])
number, edges, spot = {}, {}, []
for u in [n for n in {*into, *out} if keep(n)]:
    number[u] = len(number)
    spot += np.round(where[u] * 1e5).astype(int).tolist()
for u in number:
    for v in out[u]:
        last, at, hours, line = u, v, weight[best[u, v]], [shape_of[best[u, v]]]
        while at not in number:
            following = next(n for n in out[at] if n != last)
            hours += weight[best[at, following]]
            line.append(shape_of[best[at, following]])
            last, at = at, following
        key = (number[u], number[at])
        s = steps(np.asarray(shapely.LineString(np.vstack(line)).simplify(0.00006).coords))
        if s and (key not in edges or hours < edges[key][0]):
            edges[key] = (hours, s)
# A road used both ways is stored once.
rows, seen = [], {}
for (u, v), (hours, s) in sorted(edges.items()):
    back = edges.get((v, u))
    if back and (v, u) in seen and len(back[1]) == len(s) and abs(back[0] - hours) < 1e-9:
        rows[seen[v, u]][2] = 1
        continue
    seen[u, v] = len(rows)
    rows.append([u, v, 0, round(hours * 3600), s])
write('network', {'nodes': spot, 'roads': rows})
print(len(number), 'junctions,', len(rows), 'roads')
