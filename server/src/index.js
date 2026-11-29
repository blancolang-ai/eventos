// Servidor de avisos de Eventos: un Durable Object por rally (su «despertador» propio con alarmas).
import { DurableObject } from 'cloudflare:workers';
import { buildPush, importVapid } from './webpush.js';

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sin O/0 ni I/1
const H24 = 24 * 3600e3, GRACE = 10 * 60e3, MAX_MS = 48 * 3600e3;
const MAX_SUBS = 10;   // ~0,6–0,8 ms de CPU por aviso: 10 dispositivos ≈ 6–8 ms, dentro de los 10 ms del plan gratuito
const MAX_EVENTS = 300;
const D7 = 7 * 24 * 3600e3; // 3.0: un rally (varios días) se borra 7 días después de la última actividad
const LATE = 2 * 60e3;   // 3.0: al empezar una etapa con retraso (sin conexión), no se avisa de lo que pasó hace más de 2 min
const json = (o, s = 200, h = {}) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json', ...h } });
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => ALPHA[b & 31]).join('');
const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const validCode = c => c.length === 6 && [...c].every(ch => ALPHA.includes(ch));
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
const sha = async s => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
let INSECURE = false; // solo pruebas locales: permite endpoints http://localhost
const okSub = s => s && typeof s.endpoint === 'string' && (/^https:\/\//.test(s.endpoint) || (INSECURE && /^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(s.endpoint))) && s.endpoint.length < 1000 && s.keys && typeof s.keys.p256dh === 'string' && typeof s.keys.auth === 'string';
const str = (v, n) => typeof v === 'string' && v.length <= n;

function cors(req, env) {
  const allowed = (env.ALLOWED_ORIGINS || 'https://blancolang-ai.github.io').split(',').map(s => s.trim());
  const o = req.headers.get('Origin');
  return { 'Access-Control-Allow-Origin': o && allowed.includes(o) ? o : allowed[0], 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
}

// 3.0: solo se aceptan los datos públicos de la estructura (nombre del rally, etapas, secciones y tramos). Nada de pilotos.
function cleanRally(x) {
  if (!x || !str(x.nombre, 80) || !Array.isArray(x.etapas) || !x.etapas.length || x.etapas.length > 10) return null;
  let nsec = 0, ntr = 0;
  const etapas = x.etapas.map((e, i) => {
    if (!e || !str(e.corto, 30) || !str(e.largo, 50) || !Array.isArray(e.secciones)) return null;
    const secciones = e.secciones.map(s => {
      if (!s || !str(s.nombre, 60) || !Array.isArray(s.tramos)) return null;
      nsec++; ntr += s.tramos.length;
      const tramos = s.tramos.map(t => t && str(t.id, 10) && str(t.nombre, 80) ? { id: t.id, nombre: t.nombre, ps: t.ps === true } : null);
      return tramos.every(Boolean) ? { nombre: s.nombre, tramos } : null;
    });
    return secciones.every(Boolean) ? { n: i + 1, corto: e.corto, largo: e.largo, secciones } : null;
  });
  if (!etapas.every(Boolean) || nsec > 20 || ntr > 60) return null;
  return { nombre: x.nombre, etapas };
}
const cleanTramos = t => Array.isArray(t) && t.length >= 1 && t.length <= 3 && t.every(x => x && ['A', 'B', 'C'].includes(x.t) && ['baja', 'media', 'alta'].includes(x.nivel)) ? t.map(x => ({ t: x.t, nivel: x.nivel })) : undefined;
const okSeed = v => Number.isSafeInteger(v);
const cleanParte = (p, n) => Array.isArray(p) && p.length === n && p.every(v => Number.isInteger(v) && v >= 0 && v <= 100) ? p.slice() : null;

export default {
  async fetch(req, env) {
    INSECURE = env.DEV_INSECURE_PUSH === '1';
    const h = cors(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const r = await route(req, env).catch(e => json({ error: 'server' }, 500));
    const out = new Response(r.body, r); for (const [k, v] of Object.entries(h)) out.headers.set(k, v);
    return out;
  }
};
async function route(req, env) {
  const url = new URL(req.url), p = url.pathname.split('/').filter(Boolean);
  if (req.method === 'GET' && p[0] === 'vapid') return json({ key: env.VAPID_PUBLIC || null });
  if (p[0] !== 'rally') return json({ error: 'not_found' }, 404);
  const body = req.method === 'POST' ? await req.json().catch(() => null) : null;
  if (req.method === 'POST' && !body) return json({ error: 'bad_json' }, 400);
  if (p.length === 1 && req.method === 'POST') { // crear: buscar un código libre
    for (let i = 0; i < 5; i++) {
      const code = newCode(), stub = env.RALLY.get(env.RALLY.idFromName(code));
      const res = await stub.create(code, body);
      if (res.status !== 409) return json(res.body, res.status);
    }
    return json({ error: 'busy' }, 503);
  }
  const code = normCode(p[1]);
  if (!validCode(code)) return json({ error: 'bad_code' }, 400);
  const stub = env.RALLY.get(env.RALLY.idFromName(code));
  const act = p[2] || 'state';
  if (req.method === 'GET' && act === 'state') { const r = await stub.state(); return json(r.body, r.status); }
  if (req.method === 'POST' && ['join', 'leave', 'pause', 'resume', 'finish', 'parte', 'etapa', 'fin-etapa', 'arrancar'].includes(act)) { const r = await stub.act(act, body); return json(r.body, r.status); }
  return json({ error: 'not_found' }, 404);
}

export class Rally extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.now = () => Date.now(); INSECURE = env.DEV_INSECURE_PUSH === '1'; }
  async load() { return (await this.ctx.storage.get('r')) || null; }
  async put(r) { await this.ctx.storage.put('r', r); }
  pub(r) { // lo que ve cualquier dispositivo con el código (sin token ni suscripciones)
    return { code: r.code, serverNow: this.now(), startTs: r.startTs, durationMs: r.durationMs, pausedTotal: r.pausedTotal, pausedAt: r.pausedAt, cfg: r.cfg, events: r.events, finished: false };
  }
  elapsed(r, now = this.now()) { return now - r.startTs - r.pausedTotal - (r.pausedAt ? now - r.pausedAt : 0); }
  async create(code, b) {
    if (await this.load()) return { status: 409, body: { error: 'taken' } };
    if (b.v === 3) return this.create3(code, b);
    const d = b.durationMs, ev = b.events;
    if (!Number.isFinite(d) || d <= 0 || d > MAX_MS || !Array.isArray(ev) || ev.length > MAX_EVENTS
      || !ev.every(e => e && str(e.id, 40) && Number.isFinite(e.at) && e.at >= 0 && e.at <= d && str(e.text, 120) && str(e.label, 60) && str(e.icon, 20) && Number.isInteger(e.tramo))
      || !b.cfg || typeof b.cfg !== 'object') return { status: 400, body: { error: 'bad_rally' } };
    const now = this.now(), age = Math.min(Math.max(0, +b.elapsedMs || 0), d); // el anfitrión empezó hace «age» ms
    const token = hex(crypto.getRandomValues(new Uint8Array(16)));
    const events = ev.map(e => ({ id: e.id, at: e.at, text: e.text, label: e.label, icon: e.icon, kind: e.kind, tramo: e.tramo, level: e.level })).sort((a, c) => a.at - c.at);
    const r = { code, tokenHash: await sha(token), createdAt: now, startTs: now - age, durationMs: d, pausedTotal: 0, pausedAt: null,
      cfg: { tramos: b.cfg.tramos, type: b.cfg.type, freq: b.cfg.freq, intensity: b.cfg.intensity }, events, sent: 0, subs: [] };
    if (okSub(b.sub)) r.subs.push({ endpoint: b.sub.endpoint, keys: b.sub.keys });
    // descartar los que ya vencieron (no se avisa del pasado)
    while (r.sent < r.events.length && r.events[r.sent].at <= this.elapsed(r, now)) r.sent++;
    await this.put(r); await this.schedule(r);
    return { status: 200, body: { ...this.pub(r), token } };
  }
  async state() { const r = await this.load(); return r ? { status: 200, body: r.v === 3 ? this.pub3(r) : this.pub(r) } : { status: 404, body: { error: 'gone' } }; }
  // 3.2: cualquier dispositivo con el código controla el rally, así que las acciones se encolan una a una (nada de «load → await → put»
  // entrelazados): dos móviles pulsando a la vez no pueden empezar dos veces la etapa ni descuadrar el reloj.
  serial(fn) { const run = (this._q || Promise.resolve()).then(fn); this._q = run.catch(() => {}); return run; }
  act(act, b) { return this.serial(() => this.act0(act, b)); }
  async act0(act, b) {
    const r = await this.load();
    if (!r) return { status: 404, body: { error: 'gone' } };
    if (r.v === 3) return this.act3(r, act, b);
    if (['parte', 'etapa', 'fin-etapa', 'arrancar'].includes(act)) return { status: 400, body: { error: 'v2' } };
    if (act === 'join' && b.v === 3) return { status: 200, body: { ...this.pub(r), v: 2 } }; // un móvil 3.0 que se une a un rally 2.0: se le avisa
    if (act === 'join' || act === 'leave') {
      if (!okSub(b.sub)) return act === 'join' ? { status: 200, body: this.pub(r) } : { status: 400, body: { error: 'bad_sub' } };
      r.subs = r.subs.filter(s => s.endpoint !== b.sub.endpoint);
      if (act === 'join') { if (r.subs.length >= MAX_SUBS) return { status: 429, body: { ...this.pub(r), error: 'full' } }; r.subs.push({ endpoint: b.sub.endpoint, keys: b.sub.keys }); }
      await this.put(r); return { status: 200, body: this.pub(r) };
    }
    // solo el dispositivo creador (con el token) controla el rally
    if (typeof b.token !== 'string' || await sha(b.token) !== r.tokenHash) return { status: 403, body: { error: 'forbidden' } };
    const now = this.now(), at = Number.isFinite(b.at) ? Math.min(now, Math.max(b.at, r.startTs)) : now; // «at» = hora (del servidor) en que se pulsó, para reintentos sin conexión
    if (act === 'finish') { await this.wipe(); return { status: 200, body: { finished: true } }; }
    if (act === 'pause' && !r.pausedAt) r.pausedAt = at;
    if (act === 'resume' && r.pausedAt) { r.pausedTotal += Math.max(0, at - r.pausedAt); r.pausedAt = null; }
    await this.put(r); await this.schedule(r);
    return { status: 200, body: this.pub(r) };
  }
  // ================= 3.0: rally con parte meteorológico y etapas (cada etapa con su reloj) =================
  pub3(r) {
    const run = r.run ? { n: r.run.n, startTs: r.run.startTs, durationMs: r.run.durationMs, pausedTotal: r.run.pausedTotal,
      // si está esperando la nieve del comienzo, el crono no corre: un cliente 3.0.x lo ve como pausa (elapsed = 0)
      pausedAt: r.run.waiting ? r.run.startTs : r.run.pausedAt, events: r.run.events, waiting: !!r.run.waiting } : null;
    return { v: 3, code: r.code, serverNow: this.now(), rally: r.rally, parte: r.parte, seed: r.seed ?? null, publicado: r.publicado, run, done: r.done, finished: false };
  }
  async create3(code, b) {
    const rally = cleanRally(b.rally), parte = cleanParte(b.parte, rally && rally.etapas.length);
    if (!rally || !parte) return { status: 400, body: { error: 'bad_rally' } };
    const now = this.now(), token = hex(crypto.getRandomValues(new Uint8Array(16)));
    const r = { v: 3, code, tokenHash: await sha(token), createdAt: now, last: now, rally, parte, seed: okSeed(b.seed) ? b.seed : null, publicado: b.publicado === true, run: null, done: [], subs: [] };
    if (okSub(b.sub)) r.subs.push({ endpoint: b.sub.endpoint, keys: b.sub.keys });
    // si el anfitrión ya había empezado una etapa sin conexión, se crea con ella
    if (b.etapa) { const e = this.startStage(r, b.etapa, now); if (e) return e; await this.flushStartSnow(r); }
    await this.put(r); await this.schedule3(r);
    return { status: 200, body: { ...this.pub3(r), token } };
  }
  // Empieza la etapa n (devuelve un error o null). «at» = hora del servidor en que se pulsó (reintentos sin conexión).
  startStage(r, e, now) {
    const n = e && e.n, d = e && e.durationMs, ev = e && e.events;
    if (!Number.isInteger(n) || n < 1 || n > r.rally.etapas.length || !Number.isFinite(d) || d <= 0 || d > MAX_MS || !Array.isArray(ev) || ev.length > 20
      || !ev.every(x => x && str(x.id, 40) && Number.isFinite(x.at) && x.at >= 0 && x.at <= d && str(x.text, 120) && str(x.label, 60) && str(x.icon, 20) && (x.level == null || str(x.level, 10))))
      return { status: 400, body: { error: 'bad_stage' } };
    if ((r.run && r.run.n === n) || r.done.some(x => x.n === n)) return null; // repetido (doble toque o reintento): no cambia nada
    // 3.2: con varios dispositivos, empezar otra etapa solo vale si la actual ya ha terminado (por tiempo); si no, se queda como estaba
    if (r.run && !(!r.run.waiting && this.elapsed(r.run, now) >= r.run.durationMs - 5000)) return { status: 409, body: { ...this.pub3(r), error: 'en_curso' } };
    if (r.run) this.endStage(r, now);
    const waiting = e.waiting === true; // 3.1: nieva al comienzo y el crono aún no corre (un 3.0.x no envía esto: arranca ya)
    const at = waiting ? now
      : Number.isFinite(e.elapsedMs) ? now - Math.min(Math.max(0, e.elapsedMs), d)
      : Number.isFinite(e.at) ? Math.min(now, Math.max(e.at, now - 24 * 3600e3)) : now;
    const events = ev.map(x => ({ id: x.id, at: x.at, text: x.text, label: x.label, icon: x.icon, kind: 'clima', level: x.level || null, etapa: n, tramos: cleanTramos(x.tramos) })).sort((a, c) => a.at - c.at);
    r.run = { n, startTs: at, durationMs: d, pausedTotal: 0, pausedAt: null, events, sent: 0, waiting };
    r.publicado = true; // al empezar una etapa el parte queda bloqueado
    if (!waiting) {
      const el = now - at;
      while (r.run.sent < events.length && events[r.run.sent].at < el - LATE) r.run.sent++;
    }
    return null;
  }
  // 3.1: avisa ya de la nevada del comienzo; las de durante la etapa esperan a «arrancar».
  async flushStartSnow(r) {
    const run = r.run; if (!run || !run.waiting) return;
    const due = [];
    while (run.sent < run.events.length && run.events[run.sent].at === 0) due.push(run.events[run.sent++]);
    if (due.length) r.subs = await this.send(r, due);
  }
  // Al terminar una etapa, al historial solo van las nevadas que de verdad cayeron (según el crono): las del plan que aún no tocaban se descartan.
  endStage(r, now) {
    const run = r.run; if (!run) return;
    const el = run.waiting ? 0 : this.elapsed(run, now);
    r.done.push({ n: run.n, durationMs: run.durationMs, events: run.events.filter(e => e.at <= el), fin: now }); r.run = null;
  }
  async act3(r, act, b) {
    const now = this.now();
    if (act === 'join' || act === 'leave') {
      if (act === 'join' && b.v !== 3) return { status: 404, body: { error: 'gone' } }; // un móvil 2.0 no puede seguir un rally 3.0
      if (!okSub(b.sub)) return act === 'join' ? { status: 200, body: this.pub3(r) } : { status: 400, body: { error: 'bad_sub' } };
      r.subs = r.subs.filter(s => s.endpoint !== b.sub.endpoint);
      if (act === 'join') { if (r.subs.length >= MAX_SUBS) return { status: 429, body: { ...this.pub3(r), error: 'full' } }; r.subs.push({ endpoint: b.sub.endpoint, keys: b.sub.keys }); }
      r.last = now; await this.put(r); await this.schedule3(r); return { status: 200, body: this.pub3(r) };
    }
    // 3.2: el código es la credencial; el token del creador ya no hace falta (se acepta por compatibilidad). Solo borrar el rally del servidor
    // (el «Nuevo rally» de las versiones 3.0–3.1) sigue exigiéndolo.
    if (act === 'finish') {
      if (typeof b.token !== 'string' || await sha(b.token) !== r.tokenHash) return { status: 403, body: { error: 'forbidden' } };
      await this.wipe(); return { status: 200, body: { finished: true } };
    }
    const run = r.run, at = Number.isFinite(b.at) ? Math.min(now, Math.max(b.at, run ? run.startTs : r.createdAt)) : now;
    if (act === 'parte') {
      const parte = cleanParte(b.parte, r.rally.etapas.length);
      if (!parte) return { status: 400, body: { error: 'bad_parte' } };
      if (r.publicado && JSON.stringify(parte) !== JSON.stringify(r.parte)) return { status: 409, body: { ...this.pub3(r), error: 'publicado' } };
      r.parte = parte; r.seed = okSeed(b.seed) ? b.seed : null; if (b.publicado === true) r.publicado = true; // parte y semilla siempre juntos (mismo plan en todos)
    } else if (act === 'etapa') {
      if (b.parte !== undefined) { // 3.2: el plan se calculó con este parte; si ya hay otro publicado, que el dispositivo lo recoja y vuelva a intentarlo
        const parte = cleanParte(b.parte, r.rally.etapas.length);
        if (!parte) return { status: 400, body: { error: 'bad_parte' } };
        if (JSON.stringify(parte) !== JSON.stringify(r.parte)) {
          if (r.publicado) return { status: 409, body: { ...this.pub3(r), error: 'parte' } };
          r.parte = parte; r.seed = okSeed(b.seed) ? b.seed : null;
        }
      }
      const e = this.startStage(r, b, now); if (e) return e;
      await this.put(r); // primero se guarda; el envío de avisos no deja el estado a medias
      await this.flushStartSnow(r);
    } else if (act === 'arrancar') {
      if (!run) return { status: 409, body: { ...this.pub3(r), error: 'sin_etapa' } };
      if (run.waiting) { // el crono empieza ahora; las nevadas de durante la etapa se cuentan desde aquí
        run.waiting = false; run.pausedTotal = Math.max(0, at - run.startTs); run.pausedAt = null;
      }
    } else if (act === 'fin-etapa') {
      if (run && run.n === b.n) this.endStage(r, now);
    } else if (act === 'pause' || act === 'resume') {
      if (!run || run.waiting) return { status: 409, body: { ...this.pub3(r), error: 'sin_etapa' } };
      if (act === 'pause' && !run.pausedAt) run.pausedAt = at;
      if (act === 'resume' && run.pausedAt) { run.pausedTotal += Math.max(0, at - run.pausedAt); run.pausedAt = null; }
    }
    r.last = now; await this.put(r); await this.schedule3(r);
    return { status: 200, body: this.pub3(r) };
  }
  async schedule3(r) {
    const cand = [r.last + D7], run = r.run;
    if (run && !run.waiting && !run.pausedAt && run.sent < run.events.length) cand.push(run.startTs + run.pausedTotal + run.events[run.sent].at);
    await this.ctx.storage.setAlarm(Math.max(this.now() + 50, Math.min(...cand)));
  }
  async alarm3(r) {
    const now = this.now();
    if (now >= r.last + D7) return this.wipe();
    const run = r.run, due = [];
    if (run && !run.waiting && !run.pausedAt) while (run.sent < run.events.length && run.events[run.sent].at <= this.elapsed(run, now) + 500) due.push(run.events[run.sent++]);
    if (due.length) r.subs = await this.send(r, due);
    await this.put(r); await this.schedule3(r);
  }
  async wipe() { await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); }
  // Próximo despertador: siguiente evento (si no está en pausa), el final del rally + margen, o la caducidad de 24 h.
  async schedule(r) {
    if (r.v === 3) return this.schedule3(r);
    const exp = r.createdAt + H24, cand = [exp];
    if (!r.pausedAt) {
      if (r.sent < r.events.length) cand.push(r.startTs + r.pausedTotal + r.events[r.sent].at);
      cand.push(r.startTs + r.pausedTotal + r.durationMs + GRACE);
    }
    await this.ctx.storage.setAlarm(Math.min(...cand));
  }
  alarm() { return this.serial(() => this.alarm0()); }
  async alarm0() {
    const r = await this.load(); if (!r) return;
    if (r.v === 3) return this.alarm3(r);
    const now = this.now();
    if (now >= r.createdAt + H24 || (!r.pausedAt && this.elapsed(r, now) >= r.durationMs + GRACE)) return this.wipe(); // borrado automático
    const due = [];
    if (!r.pausedAt) while (r.sent < r.events.length && r.events[r.sent].at <= this.elapsed(r, now) + 500) due.push(r.events[r.sent++]);
    if (due.length) r.subs = await this.send(r, due);
    await this.put(r); await this.schedule(r);
  }
  // Un solo aviso por dispositivo aunque venzan varios eventos a la vez. Devuelve las suscripciones vivas (404/410 = borrar).
  async send(r, due) {
    const vapid = this.vapid || (this.vapid = { key: await importVapid(this.env.VAPID_PUBLIC, this.env.VAPID_PRIVATE), pub: this.env.VAPID_PUBLIC, subject: this.env.VAPID_SUBJECT || 'mailto:eventos@example.invalid' });
    const last = due.at(-1), multi = due.length > 1;
    const payload = JSON.stringify({ code: r.code, ids: due.map(e => e.id), kind: multi ? 'multi' : last.kind,
      title: multi ? due.length + ' eventos: ' + due.map(e => e.text).join(', ') : last.text, at: last.at, etapa: last.etapa });
    const cache = new Map();
    const res = await Promise.all(r.subs.map(async s => {
      try { const resp = await (this.fetchPush || fetch)(await buildPush(s, payload, vapid, cache), { signal: AbortSignal.timeout(8000) }); return [404, 410].includes(resp.status) ? null : s; }
      catch { return s; }
    }));
    return res.filter(Boolean);
  }
}
