const {
  app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, desktopCapturer,
  screen, nativeImage, clipboard, shell, dialog, session,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');
const { exec } = require('child_process');

if (!app.requestSingleInstanceLock()) app.quit();

const ROOT = __dirname;
const PRELOAD = path.join(ROOT, 'preload.js');
const ICON = nativeImage.createFromPath(path.join(ROOT, 'assets', 'icon.png'));
const TRAY_ICON = nativeImage.createFromPath(path.join(ROOT, 'assets', 'tray.png'));
const CAPTURE_DIR = path.join(app.getPath('pictures'), 'Snagthat');
const META_DIR = path.join(CAPTURE_DIR, '.snagthat');
const SETTINGS_FILE = path.join(app.getPath('userData'), 'settings.json');
const DEFAULTS = { copyToClipboard: true, delay: 3, mic: false, fps: 30, openAtLogin: false };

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
  const base = `Snag_${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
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

/* ---------------- windows ---------------- */
function createMainWindow() {
  mainWin = new BrowserWindow({
    width: 1320, height: 860, minWidth: 960, minHeight: 620,
    title: 'Snagthat', icon: ICON, show: false, backgroundColor: '#121318',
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
  log('INFO')(`Snagthat ${app.getVersion()} started`);
  autoUpdater.on('update-available', (info) => { updateState = { status: 'downloading', version: info.version, percent: 0 }; notifyUpdate(); });
  autoUpdater.on('download-progress', (p) => { updateState = { ...updateState, status: 'downloading', percent: Math.round(p.percent) }; notifyUpdate(); });
  autoUpdater.on('update-not-available', () => {
    updateState = { status: 'latest' }; notifyUpdate();
    if (manualCheck) dialog.showMessageBox({ type: 'info', title: 'Snagthat', message: `En güncel sürümü kullanıyorsunuz (${app.getVersion()}).` });
    manualCheck = false;
  });
  autoUpdater.on('error', (err) => {
    updateState = { status: 'error', message: err.message }; notifyUpdate();
    if (manualCheck) dialog.showMessageBox({ type: 'warning', title: 'Snagthat', message: 'Güncelleme denetlenemedi.', detail: err.message });
    manualCheck = false;
  });
  autoUpdater.on('update-downloaded', async (info) => {
    manualCheck = false;
    updateState = { status: 'ready', version: info.version }; notifyUpdate();
    if (process.env.SNAG_SELFTEST) return;
    const r = await dialog.showMessageBox({
      type: 'info', buttons: ['Şimdi yeniden başlat', 'Sonra'], defaultId: 0, cancelId: 1,
      title: 'Snagthat güncellemesi', message: `Snagthat ${info.version} hazır`,
      detail: 'Yeniden başlatınca yeni sürüm yüklenir. "Sonra" derseniz uygulamadan çıkarken otomatik yüklenir.',
    });
    if (r.response === 0) installUpdate();
  });
  setTimeout(() => checkUpdates(false), 5000);
  setInterval(() => checkUpdates(false), 4 * 3600 * 1000);
}
function checkUpdates(manual) {
  if (!autoUpdater) {
    if (manual) dialog.showMessageBox({ type: 'info', title: 'Snagthat', message: 'Güncelleme denetimi yalnızca kurulu sürümde çalışır.' });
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
    { label: 'Gecikmeli yakala', click: () => startCapture('image', { delay: settings.delay }) },
    { label: 'Video kaydı\tCtrl+Shift+R', click: () => startCapture('video') },
    { type: 'separator' },
    { label: 'Snagthat\'ı aç', click: showMain },
    { label: 'Yakalama klasörü', click: () => { ensureDirs(); shell.openPath(CAPTURE_DIR); } },
    { type: 'separator' },
    upd,
    { label: `Sürüm ${app.getVersion()}`, enabled: false },
    { label: 'Çıkış', click: () => { quitting = true; app.quit(); } },
  ]));
}

function createTray() {
  tray = new Tray(TRAY_ICON);
  tray.setToolTip('Snagthat');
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

async function startCapture(mode, opts = {}) {
  if (busy || rec || sc) return;
  busy = true;
  const wasVisible = !!(mainWin && mainWin.isVisible() && !mainWin.isMinimized());
  try {
    if (wasVisible) { mainWin.hide(); await sleep(300); }
    if (opts.delay) await countdown(opts.delay);
    const shots = await grabScreens();
    if (mode === 'fullscreen') {
      const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      const shot = shots.find((s) => s.display.id === d.id) || shots[0];
      busy = false;
      finishImage(shot.image);
      return;
    }
    pending = { mode, shots, wasVisible };
    const cursorDisplay = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    // create the overlay of the display under the cursor last so it ends up focused
    const isCur = (s) => (s.display.id === cursorDisplay.id ? 1 : 0);
    const ordered = [...shots].sort((a, b) => isCur(a) - isCur(b));
    for (const shot of ordered) createOverlay(shot);
  } catch (err) {
    busy = false;
    closeOverlays();
    if (wasVisible) showMain();
    dialog.showErrorBox('Snagthat', `Yakalama başarısız: ${err.message}`);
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

function finishImage(img) {
  ensureDirs();
  const file = newCapturePath('png');
  fs.writeFileSync(file, img.toPNG());
  if (settings.copyToClipboard) clipboard.writeImage(img);
  showMain();
  mainWin.webContents.send('capture:new', { file, copied: settings.copyToClipboard });
}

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
  await sleep(sec * 1000);
  w.destroy();
  await sleep(200);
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
  tray.setToolTip('Snagthat — kaydediliyor (Ctrl+Shift+R ile durdur)');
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
// delta follows Windows convention: negative scrolls down; 120 = one notch (fractions allowed)
function sendWheel(abs, delta) {
  const p = ensureInputHelper();
  if (p.exitCode !== null) return;
  const pt = screen.dipToScreenPoint({ x: Math.round(abs.x + abs.width / 2), y: Math.round(abs.y + abs.height / 2) });
  p.stdin.write(`w ${pt.x} ${pt.y} ${Math.round(delta)}\n`);
}

let sc = null;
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
    height: sc.stitcher ? sc.stitcher.totalHeight : 0, auto: sc.auto, msg: msg || '',
  });
}
async function startScrollCapture(shot, r, wasVisible) {
  const chrome = createRegionChrome(shot, r, 'scroll.html', 440, 56);
  sc = { ...chrome, shot, r, wasVisible, auto: true, stitcher: null, stopped: false, unchanged: 0, nomatch: 0 };
  tray.setToolTip('Snagthat — kaydırmalı yakalama (Esc ile bitir)');
  try { globalShortcut.register('Escape', () => finishScroll()); } catch { /* ignore */ }
  ensureInputHelper();
  await sleep(500);
  if (!sc) return;
  const { Stitcher } = require('./stitch');
  sc.stitcher = new Stitcher(await grabRegion(shot, r));
  scrollStatus('Sayfa otomatik kaydırılıyor… isterseniz kendiniz de kaydırabilirsiniz');
  await inputProc.ready;
  scrollLoop();
}
async function scrollLoop() {
  const s = sc;
  s.step = 120;        // current wheel delta (adapts to how far the page moves per step)
  s.lastDelta = 0;
  while (sc === s && !s.stopped) {
    if (s.auto) { s.lastDelta = s.step; sendWheel(s.abs, -s.step); } else s.lastDelta = 0;
    await sleep(s.auto ? 450 : 250);
    if (sc !== s || s.stopped) return;
    let res;
    let frame = null;
    try { frame = await grabRegion(s.shot, s.r); res = s.stitcher.add(frame); } catch (err) { res = { status: 'error', err: err.message }; }
    if (sc !== s || s.stopped) return;
    if (process.env.SNAG_SELFTEST) (s.log = s.log || []).push({ ...res, step: s.lastDelta });

    const H = s.stitcher.h;
    if (res.status === 'same') {
      if (s.auto && ++s.unchanged >= 3) { scrollStatus('Sayfanın sonuna ulaşıldı'); finishScroll(); return; }
    } else s.unchanged = 0;

    if (res.status === 'nomatch') {
      if (s.auto && s.lastDelta) {
        // overshot: go back the same amount, halve the step and let the next round retry
        sendWheel(s.abs, s.lastDelta);
        s.step = Math.max(15, Math.round(s.step / 2));
        await sleep(450);
        if (sc !== s || s.stopped) return;
        try { res = s.stitcher.add(await grabRegion(s.shot, s.r)); } catch { res = { status: 'error' }; }
        if (process.env.SNAG_SELFTEST) s.log.push({ ...res, step: -s.lastDelta, retry: true });
        if (res.status !== 'added') scrollStatus('Eşleşme aranıyor…');
      } else {
        scrollStatus('Hızlı kaydırıldı — biraz yukarı kaydırın, eşleşince devam eder');
      }
    }
    if (res.status === 'added') {
      if (s.auto && s.lastDelta > 0) {
        if (res.dy < H * 0.25) s.step = Math.min(720, Math.round(s.step * 1.5));
        else if (res.dy > H * 0.6) s.step = Math.max(15, Math.round(s.step * 0.7));
      }
      scrollStatus(s.auto ? 'Kaydırılıyor…' : 'Kaydırmaya devam edin, bitince "Bitti"ye basın');
    }
    if (s.stitcher.totalHeight >= MAX_SCROLL_HEIGHT) { scrollStatus('En fazla yüksekliğe ulaşıldı'); finishScroll(); return; }
  }
}function endScroll() {
  if (!sc) return null;
  const s = sc;
  s.stopped = true;
  sc = null;
  destroyChrome(s);
  globalShortcut.unregister('Escape');
  tray.setToolTip('Snagthat');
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
  tray.setToolTip('Snagthat');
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
    finishImage(crop);
  });

  // app-triggered captures
  ipcMain.on('app:capture', (e, mode) => {
    if (mode === 'delay') startCapture('image', { delay: settings.delay });
    else startCapture(mode);
  });
  ipcMain.handle('capture:windows', async () => {
    const srcs = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 360, height: 220 } });
    return srcs
      .filter((s) => s.name && s.name !== 'Snagthat' && !s.thumbnail.isEmpty())
      .map((s) => ({ id: s.id, name: s.name, thumb: s.thumbnail.toDataURL() }));
  });
  ipcMain.handle('capture:window', async (e, id) => {
    const srcs = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 3840, height: 2400 } });
    const s = srcs.find((x) => x.id === id);
    if (!s || s.thumbnail.isEmpty()) return false;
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
    if (!sc) return;
    sc.auto = !sc.auto;
    sc.unchanged = 0;
    scrollStatus(sc.auto ? 'Otomatik kaydırma açık' : 'Elle kaydırın, bitince "Bitti"ye basın');
  });
  ipcMain.on('scroll:finish', () => finishScroll());
  ipcMain.on('scroll:cancel', () => { const s = endScroll(); if (s && s.wasVisible) showMain(); });

  // library
  ipcMain.handle('lib:list', () => {
    ensureDirs();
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
      .sort((a, b) => b.mtime - a.mtime);
  });
  ipcMain.handle('lib:delete', async (e, p) => {
    if (!inCaptureDir(p)) return false;
    await shell.trashItem(p);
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
  ipcMain.handle('doc:save', (e, { path: p, dataURL, state }) => {
    if (!inCaptureDir(p) || !fs.existsSync(p)) return false;
    ensureDirs();
    const m = metaPaths(p);
    if (!fs.existsSync(m.orig)) {
      const ext = path.extname(p).toLowerCase();
      if (ext === '.png') fs.copyFileSync(p, m.orig);
      else fs.writeFileSync(m.orig, nativeImage.createFromPath(p).toPNG());
    }
    const buf = Buffer.from(dataURL.split(',')[1], 'base64');
    const ext = path.extname(p).toLowerCase();
    fs.writeFileSync(p, ext === '.png' ? buf : nativeImage.createFromBuffer(buf).toJPEG(92));
    fs.writeFileSync(m.json, JSON.stringify(state));
    return true;
  });
  ipcMain.handle('doc:saveAs', async (e, { dataURL, name }) => {
    const r = await dialog.showSaveDialog(mainWin, {
      defaultPath: path.join(app.getPath('desktop'), name || 'Snag.png'),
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
  ipcMain.on('clip:image', (e, dataURL) => clipboard.writeImage(nativeImage.createFromDataURL(dataURL)));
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
  ipcMain.handle('settings:set', (e, patch) => {
    settings = { ...settings, ...patch };
    saveSettings();
    if ('openAtLogin' in patch) {
      app.setLoginItemSettings({ openAtLogin: !!settings.openAtLogin, args: ['--hidden'] });
    }
    return settings;
  });
}

/* ---------------- app lifecycle ---------------- */
app.on('second-instance', showMain);
app.whenReady().then(() => {
  app.setAppUserModelId('com.snagthat.app');
  loadSettings();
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
  if (process.env.SNAG_SELFTEST) (process.env.SNAG_SELFTEST_MODE === 'scroll' ? runScrollTest : runSelfTest)(process.env.SNAG_SELFTEST).catch((e) => { console.error('SELFTEST FAIL', e); app.exit(1); });
});

/* Developer self-test for scrolling capture on a real long page with a sticky header. */
async function runScrollTest(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  await sleep(1500);
  mainWin.hide();
  const page = new BrowserWindow({ x: 120, y: 60, width: 900, height: 640, show: true, autoHideMenuBar: true });
  page.removeMenu();
  await page.loadFile(path.join(ROOT, 'scripts', 'longpage.html'));
  page.focus();
  await sleep(1200);
  const info = await page.webContents.executeJavaScript('({ sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight, dpr: devicePixelRatio })');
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
  await sleep(3000);
  if (sc) fs.writeFileSync(path.join(outDir, 'scroll-bar.png'), (await sc.barWin.webContents.capturePage()).toPNG());
  let lastSc = sc;
  while ((sc || busy) && Date.now() - t0 < 120000) { if (sc) lastSc = sc; await sleep(300); }
  fs.writeFileSync(path.join(outDir, 'scroll-log.json'), JSON.stringify((lastSc && lastSc.log) || []));
  await sleep(1500);
  const added = fs.readdirSync(CAPTURE_DIR).filter((f) => !before.has(f) && f.endsWith('.png'));
  const result = { page: info, region: cb, scale: d.scaleFactor, seconds: (Date.now() - t0) / 1000, files: added };
  if (added[0]) {
    const img = nativeImage.createFromPath(path.join(CAPTURE_DIR, added[0]));
    result.size = img.getSize();
    result.expectedHeight = Math.round((info.sh - 4) * d.scaleFactor);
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
});
app.on('window-all-closed', (e) => e.preventDefault());
