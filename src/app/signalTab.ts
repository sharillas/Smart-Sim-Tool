// Separador «Sinal»: timings, carga por cabo e EDID para uma resolução à escolha.
import { Chroma, edid, edidHex, edidIssues, linkFit, videoTiming } from '../core/videosignal';
import { AppCtx, Tab, h, labelled, n, pick } from './dom';

const PRESETS: [string, string][] = [
  ['1920x1080', '1920 × 1080 (Full HD)'], ['3840x2160', '3840 × 2160 (UHD 4K)'], ['4096x2160', '4096 × 2160 (DCI 4K)'], ['1280x720', '1280 × 720 (HD)'], ['custom', 'Outra resolução…'],
];

export function createSignalTab(host: HTMLElement, ctx: AppCtx): Tab {
  let preset = '3840x2160', w = 3840, hh = 2160, fps = 60, depth: 8 | 10 | 12 = 8, chroma: Chroma = '444', name = 'SMART SIM';
  let built = false;
  let side: HTMLElement, main: HTMLElement;

  const numIn = (value: number, set: (v: number) => void, step = 1): HTMLElement => {
    const i = h('input', { type: 'number', value: String(value), step: String(step), min: '1' }) as HTMLInputElement;
    i.onchange = () => { const v = +i.value; if (v > 0) { set(v); draw(); } };
    return i;
  };

  function build(): void {
    host.replaceChildren(side = h('aside', { class: 'sg-side' }), main = h('div', { class: 'sg-main' }));
    built = true;
  }

  function draw(): void {
    const t = videoTiming(w, hh, fps);
    const fit = linkFit(t, depth, chroma);
    const row = (k: string, v: string): HTMLElement => h('div', { class: 'pw-row' }, h('span', {}, k), h('b', {}, v));
    side.replaceChildren(
      h('h3', {}, 'Sinal'),
      labelled('Formato', pick(PRESETS, preset, (v) => { preset = v; if (v !== 'custom') { const [a, b] = v.split('x'); w = +a; hh = +b; } draw(); })),
      ...(preset === 'custom' ? [labelled('Largura (px)', numIn(w, (v) => { w = Math.round(v); })), labelled('Altura (px)', numIn(hh, (v) => { hh = Math.round(v); }))] : []),
      labelled('Frame rate (Hz)', pick(['24', '25', '30', '50', '60', '120'].map((x): [string, string] => [x, x]), String(fps), (v) => { fps = +v; draw(); })),
      labelled('Cor', pick([['8', '8 bit'], ['10', '10 bit'], ['12', '12 bit']], String(depth), (v) => { depth = +v as 8 | 10 | 12; draw(); })),
      labelled('Subamostragem', pick([['444', 'RGB / 4:4:4'], ['422', 'YCbCr 4:2:2'], ['420', 'YCbCr 4:2:0']], chroma, (v) => { chroma = v as Chroma; draw(); })),
      h('h3', {}, 'EDID'),
      labelled('Nome do monitor (até 13)', (() => { const i = h('input', { type: 'text', value: name, maxlength: '13' }) as HTMLInputElement; i.onchange = () => { name = i.value; }; return i; })()),
      h('div', { class: 'actions wrap' },
        h('button', { disabled: edidIssues(t).length > 0, onclick: () => ctx.download(`edid_${w}x${hh}_${fps}.bin`, edid(t, { name }) as unknown as BlobPart, 'application/octet-stream') }, 'EDID .bin'),
        h('button', { disabled: edidIssues(t).length > 0, onclick: () => ctx.download(`edid_${w}x${hh}_${fps}.txt`, edidHex(edid(t, { name })), 'text/plain') }, 'EDID .txt')),
      ...edidIssues(t).map((m) => h('p', { class: 'note lp-warn' }, `⚠ Sem EDID: ${m}. Precisa de uma extensão CTA-861 / DisplayID, que esta ferramenta não gera.`)),
      h('p', { class: 'note' }, 'Um EDID de 128 bytes (v1.3) com este timing como preferido. Máx. 655 MHz de clock num descritor.'));
    main.replaceChildren(
      h('h3', {}, `${w} × ${hh} @ ${fps} Hz`),
      h('div', { class: 'sg-box' },
        row('Origem do timing', t.kind === 'cta' ? 'CTA-861' : 'CVT com blanking reduzido'),
        row('Total (px)', `${t.htotal} × ${t.vtotal}`),
        row('Clock de píxel', `${n(t.pixelClockMHz, 2)} MHz`),
        row('Horizontal (fp / sync / bp)', `${t.hfp} / ${t.hsync} / ${t.hbp}`),
        row('Vertical (fp / sync / bp)', `${t.vfp} / ${t.vsync} / ${t.vbp}`),
        row('Frequência de linha', `${n((t.pixelClockMHz * 1000) / t.htotal, 2)} kHz`)),
      h('h3', {}, 'Cabos'),
      h('div', { class: 'sg-box' }, ...fit.map((f) => h('div', { class: `sg-link ${f.ok ? 'ok' : 'no'}` },
        h('span', {}, f.link.label), h('b', {}, `${f.ok ? 'cabe' : 'não cabe'} · ${Math.round(f.usage * 100)} %`), h('em', {}, f.note)))),
      ...(t.pixelClockMHz > 655.35 ? [h('p', { class: 'note lp-warn' }, '⚠ O clock excede o máximo de um descritor de EDID (655,35 MHz): o EDID gerado fica truncado.')] : []));
  }

  return {
    render() {
      if (!built) build();
      draw();
    },
  };
}
