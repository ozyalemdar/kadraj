const $ = (s) => document.querySelector(s);
const appEl = $('#app');

const ICONS = {
  region: '<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><circle cx="12" cy="12" r="2.5"/>',
  fullscreen: '<rect x="3" y="4" width="18" height="13" rx="1.5"/><path d="M8 21h8M12 17v4"/>',
  scroll: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 9l3-3 3 3M9 15l3 3 3-3"/>',
  window: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M6 6.5h.01M8.5 6.5h.01"/>',
  delay: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M9 2h6"/>',
  video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3z"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 010 11H11"/>',
  redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 000 11H13"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2"/>',
  export: '<path d="M12 3v12M7 8l5-5 5 5"/><path d="M5 14v6h14v-6"/>',
  folder: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9L7 7M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  dup: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 012-2h10"/><path d="M14 11v6M11 14h6"/>',
  front: '<rect x="8" y="8" width="12" height="12" rx="2" fill="currentColor" fill-opacity=".3"/><path d="M4 16V4h12"/>',
  back: '<rect x="4" y="4" width="12" height="12" rx="2" fill="currentColor" fill-opacity=".3"/><path d="M20 8v12H8"/>',
  select: '<path d="M5 3l14 8-6.5 1.8L9.5 19z"/>',
  smart: '<rect x="3" y="3" width="11" height="7" rx="2" stroke-dasharray="2.5 2.5"/><path d="M10 12l10 4-4.3 1.7L14 22z"/>',
  ocr: '<path d="M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4"/><path d="M8 9V8h8v1M12 8v8M10.5 16h3"/>',
  edit: '<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>',
  crop: '<path d="M6 2v14h14M2 6h14v14"/>',
  arrow: '<path d="M5 19L18 6M9 5.5h9.5V15"/>',
  line: '<path d="M5 19L19 5"/>',
  rect: '<rect x="4" y="6" width="16" height="12" rx="1.5"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="9" ry="6.5"/>',
  text: '<path d="M5 7V5h14v2M12 5v14M9 19h6"/>',
  callout: '<path d="M4 5h16v10H11l-5 4v-4H4z"/><path d="M8 9h8M8 12h5"/>',
  step: '<circle cx="12" cy="12" r="9"/><path d="M10.5 8.5L13 7v10"/>',
  highlight: '<path d="M15 4l5 5-8.5 8.5H7v-4.5z"/><path d="M4 21h16"/>',
  pen: '<path d="M4 19c3-1 4.5-5 7-8s5.5-5 9-6"/><circle cx="4" cy="19" r="1"/>',
  blur: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16"/>',
  shield: '<path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
  steps: '<rect x="3" y="4" width="8" height="7" rx="1.5"/><rect x="13" y="13" width="8" height="7" rx="1.5"/><path d="M11 7.5h3a2 2 0 012 2V13"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  doc: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  cutout: '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><path d="M8.2 7.4L20 17M8.2 16.6L20 7"/>',
  bg: '<path d="M4 20h16"/><path d="M7 16.5l8.5-8.5 4 4-6.5 6.5H8z"/><path d="M4 4h2M4 8h2M8 4h2"/>',
  rotl: '<path d="M4 12a8 8 0 108-8H9"/><path d="M11 1L8 4l3 3"/>',
  rotr: '<path d="M20 12a8 8 0 11-8-8h3"/><path d="M13 1l3 3-3 3"/>',
  fliph: '<path d="M12 3v18" stroke-dasharray="2 2"/><path d="M9 7l-5 5 5 5zM15 7l5 5-5 5z"/>',
  flipv: '<path d="M3 12h18" stroke-dasharray="2 2"/><path d="M7 9l5-5 5 5zM7 15l5 5 5-5z"/>',
  simplify: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h6M7 13h10M7 17h4"/>',
};
const svg = (name) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;

const TOOLS = [
  ['select', 'Seç / taşı', 'V'], ['crop', 'Kırp', 'C'], ['cutout', 'Kesip çıkar', 'X'], ['smart', 'Akıllı taşı', 'M'], ['ocr', 'Metin tanıma', 'O'], ['bg', 'Arka plan silgisi', 'G'], null,
  ['arrow', 'Ok', 'A'], ['line', 'Çizgi', 'L'], ['rect', 'Dikdörtgen', 'R'], ['ellipse', 'Elips', 'E'], null,
  ['text', 'Metin', 'T'], ['callout', 'Etiket (kutulu metin)', 'K'], ['step', 'Adım numarası', 'N'], null,
  ['highlight', 'Vurgulayıcı', 'H'], ['pen', 'Serbest çizim', 'P'], ['blur', 'Bulanıklaştır', 'B'],
];
const TOOL_NAMES = { ...Object.fromEntries(TOOLS.filter(Boolean).map(([id, name]) => [id, name])), cursor: 'Fare imleci', simple: 'Sadeleştirilmiş öğe' };
const COLORS = ['#ff3b30', '#ff9500', '#ffcc00', '#34c759', '#0a84ff', '#5e5ce6', '#ff2d55', '#1c1c1e', '#8e8e93', '#ffffff'];

let lib = [];
let current = null; // library item currently open

/* ---------- toast ---------- */
let toastT;
function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), ms);
}

