// Show Live: maqueta do LED Project com um vídeo ou imagem a correr, para mostrar ao cliente num HTML autónomo.
import type { Catalog } from './db';
import type { Project } from './model';
import { CabinetDef, cabinetList, ledProjectOf } from './ledproject';
import { layoutCanvas } from './ledprojectcanvas';

export interface LiveScreen { name: string; x: number; y: number; w: number; h: number; polys: [number, number][][] }
export interface LiveModel { w: number; h: number; screens: LiveScreen[] }
export interface LiveMedia { kind: 'video' | 'image'; dataUrl: string }

/** O canvas do LED Project em píxeis, só com os ecrãs que têm peças: cada peça é um polígono em px relativo ao ecrã. */
export function liveModel(project: Project, cat: Catalog, pieces?: CabinetDef[]): LiveModel {
  const lp = ledProjectOf(project), cabs = cabinetList(project, cat, pieces);
  const lay = layoutCanvas(lp.screens, cabs, lp.canvas.gap);
  const screens: LiveScreen[] = [];
  lay.screens.forEach((l, i) => {
    if (!l.pieces.length) return;
    screens.push({ name: lp.screens[i].name, x: l.x, y: l.y, w: l.w, h: l.h, polys: l.pieces.map((p) => p.poly.map(([x, y]): [number, number] => [x, y])) });
  });
  return { w: lay.w, h: lay.h, screens };
}

/**
 * Desenho de um fotograma (JavaScript puro, sem dependências): é o mesmo código na pré-visualização da app e no HTML do cliente.
 * `media.el` é um <video> ou <img>; `media.w`/`media.h` o tamanho dele. O conteúdo cobre o canvas todo (como num media server).
 */
export const LIVE_RUNTIME = `
function liveDraw(g, m, media, t) {
  g.fillStyle = '#05070a'; g.fillRect(0, 0, m.w, m.h);
  var k = media && media.el ? Math.max(m.w / media.w, m.h / media.h) : 1;
  for (var si = 0; si < m.screens.length; si++) {
    var s = m.screens[si];
    g.save();
    g.beginPath();
    for (var pi = 0; pi < s.polys.length; pi++) {
      var p = s.polys[pi];
      for (var i = 0; i < p.length; i++) { if (i) g.lineTo(s.x + p[i][0], s.y + p[i][1]); else g.moveTo(s.x + p[i][0], s.y + p[i][1]); }
      g.closePath();
    }
    g.clip();
    var drawn = false;
    if (media && media.el) {
      try { g.drawImage(media.el, (m.w - media.w * k) / 2, (m.h - media.h * k) / 2, media.w * k, media.h * k); drawn = true; } catch (e) { drawn = false; }
    }
    if (!drawn) {
      var gr = g.createLinearGradient(s.x, s.y, s.x + s.w, s.y + s.h);
      gr.addColorStop(0, '#1c3b6b'); gr.addColorStop(1, '#6b1c4a');
      g.fillStyle = gr; g.fillRect(s.x, s.y, s.w, s.h);
      g.fillStyle = '#fff'; g.font = 'bold ' + Math.max(12, Math.round(s.h / 8)) + 'px sans-serif';
      g.textAlign = 'center'; g.fillText(s.name, s.x + s.w / 2, s.y + s.h / 2);
    }
    g.restore();
    g.lineWidth = 1; g.strokeStyle = 'rgba(0,0,0,0.55)';
    for (var qi = 0; qi < s.polys.length; qi++) {
      var q = s.polys[qi];
      g.beginPath();
      for (var j = 0; j < q.length; j++) { if (j) g.lineTo(s.x + q[j][0], s.y + q[j][1]); else g.moveTo(s.x + q[j][0], s.y + q[j][1]); }
      g.closePath(); g.stroke();
    }
  }
}`;

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
/** JSON seguro dentro de um <script>: «<» passa a <. */
const jsonInScript = (v: unknown): string => JSON.stringify(v).replace(/</g, '\\u003c');

/** Página HTML única e autónoma (sem pedidos à rede): a maqueta do LED com o média embebido, a repetir, em ecrã inteiro com duplo clique. */
export function liveHtml(model: LiveModel, media: LiveMedia | null, title: string): string {
  return `<!DOCTYPE html>
<html lang="pt"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>html,body{margin:0;height:100%;background:#05070a;color:#cfd6df;font:14px system-ui,sans-serif}
#wrap{display:flex;flex-direction:column;height:100%}canvas{flex:1;min-height:0;width:100%;object-fit:contain;background:#05070a}
#bar{display:flex;gap:12px;align-items:center;padding:6px 12px;background:#0d1117}#bar b{flex:1}button{background:#1b2430;color:#fff;border:1px solid #33425a;border-radius:4px;padding:4px 10px;cursor:pointer}</style></head>
<body><div id="wrap"><div id="bar"><b>${esc(title)}</b><button id="pp">Pausa</button><button id="fs">Ecrã inteiro</button></div><canvas id="c" width="${Math.max(1, model.w)}" height="${Math.max(1, model.h)}"></canvas></div>
<script type="application/json" id="live-model">${jsonInScript(model)}</script>
<script type="application/json" id="live-media">${jsonInScript(media)}</script>
<script>${LIVE_RUNTIME}
(function(){
  var m = JSON.parse(document.getElementById('live-model').textContent), md = JSON.parse(document.getElementById('live-media').textContent);
  var c = document.getElementById('c'), g = c.getContext('2d'), media = null, paused = false, el = null;
  if (md) {
    if (md.kind === 'video') { el = document.createElement('video'); el.muted = true; el.loop = true; el.playsInline = true; el.src = md.dataUrl; el.play().catch(function(){}); }
    else { el = new Image(); el.src = md.dataUrl; }
  }
  function size() { return el ? { el: el, w: el.videoWidth || el.naturalWidth || 1, h: el.videoHeight || el.naturalHeight || 1 } : null; }
  function frame(t) { liveDraw(g, m, size(), t / 1000); requestAnimationFrame(frame); }
  requestAnimationFrame(frame);
  document.getElementById('pp').onclick = function(){ paused = !paused; if (el && el.pause) { paused ? el.pause() : el.play(); } this.textContent = paused ? 'Continuar' : 'Pausa'; };
  document.getElementById('fs').onclick = c.ondblclick = function(){ (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(function(){}); };
})();
</script></body></html>
`;
}
