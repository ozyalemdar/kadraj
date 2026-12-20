/* Tests for text recognition helpers (renderer/textlines.js). */
const { toLines, ink } = require('../renderer/textlines');

let fails = 0;
const check = (name, ok, info = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} ${ok ? '' : JSON.stringify(info)}`); };
const w = (t, x, y = 0, ww = t.length * 8) => ({ t, x, y, w: ww, h: 12 });

let l = toLines({ lines: [{ words: [w('Giriş', 0), w('yap', 45)] }] });
check('kelimeler birleşir', l.length === 1 && l[0].text === 'Giriş yap' && l[0].rect.w === 69, l);
l = toLines({ lines: [{ words: [w('Ad', 0), w('Tutar', 200)] }] });
check('tablo sütunları ayrılır', l.length === 2 && l[1].text === 'Tutar', l);
l = toLines({ lines: [{ words: [w('Aynı', 0, 100)] }, { words: [w('Aynı', 0, 101)] }, { words: [w('Aynı', 0, 130)] }] });
check('döşeme tekrarı atılır, gerçek tekrar kalır', l.length === 2, l);
check('tek kelime nesne olarak gelirse', toLines({ lines: [{ words: w('Tek', 0) }] }).length === 1);
check('yüzde işareti düzeltilir', toLines({ lines: [{ words: [w('7.230/0', 0)] }] })[0].text === '7.23%');
check('tarih ve kesir bozulmaz', toLines({ lines: [{ words: [w('10/02/2026', 0), w('3/4', 90)] }] })[0].text === '10/02/2026 3/4');
l = toLines({ lines: [{ words: [w('alt', 0, 50)] }, { words: [w('sağ', 90, 11)] }, { words: [w('sol', 0, 10)] }] });
check('okuma sırası', l.map((x) => x.text).join() === 'sol,sağ,alt', l);
check('boş sonuç', toLines({}).length === 0);

const img = { width: 40, height: 20, data: new Uint8ClampedArray(40 * 20 * 4) };
for (let y = 0; y < 20; y++) for (let x = 0; x < 40; x++) img.data.set(x >= 5 && x < 30 && y >= 4 && y < 15 ? [40, 120, 180, 255] : [250, 250, 250, 255], (y * 40 + x) * 4);
const k = ink(img);
check('yazı kutusu ve rengi', k.x === 5 && k.y === 4 && k.w === 25 && k.h === 11 && k.color === '#2878b4' && k.background === '#fafafa', k);
check('boş alanda yazı yok', ink({ width: 8, height: 8, data: new Uint8ClampedArray(256).fill(255) }) === null);
console.log(fails ? `\n${fails} test başarısız` : '\nTüm testler geçti');
process.exit(fails ? 1 : 0);
