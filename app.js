'use strict';
// Eventos 3.3.2: rally del Excel, parte por etapa, nieve al comienzo (crono parado hasta «Arrancar etapa») y nevadas durante la etapa.
// Con el código del rally, TODOS los dispositivos tienen el control completo y se sincronizan (consulta periódica + avisos push).
const MIN = 60000;
const MAX_MS = 48 * 60 * MIN;   // duración máxima de una etapa: 48:00
const DEF_MS = 2 * 60 * MIN;    // duración por defecto de una etapa: 2 h
const STORE = 'eventos.rally.v3'; // (la versión 2.0 en /v2/ usa eventos.race.v1: no se toca)
const M = window.EventosModelo, X = window.EventosXlsx;
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ===== Iconos SVG =====
const SVG = p => `<svg viewBox="0 0 48 48" class="ico" aria-hidden="true">${p}</svg>`;
const FLAKE = '<g stroke="currentColor" stroke-width="3" stroke-linecap="round" fill="none"><path d="M24 4v40M6.7 14l34.6 20M6.7 34l34.6-20"/><path d="M18 7l6 5 6-5M18 41l6-5 6 5M5 21l8 0-3-7M43 27l-8 0 3 7M5 27l8 0-3 7M43 21l-8 0 3-7"/></g>';
const ICONS = {
  snow: SVG(FLAKE),
  road: SVG('<path d="M2 38l14-22 8 10 8-14 14 26z" fill="currentColor" opacity=".35"/><path d="M14 46c6-8 22-6 18-16s-12-6-6-14" stroke="currentColor" stroke-width="4" fill="none" stroke-dasharray="4 4" stroke-linecap="round"/>'),
  finish: SVG('<path d="M4 40l14-24 8 11 7-11 11 24z" fill="currentColor"/><path d="M14 23l4-7 4 6M29 18l4-2 3 6" fill="#fff"/>')
};
const ic = k => ICONS[k] || ICONS.road; // solo iconos conocidos (los datos guardados no se insertan como HTML)

// ===== Estado =====
// R = { v:3, seed, rally:{ nombre, hoja, etapas:[{ n, corto, largo, secciones:[{ nombre, tramos:[{ id, nombre, ps }] }] }] },
//       parte:[%…], publicado, run:{ n, startTs, durationMs, pausedTotal, pausedAt, plan, events, finished, inicio, waiting } | null,
//       done:[{ n, durationMs, events, inicio }], sync }
let R = null;
const save = () => R ? localStorage.setItem(STORE, JSON.stringify(R)) : localStorage.removeItem(STORE);
const isEv = e => e && typeof e === 'object' && typeof e.id === 'string' && Number.isFinite(e.at) && e.at >= 0 && typeof e.text === 'string' && typeof e.label === 'string';
function validRally(x) {
  return !!x && typeof x.nombre === 'string' && Array.isArray(x.etapas) && x.etapas.length >= 1 && x.etapas.length <= 10
    && x.etapas.every(e => e && typeof e.corto === 'string' && typeof e.largo === 'string' && Array.isArray(e.secciones)
      && e.secciones.every(s => s && typeof s.nombre === 'string' && Array.isArray(s.tramos) && s.tramos.every(t => t && typeof t.id === 'string' && typeof t.nombre === 'string')));
}
function validRun(r, n) {
  return r && Number.isInteger(r.n) && r.n >= 1 && r.n <= n && [r.startTs, r.durationMs, r.pausedTotal].every(Number.isFinite) && r.durationMs > 0 && r.durationMs <= MAX_MS
    && r.pausedTotal >= 0 && (r.pausedAt == null || Number.isFinite(r.pausedAt)) && Array.isArray(r.plan) && r.plan.every(isEv) && Array.isArray(r.events) && r.events.every(isEv);
}
function validState(s) {
  if (!s || typeof s !== 'object' || s.v !== 3 || !validRally(s.rally)) return false;
  const n = s.rally.etapas.length;
  return Array.isArray(s.parte) && s.parte.length === n && s.parte.every(p => Number.isInteger(p) && p >= 0 && p <= 100)
    && (s.seed == null || Number.isInteger(s.seed)) && (s.run == null || validRun(s.run, n))
    && Array.isArray(s.done) && s.done.every(d => d && Number.isInteger(d.n) && Array.isArray(d.events) && d.events.every(isEv))
    && (s.sync == null || (typeof s.sync === 'object' && ['host', 'guest'].includes(s.sync.role)));
}
const load = () => { try { const s = JSON.parse(localStorage.getItem(STORE)); return validState(s) ? s : null; } catch { return null; } };
const etapaOf = n => R.rally.etapas[n - 1];
const etapaName = n => `Etapa ${n} · ${etapaOf(n).corto}`;
function elapsedOf(run, now = Date.now()) { return !run || run.waiting ? 0 : now - run.startTs - run.pausedTotal - (run.pausedAt ? now - run.pausedAt : 0); }
const raceElapsed = (now = Date.now()) => elapsedOf(R && R.run, now);
const isDone = n => !!R && (R.done.some(d => d.n === n) || (R.run && R.run.n === n && R.run.finished));
const nextEtapa = () => { if (!R) return null; for (let n = 1; n <= R.rally.etapas.length; n++) if (!isDone(n) && !(R.run && R.run.n === n)) return n; return null; };
const isHost = () => !!R; // 3.2: quien tiene el rally (lo cargó o se unió con el código) puede hacerlo todo; «role» solo indica cómo llegó