/* ---------- top bar ---------- */
function buildTopbar() {
  const caps = [
    ['image', 'region', 'Bölge', 'Bölge yakala (PrtSc / Ctrl+Shift+X)', 'primary'],
    ['fullscreen', 'fullscreen', 'Tam ekran', 'Tam ekran yakala (Ctrl+Shift+F)'],
    ['scroll', 'scroll', 'Kaydırmalı', 'Uzun sayfayı ya da geniş tabloyu kaydırarak tek görüntüde yakala (Ctrl+Alt+S)'],
    ['window', 'window', 'Pencere', 'Bir pencereyi yakala'],
    ['steps', 'steps', 'Adımlar', 'Adım adım kılavuz: tıkladığınız her adımı otomatik kaydeder (Ctrl+Shift+G)'],
    ['video', 'video', 'Video', 'Ekran videosu kaydet (Ctrl+Shift+R)', 'rec'],
  ];
  $('#capGroup').innerHTML = caps.map(([id, icon, label, title, cls]) =>
    `<button class="btn cap ${cls || ''}" data-cap="${id}" title="${title}">${svg(icon)}<span>${label}</span></button>`).join('') + `
    <div class="delay-box" id="delayBox" title="Görüntü yakalamadan önce bekler; menü açmak gibi hazırlıklar için. Geri sayım Esc ile iptal edilir.">
      <button class="btn" id="delayToggle" role="switch">${svg('delay')}<span>Gecikme</span><i class="switch"></i></button>
      <label><input type="number" id="delaySec" min="1" max="60" step="1" aria-label="Gecikme süresi (saniye)"> sn</label>
    </div>`;

  $('#actions').innerHTML = `
    <button class="btn update" id="aUpdate" style="display:none" title="Yeni sürümü yükle ve yeniden başlat"></button>
    <button class="btn icon" id="aUndo" title="Geri al (Ctrl+Z)">${svg('undo')}</button>
    <button class="btn icon" id="aRedo" title="Yinele (Ctrl+Y)">${svg('redo')}</button>
    <span class="vsep"></span>
    <button class="btn" id="aCopy" title="Panoya kopyala (Ctrl+C)">${svg('copy')}<span>Kopyala</span></button>
    <button class="btn" id="aSaveAs" title="Farklı kaydet (Ctrl+Shift+S)">${svg('export')}<span>Dışa aktar</span></button>
    <button class="btn icon" id="aReveal" title="Klasörde göster">${svg('folder')}</button>
    <span class="vsep"></span>
    <button class="btn icon" id="aSettings" title="Ayarlar">${svg('gear')}</button>`;

  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-cap]');
    if (!b) return;
    const mode = b.dataset.cap;
    if (mode === 'window') openWindowPicker();
    else snag.send('app:capture', mode);
  });
  $('#aUndo').onclick = undoAny;
  $('#aRedo').onclick = redoAny;
  $('#aCopy').onclick = copyCurrent;
  $('#aSaveAs').onclick = exportCurrent;
  $('#aReveal').onclick = () => snag.send('lib:reveal', current && current.path);
  $('#aSettings').onclick = openSettings;
  $('#aUpdate').onclick = () => snag.send('app:installUpdate');
  $('#openFolder').onclick = () => snag.send('lib:reveal');
}

const isGuide = () => current && current.type === 'guide';
function undoAny() { if (isGuide()) Guide.undo(); else Editor.undo(); }
function redoAny() { if (isGuide()) Guide.redo(); else Editor.redo(); }
function updateActions() {
  const img = current && current.type === 'image';
  const guide = isGuide();
  $('#aUndo').disabled = guide ? !Guide.canUndo() : !img || !Editor.canUndo();
  $('#aRedo').disabled = guide ? !Guide.canRedo() : !img || !Editor.canRedo();
  $('#aCopy').disabled = !img && !guide;
  $('#aCopy').title = guide ? 'Adımları metin olarak kopyala (Ctrl+C)' : 'Panoya kopyala (Ctrl+C)';
  $('#aSaveAs').disabled = !current;
  $('#aReveal').disabled = false;
  document.querySelectorAll('.tool').forEach((t) => { t.disabled = !img; });
}

async function copyCurrent() {
  if (current && current.type === 'image' && Editor.tool === 'ocr') {
    const { picked } = Editor.textInfo();
    if (picked.length) { copyText(picked.join('\n')); return; }
  }
  if (isGuide()) { snag.send('clip:text', Guide.plainText()); toast('Adımlar metin olarak kopyalandı'); return; }
  if (!current || current.type !== 'image') return;
  snag.send('clip:image', Editor.exportDataURL());
  toast('Panoya kopyalandı');
}
async function exportCurrent() {
  if (!current) return;
  if (isGuide()) { openExportPicker(); return; }
  let out;
  if (current.type === 'image') {
    await Editor.flushSave();
    out = await snag.invoke('doc:saveAs', { dataURL: Editor.exportDataURL(), name: current.name });
  } else {
    out = await snag.invoke('file:saveCopy', current.path);
  }
  if (out) toast(`Kaydedildi: ${out}`);
}

/* ---------- tools ---------- */
function buildTools() {
  $('#tools').innerHTML = TOOLS.map((t) => (t
    ? `<button class="tool" data-tool="${t[0]}" title="${t[1]} (${t[2]})">${svg(t[0])}</button>`
    : '<div class="gap"></div>')).join('');
  $('#tools').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tool]');
    if (b) setTool(b.dataset.tool);
  });
  setTool('arrow');
}
function setTool(t) {
  Editor.setTool(t);
  document.querySelectorAll('.tool').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  if (t === 'ocr' && !Editor.textScanned()) scanText();
}
function copyText(text) { snag.send('clip:text', text); toast('Metin kopyalandı'); }

/* ---------- text recognition ---------- */
let reading = false;
async function scanText() {
  if (!current || current.type !== 'image' || !Editor.hasImage() || reading) return;
  reading = true;
  const it = current;
  let again = false;
  renderProps();
  try {
    const src = Editor.textSource();
    const res = await snag.invoke('redact:text', src.url);
    if (current !== it) { again = true; return; }
    if (res.error) { toast(`Metin okunamadı: ${res.error}`, 5000); return; }
    if (!res.ocr) { toast('Windows metin tanıma dili bulunamadı', 5000); return; }
    Editor.setText(res.lines, src.cuts);
    if (!Editor.textInfo().count) toast('Görüntüde metin bulunamadı', 3500);
  } catch (err) { toast(`Metin okunamadı: ${err.message || err}`, 5000); } finally {
    reading = false;
    renderProps();
    if (again && Editor.tool === 'ocr' && !Editor.textScanned()) scanText();
  }
}

