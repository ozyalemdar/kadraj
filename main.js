const {
  app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, desktopCapturer,
  screen, nativeImage, clipboard, shell, dialog, session,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { exec } = require('child_process');

// The app was called Snagthat until 1.0.1: keep using the settings and captures folders it left behind.
const orOld = (base, name, old) => (fs.existsSync(path.join(base, old)) ? path.join(base, old) : path.join(base, name));
app.setPath('userData', orOld(app.getPath('appData'), 'Kadraj', 'Snagthat'));

if (!app.requestSingleInstanceLock()) app.quit();

const ROOT = __dirname;
const PRELOAD = path.join(ROOT, 'preload.js');
const ICON = nativeImage.createFromPath(path.join(ROOT, 'assets', 'icon.png'));
const TRAY_ICON = nativeImage.createFromPath(path.join(ROOT, 'assets', 'tray.png'));
const CAPTURE_DIR = orOld(app.getPath('pictures'), 'Kadraj', 'Snagthat');
const META_DIR = path.join(CAPTURE_DIR, '.snagthat');
const SETTINGS_FILE = path.join(app.getPath('userData'), 'settings.json');
const DEFAULTS = { copyToClipboard: true, delay: 3, delayOn: false, cursor: false, mic: false, fps: 30, openAtLogin: false };

let settings = { ...DEFAULTS };
let mainWin = null;
let tray = null;
let quitting = false;
let busy = false;
let pending = null;   // { mode, shots, wasVisible } while overlays are open
let rec = null;       // active recording
let shortcutStatus = [];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- storage helpers ---------------- */
function ensureDirs() {
  if (!fs.existsSync(META_DIR)) {
    fs.mkdirSync(META_DIR, { recursive: true });
    exec(`attrib +h "${META_DIR}"`);
  }
}
function newCapturePath(ext) {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const base = `Kadraj_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
  let f = path.join(CAPTURE_DIR, `${base}.${ext}`);
  let i = 2;
  while (fs.existsSync(f)) f = path.join(CAPTURE_DIR, `${base}_${i++}.${ext}`);
  return f;
}
function metaPaths(file) {
  const b = path.basename(file, path.extname(file));
  return { json: path.join(META_DIR, `${b}.json`), orig: path.join(META_DIR, `${b}.orig.png`) };
}
function inCaptureDir(p) {
  return typeof p === 'string' && path.resolve(p).startsWith(path.resolve(CAPTURE_DIR) + path.sep);
}
function loadSettings() {
  try { settings = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) }; } catch { settings = { ...DEFAULTS }; }
}
function saveSettings() {
  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
}

const cleanDelay = (v) => Math.min(60, Math.max(1, Math.round(Number(v)) || DEFAULTS.delay));
function changeSettings(patch) {
  settings = { ...settings, ...patch };
  settings.delay = cleanDelay(settings.delay);
  saveSettings();
  if ('openAtLogin' in patch) {
    app.setLoginItemSettings({ openAtLogin: !!settings.openAtLogin, args: ['--hidden'] });
  }
  if ('cursor' in patch && settings.cursor) ensureCursorHelper();
  if (tray) buildTrayMenu();
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('settings:changed', settings);
  return settings;
}

/* ---------------- windows ---------------- */
function createMainWindow() {
  mainWin = new BrowserWindow({
    width: 1320, height: 860, minWidth: 960, minHeight: 620,
    title: 'Kadraj', icon: ICON, show: false, backgroundColor: '#121318',
    autoHideMenuBar: true,
    webPreferences: { preload: PRELOAD },
  });
  mainWin.removeMenu();
  mainWin.loadFile(path.join(ROOT, 'renderer', 'app.html'));
  mainWin.once('ready-to-show', () => { if (!process.argv.includes('--hidden')) mainWin.show(); });
  mainWin.on('close', (e) => {
    if (!quitting) { e.preventDefault(); mainWin.hide(); }
  });
}
function showMain() {
  if (!mainWin) return;
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.show();
  mainWin.focus();
}
/* ---------------- auto update (GitHub releases) ---------------- */
let autoUpdater = null;
let updateState = { status: 'idle' };
let manualCheck = false;
function notifyUpdate() {
  if (mainWin && !mainWin.isDestroyed()) mainWin.webContents.send('app:update', updateState);
  if (tray) buildTrayMenu();
}
function setupUpdater() {
  if (!app.isPackaged) return;
  try { ({ autoUpdater } = require('electron-updater')); } catch { return; }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  // keep a small log so a failing update on another PC can be diagnosed (userData\update.log)
  const logFile = path.join(app.getPath('userData'), 'update.log');
  const log = (lvl) => (m) => {
    try {
      if (fs.existsSync(logFile) && fs.statSync(logFile).size > 512 * 1024) fs.renameSync(logFile, `${logFile}.old`);
      fs.appendFileSync(logFile, `${new Date().toISOString()} ${lvl} ${typeof m === 'string' ? m : JSON.stringify(m)}\n`);
    } catch { /* ignore */ }
  };
  autoUpdater.logger = { info: log('INFO'), warn: log('WARN'), error: log('ERROR'), debug: () => {} };
  log('INFO')(`Kadraj ${app.getVersion()} started`);
  autoUpdater.on('update-available', (info) => { updateState = { status: 'downloading', version: info.version, percent: 0 }; notifyUpdate(); });
  autoUpdater.on('download-progress', (p) => { updateState = { ...updateState, status: 'downloading', percent: Math.round(p.percent) }; notifyUpdate(); });
  autoUpdater.on('update-not-available', () => {
    updateState = { status: 'latest' }; notifyUpdate();
    if (manualCheck) dialog.showMessageBox({ type: 'info', title: 'Kadraj', message: `En güncel sürümü kullanıyorsunuz (${app.getVersion()}).` });
    manualCheck = false;
  });
  autoUpdater.on('error', (err) => {
    updateState = { status: 'error', message: err.message }; notifyUpdate();
    if (manualCheck) dialog.showMessageBox({ type: 'warning', title: 'Kadraj', message: 'Güncelleme denetlenemedi.', detail: err.message });
    manualCheck = false;
  });
  autoUpdater.on('update-downloaded', async (info) => {
    manualCheck = false;
    updateState = { status: 'ready', version: info.version }; notifyUpdate();
    if (process.env.SNAG_SELFTEST) return;
    const r = await dialog.showMessageBox({
      type: 'info', buttons: ['Şimdi yeniden başlat', 'Sonra'], defaultId: 0, cancelId: 1,
      title: 'Kadraj güncellemesi', message: `Kadraj ${info.version} hazır`,
      detail: 'Yeniden başlatınca yeni sürüm yüklenir. "Sonra" derseniz uygulamadan çıkarken otomatik yüklenir.',
    });
    if (r.response === 0) installUpdate();
  });
  setTimeout(() => checkUpdates(false), 5000);
  setInterval(() => checkUpdates(false), 4 * 3600 * 1000);
}
function checkUpdates(manual) {
  if (!autoUpdater) {
    if (manual) dialog.showMessageBox({ type: 'info', title: 'Kadraj', message: 'Güncelleme denetimi yalnızca kurulu sürümde çalışır.' });
    return;
  }
  if (updateState.status === 'ready') { if (manual) installUpdate(); return; }
  if (updateState.status === 'downloading' || updateState.status === 'checking') return;
  manualCheck = !!manual;
  updateState = { status: 'checking' }; notifyUpdate();
  autoUpdater.checkForUpdates().catch(() => {});
}
function installUpdate() {
  if (!autoUpdater || updateState.status !== 'ready') return;
  quitting = true;
  autoUpdater.quitAndInstall(true, true);
}

function buildTrayMenu() {
  const upd = updateState.status === 'ready'
    ? { label: `Güncellemeyi yükle (${updateState.version})`, click: installUpdate }
    : updateState.status === 'downloading'
      ? { label: `Güncelleme indiriliyor… %${updateState.percent || 0}`, enabled: false }
      : { label: 'Güncellemeleri denetle', click: () => checkUpdates(true) };
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Bölge yakala\tPrtSc', click: () => startCapture('image') },
    { label: 'Tam ekran yakala\tCtrl+Shift+F', click: () => startCapture('fullscreen') },
    { label: 'Kaydırmalı yakala\tCtrl+Alt+S', click: () => startCapture('scroll') },
    { label: `Gecikmeli bölge yakala (${settings.delay} sn)`, click: () => startCapture('image', { delay: settings.delay }) },
    { label: 'Fare imlecini de yakala', type: 'checkbox', checked: settings.cursor, click: (i) => changeSettings({ cursor: i.checked }) },
    { label: 'Her görüntü yakalamada gecikme', type: 'checkbox', checked: settings.delayOn, click: (i) => changeSettings({ delayOn: i.checked }) },
    { label: 'Video kaydı\tCtrl+Shift+R', click: () => startCapture('video') },
    { label: 'Adım adım kılavuz kaydı\tCtrl+Shift+G', click: toggleStepCapture },
    { type: 'separator' },
    { label: 'Kadraj\'ı aç', click: showMain },
    { label: 'Yakalama klasörü', click: () => { ensureDirs(); shell.openPath(CAPTURE_DIR); } },
    { type: 'separator' },
    upd,
    { label: `Sürüm ${app.getVersion()}`, enabled: false },
    { label: 'Çıkış', click: () => { quitting = true; app.quit(); } },
  ]));
}

function createTray() {
  tray = new Tray(TRAY_ICON);
  tray.setToolTip('Kadraj');
  buildTrayMenu();
  tray.on('click', showMain);
}
function registerShortcuts() {
  globalShortcut.unregisterAll();
  const map = [
    ['PrintScreen', 'Bölge yakala', () => startCapture('image')],
    ['CommandOrControl+Shift+X', 'Bölge yakala', () => startCapture('image')],
    ['CommandOrControl+Shift+F', 'Tam ekran yakala', () => startCapture('fullscreen')],
    ['CommandOrControl+Alt+S', 'Kaydırmalı yakala', () => (sc ? finishScroll() : startCapture('scroll'))],
    ['CommandOrControl+Shift+R', 'Video kaydı başlat / durdur', () => (rec ? stopRecording() : startCapture('video'))],
    ['CommandOrControl+Shift+G', 'Adım kaydı başlat / bitir', toggleStepCapture],
  ];
  shortcutStatus = map.map(([acc, label, fn]) => {
    let ok = false;
    try { ok = globalShortcut.register(acc, fn); } catch { ok = false; }
    return { accelerator: acc.replace('CommandOrControl', 'Ctrl'), label, ok };
  });
}

/* ---------------- capture ---------------- */
async function grabScreens() {
  const displays = screen.getAllDisplays();
  const maxW = Math.max(...displays.map((d) => Math.round(d.size.width * d.scaleFactor)));
  const maxH = Math.max(...displays.map((d) => Math.round(d.size.height * d.scaleFactor)));
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: maxW, height: maxH } });
  return displays.map((display, i) => {
    const src = sources.find((s) => s.display_id === String(display.id)) || sources[i] || sources[0];
    return { display, image: src.thumbnail, sourceId: src.id, win: null };
  });
}

// the delay switch covers every image capture; video has its own countdown, steps start at the first click
const captureDelay = (mode) => (settings.delayOn && mode !== 'video' ? settings.delay : 0);
async function startCapture(mode, opts = {}) {
  if (busy || rec || sc || stepRec) return;
  busy = true;
  const wasVisible = !!(mainWin && mainWin.isVisible() && !mainWin.isMinimized());
  try {
    if (wasVisible) { mainWin.hide(); await sleep(300); }
    const delay = opts.delay || captureDelay(mode);
    if (delay && !(await countdown(delay))) {
      busy = false;
      if (wasVisible) showMain();
      return;
    }
    const point = screen.getCursorScreenPoint();
    const [shots, cursor] = await Promise.all([grabScreens(), settings.cursor && mode !== 'video' && mode !== 'scroll' ? readCursor() : null]);
    if (mode === 'fullscreen') {
      const d = screen.getDisplayNearestPoint(point);
      const shot = shots.find((s) => s.display.id === d.id) || shots[0];
      busy = false;
      finishImage(shot.image, cursorObject(shot, cursor, point, { x: 0, y: 0, width: shot.display.bounds.width, height: shot.display.bounds.height }));
      return;
    }
    pending = { mode, shots, wasVisible, cursor, point };
    const cursorDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    // create the overlay of the display under the cursor last so it ends up focused
    const isCur = (s) => (s.display.id === cursorDisplay.id ? 1 : 0);
    const ordered = [...shots].sort((a, b) => isCur(a) - isCur(b));
    for (const shot of ordered) createOverlay(shot);
  } catch (err) {
    busy = false;
    closeOverlays();
    if (wasVisible) showMain();
    dialog.showErrorBox('Kadraj', `Yakalama başarısız: ${err.message}`);
  }
}

function createOverlay(shot) {
  const b = shot.display.bounds;
  const w = new BrowserWindow({
    x: b.x, y: b.y, width: b.width, height: b.height,
    frame: false, resizable: false, movable: false, minimizable: false, maximizable: false,
    fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false,
    enableLargerThanScreen: true, show: false, backgroundColor: '#000000',
    webPreferences: { preload: PRELOAD },
  });
  w.setAlwaysOnTop(true, 'screen-saver');
  w.setBounds(b);
  shot.win = w;
  w.loadFile(path.join(ROOT, 'renderer', 'overlay.html'));
}
function closeOverlays() {
  if (pending) for (const s of pending.shots) if (s.win && !s.win.isDestroyed()) s.win.destroy();
  pending = null;
}
function shotFor(sender) {
  return pending && pending.shots.find((s) => s.win && !s.win.isDestroyed() && s.win.webContents.id === sender.id);
}

// cursor: an editable object for the editor; the picture itself never contains the cursor
function finishImage(img, cursor) {
  ensureDirs();
  const file = newCapturePath('png');
  const png = img.toPNG();
  fs.writeFileSync(file, png);
  if (cursor) {
    const m = metaPaths(file), sz = img.getSize();
    fs.writeFileSync(m.orig, png);
    fs.writeFileSync(m.json, JSON.stringify({ objects: [cursor], crop: { x: 0, y: 0, w: sz.width, h: sz.height } }));
  }
  if (settings.copyToClipboard) clipboard.writeImage(img);
  showMain();
  // with a cursor the editor writes the finished picture (file and clipboard) as soon as it has opened it
  mainWin.webContents.send('capture:new', { file, copied: settings.copyToClipboard, render: !!cursor });
}

/* ---------------- mouse cursor (native/cursor.ps1) ---------------- */
let cursorProc = null;
function ensureCursorHelper() {
  if (cursorProc && cursorProc.exitCode === null) return cursorProc;
  const { spawn } = require('child_process');
  const p = spawn('powershell.exe', psArgs('cursor.ps1'), { windowsHide: true });
  cursorProc = p;
  p.ready = false; p.waiting = []; p.buf = '';
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => {
    p.buf += d;
    let i;
    while ((i = p.buf.indexOf('\n')) >= 0) {
      const l = p.buf.slice(0, i).trim();
      p.buf = p.buf.slice(i + 1);
      if (l === 'ready') { p.ready = true; continue; }
      let r = null;
      try { r = JSON.parse(l); } catch { /* ignore */ }
      const w = p.waiting.shift();
      if (w) w(r);
    }
  });
  p.on('error', () => {});
  p.on('exit', () => { for (const w of p.waiting.splice(0)) w(null); });
  return p;
}
// resolves to { hx, hy, w, h, png } or null (helper not ready, cursor hidden)
function readCursor() {
  const p = ensureCursorHelper();
  if (!p.ready) return Promise.resolve(null);
  return new Promise((resolve) => {
    let done = false;
    const end = (r) => { if (!done) { done = true; resolve(r && r.shown ? r : null); } };
    p.waiting.push(end);
    setTimeout(() => { if (!done) { p.waiting = p.waiting.filter((w) => w !== end); end(null); } }, 500);
    try { p.stdin.write('k\n'); } catch { end(null); }
  });
}
// cursor at screen point `pt` (DIP) as an editor object for the part `r` (DIP, relative to the display) of a shot
function cursorObject(shot, cur, pt, r) {
  if (!cur) return null;
  const b = shot.display.bounds, sz = shot.image.getSize();
  const kx = sz.width / b.width, ky = sz.height / b.height;
  const x = (pt.x - b.x - r.x) * kx, y = (pt.y - b.y - r.y) * ky;
  if (x < 0 || y < 0 || x >= r.width * kx || y >= r.height * ky) return null;
  return {
    type: 'cursor', x: Math.round(x), y: Math.round(y), hx: cur.hx, hy: cur.hy, w: cur.w, h: cur.h,
    scale: Math.round((kx / shot.display.scaleFactor) * 100) / 100, src: `data:image/png;base64,${cur.png}`,
  };
}

// resolves to false when the user cancels with Esc
async function countdown(sec) {
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const size = 180;
  const w = new BrowserWindow({
    width: size, height: size,
    x: Math.round(d.bounds.x + d.bounds.width / 2 - size / 2),
    y: Math.round(d.bounds.y + d.bounds.height / 2 - size / 2),
    frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true, focusable: false,
    resizable: false, hasShadow: false, show: false,
  });
  w.setIgnoreMouseEvents(true);
  w.setAlwaysOnTop(true, 'screen-saver');
  w.loadFile(path.join(ROOT, 'renderer', 'countdown.html'), { query: { s: String(sec) } });
  w.once('ready-to-show', () => w.showInactive());
  let timer = null;
  const done = await new Promise((resolve) => {
    timer = setTimeout(() => resolve(true), sec * 1000);
    try { globalShortcut.register('Escape', () => resolve(false)); } catch { /* ignore */ }
  });
  clearTimeout(timer);
  globalShortcut.unregister('Escape');
  w.destroy();
  if (done) await sleep(200);
  return done;
}

/* ---------------- region chrome (border + control bar) ---------------- */
function createRegionChrome(shot, r, html, barW, barH) {
  const db = shot.display.bounds;
  const abs = { x: db.x + r.x, y: db.y + r.y, width: r.width, height: r.height };
  const full = r.width >= db.width - 2 && r.height >= db.height - 2;

  let frameWin = null;
  if (!full) {
    const fb = { x: abs.x - 4, y: abs.y - 4, width: abs.width + 8, height: abs.height + 8 };
    frameWin = new BrowserWindow({
      ...fb, frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true, focusable: false,
      resizable: false, hasShadow: false, show: false, enableLargerThanScreen: true,
    });
    frameWin.setIgnoreMouseEvents(true);
    frameWin.setAlwaysOnTop(true, 'screen-saver');
    frameWin.setContentProtection(true);
    frameWin.setBounds(fb);
    frameWin.loadFile(path.join(ROOT, 'renderer', 'frame.html'));
    frameWin.once('ready-to-show', () => frameWin.showInactive());
  }

  let bx = Math.round(abs.x + abs.width / 2 - barW / 2);
  let by = abs.y + abs.height + 12;
  if (by + barH > db.y + db.height) by = abs.y - barH - 12;
  if (by < db.y) by = db.y + db.height - barH - 70;
  bx = Math.min(Math.max(bx, db.x + 8), db.x + db.width - barW - 8);

  const barWin = new BrowserWindow({
    x: bx, y: by, width: barW, height: barH,
    frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true, resizable: false,
    hasShadow: false, show: false,
    webPreferences: { preload: PRELOAD, backgroundThrottling: false },
  });
  barWin.setAlwaysOnTop(true, 'screen-saver');
  barWin.setContentProtection(true);
  barWin.loadFile(path.join(ROOT, 'renderer', html));
  barWin.once('ready-to-show', () => barWin.showInactive());
  return { frameWin, barWin, abs };
}
function destroyChrome(c) {
  if (!c) return;
  if (c.frameWin && !c.frameWin.isDestroyed()) c.frameWin.destroy();
  if (c.barWin && !c.barWin.isDestroyed()) c.barWin.destroy();
}

/* ---------------- recording ---------------- */
function startRecording(shot, r, wasVisible) {
  const { frameWin, barWin } = createRegionChrome(shot, r, 'recorder.html', 360, 56);
  rec = { barWin, frameWin, shot, rect: r, wasVisible, sourceId: shot.sourceId };
  tray.setToolTip('Kadraj — kaydediliyor (Ctrl+Shift+R ile durdur)');
}

/* ---------------- scrolling capture ---------------- */
const MAX_SCROLL_HEIGHT = 30000;
let inputProc = null;
function ensureInputHelper() {
  if (inputProc && inputProc.exitCode === null) return inputProc;
  const ps = `
$src = @"
using System; using System.Runtime.InteropServices;
public static class SnagInput {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, int dx, int dy, int data, UIntPtr e);
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint f, UIntPtr e);
}
"@
Add-Type -TypeDefinition $src
[SnagInput]::SetProcessDPIAware() | Out-Null
[Console]::Out.WriteLine('ready')
while ($true) {
  $l = [Console]::In.ReadLine()
  if ($l -eq $null -or $l -eq 'q') { break }
  $p = $l.Split(' ')
  if ($p[0] -eq 'w') {
    [SnagInput]::SetCursorPos([int]$p[1], [int]$p[2]) | Out-Null
    [SnagInput]::mouse_event(0x0800, 0, 0, [int]$p[3], [UIntPtr]::Zero)
  } elseif ($p[0] -eq 'h') {
    [SnagInput]::SetCursorPos([int]$p[1], [int]$p[2]) | Out-Null
    [SnagInput]::mouse_event(0x1000, 0, 0, [int]$p[3], [UIntPtr]::Zero)
  } elseif ($p[0] -eq 's') {
    # Shift+wheel, for programs that ignore the horizontal wheel
    [SnagInput]::SetCursorPos([int]$p[1], [int]$p[2]) | Out-Null
    [SnagInput]::keybd_event(0x10, 0, 0, [UIntPtr]::Zero)
    try {
      [SnagInput]::mouse_event(0x0800, 0, 0, [int]$p[3], [UIntPtr]::Zero)
      Start-Sleep -Milliseconds 60
    } finally { [SnagInput]::keybd_event(0x10, 0, 2, [UIntPtr]::Zero) }
  } elseif ($p[0] -eq 'c') {
    # self-test only: click (L/R) at a screen point
    [SnagInput]::SetCursorPos([int]$p[1], [int]$p[2]) | Out-Null
    Start-Sleep -Milliseconds 60
    if ($p[3] -eq 'R') { $d = 0x0008; $u = 0x0010 } else { $d = 0x0002; $u = 0x0004 }
    [SnagInput]::mouse_event($d, 0, 0, 0, [UIntPtr]::Zero)
    Start-Sleep -Milliseconds 40
    [SnagInput]::mouse_event($u, 0, 0, 0, [UIntPtr]::Zero)
  }
}`;
  const { spawn } = require('child_process');
  inputProc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { windowsHide: true });
  inputProc.ready = new Promise((res) => {
    inputProc.stdout.on('data', (d) => { if (String(d).includes('ready')) res(); });
    inputProc.on('exit', res);
    setTimeout(res, 8000);
  });
  return inputProc;
}
// amount > 0 moves further in the capture direction, < 0 goes back; 120 = one notch (fractions allowed)
function sendWheel(s, amount) {
  const { abs, dir } = s;
  const p = ensureInputHelper();
  if (p.exitCode !== null) return;
  const pt = screen.dipToScreenPoint({ x: Math.round(abs.x + abs.width / 2), y: Math.round(abs.y + abs.height / 2) });
  // Windows: the vertical wheel is negative downwards, the horizontal one is positive to the right
  const n = Math.round(amount);
  const [cmd, delta] = dir === 'down' ? ['w', -n] : s.shiftWheel ? ['s', dir === 'right' ? -n : n] : ['h', dir === 'right' ? n : -n];
  p.stdin.write(`${cmd} ${pt.x} ${pt.y} ${delta}\n`);
}

let sc = null;
const SCROLL_DIRS = {
  down: { key: 'Down', to: 'aşağı', back: 'yukarı', limit: 'En fazla yüksekliğe ulaşıldı' },
  right: { key: 'Right', to: 'sağa', back: 'sola', limit: 'En fazla genişliğe ulaşıldı' },
  left: { key: 'Left', to: 'sola', back: 'sağa', limit: 'En fazla genişliğe ulaşıldı' },
};
async function grabRegion(shot, r) {
  const d = shot.display;
  const pw = Math.round(d.size.width * d.scaleFactor), ph = Math.round(d.size.height * d.scaleFactor);
  const srcs = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: pw, height: ph } });
  const src = srcs.find((s) => s.display_id === String(d.id)) || srcs.find((s) => s.id === shot.sourceId) || srcs[0];
  const img = src.thumbnail;
  const sz = img.getSize();
  const kx = sz.width / d.bounds.width, ky = sz.height / d.bounds.height;
  const crop = img.crop({
    x: Math.round(r.x * kx), y: Math.round(r.y * ky),
    width: Math.max(1, Math.round(r.width * kx)), height: Math.max(1, Math.round(r.height * ky)),
  });
  const cs = crop.getSize();
  return { buf: crop.toBitmap(), w: cs.width, h: cs.height };
}
function scrollStatus(msg) {
  if (!sc || sc.barWin.isDestroyed()) return;
  sc.barWin.webContents.send('scroll:status', {
    height: sc.stitcher ? sc.stitcher.totalHeight : 0, auto: sc.auto, msg: msg || '', dir: sc.dir,
  });
}
async function startScrollCapture(shot, r, wasVisible) {
  const chrome = createRegionChrome(shot, r, 'scroll.html', 440, 56);
  chrome.barWin.setFocusable(false); // clicking the bar must not take the focus from the scrolled window
  sc = { ...chrome, shot, r, wasVisible, dir: null, auto: true, stitcher: null, stopped: false, unchanged: 0, nomatch: 0, moved: false, shiftWheel: false };
  tray.setToolTip('Kadraj — kaydırmalı yakalama (Esc ile bitir)');
  try { globalShortcut.register('Escape', () => finishScroll()); } catch { /* ignore */ }
  for (const [dir, d] of Object.entries(SCROLL_DIRS)) {
    try { globalShortcut.register(d.key, () => beginScroll(dir)); } catch { /* ignore */ }
  }
  ensureInputHelper();
}
function releaseScrollKeys() {
  for (const d of Object.values(SCROLL_DIRS)) globalShortcut.unregister(d.key);
}
function newStitcher(s, frame) {
  const { Stitcher } = require('./stitch');
  return new Stitcher(frame, { dir: s.dir, scrollbar: Math.round(18 * s.shot.display.scaleFactor) });
}
// the user picked a direction: take the first frame and start scrolling
async function beginScroll(dir) {
  const s = sc;
  if (!s || s.dir || !Object.hasOwn(SCROLL_DIRS, dir)) return;
  s.dir = dir;
  releaseScrollKeys();
  scrollStatus('Hazırlanıyor…');
  await sleep(300);
  if (sc !== s || s.stopped) return;
  const first = await grabRegion(s.shot, s.r);
  if (sc !== s || s.stopped) return;
  s.stitcher = newStitcher(s, first);
  scrollStatus(`Otomatik ${SCROLL_DIRS[dir].to} kaydırılıyor…`);
  await inputProc.ready;
  if (sc === s && !s.stopped) scrollLoop();
}
async function scrollLoop() {
  const s = sc;
  const D = SCROLL_DIRS[s.dir];
  const sideways = s.dir !== 'down';
  // nothing has moved sideways yet: hand over to the user instead of saving a plain screenshot
  const giveUp = () => {
    s.auto = false; s.unchanged = 0; s.nomatch = 0;
    scrollStatus(`Bu alan ${D.to} kaymıyor, elle deneyin`);
  };
  s.step = 120;        // current wheel delta (adapts to how far the page moves per step)
  s.lastDelta = 0;
  while (sc === s && !s.stopped) {
    if (s.auto) { s.lastDelta = s.step; sendWheel(s, s.step); } else s.lastDelta = 0;
    await sleep(s.auto ? 450 : 250);
    if (sc !== s || s.stopped) return;
    let res;
    let frame = null;
    try { frame = await grabRegion(s.shot, s.r); res = s.stitcher.add(frame); } catch (err) { res = { status: 'error', err: err.message }; }
    if (sc !== s || s.stopped) return;
    if (process.env.SNAG_SELFTEST) (s.log = s.log || []).push({ ...res, step: s.lastDelta });

    const H = s.stitcher.h;
    if (res.status === 'same') {
      if (s.auto && ++s.unchanged >= 3) {
        if (sideways && !s.moved) {
          if (s.shiftWheel) giveUp(); else { s.shiftWheel = true; s.unchanged = 0; }
        } else { scrollStatus('Sayfanın sonuna ulaşıldı'); finishScroll(); return; }
      }
    } else s.unchanged = 0;

    if (res.status === 'nomatch') {
      if (s.auto && s.lastDelta) {
        // overshot: go back the same amount, halve the step and let the next round retry
        sendWheel(s, -s.lastDelta);
        s.step = Math.max(15, Math.round(s.step / 2));
        await sleep(450);
        if (sc !== s || s.stopped) return;
        try {
          frame = await grabRegion(s.shot, s.r);
          res = s.stitcher.add(frame);
          // still at the start and nothing fits: the first frame was bad (e.g. the screen was waking up)
          if (res.status === 'nomatch' && !s.moved) s.stitcher = newStitcher(s, frame);
        } catch { res = { status: 'error' }; }
        if (process.env.SNAG_SELFTEST) s.log.push({ ...res, step: -s.lastDelta, retry: true });
        if (sc !== s || s.stopped) return;
        if (res.status === 'nomatch' && sideways && !s.moved && ++s.nomatch >= 4) giveUp();
        else if (res.status !== 'added') scrollStatus('Eşleşme aranıyor…');
      } else {
        scrollStatus(`Çok hızlı — biraz ${D.back} geri kaydırın`);
      }
    }
    if (res.status === 'added') {
      s.moved = true;
      if (s.auto && s.lastDelta > 0) {
        if (res.dy < H * 0.25) s.step = Math.min(720, Math.round(s.step * 1.5));
        else if (res.dy > H * 0.6) s.step = Math.max(15, Math.round(s.step * 0.7));
      }
      scrollStatus(s.auto ? 'Kaydırılıyor…' : 'Kaydırmaya devam edin, bitince "Bitti"ye basın');
    }
    if (s.stitcher.totalHeight >= MAX_SCROLL_HEIGHT) { scrollStatus(D.limit); finishScroll(); return; }
  }
}function endScroll() {
  if (!sc) return null;
  const s = sc;
  s.stopped = true;
  sc = null;
  destroyChrome(s);
  globalShortcut.unregister('Escape');
  if (!s.dir) releaseScrollKeys();
  tray.setToolTip('Kadraj');
  return s;
}
function finishScroll() {
  const s = endScroll();
  if (!s || !s.stitcher) { if (s && s.wasVisible) showMain(); return; }
  const out = s.stitcher.compose();
  const img = nativeImage.createFromBitmap(out.buf, { width: out.w, height: out.h });
  finishImage(img);
}
function stopRecording() {
  if (rec && !rec.barWin.isDestroyed()) rec.barWin.webContents.send('rec:stop');
}
function endRecording() {
  if (!rec) return;
  destroyChrome(rec);
  rec = null;
  tray.setToolTip('Kadraj');
}

/* ---------------- Windows helper scripts (native/*.ps1) ---------------- */
// Scripts are passed with -EncodedCommand so they also run from inside app.asar.
function psArgs(name) {
  const src = fs.readFileSync(path.join(ROOT, 'native', name), 'utf8').replace(/^﻿/, '');
  return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(src, 'utf16le').toString('base64')];
}
function runPs(name, env, timeoutMs = 120000) {
  const { spawn } = require('child_process');
  return new Promise((resolve, reject) => {
    const p = spawn('powershell.exe', psArgs(name), { windowsHide: true, env: { ...process.env, ...env } });
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { err += d; });
    const t = setTimeout(() => { p.kill(); reject(new Error('zaman aşımı')); }, timeoutMs);
    p.on('error', (e) => { clearTimeout(t); reject(e); });
    p.on('exit', () => {
      clearTimeout(t);
      const last = out.trim().split(/\r?\n/).pop();
      try { resolve(JSON.parse(last)); } catch { reject(new Error((err || out).trim().slice(0, 300) || 'yardımcı betik yanıt vermedi')); }
    });
  });
}

/* ---------------- smart redact ---------------- */
async function scanSensitive(file) {
  const { findSensitive, summarize } = require('./sensitive');
  const ocr = await runPs('redact.ps1', { SNAG_IN: file });
  const items = findSensitive(ocr);
  return { items, summary: summarize(items), ocr: ocr.ocr, faceOk: ocr.faceOk, lang: ocr.lang, errors: ocr.errors || [] };
}

/* Text recognition for the editor, which sends the picture as it looks after moves and text edits. */
async function scanText(dataURL) {
  const tmp = path.join(app.getPath('temp'), `kadraj-ocr-${process.pid}-${Date.now()}.png`);
  try {
    fs.writeFileSync(tmp, Buffer.from(dataURL.split(',')[1], 'base64'));
    const r = await runPs('redact.ps1', { SNAG_IN: tmp, SNAG_TEXTONLY: '1' });
    const failed = (r.errors || []).filter((x) => x !== 'no-ocr-language');
    return failed.length && !(r.lines || []).length ? { error: failed[0] } : { ocr: r.ocr, lines: r.lines || [] };
  } finally { fs.rmSync(tmp, { force: true }); }
}

/* ---------------- step capture ---------------- */
const GUIDE_DIR = path.join(CAPTURE_DIR, 'Kılavuzlar');
const exportedFiles = new Set();
let stepRec = null;

const CTYPE_WORDS = {
  Button: 'düğmesine', SplitButton: 'düğmesine', MenuItem: 'menü öğesine', TabItem: 'sekmesine',
  Hyperlink: 'bağlantısına', Edit: 'alanına', ComboBox: 'açılır listesine', CheckBox: 'onay kutusuna',
  RadioButton: 'seçeneğine', ListItem: 'öğesine', TreeItem: 'öğesine', DataItem: 'öğesine',
  MenuBar: 'menüsüne', Menu: 'menüsüne', ToolBar: 'araç çubuğuna', Slider: 'kaydırıcısına', Spinner: 'alanına',
};
function appLabel(ev) {
  const app = (ev.app || '').trim();
  const title = (ev.title || '').trim();
  if (app && app.length <= 40) return app;
  if (title) return title.split(/\s[-–—|]\s/).pop().trim().slice(0, 50);
  return '';
}
function stepText(ev, dbl) {
  const verb = ev.btn === 'R' ? 'sağ tıklayın' : dbl ? 'çift tıklayın' : 'tıklayın';
  const ct = String(ev.ctype || '').replace('ControlType.', '');
  let name = String(ev.name || '').replace(/\s+/g, ' ').trim();
  if (name === (ev.title || '').trim() || /^(Chrome Legacy Window|Desktop)$/i.test(name)) name = '';
  if (name && name.length <= 60 && ct !== 'Document' && ct !== 'Pane' && ct !== 'Window') {
    const w = CTYPE_WORDS[ct] || (ct === 'Text' ? 'yazısına' : 'öğesine');
    return `"${name}" ${w} ${verb}.`;
  }
  const app = appLabel(ev);
  return app ? `${app} penceresinde ${verb}.` : `Ekranda ${verb}.`;
}
function newGuideFolder() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const base = `Kılavuz_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
  let dir = path.join(GUIDE_DIR, base);
  let i = 2;
  while (fs.existsSync(dir)) dir = path.join(GUIDE_DIR, `${base}_${i++}`);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