// Nuevo rally a partir de la estructura del Excel (solo datos públicos).
function newRally(est, seed = M.nuevaSemilla()) {
  const rally = { nombre: est.rally, hoja: est.hoja, etapas: est.etapas.map((e, i) => ({ n: i + 1, corto: e.corto, largo: e.largo,
    secciones: e.secciones.map(s => ({ nombre: s.nombre, tramos: s.tramos.map(t => ({ id: t.id, nombre: t.nombre, ps: !!t.ps })) })) })) };
  R = { v: 3, seed, rally, parte: M.parte(seed, rally.etapas.length), publicado: false, run: null, done: [], sync: { role: 'host', status: 'pending' } };
  save();
}
function reroll() {
  if (!isHost() || R.publicado) return;
  R.seed = M.nuevaSemilla(); R.parte = M.parte(R.seed, R.rally.etapas.length); save();
  queue('parte', { parte: R.parte, seed: R.seed, publicado: false });
}
function publish() {
  if (!isHost() || R.publicado) return;
  R.publicado = true; save(); queue('parte', { parte: R.parte, seed: R.seed, publicado: true });
}
// Plan de la etapa n: determinista (semilla del rally + nº de etapa). La duración solo escala los momentos.
function stagePlan(n, durationMs) {
  const e = etapaOf(n), res = M.etapa(R.seed, n, R.parte[n - 1], e.secciones.map(s => s.tramos.length), durationMs); // 3.3: las nevadas caen en tramos A/B/C de la sección en curso
  const plan = res.nevadas.map((x, i) => ({ id: `s${n}e${i + 1}`, at: Math.round(x.f * durationMs), level: x.nivel, label: x.compacto, icon: 'snow', kind: 'clima', etapa: n,
    tramos: x.tramos, text: `Etapa ${n} (${e.corto}): ${x.compacto}` + (x.f === 0 ? ' al comienzo' : '') }));
  return { plan, inicio: res.inicio };
}
function archiveRun() { if (R && R.run) { const r = R.run; R.done.push({ n: r.n, durationMs: r.durationMs, events: r.events, inicio: r.inicio }); R.run = null; } }
function startStage(n, durationMs, now = Date.now()) {
  if (!isHost() || R.seed == null || !R.publicado) return false; // el parte tiene que estar publicado
  if (R.run && R.run.n === n) return false; // doble toque: ya empezada
  if (R.run && !R.run.finished) return false;
  if (isDone(n)) return false;
  archiveRun();
  const { plan, inicio } = stagePlan(n, durationMs);
  R.run = { n, startTs: now, durationMs, pausedTotal: 0, pausedAt: null, plan, events: [], finished: false, inicio, waiting: !!inicio };
  save();
  const more = document.getElementById('moreBox'); if (more) more.open = false;
  queue('etapa', { n, durationMs, events: plan, waiting: !!inicio, parte: R.parte, seed: R.seed });
  skipStartSound = true;
  signalStart(); // timbre de comienzo, nieve o no
  return true;
}
// Tras la nieve del comienzo: arranca el crono. Las nevadas de durante la etapa se cuentan desde ahora.
function arrancarEtapa(now = Date.now()) {
  const r = R && R.run;
  if (!isHost() || !r || !r.waiting || r.finished) return false;
  r.waiting = false;
  r.pausedTotal = Math.max(0, now - r.startTs);
  r.pausedAt = null;
  save();
  queue('arrancar', {});
  return true;
}
function endStage() {
  if (!isHost() || !R.run || R.run.finished) return;
  const n = R.run.n; R.run.finished = true; R.run.pausedAt = null; save(); if (wakeLock) setWake(false); $('#wakeToggle').checked = false;
  queue('fin-etapa', { n });
}
function pause(now = Date.now()) { const r = R && R.run; if (r && !r.waiting && !r.pausedAt && !r.finished) { r.pausedAt = now; save(); } }
function resume(now = Date.now()) { const r = R && R.run; if (r && r.pausedAt) { r.pausedTotal += now - r.pausedAt; r.pausedAt = null; save(); } }
// Dispara las nevadas vencidas de la etapa en curso (también las ocurridas con la app oculta).
function catchUp(now = Date.now()) {
  const run = R && R.run; if (!run || run.finished) return [];
  const el = elapsedOf(run, now), fired = [];
  const due = ev => run.waiting ? ev.at === 0 : ev.at <= el;
  while (run.events.length < run.plan.length && due(run.plan[run.events.length])) { const ev = { ...run.plan[run.events.length] }; run.events.push(ev); fired.push(ev); }
  if (!run.waiting && el >= run.durationMs) { run.finished = true; if (wakeLock) setWake(false); $('#wakeToggle').checked = false; }
  if (fired.length || run.finished) save();
  return fired;
}
// Texto del parte para redes y foros (solo el % de cada etapa).
function parteText() {
  const lines = R.rally.etapas.map((e, i) => {
    const ids = e.secciones.flatMap(s => s.tramos.map(t => t.id)), tr = ids.length ? ` · ${ids[0]}${ids.length > 1 ? '–' + ids.at(-1) : ''}` : '';
    return `Etapa ${i + 1} (${e.largo}${tr}): ${R.parte[i]} % de probabilidad de nieve`;
  });
  return `❄️ Parte meteorológico · ${R.rally.nombre}\n` + lines.join('\n');
}

// ===== Aviso de nevada: una línea por tramo («A ❄❄»), copos según la intensidad =====
const NIVELES = ['baja', 'media', 'alta'];
const okTramos = t => Array.isArray(t) && t.length >= 1 && t.length <= 3 && t.every(x => x && 'ABC'.includes(x.t) && x.t.length === 1 && NIVELES.includes(x.nivel));
// Tramos de un aviso: los que trae, o (avisos de otras versiones) los que se leen del texto: «A ❄❄ · C ❄» o «Nieve tramos A. Media + C. Baja».
function tramosOf(ev) {
  if (!ev) return null;
  if (okTramos(ev.tramos)) return ev.tramos;
  const lab = String(ev.label || ''), out = [];
  for (const m of lab.matchAll(/([ABC]) (❄{1,3})(?= · |$)/g)) out.push({ t: m[1], nivel: NIVELES[m[2].length - 1] });
  if (out.length && out.length === lab.split(' · ').length) return out;                                  // «A ❄❄ · C ❄»
  const g = lab.match(/^Nieve tramos? ([ABC](?:, [ABC])*(?: y [ABC])?)\. (Baja|Media|Alta)$/);            // «Nieve tramos A, B y C. Alta»
  if (g) return g[1].match(/[ABC]/g).map(t => ({ t, nivel: g[2].toLowerCase() }));
  const mix = lab.startsWith('Nieve tramos ') ? lab.slice(13).split(' + ').map(x => x.match(/^([ABC])\. (Baja|Media|Alta)$/)) : [];   // «Nieve tramos A. Media + C. Baja»
  if (mix.length > 1 && mix.every(Boolean)) return mix.map(m => ({ t: m[1], nivel: m[2].toLowerCase() }));
  return null;
}
const flakesOf = nivel => M.copos(nivel);
// HTML de la parte derecha: una línea por tramo (letra + copos; el texto «intensidad X» solo para lectores de pantalla). Sin tramos: el texto tal cual.
function tramosHTML(ev) {
  const tr = tramosOf(ev);
  if (!tr) return esc(ev && (ev.label || ev.text));
  return tr.map(t => `<span class="tl tl-${t.nivel}"><b class="tlt">${t.t}</b><span class="tlf" aria-hidden="true">${flakesOf(t.nivel)}</span><span class="vh"> intensidad ${t.nivel}</span></span>`).join('');
}
// Texto largo (para lectores de pantalla y mensajes ocultos).
const tramosLargo = ev => { const tr = tramosOf(ev); return tr ? M.texto(tr) : (ev && ev.label) || ''; };

