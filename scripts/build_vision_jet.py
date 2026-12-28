"""Draws the site's Cirrus Vision Jet and writes assets/hangar3d/models/cirrus_sf50.glb. Run: python scripts/build_vision_jet.py

The shape is Starlight's own: every dimension below was read off Starlight's lidar scan of the aircraft.
Meters; x to the aircraft's left, y up from the floor, z toward the nose. Windows, door and control surfaces are thin
patches just above the skin, because the viewers draw a line along every open or sharp edge. Needs numpy."""
import json, struct
from pathlib import Path
import numpy as np

OUT = Path(__file__).resolve().parents[1] / 'assets/hangar3d/models/cirrus_sf50.glb'
CREASE = np.cos(np.radians(40))
#        z,    bottom, top,  half width, height of the widest point
BODY = np.array([
    (-4.60, 1.16, 1.32, .06, 1.24), (-4.20, 1.05, 1.40, .20, 1.23), (-3.80, .99, 1.46, .28, 1.23), (-3.40, .93, 1.51, .33, 1.23),
    (-3.00, .88, 1.55, .37, 1.23), (-2.60, .83, 1.60, .41, 1.23), (-2.20, .77, 1.65, .47, 1.24), (-1.80, .70, 1.71, .53, 1.25),
    (-1.40, .62, 1.78, .59, 1.27), (-1.00, .56, 1.87, .66, 1.30), (-.60, .52, 1.97, .73, 1.33), (-.20, .47, 2.08, .79, 1.37),
    (.20, .45, 2.19, .84, 1.41), (.60, .46, 2.29, .88, 1.44), (1.00, .50, 2.36, .90, 1.46), (1.40, .53, 2.38, .90, 1.46),
    (1.80, .57, 2.36, .88, 1.45), (2.20, .60, 2.29, .84, 1.42), (2.60, .64, 2.15, .79, 1.38), (3.00, .68, 1.97, .73, 1.34),
    (3.40, .73, 1.80, .65, 1.30), (3.80, .80, 1.68, .54, 1.27), (4.20, .90, 1.56, .39, 1.25)])
NOSE = 4.70
ENGINE = [(-2.50, 1.80, .13), (-2.20, 1.83, .22), (-1.80, 1.89, .30), (-1.40, 1.95, .36), (-1.00, 2.01, .41), (-.60, 2.06, .43), (-.32, 2.08, .41), (-.24, 2.08, .37)]
WING = ((.55, 1.42, -.52, .72, .145), (3.2, 1.10, -.34, .89, .13), (5.6, .84, -.22, 1.08, .12), (5.80, .72, -.18, 1.10, .10), (5.88, .50, -.08, 1.11, .05))
TAIL = ((.12, 1.28, -2.90, -4.22, .10), (2.05, 2.72, -3.92, -4.62, .09), (2.20, 2.83, -4.08, -4.66, .06))      # x, y, leading, trailing, thickness
parts = []


def add(points, faces):
    parts.append((np.asarray(points, float), np.asarray(faces, int)))


def grid(rows, closed=True, out=None):
    """A skin over rows of points, facing outward (or toward `out`)."""
    rows = np.asarray(rows, float)
    n, m = rows.shape[:2]
    faces = []
    for i in range(n - 1):
        for j in range(m if closed else m - 1):
            a, b, c, d = i * m + j, i * m + (j + 1) % m, (i + 1) * m + (j + 1) % m, (i + 1) * m + j
            faces += [(a, b, c), (a, c, d)]
    p, f = rows.reshape(-1, 3), np.array(faces); q = p - p.mean(0)
    turn = np.cross(q[f[:, 1]] - q[f[:, 0]], q[f[:, 2]] - q[f[:, 0]])
    outward = (turn.sum(0) @ np.asarray(out)) if out is not None else (turn * q[f[:, 0]]).sum()
    add(p, f if outward > 0 else f[:, ::-1])


