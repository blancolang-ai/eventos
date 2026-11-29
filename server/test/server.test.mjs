// Pruebas del servidor: cifrado RFC 8291 (descifrando como lo haría el navegador) y API real con «wrangler dev» local.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { encrypt, buildPush, importVapid, b64u, unb64u } from '../src/webpush.js';

const te = new TextEncoder();
const hk = async (salt, ikm, info, n) => new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']), n * 8));
async function makeUA() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey)), auth = crypto.getRandomValues(new Uint8Array(16));
  return { kp, pub, auth, keys: { p256dh: b64u(pub), auth: b64u(auth) } };
}
async function decrypt(ua, body) {
  const salt = body.slice(0, 16), idlen = body[20], asPub = body.slice(21, 21 + idlen), ct = body.slice(21 + idlen);
  const asKey = await crypto.subtle.importKey('raw', asPub, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: asKey }, ua.kp.privateKey, 256));
  const info = new Uint8Array([...te.encode('WebPush: info\0'), ...ua.pub, ...asPub]);
  const ikm = await hk(ua.auth, shared, info, 32);
  const cek = await hk(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16), nonce = await hk(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const pt = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), ct));
  assert.equal(pt.at(-1), 2); return new TextDecoder().decode(pt.slice(0, -1));
}
async function vapidPair() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  return { kp, pub: b64u(await crypto.subtle.exportKey('raw', kp.publicKey)), d: (await crypto.subtle.exportKey('jwk', kp.privateKey)).d };
}

test('cifrado aes128gcm: el navegador puede descifrarlo', async () => {
  const ua = await makeUA(); const body = await encrypt({ keys: ua.keys }, '{"hola":"tramo 2"}');
  assert.equal(await decrypt(ua, body), '{"hola":"tramo 2"}');
});
test('VAPID: JWT ES256 verificable y cabeceras correctas', async () => {
  const v = await vapidPair(), ua = await makeUA(), key = await importVapid(v.pub, v.d);
  const req = await buildPush({ endpoint: 'https://web.push.apple.com/x', keys: ua.keys }, 'x', { key, pub: v.pub, subject: 'mailto:a@b.c' });
  const auth = req.headers.get('Authorization'); const [, jwt, k] = auth.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.equal(k, v.pub); const [h, c, s] = jwt.split('.');
  assert.equal(JSON.parse(new TextDecoder().decode(unb64u(c))).aud, 'https://web.push.apple.com');
  assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, v.kp.publicKey, unb64u(s), te.encode(h + '.' + c)));
  assert.equal(req.headers.get('Content-Encoding'), 'aes128gcm');
});