// ===== Alertas =====
let audioCtx = null, wakeLock = null;
const sounds = []; // pruebas: 'chime' (comienzo de etapa) o 'alarm' (nevada durante la etapa)
const VIB_START = [200, 120, 200], VIB_SNOW = [400, 150, 400, 150, 800];
function unlockAudio() {
  try { audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch (e) { /* sin audio */ }
}
// Timbre corto de dos tonos: resultado del comienzo (nieve o no).
function chime() {
  sounds.push('chime');
  try {
    unlockAudio();
    if (!audioCtx) return;
    const t0 = audioCtx.currentTime, g = audioCtx.createGain();
    g.gain.setValueAtTime(0.28, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.55); g.connect(audioCtx.destination);
    [392, 523].forEach((f, i) => { // Sol–Do, sinusoidales
      const o = audioCtx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      o.connect(g); o.start(t0 + i * 0.18); o.stop(t0 + i * 0.18 + 0.2);
    });
  } catch (e) { /* sin audio */ }
}
// Alarma fuerte: solo nevadas de durante la etapa.
function alarm() {
  sounds.push('alarm');
  try {
    unlockAudio();
    if (!audioCtx) return;
    const t0 = audioCtx.currentTime, g = audioCtx.createGain();
    g.gain.value = 0.9; g.connect(audioCtx.destination);
    for (let i = 0; i < 6; i++) {
      const o = audioCtx.createOscillator(); o.type = 'square';
      o.frequency.setValueAtTime(i % 2 ? 660 : 990, t0 + i * 0.3);
      o.connect(g); o.start(t0 + i * 0.3); o.stop(t0 + i * 0.3 + 0.25);
    }
  } catch (e) { /* sin audio */ }
}
function signalStart() { chime(); if (navigator.vibrate) navigator.vibrate(VIB_START); }
let skipStartSound = false; // el gesto de «Comenzar» ya ha sonado el timbre
// Misma etiqueta que el aviso push (sw.js) para que nunca salgan dos notificaciones del mismo evento.
const evTag = ev => R && R.sync && R.sync.code ? 'ev-' + R.sync.code + '-' + ev.id : 'eventos-' + (R && R.run ? R.run.startTs : 0) + '-' + ev.id;
async function notify(ev) {
  if (!('Notification' in window) || Notification.permission !== 'granted' || !navigator.serviceWorker) return;
  try {
    const reg = await navigator.serviceWorker.ready, tag = evTag(ev), inicio = ev.at === 0;
    if (reg.getNotifications && (await reg.getNotifications({ tag })).length) return; // ya avisado por push
    const title = inicio ? `❄ Comienzo etapa ${ev.etapa} · ${ev.label}` : '❄ ' + ev.text;
    const body = inicio ? `Etapa ${ev.etapa} · al comienzo` : `Etapa ${ev.etapa} · ${fmt(ev.at)}`;
    await reg.showNotification(title, { body, icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', tag, renotify: true, requireInteraction: true,
      vibrate: inicio ? VIB_START : VIB_SNOW });
  } catch (e) { /* ignore */ }
}
function flashCurrent() {
  const c = $('#current'); if (!c) return; c.classList.remove('alert'); void c.offsetWidth; c.classList.add('alert');
  window.scrollTo({ top: 0, behavior: 'auto' });
}
function alertStart(evs, { sound = true } = {}) {
  if (!evs.length) return;
  if (sound) signalStart(); // si el gesto de Comenzar ya lo ha hecho, solo queda avisar
  notify(evs[0]);
  flashCurrent();
}
function alertEvents(evs) {
  if (!evs.length) return;
  alarm();
  if (navigator.vibrate) navigator.vibrate(VIB_SNOW);
  notify(evs.length > 1 ? { ...evs.at(-1), text: evs.length + ' nevadas: ' + evs.map(e => e.label).join(' | '), at: evs.at(-1).at } : evs[0]);
  flashCurrent();
}
async function setWake(on) {
  try {
    if (on && 'wakeLock' in navigator) { wakeLock = await navigator.wakeLock.request('screen'); }
    else if (wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) { $('#wakeToggle').checked = false; }
}

// ===== Varios móviles: código de rally y avisos push (servidor Cloudflare) =====
const API_LS = localStorage.getItem('eventos.api');
const API = (API_LS === 'off' ? '' : (API_LS || (document.querySelector('meta[name=push-api]') || {}).content || '')).replace(/\/$/, '');
const PUSH_STORE = 'eventos.push.v1', FIN_STORE = 'eventos.finish.v3';
const pushOn = () => localStorage.getItem(PUSH_STORE) !== '0';
const fmtCode = c => c ? c.slice(0, 3) + '-' + c.slice(3) : '';
async function api(path, body, timeout = 8000) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeout), t0 = Date.now();
  try {
    const r = await fetch(API + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: ctl.signal, keepalive: path.endsWith('/finish') } : { signal: ctl.signal, cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (Number.isFinite(j.serverNow)) j.off = j.serverNow - (t0 + Date.now()) / 2; // reloj del servidor − este dispositivo
    return { status: r.status, j };
  } catch { return { status: 0, j: {} }; } finally { clearTimeout(t); }
}
const urlB64 = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const getSub = () => Promise.race([getSub0(), new Promise(r => setTimeout(() => r(null), 8000))]);
async function getSub0() {
  if (!API || !pushOn() || !('Notification' in window) || Notification.permission !== 'granted' || !navigator.serviceWorker || !('PushManager' in window)) return null;
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const { j } = await api('/vapid'); if (!j.key) return null;
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64(j.key) });
    }
    return sub.toJSON();
  } catch { return null; }
}
const rallyPub = () => ({ nombre: R.rally.nombre, etapas: R.rally.etapas.map(e => ({ corto: e.corto, largo: e.largo, secciones: e.secciones })) });
async function hostCreate() {
  if (!R || !R.sync || R.sync.role !== 'host' || R.sync.code || !API || hostCreate.busy) return;
  hostCreate.busy = true;
  try {
    const sub = await getSub(), run = R.run;
    const body = { v: 3, rally: rallyPub(), parte: R.parte, seed: R.seed, publicado: R.publicado, sub };
    if (run && !run.finished) body.etapa = { n: run.n, durationMs: run.durationMs, events: run.plan, waiting: !!run.waiting, ...(!run.waiting ? { elapsedMs: raceElapsed() } : {}) };
    const { status, j } = await api('/rally', body);
    if (!R || !R.sync || R.sync.role !== 'host' || R.sync.code) return;
    if (status === 200 && j.code) {
      const paused = run && run.pausedAt && !run.finished;
      R.sync = { role: 'host', code: j.code, token: j.token, off: j.off, pending: [], status: 'ok', subOk: !!sub };
      if (paused) R.sync.pending.push({ act: 'pause', at: Date.now() + j.off });
      if (run && run.finished && !R.done.length) { /* etapa ya terminada antes de tener código: nada que avisar */ }
      save(); flush();
    } else { R.sync.status = 'local'; save(); }
  } finally { hostCreate.busy = false; render(); }
}
// Cambios de este dispositivo: se aplican al momento y se envían en orden (con reintento si no hay conexión). El código es la credencial.
function queue(act, data = {}) {
  const sy = R && R.sync; if (!sy) return;
  if (!sy.code) { if (sy.role === 'host') hostCreate(); return; } // aún sin código: el estado actual se envía al crearlo
  sy.rev = (sy.rev || 0) + 1;
  sy.pending = (sy.pending || []).concat({ act, data, at: Date.now() + (sy.off || 0) }); save(); flush();
}
async function flush() {
  const sy = R && R.sync; if (!sy || !sy.code || flush.busy || !(sy.pending || []).length) return;
  flush.busy = true;
  try {
    while (R && R.sync === sy && sy.pending.length) {
      const op = sy.pending[0], { status, j } = await api(`/rally/${sy.code}/${op.act}`, { ...(op.data || {}), ...(sy.token ? { token: sy.token } : {}), at: op.at });
      if (status === 200 || status === 400 || status === 409) {
        sy.pending.shift(); sy.status = 'ok'; if (Number.isFinite(j.off)) sy.off = j.off;
        if (j.v === 3 && !sy.pending.length) adoptState(j, false); // lo que decida el servidor (p. ej. otro móvil se adelantó) manda
      } else if (status === 404 || status === 403) { sy.pending = []; sy.status = sy.role === 'host' ? 'local' : 'gone'; } // caducado en el servidor
      else { sy.status = 'offline'; break; }
      save();
    }
  } finally { flush.busy = false; if (R && R.sync === sy) tick(); }
}
// «Nuevo rally» solo afecta a este dispositivo: se da de baja de los avisos y el rally sigue en el servidor para los demás.
function finishRemote(sy) {
  if (!sy || !API || !sy.code) return;
  getSub().then(sub => sub && api(`/rally/${sy.code}/leave`, { sub }));
}
async function retryFinish() { // restos de 3.0–3.1 (borrar del servidor al empezar otro rally): se limpia
  let f; try { f = JSON.parse(localStorage.getItem(FIN_STORE)); } catch {} if (!f || !API) return;
  const { status } = await api(`/rally/${f.code}/finish`, { token: f.token });
  if (status === 200 || status === 404 || status === 403) localStorage.removeItem(FIN_STORE);
}
// Copia el estado del servidor (reloj del servidor → reloj de este dispositivo). Lo usan todos los dispositivos del rally.
const planKey = pl => JSON.stringify((pl || []).map(e => [e.id, e.at]));
function adoptState(j, first) {
  const off = j.off || 0, sy = R.sync; sy.off = off;
  R.rally = validRally(j.rally) ? { ...j.rally, etapas: j.rally.etapas.map((e, i) => ({ ...e, n: i + 1 })) } : R.rally;
  if (Number.isSafeInteger(j.seed)) R.seed = j.seed;
  R.parte = Array.isArray(j.parte) ? j.parte : R.parte; R.publicado = !!j.publicado;
  // Las nevadas de una etapa ya vista aquí se conservan tal como cayeron en este dispositivo (nunca el plan entero del servidor).
  const prev = R.done, mine = n => R.run && R.run.n === n ? R.run.events : (prev.find(x => x.n === n) || {}).events;
  R.done = (j.done || []).map(d => { const ev = mine(d.n) || d.events || []; return { n: d.n, durationMs: d.durationMs, events: ev, inicio: (ev[0] || {}).at === 0 ? ev[0].level : null }; });
  const jr = j.run;
  if (!jr) { if (R.run && !R.run.finished) { R.run.finished = true; R.run.pausedAt = null; } return; } // otro dispositivo la finalizó
  const waiting = !!jr.waiting;
  // waiting: el servidor publica pausedAt para que un 3.0.x no avance el crono; aquí lo ignoramos (usamos waiting)
  const clock = { startTs: jr.startTs - off, pausedTotal: jr.pausedTotal || 0, pausedAt: waiting ? null : (jr.pausedAt == null ? null : jr.pausedAt - off), waiting };
  const plan = jr.events || [], sameRun = R.run && R.run.n === jr.n;
  if (sameRun && planKey(R.run.plan) === planKey(plan)) { Object.assign(R.run, clock, { durationMs: jr.durationMs }); return; }
  R.run = { n: jr.n, durationMs: jr.durationMs, ...clock, plan, events: [], finished: false, inicio: plan[0] && plan[0].at === 0 ? plan[0].level : null };
  const more = document.getElementById('moreBox'); if (more && waiting) more.open = false;
  // lo que pasó antes (al unirse, o hace más de 1 min) va al historial sin alarma
  const el = elapsedOf(R.run), lim = first || sameRun ? el : el - MIN;
  const due = ev => R.run.waiting ? ev.at === 0 : ev.at <= lim;
  while (R.run.events.length < plan.length && due(plan[R.run.events.length])) R.run.events.push({ ...plan[R.run.events.length] });
  // otro dispositivo acaba de empezar la etapa: aquí también suena el timbre de comienzo (nieve o no); la alarma fuerte queda para las de durante la etapa
  if (!first && !sameRun && Date.now() - R.run.startTs < 2 * MIN) signalStart();
}
const adoptIdle = (j, first = false) => { const sy = R && R.sync; if (!sy || (sy.pending || []).length || flush.busy) return false; adoptState(j, first); return true; };
async function joinRally(raw) {
  const code = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) return 'El código tiene 6 letras o números (sin O, 0, I ni 1).';
  if (!API) return 'Rallies compartidos no disponibles en esta versión.';
  if ('Notification' in window && Notification.permission === 'default' && pushOn()) await Notification.requestPermission().catch(() => {});
  const sub = await getSub();
  const { status, j } = await api(`/rally/${code}/join`, { sub, v: 3 });
  if (status === 0) return 'Sin conexión: hace falta internet para unirse a un rally.';
  if (status === 404) return 'No existe ningún rally con ese código (o ya ha terminado).';
  if (status !== 200 && status !== 429) return 'No se pudo unir al rally. Inténtalo de nuevo.';
  if (j.v !== 3 || !validRally(j.rally)) return 'Ese código es de un rally de la versión anterior: ábrelo en la versión 2.0 (blancolang-ai.github.io/eventos/v2/).';
  // se trae TODO el estado del rally (estructura, parte, semilla, etapas hechas y en curso) y se guarda en este dispositivo
  R = { v: 3, seed: Number.isSafeInteger(j.seed) ? j.seed : M.nuevaSemilla(), rally: j.rally, parte: j.parte, publicado: !!j.publicado, run: null, done: [],
    sync: { role: 'guest', code, off: 0, status: 'ok', subOk: !!sub && status === 200, full: status === 429, pending: [], rev: 0 } };
  adoptState(j, true); save(); return '';
}
async function pollRally() {
  const sy = R && R.sync; if (!sy || !sy.code || sy.status === 'gone' || (sy.status === 'local' && sy.role === 'host') || pollRally.busy) return;
  pollRally.busy = true;
  try {
    const rev0 = sy.rev || 0, { status, j } = await api(`/rally/${sy.code}`);
    if (!R || R.sync !== sy) return;
    if (status === 200 && j.v === 3) {
      sy.status = 'ok';
      if ((sy.rev || 0) === rev0 && !(sy.pending || []).length && !flush.busy) adoptState(j, false); // si hubo cambios locales entre medias, mandan los locales
    }
    else if (status === 404) { sy.status = sy.role === 'host' ? 'local' : 'gone'; if (sy.status === 'gone' && R.run) R.run.finished = true; }
    else sy.status = 'offline';
    save(); tick();
  } finally { pollRally.busy = false; }
}
async function resubscribe() {
  const sy = R && R.sync; if (!sy || !sy.code || sy.status === 'gone') return;
  const sub = await getSub();
  if (!R || R.sync !== sy) return;
  if (sub) { const { status, j } = await api(`/rally/${sy.code}/join`, { sub, v: 3 }); if (status === 200) { sy.subOk = true; if (j.v === 3) adoptIdle(j); } else if (status === 429) sy.full = true; }
  else sy.subOk = false;
  save(); render();
}
async function setPush(on) {
  localStorage.setItem(PUSH_STORE, on ? '1' : '0');
  for (const id of ['#pushToggle', '#pushToggleRace']) $(id).checked = on;
  const sy = R && R.sync;
  if (on) { if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission().catch(() => {}); resubscribe(); }
  else if (sy && sy.code) { const sub = await getSubRaw(); if (sub) api(`/rally/${sy.code}/leave`, { sub }); sy.subOk = false; save(); }
  render();
}
async function getSubRaw() { try { const s = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); return s && s.toJSON(); } catch { return null; } }
function syncNote() {
  const sy = R && R.sync;
  if (!R || !sy || !API) return '';
  if (sy.status === 'gone') return 'Este rally ya no existe en el servidor (caducó o lo borró otra versión de la app).';
  if (sy.status === 'local') return '⚠️ Sin conexión con el servidor de avisos: este rally funciona solo en este dispositivo y los avisos solo llegan con la app abierta (alarma local).';
  if (sy.status === 'offline') return '⚠️ Sin conexión: tus cambios se enviarán al recuperar internet y mientras no verás lo de los demás dispositivos. Los avisos con pantalla bloqueada pueden llegar a destiempo.';
  if (sy.status === 'pending') return 'Conectando con el servidor de avisos…';
  if (sy.full) return 'Este rally ya tiene el máximo de 10 dispositivos con avisos: aquí solo sonará con la app abierta.';
  return '';
}
const pushActive = () => !!(R && R.sync && R.sync.code && R.sync.subOk && pushOn() && ['ok', 'offline'].includes(R.sync.status));

