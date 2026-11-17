// Shell de desktop: abre a app empacotada (dist/SmartSim.html) numa janela nativa.
// Também guarda as definições, mede o sistema (GPU/CPU/RAM) e regista falhas em smartsim.log.
const { app, BrowserWindow, Menu, shell, ipcMain, dialog, screen } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawn } = require('node:child_process');

// ── Definições (userData/settings.json) ───────────────────────────────────
// As da placa gráfica só têm efeito ao arrancar; as restantes são aplicadas pela própria app.
const DEFAULTS = { gpuPref: 'high', angle: 'auto', hwAccel: true, monitor: true };
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = { ...DEFAULTS };
try { settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { /* primeira execução */ }
const boot = { ...settings };
if (!settings.hwAccel) app.disableHardwareAcceleration();
if (settings.gpuPref === 'high') app.commandLine.appendSwitch('force_high_performance_gpu');
if (settings.gpuPref === 'low') app.commandLine.appendSwitch('force_low_power_gpu');
if (settings.angle && settings.angle !== 'auto') app.commandLine.appendSwitch('use-angle', settings.angle);
app.commandLine.appendSwitch('ignore-gpu-blocklist');

// ── Registo ───────────────────────────────────────────────────────────────
const logFile = () => path.join(app.getPath('userData'), 'smartsim.log');
function log(...a) {
  const line = `${new Date().toISOString()} ${a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}\n`;
  try {
    const f = logFile();
    if (fs.existsSync(f) && fs.statSync(f).size > 1_000_000) fs.renameSync(f, f + '.old');
    fs.appendFileSync(f, line);
  } catch { /* sem disco: ignora */ }
}
process.on('uncaughtException', (e) => log('uncaughtException', e?.stack || String(e)));

// Uma só instância: abrir outra vez traz a janela para a frente em vez de lançar um segundo processo.
if (!app.requestSingleInstanceLock()) app.quit();

// ── Monitor de sistema ────────────────────────────────────────────────────
let gpuSample = { util: null, vram: null }, gpuProc = null, lastCpu = null;
const cpuTimes = () => os.cpus().reduce((a, c) => {
  const t = c.times;
  a.idle += t.idle; a.total += t.user + t.nice + t.sys + t.idle + t.irq;
  return a;
}, { idle: 0, total: 0 });

/** Utilização do motor 3D e VRAM, pelos contadores de desempenho do Windows (como no Gestor de Tarefas). */
function startGpuSampler() {
  if (process.platform !== 'win32' || gpuProc || !settings.monitor) return;
  const ps = `$ErrorActionPreference='SilentlyContinue'; $ci=[Globalization.CultureInfo]::InvariantCulture;
while($true){ $u=(Get-Counter '\\GPU Engine(*engtype_3D)\\Utilization Percentage').CounterSamples | Measure-Object -Property CookedValue -Sum;
$m=(Get-Counter '\\GPU Adapter Memory(*)\\Dedicated Usage').CounterSamples | Measure-Object -Property CookedValue -Sum;
[Console]::Out.WriteLine([string]::Format($ci,'{0:0.0};{1:0}', $u.Sum, $m.Sum/1MB)); [Console]::Out.Flush(); Start-Sleep -Milliseconds 1000 }`;
  try {
    gpuProc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps], { windowsHide: true });
    let buf = '';
    gpuProc.stdout.on('data', (d) => {
      buf += d.toString();
      const lines = buf.split(/\r?\n/);
      buf = lines.pop();
      for (const l of lines) {
        const [u, v] = l.split(';').map(Number);
        if (Number.isFinite(u)) gpuSample = { util: Math.min(100, u), vram: Number.isFinite(v) ? v : null };
      }
    });
    gpuProc.on('exit', () => { gpuProc = null; });
    gpuProc.on('error', () => { gpuProc = null; });
  } catch { gpuProc = null; }
}
function stopGpuSampler() { if (gpuProc) { gpuProc.kill(); gpuProc = null; } }

