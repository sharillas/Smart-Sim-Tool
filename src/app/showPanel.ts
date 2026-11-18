// Painel do show (Bloco D): transporte, timeline de clips (arrastar, aparar), propriedades, ambiente e gravação.
import type { SurfaceItem } from '../core/model';
import { AMBIENT_LABEL, Ambient, Clip, ClipFit, ClipKind, MAX_SHOW, ShowCfg, newClip, showLength, showOf } from '../core/show';
import { AppCtx, h, labelled, n } from './dom';
import { ShowPlayer, loadImageMedia } from './show';
import { videoMime } from './ledOutput';
import type { Viewport } from './viewport';

export interface ShowPanelHost extends AppCtx {
  view: Viewport;
  /** Põe a vista no modo Luz com o conteúdo do show (true) ou volta ao test pattern (false). */
  showMode(on: boolean): void;
  fileName(): string;
}

const fmtT = (t: number) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

export function createShowPanel(root: HTMLElement, ctx: ShowPanelHost) {
  let sel: string | null = null;
  const player = new ShowPlayer(ctx.project, (t, playing) => onTime(t, playing));
  ctx.view.setMediaSource(player);

  const show = (): ShowCfg => {
    const p = ctx.project();
    if (!p.show || !Array.isArray(p.show.clips)) p.show = showOf(p.show);
    return p.show as ShowCfg;
  };
  const surfaces = () => ctx.project().items.filter((i): i is SurfaceItem => i.type === 'surface');
  const edit = (f: () => void, rebuild = true) => { ctx.commit(); f(); player.dirty = true; ctx.changed(); if (rebuild) render(); };

  // ── Transporte ──
  const playBtn = h('button', { class: 'primary', title: 'Tocar / pausa (espaço com o painel aberto)', onclick: () => (player.playing ? player.pause() : player.play()) }, '▶');
  const timeTxt = h('span', { class: 'stime' }, '0:00.0');
  const scrub = h('input', { type: 'range', min: 0, max: 1000, step: 1, value: 0 });
  scrub.addEventListener('input', () => player.seek((+scrub.value / 1000) * showLength(show())));
  const loopChk = h('input', { type: 'checkbox' });
  loopChk.addEventListener('change', () => edit(() => { show().loop = loopChk.checked; }, false));
  const ambSel = h('select', { title: 'Luz ambiente na sala: lava o contraste da projeção' }, ...(['night', 'dusk', 'day', 'project'] as Ambient[]).map((a) => h('option', { value: a }, AMBIENT_LABEL[a])));
  ambSel.addEventListener('change', () => edit(() => { show().ambient = ambSel.value as Ambient; }, false));
  const file = h('input', { type: 'file', accept: 'image/*,video/*', multiple: true, hidden: true });
  const relink = h('input', { type: 'file', accept: 'video/*', hidden: true });
  let relinkId = '';
  const missing = h('div', { class: 'smissing' });
  const tracks = h('div', { class: 'stracks' });
  const props = h('div', { class: 'sprops' });
  const head = h('div', { class: 'shead' },
    playBtn,
    h('button', { title: 'Parar e voltar ao início', onclick: () => player.stop() }, '■'),
    timeTxt, scrub,
    h('label', { class: 'check' }, loopChk, 'Repetir'),
    labelled('Ambiente', ambSel),
    h('span', { class: 'spacer' }),
    h('button', { title: 'Imagens (ficam guardadas no projeto) ou vídeos (MP4/WebM; só o nome fica guardado)', onclick: () => file.click() }, '+ Imagem / vídeo…'),
    h('button', { title: 'Conteúdo animado de demonstração', onclick: () => addClip('demo') }, '+ Demo'),
    h('button', { onclick: () => addClip('color') }, '+ Cor'),
    h('button', { title: 'Gravar a vista 3D com o show em vídeo', onclick: () => openRecord() }, '● Gravar vídeo…'),
    h('button', { class: 'mini', title: 'Fechar o painel', onclick: () => close() }, '×'),
    file, relink);
  root.append(head, missing, h('div', { class: 'sbody' }, tracks, props));

  file.addEventListener('change', async () => {
    const files = Array.from(file.files ?? []);
    file.value = '';
    for (const f of files) {
      const id = `m-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      try {
        if (f.type.startsWith('image/')) {
          const m = await loadImageMedia(f, id);
          edit(() => { show().media.push(m); show().clips.push(newClip('image', { name: f.name, media: id, start: endOf() })); });
        } else {
          const meta = await player.attachVideo(id, f);
          edit(() => { show().media.push({ id, name: f.name, kind: 'video', w: meta.w, h: meta.h, dur: meta.dur });
            show().clips.push(newClip('video', { name: f.name, media: id, start: endOf(), dur: meta.dur > 0 ? Math.min(MAX_SHOW, Math.round(meta.dur * 10) / 10) : 10 })); });
        }
      } catch (e) { ctx.toast(`${f.name}: ${(e as Error).message}`, true); }
    }
  });
  relink.addEventListener('change', async () => {
    const f = relink.files?.[0];
    relink.value = '';
    if (!f || !relinkId) return;
    try { await player.attachVideo(relinkId, f); render(); } catch (e) { ctx.toast((e as Error).message, true); }
  });

  const endOf = () => (show().clips.length ? showLength(show()) : 0);
  function addClip(kind: ClipKind): void {
    const c = newClip(kind, { start: endOf() });
    edit(() => { show().clips.push(c); });
    sel = c.id; render();
  }

  // ── Timeline ──
  function renderTracks(): void {
    const sh = show(), L = Math.max(showLength(sh), 5);
    tracks.replaceChildren();
    const ruler = h('div', { class: 'sruler' });
    // Marcas com pelo menos ~56 px entre si.
    const px = Math.max(120, tracks.clientWidth - 16);
    const step = [1, 2, 5, 10, 15, 30, 60, 120, 300].find((k) => (k / L) * px >= 56) ?? 600;
    for (let t = 0; t <= L && t / step < 400; t += step) ruler.append(h('span', { style: `left:${(t / L) * 100}%` }, fmtT(t).replace(/\.0$/, '')));
    ruler.addEventListener('pointerdown', (e) => { const r = ruler.getBoundingClientRect(); player.seek(((e.clientX - r.left) / r.width) * L); });
    tracks.append(ruler);
    // A última da lista fica por cima: mostra-se no topo.
    [...sh.clips].reverse().forEach((c) => {
      const row = h('div', { class: 'srow' });
      const bar = h('div', { class: `sbar k-${c.kind}${c.id === sel ? ' sel' : ''}`, style: `left:${(c.start / L) * 100}%;width:${(c.dur / L) * 100}%`, title: `${c.name}: ${n(c.start, 1)}–${n(c.start + c.dur, 1)} s` },
        h('i', { class: 'edge l' }), h('span', {}, c.name), h('i', { class: 'edge r' }));
      if (c.kind === 'color') bar.style.background = c.color ?? '';
      bar.addEventListener('pointerdown', (e) => dragBar(e, c, row, L));
      row.append(bar);
      tracks.append(row);
    });
    if (!sh.clips.length) tracks.append(h('p', { class: 'note' }, 'Sem clips. Junta imagens, vídeos, uma demo ou uma cor; aparecem nas superfícies através dos projetores, com o blend e o brilho reais.'));
    tracks.append(h('div', { class: 'splay', style: `left:${(player.t / L) * 100}%` }));
  }

  function dragBar(e: PointerEvent, c: Clip, row: HTMLElement, L: number): void {
    e.preventDefault();
    sel = c.id;
    const mode = (e.target as HTMLElement).classList.contains('l') ? 'l' : (e.target as HTMLElement).classList.contains('r') ? 'r' : 'm';
    const w = row.getBoundingClientRect().width, x0 = e.clientX;
    const o = { start: c.start, dur: c.dur, in: c.in };
    let moved = false;
    const snap = (t: number) => Math.round(t * 10) / 10;
    const move = (ev: PointerEvent) => {
      const dt = ((ev.clientX - x0) / w) * L;
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      if (!moved) { ctx.commit(); moved = true; }
      if (mode === 'm') c.start = Math.max(0, snap(o.start + dt));
      else if (mode === 'r') c.dur = Math.max(0.2, snap(o.dur + dt));
      else {
        // Aparar o início: o vídeo avança no ficheiro.
        const d = Math.min(o.dur - 0.2, Math.max(-o.start, dt));
        c.start = snap(o.start + d); c.dur = snap(o.dur - d); c.in = Math.max(0, snap(o.in + d * c.speed));
      }
      player.dirty = true;
      renderTracks();
    };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); if (moved) ctx.changed(); render(); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  // ── Propriedades do clip ──
  function renderProps(): void {
    props.replaceChildren();
    const sh = show(), c = sh.clips.find((x) => x.id === sel);
    if (!c) { props.append(h('p', { class: 'note' }, 'Clica num clip para o editar. Arrasta para mover; puxa as pontas para aparar.')); return; }
    const num = (label: string, get: () => number, set: (v: number) => void, step = 0.1, min = -1e9, max = 1e9) => {
      const el = h('input', { type: 'number', step, value: Math.round(get() * 1000) / 1000 });
      el.addEventListener('change', () => { const v = parseFloat(el.value); if (Number.isFinite(v)) edit(() => set(Math.min(max, Math.max(min, v)))); });
      return labelled(label, el);
    };
    const pick = (label: string, opts: [string, string][], get: () => string, set: (v: string) => void) => {
      const el = h('select', {}, ...opts.map(([v, t]) => h('option', { value: v }, t)));
      el.value = get();
      el.addEventListener('change', () => edit(() => set(el.value)));
      return labelled(label, el);
    };
    const name = h('input', { type: 'text', value: c.name });
    name.addEventListener('change', () => edit(() => { c.name = name.value; }));
    const i = sh.clips.indexOf(c);
    const m = sh.media.find((x) => x.id === c.media);
    props.append(h('div', { class: 'grid3' },
      labelled('Nome', name),
      pick('Superfície', [['', 'Todas'], ...surfaces().map((s) => [s.id, s.name] as [string, string])], () => c.target, (v) => { c.target = v; }),
      pick('Encaixe', [['fill', 'Encher (corta)'], ['fit', 'Caber (barras)'], ['stretch', 'Esticar']], () => c.fit, (v) => { c.fit = v as ClipFit; }),
      num('Início (s)', () => c.start, (v) => { c.start = v; }, 0.1, 0),
      num('Duração (s)', () => c.dur, (v) => { c.dur = v; }, 0.1, 0.2),
      c.kind === 'video' ? num('Corte inicial (s)', () => c.in, (v) => { c.in = v; }, 0.1, 0) : null,
      num('Escala', () => c.scale, (v) => { c.scale = v; }, 0.05, 0.05, 20),
      num('Rotação (°)', () => c.rot, (v) => { c.rot = v; }, 1),
      num('Opacidade (%)', () => c.opacity * 100, (v) => { c.opacity = v / 100; }, 5, 0, 100),
      num('Desvio X (%)', () => c.x * 100, (v) => { c.x = v / 100; }, 1),
      num('Desvio Y (%)', () => c.y * 100, (v) => { c.y = v / 100; }, 1),
      c.kind === 'video' || c.kind === 'demo' ? num('Velocidade', () => c.speed, (v) => { c.speed = v; }, 0.05, 0.25, 4) : null,
      num('Fade in (s)', () => c.fadeIn, (v) => { c.fadeIn = v; }, 0.1, 0),
      num('Fade out (s)', () => c.fadeOut, (v) => { c.fadeOut = v; }, 0.1, 0),
      c.kind === 'color' ? (() => { const el = h('input', { type: 'color', value: c.color ?? '#ffffff' }); el.addEventListener('change', () => edit(() => { c.color = el.value; })); return labelled('Cor', el); })() : null,
      c.kind === 'video' ? h('label', { class: 'check' }, (() => { const el = h('input', { type: 'checkbox' }); el.checked = c.loop; el.addEventListener('change', () => edit(() => { c.loop = el.checked; })); return el; })(), 'Repetir o vídeo') : null),
      m ? h('small', { class: 'note' }, `${m.kind === 'video' ? 'Vídeo' : 'Imagem'} ${m.w}×${m.h}${m.dur ? `, ${n(m.dur, 1)} s` : ''} — ${m.name}`) : '',
      h('div', { class: 'actions wrap' },
        h('button', { title: 'Camada acima', disabled: i === sh.clips.length - 1, onclick: () => edit(() => { sh.clips.splice(i, 1); sh.clips.splice(i + 1, 0, c); }) }, '↑ Para cima'),
        h('button', { title: 'Camada abaixo', disabled: i === 0, onclick: () => edit(() => { sh.clips.splice(i, 1); sh.clips.splice(i - 1, 0, c); }) }, '↓ Para baixo'),
        h('button', { onclick: () => { const d = { ...structuredClone(c), id: newClip(c.kind).id, start: c.start + c.dur }; edit(() => sh.clips.push(d)); sel = d.id; render(); } }, 'Duplicar'),
        h('button', { class: 'danger', onclick: () => edit(() => {
          sh.clips.splice(i, 1);
          // Ficheiros que deixam de ser usados saem do projeto.
          sh.media = sh.media.filter((x) => sh.clips.some((k) => k.media === x.id));
          sel = null;
        }) }, 'Apagar')));
  }

  function renderMissing(): void {
    const miss = player.missing();
    missing.replaceChildren(...miss.map((m) => h('div', { class: 'warning' }, `O vídeo «${m.name}» não fica guardado no projeto: `,
      h('button', { onclick: () => { relinkId = m.id; relink.click(); } }, 'Escolher o ficheiro…'))));
  }

  function render(): void {
    const sh = show();
    loopChk.checked = sh.loop;
    ambSel.value = sh.ambient;
    renderMissing();
    renderTracks();
    renderProps();
  }

  let lastUi = 0;
  function onTime(t: number, playing: boolean): void {
    playBtn.textContent = playing ? '❚❚' : '▶';
    const now = performance.now();
    if (playing && now - lastUi < 100) return;
    lastUi = now;
    const L = showLength(show());
    timeTxt.textContent = `${fmtT(t)} / ${fmtT(L)}`;
    if (document.activeElement !== scrub) scrub.value = String(Math.round((t / L) * 1000));
    const ph = tracks.querySelector<HTMLElement>('.splay');
    if (ph) ph.style.left = `${(t / Math.max(L, 5)) * 100}%`;
  }

  function open(): void {
    root.hidden = false;
    ctx.showMode(true);
    if (!show().clips.length) { const c = newClip('demo', { dur: 12 }); show().clips.push(c); sel = c.id; ctx.changed(); }
    render();
    onTime(player.t, player.playing);
  }
  function close(): void { player.pause(); root.hidden = true; ctx.showMode(false); }

  // ── Gravar vídeo ──
  function openRecord(): void {
    const mime = videoMime();
    if (!mime) return ctx.toast('Este browser não grava vídeo.', true);
    const back = h('div', { class: 'modal-back' });
    const shut = () => back.remove();
    const res = h('select', {}, ...[['1280x720', 'HD 1280×720'], ['1920x1080', 'Full HD 1920×1080'], ['2560x1440', '2560×1440'], ['3840x2160', '4K 3840×2160']].map(([v, t]) => h('option', { value: v }, t)));
    res.value = '1920x1080';
    const fps = h('select', {}, ...['25', '30', '60'].map((v) => h('option', { value: v }, `${v} fps`)));
    fps.value = '30';
    const secs = h('input', { type: 'number', min: 1, max: 600, step: 1, value: Math.ceil(showLength(show())) });
    const cam = h('select', {}, h('option', { value: 'free' }, 'Câmara atual (podes mexer durante a gravação)'), h('option', { value: 'orbit' }, 'Órbita automática à volta do palco'));
    const deg = h('input', { type: 'number', min: -720, max: 720, step: 15, value: 90 });
    const q = h('select', {}, h('option', { value: '8' }, 'Normal (8 Mb/s)'), h('option', { value: '20' }, 'Alta (20 Mb/s)'), h('option', { value: '40' }, 'Máxima (40 Mb/s)'));
    q.value = '20';
    const cap = h('input', { type: 'text', value: ctx.project().meta.name });
    const fromStart = h('input', { type: 'checkbox' });
    fromStart.checked = true;
    const bar = h('progress', { max: 1, value: 0, style: 'width:100%' });
    bar.hidden = true;
    let cancel = false;
    const go = h('button', { class: 'primary', onclick: async () => {
      go.disabled = true; bar.hidden = false; cancel = false;
      const [W, H] = res.value.split('x').map(Number);
      try {
        const out = await record({ W, H, fps: +fps.value, secs: Math.max(1, +secs.value), orbit: cam.value === 'orbit' ? +deg.value : 0, mbps: +q.value, caption: cap.value, fromStart: fromStart.checked },
          (f) => { bar.value = f; }, () => cancel);
        ctx.download(`${ctx.fileName()}_simulacao.${out.ext}`, out.data, out.data.type);
        ctx.toast(`Vídeo gravado (${out.ext.toUpperCase()}, ${W}×${H}).`);
        shut();
      } catch (e) { ctx.toast((e as Error).message, true); go.disabled = false; bar.hidden = true; }
    } }, 'Gravar');
    back.append(h('div', { class: 'modal' }, h('h2', {}, 'Gravar a simulação em vídeo'),
      h('div', { class: 'body' },
        h('div', { class: 'grid2' }, labelled('Resolução', res), labelled('Imagens por segundo', fps), labelled('Duração (s)', secs), labelled('Qualidade', q),
          labelled('Câmara', cam), labelled('Órbita (graus no total)', deg), labelled('Legenda (vazio = sem)', cap)),
        h('label', { class: 'check' }, fromStart, 'Começar do início da timeline'),
        h('p', { class: 'note' }, `Grava em tempo real a vista 3D no modo Luz com o show (${mime.startsWith('video/mp4') ? 'MP4 H.264' : 'WebM'}). Durante a gravação o 3D no ecrã pode aparecer esticado.`),
        bar),
      h('div', { class: 'foot' }, go, h('span', { class: 'spacer' }), h('button', { onclick: () => { cancel = true; shut(); } }, 'Cancelar'))));
    document.body.append(back);
  }

  async function record(o: { W: number; H: number; fps: number; secs: number; orbit: number; mbps: number; caption: string; fromStart: boolean },
    onProgress: (f: number) => void, cancelled: () => boolean): Promise<{ data: Blob; ext: string }> {
    const mime = videoMime()!;
    const W = o.W - (o.W % 2), H = o.H - (o.H % 2);
    const out = document.createElement('canvas');
    out.width = W; out.height = H;
    const g = out.getContext('2d')!;
    const capture = ctx.view.beginCapture(W, H);
    const draw = () => {
      g.drawImage(capture.canvas, 0, 0, W, H);
      if (o.caption.trim()) {
        const fs = Math.round(H * 0.035);
        g.font = `600 ${fs}px system-ui, sans-serif`;
        const tw = g.measureText(o.caption).width;
        g.fillStyle = 'rgba(0,0,0,0.55)';
        g.fillRect(fs * 0.8, H - fs * 2.6, tw + fs * 1.2, fs * 1.8);
        g.fillStyle = '#fff';
        g.textBaseline = 'middle';
        g.fillText(o.caption, fs * 1.4, H - fs * 1.7);
      }
    };
    const rec = new MediaRecorder(out.captureStream(o.fps), { mimeType: mime, videoBitsPerSecond: o.mbps * 1_000_000 });
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const done = new Promise<void>((ok) => (rec.onstop = () => ok()));
    try {
      if (o.fromStart) player.seek(0);
      player.play();
      ctx.view.afterRender = draw;
      rec.start(500);
      const t0 = performance.now();
      let last = t0;
      await new Promise<void>((ok) => {
        const tick = () => {
          const now = performance.now();
          if (o.orbit) ctx.view.orbitBy((o.orbit * (now - last)) / (o.secs * 1000));
          last = now;
          const f = (now - t0) / (o.secs * 1000);
          onProgress(Math.min(1, f));
          if (f >= 1 || cancelled()) return ok();
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    } finally {
      ctx.view.afterRender = null;
      if (rec.state !== 'inactive') rec.stop();
      capture.end();
      player.pause();
    }
    await done;
    if (cancelled()) throw new Error('Gravação cancelada.');
    return { data: new Blob(chunks, { type: mime }), ext: mime.startsWith('video/mp4') ? 'mp4' : 'webm' };
  }

  return {
    player, open, close, render,
    get isOpen() { return !root.hidden; },
    /** Projeto novo/aberto: para o show e redesenha. */
    reset(): void { player.stop(); sel = null; if (!root.hidden) render(); },
    toggle(): void { if (player.playing) player.pause(); else player.play(); },
  };
}