// ===== UI =====
const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, '0');
function fmt(ms) { ms = Math.max(0, ms); const s = Math.floor(ms / 1000); return pad(Math.floor(s / 3600)) + ':' + pad(Math.floor(s / 60) % 60) + ':' + pad(s % 60); }
function ago(ms) {
  ms = Math.max(0, ms);
  if (ms < MIN) return 'hace un momento';
  const m = Math.floor(ms / MIN);
  if (m < 60) return m === 1 ? 'hace 1 min' : `hace ${m} min`;
  const h = Math.floor(m / 60), rm = m % 60;
  return rm ? `hace ${h} h ${rm} min` : (h === 1 ? 'hace 1 h' : `hace ${h} h`);
}
// Instante real de una nevada (la del comienzo es startTs; las demás, desde que arrancó el crono).
function eventAt(run, ev) { return ev.at === 0 ? run.startTs : run.startTs + (run.pausedTotal || 0) + ev.at; }
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
function notifStatus() {
  if (isIOS() && !isStandalone()) return { k: 'ios', t: 'En iPhone las notificaciones solo funcionan con la app instalada: pulsa Compartir → «Añadir a pantalla de inicio» y ábrela desde el icono.' };
  if (!('Notification' in window) || !navigator.serviceWorker) return { k: 'unsupported', t: 'Este navegador no admite notificaciones: las nevadas solo se verán y sonarán con la app abierta.' };
  if (Notification.permission === 'denied') return { k: 'denied', t: 'Notificaciones bloqueadas: actívalas en los ajustes del navegador o del teléfono para recibir avisos.' };
  if (Notification.permission === 'default') return { k: 'default', t: 'Notificaciones sin activar: pulsa «Activar notificaciones».' };
  return { k: 'granted', t: '' };
}
function renderNotif() {
  const st = notifStatus();
  for (const id of ['#notifStatus', '#notifStatusRace']) { const el = $(id); el.textContent = st.t; el.dataset.k = st.k; el.classList.toggle('hidden', !st.t); }
}
// ---- diálogos: todos con ✕, Esc, clic fuera y botón Atrás del móvil ----
const DLGS = ['#help', '#join', '#load', '#startDlg'];
// history.back() es asíncrono: si se abre otro diálogo antes de que llegue su popstate, se espera a él (si no, lo cerraría)
let backs = 0, afterBack = [];
function goBack() { backs++; history.back(); }
function openDlg(id) { $(id).showModal(); const push = () => { if ($(id).open) history.pushState({ dlg: id }, ''); }; if (backs) afterBack.push(push); else push(); }
function closeDlg(id) { if ($(id).open) $(id).close(); } // el evento «close» quita su entrada del historial (goBack)
const anyDlg = () => DLGS.some(d => $(d).open);
function ensureRaceState() { if (backs) { afterBack.push(ensureRaceState); return; } if (R && !(history.state && (history.state.race || history.state.dlg))) history.pushState({ race: true }, ''); }
function dropRally() {
  finishRemote(R && R.sync);
  R = null; save(); if (wakeLock) setWake(false); $('#wakeToggle').checked = false;
  if (history.state && history.state.race) goBack();
  render();
}
const dropQ = () => R && R.sync && R.sync.code ? '¿Empezar un rally nuevo? Este rally se quita solo de este dispositivo (en los demás sigue, con el mismo código).' : '¿Empezar un rally nuevo? Se borrará este rally (parte y etapas) en este dispositivo.';
const askDrop = () => { if (R.sync && R.sync.status === 'gone') { dropRally(); return true; } if (confirm(dropQ())) { dropRally(); return true; } return false; };
function show(scr) { document.body.dataset.screen = scr; $('#setup').classList.toggle('hidden', scr !== 'setup'); $('#race').classList.toggle('hidden', scr !== 'race'); }
function setText(el, t) { if (el.textContent !== t) el.textContent = t; }
function setHTML(el, h) { if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; } }
const statusOf = n => isDone(n) ? 'terminada' : R.run && R.run.n === n ? 'en curso' : 'pendiente';
function etapasHTML(etapas, parte, withStatus) {
  return etapas.map((e, i) => {
    const n = i + 1, st = withStatus ? statusOf(n) : '', ntr = e.secciones.reduce((a, s) => a + s.tramos.length, 0);
    const secs = e.secciones.map(s => `<li><b>${esc(s.nombre)}</b>: ${s.tramos.length ? s.tramos.map(t => esc(t.id) + (t.nombre ? ' ' + esc(t.nombre) : '') + (t.ps ? ' (Power Stage)' : '')).join(' · ') : 'sin tramos'}</li>`).join('');
    return `<li class="et${st ? ' st-' + st.replace(' ', '-') : ''}" data-n="${n}"><details><summary><span class="en">Etapa ${n} · ${esc(e.largo)}</span><span class="es">${ntr} tramo${ntr === 1 ? '' : 's'}${st ? ' · ' + st : ''}${parte ? ' · ' + parte[i] + ' %' : ''}</span></summary><ul class="secs">${secs}</ul></details></li>`;
  }).join('');
}
function render() {
  renderNotif();
  if (!R) return show('setup');
  show('race');
  const sy = R.sync || {}, run = R.run;
  setText($('#rallyName'), R.rally.nombre);
  $('#codeBox').classList.toggle('hidden', !sy.code);
  $('#codeVal').textContent = fmtCode(sy.code);
  $('#raceClose').setAttribute('aria-label', 'Cerrar rally (nuevo rally)');
  const sn = syncNote(); setText($('#syncNote'), sn); $('#syncNote').classList.toggle('hidden', !sn);
  const pa = pushActive(); $('#bgWarn').classList.toggle('hidden', pa); $('#pushOk').classList.toggle('hidden', !pa);
  // etapa en curso (o la última)
  $('#stage').classList.toggle('hidden', !run);
  const more = $('#moreBox');
  if (more) {
    more.classList.toggle('bare', !run);
    if (!run) more.open = true;
    $('#moreSum').textContent = run ? ('Etapa ' + run.n + ': parte y tramos') : 'Parte y tramos';
  }
  $('#stageCtrls').classList.toggle('hidden', !run || run.finished);
  if (run) {
    const el = Math.min(elapsedOf(run), run.durationMs), last = run.events.at(-1), now = Date.now();
    setText($('#stageTitle'), etapaName(run.n) + (run.waiting ? ' · nieve al comienzo' : run.finished ? ' · terminada' : ''));
    $('#remaining').textContent = fmt(run.finished ? 0 : run.durationMs - el);
    $('#elapsed').textContent = fmt(el);
    $('#pausedTag').classList.toggle('hidden', !run.pausedAt || run.waiting || run.finished);
    $('#waitTag').classList.toggle('hidden', !run.waiting);
    const showEv = run.finished ? null : run.waiting && run.inicio ? run.plan[0] : last;
    const cardHTML = run.finished ? 'Etapa terminada' : showEv ? tramosHTML(showEv) : 'No nieva al comienzo';
    setText($('#startRes'), run.inicio ? `Comienzo de etapa: ${tramosLargo(run.plan[0])}` : 'Comienzo de etapa: NO NIEVA');
    $('#startRes').dataset.nieve = run.inicio ? '1' : '0';
    const nivel = run.finished ? '' : (last && last.level) || (run.waiting && run.inicio) || '';
    $('#current').dataset.nivel = nivel;
    setHTML($('#current .cicon'), ic(run.finished ? 'finish' : (last || (run.waiting && run.inicio)) ? 'snow' : 'road'));
    setHTML($('#current .ctext'), cardHTML);
    setText($('#current .ctime'), !run.finished && !run.waiting && last ? ago(now - eventAt(run, last)) : '');
    const log = (run.events || []).slice().reverse().slice(0, 3).map(e =>
      `<li><time>${e.at === 0 ? 'al comienzo' : fmt(e.at)}</time><span class="lv lv-${esc(e.level || '')}">${tramosHTML(e)}</span></li>`).join('');
    setHTML($('#stageLog'), log);
    $('#goBtn').classList.toggle('hidden', !run.waiting || run.finished);
    $('#pauseBtn').textContent = run.pausedAt ? 'Reanudar' : 'Pausa';
    $('#pauseBtn').disabled = !!run.waiting;
    for (const b of ['#pauseBtn', '#endStageBtn']) $(b).classList.toggle('hidden', run.finished);
  }
  const nx = nextEtapa(), canNext = nx && (!run || run.finished);
  $('#nextBtn').classList.toggle('hidden', !canNext);
  $('#nextBtn').disabled = !!(canNext && !R.publicado);
  if (nx) setText($('#nextBtn'), `Comienzo etapa ${nx} · ${etapaOf(nx).corto}`);
  const needPub = $('#startNeedPub');
  if (needPub) { setText(needPub, 'Publica el parte para poder empezar'); needPub.classList.toggle('hidden', !canNext || !!R.publicado); }
  $('#allDone').classList.toggle('hidden', !!nx || !(run && run.finished));
  // parte
  setHTML($('#parte'), R.rally.etapas.map((e, i) => `<li><span>Etapa ${i + 1} · ${esc(e.largo)}</span><b>${R.parte[i]} %</b></li>`).join(''));
  setText($('#parteTag'), R.publicado ? 'Publicado' : 'Borrador');
  $('#parteTag').dataset.pub = R.publicado ? '1' : '0';
  setText($('#parteHint'), R.publicado ? 'Parte publicado: ya no se puede cambiar (para otro, «Nuevo rally»).' : 'Puedes pedir «Otro parte» hasta marcarlo como publicado (en cualquier dispositivo del rally).');
  $('#rerollBtn').classList.toggle('hidden', R.publicado);
  $('#publishBtn').classList.toggle('hidden', R.publicado);
  setHTML($('#etapas'), etapasHTML(R.rally.etapas, null, true));
  // historial de todas las etapas (lo más reciente arriba)
  const all = R.done.filter(d => !(run && run.n === d.n)).flatMap(d => d.events).concat(run ? run.events : []); // la etapa en pantalla no se cuenta dos veces
  const hh = all.slice().reverse().map(e => `<li><time>E${e.etapa} ${fmt(e.at)}</time><span class="hi">${ic('snow')}</span><span class="hl">${tramosHTML(e)}</span></li>`).join('');
  setHTML($('#history'), hh || '<li class="empty">Sin nevadas todavía</li>');
  $('#notifBtn').classList.toggle('hidden', !('Notification' in window) || Notification.permission !== 'default' || (isIOS() && !isStandalone()));
}
function tick() {
  const fired = catchUp(), start = fired.filter(e => e.at === 0), mid = fired.filter(e => e.at > 0);
  if (start.length) alertStart(start, { sound: !skipStartSound });
  skipStartSound = false;
  if (mid.length) alertEvents(mid);
  render();
}