function metrics() {
  const now = cpuTimes();
  let cpu = null;
  if (lastCpu) { const dt = now.total - lastCpu.total; cpu = dt > 0 ? 100 * (1 - (now.idle - lastCpu.idle) / dt) : null; }
  lastCpu = now;
  const am = app.getAppMetrics();
  return {
    cpu, ramTotal: os.totalmem(), ramFree: os.freemem(),
    appCpu: am.reduce((s, p) => s + (p.cpu?.percentCPUUsage || 0), 0) / os.cpus().length,
    appMem: am.reduce((s, p) => s + (p.memory?.workingSetSize || 0), 0) * 1024,
    gpu: gpuSample.util, vram: gpuSample.vram,
  };
}

async function systemInfo() {
  let gpu = null;
  try { gpu = await app.getGPUInfo('complete'); } catch { try { gpu = await app.getGPUInfo('basic'); } catch { /* sem GPU */ } }
  return {
    app: app.getVersion(),
    platform: `${os.type()} ${os.release()} (${os.arch()})`,
    cpuModel: os.cpus()[0]?.model?.trim() ?? '', cores: os.cpus().length, ramTotal: os.totalmem(),
    electron: process.versions.electron, chrome: process.versions.chrome,
    featureStatus: app.getGPUFeatureStatus(),
    gpuDevices: (gpu?.gpuDevice || []).map((d) => ({ vendorId: d.vendorId, deviceId: d.deviceId, active: !!d.active, driverVersion: d.driverVersion || '', description: d.deviceString || d.description || '' })),
    glRenderer: gpu?.auxAttributes?.glRenderer || '',
    settings, boot,
  };
}

// ── Janela ────────────────────────────────────────────────────────────────
let win = null;
let crashes = 0;

function createWindow() {
  win = new BrowserWindow({
    width: 1600,
    height: 950,
    minWidth: 1100,
    minHeight: 650,
    backgroundColor: '#14171c',
    title: 'Smart Sim Tool',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: path.join(__dirname, 'preload.cjs') },
  });
  win.loadFile(path.join(__dirname, '..', 'dist', 'SmartSim.html'));
  // Ligações externas abrem no browser do sistema.
  // Ligações externas abrem no browser do sistema; a saída LED (ssout-…) abre sem moldura e em ecrã inteiro
  // no monitor onde a página a pediu (left/top).
  win.webContents.setWindowOpenHandler(({ url, frameName, features }) => {
    if (frameName.startsWith('ssout-') && (url === 'about:blank' || url === '')) {
      const f = Object.fromEntries(String(features || '').split(',').map((kv) => kv.split('=').map((x) => x.trim())));
      const x = +f.left || 0, y = +f.top || 0;
      const d = screen.getDisplayNearestPoint({ x: x + 10, y: y + 10 });
      const external = f.left !== undefined && d.id !== screen.getPrimaryDisplay().id;
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          x: d.bounds.x, y: d.bounds.y, width: f.width ? +f.width : d.bounds.width, height: f.height ? +f.height : d.bounds.height,
          frame: !external, fullscreen: external, autoHideMenuBar: true, backgroundColor: '#000000', title: 'Saída LED',
          webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
        },
      };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });
  // Se a página cair (falta de memória, driver da gráfica…), regista e recarrega em vez de ficar uma janela vazia.
  win.webContents.on('render-process-gone', (_e, d) => {
    log('render-process-gone', d);
    if (d.reason === 'clean-exit') return;
    crashes++;
    if (crashes <= 3) setTimeout(() => win && !win.isDestroyed() && win.reload(), 600);
    else dialog.showMessageBox(win, { type: 'error', title: 'Smart Sim Tool', message: 'A janela falhou várias vezes seguidas.', detail: `Motivo: ${d.reason}. Vê o ficheiro smartsim.log (Definições → Sobre → Abrir pasta de registos).` });
  });
  win.webContents.on('unresponsive', () => log('unresponsive'));
  win.webContents.on('console-message', (_e, level, message) => { if (level >= 3) log('console', message); });
}