// The helper writes screenshots to a temp folder. Only the ones that end up in a guide are copied to Pictures, by the
// app itself: ransomware protection (e.g. Avast) lets an unsigned app change only files it created there.
const STEP_TMP = path.join(app.getPath('temp'), 'kadraj-steps');
function removeStepTmp(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); return true; } catch (e) { console.error('step temp cleanup', e); return false; }
}
function stepStatus(msg) {
  if (!stepRec || stepRec.barWin.isDestroyed()) return;
  const last = stepRec.steps[stepRec.steps.length - 1];
  stepRec.barWin.webContents.send('steps:status', {
    count: stepRec.steps.length, paused: stepRec.paused, ready: !!stepRec.ready, last: last ? last.text : '', msg: msg || '',
  });
}
async function startStepCapture() {
  if (busy || rec || sc || stepRec) return;
  const wasVisible = !!(mainWin && mainWin.isVisible() && !mainWin.isMinimized());
  if (wasVisible) mainWin.hide();
  ensureDirs();
  fs.mkdirSync(STEP_TMP, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(STEP_TMP, 'rec-'));
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const barW = 470, barH = 60;
  const barWin = new BrowserWindow({
    x: Math.round(d.workArea.x + d.workArea.width / 2 - barW / 2), y: d.workArea.y + d.workArea.height - barH - 18,
    width: barW, height: barH, frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true,
    resizable: false, hasShadow: false, show: false,
    webPreferences: { preload: PRELOAD, backgroundThrottling: false },
  });
  barWin.setAlwaysOnTop(true, 'screen-saver');
  barWin.setContentProtection(true);   // keeps the bar out of the step screenshots
  barWin.loadFile(path.join(ROOT, 'renderer', 'steps.html'));
  barWin.once('ready-to-show', () => { barWin.showInactive(); if (!stepRec || !stepRec.ready) stepStatus('Hazır olunca tıklamaya başlayın'); else stepStatus(); });

  const { spawn } = require('child_process');
  const proc = spawn('powershell.exe', psArgs('steps.ps1'), { windowsHide: true, env: { ...process.env, SNAG_STEPDIR: tmp } });
  stepRec = { tmp, dir: null, barWin, proc, steps: [], paused: false, wasVisible, buf: '', started: Date.now() };
  const s = stepRec;
  proc.stdout.setEncoding('utf8');
  proc.stdout.on('data', (chunk) => {
    s.buf += chunk;
    let i;
    while ((i = s.buf.indexOf('\n')) >= 0) {
      const lineStr = s.buf.slice(0, i).trim();
      s.buf = s.buf.slice(i + 1);
      if (!lineStr) continue;
      let ev;
      try { ev = JSON.parse(lineStr); } catch { continue; }
      if (ev.ready) { s.ready = true; if (stepRec === s) stepStatus('Kaydediliyor: yapmak istediğiniz işlemi tıklayarak yapın'); continue; }
      onStepEvent(s, ev);
    }
  });
  proc.on('exit', () => { if (stepRec === s && !s.ending && !s.finishing) stepStatus('Tıklama izleyici durdu — "Bitti" ile kaydedin'); });
  tray.setToolTip('Kadraj — adımlar kaydediliyor (Ctrl+Shift+G ile bitir)');
}
function onStepEvent(s, ev) {
  const drop = () => { try { fs.unlinkSync(ev.file); } catch { /* ignore */ } };
  if (stepRec !== s || s.ending) return drop();
  // clicks on Kadraj's own control bar / main window are not steps
  const own = [s.barWin, mainWin].filter((w) => w && !w.isDestroyed()).map((w) => Number(w.getNativeWindowHandle().readBigUInt64LE(0)));
  if (own.includes(Number(ev.hwnd)) || s.paused) return drop();
  const prev = s.steps[s.steps.length - 1];
  const now = ev.t;
  if (prev && prev.ev.btn === ev.btn && now - prev.t < 550 && Math.hypot(prev.ev.x - ev.x, prev.ev.y - ev.y) < 8) {
    // second click of a double-click: keep the first screenshot, reword the step
    if (!prev.dbl) { prev.dbl = true; if (!prev.edited) prev.text = stepText(prev.ev, true); }
    drop();
    stepStatus();
    return;
  }
  const mon = ev.mon;
  const cl = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  let win = null;
  if (ev.win && ev.win.w > 40 && ev.win.h > 40) {
    const x1 = cl(ev.win.x - mon.x, 0, mon.w), y1 = cl(ev.win.y - mon.y, 0, mon.h);
    const x2 = cl(ev.win.x + ev.win.w - mon.x, 0, mon.w), y2 = cl(ev.win.y + ev.win.h - mon.y, 0, mon.h);
    // a maximised window or the desktop is the whole screen anyway
    if (x2 - x1 > 40 && y2 - y1 > 40 && !(x2 - x1 >= mon.w - 2 && y2 - y1 >= mon.h - 2)) win = { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
  }
  s.steps.push({
    t: now, ev, dbl: false,
    img: path.basename(ev.file),
    click: { x: ev.x - mon.x, y: ev.y - mon.y },
    win, view: win ? 'window' : 'full',
    text: stepText(ev, false),
    app: appLabel(ev),
  });
  stepStatus();
}
function endStepCapture() {
  const s = stepRec;
  if (!s) return null;
  s.ending = true;
  stepRec = null;
  try { s.proc.kill(); } catch { /* ignore */ }
  if (!s.barWin.isDestroyed()) s.barWin.destroy();
  tray.setToolTip('Kadraj');
  return s;
}
async function finishStepCapture() {
  const cur = stepRec;
  if (!cur || cur.finishing) return;
  cur.finishing = true;
  // let the helper describe clicks that are still queued, then exit on its own
  if (cur.proc.exitCode === null) {
    stepStatus('Kılavuz hazırlanıyor…');
    const done = new Promise((res) => cur.proc.once('close', res));
    try { cur.proc.stdin.end(); } catch { /* ignore */ }
    await Promise.race([done, sleep(8000)]);
  }
  if (stepRec !== cur) return;   // cancelled meanwhile
  const s = endStepCapture();
  await sleep(100);
  if (!s.steps.length) {
    removeStepTmp(s.tmp);
    showMain();
    mainWin.webContents.send('app:toast', 'Hiç tıklama kaydedilmedi');
    return;
  }
  const guide = {
    version: 1,
    title: 'Adım adım kılavuz',
    created: new Date().toISOString(),
    showMarkers: true,
    steps: s.steps.map((x) => ({ img: x.img, click: x.click, win: x.win, view: x.view, text: x.text, app: x.app, blur: [] })),
  };
  try {
    s.dir = newGuideFolder();
    for (const x of s.steps) fs.copyFileSync(path.join(s.tmp, x.img), path.join(s.dir, x.img));
    fs.writeFileSync(path.join(s.dir, 'guide.json'), JSON.stringify(guide, null, 2));
  } catch (e) {
    // keep the temp screenshots: they are the only copy
    console.error('guide save', e);
    showMain();
    dialog.showErrorBox('Kılavuz kaydedilemedi', `${e.message}\n\nAdım görüntüleri burada duruyor:\n${s.tmp}`);
    return;
  }
  removeStepTmp(s.tmp);
  showMain();
  mainWin.webContents.send('capture:new', { file: s.dir, guide: true });
}
function cancelStepCapture() {
  const s = endStepCapture();
  if (!s) return;
  setTimeout(() => removeStepTmp(s.tmp), 400);
  if (s.wasVisible) showMain();
}
function toggleStepCapture() { if (stepRec) finishStepCapture(); else startStepCapture(); }

function readGuide(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, 'guide.json'), 'utf8'));
}
const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function guideHtml(g, imgSrc) {
  const steps = g.steps.map((s, i) => `
  <section class="step">
    <div class="head"><span class="n">${i + 1}</span><p>${escHtml(s.text).replace(/\n/g, '<br>')}</p></div>
    ${s.png ? `<img src="${imgSrc(s, i)}" width="${s.w}" alt="Adım ${i + 1}">` : ''}
  </section>`).join('');
  return `<!doctype html>
<html lang="tr"><head><meta charset="utf-8"><title>${escHtml(g.title)}</title>
<style>
  body { font: 15px/1.55 "Segoe UI", system-ui, sans-serif; color: #1d1f27; max-width: 980px; margin: 40px auto; padding: 0 28px; }
  h1 { font-size: 28px; margin: 0 0 4px; }
  .sub { color: #7a7e8c; margin: 0 0 32px; font-size: 13px; }
  .step { margin: 0 0 40px; break-inside: avoid; page-break-inside: avoid; }
  .head { display: flex; gap: 12px; align-items: flex-start; margin-bottom: 12px; }
  .n { flex: none; width: 30px; height: 30px; border-radius: 50%; background: #e8492b; color: #fff; font-weight: 700;
       display: grid; place-items: center; font-size: 14px; margin-top: -2px; }
  .head p { margin: 2px 0 0; font-size: 16px; }
  img { max-width: 100%; height: auto; border: 1px solid #dfe1e8; border-radius: 6px; box-shadow: 0 4px 18px rgba(20,22,30,.08); }
  @media print { body { margin: 0 auto; } img { box-shadow: none; max-height: 19cm; width: auto; } }
</style></head>
<body><h1>${escHtml(g.title)}</h1><p class="sub">${escHtml(g.subtitle || '')}</p>${steps}
</body></html>`;
}
function guideMarkdown(g, imgPath) {
  let md = `# ${g.title}\n\n${g.subtitle ? `_${g.subtitle}_\n\n` : ''}`;
  g.steps.forEach((s, i) => {
    md += `## Adım ${i + 1}\n\n${s.text}\n\n`;
    if (s.png) md += `![Adım ${i + 1}](${imgPath(s, i)})\n\n`;
  });
  return md;
}
const safeName = (s) => String(s || 'Kılavuz').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Kılavuz';
async function exportGuide({ format, title, subtitle, steps }) {
  const g = {
    title: title || 'Kılavuz', subtitle,
    steps: steps.map((s) => {
      if (!s.dataURL) return { text: s.text };
      const img = nativeImage.createFromDataURL(s.dataURL);
      const sz = img.getSize();
      return { text: s.text, png: img.toPNG(), w: sz.width, h: sz.height };
    }),
  };
  const ext = { docx: 'docx', pdf: 'pdf', html: 'html', md: 'md' }[format];
  if (!ext) return null;
  const names = { docx: 'Word belgesi', pdf: 'PDF', html: 'Web sayfası', md: 'Markdown' };
  if (process.env.SNAG_SELFTEST) return writeGuideExport(format, g, path.join(process.env.SNAG_SELFTEST, `export.${ext}`));
  const r = await dialog.showSaveDialog(mainWin, {
    defaultPath: path.join(app.getPath('documents'), `${safeName(g.title)}.${ext}`),
    filters: [{ name: names[format], extensions: [ext] }],
  });
  if (r.canceled || !r.filePath) return null;
  const out = r.filePath;
  return writeGuideExport(format, g, out);
}
async function writeGuideExport(format, g, out) {
  if (format === 'docx') {
    fs.writeFileSync(out, require('./docx').buildDocx(g));
  } else if (format === 'html') {
    fs.writeFileSync(out, guideHtml(g, (s) => `data:image/png;base64,${s.png.toString('base64')}`));
  } else if (format === 'md') {
    const folderName = `${path.basename(out, path.extname(out))}_görseller`;
    const folder = path.join(path.dirname(out), folderName);
    fs.mkdirSync(folder, { recursive: true });
    g.steps.forEach((s, i) => { if (s.png) fs.writeFileSync(path.join(folder, `adim_${String(i + 1).padStart(2, '0')}.png`), s.png); });
    fs.writeFileSync(out, guideMarkdown(g, (s, i) => `${encodeURI(folderName)}/adim_${String(i + 1).padStart(2, '0')}.png`));
  } else if (format === 'pdf') {
    const tmp = path.join(app.getPath('temp'), `kadraj-guide-${Date.now()}.html`);
    fs.writeFileSync(tmp, guideHtml(g, (s) => `data:image/png;base64,${s.png.toString('base64')}`));
    const w = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
    try {
      await w.loadFile(tmp);
      const pdf = await w.webContents.printToPDF({
        pageSize: 'A4', printBackground: true, margins: { top: 0.6, bottom: 0.6, left: 0.5, right: 0.5 },
      });
      fs.writeFileSync(out, pdf);
    } finally {
      w.destroy();
      fs.rmSync(tmp, { force: true });
    }
  }
  return out;
}