/* ---------- properties panel ---------- */
function renderProps() {
  const el = $('#props');
  if (!current) {
    el.innerHTML = `<div><h3>Başlarken</h3><div class="hint">
      <p><kbd>PrtSc</kbd> veya <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>X</kbd> ile alan seçin, ardından burada açıklama ekleyin.</p>
      <p>Yakalamalar otomatik kaydedilir ve panoya kopyalanır. Küçük resimleri doğrudan e-posta, Teams ya da Word'e sürükleyebilirsiniz.</p></div></div>`;
    return;
  }
  if (current.type === 'guide') { renderGuideProps(el); return; }
  if (current.type === 'video') {
    el.innerHTML = `<div><div class="title">Video</div></div>
      <div><h3>Dosya</h3><div class="hint">${current.name}<br>${(current.size / 1048576).toFixed(1)} MB</div></div>
      <div class="btn-row"><button class="sbtn" id="pVidSave">${svg('export')}Farklı kaydet</button>
      <button class="sbtn" id="pVidReveal">${svg('folder')}Klasörde göster</button></div>
      <div class="hint">İpucu: küçük resmi doğrudan bir sohbet ya da e-postaya sürükleyerek paylaşabilirsiniz.</div>`;
    $('#pVidSave').onclick = exportCurrent;
    $('#pVidReveal').onclick = () => snag.send('lib:reveal', current.path);
    return;
  }
  const info = Editor.propsInfo();
  const v = info.values;
  let html = `<div><div class="title">${TOOL_NAMES[info.kind] || 'Araç'} ${info.selected ? '<small>· seçili nesne</small>' : ''}</div></div>`;

  if (info.show.color) {
    html += `<div><h3>Renk</h3><div class="swatches">${COLORS.map((c) =>
      `<button class="sw ${v.color && v.color.toLowerCase() === c ? 'active' : ''}" style="background:${c}" data-color="${c}" title="${c}"></button>`).join('')}
      </div><div style="margin-top:8px" class="range"><label class="sbtn" style="position:relative;overflow:hidden">
      Özel renk<input type="color" id="pColor" value="${v.color || '#ff3b30'}" style="position:absolute;inset:0;opacity:0;cursor:pointer"></label>
      <span style="text-align:left">${(v.color || '').toUpperCase()}</span></div></div>`;
  }
  if (info.show.width) {
    html += `<div><h3>${info.widthLabel}</h3><div class="range"><input type="range" id="pWidth" min="1" max="${info.kind === 'blur' ? 12 : 24}" value="${v.width || 4}"><span>${v.width || 4}</span></div></div>`;
  }
  if (info.show.fontSize) {
    html += `<div><h3>Boyut</h3><div class="range"><input type="range" id="pSize" min="10" max="120" value="${v.fontSize || 28}"><span>${v.fontSize || 28}</span></div></div>`;
  }
  if (info.show.fill || info.show.shadow || info.show.soft) {
    html += '<div><h3>Stil</h3>';
    if (info.show.fill) html += `<div class="toggle ${v.fill ? 'on' : ''}" data-toggle="fill"><span>${info.fillLabel}</span><span class="switch"></span></div>`;
    if (info.show.shadow) html += `<div class="toggle ${v.shadow ? 'on' : ''}" data-toggle="shadow"><span>Gölge</span><span class="switch"></span></div>`;
    if (info.show.soft) html += `<div class="toggle ${v.soft ? 'on' : ''}" data-toggle="soft"><span>Yumuşak bulanıklık (kapalıysa piksel)</span><span class="switch"></span></div>`;
    html += '</div>';
  }
  if (info.show.crop) {
    html += `<div><h3>Kırpma</h3><div class="hint">Saklamak istediğiniz alanı sürükleyin.</div>
      ${info.cropped ? '<div class="btn-row" style="margin-top:8px"><button class="sbtn" id="pResetCrop">Kırpmayı sıfırla</button></div>' : ''}</div>`;
  }
  if (info.kind === 'select' && !info.selected) {
    html += `<div><h3>Seçim</h3><div class="hint">Bir nesneye tıklayarak seçin, sürükleyerek taşıyın, köşelerden boyutlandırın.
      Metni düzenlemek için çift tıklayın. <kbd>Del</kbd> siler, ok tuşları kaydırır.</div></div>`;
  }
  if (info.kind === 'ocr') {
    const { count, picked } = Editor.textInfo();
    if (reading) html += '<div class="hint">Metin okunuyor…</div>';
    else if (picked.length) {
      html += `<div><h3>${picked.length > 1 ? `${picked.length} satır seçili` : 'Seçili metin'}</h3><div class="hint" id="pOcrText" style="white-space:pre-wrap;user-select:text;max-height:160px;overflow:auto"></div>
        <div class="btn-row" style="margin-top:8px"><button class="sbtn primary" id="pOcrCopy" title="Metni kopyala (Ctrl+C)">${svg('copy')}Kopyala</button>
        ${picked.length === 1 ? `<button class="sbtn" id="pOcrEdit" title="Metni değiştir (çift tıklama)">${svg('edit')}Düzenle</button>` : ''}
        <button class="sbtn danger" id="pOcrDel" title="Metni görüntüden sil (Del)">${svg('trash')}Sil</button></div></div>`;
    } else {
      html += `<div><h3>Metin tanıma</h3><div class="hint"><p>${Editor.textScanned() ? `${count} satır bulundu. ` : ''}Bir satıra tıklayıp kopyalayın ya da silin, çift tıklayıp değiştirin. Sürükleyerek birden çok satır seçebilirsiniz.</p>
        <p>Görüntü bilgisayarınızda okunur, hiçbir yere gönderilmez.</p></div>
        <div class="btn-row" style="margin-top:8px">${count ? `<button class="sbtn primary" id="pOcrAll">${svg('copy')}Tüm metni kopyala</button>` : ''}
        <button class="sbtn" id="pOcrScan">Yeniden tara</button></div></div>`;
    }
  }
  if (info.kind === 'smart' && !info.selected) {
    html += `<div><h3>Akıllı taşı</h3><div class="hint">
      <p>Görüntüdeki düğme, yazı, simge ve kutular otomatik algılanır. Üzerine gelin, sürükleyip taşıyın; eski yeri zemin rengiyle dolar.</p>
      <p><kbd>Alt</kbd> basılıyken bir üstteki kutu seçilir. Algılanmayan bir alan için boş yerden başlayarak çerçeve çizin.</p></div></div>`;
  }
  if (info.kind === 'smart' && info.selected) {
    html += '<div class="hint">Sürükleyin ya da ok tuşlarıyla kaydırın. <kbd>Del</kbd> öğeyi görüntüden siler.</div>';
  }
  if (info.kind === 'blur' && !info.selected) {
    html += `<div><h3>Akıllı karartma</h3><div class="hint">E-posta, telefon, kart numarası, IBAN, T.C. kimlik no, IP adresi ve yüzleri
      bulup otomatik karartır. Görüntü bilgisayarınızda taranır, hiçbir yere gönderilmez.</div>
      <div class="btn-row" style="margin-top:8px"><button class="sbtn primary" id="pRedact">${svg('shield')}Hassas bilgileri karart</button></div></div>`;
  }
  if (info.kind === 'cutout') {
    const st = Editor.style('cutout');
    html += `<div><h3>Kesip çıkar</h3><div class="seg" id="pAxis">
        <button class="sbtn ${st.axis !== 'x' ? 'on' : ''}" data-axis="y">Yatay şerit</button><button class="sbtn ${st.axis === 'x' ? 'on' : ''}" data-axis="x">Dikey şerit</button></div></div>
      <div><h3>Birleşme yeri</h3><div class="seg" id="pSeam">${[['none', 'Düz'], ['torn', 'Yırtık'], ['wave', 'Dalga'], ['saw', 'Testere']].map(([id, n]) =>
        `<button class="sbtn ${(st.seam || 'torn') === id ? 'on' : ''}" data-seam="${id}">${n}</button>`).join('')}</div>
      <div class="hint" style="margin-top:8px">Çıkarmak istediğiniz şeridi sürükleyin; kalan parçalar birleştirilir. Ctrl+Z geri alır.</div></div>`;
  }
  if (info.kind === 'bg') {
    const tol = Editor.style('bg').tol;
    html += `<div><h3>Tolerans</h3><div class="range"><input type="range" id="pTol" min="0" max="100" value="${tol}"><span>${tol}</span></div>
      <div class="hint" style="margin-top:8px">Silmek istediğiniz renge tıklayın: ona bağlı benzer renkler saydam olur. Tolerans yükseldikçe daha çok renk silinir.</div>
      <div class="btn-row" style="margin-top:8px"><button class="sbtn primary" id="pBgAuto">${svg('bg')}Arka planı otomatik kaldır</button></div>
      <div class="hint" style="margin-top:8px">Saydam kısımlar PNG'de ve panoda saydam kalır.</div></div>`;
  }
  if (info.kind === 'simple' && info.selected) {
    html += '<div class="hint">Sadeleştirilmiş öğe: sürükleyerek taşıyın, <kbd>Del</kbd> ile kaldırın (asıl görüntü geri görünür).</div>';
  }
  if (info.kind === 'cursor') {
    const pct = Math.round((v.scale || 1) * 100);
    html += `<div><h3>Boyut</h3><div class="range"><input type="range" id="pCurSize" min="30" max="400" step="10" value="${pct}"><span>%${pct}</span></div></div>
      <div class="hint">Sürükleyerek taşıyın, köşelerden büyütüp küçültün. <kbd>Del</kbd> imleci kaldırır.</div>`;
  }
  if (info.kind === 'step' && !info.selected) {
    html += '<div class="hint">Her tıklama bir sonraki numarayı ekler.</div>';
  }
  if (['arrow', 'line', 'rect', 'ellipse'].includes(info.kind) && !info.selected) {
    html += '<div class="hint"><kbd>Shift</kbd> basılı tutarak 45° açı veya kare çizin.</div>';
  }
  if (info.selected) {
    html += `<div><h3>Nesne</h3><div class="btn-row">
      <button class="sbtn" id="pDup" title="Çoğalt (Ctrl+D)">${svg('dup')}Çoğalt</button>
      ${info.show.order ? `<button class="sbtn" id="pFront" title="Öne getir">${svg('front')}</button>
      <button class="sbtn" id="pBack" title="Arkaya gönder">${svg('back')}</button>` : ''}
      ${info.show.putBack ? `<button class="sbtn" id="pPutBack" title="Öğeyi ilk yerine döndür">${svg('undo')}Yerine koy</button>` : ''}
      <button class="sbtn danger" id="pDel" title="Sil (Del)">${svg('trash')}Sil</button></div></div>`;
  }
  if (info.size) {
    const f = info.frame;
    html += `<div style="margin-top:auto"><h3>Kenarlık ve kenar</h3>
      <div class="range"><input type="range" id="pBorder" min="0" max="40" value="${f.border}"><span>${f.border} px</span></div>
      <div class="swatches small" style="margin-top:8px">${['#1c1c1e', '#ffffff', '#8e8e93', '#ff3b30', '#ff9500', '#34c759', '#0a84ff', '#5e5ce6'].map((c) =>
        `<button class="sw ${f.color.toLowerCase() === c ? 'active' : ''}" style="background:${c}" data-fcolor="${c}" title="Kenarlık rengi ${c}"></button>`).join('')}</div>
      <div class="seg" id="pEdge" style="margin-top:8px">${[['none', 'Düz'], ['torn', 'Yırtık'], ['wave', 'Dalga'], ['saw', 'Testere']].map(([id, n]) =>
        `<button class="sbtn ${f.edge === id ? 'on' : ''}" data-edge="${id}">${n}</button>`).join('')}</div>
      ${f.edge !== 'none' ? `<div class="seg" id="pSides" style="margin-top:6px">${[['t', 'Üst'], ['r', 'Sağ'], ['b', 'Alt'], ['l', 'Sol']].map(([id, n]) =>
        `<button class="sbtn ${f.sides.includes(id) ? 'on' : ''}" data-side="${id}">${n}</button>`).join('')}</div>` : ''}
      <div class="toggle ${f.shadow ? 'on' : ''}" id="pFShadow" style="margin-top:4px"><span>Gölge</span><span class="switch"></span></div></div>
      <div><h3>Görüntü</h3><div class="hint">${info.size.w} × ${info.size.h} px</div>
      <div class="btn-row" style="margin-top:8px">
        <button class="sbtn" id="pRotL" title="Sola döndür">${svg('rotl')}</button><button class="sbtn" id="pRotR" title="Sağa döndür">${svg('rotr')}</button>
        <button class="sbtn" id="pFlipH" title="Yatay çevir">${svg('fliph')}</button><button class="sbtn" id="pFlipV" title="Dikey çevir">${svg('flipv')}</button></div>
      <div class="resize-row"><input type="number" id="pW" min="1" value="${info.size.w}" aria-label="Genişlik"><span>×</span>
        <input type="number" id="pH" min="1" value="${info.size.h}" aria-label="Yükseklik"><span>px</span><button class="sbtn" id="pResize" title="Görüntüyü bu boyuta getir (en-boy oranı korunur)">Boyutlandır</button></div>
      <div class="btn-row" style="margin-top:8px">${info.kind !== 'blur' ? `<button class="sbtn" id="pRedact2" title="Hassas bilgileri bul ve karart">${svg('shield')}Akıllı karartma</button>` : ''}
      <button class="sbtn" id="pSimplify" title="Yazıları çubuklara, resimleri düz renk bloklarına çevirir">${svg('simplify')}${simplifying ? 'Sadeleştiriliyor…' : 'Sadeleştir'}</button>
      <button class="sbtn" id="pAddCursor" title="Görüntüye taşınabilir bir fare imleci ekle">${svg('select')}İmleç ekle</button>
      <button class="sbtn danger" id="pClear">Tüm açıklamaları temizle</button></div></div>`;
  }
  el.innerHTML = html;
  if ($('#pOcrText')) $('#pOcrText').textContent = Editor.textInfo().picked.join('\n');

  el.querySelectorAll('[data-color]').forEach((b) => { b.onclick = () => { Editor.setProp('color', b.dataset.color); renderProps(); }; });
  const pc = $('#pColor');
  if (pc) { pc.oninput = () => Editor.setProp('color', pc.value); pc.onchange = renderProps; }
  const bindRange = (id, key) => {
    const r = $(id);
    if (!r) return;
    r.oninput = () => { r.nextElementSibling.textContent = r.value; Editor.setProp(key, Number(r.value)); };
  };
  bindRange('#pWidth', 'width');
  bindRange('#pSize', 'fontSize');
  const cs = $('#pCurSize');
  if (cs) cs.oninput = () => { cs.nextElementSibling.textContent = `%${cs.value}`; Editor.setProp('scale', Number(cs.value) / 100); };
  el.querySelectorAll('[data-toggle]').forEach((t) => {
    t.onclick = () => { const on = !t.classList.contains('on'); Editor.setProp(t.dataset.toggle, on); renderProps(); };
  });
  const on = (id, fn) => { const b = $(id); if (b) b.onclick = fn; };
  on('#pResetCrop', () => Editor.resetCrop());
  on('#pDup', () => Editor.duplicateSel());
  on('#pFront', () => Editor.order(1));
  on('#pBack', () => Editor.order(-1));
  on('#pOcrCopy', () => copyText(Editor.textInfo().picked.join('\n')));
  on('#pOcrEdit', () => Editor.editText());
  on('#pOcrDel', () => Editor.eraseText());
  on('#pOcrAll', () => copyText(Editor.allText()));
  on('#pOcrScan', scanText);
  on('#pPutBack', () => Editor.putBack());
  on('#pDel', () => Editor.deleteSel());
  on('#pClear', () => Editor.clearAll());
  on('#pAddCursor', () => { setTool('select'); Editor.addCursor(); });
  on('#pRotL', () => Editor.rotate(-1));
  on('#pRotR', () => Editor.rotate(1));
  on('#pFlipH', () => Editor.flip(true));
  on('#pFlipV', () => Editor.flip(false));
  on('#pSimplify', simplifyImage);
  on('#pBgAuto', async () => { const n = await Editor.removeEdges(); toast(n ? 'Arka plan kaldırıldı' : 'Kenarlarda tek renkli bir arka plan bulunamadı', 3000); });
  const pw = $('#pW'), ph = $('#pH');
  if (pw) {
    const ratio = info.size.h / info.size.w;
    pw.oninput = () => { ph.value = Math.max(1, Math.round(pw.value * ratio)); };
    ph.oninput = () => { pw.value = Math.max(1, Math.round(ph.value / ratio)); };
    const go = () => { const w = Number(pw.value); if (w >= 1 && w !== info.size.w) Editor.resize(w / info.size.w); };
    $('#pResize').onclick = go;
    for (const i of [pw, ph]) i.onkeydown = (e) => { if (e.key === 'Enter') go(); };
  }
  const bd = $('#pBorder');
  if (bd) bd.oninput = () => { bd.nextElementSibling.textContent = `${bd.value} px`; Editor.setFrame({ border: Number(bd.value) }); };
  el.querySelectorAll('[data-fcolor]').forEach((b) => { b.onclick = () => { Editor.setFrame({ color: b.dataset.fcolor, border: info.frame.border || 6 }); renderProps(); }; });
  el.querySelectorAll('[data-edge]').forEach((b) => { b.onclick = () => { Editor.setFrame({ edge: b.dataset.edge }); renderProps(); }; });
  el.querySelectorAll('[data-side]').forEach((b) => {
    b.onclick = () => {
      const s = info.frame.sides, id = b.dataset.side;
      const next = s.includes(id) ? s.replace(id, '') : 'trbl'.split('').filter((c) => s.includes(c) || c === id).join('');
      if (next) { Editor.setFrame({ sides: next }); renderProps(); }
    };
  });
  on('#pFShadow', () => { Editor.setFrame({ shadow: !info.frame.shadow }); renderProps(); });
  el.querySelectorAll('[data-axis]').forEach((b) => { b.onclick = () => { Editor.setStyle('cutout', 'axis', b.dataset.axis); renderProps(); }; });
  el.querySelectorAll('[data-seam]').forEach((b) => { b.onclick = () => { Editor.setStyle('cutout', 'seam', b.dataset.seam); renderProps(); }; });
  const tl = $('#pTol');
  if (tl) tl.oninput = () => { tl.nextElementSibling.textContent = tl.value; Editor.setStyle('bg', 'tol', Number(tl.value)); };
  on('#pRedact', smartRedact);
  on('#pRedact2', smartRedact);
}