app.on('child-process-gone', (_e, d) => log('child-process-gone', d));
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(() => {
  log('start', { version: app.getVersion(), settings });
  ipcMain.handle('ss:metrics', () => metrics());
  ipcMain.handle('ss:system-info', () => systemInfo());
  ipcMain.handle('ss:get-settings', () => ({ ...settings }));
  ipcMain.handle('ss:set-settings', (_e, s) => {
    settings = { ...settings, ...s };
    try { fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch (e) { log('settings', String(e)); }
    if (settings.monitor) startGpuSampler(); else stopGpuSampler();
    return { ...settings };
  });
  ipcMain.handle('ss:relaunch', () => { app.relaunch(); app.exit(0); });
  ipcMain.handle('ss:open-logs', () => shell.openPath(app.getPath('userData')));
  ipcMain.handle('ss:displays', () => {
    const primary = screen.getPrimaryDisplay().id;
    return screen.getAllDisplays().map((d, i) => ({
      id: d.id, primary: d.id === primary, scaleFactor: d.scaleFactor, bounds: d.bounds,
      label: `${d.label || `Monitor ${i + 1}`} — ${Math.round(d.bounds.width * d.scaleFactor)}×${Math.round(d.bounds.height * d.scaleFactor)}${d.id === primary ? ' (principal)' : ''}`,
    }));
  });
  ipcMain.on('ss:log', (_e, ...a) => log('app', ...a));
  // NDI: o módulo só carrega o runtime quando é preciso.
  let ndiMod = null;
  const ndi = () => (ndiMod ??= require('./ndi.cjs'));
  ipcMain.handle('ss:ndi-status', () => { try { return ndi().status(); } catch (e) { return { available: false, error: String(e.message || e) }; } });
  ipcMain.handle('ss:ndi-start', (_e, id, name) => { try { return ndi().start(id, name); } catch (e) { return { ok: false, error: String(e.message || e) }; } });
  ipcMain.handle('ss:ndi-frame', (_e, id, w, h, fps, data) => { try { return ndi().frame(id, w, h, fps, data); } catch (e) { return { ok: false, error: String(e.message || e) }; } });
  ipcMain.handle('ss:ndi-stop', (_e, id) => { try { ndi().stop(id); } catch { /* ignora */ } return true; });
  app.on('before-quit', () => { try { ndiMod?.stopAll(); } catch { /* ignora */ } });
  // PIXERA ao vivo: chamadas JSON-RPC por TCP (só para o anfitrião e porta escritos pelo utilizador).
  ipcMain.handle('ss:pixera-call', (_e, host, port, calls) => {
    if (typeof host !== 'string' || !host || !Number.isInteger(port) || port < 1 || port > 65535 || !Array.isArray(calls)) return { ok: false, error: 'Pedido inválido.' };
    return require('./pixera.cjs').call(host, port, calls.filter((c) => c && typeof c.method === 'string' && c.method.startsWith('Pixera.')));
  });
  // Gravação automática do projeto (escreve num temporário e troca, para nunca ficar meio ficheiro).
  const autoFile = () => path.join(app.getPath('userData'), 'autosave.ssim.json');
  ipcMain.handle('ss:autosave', (_e, json) => {
    try { const tmp = autoFile() + '.tmp'; fs.writeFileSync(tmp, String(json)); fs.renameSync(tmp, autoFile()); return true; }
    catch (e) { log('autosave', String(e)); return false; }
  });
  ipcMain.handle('ss:autosave-load', () => { try { return fs.readFileSync(autoFile(), 'utf8'); } catch { return null; } });

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Ficheiro', submenu: [{ role: 'quit', label: 'Sair' }] },
    { label: 'Ver', submenu: [{ role: 'reload', label: 'Recarregar' }, { role: 'togglefullscreen', label: 'Ecrã inteiro' }, { role: 'toggleDevTools', label: 'Ferramentas de programador' }] },
  ]));
  createWindow();
  startGpuSampler();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { stopGpuSampler(); if (process.platform !== 'darwin') app.quit(); });