def disc(ring, up):
    ring = np.asarray(ring, float)
    n = len(ring)
    faces = [(n, i, (i + 1) % n) for i in range(n)]
    a, b, c = ring[0] - ring.mean(0), ring[1] - ring.mean(0), np.asarray(up)
    add(np.vstack([ring, ring.mean(0)]), faces if np.dot(np.cross(a, b), c) > 0 else [f[::-1] for f in faces])


def smooth(xs, ys, x):
    """Monotone cubic through the measured stations."""
    h, d = np.diff(xs), np.diff(ys) / np.diff(xs)
    m = np.zeros(len(xs)); m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(xs) - 1):
        if d[i - 1] * d[i] > 0:
            w1, w2 = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i])
    i = np.clip(np.searchsorted(xs, x) - 1, 0, len(h) - 1); t = (x - xs[i]) / h[i]
    return ((1 + 2 * t) * (1 - t) ** 2 * ys[i] + t * (1 - t) ** 2 * h[i] * m[i] + t * t * (3 - 2 * t) * ys[i + 1] + t * t * (t - 1) * h[i] * m[i + 1])


def skin(z, angle):
    """A point of the fuselage; angle from straight up, positive to the left."""
    low, top, wide, mid = (smooth(BODY[:, 0], BODY[:, k], min(z, BODY[-1, 0])) for k in (1, 2, 3, 4))
    if z > BODY[-1, 0]:      # the rounded nose
        r = np.sqrt((NOSE - z) / (NOSE - BODY[-1, 0])); low, top, wide = mid - (mid - low) * r, mid + (top - mid) * r, wide * r
    s, c = np.sin(angle), np.cos(angle)
    p = 2 / 2.2
    return np.array([wide * np.sign(s) * abs(s) ** p, mid + (top - mid if c > 0 else mid - low) * np.sign(c) * abs(c) ** p, z])


def patch(corners, at, lift=.012, round_=.22, rings=3):
    """A rounded panel lying on a surface: corners in the surface's own two coordinates, `at` gives the point and its normal."""
    corners, line = np.asarray(corners, float), []
    for i, c in enumerate(corners):
        a, b = c + (corners[i - 1] - c) * round_, c + (corners[(i + 1) % len(corners)] - c) * round_
        line += [(1 - t) ** 2 * a + 2 * t * (1 - t) * c + t * t * b for t in np.linspace(0, 1, 6)]
        nxt = corners[(i + 1) % len(corners)]; e = nxt + (c - nxt) * round_
        line += [b + (e - b) * t for t in np.linspace(0, 1, 6)[1:-1]]
    line, centre = np.array(line), np.mean(line, 0)
    rows = [[at(*(centre + (p - centre) * r), lift) for p in line] for r in np.linspace(0, 1, rings + 1)]
    grid(rows, out=at(*centre, 1) - at(*centre, 0))


def on_body(z, degrees, lift):
    a = np.radians(degrees); e = 1e-3
    p, n = skin(z, a), np.cross(skin(z, a + e) - skin(z, a - e), skin(z + e, a) - skin(z - e, a))
    n /= np.linalg.norm(n)
    return p + n * lift * (1 if np.dot(n, p - [0, 1.35, z]) > 0 else -1)


def foil(t):
    """Points around a wing section, as (share of the chord from the leading edge, height in chords): back along the top, forward below."""
    x = (1 - np.cos(np.linspace(0, np.pi, 15))) / 2
    y = 5 * t * (.2969 * np.sqrt(x) - .1260 * x - .3516 * x ** 2 + .2843 * x ** 3 - .1036 * x ** 4)
    return np.vstack([np.column_stack([x, y]), np.column_stack([x, -.8 * y])[-2:0:-1]])


def wing_at(x):
    w = np.array(WING)
    return [np.interp(x, w[:, 0], w[:, k]) for k in (1, 2, 3, 4)]


def on_wing(side):
    def at(x, share, lift):
        lead, trail, y, t = wing_at(x)
        f = foil(t)[:15]; chord = lead - trail
        return np.array([side * x, y + np.interp(share, f[:, 0], f[:, 1]) * chord + lift, lead - share * chord])
    return at