/* ---------------- IPC ---------------- */
function setupIpc() {
  // overlay
  ipcMain.handle('overlay:init', (e) => {
    const shot = shotFor(e.sender);
    if (!shot) return null;
    return {
      img: `data:image/jpeg;base64,${shot.image.toJPEG(92).toString('base64')}`,
      mode: pending.mode,
      bounds: shot.display.bounds,
    };
  });
  ipcMain.on('overlay:ready', (e) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (w) { w.show(); w.focus(); }
  });
  ipcMain.on('overlay:cancel', () => {
    const wv = pending && pending.wasVisible;
    closeOverlays();
    busy = false;
    if (wv) showMain();
  });
  ipcMain.on('overlay:done', (e, rect) => {
    const p = pending;
    const shot = shotFor(e.sender);
    closeOverlays();
    busy = false;
    if (!p || !shot) return;
    const db = shot.display.bounds;
    const x = Math.max(0, Math.min(rect.x, db.width - 1));
    const y = Math.max(0, Math.min(rect.y, db.height - 1));
    const r = { x, y, width: Math.max(1, Math.min(rect.width, db.width - x)), height: Math.max(1, Math.min(rect.height, db.height - y)) };
    if (p.mode === 'video') return startRecording(shot, r, p.wasVisible);
    if (p.mode === 'scroll') return startScrollCapture(shot, r, p.wasVisible);
    const sz = shot.image.getSize();
    const kx = sz.width / db.width, ky = sz.height / db.height;
    const crop = shot.image.crop({
      x: Math.round(r.x * kx), y: Math.round(r.y * ky),
      width: Math.max(1, Math.round(r.width * kx)), height: Math.max(1, Math.round(r.height * ky)),
    });
    finishImage(crop, cursorObject(shot, p.cursor, p.point, r));
  });

  // app-triggered captures
  ipcMain.on('app:capture', (e, mode) => {
    if (mode === 'steps') startStepCapture();
    else startCapture(mode);
  });
  ipcMain.handle('capture:windows', async () => {
    const srcs = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 360, height: 220 } });
    return srcs
      .filter((s) => s.name && s.name !== 'Kadraj' && !s.thumbnail.isEmpty())
      .map((s) => ({ id: s.id, name: s.name, thumb: s.thumbnail.toDataURL() }));
  });
  ipcMain.handle('capture:window', async (e, id) => {
    const delay = captureDelay('window');
    if (delay) {
      if (busy || rec || sc || stepRec) return false;
      busy = true;
      mainWin.hide();
      const done = await countdown(delay);
      busy = false;
      if (!done) { showMain(); return 'cancelled'; }
    }
    const srcs = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 3840, height: 2400 } });
    const s = srcs.find((x) => x.id === id);
    if (!s || s.thumbnail.isEmpty()) { if (delay) showMain(); return false; }
    finishImage(s.thumbnail);
    return true;
  });

  // recording
  ipcMain.handle('rec:init', () => {
    if (!rec) return null;
    const d = rec.shot.display;
    return {
      rect: rec.rect,
      display: { width: d.bounds.width, height: d.bounds.height, scaleFactor: d.scaleFactor },
      fps: settings.fps, mic: settings.mic,
    };
  });
  ipcMain.handle('rec:save', (e, { data, ext }) => {
    ensureDirs();
    const file = newCapturePath(ext === 'mp4' ? 'mp4' : 'webm');
    fs.writeFileSync(file, Buffer.from(data));
    endRecording();
    showMain();
    mainWin.webContents.send('capture:new', { file });
    return file;
  });
  ipcMain.on('rec:cancel', () => {
    const wv = rec && rec.wasVisible;
    endRecording();
    if (wv) showMain();
  });

  // scrolling capture
  ipcMain.on('scroll:toggleAuto', () => {
    if (!sc || !sc.dir) return;
    sc.auto = !sc.auto;
    sc.unchanged = 0;
    scrollStatus(sc.auto ? 'Otomatik kaydırma açık' : 'Elle kaydırın, bitince "Bitti"ye basın');
  });
  ipcMain.on('scroll:dir', (e, dir) => beginScroll(String(dir)));
  ipcMain.on('scroll:finish', () => finishScroll());
  ipcMain.on('steps:pause', () => {
    if (!stepRec) return;
    stepRec.paused = !stepRec.paused;
    stepStatus(stepRec.paused ? 'Duraklatıldı — tıklamalar kaydedilmiyor' : 'Kaydediliyor');
  });
  ipcMain.on('steps:finish', () => finishStepCapture());
  ipcMain.on('steps:cancel', () => cancelStepCapture());

  // step guides
  ipcMain.handle('guide:load', (e, dir) => {
    if (!inCaptureDir(dir)) return null;
    try { return readGuide(dir); } catch { return null; }
  });
  ipcMain.handle('guide:image', (e, { dir, img }) => {
    const p = path.join(dir, path.basename(img));
    if (!inCaptureDir(p) || !fs.existsSync(p)) return null;
    return `data:image/png;base64,${fs.readFileSync(p).toString('base64')}`;
  });
  ipcMain.handle('guide:save', (e, { dir, guide }) => {
    if (!inCaptureDir(dir) || !fs.existsSync(path.join(dir, 'guide.json'))) return false;
    // drop images of deleted steps only when the guide is saved, so undo within a session keeps working
    fs.writeFileSync(path.join(dir, 'guide.json'), JSON.stringify(guide, null, 2));
    return true;
  });
  ipcMain.handle('guide:export', async (e, payload) => {
    try {
      const file = await exportGuide(payload);
      if (file) exportedFiles.add(file);
      return { file };
    } catch (err) { return { error: err.message }; }
  });
  ipcMain.on('guide:reveal', (e, file) => { if (exportedFiles.has(file) && fs.existsSync(file)) shell.showItemInFolder(file); });
  ipcMain.on('guide:open', (e, file) => {
    if (process.env.SNAG_SELFTEST) return;
    if (exportedFiles.has(file) && fs.existsSync(file)) shell.openPath(file);
  });
  ipcMain.on('scroll:cancel', () => { const s = endScroll(); if (s && s.wasVisible) showMain(); });

  // library
  ipcMain.handle('lib:list', () => {
    ensureDirs();
    const guides = [];
    if (fs.existsSync(GUIDE_DIR)) {
      for (const d of fs.readdirSync(GUIDE_DIR)) {
        const dir = path.join(GUIDE_DIR, d);
        const gj = path.join(dir, 'guide.json');
        if (!fs.existsSync(gj)) continue;
        try {
          const g = readGuide(dir);
          const st = fs.statSync(gj);
          const first = g.steps[0] && path.join(dir, path.basename(g.steps[0].img));
          guides.push({
            name: g.title, path: dir, type: 'guide', count: g.steps.length,
            url: first && fs.existsSync(first) ? `${pathToFileURL(first).href}?v=${Math.round(st.mtimeMs)}` : '',
            mtime: fs.statSync(dir).birthtimeMs || st.mtimeMs, size: 0,
          });
        } catch { /* skip broken guide */ }
      }
    }
    return fs.readdirSync(CAPTURE_DIR)
      .filter((f) => /\.(png|jpe?g|webm|mp4)$/i.test(f))
      .map((f) => {
        const p = path.join(CAPTURE_DIR, f);
        const st = fs.statSync(p);
        return {
          name: f, path: p, url: `${pathToFileURL(p).href}?v=${Math.round(st.mtimeMs)}`,
          type: /\.(webm|mp4)$/i.test(f) ? 'video' : 'image', mtime: st.mtimeMs, size: st.size,
        };
      })
      .concat(guides)
      .sort((a, b) => b.mtime - a.mtime);
  });
  ipcMain.handle('lib:delete', async (e, p) => {
    if (!inCaptureDir(p)) return false;
    await shell.trashItem(p);
    if (path.dirname(p) === GUIDE_DIR) return true;
    const m = metaPaths(p);
    for (const f of [m.json, m.orig]) if (fs.existsSync(f)) await shell.trashItem(f);
    return true;
  });
  ipcMain.on('lib:reveal', (e, p) => {
    ensureDirs();
    if (p && fs.existsSync(p)) shell.showItemInFolder(p);
    else shell.openPath(CAPTURE_DIR);
  });

  // documents
  ipcMain.handle('doc:load', (e, p) => {
    const m = metaPaths(p);
    let state = null;
    if (fs.existsSync(m.json) && fs.existsSync(m.orig)) {
      try { state = JSON.parse(fs.readFileSync(m.json, 'utf8')); } catch { state = null; }
    }
    const base = state ? m.orig : p;
    const ext = path.extname(base).toLowerCase();
    const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'image/png';
    return { dataUrl: `data:${mime};base64,${fs.readFileSync(base).toString('base64')}`, state };
  });
  ipcMain.handle('doc:save', (e, { path: p, dataURL, state, base }) => {
    if (!inCaptureDir(p) || !fs.existsSync(p)) return false;
    ensureDirs();
    const m = metaPaths(p);
    if (!fs.existsSync(m.orig)) {
      const ext = path.extname(p).toLowerCase();
      if (ext === '.png') fs.copyFileSync(p, m.orig);
      else fs.writeFileSync(m.orig, nativeImage.createFromPath(p).toPNG());
    }
    // rotating, resizing, cutting out or removing the background makes a new original
    if (typeof base === 'string' && base.startsWith('data:image/png;base64,')) fs.writeFileSync(m.orig, Buffer.from(base.split(',')[1], 'base64'));
    const buf = Buffer.from(dataURL.split(',')[1], 'base64');
    const ext = path.extname(p).toLowerCase();
    fs.writeFileSync(p, ext === '.png' ? buf : nativeImage.createFromBuffer(buf).toJPEG(92));
    fs.writeFileSync(m.json, JSON.stringify(state));
    return true;
  });
  ipcMain.handle('doc:saveAs', async (e, { dataURL, name }) => {
    const r = await dialog.showSaveDialog(mainWin, {
      defaultPath: path.join(app.getPath('desktop'), name || 'Kadraj.png'),
      filters: [{ name: 'PNG', extensions: ['png'] }, { name: 'JPEG', extensions: ['jpg'] }],
    });
    if (r.canceled || !r.filePath) return null;
    const img = nativeImage.createFromDataURL(dataURL);
    const ext = path.extname(r.filePath).toLowerCase();
    fs.writeFileSync(r.filePath, ext === '.jpg' || ext === '.jpeg' ? img.toJPEG(92) : img.toPNG());
    return r.filePath;
  });
  ipcMain.handle('file:saveCopy', async (e, p) => {
    if (!inCaptureDir(p)) return null;
    const ext = path.extname(p).slice(1);
    const r = await dialog.showSaveDialog(mainWin, {
      defaultPath: path.join(app.getPath('desktop'), path.basename(p)),
      filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
    });
    if (r.canceled || !r.filePath) return null;
    fs.copyFileSync(p, r.filePath);
    return r.filePath;
  });
  ipcMain.handle('redact:scan', async (e, { path: p, raw }) => {
    if (!inCaptureDir(p) || !fs.existsSync(p)) return { error: 'Dosya bulunamadı' };
    // the editor draws on the original image when the capture has saved annotations
    const m = metaPaths(p);
    const base = !raw && fs.existsSync(m.json) && fs.existsSync(m.orig) ? m.orig : p;
    try { return await scanSensitive(base); } catch (err) { return { error: err.message }; }
  });
  ipcMain.handle('redact:text', async (e, dataURL) => {
    try { return await scanText(String(dataURL)); } catch (err) { return { error: err.message }; }
  });
  ipcMain.on('clip:image', (e, dataURL) => clipboard.writeImage(nativeImage.createFromDataURL(dataURL)));
  ipcMain.on('clip:text', (e, text) => clipboard.writeText(String(text)));
  ipcMain.on('drag:start', (e, p) => {
    if (!inCaptureDir(p)) return;
    let icon = nativeImage.createFromPath(p);
    icon = icon.isEmpty() ? ICON.resize({ width: 64 }) : icon.resize({ width: 120 });
    e.sender.startDrag({ file: p, icon });
  });

  // settings
  ipcMain.handle('settings:get', () => ({
    settings, shortcuts: shortcutStatus, captureDir: CAPTURE_DIR,
    version: app.getVersion(), update: updateState, packaged: app.isPackaged,
  }));
  ipcMain.on('app:checkUpdate', () => checkUpdates(true));
  ipcMain.on('app:installUpdate', () => installUpdate());
  ipcMain.handle('settings:set', (e, patch) => changeSettings(patch));
}