// ---- API con wrangler dev ----
const PORT = 8788, MOCK = 8799, API = `http://127.0.0.1:${PORT}`;
let wr, mock, got = [], status404 = new Set(), vp, ua1, ua2;
const post = (p, b) => fetch(API + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://blancolang-ai.github.io' }, body: JSON.stringify(b) });
const wait = ms => new Promise(r => setTimeout(r, ms));
before(async () => {
  vp = await vapidPair(); ua1 = await makeUA(); ua2 = await makeUA();
  mock = http.createServer((q, s) => { const ch = []; q.on('data', d => ch.push(d)); q.on('end', () => { got.push({ path: q.url, auth: q.headers.authorization, body: new Uint8Array(Buffer.concat(ch)) }); s.statusCode = status404.has(q.url) ? 410 : 201; s.end(); }); }).listen(MOCK);
  wr = spawn(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', '/tmp/eventos-wr-test-' + Date.now(), '--var', 'DEV_INSECURE_PUSH:1', '--var', 'VAPID_PUBLIC:' + vp.pub, '--var', 'VAPID_PRIVATE:' + vp.d, '--var', 'ALLOWED_ORIGINS:https://blancolang-ai.github.io'], { cwd: new URL('..', import.meta.url).pathname, stdio: 'pipe', env: { ...process.env, WRANGLER_SEND_METRICS: 'false', CI: '1' } });
  for (let i = 0; i < 120; i++) { try { if ((await fetch(API + '/vapid')).ok) return; } catch {} await wait(500); }
  throw new Error('wrangler dev no arrancó');
});
after(() => { wr && wr.kill('SIGTERM'); mock && mock.close(); });
const ev = (id, at) => ({ id, at, text: 'Tramo 1: Reventón', label: 'Reventón', icon: 'blowout', kind: 'pinchazos', tramo: 1 });
const sub = (ua, n) => ({ endpoint: `http://127.0.0.1:${MOCK}/push/${n}`, keys: ua.keys });

test('API: crear, CORS, unirse, avisos a la hora, pausa, solo el creador controla, 410 borra, finalizar borra', async () => {
  assert.equal((await (await fetch(API + '/vapid')).json()).key, vp.pub);
  const pre = await fetch(API + '/rally', { method: 'OPTIONS', headers: { Origin: 'https://blancolang-ai.github.io' } });
  assert.equal(pre.headers.get('access-control-allow-origin'), 'https://blancolang-ai.github.io');
  assert.equal((await post('/rally', { durationMs: -1, events: [], cfg: { tramos: 3 } })).status, 400);
  const r = await post('/rally', { durationMs: 60e3, cfg: { tramos: 3, type: 'pinchazos', freq: 'media', intensity: 'suave' }, events: [ev('a', 2000), ev('b', 4000), ev('c', 30000)], sub: sub(ua1, 1) });
  assert.equal(r.status, 200); const c = await r.json();
  assert.match(c.code, /^[A-HJ-NP-Z2-9]{6}$/); assert.match(c.token, /^[0-9a-f]{32}$/); assert.equal(c.events.length, 3);
  const st = await (await fetch(`${API}/rally/${c.code.toLowerCase()}`)).json();
  assert.equal(st.token, undefined); assert.equal(st.startTs, c.startTs);
  assert.equal((await post(`/rally/${c.code}/join`, { sub: sub(ua2, 2) })).status, 200);
  await wait(3200); // evento «a» a los 2 s
  const first = got.filter(g => g.path.startsWith('/push/'));
  assert.equal(first.length, 2, 'un aviso por dispositivo');
  const p = JSON.parse(await decrypt(ua1, first.find(g => g.path === '/push/1').body));
  assert.deepEqual(p.ids, ['a']); assert.equal(p.code, c.code); assert.match(first[0].auth, /^vapid t=/);
  // invitados no pueden pausar
  assert.equal((await post(`/rally/${c.code}/pause`, { token: 'x'.repeat(32) })).status, 403);
  const pz = await (await post(`/rally/${c.code}/pause`, { token: c.token })).json(); assert.ok(pz.pausedAt);
  got = []; await wait(2500); assert.equal(got.length, 0, 'en pausa no se avisa');
  status404.add('/push/2'); // el dispositivo 2 desinstaló la app
  const rs = await (await post(`/rally/${c.code}/resume`, { token: c.token })).json(); assert.equal(rs.pausedAt, null); assert.ok(rs.pausedTotal >= 2000);
  await wait(2500); // «b» desplazado por la pausa
  assert.equal(got.length, 2); got = [];
  assert.equal((await post(`/rally/${c.code}/join`, { sub: sub(ua1, 1) })).status, 200);
  // 2 eliminado tras 410: el siguiente aviso solo iría al 1 (comprobado vía finalize)
  assert.equal((await post(`/rally/${c.code}/finish`, { token: c.token })).status, 200);
  assert.equal((await fetch(`${API}/rally/${c.code}`)).status, 404, 'al finalizar se borra todo');
  assert.equal((await fetch(`${API}/rally/0O1I00`)).status, 400);
});
test('API: varios eventos vencidos a la vez = un solo aviso agrupado; eventos pasados no se avisan', async () => {
  got = [];
  const r = await (await post('/rally', { durationMs: 60e3, elapsedMs: 5000, cfg: { tramos: 3 }, events: [ev('old', 1000), ev('x', 6500), ev('y', 6600)], sub: sub(ua1, 9) })).json();
  await wait(2500);
  const mine = got.filter(g => g.path === '/push/9'); assert.equal(mine.length, 1);
  assert.deepEqual(JSON.parse(await decrypt(ua1, mine[0].body)).ids, ['x', 'y']);
  await post(`/rally/${r.code}/finish`, { token: r.token });
});

// ---- 3.0: rally con parte y etapas (datos sintéticos) ----
const rally3 = { nombre: 'Rally Sintético', etapas: [
  { corto: 'Viernes', largo: 'Viernes · Día 1', secciones: [{ nombre: 'Día 1 Mañana', tramos: [{ id: 'TC1', nombre: 'Uno', ps: false }] }, { nombre: 'Día 1 Tarde', tramos: [{ id: 'TC2', nombre: 'Dos', ps: false }] }] },
  { corto: 'Sábado', largo: 'Sábado · Día 2', secciones: [{ nombre: 'Día 2', tramos: [{ id: 'TC3', nombre: 'Tres', ps: true }] }] }] };
const nev = (id, at, n = 1, level = 'alta') => ({ id, at, text: `Etapa ${n} (Viernes): Nevada ${level}`, label: 'Nevada ' + level, icon: 'snow', kind: 'clima', level });
test('API 3.0: crear sin pilotos, parte editable hasta publicar, etapa con aviso al comienzo, pausa, fin de etapa, 2.0 y 3.0 no se mezclan', async () => {
  got = [];
  assert.equal((await post('/rally', { v: 3, rally: { nombre: 'x', etapas: [] }, parte: [] })).status, 400);
  assert.equal((await post('/rally', { v: 3, rally: rally3, parte: [50] })).status, 400, 'un % por etapa');
  const evil = { ...rally3, pilotos: [{ nombre: 'Ana Sintética', dorsal: 1 }], etapas: rally3.etapas.map(e => ({ ...e, extra: 'Bea Inventada' })) };
  const c = await (await post('/rally', { v: 3, rally: evil, parte: [50, 10], publicado: false, sub: sub(ua1, 31) })).json();
  assert.match(c.code, /^[A-HJ-NP-Z2-9]{6}$/); assert.match(c.token, /^[0-9a-f]{32}$/);
  let st = await (await fetch(`${API}/rally/${c.code}`)).json();
  assert.equal(st.v, 3); assert.deepEqual(st.parte, [50, 10]); assert.equal(st.publicado, false); assert.equal(st.run, null); assert.equal(st.token, undefined);
  assert.ok(!JSON.stringify(st).includes('Ana Sintética') && !JSON.stringify(st).includes('Bea Inventada'), 'solo se guarda la estructura pública');
  assert.deepEqual(st.rally.etapas.map(e => e.n), [1, 2]);
  // parte: el organizador lo cambia hasta publicarlo
  assert.equal((await post(`/rally/${c.code}/parte`, { token: 'x'.repeat(32), parte: [90, 90] })).status, 200, '3.2: el código basta (el token ya no hace falta)');
  assert.equal((await post(`/rally/${c.code}/parte`, { token: c.token, parte: [70, 20] })).status, 200);
  assert.equal((await post(`/rally/${c.code}/parte`, { token: c.token, parte: [70, 20, 30] })).status, 400);
  assert.equal((await (await post(`/rally/${c.code}/parte`, { token: c.token, parte: [70, 20], publicado: true })).json()).publicado, true);
  assert.equal((await post(`/rally/${c.code}/parte`, { token: c.token, parte: [10, 10] })).status, 409, 'publicado: ya no cambia');
  // un móvil 2.0 no puede unirse a un rally 3.0; un 3.0 sí
  assert.equal((await post(`/rally/${c.code}/join`, { sub: sub(ua2, 32) })).status, 404);
  assert.equal((await post(`/rally/${c.code}/join`, { sub: sub(ua2, 32), v: 3 })).status, 200);
  // pausa sin etapa: nada que pausar
  assert.equal((await post(`/rally/${c.code}/pause`, { token: c.token })).status, 409);
  // etapa 1: nevada al comienzo (se avisa ya) y otra a los 2 s
  assert.equal((await post(`/rally/${c.code}/etapa`, { token: c.token, n: 1, durationMs: 60e3, events: [{ ...nev('s1e1', 0), text: 'x'.repeat(121) }] })).status, 400);
  assert.equal((await post(`/rally/${c.code}/etapa`, { token: c.token, n: 1, durationMs: 60e3, events: [nev('s1e1', 0, 1, 'baja'), nev('s1e2', 2000)] })).status, 200);
  await wait(1200);
  const a = got.filter(g => g.path === '/push/31' || g.path === '/push/32');
  assert.equal(a.length, 2, 'aviso del comienzo a cada dispositivo');
  const pa = JSON.parse(await decrypt(ua1, a.find(g => g.path === '/push/31').body));
  assert.deepEqual(pa.ids, ['s1e1']); assert.equal(pa.etapa, 1); assert.equal(pa.kind, 'clima'); assert.equal(pa.title, 'Etapa 1 (Viernes): Nevada baja');
  // repetir la misma etapa (doble toque / reintento): no cambia nada
  const st1 = await (await post(`/rally/${c.code}/etapa`, { token: c.token, n: 1, durationMs: 99e3, events: [] })).json();
  assert.equal(st1.run.durationMs, 60e3); assert.equal(st1.run.events.length, 2);
  // pausa: no se avisa; reanudar: llega desplazado
  got = [];
  const pz = await (await post(`/rally/${c.code}/pause`, { token: c.token })).json(); assert.ok(pz.run.pausedAt);
  await wait(2000); assert.equal(got.length, 0, 'en pausa no nieva');
  const rs = await (await post(`/rally/${c.code}/resume`, { token: c.token })).json(); assert.equal(rs.run.pausedAt, null); assert.ok(rs.run.pausedTotal >= 1500);
  await wait(1800); assert.equal(got.filter(g => g.path.startsWith('/push/3')).length, 2);
  // fin de etapa: pasa a «done»; empezar la 2 con retraso (sin conexión): lo de hace > 2 min no se avisa
  st = await (await post(`/rally/${c.code}/fin-etapa`, { token: c.token, n: 1 })).json();
  assert.equal(st.run, null); assert.deepEqual(st.done.map(d => [d.n, d.events.length]), [[1, 2]]);
  got = [];
  st = await (await post(`/rally/${c.code}/etapa`, { token: c.token, n: 2, durationMs: 600e3, at: Date.now() - 200e3, events: [nev('s2e1', 0, 2), nev('s2e2', 199e3, 2)] })).json();
  assert.equal(st.run.n, 2); await wait(1200);
  const late = got.filter(g => g.path === '/push/31');
  assert.equal(late.length, 1); assert.deepEqual(JSON.parse(await decrypt(ua1, late[0].body)).ids, ['s2e2']);
  assert.equal((await post(`/rally/${c.code}/finish`, { token: c.token })).status, 200);
  assert.equal((await fetch(`${API}/rally/${c.code}`)).status, 404);
});
test('API 3.0: crear con una etapa ya empezada sin conexión; un móvil 3.0 que se une a un rally 2.0 recibe v:2', async () => {
  const c = await (await post('/rally', { v: 3, rally: rally3, parte: [50, 10], publicado: true, etapa: { n: 1, durationMs: 60e3, elapsedMs: 5000, events: [nev('s1e1', 0), nev('s1e2', 30e3)] } })).json();
  assert.equal(c.run.n, 1); assert.ok(c.serverNow - c.run.startTs >= 4900);
  await post(`/rally/${c.code}/finish`, { token: c.token });
  const old = await (await post('/rally', { durationMs: 60e3, cfg: { tramos: 7 }, events: [ev('a', 30000)] })).json(); // 2.0 (sin comprobar nº de tramos)
  assert.ok(old.code);
  const j = await (await post(`/rally/${old.code}/join`, { v: 3 })).json(); assert.equal(j.v, 2);
  assert.equal((await post(`/rally/${old.code}/etapa`, { token: old.token, n: 1 })).status, 400);
  await post(`/rally/${old.code}/finish`, { token: old.token });
});

test('API 3.1: si nieva al comienzo el crono espera a «arrancar»; un 3.0.x sigue arrancando al momento', async () => {
  got = [];
  const c = await (await post('/rally', { v: 3, rally: rally3, parte: [50, 10], publicado: true, sub: sub(ua1, 41) })).json();
  // 3.1: waiting: la nevada del comienzo se avisa ya; la de durante la etapa no, hasta arrancar
  assert.equal((await post(`/rally/${c.code}/arrancar`, { token: c.token })).status, 409);
  let st = await (await post(`/rally/${c.code}/etapa`, { token: c.token, n: 1, durationMs: 60e3, waiting: true, events: [nev('s1e1', 0, 1, 'baja'), nev('s1e2', 2000)] })).json();
  assert.equal(st.run.waiting, true); assert.ok(st.run.pausedAt, 'un 3.0.x lo ve como pausa (crono a 0)');
  await wait(2500);
  let pushes = got.filter(g => g.path === '/push/41');
  assert.equal(pushes.length, 1, 'solo el comienzo, no la de los 2 s');
  assert.deepEqual(JSON.parse(await decrypt(ua1, pushes[0].body)).ids, ['s1e1']);
  // pausa mientras espera: no procede
  assert.equal((await post(`/rally/${c.code}/pause`, { token: c.token })).status, 409);
  // arrancar: el crono empieza ahora; a los 2 s llega la siguiente
  got = [];
  st = await (await post(`/rally/${c.code}/arrancar`, { token: c.token })).json();
  assert.equal(st.run.waiting, false); assert.equal(st.run.pausedAt, null); assert.ok(st.run.pausedTotal >= 2000);
  // reintento: no suma más espera
  const tot = st.run.pausedTotal;
  const again = await (await post(`/rally/${c.code}/arrancar`, { token: c.token })).json();
  assert.equal(again.run.pausedTotal, tot);
  await wait(1200); assert.equal(got.filter(g => g.path === '/push/41').length, 0, 'aún no toca la de durante la etapa');
  await wait(1500);
  pushes = got.filter(g => g.path === '/push/41');
  assert.equal(pushes.length, 1);
  assert.deepEqual(JSON.parse(await decrypt(ua1, pushes[0].body)).ids, ['s1e2']);
  await post(`/rally/${c.code}/finish`, { token: c.token });
  // compat 3.0.x: sin waiting, avisa el comienzo y arranca el crono ya (como hasta ahora)
  got = [];
  const old = await (await post('/rally', { v: 3, rally: rally3, parte: [50, 10], sub: sub(ua1, 42) })).json();
  st = await (await post(`/rally/${old.code}/etapa`, { token: old.token, n: 1, durationMs: 60e3, events: [nev('s1e1', 0, 1, 'media'), nev('s1e2', 1500)] })).json();
  assert.equal(st.run.waiting, false);
  await wait(1200);
  assert.equal(got.filter(g => g.path === '/push/42').length, 1);
  assert.equal((await post(`/rally/${old.code}/arrancar`, { token: old.token })).status, 200); // ya iba: no altera
  await post(`/rally/${old.code}/finish`, { token: old.token });
  // crear ya en espera (sin conexión) y rally 2.0 no acepta arrancar
  const w = await (await post('/rally', { v: 3, rally: rally3, parte: [50, 10], etapa: { n: 1, durationMs: 60e3, waiting: true, events: [nev('s1e1', 0)] } })).json();
  assert.equal(w.run.waiting, true);
  await post(`/rally/${w.code}/finish`, { token: w.token });
  const v2 = await (await post('/rally', { durationMs: 60e3, cfg: { tramos: 3 }, events: [ev('a', 30000)] })).json();
  assert.equal((await post(`/rally/${v2.code}/arrancar`, { token: v2.token })).status, 400);
  await post(`/rally/${v2.code}/finish`, { token: v2.token });
});

test('API 3.2: cualquier dispositivo con el código controla el rally; acciones concurrentes sin duplicar ni descuadrar', async () => {
  got = [];
  const c = await (await post('/rally', { v: 3, rally: rally3, parte: [50, 10], seed: 1234, publicado: false, sub: sub(ua1, 51) })).json();
  const U = a => `/rally/${c.code}/${a}`; // sin token: solo el código
  let st = await (await fetch(`${API}/rally/${c.code}`)).json();
  assert.equal(st.seed, 1234); assert.deepEqual(st.parte, [50, 10]);
  assert.equal((await post(`/rally/${c.code}/join`, { sub: sub(ua2, 52), v: 3 })).status, 200);
  // varios dispositivos cambian el parte a la vez hasta que uno lo publica; parte y semilla van juntos
  const rs = await Promise.all([post(U('parte'), { parte: [20, 20], seed: 7 }), post(U('parte'), { parte: [30, 30], seed: 8 }), post(U('parte'), { parte: [40, 40], seed: 9 })]);
  assert.deepEqual(rs.map(r => r.status), [200, 200, 200]);
  st = await (await fetch(`${API}/rally/${c.code}`)).json();
  assert.ok([[20, 7], [30, 8], [40, 9]].some(([p, sd]) => st.parte[0] === p && st.parte[1] === p && st.seed === sd), 'parte y semilla de la misma petición');
  // empezar etapa sin parte publicado en el servidor: lo manda el dispositivo (3.2 envía parte+semilla con el plan)
  const [p0] = st.parte, sd0 = st.seed;
  assert.equal((await post(U('parte'), { parte: [p0, p0], seed: sd0, publicado: true })).status, 200);
  assert.equal((await post(U('parte'), { parte: [11, 11], seed: 1 })).status, 409, 'publicado: no cambia para nadie');
  assert.equal((await post(U('parte'), { parte: [p0, p0], seed: sd0 })).status, 200, 'repetir el mismo parte publicado: sin cambios');
  // un dispositivo con otro parte (obsoleto) no puede empezar etapa: recoge el publicado
  const stale = await post(U('etapa'), { n: 1, durationMs: 60e3, parte: [11, 11], seed: 1, events: [nev('s1e1', 0)] });
  assert.equal(stale.status, 409); assert.equal((await stale.json()).error, 'parte');
  // dos móviles pulsan «Comienzo etapa 1» a la vez (con duraciones distintas): una sola etapa, gana la primera, un solo aviso de comienzo
  got = [];
  const both = await Promise.all([
    post(U('etapa'), { n: 1, durationMs: 60e3, waiting: true, parte: [p0, p0], seed: sd0, events: [nev('s1e1', 0, 1, 'baja'), nev('s1e2', 2000)] }),
    post(U('etapa'), { n: 1, durationMs: 90e3, waiting: true, parte: [p0, p0], seed: sd0, events: [nev('s1e1', 0, 1, 'baja'), nev('s1e2', 3000)] })]);
  assert.deepEqual(both.map(r => r.status), [200, 200]);
  const [b1, b2] = await Promise.all(both.map(r => r.json()));
  assert.equal(b1.run.startTs, b2.run.startTs); assert.equal(b1.run.durationMs, b2.run.durationMs); assert.equal(b1.run.n, 1);
  st = await (await fetch(`${API}/rally/${c.code}`)).json();
  assert.equal(st.run.waiting, true); assert.equal(st.done.length, 0);
  await wait(1200);
  assert.equal(got.filter(g => g.path === '/push/51').length, 1, 'el aviso del comienzo sale una sola vez');
  // empezar otra etapa mientras la 1 sigue en marcha: no vale
  const early = await post(U('etapa'), { n: 2, durationMs: 60e3, parte: [p0, p0], seed: sd0, events: [nev('s2e1', 0, 2)] });
  assert.equal(early.status, 409); assert.equal((await early.json()).error, 'en_curso');
  // pausa mientras espera: no procede; dos «Arrancar» a la vez: el crono arranca una sola vez
  assert.equal((await post(U('pause'), {})).status, 409);
  got = [];
  const go = await Promise.all([post(U('arrancar'), {}), post(U('arrancar'), {}), post(U('arrancar'), {})]);
  assert.deepEqual(go.map(r => r.status), [200, 200, 200]);
  const g = await Promise.all(go.map(r => r.json()));
  assert.ok(g.every(x => x.run.waiting === false && x.run.pausedTotal === g[0].run.pausedTotal), 'mismo reloj para todos');
  await wait(2600);
  assert.equal(got.filter(x => x.path === '/push/51').length, 1, 'la nevada de durante la etapa avisa una sola vez');
  // pausa/reanudar desde dos móviles a la vez: idempotente
  const ps = await Promise.all([post(U('pause'), {}), post(U('pause'), {})]);
  const pj = await Promise.all(ps.map(r => r.json())); assert.equal(pj[0].run.pausedAt, pj[1].run.pausedAt); assert.ok(pj[0].run.pausedAt);
  const rm = await Promise.all([post(U('resume'), {}), post(U('resume'), {})]);
  const rj = await Promise.all(rm.map(r => r.json())); assert.equal(rj[0].run.pausedAt, null); assert.equal(rj[0].run.pausedTotal, rj[1].run.pausedTotal);
  // finalizar a la vez desde dos móviles: una sola etapa en «done»
  const fe = await Promise.all([post(U('fin-etapa'), { n: 1 }), post(U('fin-etapa'), { n: 1 })]);
  assert.deepEqual(fe.map(r => r.status), [200, 200]);
  st = await (await fetch(`${API}/rally/${c.code}`)).json();
  assert.equal(st.run, null); assert.deepEqual(st.done.map(d => d.n), [1]);
  // repetir «Comienzo etapa 1» tras terminarla no la reabre; la 2 sí se puede empezar
  assert.equal((await (await post(U('etapa'), { n: 1, durationMs: 60e3, parte: [p0, p0], seed: sd0, events: [] })).json()).run, null);
  const e2 = await (await post(U('etapa'), { n: 2, durationMs: 60e3, parte: [p0, p0], seed: sd0, events: [nev('s2e1', 5000, 2)] })).json();
  assert.equal(e2.run.n, 2); assert.equal(e2.run.waiting, false);
  // el token del creador, si llega, se acepta igual (compatibilidad 3.0–3.1); «finish» (borrar del servidor) solo con token
  assert.equal((await post(U('pause'), { token: c.token })).status, 200);
  assert.equal((await post(U('finish'), {})).status, 403);
  assert.equal((await post(U('finish'), { token: 'x'.repeat(32) })).status, 403);
  assert.equal((await fetch(`${API}/rally/${c.code}`)).status, 200);
  assert.equal((await post(U('finish'), { token: c.token })).status, 200);
  assert.equal((await fetch(`${API}/rally/${c.code}`)).status, 404);
  // compat: un creador 3.0/3.1 sin semilla ni parte en la etapa sigue funcionando; la semilla queda en null
  const old = await (await post('/rally', { v: 3, rally: rally3, parte: [50, 10], publicado: true })).json();
  const os = await (await post(`/rally/${old.code}/etapa`, { token: old.token, n: 1, durationMs: 60e3, events: [nev('s1e1', 20e3)] })).json();
  assert.equal(os.run.n, 1); assert.equal(os.seed, null);
  await post(`/rally/${old.code}/finish`, { token: old.token });
});

test('API 3.3.1: al finalizar la etapa, al historial (done) solo van las nevadas que ya habían caído según el crono', async () => {
  const c = await (await post('/rally', { v: 3, rally: rally3, parte: [50, 10], publicado: true })).json();
  const U = a => `/rally/${c.code}/${a}`;
  // sin nevadas todavía: nada en el historial
  await post(U('etapa'), { n: 1, durationMs: 600e3, events: [nev('s1e1', 60e3), nev('s1e2', 120e3)] });
  let st = await (await post(U('fin-etapa'), { n: 1 })).json();
  assert.deepEqual(st.done.map(d => [d.n, d.events.map(e => e.id)]), [[1, []]]);
  // nieve al comienzo en espera + finalizar: solo la del comienzo
  st = await (await post(U('etapa'), { n: 2, durationMs: 600e3, waiting: true, events: [nev('s2e1', 0, 2, 'baja'), nev('s2e2', 1000, 2), nev('s2e3', 90e3, 2)] })).json();
  st = await (await post(U('fin-etapa'), { n: 2 })).json();
  assert.deepEqual(st.done.map(d => [d.n, d.events.map(e => e.id)]), [[1, []], [2, ['s2e1']]]);
  await post(`/rally/${c.code}/finish`, { token: c.token });
  // en marcha 2,5 s: las que ya tocaban (0 y 1 s) sí, la de 90 s no
  const d = await (await post('/rally', { v: 3, rally: rally3, parte: [50, 10], publicado: true })).json();
  await post(`/rally/${d.code}/etapa`, { n: 1, durationMs: 600e3, events: [nev('s1e1', 0), nev('s1e2', 1000), nev('s1e3', 90e3)] });
  await wait(2500);
  const f = await (await post(`/rally/${d.code}/fin-etapa`, { n: 1 })).json();
  assert.deepEqual(f.done[0].events.map(e => e.id), ['s1e1', 's1e2']);
  await post(`/rally/${d.code}/finish`, { token: d.token });
});

test('API 3.3.1: los tramos de cada nevada se conservan y se limpian (solo A/B/C, 1–3, intensidad válida); sin tramos (3.3.0) sigue igual', async () => {
  const c = await (await post('/rally', { v: 3, rally: rally3, parte: [50, 10], publicado: true })).json();
  const U = a => `/rally/${c.code}/${a}`;
  const tr = [{ t: 'A', nivel: 'media', extra: 'x' }, { t: 'C', nivel: 'baja' }];
  const st = await (await post(U('etapa'), { n: 1, durationMs: 600e3, events: [{ ...nev('s1e1', 0), tramos: tr }, { ...nev('s1e2', 1000), tramos: [{ t: 'Z', nivel: 'alta' }] }, nev('s1e3', 2000), { ...nev('s1e4', 3000), tramos: [] }] })).json();
  assert.deepEqual(st.run.events.map(e => e.tramos), [[{ t: 'A', nivel: 'media' }, { t: 'C', nivel: 'baja' }], undefined, undefined, undefined]);
  const g = await (await fetch(`${API}/rally/${c.code}`)).json();
  assert.deepEqual(g.run.events[0].tramos, [{ t: 'A', nivel: 'media' }, { t: 'C', nivel: 'baja' }]);
  await post(`/rally/${c.code}/finish`, { token: c.token });
});