// ---- carga del Excel ----
let book = null; // getXml del Excel abierto (solo mientras el diálogo está abierto)
let preview = null;
async function onFile(file) {
  $('#loadErr').textContent = '';
  if (!file) return;
  if (!/\.xlsx$/i.test(file.name || '') && file.type && !/spreadsheetml/.test(file.type)) { $('#loadErr').textContent = 'Elige el Excel del rally (.xlsx).'; return; }
  try {
    $('#loadErr').textContent = 'Leyendo el Excel…';
    book = await X.abrir(await file.arrayBuffer());
    $('#loadErr').textContent = '';
    const names = X.hojas(book);
    let est = null, err = '';
    try { est = X.estructura(book); } catch (e) { err = e.message; }
    const sel = $('#sheetSel'); sel.innerHTML = names.map(n => `<option>${esc(n)}</option>`).join('');
    sel.value = est ? est.hoja : names[0];
    showPreview(est, err);
    openDlg('#load');
  } catch (e) { book = null; $('#loadErr').textContent = 'No se pudo leer el archivo: ' + e.message; }
  finally { $('#fileIn').value = ''; }
}
function showPreview(est, err) {
  preview = est;
  setText($('#loadInfo'), est ? `Pestaña: ${est.hoja} · Rally: ${est.rally}` : `Pestaña: ${$('#sheetSel').value}`);
  setText($('#sheetErr'), err || '');
  $('#loadWarn').classList.toggle('hidden', !(est && est.aviso)); setText($('#loadWarn'), est && est.aviso || '');
  setHTML($('#loadPrev'), est ? etapasHTML(est.etapas, null, false) : '');
  $('#loadGo').disabled = !est;
}
// ---- comienzo de etapa ----
function openStart() {
  const n = nextEtapa(); if (!n || !isHost() || !R.publicado) return;
  $('#startTitle').textContent = `Comienzo etapa ${n}`;
  setText($('#startInfo'), `${etapaOf(n).largo} · probabilidad de nieve ${R.parte[n - 1]} %`);
  $('#hours').value = String(DEF_MS / 3600000); $('#minutes').value = '0'; $('#startErr').textContent = '';
  $('#startLock').classList.toggle('hidden', R.publicado);
  $('#startGo').dataset.n = n;
  openDlg('#startDlg');
}
function readDuration() {
  const raw = s => $(s).value.trim(), ok = s => s === '' || /^\d+$/.test(s);
  const hs = raw('#hours'), ms_ = raw('#minutes');
  if (!ok(hs) || !ok(ms_)) return 'Usa horas y minutos enteros (sin decimales)';
  const h = +hs || 0, m = +ms_ || 0;
  if (m > 59) return 'Los minutos deben estar entre 0 y 59';
  const ms = (h * 60 + m) * MIN;
  if (ms <= 0) return 'Indica una duración';
  if (ms > MAX_MS) return 'La duración máxima es 48 h 00 min';
  return ms;
}