def tube(a, b, ra, rb, n=20):
    a, b = np.array(a, float), np.array(b, float); d = (b - a) / np.linalg.norm(b - a)
    u = np.cross(d, [0, 0, 1] if abs(d[2]) < .9 else [1, 0, 0]); u /= np.linalg.norm(u); v = np.cross(d, u)
    ring = [np.cos(t) * u + np.sin(t) * v for t in np.linspace(0, 2 * np.pi, n, endpoint=False)]
    rows = [[a + r * ra for r in ring], [b + r * rb for r in ring]]
    grid(rows); disc(rows[0], -d); disc(rows[1], d)


def wheel(x, z, radius, width):
    tube((x - width / 2, radius, z), (x + width / 2, radius, z), radius, radius, 32)
    for s in (-1, 1): tube((x + s * width / 2, radius, z), (x + s * (width / 2 + .012), radius, z), radius * .5, radius * .5, 24)


# fuselage
stations = np.concatenate([np.linspace(-4.6, 4.2, 56), NOSE - (NOSE - 4.2) * np.linspace(.92, .02, 12) ** 2])
around = np.linspace(0, 2 * np.pi, 44, endpoint=False)
rows = [[skin(z, a) for a in around] for z in stations]
grid(rows); disc(rows[0], (0, 0, -1)); disc(rows[-1], (0, 0, 1))
# windows on both sides, and the door on the left
for s in (-1, 1):
    patch([(3.12, s * 3), (2.36, s * 3), (2.42, s * 44), (2.84, s * 60)], on_body, round_=.14)
    patch([(2.72, s * 63), (2.30, s * 49), (1.92, s * 52), (1.92, s * 82), (2.50, s * 84)], on_body)
    patch([(1.52, s * 53), (.98, s * 53), (.98, s * 82), (1.52, s * 82)], on_body, round_=.3)
    patch([(.66, s * 54), (.16, s * 56), (.16, s * 80), (.66, s * 82)], on_body, round_=.3)
patch([(1.76, 38), (.86, 38), (.86, 122), (1.76, 122)], on_body, lift=.006, round_=.12, rings=6)
# engine on the back, with an open intake
turn = np.linspace(0, 2 * np.pi, 36, endpoint=False)
def ring(z, y, r): return [(r * np.sin(a), y + r * np.cos(a), z) for a in turn]
at = np.linspace(-2.5, -.24, 18); e = np.array(ENGINE)
grid([ring(z, smooth(e[:, 0], e[:, 1], z), smooth(e[:, 0], e[:, 2], z)) for z in at]); disc(ring(-2.5, 1.80, .13), (0, 0, -1))
grid([ring(-.24, 2.08, .37), ring(-.23, 2.08, .33), ring(-.55, 2.08, .29)], out=(0, 0, 1)); disc(ring(-.55, 2.08, .29), (0, 0, 1))
grid([ring(-.549, 2.08, .11), ring(-.44, 2.08, .07), ring(-.40, 2.08, .01)])
# wings with flaps and ailerons, V tail, and the two small fins under it
for s in (-1, 1):
    rows = []
    for x in (.55, 1.2, 2.2, 3.2, 4.4, 5.6, 5.80, 5.88):
        lead, trail, y, t = wing_at(x); chord = lead - trail
        rows.append([(s * x, y + v * chord, lead - u * chord) for u, v in foil(t)])
    grid(rows); disc(rows[-1], (s, 0, 0))
    patch([(1.05, .72), (3.25, .72), (3.25, .985), (1.05, .985)], on_wing(s), lift=.006, round_=.03)
    patch([(3.36, .74), (5.35, .74), (5.35, .985), (3.36, .985)], on_wing(s), lift=.006, round_=.03)
    lean = np.array([-s * .60, .80, 0])
    rows = [[np.array([s * x, y, lead - u * (lead - trail)]) + lean * v * (lead - trail) for u, v in foil(t)] for x, y, lead, trail, t in TAIL]
    grid(rows); disc(rows[-1], (s * .8, .6, 0))
    rows = [[(s * x + v * (lead - trail), y, lead - u * (lead - trail)) for u, v in foil(.05)] for x, y, lead, trail in ((.16, 1.10, -3.45, -4.30), (.34, .80, -3.90, -4.38))]
    grid(rows); disc(rows[-1], (0, -1, 0))
    wheel(s * 1.86, .45, .24, .17)
    tube((s * 1.74, .24, .45), (s * 1.70, .76, .42), .045, .055, 14)
