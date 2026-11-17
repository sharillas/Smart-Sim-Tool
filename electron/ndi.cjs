// Envio NDI (processo principal): cria fontes NDI na rede com o runtime NDI já instalado no PC
// (NDI Tools ou NDI Runtime — Processing.NDI.Lib.x64.dll), carregado por FFI com o koffi.
// O Smart Sim Tool não inclui nem redistribui o runtime: se não existir, diz onde o obter.
const path = require('node:path');
const fs = require('node:fs');

const DLL = process.platform === 'win32' ? 'Processing.NDI.Lib.x64.dll' : process.platform === 'darwin' ? 'libndi.dylib' : 'libndi.so.6';
// FourCC 'RGBA' (bytes R, G, B, A em memória, como o getImageData do canvas).
const FOURCC_RGBA = 0x52 | (0x47 << 8) | (0x42 << 16) | (0x41 << 24);
const PROGRESSIVE = 1;
const TIMECODE_SYNTH = 9223372036854775807n;

let api = null, loadError = '', runtimePath = '';
const senders = new Map(); // id → { ptr, name, frames }

function findRuntime() {
  const env = process.env;
  const dirs = [env.NDI_RUNTIME_DIR_V6, env.NDI_RUNTIME_DIR_V5, env.NDI_RUNTIME_DIR_V4].filter(Boolean);
  for (const pf of [env.ProgramFiles, env['ProgramW6432'], 'C:\\Program Files'].filter(Boolean)) {
    for (const sub of ['NDI\\NDI 6 Runtime\\v6', 'NDI\\NDI 5 Runtime\\v5', 'NDI\\NDI 6 Tools\\Runtime', 'NDI\\NDI 5 Tools\\Runtime', 'NDI\\NDI 6 SDK\\Bin\\x64', 'NDI\\NDI 5 SDK\\Bin\\x64'])
      dirs.push(path.join(pf, sub));
    // Outras versões: procura um nível abaixo de «Program Files\NDI».
    try { for (const d of fs.readdirSync(path.join(pf, 'NDI'))) for (const s of ['', 'Runtime', 'v6', 'v5', 'Bin\\x64']) dirs.push(path.join(pf, 'NDI', d, s)); } catch { /* sem pasta NDI */ }
  }
  if (process.platform === 'darwin') dirs.push('/usr/local/lib', '/Library/NDI SDK for Apple/lib/macOS');
  for (const d of dirs) { const f = path.join(d, DLL); try { if (fs.existsSync(f)) return f; } catch { /* ignora */ } }
  return '';
}

function load() {
  if (api) return true;
  if (loadError) return false;
  let koffi;
  try { koffi = require('koffi'); } catch (e) { loadError = `Módulo koffi indisponível: ${e.message}`; return false; }
  runtimePath = findRuntime();
  if (!runtimePath) { loadError = 'Runtime NDI não encontrado. Instala o NDI Tools ou o NDI Runtime (ndi.video/tools) e reinicia o Smart Sim Tool.'; return false; }
  try {
    const lib = koffi.load(runtimePath);
    const Create = koffi.struct('NDIlib_send_create_t', { p_ndi_name: 'const char *', p_groups: 'const char *', clock_video: 'bool', clock_audio: 'bool' });
    const Video = koffi.struct('NDIlib_video_frame_v2_t', {
      xres: 'int', yres: 'int', FourCC: 'uint32_t', frame_rate_N: 'int', frame_rate_D: 'int', picture_aspect_ratio: 'float',
      frame_format_type: 'int', timecode: 'int64_t', p_data: 'uint8_t *', line_stride_in_bytes: 'int', p_metadata: 'const char *', timestamp: 'int64_t',
    });
    api = {
      init: lib.func('bool NDIlib_initialize()'),
      create: lib.func('void *NDIlib_send_create(const NDIlib_send_create_t *p_create_settings)'),
      destroy: lib.func('void NDIlib_send_destroy(void *p_instance)'),
      send: lib.func('void NDIlib_send_send_video_v2(void *p_instance, const NDIlib_video_frame_v2_t *p_video_data)'),
      conns: lib.func('int NDIlib_send_get_no_connections(void *p_instance, uint32_t timeout_in_ms)'),
      Create, Video,
    };
    if (!api.init()) { api = null; loadError = 'O NDI não arrancou neste PC (processador sem suporte ou runtime danificado).'; return false; }
    return true;
  } catch (e) { api = null; loadError = `Não foi possível carregar o runtime NDI (${runtimePath}): ${e.message}`; return false; }
}

function status() {
  const ok = load();
  return { available: ok, error: ok ? '' : loadError, runtime: runtimePath, senders: [...senders.values()].map((s) => ({ name: s.name, frames: s.frames })) };
}

/** Cria (ou renomeia) a fonte `id` com o nome visível na rede. */
function start(id, name) {
  if (!load()) return { ok: false, error: loadError };
  const cur = senders.get(id);
  if (cur && cur.name === name) return { ok: true };
  if (cur) stop(id);
  // clock_video = false: o ritmo é dado pela página; o processo principal nunca fica bloqueado à espera.
  const ptr = api.create({ p_ndi_name: name, p_groups: null, clock_video: false, clock_audio: false });
  if (!ptr) return { ok: false, error: 'O NDI não criou a fonte (nome repetido na rede?).' };
  senders.set(id, { ptr, name, frames: 0 });
  return { ok: true };
}

/** Envia um frame RGBA (w × h × 4 bytes). Devolve o n.º de recetores ligados. */
function frame(id, w, h, fps, data) {
  const s = senders.get(id);
  if (!s || !api) return { ok: false, error: 'Fonte NDI não iniciada.' };
  const buf = Buffer.from(data.buffer ?? data, data.byteOffset ?? 0, data.byteLength ?? data.length);
  if (buf.length < w * h * 4) return { ok: false, error: 'Frame incompleto.' };
  api.send(s.ptr, {
    xres: w, yres: h, FourCC: FOURCC_RGBA, frame_rate_N: Math.round(fps * 1000), frame_rate_D: 1000, picture_aspect_ratio: w / h,
    frame_format_type: PROGRESSIVE, timecode: TIMECODE_SYNTH, p_data: buf, line_stride_in_bytes: w * 4, p_metadata: null, timestamp: 0n,
  });
  s.frames++;
  return { ok: true, connections: s.frames % 30 === 0 ? api.conns(s.ptr, 0) : undefined };
}

function stop(id) {
  const s = senders.get(id);
  if (!s) return;
  senders.delete(id);
  try { api?.destroy(s.ptr); } catch { /* já destruída */ }
}

function stopAll() { for (const id of [...senders.keys()]) stop(id); }

module.exports = { status, start, frame, stop, stopAll };
