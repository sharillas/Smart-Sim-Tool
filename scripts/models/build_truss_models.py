# Gera src/app/trussModels.json a partir dos GLB convertidos dos .skp de referencias/truss
# (ver .tools/blender/convert.py). Cada peça fica no referencial da app: nó na origem, portas como em core/trussparts.ts.
# Uso: python3 build_truss_models.py <pasta dos .glb> <saida.json>
import sys, json, base64, itertools, numpy as np
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import glb

H, REACH = 0.1435, 0.3565          # meia secção e distância do nó à porta (X30V: 287 mm por fora, canto de 0,5 m)
X, Y, Z = np.eye(3)
CORNERS = {                          # peça da app ← nome no SketchUp, portas no referencial da app
    'c003-30v': ('C-X30V-CANTO', [X, Z]),
    'c012-30v': ('C-X30V-CANTO PILAR2', [X, Z, -Y]),
    'c017-30v': ('C-X30V-T', [X, -X, Z]),
    'c016-30v': ('C-X30V-CRUZETA', [X, -X, Z, -Z]),
    'c020-30v': ('C-X30V-T PILAR', [X, -X, Z, -Y]),
}
BASES = {'base-30v': 'C-BASE-30V', 'base70-30v': 'C-BASE-70CM_A', 'base100-30v': 'C-BASE-100CM_A.004'}

def rotations():
    out = []
    for perm in itertools.permutations(range(3)):
        for signs in itertools.product([1, -1], repeat=3):
            R = np.zeros((3, 3))
            for i, (p, s) in enumerate(zip(perm, signs)): R[i, p] = s
            if np.linalg.det(R) > 0: out.append(R)
    return out

def find_node(v):
    """Centro do nó e direções dos braços: a hipótese em que todos os vértices cabem no cubo do nó ou num braço."""
    mn, mx = v.min(0), v.max(0); ext = mx - mn; cands = []
    for a in range(3):
        if ext[a] < 0.33: cands.append([(mn[a] + mx[a]) / 2])
        elif ext[a] > 0.6: cands.append([(mn[a] + mx[a]) / 2])
        else: cands.append([mn[a] + H, mx[a] - H])
    best = None
    for c in itertools.product(*cands):
        p = v - np.array(c); tol = 0.006
        inside = np.all(np.abs(p) <= H + tol, axis=1); arms = []
        for a in range(3):
            for s in (1, -1):
                o = [b for b in range(3) if b != a]
                m = (s * p[:, a] > H + tol) & (s * p[:, a] <= REACH + 0.01) & np.all(np.abs(p[:, o]) <= H + tol, axis=1)
                if m.sum() > 20: arms.append(s * np.eye(3)[a]); inside |= m
        bad = int((~inside).sum())
        if best is None or bad < best[0]: best = (bad, np.array(c), arms)
    return best

def weld(v, f, tol=1e-4):
    key = np.round(v / tol).astype(np.int64)
    _, idx, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    f2 = inv.reshape(-1)[f]
    f2 = f2[(f2[:, 0] != f2[:, 1]) & (f2[:, 1] != f2[:, 2]) & (f2[:, 0] != f2[:, 2])]
    return v[idx], f2

def pack(v, f, flat=False):
    v, f = weld(v, f)
    mn, mx = v.min(0), v.max(0); span = np.maximum(mx - mn, 1e-9)
    q = np.round((v - mn) / span * 65535).astype('<u2')
    it = '<u2' if len(v) < 65536 else '<u4'
    return {'min': [round(float(x), 5) for x in mn], 'span': [round(float(x), 5) for x in span], 'verts': int(len(v)), 'tris': int(len(f)),
            'p': base64.b64encode(q.tobytes()).decode(), 'i': base64.b64encode(f.astype(it).tobytes()).decode(), 'i32': it == '<u4', 'flat': flat}

def main(src, out):
    meshes = {m['name']: m for m in glb.load(src + '/TRUSS_X30V.glb')}
    R24 = rotations(); res = {}; report = []
    for part, (name, ports) in CORNERS.items():
        m = meshes[name]; bad, c, arms = find_node(m['v'])
        ok = None
        for R in R24:
            ra = [R @ a for a in arms]
            if len(ra) == len(ports) and all(any(np.allclose(x, p) for x in ra) for p in ports): ok = R; break
        assert ok is not None and bad == 0, (part, bad, arms)
        v = (m['v'] - c) @ ok.T
        res[part] = pack(v, m['f'])
        report.append((part, name, res[part]['verts'], res[part]['tris'], np.round(v.min(0), 3).tolist(), np.round(v.max(0), 3).tolist()))
    for part, name in BASES.items():
        m = meshes[name]; v = m['v'].copy(); mn, mx = v.min(0), v.max(0)
        v -= np.array([(mn[0] + mx[0]) / 2, mn[1], (mn[2] + mx[2]) / 2])
        res[part] = pack(v, m['f'], flat=True)
        report.append((part, name, res[part]['verts'], res[part]['tris'], np.round(v.min(0), 3).tolist(), np.round(v.max(0), 3).tolist()))
    json.dump({'source': 'referencias/truss/TRUSS X30V.skp (blocos Prolyte), convertido com Blender + SketchUp Importer', 'parts': res}, open(out, 'w'), separators=(',', ':'))
    for r in report: print(*r)
    print('bytes', len(open(out).read()))

main(sys.argv[1], sys.argv[2])
