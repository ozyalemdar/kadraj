/* Finds sensitive information in OCR output and returns pixel rectangles to redact.
   Input lines: [{ words: [{ t, x, y, w, h }] }] (image pixel coordinates). */

const CATEGORIES = {
  email: 'e-posta',
  phone: 'telefon',
  card: 'kart numarası',
  iban: 'IBAN',
  tckn: 'T.C. kimlik no',
  ip: 'IP adresi',
  face: 'yüz',
};

const digits = (s) => s.replace(/\D/g, '');

function luhn(num) {
  let sum = 0;
  let dbl = false;
  for (let i = num.length - 1; i >= 0; i--) {
    let d = num.charCodeAt(i) - 48;
    if (dbl) { d *= 2; if (d > 9) d -= 9; }
    sum += d;
    dbl = !dbl;
  }
  return sum % 10 === 0;
}

function validTckn(n) {
  if (!/^[1-9]\d{10}$/.test(n)) return false;
  const d = n.split('').map(Number);
  const odd = d[0] + d[2] + d[4] + d[6] + d[8];
  const even = d[1] + d[3] + d[5] + d[7];
  if (((odd * 7 - even) % 10 + 10) % 10 !== d[9]) return false;
  return d.slice(0, 10).reduce((a, b) => a + b, 0) % 10 === d[10];
}

// order matters: earlier rules win when matches overlap
const RULES = [
  { cat: 'email', re: /[\w.%+-]+\s?@\s?[\w-]+(?:\.[\w-]+)+/g },
  { cat: 'iban', re: /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){2,7}(?:\s?[A-Z0-9]{1,4})?\b/g, ok: (m) => { const c = m.replace(/\s/g, ''); return c.length >= 15 && c.length <= 34; } },
  { cat: 'card', re: /\b(?:\d[ -]?){12,18}\d\b/g, ok: (m) => { const d = digits(m); return d.length >= 13 && d.length <= 19 && luhn(d); } },
  { cat: 'tckn', re: /\b[1-9]\d{10}\b/g, ok: (m) => validTckn(m) },
  // OCR often drops the last dot of an address (192.168.1025), so the third dot is optional
  {
    cat: 'ip',
    re: /\b(?:\d{1,3}\.){2}\d{1,3}\.?\d{1,3}\b/g,
    ok: (m) => !/^\d{1,2}\.\d{1,2}\.\d{2,4}$/.test(m) && m.split('.').every((p) => Number(p) <= 255 || p.length > 3),
  },
  {
    cat: 'phone',
    re: /(?:\+|\b)\(?\d[\d\s().-]{7,18}\d\b/g,
    ok: (m) => {
      const d = digits(m);
      if (d.length < 10 || d.length > 13) return false;
      if (/^\d+(\.\d+)+$/.test(m.trim())) return false; // versions, IPs, dates with dots
      if (/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}/.test(m.trim())) return false; // dates
      return true;
    },
  },
];

/* Rectangle covering characters [s, e) of the line, using per-character interpolation inside words. */
function spanRect(words, offsets, s, e) {
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  words.forEach((w, i) => {
    const ws = offsets[i], we = ws + w.t.length;
    if (we <= s || ws >= e) return;
    const len = Math.max(1, w.t.length);
    const a = Math.max(0, s - ws) / len, b = Math.min(len, e - ws) / len;
    x1 = Math.min(x1, w.x + w.w * a);
    x2 = Math.max(x2, w.x + w.w * b);
    y1 = Math.min(y1, w.y);
    y2 = Math.max(y2, w.y + w.h);
  });
  if (x1 === Infinity) return null;
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}

function pad(r, imgW, imgH) {
  const p = Math.max(3, Math.round(r.h * 0.25));
  const x = Math.max(0, Math.floor(r.x - p)), y = Math.max(0, Math.floor(r.y - p));
  const x2 = Math.min(imgW || Infinity, Math.ceil(r.x + r.w + p)), y2 = Math.min(imgH || Infinity, Math.ceil(r.y + r.h + p));
  return { x, y, w: x2 - x, h: y2 - y };
}

const overlapRatio = (a, b) => {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  if (w <= 0 || h <= 0) return 0;
  return (w * h) / Math.min(a.w * a.h, b.w * b.h);
};

function findSensitive(ocr) {
  const found = [];
  for (const line of ocr.lines || []) {
    const words = line.words || [];
    if (!words.length) continue;
    const offsets = [];
    let text = '';
    for (const w of words) { offsets.push(text.length); text += `${w.t} `; }
    text = text.trimEnd();
    const taken = [];
    for (const rule of RULES) {
      rule.re.lastIndex = 0;
      let m;
      while ((m = rule.re.exec(text))) {
        let s = m.index, str = m[0];
        // trim leading separators/brackets picked up by the pattern
        const lead = str.match(/^[\s(.-]+/);
        if (lead && rule.cat !== 'phone') { s += lead[0].length; str = str.slice(lead[0].length); }
        str = str.replace(/[\s.,;:-]+$/, '');
        const e = s + str.length;
        if (!str || (rule.ok && !rule.ok(str))) continue;
        if (taken.some(([a, b]) => s < b && e > a)) continue;
        taken.push([s, e]);
        const r = spanRect(words, offsets, s, e);
        if (r) found.push({ cat: rule.cat, text: str, rect: pad(r, ocr.width, ocr.height) });
      }
    }
  }
  for (const f of ocr.faces || []) {
    // cover the whole head, not just the detected face box
    const r = { x: f.x - f.w * 0.15, y: f.y - f.h * 0.3, w: f.w * 1.3, h: f.h * 1.5 };
    found.push({ cat: 'face', text: '', rect: pad(r, ocr.width, ocr.height) });
  }
  // drop duplicates from overlapping OCR tiles
  const out = [];
  for (const f of found) if (!out.some((o) => o.cat === f.cat && overlapRatio(o.rect, f.rect) > 0.6)) out.push(f);
  return out;
}

function summarize(items) {
  const counts = {};
  for (const it of items) counts[it.cat] = (counts[it.cat] || 0) + 1;
  return Object.entries(counts).map(([c, n]) => `${n} ${CATEGORIES[c] || c}`).join(', ');
}

module.exports = { findSensitive, summarize, overlapRatio, luhn, validTckn, CATEGORIES };
