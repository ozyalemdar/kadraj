/* Smart Move helpers: find UI elements in a screenshot, and lift one off its background.
   Pure functions over { data, width, height } (RGBA), so they also run under Node in the tests. */
(function (root) {
  const EDGE = 6;        // smallest per-channel step that counts as an edge (#f9f9f9 on white)
  const MAX_PIXELS = 25e6;

  const contains = (a, b) => b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;
  const inside = (r, p) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;

  /* Boxes around connected groups of edges. Small gaps are closed so letters join into words and lines. */
  function detect(img, scale = 1) {
    const { data, width: W, height: H } = img;
    if (W * H > MAX_PIXELS) return null;
    const mask = new Uint8Array(W * H);
    const px = new Uint32Array(data.buffer, data.byteOffset, W * H);
    const differs = (a, b) => {
      if (px[a] === px[b]) return false;
      const i = a * 4, j = b * 4;
      return Math.abs(data[i] - data[j]) >= EDGE || Math.abs(data[i + 1] - data[j + 1]) >= EDGE || Math.abs(data[i + 2] - data[j + 2]) >= EDGE;
    };
    for (let y = 0, i = 0; y < H; y++) {
      for (let x = 0; x < W; x++, i++) {
        if (x + 1 < W && differs(i, i + 1)) { mask[i] = 1; mask[i + 1] = 1; }
        if (y + 1 < H && differs(i, i + W)) { mask[i] = 1; mask[i + W] = 1; }
      }
    }
    const gapX = Math.round(6 * Math.max(1, scale)), gapY = Math.round(3 * Math.max(1, scale));
    for (let y = 0; y < H; y++) {
      for (let x = 0, last = -1, o = y * W; x < W; x++) {
        if (!mask[o + x]) continue;
        if (last >= 0 && x - last > 1 && x - last <= gapX + 1) mask.fill(1, o + last + 1, o + x);
        last = x;
      }
    }
    const lastY = new Int32Array(W).fill(-1);
    for (let y = 0, i = 0; y < H; y++) {
      for (let x = 0; x < W; x++, i++) {
        if (!mask[i]) continue;
        const l = lastY[x];
        if (l >= 0 && y - l > 1 && y - l <= gapY + 1) for (let yy = l + 1; yy < y; yy++) mask[yy * W + x] = 1;
        lastY[x] = y;
      }
    }

    // connected components over horizontal runs
    const parent = [], box = [];
    const find = (a) => { while (parent[a] !== a) { parent[a] = parent[parent[a]]; a = parent[a]; } return a; };
    let prev = [];
    for (let y = 0; y < H; y++) {
      const cur = [];
      const o = y * W;
      let pi = 0;
      for (let x = 0; x < W; x++) {
        if (!mask[o + x]) continue;
        const s = x;
        while (x < W && mask[o + x]) x++;
        const e = x - 1;
        let id = -1;
        while (pi < prev.length && prev[pi][1] < s - 1) pi++;
        for (let q = pi; q < prev.length && prev[q][0] <= e + 1; q++) {
          const r = find(prev[q][2]);
          if (id < 0) id = r;
          else if (r !== id) {
            parent[r] = id;
            const a = box[id], b = box[r];
            a[0] = Math.min(a[0], b[0]); a[1] = Math.min(a[1], b[1]); a[2] = Math.max(a[2], b[2]); a[3] = Math.max(a[3], b[3]);
          }
        }
        if (id < 0) { id = parent.length; parent.push(id); box.push([s, y, e, y]); }
        const b = box[id];
        if (s < b[0]) b[0] = s;
        if (e > b[2]) b[2] = e;
        b[3] = y;
        cur.push([s, e, id]);
      }
      prev = cur;
    }
    let boxes = [];
    for (let i = 0; i < parent.length; i++) {
      if (parent[i] !== i) continue;
      const [x1, y1, x2, y2] = box[i];
      const w = x2 - x1 + 1, h = y2 - y1 + 1;
      if (w < 6 || h < 6 || w * h < 80 || (w > W * 0.95 && h > H * 0.95)) continue;
      boxes.push({ x: x1, y: y1, w, h });
    }
    boxes = joinWords(boxes);
    return boxes.sort((a, b) => a.w * a.h - b.w * b.h);
  }

  /* Larger fonts leave wider spaces: join neighbours on one text line, but never boxes that hold something (buttons). */
  function joinWords(boxes) {
    boxes.sort((a, b) => a.x - b.x);
    if (boxes.length > 6000) return boxes;
    const holds = boxes.map((a) => boxes.some((b) => b !== a && contains(a, b)));
    const out = boxes.filter((_, i) => holds[i]);
    const lines = [];
    boxes.forEach((b, i) => {
      if (holds[i]) return;
      const l = lines.find((a) => {
        const gap = b.x - (a.x + a.w), lo = Math.min(a.h, b.h), hi = Math.max(a.h, b.h);
        const ov = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        return gap <= lo * 0.45 && gap > -lo && hi < lo * 2 && hi < 120 && ov > lo * 0.6;
      });
      if (!l) { lines.push({ ...b }); return; }
      const x2 = Math.max(l.x + l.w, b.x + b.w), y2 = Math.max(l.y + l.h, b.y + b.h);
      l.x = Math.min(l.x, b.x); l.y = Math.min(l.y, b.y); l.w = x2 - l.x; l.h = y2 - l.y;
    });
    return out.concat(lines);
  }

  /* Element under a point. A label inside a button means the button; `outer` picks the next container up. */
  function pick(boxes, p, outer) {
    const at = (boxes || []).filter((b) => inside(b, p)); // smallest first
    if (!at.length) return null;
    let i = 0;
    const up = at.findIndex((b, n) => n > 0 && contains(b, at[0]));
    if (up > 0) {
      const c = at[0], b = at[up];
      const kids = boxes.filter((k) => k !== b && contains(b, k)).length;
      if (b.h <= Math.max(c.h * 4, 40) && b.h <= 140 && kids <= 3) i = up;
    }
    if (outer) {
      const n = at.findIndex((b, m) => m > i && contains(b, at[i]));
      if (n > 0) i = n;
    }
    return at[i];
  }

  /* `img` is the element plus a 1 px ring of its surroundings. Returns the element (background made
     transparent when it is a flat colour) and the patch that covers the hole it leaves. */
  function lift(img) {
    const { data: d, width: W, height: H } = img;
    const w = W - 2, h = H - 2;
    const piece = new Uint8ClampedArray(w * h * 4), patch = new Uint8ClampedArray(w * h * 4);
    const at = (x, y) => (y * W + x) * 4;
    const ring = [];
    const add = (x, y) => { const i = at(x, y); if (d[i + 3]) ring.push(i); };
    for (let x = 0; x < W; x++) { add(x, 0); add(x, H - 1); }
    for (let y = 1; y < H - 1; y++) { add(0, y); add(W - 1, y); }
    const med = [0, 1, 2].map((c) => ring.map((i) => d[i + c]).sort((a, b) => a - b)[ring.length >> 1] || 0);
    const near = (i, t) => Math.abs(d[i] - med[0]) <= t && Math.abs(d[i + 1] - med[1]) <= t && Math.abs(d[i + 2] - med[2]) <= t;
    const flat = ring.length > 0 && ring.filter((i) => near(i, 5)).length >= ring.length * 0.7;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4, s = at(x + 1, y + 1);
        piece[o] = d[s]; piece[o + 1] = d[s + 1]; piece[o + 2] = d[s + 2]; piece[o + 3] = d[s + 3];
        patch[o + 3] = 255;
        if (flat) { patch[o] = med[0]; patch[o + 1] = med[1]; patch[o + 2] = med[2]; continue; }
        // gradients and pictures: blend the four surrounding pixels by distance
        const sides = [[at(0, y + 1), x + 1], [at(W - 1, y + 1), w - x], [at(x + 1, 0), y + 1], [at(x + 1, H - 1), h - y]];
        let tot = 0, r = 0, g = 0, b = 0;
        for (const [i, dist] of sides) {
          if (!d[i + 3]) continue;
          const k = 1 / dist;
          tot += k; r += d[i] * k; g += d[i + 1] * k; b += d[i + 2] * k;
        }
        if (tot) { patch[o] = r / tot; patch[o + 1] = g / tot; patch[o + 2] = b / tot; }
      }
    }
    if (flat) {
      // clear background reachable from the border, so rounded corners do not carry it along
      const seen = new Uint8Array(w * h), stack = [];
      const visit = (x, y) => {
        if (x < 0 || y < 0 || x >= w || y >= h || seen[y * w + x] || !near(at(x + 1, y + 1), 5)) return;
        seen[y * w + x] = 1; stack.push(x, y);
      };
      for (let x = 0; x < w; x++) { visit(x, 0); visit(x, h - 1); }
      for (let y = 0; y < h; y++) { visit(0, y); visit(w - 1, y); }
      while (stack.length) {
        const y = stack.pop(), x = stack.pop();
        piece[(y * w + x) * 4 + 3] = 0;
        visit(x - 1, y); visit(x + 1, y); visit(x, y - 1); visit(x, y + 1);
      }
    }
    return { piece, patch, w, h, flat };
  }

  const overlap = (a, b) => {
    const x = Math.max(a.x, b.x), y = Math.max(a.y, b.y);
    const w = Math.min(a.x + a.w, b.x + b.w) - x, h = Math.min(a.y + a.h, b.y + b.h) - y;
    return w > 0 && h > 0 ? { x, y, w, h } : null;
  };

  /* Where areas found on the original image are after the moves in `cuts` (used by Smart Redact). */
  function follow(rects, cuts) {
    let out = rects.map((r) => ({ ...r }));
    for (const c of cuts) {
      const src = { x: c.sx, y: c.sy, w: c.w, h: c.h };
      const next = [];
      for (const r of c.from ? rects.concat(out) : out) {
        const o = overlap(r, src);
        if (o && !c.gone) next.push({ ...o, x: o.x + c.x - c.sx, y: o.y + c.y - c.sy });
      }
      if (!c.from) out = out.filter((r) => !contains(src, r));
      for (const n of next) if (!out.some((r) => contains(r, n))) out.push(n);
    }
    return out;
  }

  const api = { MAX_PIXELS, detect, pick, lift, follow, overlap, inside };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Elements = api;
})(typeof window !== 'undefined' ? window : globalThis);
