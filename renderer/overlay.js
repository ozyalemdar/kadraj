const c = document.getElementById('c');
const ctx = c.getContext('2d');
const hint = document.getElementById('hint');
const W = window.innerWidth, H = window.innerHeight, dpr = window.devicePixelRatio || 1;
c.width = W * dpr; c.height = H * dpr;
c.style.width = W + 'px'; c.style.height = H + 'px';

const ACCENT = '#ff5a36';
let img = null, mode = 'image', start = null, cur = null;
let mouse = { x: -100, y: -100 }, frameQueued = false;
let pix = null; // pixel reader for colour under cursor

(async () => {
  const d = await kadraj.invoke('overlay:init');
  if (!d) { kadraj.send('overlay:cancel'); return; }
  mode = d.mode;
  hint.innerHTML = {
    video: '<b>Video kaydı:</b> sürükleyerek alan seçin · tıklayın: tüm ekran · Esc: iptal',
    scroll: '<b>Kaydırmalı yakalama:</b> kaydırılacak içerik alanını seçin (menü/başlık dışında) · Esc: iptal',
  }[mode] || 'Sürükleyerek alan seçin · <b>tıklayın:</b> tüm ekran · Esc / sağ tık: iptal';
  img = new Image();
  img.onload = () => {
    const off = document.createElement('canvas');
    off.width = img.naturalWidth; off.height = img.naturalHeight;
    pix = off.getContext('2d', { willReadFrequently: true });
    pix.drawImage(img, 0, 0);
    draw();
    kadraj.send('overlay:ready');
  };
  img.src = d.img;
})();

function rectNow() {
  if (!start || !cur) return null;
  const x = Math.min(start.x, cur.x), y = Math.min(start.y, cur.y);
  return { x, y, w: Math.abs(cur.x - start.x), h: Math.abs(cur.y - start.y) };
}

function queue() {
  if (frameQueued) return;
  frameQueued = true;
  requestAnimationFrame(() => { frameQueued = false; draw(); });
}

function draw() {
  if (!img) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);
  ctx.drawImage(img, 0, 0, W, H);
  ctx.fillStyle = 'rgba(8, 10, 18, 0.5)';
  ctx.fillRect(0, 0, W, H);

  const r = rectNow();
  if (r && r.w > 0 && r.h > 0) {
    ctx.save();
    ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
    ctx.drawImage(img, 0, 0, W, H);
    ctx.restore();
    ctx.strokeStyle = mode === 'video' ? '#ff3b30' : ACCENT;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1);
    // corner grips
    ctx.fillStyle = ctx.strokeStyle;
    for (const [x, y] of [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]]) {
      ctx.fillRect(x - 3, y - 3, 6, 6);
    }
    // size label
    const label = `${Math.round(r.w * dpr)} × ${Math.round(r.h * dpr)}`;
    ctx.font = '600 12px "Segoe UI", sans-serif';
    const tw = ctx.measureText(label).width + 14;
    let ly = r.y - 26; if (ly < 4) ly = r.y + 6;
    ctx.fillStyle = 'rgba(18,19,24,.9)';
    roundRect(r.x, ly, tw, 20, 5); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
    ctx.fillText(label, r.x + 7, ly + 10.5);
  } else {
    // crosshair
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,.55)';
    ctx.setLineDash([5, 4]); ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, mouse.y + 0.5); ctx.lineTo(W, mouse.y + 0.5);
    ctx.moveTo(mouse.x + 0.5, 0); ctx.lineTo(mouse.x + 0.5, H);
    ctx.stroke();
    ctx.restore();
  }
  drawMagnifier();
}

function drawMagnifier() {
  if (mouse.x < 0 || !pix) return;
  const size = 128, zoom = 8, src = size / zoom;
  const k = img.naturalWidth / W;
  const ix = Math.floor(mouse.x * k), iy = Math.floor(mouse.y * k);
  let bx = mouse.x + 22, by = mouse.y + 22;
  if (bx + size > W - 8) bx = mouse.x - size - 22;
  if (by + size + 44 > H - 8) by = mouse.y - size - 66;

  ctx.save();
  ctx.beginPath(); ctx.arc(bx + size / 2, by + size / 2, size / 2, 0, Math.PI * 2); ctx.clip();
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#000'; ctx.fillRect(bx, by, size, size);
  ctx.drawImage(img, ix - src / 2, iy - src / 2, src, src, bx, by, size, size);
  ctx.strokeStyle = 'rgba(255,90,54,.9)'; ctx.lineWidth = 1;
  ctx.strokeRect(bx + size / 2 - zoom / 2, by + size / 2 - zoom / 2, zoom, zoom);
  ctx.restore();
  ctx.beginPath(); ctx.arc(bx + size / 2, by + size / 2, size / 2, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 2; ctx.stroke();

  const p = pix.getImageData(Math.min(ix, img.naturalWidth - 1), Math.min(iy, img.naturalHeight - 1), 1, 1).data;
  const hex = '#' + [p[0], p[1], p[2]].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase();
  const t1 = `${ix}, ${iy}`;
  ctx.font = '600 11px "Segoe UI", sans-serif';
  const lw = Math.max(ctx.measureText(t1).width, ctx.measureText(hex).width) + 34;
  const lx = bx + size / 2 - lw / 2, ly = by + size + 8;
  ctx.fillStyle = 'rgba(18,19,24,.92)'; roundRect(lx, ly, lw, 36, 6); ctx.fill();
  ctx.fillStyle = hex; ctx.fillRect(lx + 8, ly + 21, 10, 10);
  ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.strokeRect(lx + 8.5, ly + 21.5, 9, 9);
  ctx.fillStyle = '#fff'; ctx.textBaseline = 'top';
  ctx.fillText(t1, lx + 8, ly + 5);
  ctx.fillText(hex, lx + 24, ly + 20);
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

window.addEventListener('mousemove', (e) => {
  mouse = { x: e.clientX, y: e.clientY };
  if (start) cur = { x: e.clientX, y: e.clientY };
  hint.style.opacity = start ? '0' : '1';
  queue();
});
window.addEventListener('mouseleave', () => { mouse = { x: -100, y: -100 }; queue(); });
window.addEventListener('mousedown', (e) => {
  if (e.button === 2) { kadraj.send('overlay:cancel'); return; }
  if (e.button !== 0) return;
  start = { x: e.clientX, y: e.clientY }; cur = { ...start };
  queue();
});
window.addEventListener('mouseup', (e) => {
  if (e.button !== 0 || !start) return;
  const r = rectNow();
  start = null;
  if (!r || r.w < 4 || r.h < 4) kadraj.send('overlay:done', { x: 0, y: 0, width: W, height: H });
  else kadraj.send('overlay:done', { x: r.x, y: r.y, width: r.w, height: r.h });
});
window.addEventListener('contextmenu', (e) => e.preventDefault());
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') kadraj.send('overlay:cancel');
  if (e.key === 'Enter') kadraj.send('overlay:done', { x: 0, y: 0, width: W, height: H });
});
