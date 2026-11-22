# Leitor mínimo de GLB (malhas com transformações de nós aplicadas), só com numpy.
import json, struct, numpy as np
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

def load(path):
    b = open(path, 'rb').read()
    assert b[:4] == b'glTF'
    jl = struct.unpack('<I', b[12:16])[0]
    g = json.loads(b[20:20 + jl])
    bin0 = b[20 + jl + 8:]
    def acc(i):
        a = g['accessors'][i]; bv = g['bufferViews'][a['bufferView']]
        dt = np.dtype(CT[a['componentType']]); n = NC[a['type']]
        off = bv.get('byteOffset', 0) + a.get('byteOffset', 0); stride = bv.get('byteStride', 0)
        if stride and stride != dt.itemsize * n:
            raw = np.frombuffer(bin0, np.uint8, count=stride * a['count'], offset=off).reshape(a['count'], stride)[:, :dt.itemsize * n]
            return np.frombuffer(raw.tobytes(), dt).reshape(a['count'], n)
        return np.frombuffer(bin0, dt, count=a['count'] * n, offset=off).reshape(a['count'], n)
    def local(nd):
        if 'matrix' in nd: return np.array(nd['matrix'], float).reshape(4, 4).T
        T = np.eye(4); t = nd.get('translation', [0, 0, 0]); q = nd.get('rotation', [0, 0, 0, 1]); s = nd.get('scale', [1, 1, 1])
        x, y, z, w = q
        R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                      [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                      [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
        T[:3, :3] = R * np.array(s); T[:3, 3] = t
        return T
    out = []
    def walk(i, M, path):
        nd = g['nodes'][i]; W = M @ local(nd); name = nd.get('name', '')
        if 'mesh' in nd:
            V = []; F = []; C = []; base = 0
            for p in g['meshes'][nd['mesh']]['primitives']:
                v = acc(p['attributes']['POSITION']).astype(float)
                f = acc(p['indices']).astype(np.int64).reshape(-1, 3) if 'indices' in p else np.arange(len(v)).reshape(-1, 3)
                col = [0.7, 0.7, 0.7]
                if 'material' in p:
                    col = g['materials'][p['material']].get('pbrMetallicRoughness', {}).get('baseColorFactor', [0.7, 0.7, 0.7, 1])[:3]
                V.append(v); F.append(f + base); C.append(np.tile(col, (len(f), 1))); base += len(v)
            V = np.vstack(V); V = (W @ np.c_[V, np.ones(len(V))].T).T[:, :3]
            out.append({'name': name, 'path': path + [name], 'mesh': g['meshes'][nd['mesh']].get('name', ''), 'v': V, 'f': np.vstack(F), 'c': np.vstack(C)})
        for c in nd.get('children', []): walk(c, W, path + [name])
    for r in g['scenes'][g.get('scene', 0)]['nodes']: walk(r, np.eye(4), [])
    return out
