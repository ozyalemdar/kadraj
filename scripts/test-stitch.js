// Synthetic tests for stitch.js: build a tall "page", slice viewport frames at known scroll
// offsets (optionally with a sticky header/footer and a moving scrollbar) and check the result.
const { Stitcher } = require('../stitch');

function makePage(w, h, seed) {
  const buf = Buffer.alloc(w * h * 4);
  let s = seed;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let y = 0; y < h; y++) {
    const blank = Math.floor(y / 37) % 5 === 4; // some blank bands like paragraph gaps
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const v = blank ? 255 : (Math.sin(x * 0.07 + y * 0.013) * 60 + 150 + rnd() * 40) | 0;
      buf[i] = v; buf[i + 1] = (v * 0.8) | 0; buf[i + 2] = 255 - v; buf[i + 3] = 255;
    }
  }
  return buf;
}
function frameAt(page, w, vh, top, opts) {
  const buf = Buffer.alloc(w * vh * 4);
  page.copy(buf, 0, top * w * 4, (top + vh) * w * 4);
  const fill = (y0, y1, val) => { for (let y = y0; y < y1; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; buf[i] = val + (x % 7) * 9; buf[i + 1] = val; buf[i + 2] = 40; buf[i + 3] = 255; } };
  if (opts.header) fill(0, opts.header, 30);
  if (opts.footer) fill(vh - opts.footer, vh, 90);
  if (opts.scrollbar) { // thumb moves with scroll position
    for (let y = 0; y < vh; y++) for (let x = w - 12; x < w; x++) {
      const i = (y * w + x) * 4; const on = Math.abs(y - (top % vh)) < 40;
      buf[i] = on ? 80 : 230; buf[i + 1] = buf[i]; buf[i + 2] = buf[i]; buf[i + 3] = 255;
    }
  }
  return { buf, w, h: vh };
}
function run(name, { w = 400, vh = 300, pageH = 2000, steps, header = 0, footer = 0, scrollbar = false }) {
  const page = makePage(w, pageH, 7);
  const opts = { header, footer, scrollbar };
  let top = 0;
  const st = new Stitcher(frameAt(page, w, vh, 0, opts));
  const log = [];
  for (const d of steps) {
    top = Math.min(pageH - vh, top + d);
    log.push(st.add(frameAt(page, w, vh, top, opts)).status);
  }
  const out = st.compose();
  // expected: header (from frame 0) + page rows [header .. top+vh-footer) + footer
  const expectH = top + vh;
  let ok = out.h === expectH;
  let badRow = -1;
  if (ok) {
    const x0 = 0, x1 = Math.min(out.w, w - 20); // ignore scrollbar column in comparison
    for (let y = header; y < expectH - footer && badRow < 0; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * w + x) * 4, o = (y * out.w + x) * 4;
        if (out.buf[o] !== page[i] || out.buf[o + 2] !== page[i + 2]) { badRow = y; break; }
      }
    }
    ok = badRow < 0;
  }
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  height=${out.h} expected=${expectH}${badRow >= 0 ? ` firstBadRow=${badRow}` : ''}  [${log.join(',')}]`);
  return ok;
}

let all = true;
all &= run('plain steps', { steps: [100, 100, 120, 80, 150, 100] });
all &= run('with no-change frames', { steps: [100, 0, 0, 110, 0, 90] });
all &= run('sticky header + footer', { steps: [100, 100, 100, 100], header: 40, footer: 30 });
all &= run('moving scrollbar', { steps: [90, 90, 90, 90, 90], scrollbar: true });
all &= run('to the end of page', { pageH: 900, steps: [120, 120, 120, 120, 120, 120, 120] });
process.exit(all ? 0 : 1);
