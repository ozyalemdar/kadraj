const $ = (id) => document.getElementById(id);
const bar = $('bar'), timeEl = $('time'), info = $('info');
const btnPause = $('pause'), btnStop = $('stop'), btnCancel = $('cancel');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let recorder = null, chunks = [], streams = [], drawTimer = null, tick = null;
let startT = 0, pausedAcc = 0, pauseT = 0, mime = '', cancelled = false, stopping = false;

function fmt(ms) {
  const s = Math.floor(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}
function elapsed() {
  return (pauseT ? pauseT : performance.now()) - startT - pausedAcc;
}

function pickMime(hasAudio) {
  const list = hasAudio
    ? ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']
    : ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  return list.find((t) => MediaRecorder.isTypeSupported(t)) || '';
}

async function main() {
  const cfg = await kadraj.invoke('rec:init');
  if (!cfg) return;

  for (let i = 3; i > 0; i--) { timeEl.textContent = `${i}…`; await sleep(800); }
  if (cancelled) return;

  try {
    const physW = Math.round(cfg.display.width * cfg.display.scaleFactor);
    const physH = Math.round(cfg.display.height * cfg.display.scaleFactor);
    const screenStream = await navigator.mediaDevices.getDisplayMedia({
      audio: false,
      video: { width: { ideal: physW }, height: { ideal: physH }, frameRate: { ideal: cfg.fps } },
    });
    streams.push(screenStream);

    const video = document.createElement('video');
    video.muted = true;
    video.srcObject = screenStream;
    await video.play();
    const vw = video.videoWidth, vh = video.videoHeight;
    const kx = vw / cfg.display.width, ky = vh / cfg.display.height;
    const sx = Math.round(cfg.rect.x * kx), sy = Math.round(cfg.rect.y * ky);
    const cw = Math.max(2, Math.round(cfg.rect.width * kx) & ~1);
    const ch = Math.max(2, Math.round(cfg.rect.height * ky) & ~1);

    const canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    const g = canvas.getContext('2d', { alpha: false });
    const draw = () => g.drawImage(video, sx, sy, cw, ch, 0, 0, cw, ch);
    draw();
    drawTimer = setInterval(draw, 1000 / cfg.fps);

    const out = canvas.captureStream(cfg.fps);
    let hasAudio = false;
    if (cfg.mic) {
      try {
        const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        streams.push(mic);
        mic.getAudioTracks().forEach((t) => out.addTrack(t));
        hasAudio = true;
      } catch { info.textContent = 'Mikrofon yok'; }
    }

    mime = pickMime(hasAudio);
    recorder = new MediaRecorder(out, {
      mimeType: mime || undefined,
      videoBitsPerSecond: Math.round(Math.min(16e6, Math.max(2.5e6, cw * ch * cfg.fps * 0.12))),
    });
    recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    recorder.onstop = finish;
    recorder.start(1000);

    startT = performance.now();
    bar.classList.add('rec');
    if (!info.textContent) info.textContent = `${cw}×${ch}${hasAudio ? ' · mikrofon' : ''}`;
    btnPause.disabled = false; btnStop.disabled = false;
    tick = setInterval(() => { timeEl.textContent = fmt(elapsed()); }, 250);
    timeEl.textContent = '00:00';
  } catch (err) {
    alert(`Kayıt başlatılamadı: ${err.message}`);
    cleanup();
    kadraj.send('rec:cancel');
  }
}

function cleanup() {
  clearInterval(drawTimer); clearInterval(tick);
  streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
}

async function finish() {
  cleanup();
  if (cancelled) { kadraj.send('rec:cancel'); return; }
  timeEl.textContent = 'Kaydediliyor…';
  const blob = new Blob(chunks, { type: mime || 'video/webm' });
  const buf = new Uint8Array(await blob.arrayBuffer());
  await kadraj.invoke('rec:save', { data: buf, ext: (mime || '').includes('mp4') ? 'mp4' : 'webm' });
}

function stop() {
  if (stopping) return;
  if (!recorder) { cancelled = true; kadraj.send('rec:cancel'); return; }
  stopping = true;
  btnPause.disabled = true; btnStop.disabled = true;
  if (recorder.state !== 'inactive') recorder.stop();
}

btnStop.onclick = stop;
btnCancel.onclick = () => { cancelled = true; if (recorder && recorder.state !== 'inactive') recorder.stop(); else kadraj.send('rec:cancel'); };
btnPause.onclick = () => {
  if (!recorder) return;
  if (recorder.state === 'recording') {
    recorder.pause(); pauseT = performance.now();
    bar.classList.replace('rec', 'paused');
  } else if (recorder.state === 'paused') {
    recorder.resume(); pausedAcc += performance.now() - pauseT; pauseT = 0;
    bar.classList.replace('paused', 'rec');
  }
};
kadraj.on('rec:stop', stop);
main();