/* ---------------- app lifecycle ---------------- */
app.on('second-instance', showMain);
app.whenReady().then(() => {
  app.setAppUserModelId('com.snagthat.app');
  loadSettings();
  // the exe name changed with the rename: point the Windows start-up entry at the current one
  if (app.isPackaged && settings.openAtLogin) app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] });
  ensureDirs();
  session.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
    if (!rec) return callback({});
    desktopCapturer.getSources({ types: ['screen'] })
      .then((srcs) => callback({ video: srcs.find((s) => s.id === rec.sourceId) || srcs[0] }))
      .catch(() => callback({}));
  });
  setupIpc();
  createMainWindow();
  createTray();
  registerShortcuts();
  setupUpdater();
  if (settings.cursor) ensureCursorHelper();
  if (process.env.SNAG_SELFTEST) {
    const tests = { scroll: runScrollTest, features: runFeatureTest };
    (tests[process.env.SNAG_SELFTEST_MODE] || runSelfTest)(process.env.SNAG_SELFTEST).catch((e) => {
      console.error('SELFTEST FAIL', e);
      try { fs.writeFileSync(path.join(process.env.SNAG_SELFTEST, 'error.txt'), String(e && e.stack)); } catch { /* ignore */ }
      app.exit(1);
    });
  }
});