let outside = () => false;
function init() {
  for (const id of ['#pushToggle', '#pushToggleRace']) { $(id).checked = pushOn(); $(id).onchange = e => setPush(e.target.checked); }
  $('#joinBtn').classList.toggle('hidden', !API); $('#pushRow').classList.toggle('hidden', !API); $('#pushRowRace').classList.toggle('hidden', !API); $('#pushHint').classList.toggle('hidden', !API);
  outside = e => { const r = e.currentTarget.getBoundingClientRect(); return e.target === e.currentTarget && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom); };
  for (const d of DLGS) {
    $(d).addEventListener('cancel', e => { e.preventDefault(); closeDlg(d); });
    $(d).addEventListener('click', e => { if (outside(e)) closeDlg(d); });
    $(d).addEventListener('close', () => { if (history.state && history.state.dlg === d) goBack(); if (d === '#load') book = null; });
  }
  // ---- carga ----
  $('#fileIn').onchange = e => onFile(e.target.files && e.target.files[0]);
  $('#fileBtn').addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#fileIn').click(); } });
  $('#sheetSel').onchange = () => { if (!book) return; let est = null, err = ''; try { est = X.estructura(book, $('#sheetSel').value); } catch (e) { err = e.message; } showPreview(est, err); };
  $('#loadClose').onclick = $('#loadCancel').onclick = () => closeDlg('#load');
  $('#loadGo').onclick = () => {
    if (!preview || R) return;
    unlockAudio(); // gesto del usuario: activa el audio
    const perm = 'Notification' in window && Notification.permission === 'default' ? Notification.requestPermission().catch(() => {}) : Promise.resolve();
    newRally(preview, window.__EVENTOS_TEST_SEED ?? undefined); preview = null; book = null; // (las pruebas fijan la semilla)
    if (!API) R.sync = null;
    $('#load').close(); if (history.state && history.state.dlg === '#load') history.replaceState({ race: true }, '');
    ensureRaceState(); render(); save();
    Promise.resolve(perm).then(() => { render(); hostCreate(); });
  };
  // ---- parte ----
  $('#rerollBtn').onclick = () => { reroll(); render(); };
  $('#publishBtn').onclick = () => { if (confirm('¿Marcar el parte como publicado? Ya no se podrá cambiar (para otro parte habrá que empezar un rally nuevo).')) { publish(); render(); } };
  const copy = async t => { try { await navigator.clipboard.writeText(t); return true; } catch { const ta = document.createElement('textarea'); ta.value = t; document.body.append(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch {} ta.remove(); return ok; } };
  // Un solo botón: el menú de compartir del móvil o, si no existe, copia el parte al portapapeles y avisa.
  $('#shareParteBtn').onclick = async () => {
    const t = parteText(), btn = $('#shareParteBtn');
    if (navigator.share) { try { await navigator.share({ text: t }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    const ok = await copy(t); btn.textContent = ok ? 'Parte copiado' : 'No se pudo copiar'; setTimeout(() => btn.textContent = 'Compartir parte', 2000);
  };
  // ---- etapas ----
  $('#nextBtn').onclick = openStart;
  $('#startClose').onclick = $('#startCancel').onclick = () => closeDlg('#startDlg');
  $('#startGo').onclick = () => {
    const ms = readDuration(); if (typeof ms === 'string') { $('#startErr').textContent = ms; return; }
    const n = +$('#startGo').dataset.n;
    unlockAudio(); // gesto del usuario: activa el audio (el timbre de comienzo lo lanza startStage)
    startStage(n, ms);
    closeDlg('#startDlg'); tick();
  };
  const clamp = (el, max) => el.addEventListener('change', () => { const t = el.value.trim(); if (/^-?\d+$/.test(t)) el.value = Math.min(max, Math.max(0, +t)); });
  clamp($('#hours'), 48); clamp($('#minutes'), 59);
  $('#goBtn').onclick = () => { if (arrancarEtapa()) tick(); };
  $('#pauseBtn').onclick = () => { if (!R.run || R.run.waiting || R.run.finished) return; R.run.pausedAt ? (resume(), queue('resume')) : (pause(), queue('pause')); render(); };
  $('#endStageBtn').onclick = () => { if (R && R.run && confirm(`¿Finalizar ${etapaName(R.run.n)} ahora? Ya no caerán más nevadas en esta etapa.`)) { endStage(); render(); } };
  $('#newBtn').onclick = $('#raceClose').onclick = askDrop;
  $('#wakeToggle').onchange = e => setWake(e.target.checked);
  $('#notifBtn').onclick = () => Notification.requestPermission().then(() => { render(); resubscribe(); });
  // ---- unirse ----
  $('#joinBtn').onclick = () => { if (R) return; $('#joinErr').textContent = ''; $('#joinCode').value = ''; openDlg('#join'); };
  $('#joinClose').onclick = $('#joinCancel').onclick = () => closeDlg('#join');
  $('#joinCode').addEventListener('input', e => { const v = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); e.target.value = v.length > 3 ? v.slice(0, 3) + '-' + v.slice(3) : v; });
  $('#joinForm').onsubmit = async e => {
    e.preventDefault(); unlockAudio();
    const b = $('#joinGo'); b.disabled = true; $('#joinErr').textContent = 'Conectando…';
    const err = await joinRally($('#joinCode').value); b.disabled = false;
    $('#joinErr').textContent = err; if (err) return;
    $('#join').close(); if (history.state && history.state.dlg === '#join') history.replaceState({ race: true }, '');
    ensureRaceState(); render();
  };
  $('#shareBtn').onclick = async () => {
    const c = fmtCode(R && R.sync && R.sync.code), t = `Código del rally de Eventos: ${c}`;
    try { if (navigator.share) return await navigator.share({ text: t }); await navigator.clipboard.writeText(c); $('#shareBtn').textContent = 'Copiado'; setTimeout(() => $('#shareBtn').textContent = 'Compartir código', 2000); } catch {}
  };
  if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.type === 'push') { pollRally(); tick(); } });
  window.addEventListener('online', () => { flush(); retryFinish(); hostCreate(); pollRally(); });
  // ---- ayuda ----
  $('#helpClose').onclick = () => closeDlg('#help');
  $('#helpBtn').onclick = () => openDlg('#help');
  window.addEventListener('popstate', () => {
    if (backs) { backs--; if (!backs) afterBack.splice(0).forEach(f => f()); return; } // vuelta atrás pedida por la app
    let wasOpen = false;
    for (const d of DLGS) if ($(d).open) { $(d).close(); wasOpen = true; }
    if (wasOpen || !R) return;
    if (history.state && (history.state.race || history.state.dlg)) return;
    // Atrás en la pantalla del rally: preguntar
    if (!askDrop()) history.pushState({ race: true }, '');
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { tick(); resubscribe(); pollRally(); flush(); if ($('#wakeToggle').checked && R && R.run && !R.run.finished) setWake(true); }
  });
  R = load();
  if (R && R.seed == null) { R.seed = M.nuevaSemilla(); save(); } // rally guardado por un invitado de 3.0–3.1 (sin semilla): ya puede controlar
  if (history.state && history.state.dlg) goBack();
  ensureRaceState();
  tick();
  setInterval(tick, 1000);
  setInterval(() => { if (document.visibilityState === 'visible') pollRally(); }, +(localStorage.getItem('eventos.poll') || 10000));
  setInterval(() => { if (document.visibilityState === 'visible' && R && R.sync && R.sync.code && R.run && R.run.waiting) pollRally(); }, 1000);
  setInterval(() => { flush(); retryFinish(); if (R && R.sync && R.sync.status === 'local' && !R.sync.code && navigator.onLine) hostCreate(); }, 15000);
  if (R && R.sync && R.sync.status === 'pending') hostCreate();
  resubscribe(); pollRally(); flush(); retryFinish();
  if ('serviceWorker' in navigator) {
    const hadController = !!navigator.serviceWorker.controller; let reloaded = false;
    const reloadSoon = () => { if (reloaded) return; if (anyDlg()) return setTimeout(reloadSoon, 1000); reloaded = true; location.reload(); };
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) reloadSoon(); });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
  }
}
window.Eventos = { esc, notifStatus, get state() { return R; }, raceElapsed, catchUp, tramosOf, tramosHTML, pause, resume, startStage, arrancarEtapa, endStage, reroll, publish, parteText, stagePlan, nextEtapa, get API() { return API; }, fmtCode, pushActive, validState, ago, get sounds() { return sounds.slice(); }, clearSounds() { sounds.length = 0; }, chime, alarm };
init();

