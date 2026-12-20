/* Tests for Smart Redact pattern matching (sensitive.js).
   With image paths as arguments it also runs the Windows OCR helper on them and prints what it finds. */
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const { findSensitive, summarize } = require('../sensitive');

let fails = 0;
const line = (text, y = 0) => {
  // fake OCR words: 10 px per character, single line
  let x = 0;
  return { words: text.split(' ').map((t) => { const w = { t, x, y, w: t.length * 10, h: 14 }; x += (t.length + 1) * 10; return w; }) };
};
function expect(name, text, cats) {
  const got = findSensitive({ lines: [line(text)], width: 4000, height: 100 }).map((f) => f.cat);
  const ok = JSON.stringify(got) === JSON.stringify(cats);
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${JSON.stringify(got)}${ok ? '' : ` (beklenen ${JSON.stringify(cats)})`}`);
}

expect('e-posta', 'E-posta: ayse.yilmaz@ornekfirma.com.tr', ['email']);
expect('TR cep', 'Telefon: +90 532 123 45 67', ['phone']);
expect('sabit hat', 'Tel (0212) 555 12 34 dahili', ['phone']);
expect('IBAN', 'IBAN: TR33 0006 1005 1978 6457 8413 26', ['iban']);
expect('kart (Luhn geçerli)', 'Kart: 4539 1488 0343 6467 Son kullanma 08/27', ['card']);
expect('kart tireli', 'Kart numarası 5528-7900-1234-5672 ile ödendi', ['card']);
expect('kart Luhn geçersiz → telefon değil', 'Sipariş 4539 1488 0343 6468', []);
expect('TCKN geçerli', 'T.C. Kimlik No: 10000000146', ['tckn']);
expect('TCKN geçersiz', 'Referans 12345678901', ['phone']);
expect('IP', 'Sunucu IP: 10.0.12.254', ['ip']);
expect('IP (OCR noktayı kaçırmış)', 'Sunucu İP: 192.168.1025', ['ip']);
expect('sürüm numarası değil', 'Snagit 2026.4.0 sürümü', []);
expect('tarih değil', 'Tarih 20.12.2026 saat 10:30', []);
expect('sıradan metin', 'Sipariş durumu onaylandı.', []);

// rectangle must cover only the value, not the label
const r = findSensitive({ lines: [line('E-posta: a@b.com')], width: 1000, height: 100 })[0].rect;
const labelEnd = 'E-posta: '.length * 10;
if (r.x < labelEnd - 6) { fails++; console.log(`FAIL  dikdörtgen etiketi de kapsıyor (x=${r.x})`); } else console.log(`PASS  dikdörtgen yalnızca değeri kapsıyor (x=${r.x}, w=${r.w})`);

// real OCR on images given as arguments
const ps = path.join(__dirname, '..', 'native', 'redact.ps1');
for (const img of process.argv.slice(2)) {
  const t0 = Date.now();
  const out = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ps], { env: { ...process.env, KADRAJ_IN: path.resolve(img) }, encoding: 'utf8' });
  const ocr = JSON.parse(out.trim().split('\n').pop());
  const found = findSensitive(ocr);
  console.log(`\n${path.basename(img)} (${Date.now() - t0} ms, OCR dili ${ocr.lang}, yüz algılama ${ocr.faceOk ? 'var' : 'yok'}): ${summarize(found) || 'bulunamadı'}`);
  for (const f of found) console.log(`  ${f.cat.padEnd(6)} ${JSON.stringify(f.rect)} ${f.text}`);
  if (ocr.errors && ocr.errors.length) console.log('  hatalar:', ocr.errors.join('; '));
}
if (!fs.existsSync(ps)) { fails++; console.log('FAIL  native/redact.ps1 yok'); }
console.log(fails ? `\n${fails} test başarısız` : '\nTüm testler geçti');
process.exit(fails ? 1 : 0);
