/* Step guide view: shows a recorded Step Capture as an editable document and exports it. */
(function () {
  const view = document.getElementById('guideView');
  const G = { dir: null, data: null, imgs: new Map(), renders: new Map(), saveT: null, undo: [], redo: [], busy: false, textSnap: null };
  const handlers = {};
  const emit = (ev, ...a) => (handlers[ev] || []).forEach((f) => f(...a));
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const icon = (name) => (window.svgIcon ? window.svgIcon(name) : '');

  /* ---------- images ---------- */
  function loadImg(name) {
    if (G.imgs.has(name)) return G.imgs.get(name);
    const dir = G.dir;
    const p = kadraj.invoke('guide:image', { dir, img: name }).then((url) => new Promise((res, rej) => {
      if (!url) { rej(new Error('Görüntü bulunamadı')); return; }
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = rej;
      im.src = url;
    }));
    G.imgs.set(name, p);
    return p;
  }
  const cropOf = (s, im) => (s.view === 'window' && s.win ? s.win : { x: 0, y: 0, w: im.naturalWidth, h: im.naturalHeight });
  function pixelate(g, im, r, crop) {
    const x = Math.max(r.x, crop.x), y = Math.max(r.y, crop.y);
    const w = Math.min(r.x + r.w, crop.x + crop.w) - x, h = Math.min(r.y + r.h, crop.y + crop.h) - y;
    if (w < 2 || h < 2) return;
    const block = 12;
    const t = document.createElement('canvas');
    t.width = Math.max(1, Math.ceil(w / block)); t.height = Math.max(1, Math.ceil(h / block));
    t.getContext('2d').drawImage(im, x, y, w, h, 0, 0, t.width, t.height);
    g.imageSmoothingEnabled = false;
    g.drawImage(t, 0, 0, t.width, t.height, x - crop.x, y - crop.y, w, h);
    g.imageSmoothingEnabled = true;
  }
  /* Renders a step as PNG data URL: crop to window, apply redactions, draw the click marker. */
  async function renderStep(s) {
    const key = JSON.stringify([s.img, s.view, s.win, s.click, s.blur, G.data.showMarkers]);
    if (G.renders.has(key)) return G.renders.get(key);
    const im = await loadImg(s.img);
    const c = cropOf(s, im);
    const cv = document.createElement('canvas');
    cv.width = c.w; cv.height = c.h;
    const g = cv.getContext('2d');
    g.drawImage(im, c.x, c.y, c.w, c.h, 0, 0, c.w, c.h);
    for (const b of s.blur || []) pixelate(g, im, b, c);
    if (G.data.showMarkers && s.click) {
      const x = s.click.x - c.x, y = s.click.y - c.y;
      if (x >= 0 && y >= 0 && x <= c.w && y <= c.h) {
        const r = Math.max(16, Math.min(34, Math.round(Math.max(c.w, c.h) / 55)));
        g.save();
        g.shadowColor = 'rgba(0,0,0,.35)'; g.shadowBlur = 6;
        g.fillStyle = 'rgba(255,90,54,.22)';
        g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
        g.shadowColor = 'transparent';
        g.lineWidth = Math.max(3, r * 0.16); g.strokeStyle = '#ff5a36';
        g.stroke();
        g.lineWidth = 1.5; g.strokeStyle = 'rgba(255,255,255,.9)';
        g.beginPath(); g.arc(x, y, r + Math.max(3, r * 0.16) / 2 + 1, 0, Math.PI * 2); g.stroke();
        g.restore();
      }
    }
    const url = cv.toDataURL('image/png');
    if (G.renders.size > 80) G.renders.clear();
    G.renders.set(key, url);
    return url;
  }

  /* ---------- state ---------- */
  const snapshot = () => JSON.stringify(G.data);
  function pushUndo(snap) {
    G.undo.push(snap || snapshot());
    if (G.undo.length > 100) G.undo.shift();
    G.redo = [];
  }
  function changed(rerender = true) {
    clearTimeout(G.saveT);
    G.saveT = setTimeout(save, 600);
    if (rerender) render();
    emit('change');
  }
  async function save() {
    clearTimeout(G.saveT); G.saveT = null;
    if (!G.dir || !G.data) return;
    await kadraj.invoke('guide:save', { dir: G.dir, guide: G.data });
    emit('saved', G.dir, G.data);
  }

  /* ---------- view ---------- */
  function fmtDate(iso) {
    try { return new Date(iso).toLocaleString('tr-TR', { dateStyle: 'long', timeStyle: 'short' }); } catch { return ''; }
  }
  function render() {
    if (!G.data) { view.innerHTML = ''; return; }
    const d = G.data;
    const scroll = view.scrollTop;
    view.innerHTML = `
      <div class="gdoc">
        <input class="gtitle" id="gTitle" value="${esc(d.title)}" spellcheck="false" placeholder="Kılavuz başlığı">
        <div class="gsub">${d.steps.length} adım · ${esc(fmtDate(d.created))}</div>
        ${d.steps.map((s, i) => `
        <div class="gstep" data-i="${i}">
          <div class="ghead">
            <span class="gn">${i + 1}</span>
            <textarea class="gtext" rows="1" spellcheck="false">${esc(s.text)}</textarea>
            <div class="gtools">
              <button data-act="up" title="Yukarı taşı" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
              <button data-act="down" title="Aşağı taşı" ${i === d.steps.length - 1 ? 'disabled' : ''}>${icon('down')}</button>
              <button data-act="view" title="${s.view === 'window' ? 'Tüm ekranı göster' : 'Yalnızca tıklanan pencereyi göster'}" ${s.win ? '' : 'disabled'}>${icon(s.view === 'window' ? 'fullscreen' : 'window')}</button>
              <button data-act="del" class="danger" title="Adımı sil">${icon('trash')}</button>
            </div>
          </div>
          <div class="gimg"><img alt="Adım ${i + 1}"><span class="gload">Yükleniyor…</span></div>
          ${s.app ? `<div class="gapp">${esc(s.app)}${s.blur && s.blur.length ? ` · ${s.blur.length} alan karartıldı` : ''}</div>` : ''}
        </div>`).join('')}
        ${d.steps.length ? '' : '<div class="gempty">Bu kılavuzda adım kalmadı.</div>'}
      </div>`;
    view.scrollTop = scroll;
    const title = view.querySelector('#gTitle');
    title.onfocus = () => { G.textSnap = snapshot(); };
    title.oninput = () => { d.title = title.value; changed(false); emit('title', d.title); };
    title.onblur = () => { if (G.textSnap && G.textSnap !== snapshot()) pushUndo(G.textSnap); G.textSnap = null; emit('change'); };
    view.querySelectorAll('.gstep').forEach((el) => {
      const i = Number(el.dataset.i);
      const s = d.steps[i];
      const ta = el.querySelector('.gtext');
      const fitTa = () => { ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight}px`; };
      requestAnimationFrame(fitTa);
      ta.onfocus = () => { G.textSnap = snapshot(); };
      ta.oninput = () => { s.text = ta.value; fitTa(); changed(false); };
      ta.onblur = () => { if (G.textSnap && G.textSnap !== snapshot()) pushUndo(G.textSnap); G.textSnap = null; emit('change'); };
      el.querySelectorAll('[data-act]').forEach((b) => { b.onclick = () => act(b.dataset.act, i); });
      const img = el.querySelector('img');
      renderStep(s).then((url) => { img.src = url; el.querySelector('.gload').remove(); })
        .catch(() => { el.querySelector('.gload').textContent = 'Görüntü bulunamadı'; });
    });
  }
  function act(a, i) {
    const steps = G.data.steps;
    pushUndo();
    if (a === 'up' && i > 0) [steps[i - 1], steps[i]] = [steps[i], steps[i - 1]];
    else if (a === 'down' && i < steps.length - 1) [steps[i + 1], steps[i]] = [steps[i], steps[i + 1]];
    else if (a === 'view') steps[i].view = steps[i].view === 'window' ? 'full' : 'window';
    else if (a === 'del') steps.splice(i, 1);
    else { G.undo.pop(); return; }
    changed();
  }

  /* ---------- exports ---------- */
  async function exportAs(format) {
    if (!G.data || G.busy) return null;
    G.busy = true;
    try {
      await save();
      const steps = [];
      for (const s of G.data.steps) {
        let dataURL = null;
        try { dataURL = await renderStep(s); } catch { dataURL = null; }
        steps.push({ text: s.text, dataURL });
      }
      return await kadraj.invoke('guide:export', {
        format, title: G.data.title, subtitle: `${fmtDate(G.data.created)} · ${G.data.steps.length} adım`, steps,
      });
    } finally { G.busy = false; }
  }
  function plainText() {
    const d = G.data;
    return `${d.title}\n\n${d.steps.map((s, i) => `${i + 1}. ${s.text}`).join('\n')}`;
  }

  /* Smart Redact on every step: runs Windows OCR + face detection on each screenshot. */
  async function redactAll(progress) {
    if (!G.data || G.busy) return null;
    G.busy = true;
    const before = snapshot();
    let total = 0;
    const counts = {};
    try {
      const steps = G.data.steps;
      for (let i = 0; i < steps.length; i++) {
        progress && progress(i + 1, steps.length);
        const res = await kadraj.invoke('redact:scan', { path: `${G.dir}\\${steps[i].img}`, raw: true });
        if (res.error) return { error: res.error };
        const blur = steps[i].blur || (steps[i].blur = []);
        for (const it of res.items) {
          const r = it.rect;
          if (blur.some((b) => Math.abs(b.x - r.x) < 4 && Math.abs(b.y - r.y) < 4 && Math.abs(b.w - r.w) < 6)) continue;
          blur.push(r);
          total++;
          counts[it.cat] = (counts[it.cat] || 0) + 1;
        }
      }
      if (total) { pushUndo(before); changed(); }
      return { total, counts };
    } finally { G.busy = false; }
  }
  function clearRedactions() {
    if (!G.data || !G.data.steps.some((s) => s.blur && s.blur.length)) return false;
    pushUndo();
    G.data.steps.forEach((s) => { s.blur = []; });
    changed();
    return true;
  }

  window.Guide = {
    on(ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); },
    async open(item) {
      await this.flush();
      const data = await kadraj.invoke('guide:load', item.path);
      if (!data) throw new Error('Kılavuz okunamadı');
      G.dir = item.path; G.data = data; G.imgs.clear(); G.renders.clear(); G.undo = []; G.redo = [];
      view.scrollTop = 0;
      render();
      emit('change');
    },
    async close() {
      await this.flush();
      G.dir = null; G.data = null; view.innerHTML = '';
    },
    async flush() {
      if (document.activeElement && view.contains(document.activeElement)) document.activeElement.blur();
      if (G.saveT) await save();
    },
    get data() { return G.data; },
    get dir() { return G.dir; },
    get busy() { return G.busy; },
    undo() { if (!G.undo.length) return; G.redo.push(snapshot()); G.data = JSON.parse(G.undo.pop()); changed(); },
    redo() { if (!G.redo.length) return; G.undo.push(snapshot()); G.data = JSON.parse(G.redo.pop()); changed(); },
    canUndo: () => G.undo.length > 0,
    canRedo: () => G.redo.length > 0,
    setMarkers(on) { if (!G.data) return; pushUndo(); G.data.showMarkers = !!on; changed(); },
    setAllViews(v) {
      if (!G.data) return;
      pushUndo();
      G.data.steps.forEach((s) => { s.view = v === 'window' && s.win ? 'window' : 'full'; });
      changed();
    },
    exportAs, plainText, redactAll, clearRedactions, renderStep,
  };
})();