wheel(0, 3.41, .19, .13)
for s in (-1, 1): tube((s * .095, .19, 3.41), (s * .06, .50, 3.44), .022, .026, 10)
tube((0, .48, 3.44), (0, .80, 3.46), .05, .055, 14)

# one mesh: normals are shared across soft edges only
positions, normals, index, seen = [], [], [], {}
for p, faces in parts:
    p = np.round(p, 4)
    face_normals = np.cross(p[faces[:, 1]] - p[faces[:, 0]], p[faces[:, 2]] - p[faces[:, 0]])
    size = np.linalg.norm(face_normals, axis=1); keep = size > 1e-9
    faces, face_normals = faces[keep], face_normals[keep]
    unit = face_normals / size[keep][:, None]
    touching = {}
    for i, f in enumerate(faces):
        for v in f: touching.setdefault(tuple(p[v]), []).append(i)
    for i, f in enumerate(faces):
        for v in f:
            near = [k for k in touching[tuple(p[v])] if unit[k] @ unit[i] > CREASE]
            n = face_normals[near].sum(0); n = np.round(n / np.linalg.norm(n) * 127).astype(int)
            key = (*p[v], *n)
            if key not in seen: seen[key] = len(positions); positions.append(p[v]); normals.append((*n, 0))
            index.append(seen[key])
positions, normals, index = np.array(positions, '<f4'), np.array(normals, 'i1'), np.array(index, '<u2' if len(positions) < 65536 else '<u4')
centre = [(positions[:, k].min() + positions[:, k].max()) / 2 for k in (0, 2)]
positions[:, 0] -= centre[0]; positions[:, 2] -= centre[1]; positions[:, 1] -= positions[:, 1].min()
blob, views = b'', []
for data, target, stride in ((positions, 34962, 0), (normals, 34962, 4), (index, 34963, 0)):
    raw = data.tobytes(); views.append({'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(raw), 'target': target, **({'byteStride': stride} if stride else {})})
    blob += raw + b'\0' * (-len(raw) % 4)
gltf = {'asset': {'version': '2.0', 'generator': 'build_vision_jet.py, Starlight Hangars'}, 'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'],
        'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0, 'name': 'cirrus_sf50'}],
        'meshes': [{'primitives': [{'attributes': {'POSITION': 0, 'NORMAL': 1}, 'indices': 2}]}], 'buffers': [{'byteLength': len(blob)}], 'bufferViews': views,
        'accessors': [{'bufferView': 0, 'componentType': 5126, 'count': len(positions), 'type': 'VEC3', 'min': positions.min(0).tolist(), 'max': positions.max(0).tolist()},
                      {'bufferView': 1, 'componentType': 5120, 'normalized': True, 'count': len(normals), 'type': 'VEC3'},
                      {'bufferView': 2, 'componentType': 5123 if index.dtype.itemsize == 2 else 5125, 'count': len(index), 'type': 'SCALAR'}]}
head = json.dumps(gltf, separators=(',', ':')).encode(); head += b' ' * (-len(head) % 4)
OUT.write_bytes(struct.pack('<4sII', b'glTF', 2, 28 + len(head) + len(blob)) + struct.pack('<I4s', len(head), b'JSON') + head + struct.pack('<I4s', len(blob), b'BIN\0') + blob)
print(OUT.name, OUT.stat().st_size, 'bytes,', len(index) // 3, 'triangles, size', (positions.max(0) - positions.min(0)).round(2), 'nose wheel at', round(3.41 - centre[1], 2))