// ---------- sin zoom (pellizco y doble toque) ----------
// iOS ignora user-scalable=no desde iOS 10: se bloquean también los gestos y el doble toque. Un toque rápido repetido sobre
// un botón (p. ej. teclado) se convierte en su clic, así que ningún toque se pierde. Campos de texto: comportamiento nativo.
(function(){const pd=e=>e.preventDefault();
  for(const t of ['gesturestart','gesturechange','gestureend'])document.addEventListener(t,pd,{passive:false});
  let sx=0,sy=0,moved=false,last=0,lx=0,ly=0;
  document.addEventListener('touchstart',e=>{const t=e.touches[0];sx=t.clientX;sy=t.clientY;moved=e.touches.length>1;},{passive:true});
  document.addEventListener('touchmove',e=>{if(e.touches.length>1){e.preventDefault();moved=true;return;}const t=e.touches[0];if(t&&Math.hypot(t.clientX-sx,t.clientY-sy)>10)moved=true;},{passive:false});
  document.addEventListener('touchend',e=>{if(e.touches.length)return;const t=e.changedTouches[0];if(!t)return;const now=Date.now();
    const dbl=!moved&&now-last<350&&Math.hypot(t.clientX-lx,t.clientY-ly)<40;last=moved?0:now;lx=t.clientX;ly=t.clientY;if(!dbl)return;
    const el=e.target&&e.target.closest?e.target:e.target&&e.target.parentElement;if(!el||el.closest('input,select,textarea,[contenteditable]'))return;
    e.preventDefault();const c=el.closest('button,a[href],label,summary,[role=button],[data-act],[data-key],[data-eact],[data-f]');if(c&&!c.disabled)c.click();},{passive:false});
})();