/* Developer self-test for Step Capture (real clicks on a test window) and Smart Redact. */
async function runFeatureTest(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const result = { steps: null, exports: {}, guideRedact: null, editorRedact: null };
  const snap = async (w, name) => fs.writeFileSync(path.join(outDir, name), (await w.webContents.capturePage()).toPNG());
  await sleep(2000);
  mainWin.hide();
  const page = new BrowserWindow({ x: 90, y: 70, width: 780, height: 500, show: true, alwaysOnTop: true, autoHideMenuBar: true, title: 'Fatura Portalı' });
  page.removeMenu();
  await page.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(`<!doctype html><html><head><title>Fatura Portalı</title>
    <style>body{font:15px Segoe UI;margin:24px;background:#f5f6fa}button{font:inherit;padding:8px 16px;margin:6px}nav a{margin-right:16px}
    .card{background:#fff;border-radius:8px;padding:16px;margin-top:14px;line-height:1.8}</style></head><body>
    <nav><a href="#" id="lnk">Faturalarım</a><a href="#">Profil</a></nav>
    <div class="card">Müşteri: Deniz Kaya<br>E-posta: deniz.kaya@ornekfirma.com<br>Telefon: +90 533 765 43 21<br>
    Kart: 4539 1488 0343 6467</div>
    <button id="new">Yeni fatura</button><button id="save">Kaydet</button>
    <input id="note" aria-label="Açıklama" placeholder="Açıklama" style="font:inherit;padding:6px;width:220px"></body></html>`)}`);
  await sleep(800);
  const cb = page.getContentBounds();
  const pos = async (sel) => {
    const r = await page.webContents.executeJavaScript(`(() => { const b = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
    return screen.dipToScreenPoint({ x: Math.round(cb.x + r.x), y: Math.round(cb.y + r.y) });
  };
  ensureInputHelper();
  await inputProc.ready;
  const click = async (sel, btn = 'L', wait = 1800, times = 1) => {
    const p = await pos(sel);
    inputProc.stdin.write(`c ${p.x} ${p.y} ${btn}\n`.repeat(times));
    await sleep(wait);
  };

  // ---- Step Capture ----
  startStepCapture();
  const t0 = Date.now();
  while (Date.now() - t0 < 20000 && !(stepRec && stepRec.ready)) await sleep(50);
  result.readyMs = Date.now() - t0;
  // no pauses: clicks that arrive while the previous one is processed must not be lost
  await click('#lnk', 'L', 200);
  await click('#new', 'L', 200);
  await click('#save', 'L', 700, 2);   // double-click → one step
  await click('#note', 'R', 150);
  if (stepRec) await snap(stepRec.barWin, 'steps-bar.png');
  const live = stepRec;
  await finishStepCapture();
  result.liveSteps = live ? live.steps.map((s) => ({ text: s.text, ms: s.ev.ms, t: s.ev.t, dbl: s.dbl, name: s.ev.name, ctype: s.ev.ctype, view: s.view })) : null;
  await sleep(1500);
  const guides = fs.existsSync(GUIDE_DIR) ? fs.readdirSync(GUIDE_DIR).map((d) => path.join(GUIDE_DIR, d)) : [];
  const gdir = guides.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
  result.guideDir = gdir;
  result.steps = gdir ? readGuide(gdir).steps.map((s) => ({ text: s.text, view: s.view, win: s.win, click: s.click, img: s.img })) : null;
  result.files = gdir ? fs.readdirSync(gdir) : [];
  await snap(mainWin, 'guide-view.png');
  result.tmpLeft = live ? fs.existsSync(live.tmp) : null;

  // ---- exports from the guide view ----
  const wc = mainWin.webContents;
  for (const f of ['docx', 'pdf', 'html', 'md']) {
    result.exports[f] = await wc.executeJavaScript(`Guide.exportAs(${JSON.stringify(f)})`);
  }
  // ---- Smart Redact on all guide steps ----
  result.guideRedact = await wc.executeJavaScript('Guide.redactAll()');
  await sleep(2500);
  await snap(mainWin, 'guide-redacted.png');
  await wc.executeJavaScript('document.getElementById("guideView").scrollTop = 0');

  // ---- cancelling must leave no screenshots behind ----
  mainWin.hide();
  const guidesBefore = fs.readdirSync(GUIDE_DIR).length;
  await startStepCapture();
  const tc = Date.now();
  while (Date.now() - tc < 20000 && !(stepRec && stepRec.ready)) await sleep(50);
  await click('#new', 'L', 500);
  const cancelled = stepRec;
  const shotsBefore = fs.readdirSync(cancelled.tmp).length;
  cancelStepCapture();
  await sleep(1800);
  result.cancel = { shotsBefore, tmpLeft: fs.existsSync(cancelled.tmp), guidesAdded: fs.readdirSync(GUIDE_DIR).length - guidesBefore };
  page.destroy();

  // ---- Smart Redact in the image editor ----
  if (process.env.SNAG_TEST_IMAGE) {
    ensureDirs();
    const file = newCapturePath('png');
    fs.copyFileSync(process.env.SNAG_TEST_IMAGE, file);
    showMain();
    wc.send('capture:new', { file });
    await sleep(2500);
    await wc.executeJavaScript('document.querySelector("[data-tool=blur]").click()');
    await sleep(400);
    await snap(mainWin, 'editor-blur-tool.png');
    await wc.executeJavaScript('document.getElementById("pRedact").click()');
    const t2 = Date.now();
    let toastText = '';
    while (Date.now() - t2 < 30000) {
      toastText = await wc.executeJavaScript('document.getElementById("toast").textContent');
      if (/karartıldı|bulunamadı|Taranamadı/.test(toastText)) break;
      await sleep(400);
    }
    await sleep(1500);
    await snap(mainWin, 'editor-redacted.png');
    const meta = metaPaths(file).json;
    const state = fs.existsSync(meta) ? JSON.parse(fs.readFileSync(meta, 'utf8')) : null;
    result.editorRedact = { toast: toastText, blurObjects: state ? state.objects.filter((o) => o.type === 'blur').length : null, file };
  }
  fs.writeFileSync(path.join(outDir, 'features-result.json'), JSON.stringify(result, null, 2));
  // remove only what this test created
  if (live && gdir === live.dir) fs.rmSync(gdir, { recursive: true, force: true });
  if (result.editorRedact) {
    const m = metaPaths(result.editorRedact.file);
    for (const f of [result.editorRedact.file, m.json, m.orig]) fs.rmSync(f, { force: true });
  }
  quitting = true;
  app.exit(0);
}

