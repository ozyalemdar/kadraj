/*
 * Scrolling-capture stitcher.
 * Frames are raw BGRA bitmaps of the same region ({ buf, w, h }). Each new frame is matched
 * against the previous one by comparing per-row hashes; the vertical scroll offset with the best
 * row agreement wins and only the newly revealed rows are appended. Sticky headers (identical
 * rows at the top) are ignored while matching and sticky footers (identical rows at the bottom)
 * are kept out of the middle of the result and added once at the end.
 * Sideways captures use the same code: frames are turned so that the scroll direction points down,
 * and compose() turns the result back.
 */

// dir 'right' swaps rows and columns; 'left' also reverses the column order. unturn() undoes it.
function pixels(buf) {
  return buf.byteOffset % 4 ? new Uint32Array(new Uint8Array(buf).buffer) : new Uint32Array(buf.buffer, buf.byteOffset, buf.byteLength >> 2);
}
function turn(f, dir) {
  if (dir === 'down') return f;
  const { w, h } = f;
  const src = pixels(f.buf), out = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) out[(dir === 'left' ? w - 1 - x : x) * h + y] = src[row + x];
  }
  return { buf: Buffer.from(out.buffer), w: h, h: w };
}
function unturn(f, dir) {
  if (dir === 'down') return f;
  const { w, h } = f;
  const src = pixels(f.buf), out = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) {
    const x2 = dir === 'left' ? h - 1 - y : y, row = y * w;
    for (let x = 0; x < w; x++) out[x * h + x2] = src[row + x];
  }
  return { buf: Buffer.from(out.buffer), w: h, h: w };
}

function rowSigs(f, x0, x1) {
  const { buf, w, h } = f;
  const sig = new Int32Array(h);
  const inf = new Uint8Array(h);
  for (let y = 0; y < h; y++) {
    const off = y * w * 4;
    let hs = 0x811c9dc5 | 0, base = -1, info = 0;
    for (let x = x0; x < x1; x += 2) {
      const i = off + x * 4;
      const v = ((buf[i + 2] >> 3) << 10) | ((buf[i + 1] >> 3) << 5) | (buf[i] >> 3);
      hs = Math.imul(hs ^ v, 16777619);
      if (base < 0) base = v; else if (v !== base) info = 1;
    }
    sig[y] = hs; inf[y] = info;
  }
  return { sig, inf };
}

class Stitcher {
  constructor(first, opts = {}) {
    this.dir = opts.dir || 'down';
    first = turn(first, this.dir);
    this.w = first.w;
    this.h = first.h;
    const sb = Math.min(this.w >> 2, Math.max(opts.scrollbar || 18, Math.round(this.w * 0.03))); // ignore a likely scrollbar
    this.x0 = Math.min(4, Math.floor(this.w / 4));
    this.x1 = Math.max(this.x0 + 2, this.w - sb);
    this.minScore = opts.minScore || 0.75;
    this.prev = first;
    this.prevSig = rowSigs(first, this.x0, this.x1);
    this.strips = [{ buf: first.buf, y0: 0, y1: first.h }];
    this.footer = null; // decided on the first successful match
    this.height = first.h;
  }

  streak(a, b, fromBottom) {
    const h = this.h;
    let n = 0, info = 0;
    for (let i = 0; i < h; i++) {
      const y = fromBottom ? h - 1 - i : i;
      if (a.sig[y] !== b.sig[y]) break;
      n++; info += b.inf[y];
    }
    return info >= 3 && n < h * 0.4 ? n : 0;
  }

  add(frame) {
    frame = turn(frame, this.dir);
    if (frame.w !== this.w || frame.h !== this.h) return { status: 'size' };
    const A = this.prevSig;
    const B = rowSigs(frame, this.x0, this.x1);
    const h = this.h;

    let same = 0;
    for (let y = 0; y < h; y++) if (A.sig[y] === B.sig[y]) same++;
    if (same >= h * 0.985) return { status: 'same' };

    const footer = this.footer !== null ? this.footer : this.streak(A, B, true);
    const header = this.streak(A, B, false);
    const H = h - footer;
    const minOverlap = Math.max(12, Math.round((H - header) * 0.08));

    let best = { dy: 0, score: 0, matched: 0 };
    for (let dy = 1; dy <= H - header - minOverlap; dy++) {
      let matched = 0, informative = 0;
      for (let y = header; y + dy < H; y++) {
        if (!B.inf[y]) continue;
        informative++;
        if (A.sig[y + dy] === B.sig[y]) matched++;
      }
      if (informative < 6) continue;
      const score = matched / informative;
      if (score > best.score + 1e-9) best = { dy, score, matched };
    }
    if (best.score < this.minScore) return { status: 'nomatch', score: best.score };

    if (this.footer === null) {
      this.footer = footer;
      this.strips[0].y1 = h - footer;
      this.height = h - footer;
    }
    this.detectScrollbar(this.prev, frame, best.dy, header, H);
    this.strips.push({ buf: frame.buf, y0: H - best.dy, y1: H });
    this.height += best.dy;
    this.prev = frame;
    this.prevSig = B;
    return { status: 'added', dy: best.dy, score: best.score };
  }

  // Columns at the right edge that differ between two aligned frames are a scrollbar whose thumb
  // moved; remember the left-most such column so compose() can trim the band off.
  detectScrollbar(a, b, dy, header, H) {
    const { w } = this;
    const maxBand = Math.max(24, Math.round(w * 0.04));
    let left = w;
    for (let x = w - 1; x >= w - maxBand; x--) {
      let diff = false;
      for (let y = header; y + dy < H; y += 2) {
        const i = ((y + dy) * w + x) * 4, j = (y * w + x) * 4;
        if (a.buf[i] !== b.buf[j] || a.buf[i + 1] !== b.buf[j + 1] || a.buf[i + 2] !== b.buf[j + 2]) { diff = true; break; }
      }
      if (diff) left = x;
      else if (left < w) break; // band ended
    }
    if (left < w && left >= w - maxBand) this.cropRight = Math.min(this.cropRight || w, left);
  }

  get totalHeight() {
    return this.height + (this.footer || 0);
  }

  compose() {
    return unturn(this.join(), this.dir);
  }

  join() {
    const { w } = this;
    const footer = this.footer || 0;
    const total = this.height + footer;
    const rowBytes = w * 4;
    const out = Buffer.alloc(total * rowBytes);
    let y = 0;
    for (const s of this.strips) {
      const n = s.y1 - s.y0;
      Buffer.from(s.buf.buffer, s.buf.byteOffset, s.buf.byteLength)
        .copy(out, y * rowBytes, s.y0 * rowBytes, s.y1 * rowBytes);
      y += n;
    }
    if (footer) {
      const pb = this.prev.buf;
      Buffer.from(pb.buffer, pb.byteOffset, pb.byteLength)
        .copy(out, y * rowBytes, (this.h - footer) * rowBytes, this.h * rowBytes);
    }
    const cw = this.cropRight && this.cropRight < w ? this.cropRight : w;
    if (cw === w) return { buf: out, w, h: total };
    const cropped = Buffer.alloc(total * cw * 4);
    for (let r = 0; r < total; r++) out.copy(cropped, r * cw * 4, r * rowBytes, r * rowBytes + cw * 4);
    return { buf: cropped, w: cw, h: total };
  }
}

module.exports = { Stitcher, rowSigs, turn, unturn };
