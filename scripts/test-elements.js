/* Tests for Smart Move: element detection, lifting and redaction mapping (renderer/elements.js). */
const { detect, pick, lift, follow } = require('../renderer/elements');

let fails = 0;
const check = (name, ok, info = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${ok ? '' : JSON.stringify(info)}`); };
function canvas(w, h, bg) {
  const data = new Uint8ClampedArray(w * h * 4);
  const img = { data, width: w, height: h };
  img.rect = (x, y, rw, rh, c) => {
    for (let yy = y; yy < y + rh; yy++) for (let xx = x; xx < x + rw; xx++) data.set([...(typeof c === 'function' ? c(xx, yy) : c), 255], (yy * w + xx) * 4);
    return img;
  };
  return img.rect(0, 0, w, h, bg);
}
const text = (img, x, y, n, c) => { for (let i = 0; i < n; i++) img.rect(x + i * 8, y, 5, 12, c); return img; };
const close = (b, x, y, w, h) => b && Math.abs(b.x - x) <= 2 && Math.abs(b.y - y) <= 2 && Math.abs(b.w - w) <= 4 && Math.abs(b.h - h) <= 4;

const ui = canvas(800, 600, [255, 255, 255]);
ui.rect(100, 100, 400, 300, [240, 240, 244]);           // card
ui.rect(140, 300, 120, 40, [226, 0, 140]);              // button
text(ui, 172, 314, 7, [255, 255, 255]);                 // its label
text(ui, 140, 140, 12, [30, 30, 30]);                   // heading
ui.rect(140, 200, 200, 36, [246, 246, 250]);            // faint input field
const t0 = Date.now();
const boxes = detect(ui);
check('düğme etiketine tıklamak düğmeyi seçer', close(pick(boxes, { x: 174, y: 318 }), 140, 300, 120, 40), pick(boxes, { x: 174, y: 318 }));
check('düğmenin boş yeri', close(pick(boxes, { x: 146, y: 305 }), 140, 300, 120, 40), pick(boxes, { x: 146, y: 305 }));
check('yazı satırı tek öğe', close(pick(boxes, { x: 160, y: 145 }), 140, 140, 93, 12), pick(boxes, { x: 160, y: 145 }));
check('soluk giriş alanı', close(pick(boxes, { x: 200, y: 215 }), 140, 200, 200, 36), pick(boxes, { x: 200, y: 215 }));
check('kart', close(pick(boxes, { x: 480, y: 380 }), 100, 100, 400, 300), pick(boxes, { x: 480, y: 380 }));
check('Alt ile bir üst kapsayıcı', close(pick(boxes, { x: 174, y: 318 }, true), 100, 100, 400, 300), pick(boxes, { x: 174, y: 318 }, true));
check('boş alan', pick(boxes, { x: 700, y: 500 }) === null);

const btn = canvas(42, 22, [250, 250, 250]).rect(3, 3, 36, 16, [10, 90, 200]);
const l = lift(btn);
check('düz zemin: boşluk zemin rengiyle dolar', l.flat && l.patch.every((v, i) => v === (i % 4 === 3 ? 255 : 250)));
check('düz zemin: kenar saydam, öğe dolu', l.piece[3] === 0 && l.piece[(10 * 40 + 20) * 4 + 3] === 255);
const gr = canvas(62, 22, (x) => [x * 4, x * 4, x * 4]).rect(5, 5, 50, 12, [255, 0, 0]);
const lg = lift(gr);
let worst = 0;
for (let y = 0; y < 20; y++) for (let x = 0; x < 60; x++) worst = Math.max(worst, Math.abs(lg.patch[(y * 60 + x) * 4] - (x + 1) * 4));
check('geçişli zemin: boşluk geçişi sürdürür', !lg.flat && worst < 60, { worst, flat: lg.flat });

const cut = { id: 1, sx: 100, sy: 100, w: 200, h: 50, x: 400, y: 300 };
const sec = { x: 120, y: 110, w: 60, h: 20 };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
check('karartma taşınan öğeyi izler', eq(follow([sec], [cut]), [{ x: 420, y: 310, w: 60, h: 20 }]), follow([sec], [cut]));
check('kısmi örtüşmede iki yer de karartılır', follow([{ ...sec, x: 80 }], [cut]).length === 2);
check('silinen öğe karartılmaz', follow([sec], [{ ...cut, gone: true }]).length === 0);
check('kopya da karartılır', follow([sec], [cut, { ...cut, id: 2, from: 1, x: 10, y: 10 }]).length === 2);
check('ilgisiz alan yerinde kalır', eq(follow([{ x: 5, y: 5, w: 9, h: 9 }], [cut]), [{ x: 5, y: 5, w: 9, h: 9 }]));

const big = canvas(1920, 1080, [255, 255, 255]);
for (let y = 10; y < 1060; y += 24) for (let x = 10; x < 1800; x += 130) text(big, x, y, 12, [20, 20, 20]);
const t1 = Date.now();
const n = detect(big).length;
console.log(`      1920×1080, ${n} öğe: ${Date.now() - t1} ms (toplam ${Date.now() - t0} ms)`);
console.log(fails ? `\n${fails} test başarısız` : '\nTüm testler geçti');
process.exit(fails ? 1 : 0);
