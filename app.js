/* Cámara QC – fotos de control de calidad con fecha, hora, anotaciones y descripción */
(() => {
'use strict';
const $ = id => document.getElementById(id);

/* ---------------- utilidades ---------------- */
const DIAS = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];
const p2 = n => String(n).padStart(2,'0');
const fFecha = d => `${p2(d.getDate())}/${p2(d.getMonth()+1)}/${d.getFullYear()}`;
const fHora  = d => `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const CHIPS = ['Slump','Muestreo de concreto','Shotcrete','Espesor de shotcrete','Pull test','Torquímetro','Swellex','Malla','Calibración de equipo','Granulometría','Rotura de probetas','Rotura de paneles','Relleno cementado','Conforme','No conforme'];
const COLORS = ['#ff2d2d','#ffd23f','#2ee66b','#2fa8ff','#ffffff','#111111'];
const SIZES = [1,2,3.5];
const MAX_SIDE = 2560;            // resolución máxima (cámara en vivo)
const MAX_NATIVE = 4032;          // resolución máxima (cámara del teléfono)
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/* pantalla de inicio */
{
  const sp = $('splash'); let gone = false;
  const hide = () => { if (gone) return; gone = true; sp.classList.add('out'); setTimeout(() => sp.remove(), 600); };
  setTimeout(hide, 1900); sp.addEventListener('click', hide);
}

let tt;
const toast = m => { const t=$('toast'); t.textContent=m; t.classList.add('on'); clearTimeout(tt); tt=setTimeout(()=>t.classList.remove('on'),2600); };

const show = id => { for (const s of document.querySelectorAll('.screen')) s.classList.toggle('on', s.id===id); };

let askCb = null;
const ask = (msg, yesTxt, cb) => { $('askMsg').textContent=msg; $('askYes').textContent=yesTxt; askCb=cb; $('ask').classList.add('on'); $('askNo').focus(); };
$('askNo').onclick = () => { askCb=null; $('ask').classList.remove('on'); };
$('askYes').onclick = () => { const cb=askCb; askCb=null; $('ask').classList.remove('on'); cb && cb(); };

/* ---------------- almacenamiento (IndexedDB) ---------------- */
const dbp = new Promise(res => {
  try {
    const r = indexedDB.open('camara-qc', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('fotos', { keyPath: 'id' });
    r.onsuccess = () => res(r.result);
    r.onerror = () => res(null);
  } catch (e) { res(null); }
});
const store = async (mode, fn) => {
  const db = await dbp; if (!db) throw new Error('sin almacenamiento');
  return new Promise((res, rej) => {
    const tx = db.transaction('fotos', mode); const r = fn(tx.objectStore('fotos'));
    tx.oncomplete = () => res(r && r.result); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
  });
};
try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}

let photos = [];
const urls = new Map();
const urlOf = p => { if (!urls.has(p.id)) urls.set(p.id, URL.createObjectURL(p.blob)); return urls.get(p.id); };

async function loadPhotos() {
  try { photos = ((await store('readonly', s => s.getAll())) || []).sort((a,b)=>b.ts-a.ts); }
  catch (e) { photos = []; toast('Este navegador no deja guardar fotos: descárgalas al tomarlas'); }
  updateThumb(); renderGal();
}
function updateThumb() {
  $('badge').textContent = photos.length;
  $('badge').style.display = photos.length ? '' : 'none';
  if (photos[0]) $('thumbImg').src = urlOf(photos[0]); else $('thumbImg').removeAttribute('src');
}

/* ---------------- cámara ---------------- */
const video = $('video');
let stream = null, track = null, facing = 'environment', flashMode = 'off', timerSec = 0, wakeLock = null, torchCap = false;

const liveTick = () => {
  const d = new Date();
  $('live').innerHTML = `${fFecha(d)}  ${fHora(d)}<small>${DIAS[d.getDay()]}</small>`;
};
liveTick(); setInterval(liveTick, 1000);

function layoutFrame() {
  // coloca cuadrícula y sello en el área real del video (object-fit: contain)
  const vw = video.videoWidth, vh = video.videoHeight, W = innerWidth, H = innerHeight;
  const f = $('frame');
  if (!vw || !vh) { Object.assign(f.style,{left:'0',top:'0',width:W+'px',height:H+'px'}); return; }
  const k = Math.min(W/vw, H/vh), w = vw*k, h = vh*k;
  Object.assign(f.style, { left:(W-w)/2+'px', top:(H-h)/2+'px', width:w+'px', height:h+'px' });
  $('res').textContent = `${vw}×${vh}`;
}
addEventListener('resize', layoutFrame);
video.addEventListener('loadedmetadata', layoutFrame);
video.addEventListener('resize', layoutFrame);

function stopCam() {
  if (stream) stream.getTracks().forEach(t => t.stop());
  stream = null; track = null;
  try { wakeLock && wakeLock.release(); } catch (e) {} wakeLock = null;
}

async function startCam() {
  $('camErr').classList.remove('on');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    camError(location.protocol !== 'https:' && location.hostname !== 'localhost'
      ? 'La cámara en vivo necesita que la app se abra con https:// (por ejemplo desde GitHub Pages).'
      : 'Este navegador no permite la cámara en vivo.');
    return;
  }
  stopCam();
  const tries = [
    { facingMode: { ideal: facing }, width: { ideal: 3840 }, height: { ideal: 2160 } },
    { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    { facingMode: { ideal: facing } },
    true
  ];
  let err;
  for (const v of tries) {
    try { stream = await navigator.mediaDevices.getUserMedia({ video: v, audio: false }); break; }
    catch (e) { err = e; if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError')) break; }
  }
  if (!stream) {
    let embedded = false; try { embedded = window.top !== window; } catch (e) { embedded = true; }
    if (embedded) { camError('En esta vista previa la cámara en vivo está bloqueada. Usa la cámara del teléfono: funciona igual para anotar y guardar.'); return; }
    camError(err && err.name === 'NotAllowedError'
      ? 'No diste permiso para usar la cámara. Actívalo en los ajustes del navegador para este sitio y toca Reintentar.'
      : 'No se pudo abrir la cámara. Puedes reintentar o usar la cámara normal del teléfono.');
    return;
  }
  track = stream.getVideoTracks()[0];
  video.srcObject = stream;
  video.classList.toggle('mirror', facing === 'user');
  try { await video.play(); } catch (e) {}
  setupCaps();
  try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
}

function camError(msg) { $('camErrMsg').textContent = msg; $('camErr').classList.add('on'); }

function setupCaps() {
  let caps = {};
  try { caps = track.getCapabilities ? track.getCapabilities() : {}; } catch (e) {}
  torchCap = !!caps.torch;
  // En iPhone Safari a veces no informa la linterna aunque sí funciona: se muestra igual con la cámara trasera
  $('bTorch').hidden = facing !== 'environment' || !(torchCap || IS_IOS);
  if (flashMode === 'on' && facing === 'environment') setTorch(true);
  paintFlash();
  const z = $('zoom'); z.innerHTML = '';
  if (caps.zoom && caps.zoom.max > caps.zoom.min) {
    const min = caps.zoom.min, max = caps.zoom.max;
    const steps = [min, 1, 2, 3, 5, 10].filter((v,i,a) => v >= min && v <= max && a.indexOf(v) === i);
    let cur = 1; try { cur = track.getSettings().zoom || min; } catch (e) {}
    z.innerHTML = steps.map(v => `<button type="button" data-z="${v}" class="${v===cur?'on':''}">${v<1?v.toFixed(1):v}×</button>`).join('');
  }
}
$('zoom').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b || !track) return;
  try { await track.applyConstraints({ advanced: [{ zoom: +b.dataset.z }] }); } catch (err) { toast('Zoom no disponible'); return; }
  for (const x of $('zoom').children) x.classList.toggle('on', x === b);
  layoutFrame();
});

async function setTorch(on) {
  if (!track) return false;
  try { await track.applyConstraints({ advanced: [{ torch: on }] }); return true; }
  catch (e) { try { await track.applyConstraints({ torch: on }); return true; } catch (e2) { return false; } }
}
const FLASH_TXT = { off: 'Flash apagado', flash: 'Flash al tomar la foto', on: 'Linterna encendida' };
let hintT;
function paintFlash(hint) {
  const b = $('bTorch');
  b.classList.toggle('off', flashMode === 'off'); b.classList.toggle('on', flashMode !== 'off');
  $('flashLbl').textContent = flashMode === 'on' ? 'LUZ' : flashMode === 'flash' ? 'A' : '';
  b.setAttribute('aria-label', FLASH_TXT[flashMode]);
  if (hint) { const h = $('flashHint'); h.textContent = FLASH_TXT[flashMode]; h.classList.add('on'); clearTimeout(hintT); hintT = setTimeout(() => h.classList.remove('on'), 1400); }
}
paintFlash();
$('bTorch').onclick = async () => {
  if (!track) return;
  const prev = flashMode;
  flashMode = prev === 'off' ? 'flash' : prev === 'flash' ? 'on' : 'off';
  paintFlash(true);
  if (flashMode === 'on' || prev === 'on') {
    const ok = await setTorch(flashMode === 'on');
    if (!ok && flashMode === 'on') {
      flashMode = 'off'; paintFlash();
      toast('Este celular no deja prender la luz desde la app. Usa el botón HD (cámara del teléfono) para foto con flash.');
    }
  }
  try { localStorage.setItem('qc-flash', flashMode === 'on' ? 'flash' : flashMode); } catch (e) {}
};
try { const f = localStorage.getItem('qc-flash'); if (f === 'flash' || f === 'off') { flashMode = f; paintFlash(); } } catch (e) {}
$('bGrid').onclick = () => {
  const on = !$('grid').classList.contains('on');
  $('grid').classList.toggle('on', on); $('bGrid').classList.toggle('on', on);
  try { localStorage.setItem('qc-grid', on ? '1' : ''); } catch (e) {}
};
try { if (localStorage.getItem('qc-grid')) { $('grid').classList.add('on'); $('bGrid').classList.add('on'); } } catch (e) {}
$('bTimer').onclick = () => {
  timerSec = timerSec === 0 ? 3 : timerSec === 3 ? 10 : 0;
  $('bTimer').textContent = timerSec + 's'; $('bTimer').classList.toggle('on', timerSec > 0);
};
$('bFlip').onclick = () => { facing = facing === 'environment' ? 'user' : 'environment'; startCam(); };
$('bRetry').onclick = startCam;

let busy = false;
$('shutter').onclick = async () => {
  if (busy || !stream || !video.videoWidth) return;
  busy = true;
  if (timerSec) {
    const cd = $('countdown'); cd.classList.add('on');
    for (let i = timerSec; i > 0; i--) { cd.textContent = i; await new Promise(r => setTimeout(r, 1000)); }
    cd.classList.remove('on');
  }
  let flashed = false;
  if (flashMode === 'flash' && facing === 'environment') {
    flashed = await setTorch(true);
    if (flashed) await new Promise(r => setTimeout(r, 900));   // deja que la cámara ajuste la exposición
    else toast('No se pudo usar el flash. Prueba con el botón HD.');
  }
  const ts = Date.now();
  const vw = video.videoWidth, vh = video.videoHeight;
  const k = Math.min(1, MAX_SIDE / Math.max(vw, vh));
  const c = document.createElement('canvas'); c.width = Math.round(vw*k); c.height = Math.round(vh*k);
  const ctx = c.getContext('2d');
  if (facing === 'user') { ctx.translate(c.width, 0); ctx.scale(-1, 1); }
  ctx.drawImage(video, 0, 0, c.width, c.height);
  if (flashed) setTorch(false);
  const fx = $('flashFx'); fx.classList.remove('go'); void fx.offsetWidth; fx.classList.add('go');
  try { navigator.vibrate && navigator.vibrate(40); } catch (e) {}
  busy = false;
  openEditor(c, ts, true);
};
addEventListener('keydown', e => { if ($('sCam').classList.contains('on') && (e.code === 'Space' || e.key === 'AudioVolumeUp' || e.key === 'AudioVolumeDown')) { e.preventDefault(); $('shutter').click(); } });

/* respaldo: cámara nativa del teléfono */
$('nativeCam').addEventListener('change', e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const url = URL.createObjectURL(f); const img = new Image();
  img.onload = () => {
    const k = Math.min(1, MAX_NATIVE / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth*k); c.height = Math.round(img.naturalHeight*k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
    openEditor(c, Date.now(), false);
  };
  img.onerror = () => toast('No se pudo abrir la foto');
  img.src = url;
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCam();
  else if ($('sCam').classList.contains('on')) startCam();
});

/* ---------------- editor de anotaciones ---------------- */
const cv = $('cv'), cx = cv.getContext('2d');
const base = document.createElement('canvas'), bx = base.getContext('2d');
let photo = null, shotTs = 0, shapes = [], cur = null, tool = 'pen', color = COLORS[0], sizeK = SIZES[1], U = 10;

$('colors').innerHTML = COLORS.map((c,i) => `<button type="button" data-c="${c}" class="${i?'':'on'}" aria-label="Color ${i+1}"><i style="background:${c}"></i></button>`).join('');
$('sizes').innerHTML = SIZES.map((s,i) => `<button type="button" data-s="${s}" class="${i===1?'on':''}" aria-label="Grosor ${i+1}"><i style="width:${6+i*6}px;height:${6+i*6}px"></i></button>`).join('');
$('colors').onclick = e => { const b = e.target.closest('button'); if (!b) return; color = b.dataset.c; for (const x of $('colors').children) x.classList.toggle('on', x===b); };
$('sizes').onclick = e => { const b = e.target.closest('button'); if (!b) return; sizeK = +b.dataset.s; for (const x of $('sizes').children) x.classList.toggle('on', x===b); };
$('toolBtns').onclick = e => { const b = e.target.closest('[data-tool]'); if (!b) return; tool = b.dataset.tool; for (const x of $('toolBtns').querySelectorAll('[data-tool]')) x.classList.toggle('on', x===b); };

function openEditor(canvas, ts, live) {
  photo = canvas; shotTs = ts; shapes = []; cur = null;
  U = Math.max(canvas.width, canvas.height) / 100;
  cv.width = base.width = canvas.width; cv.height = base.height = canvas.height;
  const d = new Date(ts);
  $('eWhen').innerHTML = `${fFecha(d)}  ${fHora(d)}<small>${DIAS[d.getDay()]}</small>`;
  $('labor').value = sessionLabor; $('desc').value = '';
  stopCam();
  show('sEdit');
  rebuild(); fitCanvas();
}
function fitCanvas() {
  if (!$('sEdit').classList.contains('on')) return;
  const st = $('stage'), W = st.clientWidth - 8, H = st.clientHeight - 8;
  const k = Math.min(W / cv.width, H / cv.height);
  cv.style.width = Math.floor(cv.width * k) + 'px'; cv.style.height = Math.floor(cv.height * k) + 'px';
}
addEventListener('resize', fitCanvas);

function drawShape(g, s) {
  g.save();
  g.strokeStyle = s.color; g.fillStyle = s.color; g.lineCap = 'round'; g.lineJoin = 'round';
  g.lineWidth = s.w;
  g.shadowColor = s.color === '#111111' ? 'rgba(255,255,255,.6)' : 'rgba(0,0,0,.55)'; g.shadowBlur = s.w * 0.8;
  if (s.t === 'pen') {
    const p = s.pts; g.beginPath(); g.moveTo(p[0][0], p[0][1]);
    if (p.length === 1) g.lineTo(p[0][0] + .1, p[0][1] + .1);
    for (let i = 1; i < p.length - 1; i++) { const mx = (p[i][0]+p[i+1][0])/2, my = (p[i][1]+p[i+1][1])/2; g.quadraticCurveTo(p[i][0], p[i][1], mx, my); }
    if (p.length > 1) g.lineTo(p[p.length-1][0], p[p.length-1][1]);
    g.stroke();
  } else if (s.t === 'arrow') {
    const [x1,y1,x2,y2] = s.r, a = Math.atan2(y2-y1, x2-x1), hl = Math.max(s.w*4, U*3);
    g.beginPath(); g.moveTo(x1,y1); g.lineTo(x2,y2); g.stroke();
    g.beginPath(); g.moveTo(x2,y2); g.lineTo(x2 - hl*Math.cos(a-0.45), y2 - hl*Math.sin(a-0.45));
    g.lineTo(x2 - hl*Math.cos(a+0.45), y2 - hl*Math.sin(a+0.45)); g.closePath(); g.fill();
  } else if (s.t === 'circle') {
    const [x1,y1,x2,y2] = s.r; g.beginPath();
    g.ellipse((x1+x2)/2, (y1+y2)/2, Math.abs(x2-x1)/2 || 1, Math.abs(y2-y1)/2 || 1, 0, 0, Math.PI*2); g.stroke();
  } else if (s.t === 'rect') {
    const [x1,y1,x2,y2] = s.r; g.strokeRect(Math.min(x1,x2), Math.min(y1,y2), Math.abs(x2-x1), Math.abs(y2-y1));
  } else if (s.t === 'text') {
    const fs = s.w * 5; g.font = `700 ${fs}px system-ui, sans-serif`; g.textBaseline = 'top';
    g.shadowBlur = 0; g.lineWidth = fs * 0.16; g.strokeStyle = s.color === '#ffffff' || s.color === '#ffd23f' ? '#000' : '#fff';
    g.strokeText(s.txt, s.r[0], s.r[1]); g.fillText(s.txt, s.r[0], s.r[1]);
  }
  g.restore();
}
function rebuild() { bx.drawImage(photo, 0, 0); for (const s of shapes) drawShape(bx, s); paint(); }
function paint() { cx.drawImage(base, 0, 0); if (cur) drawShape(cx, cur); }

const pt = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; };
let pendingText = null;
cv.addEventListener('pointerdown', e => {
  e.preventDefault();
  const p = pt(e), w = U * 0.55 * sizeK;
  if (tool === 'text') { pendingText = { t:'text', color, w, r:p }; $('txtIn').value=''; $('txtBox').classList.add('on'); setTimeout(()=>$('txtIn').focus(), 50); return; }
  cv.setPointerCapture(e.pointerId);
  cur = tool === 'pen' ? { t:'pen', color, w, pts:[p] } : { t:tool, color, w, r:[p[0],p[1],p[0],p[1]] };
  paint();
});
cv.addEventListener('pointermove', e => {
  if (!cur) return; e.preventDefault();
  const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
  if (cur.t === 'pen') for (const ev of evs) cur.pts.push(pt(ev));
  else { const p = pt(e); cur.r[2] = p[0]; cur.r[3] = p[1]; }
  paint();
});
const endStroke = () => { if (!cur) return; shapes.push(cur); cur = null; rebuild(); };
cv.addEventListener('pointerup', endStroke);
cv.addEventListener('pointercancel', endStroke);

$('txtNo').onclick = () => { pendingText = null; $('txtBox').classList.remove('on'); };
$('txtOk').onclick = () => { const v = $('txtIn').value.trim(); if (v && pendingText) { pendingText.txt = v; shapes.push(pendingText); rebuild(); } pendingText = null; $('txtBox').classList.remove('on'); };
$('txtIn').addEventListener('keydown', e => { if (e.key === 'Enter') $('txtOk').click(); });

$('bUndo').onclick = () => { if (shapes.length) { shapes.pop(); rebuild(); } };
$('bClear').onclick = () => { if (shapes.length) ask('¿Borrar todas las anotaciones de esta foto?', 'Borrar', () => { shapes = []; rebuild(); }); };

const backToCam = () => { photo = null; $('sheet').classList.remove('on'); show('sCam'); startCam(); };
$('eDiscard').onclick = () => ask('¿Descartar esta foto? No se guardará.', 'Descartar', backToCam);
$('eDone').onclick = () => {
  const d = new Date(shotTs);
  $('sWhen').innerHTML = `${fFecha(d)}  ${fHora(d)}<small>${DIAS[d.getDay()]} · se grabará en la foto</small>`;
  $('sheet').classList.add('on');
};
$('sBack').onclick = () => $('sheet').classList.remove('on');
$('sheet').addEventListener('click', e => { if (e.target.id === 'sheet') $('sheet').classList.remove('on'); });

$('chips').innerHTML = CHIPS.map(c => `<button type="button">${esc(c)}</button>`).join('');
$('chips').onclick = e => { const b = e.target.closest('button'); if (!b) return; const t = $('desc'), v = t.value.trim(); t.value = v ? `${v} · ${b.textContent}` : b.textContent; };

let sessionLabor = '';
try { $('toPhotos').checked = localStorage.getItem('qc-tofotos') !== '0'; } catch (e) {}
$('toPhotos').onchange = () => { try { localStorage.setItem('qc-tofotos', $('toPhotos').checked ? '1' : '0'); } catch (e) {} };
try { sessionLabor = sessionStorage.getItem('qc-labor') || ''; } catch (e) {}

/* ---------------- composición final ---------------- */
function wrapText(g, text, maxW) {
  const out = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const w of para.split(/\s+/)) { const t = line ? line + ' ' + w : w; if (g.measureText(t).width > maxW && line) { out.push(line); line = w; } else line = t; }
    out.push(line);
  }
  return out;
}
function compose(labor, desc) {
  const w = base.width, h = base.height;
  const u = Math.max(w, h * 0.75) / 100;
  const pad = u * 2.4, fBig = u * 4.6, fSm = u * 2.6, fTx = u * 2.9;
  const c = document.createElement('canvas'), g = c.getContext('2d');
  g.font = `500 ${fTx}px system-ui, sans-serif`;
  const lines = desc ? wrapText(g, desc, w - pad * 2).slice(0, 8) : [];
  const bandH = pad * 2 + fBig * 1.05 + (labor ? fSm * 1.6 : 0) + (lines.length ? fSm * 0.4 + lines.length * fTx * 1.3 : 0);
  c.width = w; c.height = Math.round(h + bandH);
  g.drawImage(base, 0, 0);
  g.fillStyle = '#1b2430'; g.fillRect(0, h, w, bandH);
  g.fillStyle = '#f26a1b'; g.fillRect(0, h, w, Math.max(4, u * 0.6));
  const d = new Date(shotTs); let y = h + pad + fBig * 0.85;
  g.fillStyle = '#fff'; g.font = `700 ${fBig}px ui-monospace, Menlo, Consolas, monospace`;
  g.fillText(`${fFecha(d)}  ${fHora(d)}`, pad, y);
  g.fillStyle = '#c4ccd6'; g.font = `500 ${fSm}px system-ui, sans-serif`; g.textAlign = 'right';
  g.fillText(DIAS[d.getDay()], w - pad, y); g.textAlign = 'left';
  if (labor) { y += fSm * 1.6; g.fillStyle = '#f26a1b'; g.font = `700 ${fSm}px system-ui, sans-serif`; g.fillText(labor, pad, y); }
  if (lines.length) { y += fSm * 0.4; g.fillStyle = '#fff'; g.font = `500 ${fTx}px system-ui, sans-serif`; for (const l of lines) { y += fTx * 1.3; g.fillText(l, pad, y); } }
  // sello sobre la imagen (esquina superior derecha)
  g.font = `700 ${fSm}px ui-monospace, Menlo, Consolas, monospace`;
  const s = `${fFecha(d)} ${fHora(d)}`, sw = g.measureText(s).width;
  g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(w - sw - pad * 1.6, pad * 0.6, sw + pad, fSm * 1.6);
  g.fillStyle = '#ffd23f'; g.fillText(s, w - sw - pad * 1.1, pad * 0.6 + fSm * 1.15);
  return new Promise(r => c.toBlob(r, 'image/jpeg', 0.9));
}

$('sSave').onclick = async () => {
  if (!photo) return;
  const btn = $('sSave'); btn.disabled = true; btn.textContent = 'Guardando…';
  try {
    const labor = $('labor').value.trim(), desc = $('desc').value.trim();
    sessionLabor = labor; try { sessionStorage.setItem('qc-labor', labor); } catch (e) {}
    const blob = await compose(labor, desc);
    const rec = { id: shotTs + '-' + Math.random().toString(36).slice(2, 7), ts: shotTs, labor, desc, notes: shapes.length, blob };
    let stored = true;
    try { await store('readwrite', s => s.put(rec)); } catch (e) { stored = false; }
    photos.unshift(rec); photos.sort((a, b) => b.ts - a.ts);
    updateThumb(); renderGal();
    backToCam();
    if ($('toPhotos').checked) {
      lastSaved = rec;
      $('savedImg').src = urlOf(rec);
      $('savedHint').innerHTML = IS_IOS ? 'Toca el botón y elige <b>Guardar imagen</b> para tenerla en Fotos.' : 'Se descargará al teléfono y aparecerá en tu galería (carpeta Descargas).';
      $('saved').classList.add('on');
    } else toast(stored ? 'Foto guardada ✓' : 'No se pudo guardar en la app: descárgala desde la galería');
  } catch (e) { toast('No se pudo procesar la foto'); }
  btn.disabled = false; btn.textContent = 'Guardar foto';
};

/* ---------------- pasar a la galería del teléfono ---------------- */
let lastSaved = null;
const fileOf = p => new File([p.blob], nameOf(p), { type: 'image/jpeg' });
// Debe llamarse directamente desde un toque (el iPhone lo exige para abrir el menú Compartir)
function toGallery(list) {
  const files = list.map(fileOf);
  if (IS_IOS && navigator.canShare && navigator.canShare({ files })) {
    navigator.share({ files }).then(() => toast(files.length > 1 ? 'Listo ✓' : 'Listo ✓'))
      .catch(e => { if (e.name !== 'AbortError') toast('No se pudo abrir el menú Compartir'); });
  } else {
    list.forEach((p, i) => setTimeout(() => download(p.blob, nameOf(p)), i * 350));
    toast(list.length > 1 ? `Descargando ${list.length} fotos` : 'Descargando foto');
  }
}
$('savedGo').onclick = () => { if (lastSaved) toGallery([lastSaved]); $('saved').classList.remove('on'); lastSaved = null; };
$('savedNo').onclick = () => { $('saved').classList.remove('on'); lastSaved = null; toast('Queda guardada en la app'); };
$('bAllPhotos').onclick = () => {
  const list = filtered();
  if (!list.length) { toast('No hay fotos'); return; }
  if (list.length > 40) { toast('Máximo 40 a la vez: filtra por fecha con el buscador'); return; }
  toGallery(list);
};

/* ---------------- galería ---------------- */
const nameOf = p => {
  const d = new Date(p.ts);
  const b = `QC_${d.getFullYear()}-${p2(d.getMonth()+1)}-${p2(d.getDate())}_${p2(d.getHours())}-${p2(d.getMinutes())}-${p2(d.getSeconds())}`;
  const lab = (p.labor || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 _-]/g, '').trim().replace(/\s+/g, '_').slice(0, 30);
  return b + (lab ? '_' + lab : '') + '.jpg';
};
const filtered = () => {
  const q = $('q').value.trim().toLowerCase();
  return photos.filter(p => { if (!q) return true; const d = new Date(p.ts); return `${fFecha(d)} ${fHora(d)} ${DIAS[d.getDay()]} ${p.labor} ${p.desc}`.toLowerCase().includes(q); });
};
function renderGal() {
  $('gCount').textContent = `· ${photos.length}`;
  const list = filtered();
  $('ggrid').innerHTML = list.length ? list.map(p => {
    const d = new Date(p.ts);
    return `<button type="button" class="card" data-id="${esc(p.id)}"><img src="${urlOf(p)}" alt="" loading="lazy"><div class="b"><div class="t">${fFecha(d)} ${fHora(d).slice(0,5)}</div>${p.labor ? `<div class="l">${esc(p.labor)}</div>` : ''}<div class="d">${p.desc ? esc(p.desc) : '<i>Sin descripción</i>'}</div></div></button>`;
  }).join('') : `<div class="empty">${photos.length ? 'Ninguna foto coincide con la búsqueda.' : 'Aún no hay fotos. Vuelve a la cámara y toma la primera.'}</div>`;
}
$('q').addEventListener('input', renderGal);
$('bGal').onclick = () => { stopCam(); renderGal(); show('sGal'); };
$('gBack').onclick = () => { show('sCam'); startCam(); };

let viewing = null;
$('ggrid').onclick = e => {
  const c = e.target.closest('.card'); if (!c) return;
  viewing = photos.find(p => p.id === c.dataset.id); if (!viewing) return;
  const d = new Date(viewing.ts);
  $('vImg').src = urlOf(viewing);
  $('vInfo').textContent = `${fFecha(d)} ${fHora(d)} · ${DIAS[d.getDay()]}${viewing.labor ? '\n' + viewing.labor : ''}${viewing.desc ? '\n' + viewing.desc : ''}`;
  $('viewer').classList.add('on');
};
$('vClose').onclick = () => { $('viewer').classList.remove('on'); viewing = null; };

async function download(blob, name) {
  // dentro de Claude (vista previa) se usa su sistema de descargas
  if (window.claude && window.claude.use) {
    try { const d = await window.claude.use('downloads'); if (d) { await d.save({ filename: name, data: blob }); return; } }
    catch (e) { if (e && e.code === 'declined') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
$('vDl').onclick = () => { if (viewing) { download(viewing.blob, nameOf(viewing)); toast('Descargando foto'); } };
$('vShare').onclick = async () => {
  if (!viewing) return;
  const file = new File([viewing.blob], nameOf(viewing), { type: 'image/jpeg' });
  const d = new Date(viewing.ts);
  const text = `${fFecha(d)} ${fHora(d)}${viewing.labor ? ' – ' + viewing.labor : ''}${viewing.desc ? '\n' + viewing.desc : ''}`;
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], text }); } catch (e) { if (e.name !== 'AbortError') toast('No se pudo compartir'); }
  } else { download(viewing.blob, nameOf(viewing)); toast('Este navegador no comparte archivos: se descargó la foto'); }
};
$('vDel').onclick = () => {
  if (!viewing) return;
  const p = viewing;
  ask('¿Eliminar esta foto del teléfono? No se puede deshacer.', 'Eliminar', async () => {
    try { await store('readwrite', s => s.delete(p.id)); } catch (e) {}
    photos = photos.filter(x => x.id !== p.id);
    if (urls.has(p.id)) { URL.revokeObjectURL(urls.get(p.id)); urls.delete(p.id); }
    $('viewer').classList.remove('on'); viewing = null;
    updateThumb(); renderGal(); toast('Foto eliminada');
  });
};

$('bZip').onclick = async () => {
  const list = filtered();
  if (!list.length) { toast('No hay fotos para descargar'); return; }
  if (typeof JSZip === 'undefined') { toast('No se pudo preparar el ZIP'); return; }
  const b = $('bZip'); b.disabled = true; b.textContent = 'Preparando…';
  try {
    const z = new JSZip(), used = new Set();
    const q = s => '"' + String(s || '').replace(/"/g, '""') + '"';
    let csv = '\ufeffArchivo;Fecha;Hora;Día;Labor;Descripción;Anotaciones\n';
    for (const p of [...list].reverse()) {
      let n = nameOf(p); let i = 2; while (used.has(n)) n = nameOf(p).replace('.jpg', `_${i++}.jpg`); used.add(n);
      z.file(n, p.blob);
      const d = new Date(p.ts);
      csv += [n, fFecha(d), fHora(d), DIAS[d.getDay()], q(p.labor), q(p.desc), p.notes || 0].join(';') + '\n';
    }
    z.file('registro_fotos.csv', csv);
    const blob = await z.generateAsync({ type: 'blob' });
    const d = new Date();
    download(blob, `Fotos_QC_${d.getFullYear()}-${p2(d.getMonth()+1)}-${p2(d.getDate())}.zip`);
    toast(`${list.length} fotos en el ZIP`);
  } catch (e) { toast('No se pudo crear el ZIP'); }
  b.disabled = false; b.textContent = 'Descargar ZIP';
};

addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  if ($('ask').classList.contains('on')) $('askNo').click();
  else if ($('txtBox').classList.contains('on')) $('txtNo').click();
  else if ($('saved').classList.contains('on')) $('savedNo').click();
  else if ($('viewer').classList.contains('on')) $('vClose').click();
  else if ($('sheet').classList.contains('on')) $('sBack').click();
});

/* ---------------- arranque ---------------- */
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
loadPhotos();
startCam();
})();