/* ---------- simplify ---------- */
let simplifying = false;
async function simplifyImage() {
  if (!current || current.type !== 'image' || simplifying) return;
  simplifying = true;
  const it = current;
  renderProps();
  try {
    const src = Editor.textSource();
    const res = await snag.invoke('redact:text', src.url);
    if (current !== it) return;
    if (res.error) { toast(`Sadeleştirilemedi: ${res.error}`, 5000); return; }
    const n = Editor.simplify(res.lines || []);
    toast(n ? `${n} öğe sadeleştirildi. Ctrl+Z geri alır` : 'Sadeleştirilecek yazı ya da resim bulunamadı', 3500);
    if (!res.ocr) toast('Windows metin tanıma dili bulunamadı; yalnızca resimler sadeleştirildi', 5000);
  } catch (err) { toast(`Sadeleştirilemedi: ${err.message || err}`, 5000); } finally {
    simplifying = false;
    renderProps();
  }
}

/* ---------- step guide ---------- */
window.svgIcon = svg;
const EXPORTS = [
  ['docx', 'Word', 'Düzenlenebilir .docx belgesi'],
  ['pdf', 'PDF', 'Yazdırmaya ve paylaşmaya hazır'],
  ['html', 'Web sayfası', 'Görseller içinde, tek .html dosyası'],
  ['md', 'Markdown', '.md dosyası + görsel klasörü'],
];
function renderGuideProps(el) {
  const d = Guide.data;
  if (!d) { el.innerHTML = '<div class="hint">Yükleniyor…</div>'; return; }
  const blurred = d.steps.reduce((n, s) => n + ((s.blur && s.blur.length) || 0), 0);
  el.innerHTML = `<div><div class="title">${svg('steps')}Adım kılavuzu</div></div>
    <div class="stat"><span>${d.steps.length} adım</span><span>${blurred ? `${blurred} alan karartıldı` : ''}</span></div>
    <div><h3>Dışa aktar</h3><div class="btn-row">
      ${EXPORTS.map(([f, label]) => `<button class="sbtn${f === 'docx' ? ' primary' : ''}" data-export="${f}">${svg('doc')}${label}</button>`).join('')}
      <button class="sbtn" id="gCopy" title="Adımları numaralı metin olarak kopyala">${svg('copy')}Metni kopyala</button></div></div>
    <div><h3>Görünüm</h3>
      <div class="toggle ${d.showMarkers ? 'on' : ''}" id="gMarkers"><span>Tıklama işaretlerini göster</span><span class="switch"></span></div>
      <div class="btn-row" style="margin-top:6px">
        <button class="sbtn" id="gWin" title="Her adımda yalnızca tıklanan pencereyi göster">${svg('window')}Pencere</button>
        <button class="sbtn" id="gFull" title="Her adımda tüm ekranı göster">${svg('fullscreen')}Tam ekran</button></div></div>
    <div><h3>Akıllı karartma</h3><div class="hint">Tüm adım görüntülerinde e-posta, telefon, kart numarası, IBAN, T.C. kimlik no, IP adresi ve yüzleri bulup karartır.</div>
      <div class="btn-row" style="margin-top:8px"><button class="sbtn" id="gRedact">${svg('shield')}Tüm adımlarda karart</button>
      ${blurred ? `<button class="sbtn" id="gUnredact">Karartmaları kaldır</button>` : ''}</div></div>
    <div class="hint" style="margin-top:auto">Adım metnine tıklayarak düzenleyin. Bir adımın üzerine gelince taşıma, görünüm ve silme düğmeleri çıkar.
      Yeni kılavuz için <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>G</kbd>.</div>`;
  el.querySelectorAll('[data-export]').forEach((b) => { b.onclick = () => exportGuide(b.dataset.export); });
  $('#gCopy').onclick = copyCurrent;
  $('#gMarkers').onclick = () => Guide.setMarkers(!d.showMarkers);
  $('#gWin').onclick = () => Guide.setAllViews('window');
  $('#gFull').onclick = () => Guide.setAllViews('full');
  $('#gRedact').onclick = redactGuide;
  const un = $('#gUnredact');
  if (un) un.onclick = () => { if (Guide.clearRedactions()) toast('Karartmalar kaldırıldı'); };
}
async function exportGuide(format) {
  $('#exportPicker').classList.add('hidden');
  if (Guide.busy) return;
  toast('Dışa aktarılıyor…', 60000);
  const res = await Guide.exportAs(format);
  if (!res || (!res.file && !res.error)) { toast('İptal edildi'); return; }
  if (res.error) { toast(`Dışa aktarılamadı: ${res.error}`, 5000); return; }
  toast(`Kaydedildi: ${res.file}`, 4000);
  snag.send('guide:open', res.file);
}
function openExportPicker() {
  $('#exportGrid').innerHTML = EXPORTS.map(([f, label, desc]) => `<button data-fmt="${f}"><b>${label}</b><span>${desc}</span></button>`).join('');
  $('#exportGrid').querySelectorAll('[data-fmt]').forEach((b) => { b.onclick = () => exportGuide(b.dataset.fmt); });
  $('#exportPicker').classList.remove('hidden');
}
async function redactGuide() {
  const b = $('#gRedact');
  if (b) b.disabled = true;
  const res = await Guide.redactAll((i, n) => {
    toast(`Hassas bilgiler aranıyor… ${i}/${n}`, 60000);
    const bb = $('#gRedact');
    if (bb) { bb.disabled = true; bb.lastChild.textContent = `Taranıyor ${i}/${n}`; }
  });
  renderProps();
  if (!res) return;
  if (res.error) { toast(`Taranamadı: ${res.error}`, 5000); return; }
  if (!res.total) { toast('Yeni hassas bilgi bulunamadı', 3500); return; }
  const names = { email: 'e-posta', phone: 'telefon', card: 'kart numarası', iban: 'IBAN', tckn: 'T.C. kimlik no', ip: 'IP adresi', face: 'yüz' };
  toast(`${res.total} alan karartıldı: ${Object.entries(res.counts).map(([c, n]) => `${n} ${names[c] || c}`).join(', ')}`, 6000);
}
Guide.on('change', () => { if (isGuide()) { updateActions(); renderProps(); } });
Guide.on('saved', (dir, data) => {
  const it = lib.find((x) => x.path === dir);
  if (!it) return;
  it.name = data.title; it.count = data.steps.length;
  const idx = lib.indexOf(it);
  const badge = $('#thumbs').children[idx] && $('#thumbs').children[idx].querySelector('.badge');
  if (badge) badge.lastChild.textContent = `KILAVUZ · ${it.count} ADIM`;
});

