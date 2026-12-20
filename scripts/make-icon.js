// Generates assets/icon.png (256px) and assets/tray.png (32px) without any dependencies.
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

function crc32(buf) {
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    let c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

function sample(x, y, S) {
  const m = 0.04 * S, r = 0.22 * S;
  const dx = Math.max(m + r - x, 0, x - (S - m - r));
  const dy = Math.max(m + r - y, 0, y - (S - m - r));
  if (x < m || y < m || x > S - m || y > S - m || dx * dx + dy * dy > r * r) return null;
  const t = (x + y) / (2 * S);
  const bg = [255, Math.round(122 - 77 * t), Math.round(61 + 50 * t)];
  const a = 0.24 * S, b = 0.76 * S, th = 0.07 * S, L = 0.17 * S;
  for (const [cx, cy, sx, sy] of [[a, a, 1, 1], [b, a, -1, 1], [a, b, 1, -1], [b, b, -1, -1]]) {
    const inX = (len) => (sx > 0 ? x >= cx && x <= cx + len : x <= cx && x >= cx - len);
    const inY = (len) => (sy > 0 ? y >= cy && y <= cy + len : y <= cy && y >= cy - len);
    if ((inX(L) && inY(th)) || (inX(th) && inY(L))) return [255, 255, 255];
  }
  const ddx = x - S / 2, ddy = y - S / 2;
  if (ddx * ddx + ddy * ddy < (0.09 * S) ** 2) return [255, 255, 255];
  return bg;
}

function render(S) {
  const buf = Buffer.alloc(S * S * 4);
  const ss = 4;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) {
      const c = sample(x + (i + 0.5) / ss, y + (j + 0.5) / ss, S);
      if (c) { r += c[0]; g += c[1]; b += c[2]; a++; }
    }
    const o = (y * S + x) * 4;
    if (a) { buf[o] = r / a; buf[o + 1] = g / a; buf[o + 2] = b / a; }
    buf[o + 3] = Math.round((a / (ss * ss)) * 255);
  }
  return encodePNG(S, S, buf);
}

const out = path.join(__dirname, '..', 'assets');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'icon.png'), render(256));
fs.writeFileSync(path.join(out, 'tray.png'), render(32));
console.log('icons written to', out);
