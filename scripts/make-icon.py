# Gera o ícone da Smart Sim Tool (build/icon.png 1024 px e build/icon.ico 16–256 px).
# Cubo isométrico com arestas néon: face esquerda com projeção (test pattern), face direita com pixels LED.
# Uso: npm run icon   (precisa de Python com Pillow)
import math
import os
from PIL import Image, ImageDraw, ImageFilter

S = 1024
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'build')
EDGE = (90, 220, 255, 255)        # néon ciano
EDGE_HI = (200, 255, 255, 255)    # linha central das arestas
PAT = (150, 85, 30, 255)          # linhas do test pattern
LED = [(255, 70, 90, 255), (70, 230, 120, 255), (80, 150, 255, 255)]


def lerp(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(len(a)))


def ilerp(a, b, t):
    return tuple(round(x) for x in lerp(a, b, t))


def vgrad(size, top, bottom):
    g = Image.new('RGBA', size)
    d = ImageDraw.Draw(g)
    for y in range(size[1]):
        d.line([(0, y), (size[0], y)], fill=ilerp(top, bottom, y / (size[1] - 1)))
    return g


def rounded(size, r):
    m = Image.new('L', size, 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, size[0] - 1, size[1] - 1], r, fill=255)
    return m


def faces(c, a):
    cx, cy = c
    top = [(cx, cy - a), (cx + a * .866, cy - a * .5), (cx, cy), (cx - a * .866, cy - a * .5)]
    left = [(cx - a * .866, cy - a * .5), (cx, cy), (cx, cy + a), (cx - a * .866, cy + a * .5)]
    right = [(cx, cy), (cx + a * .866, cy - a * .5), (cx + a * .866, cy + a * .5), (cx, cy + a)]
    return top, left, right


def fill_face(im, q, c0, c1):
    """Pinta a face com um gradiente vertical."""
    m = Image.new('L', (S, S), 0)
    ImageDraw.Draw(m).polygon(q, fill=255)
    ys = [p[1] for p in q]
    y0, y1 = int(min(ys)), int(max(ys))
    g = Image.new('RGBA', (S, S))
    d = ImageDraw.Draw(g)
    for y in range(y0, y1 + 1):
        d.line([(0, y), (S, y)], fill=ilerp(c0, c1, (y - y0) / max(1, y1 - y0)))
    im.paste(g, (0, 0), m)


def at(q, u, v):
    """Ponto da face: u de q0 para q1, v de q0 para q3."""
    return lerp(lerp(q[0], q[1], u), lerp(q[3], q[2], u), v)


def grid(d, q, n, col, w):
    for i in range(1, n):
        t = i / n
        d.line([at(q, t, 0), at(q, t, 1)], fill=col, width=w)
        d.line([at(q, 0, t), at(q, 1, t)], fill=col, width=w)


def target(d, q, col, w, r=.3):
    pts = [at(q, .5 + r * math.cos(k / 48 * 2 * math.pi), .5 + r * math.sin(k / 48 * 2 * math.pi)) for k in range(49)]
    d.line(pts, fill=col, width=w, joint='curve')
    d.line([at(q, .5, .1), at(q, .5, .9)], fill=col, width=w)
    d.line([at(q, .1, .5), at(q, .9, .5)], fill=col, width=w)


img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
img.paste(vgrad((S, S), (14, 18, 36, 255), (4, 6, 14, 255)), (0, 0), rounded((S, S), 210))
top, left, right = faces((512, 500), 300)

# Faces: topo escuro, esquerda projetada (com brilho), direita painel LED.
fill_face(img, right, (10, 14, 26, 255), (10, 14, 26, 255))
fill_face(img, top, (22, 30, 56, 255), (16, 22, 42, 255))
glow = Image.new('RGBA', (S, S))
ImageDraw.Draw(glow).polygon(left, fill=(255, 170, 70, 150))
img.alpha_composite(glow.filter(ImageFilter.GaussianBlur(40)))
fill_face(img, left, (255, 205, 105, 255), (255, 140, 50, 255))
d = ImageDraw.Draw(img)
grid(d, left, 4, PAT, 7)
target(d, left, PAT, 12)

n = 6
led = Image.new('RGBA', (S, S))
ld = ImageDraw.Draw(led)
for i in range(n):
    for j in range(n):
        u0, v0, u1, v1 = (i + .2) / n, (j + .2) / n, (i + .8) / n, (j + .8) / n
        ld.polygon([at(right, u0, v0), at(right, u1, v0), at(right, u1, v1), at(right, u0, v1)], fill=LED[(i + j) % 3])
img.alpha_composite(led.filter(ImageFilter.GaussianBlur(8)))
img.alpha_composite(led)

# Arestas néon: halo desfocado e linha clara por cima.
grid(d, top, 4, EDGE[:3] + (110,), 4)
halo = Image.new('RGBA', (S, S))
hd = ImageDraw.Draw(halo)
for q in (top, left, right):
    hd.polygon(q, outline=EDGE, width=24)
img.alpha_composite(halo.filter(ImageFilter.GaussianBlur(16)))
d = ImageDraw.Draw(img)
for q in (top, left, right):
    d.polygon(q, outline=EDGE_HI, width=8)

os.makedirs(OUT, exist_ok=True)
img.save(os.path.join(OUT, 'icon.png'))
img.resize((256, 256), Image.LANCZOS).save(os.path.join(OUT, 'icon.ico'),
                                           sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])
print('build/icon.png e build/icon.ico gerados')