/* Developer self-test for scrolling capture on a real long page with a sticky header, or with
   SNAG_SCROLL_DIR=right|left on a wide table with a frozen column. */
async function runScrollTest(outDir) {
  const dir = process.env.SNAG_SCROLL_DIR || 'down';
  fs.mkdirSync(outDir, { recursive: true });
  await sleep(1500);
  mainWin.hide();
  const page = new BrowserWindow({ x: 120, y: 60, width: 900, height: 640, show: true, alwaysOnTop: true, autoHideMenuBar: true });
  page.removeMenu();
  await page.loadFile(path.join(ROOT, 'scripts', dir === 'down' ? 'longpage.html' : 'widepage.html'));
  page.focus();
  await sleep(1200);
  const info = await page.webContents.executeJavaScript('({ sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight, sw: document.documentElement.scrollWidth, dpr: devicePixelRatio })');
  if (dir === 'left') await page.webContents.executeJavaScript('scrollTo(document.documentElement.scrollWidth, 0)');
  const cb = page.getContentBounds();
  const d = screen.getDisplayMatching(cb);
  const before = new Set(fs.readdirSync(CAPTURE_DIR));
  startCapture('scroll');
  await sleep(2500);
  const ov = pending && pending.shots.find((s) => s.display.id === d.id).win;
  const ow = ov.webContents;
  const a = [cb.x - d.bounds.x + 2, cb.y - d.bounds.y + 2];
  const b = [cb.x - d.bounds.x + cb.width - 2, cb.y - d.bounds.y + cb.height - 2];
  ow.sendInputEvent({ type: 'mouseDown', x: a[0], y: a[1], button: 'left', clickCount: 1 });
  for (let i = 1; i <= 10; i++) {
    ow.sendInputEvent({ type: 'mouseMove', x: Math.round(a[0] + (b[0] - a[0]) * i / 10), y: Math.round(a[1] + (b[1] - a[1]) * i / 10), modifiers: ['leftButtonDown'] });
    await sleep(15);
  }
  ow.sendInputEvent({ type: 'mouseUp', x: b[0], y: b[1], button: 'left', clickCount: 1 });
  const t0 = Date.now();
  await sleep(1500);
  if (sc) {
    fs.writeFileSync(path.join(outDir, 'scroll-choose.png'), (await sc.barWin.webContents.capturePage()).toPNG());
    await sc.barWin.webContents.executeJavaScript(`document.querySelector('[data-dir=${dir}]').click()`);
  }
  await sleep(3000);
  if (sc) fs.writeFileSync(path.join(outDir, 'scroll-bar.png'), (await sc.barWin.webContents.capturePage()).toPNG());
  let lastSc = sc;
  while ((sc || busy) && Date.now() - t0 < (dir === 'down' ? 120000 : 35000)) { if (sc) lastSc = sc; await sleep(300); }
  fs.writeFileSync(path.join(outDir, 'scroll-log.json'), JSON.stringify((lastSc && lastSc.log) || []));
  await sleep(1500);
  const added = fs.readdirSync(CAPTURE_DIR).filter((f) => !before.has(f) && f.endsWith('.png'));
  const result = { page: info, region: cb, scale: d.scaleFactor, seconds: (Date.now() - t0) / 1000, files: added };
  if (added[0]) {
    const img = nativeImage.createFromPath(path.join(CAPTURE_DIR, added[0]));
    result.size = img.getSize();
    result.expectedHeight = Math.round((info.sh - 4) * d.scaleFactor);
    result.expectedWidth = Math.round((info.sw - 4) * d.scaleFactor);
    fs.copyFileSync(path.join(CAPTURE_DIR, added[0]), path.join(outDir, 'scroll-full.png'));
    const sz = img.getSize();
    const parts = 4, ph = Math.ceil(sz.height / parts);
    for (let i = 0; i < parts; i++) {
      const piece = img.crop({ x: 0, y: i * ph, width: sz.width, height: Math.min(ph, sz.height - i * ph) });
      fs.writeFileSync(path.join(outDir, `scroll-part${i + 1}.png`), piece.toPNG());
    }
  }
  await snap0(mainWin, path.join(outDir, 'scroll-editor.png'));
  fs.writeFileSync(path.join(outDir, 'scroll-result.json'), JSON.stringify(result, null, 2));
  page.destroy();
  quitting = true;
  app.exit(0);
}
async function snap0(w, file) { fs.writeFileSync(file, (await w.webContents.capturePage()).toPNG()); }