let redacting = false;
async function smartRedact() {
  if (!current || current.type !== 'image' || redacting) return;
  redacting = true;
  const it = current;
  document.querySelectorAll('#pRedact, #pRedact2').forEach((b) => { b.disabled = true; b.lastChild.textContent = 'Taranıyor…'; });
  toast('Hassas bilgiler aranıyor…', 60000);
  try {
    await Editor.flushSave();
    const res = await snag.invoke('redact:scan', { path: it.path });
    if (current !== it) return;
    if (res.error) { toast(`Taranamadı: ${res.error}`, 5000); return; }
    const n = Editor.addRedactions(res.items.map((x) => x.rect));
    if (!res.ocr) toast('Windows metin tanıma dili bulunamadı; yalnızca yüzler arandı', 5000);
    else if (!res.items.length) toast('Hassas bilgi bulunamadı', 3500);
    else if (!n) toast('Bulunan alanlar zaten karartılmış', 3500);
    else toast(`${n} alan karartıldı: ${res.summary}. Geri almak için Ctrl+Z`, 6000);
  } finally {
    redacting = false;
    renderProps();
  }
}

/* ---------- library ---------- */
async function refreshLib() {
  lib = await snag.invoke('lib:list');
  renderThumbs();
}
function renderThumbs() {
  const box = $('#thumbs');
  $('#libCount').textContent = lib.length ? `(${lib.length})` : '';
  if (!lib.length) { box.innerHTML = '<div class="none">Henüz yakalama yok — PrtSc tuşuna basarak başlayın.</div>'; return; }
  box.innerHTML = '';
  for (const it of lib) {
    const d = document.createElement('div');
    d.className = `thumb${current && current.path === it.path ? ' active' : ''}`;
    d.draggable = true;
    d.title = `${it.name}\nSürükleyip başka bir uygulamaya bırakabilirsiniz`;
    d.innerHTML = (it.type === 'guide'
      ? `<img src="${it.url}" class="tall" loading="lazy" alt=""><span class="badge guide"><i></i>KILAVUZ · ${it.count} ADIM</span>`
      : it.type === 'video'
      ? `<video src="${it.url}#t=0.2" preload="metadata" muted></video><span class="badge"><i></i>VİDEO</span>`
      : `<img src="${it.url}" loading="lazy" alt="">`)
      + `<button class="del" title="Geri dönüşüm kutusuna taşı">${svg('trash')}</button>`;
    const im = d.querySelector('img');
    if (im && it.type !== 'guide') {
      im.onload = () => {
        if (im.naturalHeight / im.naturalWidth > 2.5) {
          im.classList.add('tall');
          if (!d.querySelector('.badge')) d.insertAdjacentHTML('beforeend', '<span class="badge long"><i></i>UZUN</span>');
        }
      };
    }
    d.onclick = () => openItem(it);
    d.querySelector('.del').onclick = (ev) => { ev.stopPropagation(); removeItem(it); };
    d.ondragstart = (ev) => { ev.preventDefault(); if (it.type !== 'guide') snag.send('drag:start', it.path); };
    box.appendChild(d);
  }
}
async function removeItem(it) {
  const q = it.type === 'guide'
    ? `"${it.name}" kılavuzu ve adım görüntüleri Geri Dönüşüm Kutusu'na taşınsın mı?`
    : `"${it.name}" Geri Dönüşüm Kutusu'na taşınsın mı?`;
  if (!confirm(q)) return;
  if (current && current.path === it.path) await closeCurrent();
  try { await snag.invoke('lib:delete', it.path); } catch {
    await refreshLib();
    toast('Silinemedi: dosya kullanımda ya da antivirüs engelliyor', 5000);
    return;
  }
  await refreshLib();
  toast('Geri Dönüşüm Kutusu\'na taşındı');
}
async function closeCurrent() {
  await Editor.close();
  await Guide.close();
  const v = $('#video');
  v.pause(); v.removeAttribute('src'); v.load();
  current = null;
  appEl.classList.remove('has-image', 'has-video', 'has-guide');
  renderProps(); updateActions(); renderThumbs();
}
async function openItem(it) {
  if (!it) return;
  if (current && current.path === it.path) return;
  await Editor.flushSave();
  await Guide.flush();
  current = it;
  const v = $('#video');
  if (it.type !== 'guide') { await Guide.close(); appEl.classList.remove('has-guide'); }
  if (it.type === 'guide') {
    v.pause(); v.removeAttribute('src');
    await Editor.close();
    appEl.classList.remove('has-image', 'has-video');
    appEl.classList.add('has-guide');
    try { await Guide.open(it); } catch (err) { toast(`Açılamadı: ${err.message || err}`); }
  } else if (it.type === 'image') {
    v.pause(); v.removeAttribute('src');
    appEl.classList.remove('has-video');
    appEl.classList.add('has-image');
    try { await Editor.open(it.path); } catch (err) { toast(`Açılamadı: ${err.message || err}`); }
    if (Editor.tool === 'ocr') scanText();
  } else {
    await Editor.close();
    appEl.classList.remove('has-image');
    appEl.classList.add('has-video');
    v.src = it.url;
    v.onloadedmetadata = () => {
      if (v.duration === Infinity) {
        v.currentTime = 1e101;
        v.ontimeupdate = () => { v.ontimeupdate = null; v.currentTime = 0; showVideoMeta(v); };
      } else showVideoMeta(v);
    };
  }
  renderThumbs(); renderProps(); updateActions();
  const active = document.querySelector('.thumb.active');
  if (active) active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function showVideoMeta(v) {
  const s = Math.round(v.duration || 0);
  $('#videoMeta').textContent = `${v.videoWidth} × ${v.videoHeight} · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/* ---------- window picker ---------- */
async function openWindowPicker() {
  const m = $('#winPicker');
  const grid = $('#winGrid');
  grid.innerHTML = '<div class="loading">Pencereler listeleniyor…</div>';
  m.classList.remove('hidden');
  const wins = await snag.invoke('capture:windows');
  if (!wins.length) { grid.innerHTML = '<div class="loading">Yakalanabilir pencere bulunamadı.</div>'; return; }
  grid.innerHTML = '';
  for (const w of wins) {
    const d = document.createElement('div');
    d.className = 'win';
    d.innerHTML = `<img src="${w.thumb}" alt=""><span></span>`;
    d.querySelector('span').textContent = w.name;
    d.onclick = async () => {
      grid.innerHTML = '<div class="loading">Yakalanıyor…</div>';
      const ok = await snag.invoke('capture:window', w.id);
      m.classList.add('hidden');
      if (ok === false) toast('Pencere yakalanamadı (simge durumunda olabilir)');
    };
    grid.appendChild(d);
  }
}

/* ---------- settings ---------- */
function updateText(u, packaged) {
  if (!packaged) return 'Geliştirme modu: güncelleme denetimi yalnızca kurulu sürümde çalışır.';
  switch (u.status) {
    case 'checking': return 'Denetleniyor…';
    case 'downloading': return `Yeni sürüm ${u.version || ''} indiriliyor… %${u.percent || 0}`;
    case 'ready': return `Sürüm ${u.version} indirildi. Yeniden başlatınca ya da çıkarken yüklenir.`;
    case 'latest': return 'En güncel sürümü kullanıyorsunuz.';
    case 'error': return `Denetlenemedi: ${u.message || 'bağlantı hatası'}`;
    default: return 'Açılışta ve her 4 saatte bir otomatik denetlenir.';
  }
}
function showUpdate(u, packaged = true) {
  const b = $('#aUpdate');
  if (u.status === 'ready') { b.style.display = ''; b.innerHTML = `${svg('export')}<span>Güncelle (${u.version})</span>`; } else b.style.display = 'none';
  const t = $('#setUpdate');
  if (t) t.textContent = updateText(u, packaged);
  const c = $('#setCheck');
  if (c) c.textContent = u.status === 'ready' ? 'Şimdi yükle' : 'Güncellemeleri denetle';
}
snag.on('app:update', (u) => showUpdate(u));

async function openSettings() {
  const { settings, shortcuts, captureDir, version, update, packaged } = await snag.invoke('settings:get');
  $('#setVersion').textContent = `Kadraj ${version}`;
  showUpdate(update, packaged);
  $('#setCheck').onclick = () => snag.send(update.status === 'ready' ? 'app:installUpdate' : 'app:checkUpdate');
  $('#setClip').checked = settings.copyToClipboard;
  $('#setMic').checked = settings.mic;
  $('#setLogin').checked = settings.openAtLogin;
  $('#setCursor').checked = settings.cursor;
  $('#setFps').value = String(settings.fps);
  $('#setDir').textContent = captureDir;
  $('#setKeys').innerHTML = shortcuts.map((s) =>
    `<span>${s.accelerator.split('+').map((k) => `<kbd>${k}</kbd>`).join('+')}</span><span>${s.label}</span>
     <span class="${s.ok ? 'good' : 'bad'}">${s.ok ? 'aktif' : 'başka uygulama kullanıyor'}</span>`).join('');
  $('#settings').classList.remove('hidden');
}
function showDelay(s) {
  $('#delayBox').classList.toggle('on', s.delayOn);
  $('#delayToggle').setAttribute('aria-checked', String(s.delayOn));
  $('#delaySec').value = $('#setDelay').value = s.delay;
}
function bindSettings() {
  const set = (patch) => snag.invoke('settings:set', patch);
  $('#setClip').onchange = (e) => set({ copyToClipboard: e.target.checked });
  $('#setMic').onchange = (e) => set({ mic: e.target.checked });
  $('#setLogin').onchange = (e) => set({ openAtLogin: e.target.checked });
  $('#setCursor').onchange = (e) => set({ cursor: e.target.checked });
  for (const el of [$('#setDelay'), $('#delaySec')]) el.onchange = () => set({ delay: Number(el.value) });
  $('#delaySec').onkeydown = (e) => { if (e.key === 'Enter') e.target.blur(); };
  $('#delayToggle').onclick = () => set({ delayOn: !$('#delayBox').classList.contains('on') });
  snag.on('settings:changed', showDelay);
  snag.invoke('settings:get').then(({ settings }) => showDelay(settings));
  $('#setFps').onchange = (e) => set({ fps: Number(e.target.value) });
  document.querySelectorAll('.modal').forEach((m) => {
    m.addEventListener('mousedown', (e) => { if (e.target === m || e.target.closest('[data-close]')) m.classList.add('hidden'); });
  });
}
async function renderKeysHint() {
  const { shortcuts } = await snag.invoke('settings:get');
  $('#keys').innerHTML = shortcuts.map((s) =>
    `<span class="${s.ok ? '' : 'off'}">${s.accelerator.split('+').map((k) => `<kbd>${k}</kbd>`).join(' + ')}</span><span>${s.label}</span>`).join('');
}

/* ---------- zoom ---------- */
function bindZoom() {
  $('#zoombar').addEventListener('click', (e) => {
    const z = e.target.closest('[data-z]');
    if (!z) return;
    ({ in: () => Editor.zoom(1.25), out: () => Editor.zoom(0.8), fit: () => Editor.fit(), 100: () => Editor.zoom(1, true) })[z.dataset.z]();
  });
  Editor.on('zoom', (s) => { $('#zoomVal').textContent = `${Math.round(s * 100)}%`; });
}

/* ---------- keyboard ---------- */
const TOOL_KEYS = Object.fromEntries(TOOLS.filter(Boolean).map(([id, , key]) => [key.toLowerCase(), id]));
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea, select')) return;
  if ([...document.querySelectorAll('.modal')].some((m) => !m.classList.contains('hidden'))) {
    if (e.key === 'Escape') document.querySelectorAll('.modal').forEach((m) => m.classList.add('hidden'));
    return;
  }
  const ctrl = e.ctrlKey || e.metaKey;
  const img = current && current.type === 'image';
  if (ctrl && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undoAny(); return; }
  if (ctrl && (e.key.toLowerCase() === 'y' || (e.shiftKey && e.key.toLowerCase() === 'z'))) { e.preventDefault(); redoAny(); return; }
  if (ctrl && e.key.toLowerCase() === 'c') { e.preventDefault(); copyCurrent(); return; }
  if (ctrl && e.key.toLowerCase() === 's') { e.preventDefault(); if (e.shiftKey) exportCurrent(); else Editor.flushSave().then(() => toast('Kaydedildi')); return; }
  if (ctrl && e.key.toLowerCase() === 'd') { e.preventDefault(); Editor.duplicateSel(); return; }
  if (ctrl && e.key === '0') { e.preventDefault(); Editor.fit(); return; }
  if (ctrl && e.key === '1') { e.preventDefault(); Editor.zoom(1, true); return; }
  if (ctrl || isGuide()) return;
  if (e.key === 'Delete' || e.key === 'Backspace') { Editor.deleteSel(); return; }
  if (e.key === 'Escape') { Editor.deselect(); return; }
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (arrows[e.key]) { e.preventDefault(); const m = e.shiftKey ? 10 : 1; Editor.nudge(arrows[e.key][0] * m, arrows[e.key][1] * m); return; }
  if (img && TOOL_KEYS[e.key.toLowerCase()]) setTool(TOOL_KEYS[e.key.toLowerCase()]);
});

/* ---------- events from main ---------- */
snag.on('capture:new', async ({ file, copied, render }) => {
  await refreshLib();
  const it = lib.find((x) => x.path === file);
  current = null;
  await openItem(it);
  if (it && it.type === 'image') {
    setTool('arrow');
    if (render && Editor.path === file) {
      // the captured cursor is an object of its own: write the picture with it
      await Editor.saveNow();
      if (copied) snag.send('clip:image', Editor.exportDataURL());
      toast(`${copied ? 'Yakalandı ve panoya kopyalandı' : 'Yakalandı'}. İmleci taşımak için Seç (V), kaldırmak için Del`, 4500);
    } else toast(copied ? 'Yakalandı ve panoya kopyalandı' : 'Yakalandı');
  } else if (it && it.type === 'guide') toast(`Kılavuz oluşturuldu: ${it.count} adım`, 3500);
  else if (it) toast('Video kaydedildi');
});
snag.on('app:toast', (msg) => toast(msg, 3500));

Editor.on('sel', () => { renderProps(); updateActions(); });
Editor.on('change', updateActions);
Editor.on('notice', (msg) => toast(msg, 4000));
Editor.on('saved', (p) => {
  const it = lib.find((x) => x.path === p);
  if (!it) return;
  it.url = `${it.url.split('?')[0]}?v=${Date.now()}`;
  const idx = lib.indexOf(it);
  const img = $('#thumbs').children[idx] && $('#thumbs').children[idx].querySelector('img');
  if (img) img.src = it.url;
});
window.addEventListener('beforeunload', () => { Editor.flushSave(); });

/* ---------- init ---------- */
buildTopbar();
buildTools();
bindSettings();
bindZoom();
renderProps();
updateActions();
renderKeysHint();
refreshLib().then(() => { if (lib[0]) openItem(lib[0]); });
