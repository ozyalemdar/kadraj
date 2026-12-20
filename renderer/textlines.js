/* Text recognition helpers: turns OCR words into editable lines and reads their colour and exact size.
   Pure functions, so they also run under Node in the tests. */
(function (root) {
  const union = (a, b) => {
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
  };
  const shared = (a, b) => {
    const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return w > 0 && h > 0 ? (w * h) / Math.min(a.w * a.h, b.w * b.h) : 0;
  };

  // Windows OCR often reads a percent sign as 0/0
  const fix = (t) => t.replace(/(\d)\s?[0oO]\/[0oO](?![\w/])/g, '$1%');

  /* Reading order; OCR joins table columns into one line, so wide gaps split it again. */
  function toLines(ocr) {
    const out = [];
    for (const line of ocr.lines || []) {
      const words = [].concat(line.words || []).filter((w) => w.t && w.w > 0 && w.h > 0).sort((a, b) => a.x - b.x);
      if (!words.length) continue;
      const tall = Math.max(...words.map((w) => w.h));
      let cur = null;
      const parts = [];
      for (const w of words) {
        if (cur && w.x - (cur.rect.x + cur.rect.w) <= tall * 1.5) { cur.text += ` ${w.t}`; cur.rect = union(cur.rect, w); } else {
          cur = { text: w.t, rect: { x: w.x, y: w.y, w: w.w, h: w.h } };
          parts.push(cur);
        }
      }
      // tall pictures are scanned in overlapping tiles: the same line can come twice
      for (const p of parts) if (!out.some((o) => shared(o.rect, p.rect) > 0.5)) out.push({ ...p, text: fix(p.text) });
    }
    return out.sort((a, b) => (Math.abs(a.rect.y + a.rect.h / 2 - b.rect.y - b.rect.h / 2) < Math.min(a.rect.h, b.rect.h) / 2 ? a.rect.x - b.rect.x : a.rect.y - b.rect.y));
  }

  /* Exact box (relative to img), text colour and background of the writing in a small image. */
  function ink(img) {
    const { data: d, width: W, height: H } = img;
    const ring = [];
    for (let x = 0; x < W; x++) ring.push(x * 4, ((H - 1) * W + x) * 4);
    for (let y = 1; y < H - 1; y++) ring.push(y * W * 4, (y * W + W - 1) * 4);
    const bg = [0, 1, 2].map((c) => ring.map((i) => d[i + c]).sort((a, b) => a - b)[ring.length >> 1]);
    const diff = (i) => Math.max(Math.abs(d[i] - bg[0]), Math.abs(d[i + 1] - bg[1]), Math.abs(d[i + 2] - bg[2]));
    let top = 0;
    for (let i = 0; i < d.length; i += 4) top = Math.max(top, diff(i));
    if (top < 24) return null;
    let x1 = W, y1 = H, x2 = -1, y2 = -1, n = 0;
    const sum = [0, 0, 0];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4, v = diff(i);
        if (v >= top * 0.35) { x1 = Math.min(x1, x); x2 = Math.max(x2, x); y1 = Math.min(y1, y); y2 = Math.max(y2, y); }
        if (v >= top * 0.88) { n++; sum[0] += d[i]; sum[1] += d[i + 1]; sum[2] += d[i + 2]; }
      }
    }
    const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
    return { x: x1, y: y1, w: x2 - x1 + 1, h: y2 - y1 + 1, color: hex(sum.map((v) => v / n)), background: hex(bg) };
  }

  const api = { toLines, ink };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TextLines = api;
})(typeof window !== 'undefined' ? window : globalThis);
