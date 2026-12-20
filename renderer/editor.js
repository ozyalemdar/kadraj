/* Kadraj annotation editor: object-based, non-destructive, autosaving. */
(function () {
  const cv = document.getElementById('cv');
  const ctx = cv.getContext('2d');
  const stage = document.getElementById('stage');
  const te = document.getElementById('textEdit');
  const tmp = document.createElement('canvas');
  const tctx = tmp.getContext('2d');

  const BOX = ['rect', 'ellipse', 'highlight', 'blur'];
  const DEFAULT_STYLES = {
    select: {},
    crop: {},
    arrow: { color: '#ff3b30', width: 6, shadow: true },
    line: { color: '#ff3b30', width: 4, shadow: true },
    rect: { color: '#ff3b30', width: 4, fill: false, shadow: true },
    ellipse: { color: '#ff3b30', width: 4, fill: false, shadow: true },
    text: { color: '#ff3b30', fontSize: 32, fill: false, shadow: true },
    callout: { color: '#ff3b30', fontSize: 26, fill: true, shadow: true },
    step: { color: '#ff3b30', fontSize: 26, shadow: true },
    highlight: { color: '#ffe600' },
    pen: { color: '#ff3b30', width: 4, shadow: false },
    blur: { width: 4, soft: true },
    cutout: { axis: 'y', seam: 'torn' },
    bg: { tol: 20 },
    smart: {},
    ocr: {},
  };
  let styles;
  try { styles = { ...DEFAULT_STYLES, ...JSON.parse(localStorage.getItem('snag.styles') || '{}') }; } catch { styles = { ...DEFAULT_STYLES }; }

  const S = {
    img: null, path: null, objects: [], crop: null, scale: 1, tool: 'arrow', sel: null,
    undo: [], redo: [], drag: null, editing: null, saveT: null, saving: null, lastPropT: 0, raf: false,
    boxes: null, boxKey: null, hover: null,
    ocr: null, picked: [],
    bases: new Map(), baseId: 0, baseN: 0, savedBase: 0, frame: null,
  };
  const handlers = {};
  const emit = (ev, ...a) => (handlers[ev] || []).forEach((f) => f(...a));

  /* ---------- geometry helpers ---------- */
  const k = () => cv.getBoundingClientRect().width / (S.crop ? outW() : 1) || 1;
  const norm = (o) => ({ x: Math.min(o.x, o.x + o.w), y: Math.min(o.y, o.y + o.h), w: Math.abs(o.w), h: Math.abs(o.h) });
  const font = (o, size = o.size) => `${o.weight || 600} ${size}px "${o.family || 'Segoe UI'}", "Segoe UI", "Segoe UI Emoji", sans-serif`;
  function hexToRgb(h) {
    const m = h.replace('#', '');
    const n = parseInt(m.length === 3 ? m.split('').map((c) => c + c).join('') : m, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const alpha = (h, a) => { const [r, g, b] = hexToRgb(h); return `rgba(${r},${g},${b},${a})`; };
  const contrast = (h) => { const [r, g, b] = hexToRgb(h); return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? '#16171d' : '#ffffff'; };
  function distSeg(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    let t = l2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  }
  function textMetrics(o) {
    ctx.save(); ctx.font = font(o);
    const lines = (o.text || ' ').split('\n');
    const lh = o.size * 1.25;
    const w = Math.max(o.size * 0.5, ...lines.map((l) => ctx.measureText(l || ' ').width));
    ctx.restore();
    const pad = o.fill ? o.size * 0.5 : 0;
    return { lines, lh, w, h: lines.length * lh, pad };
  }
  function bbox(o) {
    switch (o.type) {
      case 'arrow': case 'line':
        return { x: Math.min(o.x1, o.x2), y: Math.min(o.y1, o.y2), w: Math.abs(o.x2 - o.x1), h: Math.abs(o.y2 - o.y1) };
      case 'pen': {
        const xs = o.points.map((p) => p[0]), ys = o.points.map((p) => p[1]);
        const x = Math.min(...xs), y = Math.min(...ys);
        return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
      }
      case 'text': { const m = textMetrics(o); return { x: o.x, y: o.y, w: m.w + m.pad * 2, h: m.h + m.pad * 2 }; }
      case 'step': { const r = o.size * 0.8; return { x: o.x - r, y: o.y - r, w: r * 2, h: r * 2 }; }
      case 'cursor': return { x: o.x - o.hx * o.scale, y: o.y - o.hy * o.scale, w: o.w * o.scale, h: o.h * o.scale };
      default: return norm(o);
    }
  }
  function hit(o, p) {
    const tol = Math.max(7 / k(), (o.width || 0) / 2 + 3);
    if (o.type === 'arrow' || o.type === 'line') return distSeg(p, { x: o.x1, y: o.y1 }, { x: o.x2, y: o.y2 }) <= tol;
    if (o.type === 'pen') {
      for (let i = 1; i < o.points.length; i++) {
        if (distSeg(p, { x: o.points[i - 1][0], y: o.points[i - 1][1] }, { x: o.points[i][0], y: o.points[i][1] }) <= tol) return true;
      }
      return o.points.length === 1 && Math.hypot(p.x - o.points[0][0], p.y - o.points[0][1]) <= tol;
    }
    const b = bbox(o);
    if ((o.type === 'rect' || o.type === 'ellipse') && !o.fill) {
      const inside = p.x >= b.x - tol && p.x <= b.x + b.w + tol && p.y >= b.y - tol && p.y <= b.y + b.h + tol;
      const inner = p.x > b.x + tol && p.x < b.x + b.w - tol && p.y > b.y + tol && p.y < b.y + b.h - tol;
      if (o.type === 'ellipse') {
        const rx = b.w / 2, ry = b.h / 2, cx = b.x + rx, cy = b.y + ry;
        const d = Math.hypot((p.x - cx) / Math.max(rx, 1), (p.y - cy) / Math.max(ry, 1));
        return Math.abs(d - 1) * Math.min(rx, ry) <= tol || (rx < 20 && ry < 20 && d < 1);
      }
      return inside && !inner;
    }
    return p.x >= b.x - 2 && p.x <= b.x + b.w + 2 && p.y >= b.y - 2 && p.y <= b.y + b.h + 2;
  }
  function hitTest(p) {
    for (let i = S.objects.length - 1; i >= 0; i--) if (S.objects[i].type !== 'cut' && hit(S.objects[i], p)) return S.objects[i];
    return hitCut(p);
  }

  /* ---------- Smart Move ----------
     A 'cut' lifts the area sx,sy,w,h off the picture and shows it at x,y. Cuts are applied in order under all
     annotations, each one working on the result of the previous ones. A cut with `from` is a copy: it leaves no hole. */
  const base = document.createElement('canvas');
  const bctx = base.getContext('2d', { willReadFrequently: true });
  let lifted = new Map();
  let baseKey = null;
  const cuts = () => S.objects.filter((o) => o.type === 'cut');
  const srcRect = (o) => ({ x: o.sx, y: o.sy, w: o.w, h: o.h });
  const moved = (o) => !!(o.gone || o.from || Math.round(o.x) !== o.sx || Math.round(o.y) !== o.sy);
  function toCanvas(px, w, h) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').putImageData(new ImageData(px, w, h), 0, 0);
    return c;
  }
  // the picture with all moves applied; annotations (and blur) are drawn on top of this
  function baseImage() {
    const list = cuts();
    if (!list.some(moved)) return S.img;
    const key = JSON.stringify(list);
    if (key === baseKey) return base;
    const W = S.img.naturalWidth, H = S.img.naturalHeight;
    if (base.width !== W || base.height !== H) { base.width = W; base.height = H; }
    bctx.clearRect(0, 0, W, H);
    bctx.drawImage(S.img, 0, 0);
    const keep = new Map(), byId = {};
    let before = '';
    for (const o of list) {
      let l;
      if (o.from) l = byId[o.from];
      else {
        const kk = `${before}|${o.sx},${o.sy},${o.w},${o.h}`;
        l = lifted.get(kk);
        if (!l) {
          const r = Elements.lift(bctx.getImageData(o.sx - 1, o.sy - 1, o.w + 2, o.h + 2));
          l = { piece: toCanvas(r.piece, r.w, r.h), patch: toCanvas(r.patch, r.w, r.h) };
        }
        keep.set(kk, l);
        byId[o.id] = l;
        if (moved(o)) bctx.drawImage(l.patch, o.sx, o.sy);
      }
      if (l && moved(o) && !o.gone) bctx.drawImage(l.piece, Math.round(o.x), Math.round(o.y));
      if (moved(o)) before += JSON.stringify(o);
    }
    lifted = keep;
    baseKey = key;
    return base;
  }
  function hitCut(p) {
    const list = cuts();
    for (let i = list.length - 1; i >= 0; i--) {
      const o = list[i];
      if (!o.gone && Elements.inside(norm(o), p)) return o;
      if (!o.from && moved(o) && Elements.inside(srcRect(o), p)) return null; // a hole: whatever was here moved along
    }
    return null;
  }
  // moving something out from under a blur would reveal it
  const blurred = (r) => S.objects.some((o) => o.type === 'blur' && Elements.overlap(norm(o), r));
  function locked(o) {
    if (o.type !== 'cut' || !blurred(norm(o))) return false;
    emit('notice', 'Bu öğenin üzerinde bulanıklaştırma var. Taşımak için önce onu kaldırın.');
    return true;
  }
  function boxes() {
    const img = baseImage();
    const key = img === S.img ? 'img' : baseKey;
    if (S.boxKey !== key) {
      const W = S.img.naturalWidth, H = S.img.naturalHeight;
      S.boxKey = key;
      S.boxes = null;
      if (W * H <= Elements.MAX_PIXELS) {
        let g = bctx;
        if (img === S.img) {
          const c = document.createElement('canvas');
          c.width = W; c.height = H;
          g = c.getContext('2d', { willReadFrequently: true });
          g.drawImage(S.img, 0, 0);
        }
        S.boxes = Elements.detect(g.getImageData(0, 0, W, H), window.devicePixelRatio || 1);
      }
    }
    return S.boxes;
  }
  // unmoved selections have no effect on the picture; do not let them pile up
  const prune = () => {
    const used = new Set(cuts().map((o) => o.from));
    S.objects = S.objects.filter((o) => o.type !== 'cut' || moved(o) || used.has(o.id));
  };
  function addCut(r) {
    const x = Math.max(0, Math.round(r.x)), y = Math.max(0, Math.round(r.y));
    const w = Math.min(S.img.naturalWidth, Math.round(r.x + r.w)) - x, h = Math.min(S.img.naturalHeight, Math.round(r.y + r.h)) - y;
    if (w < 3 || h < 3) return null;
    if (blurred({ x, y, w, h })) { locked({ type: 'cut', x, y, w, h }); return null; }
    const o = { type: 'cut', id: nextCut(), sx: x, sy: y, w, h, x, y };
    S.objects.push(o); S.sel = o;
    return o;
  }
  /* ---------- text recognition ----------
     S.ocr holds the recognised lines and the moves that were in effect when the picture was scanned. Lines touched
     by a change since then are hidden, and come back when that change is undone. */
  const cutKey = (o) => JSON.stringify([o.sx, o.sy, o.w, o.h, Math.round(o.x), Math.round(o.y), o.from || 0, !!o.gone]);
  function textLines() {
    if (!S.ocr) return [];
    const now = cuts().filter(moved), keys = new Set(now.map(cutKey));
    const changedCuts = now.filter((o) => !S.ocr.keys.has(cutKey(o))).concat(S.ocr.cuts.filter((o) => !keys.has(cutKey(o))));
    return S.ocr.lines.filter((l) => !blurred(l.rect)
      && !changedCuts.some((o) => (!o.from && Elements.overlap(srcRect(o), l.rect)) || (!o.gone && Elements.overlap(norm(o), l.rect))));
  }
  const grow = (r, n) => ({ x: r.x - n, y: r.y - n, w: r.w + n * 2, h: r.h + n * 2 });
  const lineAt = (p) => textLines().find((l) => Elements.inside(grow(l.rect, 3), p)) || null;
  // same size, weight and place as the writing it replaces
  function matchText(line) {
    const W = S.img.naturalWidth, H = S.img.naturalHeight, g = grow(line.rect, 2);
    const x = Math.max(0, Math.floor(g.x)), y = Math.max(0, Math.floor(g.y));
    const w = Math.min(W, Math.ceil(g.x + g.w)) - x, h = Math.min(H, Math.ceil(g.y + g.h)) - y;
    const src = document.createElement('canvas');
    src.width = w; src.height = h;
    const sg = src.getContext('2d');
    sg.drawImage(baseImage(), -x, -y);
    const i = TextLines.ink(sg.getImageData(0, 0, w, h));
    if (!i) return null;
    let best = null;
    ctx.save();
    ctx.textBaseline = 'top';
    for (const family of ['Segoe UI', 'Arial']) {
      for (const weight of [400, 600, 700]) {
        ctx.font = font({ family, weight }, 100);
        const m = ctx.measureText(line.text);
        const size = (i.h / (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent)) * 100;
        const err = Math.abs(((m.actualBoundingBoxLeft + m.actualBoundingBoxRight) * size) / 100 - i.w) + (family === 'Arial' ? i.w * 0.01 : 0);
        if (size > 0 && (!best || err < best.err)) best = { err, family, weight, size, left: m.actualBoundingBoxLeft, asc: m.actualBoundingBoxAscent };
      }
    }
    ctx.restore();
    if (!best) return null;
    const size = Math.max(6, Math.round(best.size * 2) / 2);
    return {
      type: 'text', text: line.text, color: i.color, size, weight: best.weight, family: best.family, plain: true, fill: false, shadow: false,
      x: x + i.x + (best.left * size) / 100, y: y + i.y + (best.asc * size) / 100 - size * 0.08,
    };
  }
  const erase = (line) => { const o = addCut(grow(line.rect, 2)); if (o) o.gone = true; S.sel = null; return o; };
  function editLine(line) {
    const snap = snapshot();
    const o = matchText(line);
    if (!o || !erase(line)) return;
    S.picked = []; S.hover = null;
    o._replace = { snap, text: line.text };
    S.objects.push(o);
    startTextEdit(o);
  }
  const nextCut = () => cuts().reduce((m, o) => Math.max(m, o.id), 0) + 1;
  function handles(o) {
    if (o.type === 'arrow' || o.type === 'line') return [{ id: 'p1', x: o.x1, y: o.y1 }, { id: 'p2', x: o.x2, y: o.y2 }];
    if (BOX.includes(o.type) || o.type === 'cursor') {
      // a cursor is small: its handles sit outside it, so it can still be grabbed and moved
      if (o.type === 'cursor') { const b = bbox(o), m = 8 / k(); o = { x: b.x - m, y: b.y - m, w: b.w + m * 2, h: b.h + m * 2 }; }
      return [
        { id: 'tl', x: o.x, y: o.y }, { id: 'tr', x: o.x + o.w, y: o.y },
        { id: 'bl', x: o.x, y: o.y + o.h }, { id: 'br', x: o.x + o.w, y: o.y + o.h },
      ];
    }
    return [];
  }
  function handleAt(o, p) {
    const r = 8 / k();
    return handles(o).find((h) => Math.abs(h.x - p.x) <= r && Math.abs(h.y - p.y) <= r) || null;
  }
  function applyHandle(o, h, p) {
    if (o.type === 'cursor') {
      // keeps its shape: the corner opposite the handle stays put
      const b = bbox(o);
      const ax = h.id[1] === 'l' ? b.x + b.w : b.x, ay = h.id[0] === 't' ? b.y + b.h : b.y;
      const m = 8 / k();
      o.scale = Math.round(Math.min(8, Math.max(0.3, Math.max((Math.abs(p.x - ax) - m) / o.w, (Math.abs(p.y - ay) - m) / o.h))) * 100) / 100;
      const left = h.id[1] === 'l' ? ax - o.w * o.scale : ax, top = h.id[0] === 't' ? ay - o.h * o.scale : ay;
      o.x = left + o.hx * o.scale; o.y = top + o.hy * o.scale;
      return;
    }
    if (h.id === 'p1') { o.x1 = p.x; o.y1 = p.y; return; }
    if (h.id === 'p2') { o.x2 = p.x; o.y2 = p.y; return; }
    let x1 = o.x, y1 = o.y, x2 = o.x + o.w, y2 = o.y + o.h;
    if (h.id[0] === 't') y1 = p.y; else y2 = p.y;
    if (h.id[1] === 'l') x1 = p.x; else x2 = p.x;
    o.x = x1; o.y = y1; o.w = x2 - x1; o.h = y2 - y1;
  }
  function moveObj(o, dx, dy) {
    if (o.type === 'arrow' || o.type === 'line') { o.x1 += dx; o.y1 += dy; o.x2 += dx; o.y2 += dy; }
    else if (o.type === 'pen') o.points.forEach((p) => { p[0] += dx; p[1] += dy; });
    else { o.x += dx; o.y += dy; }
  }
  function isTiny(o) {
    if (o.type === 'arrow' || o.type === 'line') return Math.hypot(o.x2 - o.x1, o.y2 - o.y1) < 4;
    if (o.type === 'pen') return o.points.length < 2;
    return Math.abs(o.w) < 4 || Math.abs(o.h) < 4;
  }


  /* ---------- frame: border, edge effect and shadow around the picture ----------
     S.frame = { border, color, edge: 'none'|'torn'|'wave'|'saw', sides: 'trbl', shadow }. The frame lies outside
     the picture, so the canvas grows by pad() on every side; nothing of the screenshot is covered. */
  const frameOf = () => S.frame || {};
  const shadowSize = () => (frameOf().shadow ? Math.max(8, Math.round(Math.min(S.crop.w, S.crop.h) * 0.03)) : 0);
  const pad = () => (S.img ? (frameOf().border || 0) + shadowSize() * 2 : 0);
  const outW = () => S.crop.w + pad() * 2;
  const outH = () => S.crop.h + pad() * 2;
  const edgeAmp = (r) => Math.max(5, Math.round(Math.min(r.w, r.h) * 0.02));
  function rng(seed) {
    return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  // how far the edge comes in at distance t along a side of length len
  function edgeOffsets(type, len, amp, seed) {
    const out = [];
    if (type === 'torn') {
      const r = rng(seed);
      for (let t = 0; t < len; t += amp * (0.5 + r() * 0.8)) out.push([t, t === 0 ? 0 : r() * amp]);
    } else {
      const period = amp * (type === 'saw' ? 2.4 : 5);
      const n = Math.max(1, Math.round(len / period)), p = len / n;
      for (let t = 0; t < len; t += type === 'saw' ? p / 2 : p / 12) {
        const ph = (t % p) / p;
        out.push([t, type === 'saw' ? (ph < 0.5 ? ph * 2 : 2 - ph * 2) * amp : ((1 - Math.cos(ph * Math.PI * 2)) / 2) * amp]);
      }
    }
    out.push([len, 0]);
    return out;
  }
  // closed outline of r with the edge effect on the chosen sides
  function framePath(g, r, f, amp) {
    const sides = f.sides || 'trbl', type = f.edge || 'none';
    const corners = [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]];
    const inward = [[0, 1], [-1, 0], [0, -1], [1, 0]];
    g.beginPath();
    g.moveTo(r.x, r.y);
    'trbl'.split('').forEach((side, i) => {
      const [ax, ay] = corners[i], [bx, by] = corners[(i + 1) % 4];
      const len = Math.hypot(bx - ax, by - ay), dx = (bx - ax) / len, dy = (by - ay) / len;
      if (type === 'none' || !sides.includes(side)) { g.lineTo(bx, by); return; }
      for (const [t, o] of edgeOffsets(type, len, amp, i + 1)) g.lineTo(ax + dx * t + inward[i][0] * o, ay + dy * t + inward[i][1] * o);
    });
    g.closePath();
  }
  const hasFrame = () => { const f = frameOf(); return (f.border || 0) > 0 || f.shadow || (f.edge && f.edge !== 'none'); };

  /* ---------- whole-picture changes: rotate, flip, resize, cut out, background removal ----------
     Each one draws a new base picture. The old ones stay in S.bases, so undo can go back to them. Annotations
     follow the picture; moved Smart Move pieces are fixed into it first. */
  function loadImage(url) {
    return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
  }
  function useBase(id) {
    S.img = S.bases.get(id); S.baseId = id;
    baseKey = null; lifted = new Map(); S.boxes = null; S.boxKey = null; S.ocr = null; S.picked = []; S.hover = null;
  }
  function flatBase() {
    const W = S.img.naturalWidth, H = S.img.naturalHeight;
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(baseImage(), 0, 0);
    return { c, g, W, H };
  }
  function mapRect(M, r) {
    const a = M.pt(r.x, r.y), b = M.pt(r.x + r.w, r.y + r.h);
    return { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) };
  }
  function mapObj(o, M) {
    const f = M.f || 1;
    if (f !== 1) {
      if (o.width) o.width = Math.max(1, Math.round(o.width * f * 10) / 10);
      if (o.size) o.size = Math.max(6, Math.round(o.size * f * 2) / 2);
      if (o.type === 'cursor') o.scale = Math.round(o.scale * f * 100) / 100;
    }
    switch (o.type) {
      case 'arrow': case 'line': [o.x1, o.y1] = M.pt(o.x1, o.y1); [o.x2, o.y2] = M.pt(o.x2, o.y2); break;
      case 'pen': o.points = o.points.map((p) => M.pt(p[0], p[1])); break;
      case 'step': case 'cursor': [o.x, o.y] = M.pt(o.x, o.y); break;
      case 'text': {
        if (M.turns) { const r = mapRect(M, bbox({ ...o, size: o.size / f })); o.x = r.x; o.y = r.y; } else [o.x, o.y] = M.pt(o.x, o.y);
        break;
      }
      default: {
        const r = mapRect(M, norm(o));
        Object.assign(o, r);
        if (o.type === 'simple' && o.bar && M.bar) o.bar = M.bar(o.bar);
      }
    }
    return o;
  }
  async function reshape(canvas, M) {
    const snap = snapshot();
    const img = await loadImage(canvas.toDataURL('image/png'));
    const W = img.naturalWidth, H = img.naturalHeight;
    const objs = JSON.parse(JSON.stringify(S.objects.filter((o) => o.type !== 'cut'), bare))
      .filter((o) => !(M.drop && M.drop(bbox(o))))
      .map((o) => mapObj(o, M));
    let c = mapRect(M, S.crop);
    const x = Math.max(0, Math.round(c.x)), y = Math.max(0, Math.round(c.y));
    c = { x, y, w: Math.min(W, Math.round(c.x + c.w)) - x, h: Math.min(H, Math.round(c.y + c.h)) - y };
    if (c.w < 4 || c.h < 4) c = { x: 0, y: 0, w: W, h: H };
    S.undo.push(snap); if (S.undo.length > 150) S.undo.shift(); S.redo = [];
    const id = ++S.baseN;
    S.bases.set(id, img);
    useBase(id);
    S.objects = objs; S.crop = c; S.sel = null;
    render(); fit(); changed(); emit('sel');
  }
  function rotate(dir) {
    const { c: src, W, H } = flatBase();
    const c = document.createElement('canvas'); c.width = H; c.height = W;
    const g = c.getContext('2d');
    if (dir > 0) { g.translate(H, 0); g.rotate(Math.PI / 2); } else { g.translate(0, W); g.rotate(-Math.PI / 2); }
    g.drawImage(src, 0, 0);
    return reshape(c, dir > 0
      ? { turns: true, pt: (x, y) => [H - y, x], bar: (b) => ({ x: 1 - b.y - b.h, y: b.x, w: b.h, h: b.w }) }
      : { turns: true, pt: (x, y) => [y, W - x], bar: (b) => ({ x: b.y, y: 1 - b.x - b.w, w: b.h, h: b.w }) });
  }
  function flip(horizontal) {
    const { c: src, W, H } = flatBase();
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d');
    if (horizontal) { g.translate(W, 0); g.scale(-1, 1); } else { g.translate(0, H); g.scale(1, -1); }
    g.drawImage(src, 0, 0);
    return reshape(c, horizontal
      ? { turns: true, pt: (x, y) => [W - x, y], bar: (b) => ({ ...b, x: 1 - b.x - b.w }) }
      : { turns: true, pt: (x, y) => [x, H - y], bar: (b) => ({ ...b, y: 1 - b.y - b.h }) });
  }
  function resize(f) {
    const { c: src, W, H } = flatBase();
    const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(W * f)); c.height = Math.max(1, Math.round(H * f));
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    // shrink in halves for a clean result
    let cur = src, cw = W, ch = H;
    while (cw * 0.5 > c.width) {
      const t = document.createElement('canvas'); t.width = Math.round(cw * 0.5); t.height = Math.round(ch * 0.5);
      const tg = t.getContext('2d'); tg.imageSmoothingQuality = 'high'; tg.drawImage(cur, 0, 0, t.width, t.height);
      cur = t; cw = t.width; ch = t.height;
    }
    g.drawImage(cur, 0, 0, c.width, c.height);
    return reshape(c, { f, pt: (x, y) => [x * f, y * f] });
  }
  // takes out rows a..b (axis 'y') or columns a..b (axis 'x') and joins the rest, with a straight, torn or wavy seam
  function cutOut(axis, a, b, seam) {
    const { c: src, W, H } = flatBase();
    const along = axis === 'y' ? W : H, size = axis === 'y' ? H : W;
    a = Math.max(0, Math.round(a)); b = Math.min(size, Math.round(b));
    if (b - a < 2 || b - a >= size - 2) return Promise.resolve();
    const amp = seam && seam !== 'none' ? Math.max(5, Math.round(Math.min(W, H) * 0.012)) : 0;
    const gap = amp ? amp + 3 : 0, out = size - (b - a) + gap;
    const c = document.createElement('canvas');
    if (axis === 'y') { c.width = W; c.height = out; } else { c.width = out; c.height = H; }
    const g = c.getContext('2d');
    const offs = amp ? edgeOffsets(seam, along, amp, 9) : [[0, 0], [along, 0]];
    const P = (t, s) => (axis === 'y' ? [t, s] : [s, t]);
    // first piece: everything before a, its far edge shaped by the seam
    g.save(); g.beginPath(); g.moveTo(...P(0, 0)); g.lineTo(...P(along, 0));
    for (let i = offs.length - 1; i >= 0; i--) g.lineTo(...P(offs[i][0], a - offs[i][1]));
    g.closePath(); g.clip();
    if (axis === 'y') g.drawImage(src, 0, 0, W, a, 0, 0, W, a); else g.drawImage(src, 0, 0, a, H, 0, 0, a, H);
    g.restore();
    // second piece: everything after b, its near edge with the same seam
    g.save(); g.beginPath();
    offs.forEach(([t, o], i) => g[i ? 'lineTo' : 'moveTo'](...P(t, a + gap - o)));
    g.lineTo(...P(along, out)); g.lineTo(...P(0, out)); g.closePath(); g.clip();
    if (axis === 'y') g.drawImage(src, 0, b - amp, W, H - b + amp, 0, a + gap - amp, W, H - b + amp);
    else g.drawImage(src, b - amp, 0, W - b + amp, H, a + gap - amp, 0, W - b + amp, H);
    g.restore();
    const sh = (v) => (v < a ? v : v >= b ? v - (b - a) + gap : a + gap / 2);
    return reshape(c, {
      pt: (x, y) => (axis === 'y' ? [x, sh(y)] : [sh(x), y]),
      drop: (r) => (axis === 'y' ? r.y >= a && r.y + r.h <= b : r.x >= a && r.x + r.w <= b),
    });
  }
  // makes the colour at the seed points, and everything joined to it that is close enough, transparent
  function removeBackground(seeds, tol) {
    const { c, g, W, H } = flatBase();
    const id = g.getImageData(0, 0, W, H), d = id.data;
    const lim = Math.round(tol * 1.6);
    const seen = new Uint8Array(W * H), stack = [];
    let n = 0;
    for (const [sx, sy] of seeds) {
      const s0 = (sy * W + sx);
      if (seen[s0] || !d[s0 * 4 + 3]) continue;
      const r0 = d[s0 * 4], g0 = d[s0 * 4 + 1], b0 = d[s0 * 4 + 2];
      const near = (i) => Math.abs(d[i * 4] - r0) <= lim && Math.abs(d[i * 4 + 1] - g0) <= lim && Math.abs(d[i * 4 + 2] - b0) <= lim;
      stack.push(s0); seen[s0] = 1;
      while (stack.length) {
        const i = stack.pop();
        d[i * 4 + 3] = 0; n++;
        const x = i % W, y = (i - x) / W;
        for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, y > 0 ? i - W : -1, y < H - 1 ? i + W : -1]) {
          if (j >= 0 && !seen[j] && d[j * 4 + 3] && near(j)) { seen[j] = 1; stack.push(j); }
        }
      }
    }
    if (!n) return Promise.resolve(0);
    // soften the cut: half-transparent pixels along the new edge
    for (let i = 0; i < W * H; i++) {
      if (!d[i * 4 + 3]) continue;
      const x = i % W;
      const cut = (x > 0 && !d[(i - 1) * 4 + 3]) || (x < W - 1 && !d[(i + 1) * 4 + 3]) || (i >= W && !d[(i - W) * 4 + 3]) || (i + W < W * H && !d[(i + W) * 4 + 3]);
      if (cut && seen[i] === 0) d[i * 4 + 3] = 200;
    }
    g.putImageData(id, 0, 0);
    return reshape(c, { pt: (x, y) => [x, y] }).then(() => n);
  }
  function borderSeeds() {
    const { g, W, H } = flatBase();
    const d = g.getImageData(0, 0, W, H).data, ring = [];
    for (let x = 0; x < W; x++) ring.push([x, 0], [x, H - 1]);
    for (let y = 1; y < H - 1; y++) ring.push([0, y], [W - 1, y]);
    const at = ([x, y]) => (y * W + x) * 4;
    const med = [0, 1, 2].map((ch) => ring.map((p) => d[at(p) + ch]).sort((a, b) => a - b)[ring.length >> 1]);
    return ring.filter((p) => { const i = at(p); return Math.abs(d[i] - med[0]) + Math.abs(d[i + 1] - med[1]) + Math.abs(d[i + 2] - med[2]) < 30; });
  }

  /* ---------- Simplify: text becomes bars, pictures become flat blocks ---------- */
  function drawSimple(g, o) {
    const r = norm(o);
    g.fillStyle = o.bg;
    if (o.kind === 'block') { roundRect(g, r.x, r.y, r.w, r.h, Math.min(6, r.w / 4, r.h / 4)); g.fill(); return; }
    g.fillRect(r.x, r.y, r.w, r.h);
    if (!o.bar) return;
    const b = o.bar, h = r.h * b.h;
    g.fillStyle = o.color;
    roundRect(g, r.x + r.w * b.x, r.y + r.h * b.y, r.w * b.w, h, Math.min(h, r.w * b.w) / 2);
    g.fill();
  }
  const mix = (a, b, t) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.substr(i, 2), 16) * (1 - t) + parseInt(b.substr(i, 2), 16) * t).toString(16).padStart(2, '0')).join('')}`;
  function simplify(ocrLines) {
    const { g, W, H } = flatBase();
    const out = [];
    const lines = TextLines.toLines({ lines: ocrLines });
    for (const l of lines) {
      const r = grow(l.rect, 2);
      const x = Math.max(0, Math.floor(r.x)), y = Math.max(0, Math.floor(r.y));
      const w = Math.min(W, Math.ceil(r.x + r.w)) - x, h = Math.min(H, Math.ceil(r.y + r.h)) - y;
      if (w < 4 || h < 4) continue;
      const i = TextLines.ink(g.getImageData(x, y, w, h));
      if (!i) continue;
      const bh = Math.max(0.3, Math.min(0.7, (i.h * 0.62) / h));
      out.push({
        type: 'simple', kind: 'text', x, y, w, h, bg: i.background, color: mix(i.color, i.background, 0.35),
        bar: { x: i.x / w, y: (i.y + i.h / 2) / h - bh / 2, w: i.w / w, h: bh },
      });
    }
    // pictures: many different colours inside one detected box
    const texts = out.map(norm);
    for (const b of boxes() || []) {
      if (b.w < 40 || b.h < 30 || b.w * b.h > W * H * 0.5) continue;
      if (texts.some((t) => Elements.overlap(t, b))) continue;
      const step = Math.max(1, Math.floor(Math.sqrt((b.w * b.h) / 900)));
      const px = g.getImageData(b.x, b.y, b.w, b.h).data, seen = new Set(), sum = [0, 0, 0];
      let n = 0;
      for (let yy = 0; yy < b.h; yy += step) {
        for (let xx = 0; xx < b.w; xx += step) {
          const i = (yy * b.w + xx) * 4;
          seen.add(((px[i] >> 4) << 8) | ((px[i + 1] >> 4) << 4) | (px[i + 2] >> 4));
          sum[0] += px[i]; sum[1] += px[i + 1]; sum[2] += px[i + 2]; n++;
        }
      }
      if (seen.size < 90) continue;
      if (out.some((o) => o.kind === 'block' && Elements.overlap(norm(o), b))) continue;
      out.push({ type: 'simple', kind: 'block', x: b.x, y: b.y, w: b.w, h: b.h, bg: `#${sum.map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('')}` });
    }
    if (!out.length) return 0;
    pushUndo();
    S.objects = out.concat(S.objects);
    S.sel = null; changed(); emit('sel');
    return out.length;
  }

  /* ---------- drawing ---------- */
  function roundRect(g, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    g.beginPath();
    g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
  }
  function shadow(g, o) {
    if (!o.shadow) return;
    g.shadowColor = 'rgba(0,0,0,.38)'; g.shadowBlur = 8; g.shadowOffsetX = 2; g.shadowOffsetY = 3;
  }
  function drawArrow(g, o) {
    const ang = Math.atan2(o.y2 - o.y1, o.x2 - o.x1);
    const len = Math.hypot(o.x2 - o.x1, o.y2 - o.y1);
    const head = Math.min(len * 0.7, Math.max(16, o.width * 3.4));
    const hw = head * 0.62;
    const cos = Math.cos(ang), sin = Math.sin(ang);
    const bx = o.x2 - cos * head, by = o.y2 - sin * head;
    // tapered shaft + head as a single filled shape (one clean shadow)
    const tail = o.width * 0.35, neck = o.width * 0.5;
    g.fillStyle = o.color;
    g.beginPath();
    g.moveTo(o.x1 + sin * tail, o.y1 - cos * tail);
    g.lineTo(bx + sin * neck, by - cos * neck);
    g.lineTo(bx + sin * hw, by - cos * hw);
    g.lineTo(o.x2, o.y2);
    g.lineTo(bx - sin * hw, by + cos * hw);
    g.lineTo(bx - sin * neck, by + cos * neck);
    g.lineTo(o.x1 - sin * tail, o.y1 + cos * tail);
    g.closePath();
    g.lineJoin = 'round';
    g.fill();
  }
  function pixelate(g, o) {
    const r = norm(o);
    if (r.w < 1 || r.h < 1) return;
    if (o.soft) {
      // a real blur; the picture around the area is drawn along so the edges do not fade
      const rad = Math.max(2, (o.width || 4) * 2.5), m = Math.ceil(rad * 3);
      g.save();
      g.beginPath(); g.rect(r.x, r.y, r.w, r.h); g.clip();
      g.filter = `blur(${rad}px)`;
      g.drawImage(baseImage(), r.x - m, r.y - m, r.w + m * 2, r.h + m * 2, r.x - m, r.y - m, r.w + m * 2, r.h + m * 2);
      g.restore();
      return;
    }
    const block = Math.max(4, (o.width || 4) * 3);
    const tw = Math.max(1, Math.ceil(r.w / block)), th = Math.max(1, Math.ceil(r.h / block));
    tmp.width = tw; tmp.height = th;
    tctx.imageSmoothingEnabled = true;
    tctx.drawImage(baseImage(), r.x, r.y, r.w, r.h, 0, 0, tw, th);
    g.imageSmoothingEnabled = false;
    g.drawImage(tmp, 0, 0, tw, th, r.x, r.y, r.w, r.h);
    g.imageSmoothingEnabled = true;
  }
  function drawText(g, o) {
    const m = textMetrics(o);
    g.font = font(o);
    g.textBaseline = 'top';
    if (o.fill) {
      g.fillStyle = o.color;
      roundRect(g, o.x, o.y, m.w + m.pad * 2, m.h + m.pad * 2, o.size * 0.4);
      g.fill();
      g.shadowColor = 'transparent';
      g.fillStyle = contrast(o.color);
      m.lines.forEach((l, i) => g.fillText(l, o.x + m.pad, o.y + m.pad + i * m.lh + o.size * 0.08));
    } else {
      if (!o.plain) {
        g.lineJoin = 'round';
        g.lineWidth = Math.max(3, o.size / 6);
        g.strokeStyle = contrast(o.color);
        m.lines.forEach((l, i) => g.strokeText(l, o.x, o.y + i * m.lh + o.size * 0.08));
      }
      g.shadowColor = 'transparent';
      g.fillStyle = o.color;
      m.lines.forEach((l, i) => g.fillText(l, o.x, o.y + i * m.lh + o.size * 0.08));
    }
  }
  /* Mouse cursor: the real one from the capture (src) or a drawn arrow. Pictures are loaded before use (see loadCursors). */
  const cursorImgs = new Map();
  const ARROW = [[0, 0], [0, 16.5], [4, 12.7], [6.9, 19.3], [9.6, 18.2], [6.8, 11.6], [12, 11.6]];
  function loadCursors(list) {
    return Promise.all(list.filter((o) => o.type === 'cursor' && o.src && !cursorImgs.has(o.src)).map((o) => new Promise((res) => {
      const im = new Image();
      im.onload = () => { cursorImgs.set(o.src, im); res(); };
      im.onerror = res;
      im.src = o.src;
    })));
  }
  function drawCursor(g, o) {
    const b = bbox(o);
    const im = o.src && cursorImgs.get(o.src);
    if (im) { g.imageSmoothingQuality = 'high'; g.drawImage(im, b.x, b.y, b.w, b.h); return; }
    const s = b.w / 13;
    g.translate(b.x + s * 0.5, b.y + s * 0.5); g.scale(s, s);
    g.beginPath();
    ARROW.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.lineJoin = 'round'; g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 1;
    g.fill(); g.stroke();
  }
  function drawObj(g, o) {
    g.save();
    shadow(g, o);
    switch (o.type) {
      case 'arrow': drawArrow(g, o); break;
      case 'line':
        g.strokeStyle = o.color; g.lineWidth = o.width; g.lineCap = 'round';
        g.beginPath(); g.moveTo(o.x1, o.y1); g.lineTo(o.x2, o.y2); g.stroke();
        break;
      case 'rect': {
        const r = norm(o);
        if (o.fill) { g.fillStyle = alpha(o.color, 0.22); g.fillRect(r.x, r.y, r.w, r.h); }
        g.strokeStyle = o.color; g.lineWidth = o.width; g.lineJoin = 'round';
        roundRect(g, r.x, r.y, r.w, r.h, Math.min(6, o.width)); g.stroke();
        break;
      }
      case 'ellipse': {
        const r = norm(o);
        g.beginPath(); g.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
        if (o.fill) { g.fillStyle = alpha(o.color, 0.22); g.fill(); }
        g.strokeStyle = o.color; g.lineWidth = o.width; g.stroke();
        break;
      }
      case 'highlight': {
        const r = norm(o);
        g.globalCompositeOperation = 'multiply';
        g.fillStyle = alpha(o.color, 0.6);
        g.fillRect(r.x, r.y, r.w, r.h);
        break;
      }
      case 'blur': pixelate(g, o); break;
      case 'pen': {
        const pts = o.points;
        g.strokeStyle = o.color; g.lineWidth = o.width; g.lineCap = 'round'; g.lineJoin = 'round';
        g.beginPath(); g.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length - 1; i++) {
          const mx = (pts[i][0] + pts[i + 1][0]) / 2, my = (pts[i][1] + pts[i + 1][1]) / 2;
          g.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
        }
        const last = pts[pts.length - 1]; g.lineTo(last[0], last[1]);
        g.stroke();
        break;
      }
      case 'text': drawText(g, o); break;
      case 'cursor': drawCursor(g, o); break;
      case 'simple': drawSimple(g, o); break;
      case 'step': {
        const r = o.size * 0.8;
        g.fillStyle = o.color;
        g.beginPath(); g.arc(o.x, o.y, r, 0, Math.PI * 2); g.fill();
        g.shadowColor = 'transparent';
        g.lineWidth = Math.max(2, r * 0.12); g.strokeStyle = '#fff'; g.stroke();
        g.fillStyle = contrast(o.color);
        g.font = `700 ${o.size}px "Segoe UI", sans-serif`;
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText(String(o.n), o.x, o.y + o.size * 0.04);
        break;
      }
    }
    g.restore();
  }
  function drawSelection(o) {
    const kk = k();
    const b = bbox(o), pad = 5 / kk;
    ctx.save();
    ctx.strokeStyle = '#3ea6ff'; ctx.lineWidth = 1.5 / kk; ctx.setLineDash([5 / kk, 4 / kk]);
    if (o.type !== 'arrow' && o.type !== 'line') ctx.strokeRect(b.x - pad, b.y - pad, b.w + pad * 2, b.h + pad * 2);
    ctx.setLineDash([]);
    const hs = 9 / kk;
    for (const h of handles(o)) {
      ctx.fillStyle = '#fff'; ctx.fillRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
      ctx.strokeRect(h.x - hs / 2, h.y - hs / 2, hs, hs);
    }
    ctx.restore();
  }
  function cropRect(d) {
    const x1 = Math.max(0, Math.min(d.start.x, d.cur.x)), y1 = Math.max(0, Math.min(d.start.y, d.cur.y));
    const x2 = Math.min(S.img.naturalWidth, Math.max(d.start.x, d.cur.x)), y2 = Math.min(S.img.naturalHeight, Math.max(d.start.y, d.cur.y));
    return { x: Math.round(x1), y: Math.round(y1), w: Math.round(x2 - x1), h: Math.round(y2 - y1) };
  }

  function render(exporting) {
    if (!S.img) return;
    const c = S.crop, P = pad(), f = frameOf();
    if (cv.width !== outW()) cv.width = outW();
    if (cv.height !== outH()) cv.height = outH();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.translate(P - c.x, P - c.y);
    const framed = hasFrame();
    if (framed) {
      const b = f.border || 0, outer = { x: c.x - b, y: c.y - b, w: c.w + b * 2, h: c.h + b * 2 }, amp = edgeAmp(c);
      ctx.save();
      if (f.shadow) { const s = shadowSize(); ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = s; ctx.shadowOffsetX = s * 0.35; ctx.shadowOffsetY = s * 0.5; }
      framePath(ctx, outer, f, amp);
      ctx.fillStyle = b ? (f.color || '#1c1c1e') : '#fff';
      ctx.fill();
      ctx.restore();
      ctx.save();
      framePath(ctx, c, f, amp);
      ctx.clip();
      if (!b) ctx.clearRect(c.x, c.y, c.w, c.h);
    }
    ctx.drawImage(baseImage(), 0, 0);
    for (const o of S.objects) if (o !== S.editing) drawObj(ctx, o);
    if (S.drag && S.drag.temp) drawObj(ctx, S.drag.temp);
    if (framed) ctx.restore();
    if (!exporting) {
      if (S.drag && S.drag.type === 'band') {
        const r = bandRect(S.drag);
        ctx.save();
        ctx.fillStyle = 'rgba(255,59,48,.22)'; ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeStyle = '#ff3b30'; ctx.lineWidth = 1.5 / k(); ctx.setLineDash([6 / k(), 4 / k()]);
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        ctx.restore();
      }
      if (S.sel && S.objects.includes(S.sel) && S.sel !== S.editing) drawSelection(S.sel);
      if (S.tool === 'ocr' && S.ocr) {
        const kk = k();
        ctx.save();
        ctx.lineWidth = 1 / kk;
        for (const l of textLines()) {
          const r = grow(l.rect, 2), on = S.picked.includes(l);
          ctx.fillStyle = on ? 'rgba(62,166,255,.34)' : l === S.hover ? 'rgba(62,166,255,.2)' : 'rgba(62,166,255,.07)';
          ctx.fillRect(r.x, r.y, r.w, r.h);
          ctx.strokeStyle = on || l === S.hover ? '#3ea6ff' : 'rgba(62,166,255,.45)';
          ctx.strokeRect(r.x, r.y, r.w, r.h);
        }
        ctx.restore();
      }
      const frame = S.drag && S.drag.type === 'area' ? cropRect(S.drag) : S.tool === 'smart' && !S.drag ? S.hover : null;
      if (frame) {
        ctx.save();
        ctx.fillStyle = 'rgba(62,166,255,.14)'; ctx.fillRect(frame.x, frame.y, frame.w, frame.h);
        ctx.strokeStyle = '#3ea6ff'; ctx.lineWidth = 1.5 / k();
        ctx.strokeRect(frame.x, frame.y, frame.w, frame.h);
        ctx.restore();
      }
      if (S.drag && S.drag.type === 'crop') {
        const r = cropRect(S.drag);
        ctx.save();
        ctx.fillStyle = 'rgba(0,0,0,.55)';
        ctx.beginPath(); ctx.rect(c.x, c.y, c.w, c.h); ctx.rect(r.x, r.y, r.w, r.h); ctx.fill('evenodd');
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5 / k(); ctx.setLineDash([6 / k(), 4 / k()]);
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        ctx.restore();
      }
    }
  }
  function requestRender() {
    if (S.raf) return;
    S.raf = true;
    requestAnimationFrame(() => { S.raf = false; render(); });
  }

  /* ---------- view ---------- */
  function applyScale() {
    if (!S.img) return;
    const dpr = window.devicePixelRatio || 1;
    const kk = S.scale / dpr;
    cv.style.width = `${outW() * kk}px`;
    cv.style.height = `${outH() * kk}px`;
    if (S.editing) positionTextarea(S.editing);
    emit('zoom', S.scale);
  }
  function fit() {
    if (!S.img) return;
    const dpr = window.devicePixelRatio || 1;
    const aw = Math.max(100, stage.clientWidth - 72), ah = Math.max(100, stage.clientHeight - 72);
    // very tall images (scrolling captures) fit to width and scroll vertically
    const tall = outH() / outW() > 2.5 && outH() > ah * 2;
    const kfit = tall ? aw / outW() : Math.min(aw / outW(), ah / outH());
    S.scale = Math.min(1, kfit * dpr);
    S.autoFit = true;
    applyScale();
  }
  function zoom(f, absolute) {
    if (!S.img) return;
    S.scale = Math.max(0.05, Math.min(8, absolute ? f : S.scale * f));
    S.autoFit = false;
    applyScale();
  }

  /* ---------- undo / state ---------- */
  // fields starting with _ only live while a text is being edited
  const bare = (k, v) => (k[0] === '_' ? undefined : v);
  const snapshot = () => JSON.stringify({ objects: S.objects, crop: S.crop, frame: S.frame, base: S.baseId }, bare);
  function pushUndo() {
    S.undo.push(snapshot());
    if (S.undo.length > 150) S.undo.shift();
    S.redo = [];
  }
  function restore(json) {
    const s = JSON.parse(json);
    const cropChanged = JSON.stringify(s.crop) !== JSON.stringify(S.crop) || JSON.stringify(s.frame || null) !== JSON.stringify(S.frame);
    if (s.base !== undefined && s.base !== S.baseId && S.bases.has(s.base)) useBase(s.base);
    S.objects = s.objects; S.crop = s.crop; S.frame = s.frame || null; S.sel = null; S.hover = null; S.picked = [];
    if (cropChanged) { render(); fit(); }
    changed();
    emit('sel');
  }
  function undo() { if (!S.undo.length) return; S.redo.push(snapshot()); restore(S.undo.pop()); }
  function redo() { if (!S.redo.length) return; S.undo.push(snapshot()); restore(S.redo.pop()); }

  function changed() {
    render();
    emit('change');
    clearTimeout(S.saveT);
    S.saveT = setTimeout(save, 700);
  }
  function exportDataURL() {
    render(true);
    const url = cv.toDataURL('image/png');
    render();
    return url;
  }
  async function save() {
    clearTimeout(S.saveT); S.saveT = null;
    if (!S.path || !S.img) return;
    const p = S.path;
    const state = JSON.parse(snapshot());
    delete state.base;
    let baseURL;
    if (S.baseId !== S.savedBase) {
      const c = document.createElement('canvas'); c.width = S.img.naturalWidth; c.height = S.img.naturalHeight;
      c.getContext('2d').drawImage(S.img, 0, 0);
      baseURL = c.toDataURL('image/png');
      S.savedBase = S.baseId;
    }
    S.saving = snag.invoke('doc:save', { path: p, dataURL: exportDataURL(), state, base: baseURL });
    await S.saving;
    S.saving = null;
    emit('saved', p);
  }
  async function flushSave() {
    if (S.editing) commitText();
    if (S.saveT) await save();
    else if (S.saving) await S.saving;
  }

  /* ---------- text editing ---------- */
  function positionTextarea(o) {
    const kk = k();
    const m = textMetrics(o);
    te.style.left = `${cv.offsetLeft + (o.x - S.crop.x + pad() + m.pad) * kk}px`;
    te.style.top = `${cv.offsetTop + (o.y - S.crop.y + pad() + m.pad) * kk}px`;
    te.style.font = font(o, o.size * kk);
    te.style.lineHeight = '1.25';
    te.style.color = o.fill ? contrast(o.color) : o.color;
    te.style.background = o.fill ? o.color : 'rgba(255,255,255,.85)';
    autoSize();
  }
  function autoSize() {
    te.style.height = 'auto';
    te.style.width = 'auto';
    te.style.height = `${te.scrollHeight + 2}px`;
    te.style.width = `${Math.max(140, te.scrollWidth + 24)}px`;
  }
  function startTextEdit(o, p, callout) {
    if (!o) {
      const st = styles[callout ? 'callout' : 'text'];
      o = { type: 'text', x: p.x, y: p.y, text: '', color: st.color, size: st.fontSize, fill: !!st.fill, shadow: !!st.shadow, _new: true };
    }
    S.editing = o; S.sel = o;
    te.value = o.text;
    te.style.display = 'block';
    positionTextarea(o);
    render();
    setTimeout(() => { te.focus(); te.select(); }, 0);
    emit('sel');
  }
  function commitText() {
    const o = S.editing;
    if (!o) return;
    S.editing = null;
    te.style.display = 'none';
    const text = te.value.replace(/\s+$/, '');
    if (o._replace) {
      const { snap, text: was } = o._replace;
      delete o._replace;
      if (text === was) { S.objects = JSON.parse(snap).objects; S.sel = null; } else {
        S.undo.push(snap); S.redo = [];
        o.text = text;
        if (!text) { S.objects = S.objects.filter((x) => x !== o); S.sel = null; }
      }
      changed(); emit('sel');
      return;
    }
    if (o._new) {
      delete o._new;
      if (text) { pushUndo(); o.text = text; S.objects.push(o); S.sel = o; changed(); }
      else { S.sel = null; render(); }
    } else if (!text) {
      pushUndo(); S.objects = S.objects.filter((x) => x !== o); S.sel = null; changed();
    } else if (text !== o.text) {
      pushUndo(); o.text = text; changed();
    } else render();
    emit('sel');
  }
  te.addEventListener('input', autoSize);
  te.addEventListener('blur', commitText);
  te.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); te.blur(); }
  });

  /* ---------- pointer ---------- */
  function docPoint(e) {
    const r = cv.getBoundingClientRect();
    const kk = r.width / outW();
    return { x: (e.clientX - r.left) / kk - pad() + S.crop.x, y: (e.clientY - r.top) / kk - pad() + S.crop.y };
  }
  function bandRect(d) {
    const c = S.crop, a = Math.min(d.start, d.cur), b = Math.max(d.start, d.cur);
    return d.axis === 'y' ? { x: c.x, y: a, w: c.w, h: b - a } : { x: a, y: c.y, w: b - a, h: c.h };
  }
  const nextStep = () => S.objects.filter((o) => o.type === 'step').reduce((m, o) => Math.max(m, o.n), 0) + 1;

  cv.addEventListener('pointerdown', (e) => {
    if (!S.img || e.button !== 0) return;
    if (S.editing) { te.blur(); return; }
    const p = docPoint(e);
    cv.setPointerCapture(e.pointerId);
    const t = S.tool;

    if (S.sel && S.objects.includes(S.sel)) {
      const h = handleAt(S.sel, p);
      if (h) { S.drag = { type: 'handle', h, snap: snapshot(), moved: false }; return; }
    }
    if (t === 'ocr') {
      // writing that was already replaced is a normal text object
      const o = hitTest(p);
      if (o && o.type === 'text') { S.picked = []; startTextEdit(o); return; }
      const l = lineAt(p);
      S.sel = null; S.hover = null;
      if (!l) S.picked = [];
      else if (e.ctrlKey || e.shiftKey) S.picked = S.picked.includes(l) ? S.picked.filter((q) => q !== l) : S.picked.concat(l);
      else S.picked = [l];
      S.drag = { type: 'lines', start: p, cur: p, moved: false };
      render(); emit('sel');
      return;
    }
    if (t === 'smart') {
      const snap = snapshot();
      prune();
      S.hover = null;
      let o = hitCut(p), isNew = false;
      if (o && locked(o)) { S.sel = null; render(); emit('sel'); return; }
      if (!o) {
        const el = Elements.pick(boxes(), p, e.altKey);
        if (!el) { S.sel = null; S.drag = { type: 'area', start: p, cur: p, snap }; render(); emit('sel'); return; }
        o = addCut(el); isNew = true;
      }
      S.sel = o;
      if (o) S.drag = { type: 'move', last: p, snap, moved: false, isNew };
      render(); emit('sel');
      return;
    }
    if (t === 'select') {
      const o = hitTest(p);
      S.sel = o;
      if (o && !locked(o)) S.drag = { type: 'move', last: p, snap: snapshot(), moved: false };
      render(); emit('sel');
      return;
    }
    if (t === 'crop') { S.drag = { type: 'crop', start: p, cur: p }; render(); return; }
    if (t === 'cutout') {
      const axis = styles.cutout.axis === 'x' ? 'x' : 'y';
      S.sel = null;
      S.drag = { type: 'band', axis, start: p[axis], cur: p[axis] }; render(); emit('sel');
      return;
    }
    if (t === 'bg') {
      const x = Math.floor(p.x), y = Math.floor(p.y);
      if (x >= 0 && y >= 0 && x < S.img.naturalWidth && y < S.img.naturalHeight) {
        removeBackground([[x, y]], styles.bg.tol).then((n) => { if (!n) emit('notice', 'Bu nokta zaten saydam.'); });
      }
      return;
    }
    if (t === 'text' || t === 'callout') {
      const o = hitTest(p);
      if (o && o.type === 'text') startTextEdit(o);
      else startTextEdit(null, p, t === 'callout');
      return;
    }
    const st = styles[t] || {};
    if (t === 'step') {
      pushUndo();
      const o = { type: 'step', x: p.x, y: p.y, n: nextStep(), color: st.color, size: st.fontSize, shadow: !!st.shadow };
      S.objects.push(o); S.sel = o; changed(); emit('sel');
      return;
    }
    let o = null;
    if (t === 'arrow' || t === 'line') o = { type: t, x1: p.x, y1: p.y, x2: p.x, y2: p.y, color: st.color, width: st.width, shadow: !!st.shadow };
    else if (t === 'rect' || t === 'ellipse') o = { type: t, x: p.x, y: p.y, w: 0, h: 0, color: st.color, width: st.width, fill: !!st.fill, shadow: !!st.shadow };
    else if (t === 'highlight') o = { type: t, x: p.x, y: p.y, w: 0, h: 0, color: st.color };
    else if (t === 'blur') o = { type: t, x: p.x, y: p.y, w: 0, h: 0, width: st.width, soft: !!st.soft };
    else if (t === 'pen') o = { type: t, points: [[p.x, p.y]], color: st.color, width: st.width, shadow: !!st.shadow };
    if (o) { S.drag = { type: 'draw', temp: o }; S.sel = null; render(); }
  });

  cv.addEventListener('pointermove', (e) => {
    if (!S.img) return;
    const p = docPoint(e);
    const d = S.drag;
    if (!d && S.tool === 'ocr') {
      const l = lineAt(p);
      cv.style.cursor = l ? 'text' : 'default';
      if (l !== S.hover) { S.hover = l; requestRender(); }
      return;
    }
    if (!d && S.tool === 'smart') {
      const o = hitCut(p);
      const el = o ? null : Elements.pick(boxes(), p, e.altKey);
      cv.style.cursor = o || el ? 'move' : 'crosshair';
      if (el !== S.hover) { S.hover = el; requestRender(); }
      return;
    }
    if (!d) {
      let cur = S.tool === 'select' ? 'default' : S.tool === 'text' || S.tool === 'callout' ? 'text' : S.tool === 'cutout' ? (styles.cutout.axis === 'x' ? 'col-resize' : 'row-resize') : 'crosshair';
      if (S.sel && S.objects.includes(S.sel) && handleAt(S.sel, p)) cur = 'nwse-resize';
      else if (S.tool === 'select' && hitTest(p)) cur = 'move';
      cv.style.cursor = cur;
      return;
    }
    if (d.type === 'draw') {
      const o = d.temp;
      if (o.type === 'arrow' || o.type === 'line') {
        let x = p.x, y = p.y;
        if (e.shiftKey) {
          const ang = Math.round(Math.atan2(y - o.y1, x - o.x1) / (Math.PI / 4)) * (Math.PI / 4);
          const len = Math.hypot(x - o.x1, y - o.y1);
          x = o.x1 + Math.cos(ang) * len; y = o.y1 + Math.sin(ang) * len;
        }
        o.x2 = x; o.y2 = y;
      } else if (o.type === 'pen') {
        o.points.push([p.x, p.y]);
      } else {
        o.w = p.x - o.x; o.h = p.y - o.y;
        if (e.shiftKey) { const s = Math.max(Math.abs(o.w), Math.abs(o.h)); o.w = Math.sign(o.w || 1) * s; o.h = Math.sign(o.h || 1) * s; }
      }
    } else if (d.type === 'move') {
      moveObj(S.sel, p.x - d.last.x, p.y - d.last.y); d.last = p; d.moved = true;
    } else if (d.type === 'handle') {
      applyHandle(S.sel, d.h, p); d.moved = true;
    } else if (d.type === 'lines') {
      d.cur = p;
      if (Math.hypot(p.x - d.start.x, p.y - d.start.y) > 5 / k()) d.moved = true;
      if (d.moved) {
        const r = cropRect(d);
        r.w = Math.max(1, r.w); r.h = Math.max(1, r.h);
        S.picked = textLines().filter((l) => Elements.overlap(l.rect, r));
      }
    } else if (d.type === 'crop' || d.type === 'area') {
      d.cur = p;
    } else if (d.type === 'band') {
      d.cur = p[d.axis];
    }
    requestRender();
  });

  cv.addEventListener('pointerup', () => {
    const d = S.drag;
    S.drag = null;
    if (!d) return;
    if (d.type === 'draw') {
      const o = d.temp;
      if (isTiny(o)) { render(); return; }
      pushUndo(); S.objects.push(o); S.sel = o; changed(); emit('sel');
    } else if (d.type === 'move' || d.type === 'handle') {
      if (S.sel && S.sel.type === 'cut') { S.sel.x = Math.round(S.sel.x); S.sel.y = Math.round(S.sel.y); }
      if (d.moved || d.isNew) { S.undo.push(d.snap); S.redo = []; changed(); if (S.sel && (S.sel.type === 'cut' || S.sel.type === 'cursor')) emit('sel'); } else render();
    } else if (d.type === 'lines') {
      render(); emit('sel');
    } else if (d.type === 'area') {
      const r = cropRect(d);
      if (r.w > 4 && r.h > 4 && addCut(r)) { S.undo.push(d.snap); S.redo = []; changed(); emit('sel'); } else render();
    } else if (d.type === 'band') {
      const r = bandRect(d);
      if ((d.axis === 'y' ? r.h : r.w) > 3) cutOut(d.axis, Math.min(d.start, d.cur), Math.max(d.start, d.cur), styles.cutout.seam);
      else render();
    } else if (d.type === 'crop') {
      const r = cropRect(d);
      if (r.w > 4 && r.h > 4) { pushUndo(); S.crop = r; S.sel = null; render(); fit(); changed(); } else render();
    }
  });

  cv.addEventListener('pointerleave', () => { if (S.hover) { S.hover = null; requestRender(); } });

  cv.addEventListener('dblclick', (e) => {
    if (!S.img) return;
    if (S.editing) return;
    if (S.tool === 'ocr') { const l = lineAt(docPoint(e)); if (l) editLine(l); return; }
    const o = hitTest(docPoint(e));
    if (o && o.type === 'text') startTextEdit(o);
  });

  stage.addEventListener('wheel', (e) => {
    if (!S.img || !(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12);
  }, { passive: false });

  window.addEventListener('resize', () => { if (S.img && S.autoFit) fit(); });

  /* ---------- properties ---------- */
  function typeToTool(o) {
    if (o.type === 'cursor') return 'cursor';
    if (o.type === 'simple') return 'simple';
    if (o.type === 'text') return o.fill ? 'callout' : 'text';
    if (o.type === 'cut') return 'smart';
    return o.type;
  }
  function propsInfo() {
    const o = S.sel && S.objects.includes(S.sel) ? S.sel : null;
    const kind = o ? typeToTool(o) : S.tool;
    const v = o
      ? { color: o.color, width: o.width, fontSize: o.size, fill: !!o.fill, shadow: !!o.shadow, scale: o.scale, soft: !!o.soft }
      : { ...styles[kind] };
    const has = (list) => list.includes(kind);
    return {
      kind, selected: !!o, values: v,
      show: {
        color: has(['arrow', 'line', 'rect', 'ellipse', 'text', 'callout', 'step', 'highlight', 'pen']),
        width: has(['arrow', 'line', 'rect', 'ellipse', 'pen', 'blur']),
        fontSize: has(['text', 'callout', 'step']),
        fill: has(['rect', 'ellipse', 'text', 'callout']),
        shadow: has(['arrow', 'line', 'rect', 'ellipse', 'text', 'callout', 'step', 'pen']),
        soft: kind === 'blur',
        crop: kind === 'crop',
        order: !!o && o.type !== 'cut',
        putBack: !!o && o.type === 'cut' && !o.from && moved(o),
      },
      widthLabel: kind === 'blur' ? (v.soft ? 'Bulanıklık' : 'Pikselleştirme') : 'Kalınlık',
      frame: { border: 0, color: '#1c1c1e', edge: 'none', sides: 'trbl', shadow: false, ...(S.frame || {}) },
      fillLabel: kind === 'text' || kind === 'callout' ? 'Arka plan kutusu' : 'Yarı saydam dolgu',
      cropped: !!(S.img && (S.crop.x || S.crop.y || S.crop.w !== S.img.naturalWidth || S.crop.h !== S.img.naturalHeight)),
      size: S.img ? { w: S.crop.w, h: S.crop.h } : null,
    };
  }
  function setProp(key, val) {
    const o = S.sel && S.objects.includes(S.sel) ? S.sel : null;
    const tool = o ? typeToTool(o) : S.tool;
    if (styles[tool]) styles[tool] = { ...styles[tool], [key]: val };
    localStorage.setItem('snag.styles', JSON.stringify(styles));
    if (!o) return;
    if (Date.now() - S.lastPropT > 800) pushUndo();
    S.lastPropT = Date.now();
    if (key === 'fontSize') o.size = val; else o[key] = val;
    if (o.type === 'cursor') emit('sel');
    if (S.editing === o) positionTextarea(o);
    changed();
  }

  /* ---------- public API ---------- */
  window.Editor = {
    on(ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); },
    async open(path) {
      await flushSave();
      const d = await snag.invoke('doc:load', path);
      const img = new Image();
      await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = d.dataUrl; });
      S.img = img; S.path = path;
      S.objects = (d.state && d.state.objects) || [];
      S.crop = (d.state && d.state.crop) || { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight };
      S.frame = (d.state && d.state.frame) || null;
      S.bases = new Map([[0, img]]); S.baseId = 0; S.baseN = 0; S.savedBase = 0;
      S.undo = []; S.redo = []; S.sel = null; S.editing = null; S.drag = null;
      S.boxes = null; S.boxKey = null; S.hover = null; baseKey = null; lifted = new Map();
      S.ocr = null; S.picked = [];
      await loadCursors(S.objects);
      render(); fit();
      emit('sel'); emit('change');
    },
    async close() {
      await flushSave();
      S.img = null; S.path = null; S.objects = []; S.sel = null;
      te.style.display = 'none';
    },
    get path() { return S.path; },
    get tool() { return S.tool; },
    setTool(t) {
      if (S.editing) te.blur();
      S.tool = t;
      S.hover = null; S.picked = [];
      if (t !== 'select' && S.sel && typeToTool(S.sel) !== t) S.sel = null;
      render(); emit('sel');
    },
    undo, redo, fit, zoom, propsInfo, setProp, flushSave,
    canUndo: () => S.undo.length > 0,
    canRedo: () => S.redo.length > 0,
    exportDataURL,
    /* text recognition */
    textScanned: () => !!S.ocr,
    textSource() { const c = document.createElement('canvas'); c.width = S.img.naturalWidth; c.height = S.img.naturalHeight; c.getContext('2d').drawImage(baseImage(), 0, 0); return { url: c.toDataURL('image/png'), cuts: JSON.stringify(cuts().filter(moved)) }; },
    setText(lines, at) {
      const list = JSON.parse(at);
      S.ocr = { lines: TextLines.toLines({ lines }), cuts: list, keys: new Set(list.map(cutKey)) };
      S.picked = []; render(); emit('sel');
    },
    textInfo: () => { const all = textLines(); return { count: all.length, picked: S.picked.filter((l) => all.includes(l)).map((l) => l.text) }; },
    allText: () => textLines().map((l) => l.text).join('\n'),
    editText() { if (S.picked.length === 1) editLine(S.picked[0]); },
    eraseText() {
      if (!S.picked.length) return;
      const snap = snapshot();
      const n = S.picked.slice().filter(erase).length;
      S.picked = []; S.hover = null;
      if (n) { S.undo.push(snap); S.redo = []; changed(); }
      emit('sel');
    },
    deleteSel() {
      if (S.tool === 'ocr' && S.picked.length) { this.eraseText(); return; }
      if (!S.sel || !S.objects.includes(S.sel)) return;
      pushUndo();
      // deleting a lifted element erases it from the picture
      if (S.sel.type === 'cut') S.sel.gone = true;
      else S.objects = S.objects.filter((o) => o !== S.sel);
      S.sel = null; changed(); emit('sel');
    },
    putBack() {
      const o = S.sel;
      if (!o || o.type !== 'cut' || o.from || locked(o)) return;
      pushUndo(); o.x = o.sx; o.y = o.sy; changed(); emit('sel');
    },
    duplicateSel() {
      if (!S.sel || !S.objects.includes(S.sel) || locked(S.sel)) return;
      pushUndo();
      const c = JSON.parse(JSON.stringify(S.sel));
      moveObj(c, 20, 20);
      if (c.type === 'step') c.n = nextStep();
      if (c.type === 'cut') { c.from = c.from || c.id; c.id = nextCut(); }
      S.objects.push(c); S.sel = c; changed(); emit('sel');
    },
    order(dir) {
      const o = S.sel;
      if (!o || !S.objects.includes(o) || o.type === 'cut') return;
      pushUndo();
      S.objects = S.objects.filter((x) => x !== o);
      if (dir > 0) S.objects.push(o); else S.objects.unshift(o);
      changed();
    },
    nudge(dx, dy) {
      if (!S.sel || !S.objects.includes(S.sel) || locked(S.sel)) return;
      if (Date.now() - S.lastPropT > 800) pushUndo();
      S.lastPropT = Date.now();
      moveObj(S.sel, dx, dy); changed();
      if (S.sel.type === 'cut') emit('sel');
    },
    saveNow: save,
    rotate, flip, resize, simplify,
    removeEdges() { const seeds = borderSeeds(); return seeds.length ? removeBackground(seeds, styles.bg.tol) : Promise.resolve(0); },
    style: (tool) => ({ ...styles[tool] }),
    setStyle(tool, key, val) { styles[tool] = { ...styles[tool], [key]: val }; localStorage.setItem('snag.styles', JSON.stringify(styles)); render(); },
    setFrame(patch) {
      if (!S.img) return;
      if (Date.now() - S.lastPropT > 800) pushUndo();
      S.lastPropT = Date.now();
      S.frame = { border: 0, color: '#1c1c1e', edge: 'none', sides: 'trbl', shadow: false, ...(S.frame || {}), ...patch };
      render(); fit(); changed();
    },
    // a drawn cursor in the middle of the visible picture, selected so it can be moved straight away
    addCursor() {
      if (!S.img) return;
      pushUndo();
      const scale = Math.max(1, Math.round(Math.min(S.crop.w, S.crop.h) / 1000));
      const o = { type: 'cursor', x: Math.round(S.crop.x + S.crop.w / 2), y: Math.round(S.crop.y + S.crop.h / 2), hx: 0, hy: 0, w: 13, h: 20.5, scale };
      S.objects.push(o); S.sel = o; changed(); emit('sel');
    },
    deselect() { S.sel = null; S.picked = []; render(); emit('sel'); },
    // Smart Redact: add pixelation boxes (image pixel rects) as one undo step; skips areas already blurred
    addRedactions(rects) {
      if (!S.img) return 0;
      const ov = (a, b) => {
        const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        return w > 0 && h > 0 ? (w * h) / Math.min(a.w * a.h, b.w * b.h) : 0;
      };
      const existing = S.objects.filter((o) => o.type === 'blur').map(norm);
      // the scan reads the original picture: follow elements that were moved since
      const add = Elements.follow(rects, cuts().filter(moved)).filter((r) => r.w > 2 && r.h > 2 && !existing.some((b) => ov(b, r) > 0.8));
      if (!add.length) return 0;
      pushUndo();
      const width = Math.max(4, (styles.blur && styles.blur.width) || 4);
      for (const r of add) S.objects.push({ type: 'blur', x: r.x, y: r.y, w: r.w, h: r.h, width, redact: true });
      S.sel = null; changed(); emit('sel');
      return add.length;
    },
    resetCrop() {
      if (!S.img) return;
      pushUndo(); S.crop = { x: 0, y: 0, w: S.img.naturalWidth, h: S.img.naturalHeight }; render(); fit(); changed(); emit('sel');
    },
    clearAll() {
      if (!S.objects.length) return;
      pushUndo(); S.objects = []; S.sel = null; changed(); emit('sel');
    },
    get scale() { return S.scale; },
    hasImage: () => !!S.img,
  };
})();