/* Developer self-test: drives a real capture -> annotate -> record cycle and saves window snapshots. */
async function runSelfTest(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const snap = async (w, name) => fs.writeFileSync(path.join(outDir, name), (await w.webContents.capturePage()).toPNG());
  const drag = async (wc, a, b, steps = 8) => {
    wc.sendInputEvent({ type: 'mouseMove', x: a[0], y: a[1] });
    wc.sendInputEvent({ type: 'mouseDown', x: a[0], y: a[1], button: 'left', clickCount: 1 });
    for (let i = 1; i <= steps; i++) {
      const x = Math.round(a[0] + ((b[0] - a[0]) * i) / steps), y = Math.round(a[1] + ((b[1] - a[1]) * i) / steps);
      wc.sendInputEvent({ type: 'mouseMove', x, y, button: 'left', modifiers: ['leftButtonDown'] });
      await sleep(15);
    }
    wc.sendInputEvent({ type: 'mouseUp', x: b[0], y: b[1], button: 'left', clickCount: 1 });
    await sleep(120);
  };
  await sleep(2500);
  await snap(mainWin, '01-start.png');

  // region capture through the overlay
  startCapture('image');
  await sleep(2500);
  const ov = pending && pending.shots[0].win;
  if (!ov) throw new Error('overlay did not open');
  ov.webContents.sendInputEvent({ type: 'mouseMove', x: 300, y: 260 });
  await sleep(200);
  await snap(ov, '02-overlay.png');
  await drag(ov.webContents, [120, 90], [900, 560], 12);
  await sleep(2000);

  // annotate
  const wc = mainWin.webContents;
  const r = await wc.executeJavaScript('(() => { const b = document.getElementById("cv").getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; })()');
  const at = (fx, fy) => [Math.round(r.x + r.w * fx), Math.round(r.y + r.h * fy)];
  await drag(wc, at(0.15, 0.8), at(0.45, 0.45));                       // arrow (default tool)
  await wc.executeJavaScript('document.querySelector("[data-tool=rect]").click()');
  await drag(wc, at(0.5, 0.2), at(0.85, 0.55));
  await wc.executeJavaScript('document.querySelector("[data-tool=step]").click()');
  await drag(wc, at(0.55, 0.75), at(0.55, 0.75), 1);
  await drag(wc, at(0.7, 0.75), at(0.7, 0.75), 1);
  await wc.executeJavaScript('document.querySelector("[data-tool=blur]").click()');
  await drag(wc, at(0.05, 0.05), at(0.3, 0.25));
  await wc.executeJavaScript('document.querySelector("[data-tool=callout]").click()');
  await drag(wc, at(0.1, 0.55), at(0.1, 0.55), 1);
  await sleep(300);
  wc.insertText('Buraya tıklayın');
  await sleep(200);
  await wc.executeJavaScript('document.getElementById("textEdit").blur()');
  await sleep(1500);
  await snap(mainWin, '03-editor.png');

  // short region recording
  startCapture('video');
  await sleep(2500);
  const ov2 = pending && pending.shots[0].win;
  await drag(ov2.webContents, [200, 150], [840, 520], 10);
  await sleep(6500);
  if (rec) await snap(rec.barWin, '04-recbar.png');
  stopRecording();
  await sleep(4000);
  await snap(mainWin, '05-video.png');
  const files = fs.readdirSync(CAPTURE_DIR);
  fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify({ files }, null, 2));
  quitting = true;
  app.exit(0);
}
app.on('before-quit', () => { quitting = true; });
app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (inputProc && inputProc.exitCode === null) inputProc.kill();
  if (cursorProc && cursorProc.exitCode === null) cursorProc.kill();
  if (stepRec) { try { stepRec.proc.kill(); } catch { /* ignore */ } removeStepTmp(stepRec.tmp); }
});
app.on('window-all-closed', (e) => e.preventDefault());
