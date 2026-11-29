// 3.0.0: varios móviles (código de rally) y avisos push contra el servidor local (wrangler dev). Datos sintéticos.
const { test, expect } = require('@playwright/test');
const { prep, loadRally, startStage, SEEDS, M } = require('./fixtures/ui.js');
const API = `http://127.0.0.1:${+process.env.EVENTOS_API_PORT || 8795}`;
test.skip(!!process.env.EVENTOS_URL, 'necesita el servidor local');
const codeRe = /^[A-HJ-NP-Z2-9]{3}-[A-HJ-NP-Z2-9]{3}$/;
async function host(page, seed = SEEDS.inicio2) {
  await prep(page, { seed, api: API, poll: 1000 }); await page.goto('/');
  await loadRally(page);
  await expect(page.locator('#codeVal')).toHaveText(codeRe, { timeout: 15000 });
  return (await page.locator('#codeVal').textContent()).replace('-', '');
}
async function guest(browser, ti, code) {
  const ctx = await browser.newContext(ti.project.use); const g = await ctx.newPage(); g.on('dialog', d => d.accept()); await prep(g, { api: API, poll: 1000 });
  await g.goto('/'); await g.click('#joinBtn');
  await expect(g.locator('#join .sethead button[aria-label="Cerrar"]')).toBeVisible();
  await g.fill('#joinCode', code.toLowerCase()); await expect(g.locator('#joinCode')).toHaveValue(code.slice(0, 3) + '-' + code.slice(3));
  await g.click('#joinGo'); await expect(g.locator('#race')).toBeVisible();
  return { ctx, g };
}
const secs = async p => { const [h, m, s] = (await p.locator('#remaining').textContent()).split(':').map(Number); return h * 3600 + m * 60 + s; };

test('crear: código; al servidor solo va la estructura pública y el parte (sin pilotos); el token solo en este móvil', async ({ page, request }) => {
  const code = await host(page);
  const st = await (await request.get(`${API}/rally/${code}`)).json(), R = await page.evaluate(() => window.Eventos.state);
  expect(st.v).toBe(3); expect(st.parte).toEqual(R.parte); expect(st.publicado).toBe(false); expect(st.run).toBeNull();
  expect(st.rally.nombre).toBe('Rally'); expect(st.rally.etapas.map(e => e.corto)).toEqual(['Viernes', 'Sábado', 'Domingo']);
  const raw = JSON.stringify(st);
  for (const s of ['Ana Sintética', 'Bea Inventada', 'Ciro Ficticio', 'Coche X', 'dorsal', 'token']) expect(raw).not.toContain(s);
  expect(st.seed).toBe(R.seed); // 3.2: la semilla viaja con el parte para que todos calculen el mismo plan
  expect(await page.evaluate(() => localStorage.getItem('eventos.rally.v3'))).toContain('"token"');
  // 3.2: el código basta para controlar el rally (el token es opcional)
  expect((await request.post(`${API}/rally/${code}/parte`, { data: { parte: [10, 10, 10] } })).status()).toBe(200);
  page.on('dialog', d => d.accept()); const token = await page.evaluate(() => window.Eventos.state.sync.token); await page.click('#newBtn');
  await expect(page.locator('#setup')).toBeVisible();
  expect((await request.get(`${API}/rally/${code}`)).status()).toBe(200); // «Nuevo rally» solo afecta a este dispositivo
  await request.post(`${API}/rally/${code}/finish`, { data: { token } });
});

test('varios móviles: los dos tienen el control completo (parte, etapa, arrancar, pausa, fin) y se sincronizan; Nuevo rally es local', async ({ page, browser, request }, ti) => {
  const code = await host(page); page.on('dialog', d => d.accept());
  const { ctx, g } = await guest(browser, ti, code);
  await expect(g.locator('#codeBox')).toBeVisible();
  for (const s of ['#rerollBtn', '#publishBtn', '#shareBtn']) await expect(g.locator(s)).toBeVisible();
  await expect(g.locator('#nextBtn')).toBeDisabled(); await expect(g.locator('#startNeedPub')).toBeVisible();
  await expect(g.locator('#newBtn')).toHaveText('Nuevo rally');
  const parte = async p => (await p.locator('#parte li b').allTextContents()).join('|');
  expect(await parte(g)).toBe(await parte(page));
  // el invitado cambia el parte → el organizador lo ve; luego al revés
  const p0 = await parte(g); let p1 = p0;
  for (let i = 0; i < 8 && p1 === p0; i++) { await g.click('#rerollBtn'); p1 = await parte(g); }
  expect(p1).not.toBe(p0);
  await expect.poll(() => parte(page), { timeout: 8000 }).toBe(p1);
  let p2 = p1; for (let i = 0; i < 8 && p2 === p1; i++) { await page.click('#rerollBtn'); p2 = await parte(page); }
  await expect.poll(() => parte(g), { timeout: 8000 }).toBe(p2);
  expect(await g.evaluate(() => window.Eventos.state.seed)).toBe(await page.evaluate(() => window.Eventos.state.seed)); // misma semilla = mismo plan
  // el invitado lo publica → publicado para todos (queda fijo)
  await g.click('#publishBtn');
  await expect(page.locator('#parteTag')).toHaveText('Publicado', { timeout: 8000 });
  for (const p of [page, g]) { await expect(p.locator('#rerollBtn')).toBeHidden(); await expect(p.locator('#publishBtn')).toBeHidden(); await expect(p.locator('#nextBtn')).toBeEnabled({ timeout: 8000 }); }
  // el INVITADO empieza la etapa: el organizador ve el mismo resultado (si nieva al comienzo, el crono espera a «Arrancar»)
  await startStage(g, { h: 0, m: 2, go: false });
  const R0 = await g.evaluate(() => window.Eventos.state), plan = R0.run.plan;
  await expect.poll(() => page.evaluate(() => !!window.Eventos.state.run), { timeout: 8000 }).toBe(true);
  for (const s of ['#pauseBtn', '#endStageBtn']) await expect(page.locator(s)).toBeVisible();
  if (R0.run.waiting) {
    await expect(page.locator('#current .ctext .tl').first()).toBeVisible({ timeout: 8000 });
    await expect(page.locator('#elapsed')).toHaveText('00:00:00');
    await expect(page.locator('#goBtn')).toBeVisible(); await expect(g.locator('#goBtn')).toBeVisible();
    await page.click('#goBtn'); // arranca el ORGANIZADOR, aunque empezara el invitado
    await expect.poll(async () => g.evaluate(() => !!(window.Eventos.state.run && !window.Eventos.state.run.waiting)), { timeout: 8000 }).toBe(true);
  }
  await expect.poll(async () => page.evaluate(() => !!(window.Eventos.state.run && !window.Eventos.state.run.waiting)), { timeout: 8000 }).toBe(true);
  const st = await (await request.get(`${API}/rally/${code}`)).json();
  expect(st.run.events.map(e => [e.id, e.at, e.text])).toEqual(plan.map(e => [e.id, e.at, e.text]));
  await expect.poll(async () => Math.abs(await secs(g) - await secs(page)), { timeout: 8000 }).toBeLessThanOrEqual(2);
  expect(await page.evaluate(() => window.Eventos.state.run.plan.map(e => [e.id, e.at]))).toEqual(plan.map(e => [e.id, e.at]));
  // pausa del invitado → el organizador la ve; reanuda el organizador
  await g.click('#pauseBtn');
  await expect(page.locator('#pausedTag')).toBeVisible({ timeout: 5000 });
  const a = await secs(page); await page.waitForTimeout(2200); expect(await secs(page)).toBe(a);
  await page.click('#pauseBtn');
  await expect(g.locator('#pausedTag')).toBeHidden({ timeout: 5000 });
  // finalizar etapa desde el organizador → el invitado lo ve
  await page.click('#endStageBtn');
  await expect(g.locator('#parte li').first()).toContainText('terminada', { timeout: 5000 });
  await expect(g.locator('#nextBtn')).toBeVisible();
  // «Nuevo rally» del invitado solo lo quita de ese dispositivo; el organizador sigue y el rally sigue en el servidor
  await g.click('#newBtn'); await expect(g.locator('#setup')).toBeVisible();
  expect((await request.get(`${API}/rally/${code}`)).status()).toBe(200);
  await expect(page.locator('#race')).toBeVisible();
  await page.waitForTimeout(1500); await expect(page.locator('#race')).toBeVisible(); await expect(page.locator('#syncNote')).toBeHidden();
  await ctx.close();
  const token = await page.evaluate(() => window.Eventos.state.sync.token);
  await page.click('#newBtn'); await expect(page.locator('#setup')).toBeVisible();
  await request.post(`${API}/rally/${code}/finish`, { data: { token } });
});

test('unirse trae el rally completo (estructura, parte, semilla, etapa en curso) y lo guarda en el dispositivo', async ({ page, browser, request }, ti) => {
  const code = await host(page, SEEDS.seco);
  await startStage(page, { h: 0, m: 30 });
  await expect.poll(async () => (await (await request.get(`${API}/rally/${code}`)).json()).run?.n, { timeout: 10000 }).toBe(1);
  const H = await page.evaluate(() => window.Eventos.state);
  const { ctx, g } = await guest(browser, ti, code);
  const G = await g.evaluate(() => window.Eventos.state);
  expect(G.rally.nombre).toBe('Rally');
  expect(G.rally.etapas.map(e => [e.corto, e.largo, e.secciones.map(s => s.tramos.map(t => t.id))])).toEqual(H.rally.etapas.map(e => [e.corto, e.largo, e.secciones.map(s => s.tramos.map(t => t.id))]));
  expect(G.parte).toEqual(H.parte); expect(G.seed).toBe(H.seed); expect(G.publicado).toBe(true);
  expect(G.run.n).toBe(1); expect(G.run.plan.map(e => [e.id, e.at])).toEqual(H.run.plan.map(e => [e.id, e.at]));
  await expect(g.locator('#rallyName')).toHaveText('Rally');
  await expect(g.locator('#parte li')).toHaveCount(3);
  // persistido: al recargar sigue ahí con todo, sin volver a unirse
  const stored = await g.evaluate(() => JSON.parse(localStorage.getItem('eventos.rally.v3')));
  expect(stored.rally.etapas.length).toBe(3); expect(stored.sync.code).toBe(code); expect(stored.seed).toBe(H.seed);
  await g.reload(); await expect(g.locator('#race')).toBeVisible(); await expect(g.locator('#rallyName')).toHaveText('Rally');
  expect((await g.evaluate(() => window.Eventos.state)).run.n).toBe(1);
  for (const s of ['#pauseBtn', '#endStageBtn']) await expect(g.locator(s)).toBeVisible();
  await ctx.close();
  const token = H.sync.token; await request.post(`${API}/rally/${code}/finish`, { data: { token } });
});

test('dos móviles pulsan a la vez «Comienzo etapa» y «Arrancar»: una sola etapa, mismo reloj, mismo plan, sin descuadre', async ({ page, browser, request }, ti) => {
  const code = await host(page, SEEDS.inicio2); page.on('dialog', d => d.accept());
  const { ctx, g } = await guest(browser, ti, code);
  await page.click('#publishBtn'); await expect(g.locator('#parteTag')).toHaveText('Publicado', { timeout: 8000 });
  for (const [p, m] of [[page, 3], [g, 5]]) { await expect(p.locator('#nextBtn')).toBeEnabled({ timeout: 8000 }); await p.click('#nextBtn'); await p.fill('#hours', '0'); await p.fill('#minutes', String(m)); }
  await Promise.all([page.click('#startGo'), g.click('#startGo')]); // los dos a la vez, con duraciones distintas
  await expect(page.locator('#stage')).toBeVisible(); await expect(g.locator('#stage')).toBeVisible();
  const dur = p => p.evaluate(() => [window.Eventos.state.run.n, window.Eventos.state.run.durationMs, window.Eventos.state.run.startTs]);
  await expect.poll(async () => { const [a, b] = [await dur(page), await dur(g)]; return a[0] === b[0] && a[1] === b[1] && Math.abs(a[2] - b[2]) < 1500; }, { timeout: 10000 }).toBe(true); // (el reloj de cada móvil se calcula con su propio desfase: unos ms)
  let st = await (await request.get(`${API}/rally/${code}`)).json();
  expect(st.run.n).toBe(1); expect(st.done).toHaveLength(0); expect([180000, 300000]).toContain(st.run.durationMs); expect(st.run.waiting).toBe(true);
  expect((await dur(page))[1]).toBe(st.run.durationMs);
  for (const p of [page, g]) expect(await p.evaluate(() => window.Eventos.state.run.plan.map(e => e.at))).toEqual(st.run.events.map(e => e.at));
  await Promise.all([page.click('#goBtn'), g.click('#goBtn')]);
  await expect.poll(async () => (await (await request.get(`${API}/rally/${code}`)).json()).run.waiting, { timeout: 8000 }).toBe(false);
  await expect.poll(async () => Math.abs(await secs(g) - await secs(page)), { timeout: 10000 }).toBeLessThanOrEqual(2);
  st = await (await request.get(`${API}/rally/${code}`)).json();
  expect(st.run.pausedAt).toBeNull();
  const tot = st.run.pausedTotal; await page.waitForTimeout(2500);
  expect((await (await request.get(`${API}/rally/${code}`)).json()).run.pausedTotal).toBe(tot);
  await ctx.close();
  const token = await page.evaluate(() => window.Eventos.state.sync.token); await request.post(`${API}/rally/${code}/finish`, { data: { token } });
});

test('sonidos en el dispositivo unido: timbre al comienzo (nieve o no) y alarma solo en las nevadas de durante la etapa', async ({ page, browser, request }, ti) => {
  const code = await host(page, SEEDS.inicio2);
  const { ctx, g } = await guest(browser, ti, code);
  await g.evaluate(() => window.Eventos.clearSounds());
  await startStage(page, { h: 0, m: 2, go: false });
  await expect.poll(() => g.evaluate(() => !!window.Eventos.state.run), { timeout: 8000 }).toBe(true);
  expect(await g.evaluate(() => window.Eventos.sounds)).toEqual(['chime']); // empieza otro móvil, con nieve al comienzo: timbre, no alarma
  await g.click('#goBtn'); // arranca el invitado
  await expect.poll(() => g.evaluate(() => window.Eventos.sounds), { timeout: 40000 }).toEqual(['chime', 'alarm']); // primera de durante la etapa
  await ctx.close();
  const token = await page.evaluate(() => window.Eventos.state.sync.token); await request.post(`${API}/rally/${code}/finish`, { data: { token } });
});

test('sonidos en el dispositivo unido sin nieve al comienzo: solo el timbre', async ({ page, browser, request }, ti) => {
  const code = await host(page, SEEDS.seco);
  const { ctx, g } = await guest(browser, ti, code);
  await g.evaluate(() => window.Eventos.clearSounds());
  await startStage(page, { h: 0, m: 2 });
  await expect.poll(() => g.evaluate(() => !!window.Eventos.state.run), { timeout: 8000 }).toBe(true);
  expect(await g.evaluate(() => window.Eventos.sounds)).toEqual(['chime']);
  await ctx.close();
  const token = await page.evaluate(() => window.Eventos.state.sync.token); await request.post(`${API}/rally/${code}/finish`, { data: { token } });
});

test('nieve al comienzo: el dispositivo unido ve el crono parado, tiene «Arrancar» y arranca a la vez que el organizador', async ({ page, browser }, ti) => {
  const code = await host(page, SEEDS.inicio2);
  const { ctx, g } = await guest(browser, ti, code);
  await startStage(page, { h: 0, m: 3, go: false });
  await expect(page.locator('#current .ctext .tl').first()).toBeVisible();
  await expect(page.locator('#elapsed')).toHaveText('00:00:00');
  await expect(g.locator('#current .ctext .tl').first()).toBeVisible({ timeout: 8000 });
  await expect(g.locator('#elapsed')).toHaveText('00:00:00');
  await expect(g.locator('#goBtn')).toBeVisible();
  await g.waitForTimeout(1500);
  await expect(g.locator('#elapsed')).toHaveText('00:00:00');
  await g.click('#goBtn'); // arranca el dispositivo unido
  await expect.poll(async () => page.evaluate(() => window.Eventos.state.run && !window.Eventos.state.run.waiting), { timeout: 8000 }).toBeTruthy();
  await expect.poll(async () => Math.abs(await secs(g) - await secs(page)), { timeout: 8000 }).toBeLessThanOrEqual(2);
  await ctx.close();
});

test('REGRESIÓN 3.3.1: al finalizar la etapa el historial solo muestra las nevadas que ya habían caído (no las futuras del plan), sin duplicados, en todos los móviles', async ({ page, browser, request }, ti) => {
  const code = await host(page, SEEDS.secoLuego);
  const { ctx, g } = await guest(browser, ti, code);
  await startStage(page, { h: 1, m: 0 });                       // no nieva al comienzo; la 1.ª nevada cae pasados ≥ 2 min
  const plan = await page.evaluate(() => window.Eventos.state.run.plan);
  expect(plan.length).toBeGreaterThan(0); expect(plan[0].at).toBeGreaterThan(60e3);
  await expect.poll(() => g.evaluate(() => !!window.Eventos.state.run), { timeout: 8000 }).toBe(true);
  await expect(page.locator('#history li.empty')).toBeVisible();
  page.once('dialog', d => d.accept()); await page.click('#endStageBtn');   // finalizar antes de que caiga ninguna
  await expect(page.locator('#parte li').first()).toContainText('terminada');
  await expect(g.locator('#parte li').first()).toContainText('terminada', { timeout: 8000 });
  for (const p of [page, g]) {
    await expect(p.locator('#history li.empty')).toBeVisible(); await expect(p.locator('#history li')).toHaveCount(1);
    expect(await p.evaluate(() => window.Eventos.state.done.flatMap(d => d.events).length + (window.Eventos.state.run ? window.Eventos.state.run.events.length : 0))).toBe(0);
  }
  const st = await (await request.get(`${API}/rally/${code}`)).json();
  expect(st.done).toHaveLength(1); expect(st.done[0].events).toHaveLength(0); // el servidor tampoco guarda las que no llegaron a caer
  // refrescar el estado desde el servidor (otro sondeo) sigue sin inventar nevadas
  await page.waitForTimeout(2500); await expect(page.locator('#history li.empty')).toBeVisible(); await expect(g.locator('#history li.empty')).toBeVisible();
  await ctx.close();
  const token = await page.evaluate(() => window.Eventos.state.sync.token); await request.post(`${API}/rally/${code}/finish`, { data: { token } });
});

test('REGRESIÓN 3.3.1: nieve al comienzo + finalizar enseguida: solo la del comienzo en el historial, una sola vez, en todos los móviles', async ({ page, browser, request }, ti) => {
  const code = await host(page, SEEDS.inicio2);
  const { ctx, g } = await guest(browser, ti, code);
  await startStage(page, { h: 0, m: 30 });
  await expect(page.locator('#history li')).toHaveCount(1);
  page.once('dialog', d => d.accept()); await page.click('#endStageBtn');
  await expect(g.locator('#parte li').first()).toContainText('terminada', { timeout: 8000 });
  for (const p of [page, g]) { await expect(p.locator('#history li')).toHaveCount(1); await expect(p.locator('#history li').first()).toContainText('E1'); }
  expect((await (await request.get(`${API}/rally/${code}`)).json()).done[0].events.map(e => e.at)).toEqual([0]);
  await ctx.close();
  const token = await page.evaluate(() => window.Eventos.state.sync.token); await request.post(`${API}/rally/${code}/finish`, { data: { token } });
});

test('3.4.0: un rally creado con Excel en el servidor (estructura antigua) se puede unir y seguir; el plan usa su estructura', async ({ page, request }) => {
  const tr = (id, nombre) => ({ id, nombre, ps: false });
  const rally = { nombre: 'Rally Antiguo', etapas: [
    { corto: 'Domingo', largo: 'Día 1', secciones: [{ nombre: 'Día 1 Mañana', tramos: [tr('TC1', 'Uno'), tr('TC2', 'Dos')] }, { nombre: 'Día 1 Tarde', tramos: [tr('TC3', 'Tres')] }] },
    { corto: 'Lunes', largo: 'Día 2', secciones: [{ nombre: 'Día 2', tramos: [tr('TC4', 'Cuatro')] }] }] };
  const c = await (await request.post(`${API}/rally`, { data: { v: 3, rally, parte: [40, 70], seed: 12345, publicado: true } })).json();
  await prep(page, { api: API, poll: 1000 }); await page.goto('/'); await page.click('#joinBtn');
  await page.fill('#joinCode', c.code); await page.click('#joinGo');
  await expect(page.locator('#race')).toBeVisible();
  await expect(page.locator('#rallyName')).toHaveText('Rally Antiguo'); await expect(page.locator('#parte li')).toHaveCount(2);
  await expect(page.locator('#nextBtn')).toHaveText('Comienzo etapa 1 · Domingo');
  await startStage(page, { h: 1, m: 0, go: false });
  const plan = await page.evaluate(() => window.Eventos.state.run.plan), res = M.etapa(12345, 1, 40, [2, 1], 3600e3);
  expect(plan.map(e => [e.at, e.label])).toEqual(res.nevadas.map(x => [Math.round(x.f * 3600e3), x.compacto]));
  await expect.poll(async () => (await (await request.get(`${API}/rally/${c.code}`)).json()).run?.n, { timeout: 10000 }).toBe(1);
  const srv = await (await request.get(`${API}/rally/${c.code}`)).json();
  expect(srv.rally.etapas.map(e => e.corto)).toEqual(['Domingo', 'Lunes']);
  await request.post(`${API}/rally/${c.code}/finish`, { data: { token: c.token } });
});

test('código de un rally de la versión 2.0: aviso claro para abrir /v2/; código erróneo o inexistente', async ({ page, request }) => {
  const r = await (await request.post(`${API}/rally`, { data: { durationMs: 60e3, cfg: { tramos: 3 }, events: [] } })).json();
  await prep(page, { api: API }); await page.goto('/'); await page.click('#joinBtn');
  await page.fill('#joinCode', r.code); await page.click('#joinGo');
  await expect(page.locator('#joinErr')).toContainText('versión anterior'); await expect(page.locator('#joinErr')).toContainText('/eventos/v2/');
  await page.fill('#joinCode', 'O0I1'); await page.click('#joinGo'); await expect(page.locator('#joinErr')).toContainText('6 letras');
  await page.fill('#joinCode', 'ZZZZZZ'); await page.click('#joinGo'); await expect(page.locator('#joinErr')).toContainText('No existe');
  await page.click('#joinClose'); await expect(page.locator('#join')).toBeHidden(); await expect(page.locator('#setup')).toBeVisible();
  await request.post(`${API}/rally/${r.code}/finish`, { data: { token: r.token } });
});

test('sin conexión al cargar y al empezar la etapa: funciona en local; al volver internet se crea el código con la etapa en curso', async ({ page, context, request }) => {
  await prep(page, { seed: SEEDS.inicio2, api: API }); await page.goto('/'); await context.setOffline(true);
  await loadRally(page);
  await expect(page.locator('#syncNote')).toContainText('Sin conexión con el servidor', { timeout: 15000 });
  await expect(page.locator('#codeBox')).toBeHidden();
  await startStage(page, { h: 0, m: 30 });
  await expect(page.locator('#startRes')).toContainText('Nieve tramo'); // la alarma local sigue funcionando
  await context.setOffline(false); await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect(page.locator('#codeVal')).toHaveText(codeRe, { timeout: 15000 });
  await expect(page.locator('#syncNote')).toBeHidden();
  const code = (await page.locator('#codeVal').textContent()).replace('-', '');
  const st = await (await request.get(`${API}/rally/${code}`)).json();
  expect(st.run.n).toBe(1); expect(st.publicado).toBe(true);
  expect(st.run.events.length).toBe((await page.evaluate(() => window.Eventos.state.run.plan.length)));
});

test('pausa sin conexión: se aplica ya y se envía al volver internet', async ({ page, context, request }) => {
  const code = await host(page, SEEDS.seco);
  await startStage(page, { h: 0, m: 30 });
  await expect.poll(async () => (await (await request.get(`${API}/rally/${code}`)).json()).run?.n, { timeout: 10000 }).toBe(1);
  await context.setOffline(true);
 
  await page.click('#pauseBtn'); await expect(page.locator('#pausedTag')).toBeVisible();
  await expect(page.locator('#syncNote')).toContainText('se enviarán al recuperar internet', { timeout: 15000 });
  expect((await (await request.get(`${API}/rally/${code}`)).json()).run.pausedAt).toBeNull();
  await context.setOffline(false); await page.evaluate(() => dispatchEvent(new Event('online')));
  await expect.poll(async () => (await (await request.get(`${API}/rally/${code}`)).json()).run.pausedAt, { timeout: 10000 }).not.toBeNull();
  await expect(page.locator('#syncNote')).toBeHidden();
});

test('sin duplicados: si el aviso push ya mostró la nevada, la app no lanza otra notificación', async ({ page }) => {
  await page.addInitScript(() => { if (!('Notification' in window)) window.Notification = function () {}; Object.defineProperty(Notification, 'permission', { configurable: true, get: () => 'granted' }); Notification.requestPermission = async () => 'granted'; });
  await page.addInitScript(() => { window.__shown = []; navigator.serviceWorker.ready.then(reg => {
    if (reg.pushManager) reg.pushManager.getSubscription = async () => null, reg.pushManager.subscribe = async () => { throw new Error('sin push en pruebas'); };
    reg.getNotifications = async o => window.__pushed && o && o.tag === window.__pushed ? [{ tag: o.tag }] : [];
    reg.showNotification = async (t, o) => { window.__shown.push(o.tag); }; }); });
  const code = await host(page, SEEDS.inicio2);
  await page.evaluate(c => { window.__pushed = 'ev-' + c + '-s1e1'; }, code); // la nevada del comienzo ya llegó por push
  await startStage(page, { h: 0, m: 2 });
  const plan = await page.evaluate(() => window.Eventos.state.run.plan);
  await expect.poll(() => page.locator('#history li').count(), { timeout: 30000 }).toBeGreaterThanOrEqual(2);
  await expect.poll(() => page.evaluate(() => window.__shown)).toContain('ev-' + code + '-' + plan[1].id);
  expect(await page.evaluate(() => window.__shown)).not.toContain('ev-' + code + '-' + plan[0].id);
});

test('service worker: muestra el push con la etiqueta de la app, avisa a la app abierta y no vuelve a sonar si ya estaba', async () => {
  const vm = require('vm'), fs = require('fs'), path = require('path');
  const run = async ({ visible, prev, data }) => {
    const h = {}, shown = [], msgs = [];
    const self = { addEventListener: (t, f) => { h[t] = f; }, registration: { scope: 'https://x/eventos/', getNotifications: async () => prev ? [{}] : [], showNotification: async (t, o) => shown.push({ t, ...o }) },
      clients: { matchAll: async () => visible === null ? [] : [{ visibilityState: visible ? 'visible' : 'hidden', postMessage: m => msgs.push(m) }] } };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8'), { self, caches: {}, location: { origin: 'x', href: 'https://x/eventos/sw.js' }, Request: class {}, fetch: () => {}, URL });
    let p; h.push({ data: { json: () => data || ({ code: 'ABCDEF', ids: ['s2e1', 's2e2'], kind: 'clima', title: 'Etapa 2 (Lunes): A ❄❄ · C ❄', at: 65000, etapa: 2 }) }, waitUntil: x => { p = x; } });
    await p; return { shown, msgs };
  };
  const closed = await run({ visible: null, prev: false });
  expect(closed.shown).toHaveLength(1);
  expect(closed.shown[0]).toMatchObject({ t: '❄ Etapa 2 (Lunes): A ❄❄ · C ❄', tag: 'ev-ABCDEF-s2e2', body: 'Etapa 2 · 00:01:05', silent: false, renotify: true, vibrate: [400, 150, 400, 150, 800] });
  const start = await run({ visible: null, prev: false, data: { code: 'ABCDEF', ids: ['s1e1'], kind: 'clima', title: 'Etapa 1 (Viernes): B ❄ al comienzo', at: 0, etapa: 1 } });
  expect(start.shown[0]).toMatchObject({ t: '❄ Comienzo etapa 1 · B ❄', tag: 'ev-ABCDEF-s1e1', body: 'Etapa 1 · al comienzo', vibrate: [200, 120, 200] });
  const open = await run({ visible: true, prev: false });
  expect(open.msgs).toEqual([{ type: 'push', ids: ['s2e1', 's2e2'], code: 'ABCDEF' }]);
  expect(open.shown[0]).toMatchObject({ tag: 'ev-ABCDEF-s2e2', silent: true });
  const again = await run({ visible: false, prev: true });
  expect(again.shown[0]).toMatchObject({ silent: true, renotify: false });
  const old = await run({ visible: null, prev: false, data: { code: 'ABCDEF', ids: ['e1'], kind: 'clima', title: 'Tramo 2: Nevada intensa', at: 65000 } }); // aviso de un rally 2.0
  expect(old.shown[0]).toMatchObject({ body: 'Tiempo de rally 00:01:05' });
});

test('el push real llega al service worker y la app abierta reacciona (CDP)', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium', 'CDP solo en Chromium');
  await prep(page, { api: API }); await page.goto('/'); await page.evaluate(() => navigator.serviceWorker.ready);
  const cdp = await context.newCDPSession(page);
  const regId = new Promise(r => cdp.on('ServiceWorker.workerRegistrationUpdated', e => { const x = e.registrations.find(r => !r.isDeleted); if (x) r(x.registrationId); }));
  await cdp.send('ServiceWorker.enable');
  await page.evaluate(() => { window.__msgs = []; navigator.serviceWorker.addEventListener('message', e => window.__msgs.push(e.data)); });
  await cdp.send('ServiceWorker.deliverPushMessage', { origin: new URL(page.url()).origin, registrationId: await regId, data: JSON.stringify({ code: 'ABCDEF', ids: ['s1e1'], kind: 'clima', title: 'x', at: 0, etapa: 1 }) });
  await expect.poll(() => page.evaluate(() => window.__msgs)).toEqual([{ type: 'push', ids: ['s1e1'], code: 'ABCDEF' }]);
});

test('interruptor «Avisos con pantalla bloqueada»: activado por defecto y se recuerda', async ({ page }) => {
  await prep(page, { api: API }); await page.goto('/');
  await expect(page.locator('#pushToggle')).toBeChecked();
  await page.locator('#pushToggle').uncheck();
  await page.reload(); await expect(page.locator('#pushToggle')).not.toBeChecked();
});

test('pantalla del rally con código: sin desbordamiento horizontal y botones visibles', async ({ page }) => {
  await host(page, SEEDS.seco); await startStage(page, { h: 0, m: 30 });
  const o = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(o).toBeLessThanOrEqual(0);
 
  for (const s of ['#codeBox', '#shareBtn', '#pauseBtn', '#endStageBtn', '#raceClose', '#newBtn']) await expect(page.locator(s)).toBeVisible();
  page.on('dialog', d => d.accept()); await page.click('#newBtn');
});

test('3.4.1: el código y «Compartir rally» van en una sola línea, compactos, en móvil (390 px) y en escritorio', async ({ page }) => {
  await host(page, SEEDS.seco);
  await expect(page.locator('#shareBtn')).toHaveText('Compartir rally');
  await expect(page.locator('#codeVal')).toHaveText(codeRe);
  await page.evaluate(() => { document.querySelector('#codeVal').textContent = 'WMW-WMW'; });   // peor caso: letras más anchas
  for (const [w, h] of [[390, 844], [375, 667], [360, 640], [1280, 800]]) {
    await page.setViewportSize({ width: w, height: h });
    const m = await page.evaluate(() => { const r = s => document.querySelector(s).getBoundingClientRect(), b = r('#codeBox'), c = r('#codeVal'), s = r('#shareBtn'), l = r('#codeBox .codeline');
      return { box: [b.left, b.right, b.top, b.bottom], code: [c.left, c.right, c.top, c.bottom], btn: [s.left, s.right, s.top, s.bottom], line: [l.left, l.right], over: document.documentElement.scrollWidth - document.documentElement.clientWidth, h: b.height }; });
    expect(m.over).toBeLessThanOrEqual(0);
    expect(m.code[0]).toBeGreaterThanOrEqual(m.box[0]); expect(m.btn[1]).toBeLessThanOrEqual(m.box[1] + 0.5);
    expect(m.code[1]).toBeLessThanOrEqual(m.btn[0] + 0.5);                                   // código a la izquierda del botón
    expect(m.code[2]).toBeGreaterThanOrEqual(m.box[2]); expect(m.code[3]).toBeLessThanOrEqual(m.box[3]);
    expect(m.btn[2]).toBeGreaterThanOrEqual(m.box[2]); expect(m.btn[3]).toBeLessThanOrEqual(m.box[3]);
    expect(m.btn[2]).toBeLessThan(m.code[3]); expect(m.code[2]).toBeLessThan(m.btn[3]);       // se solapan en vertical = misma fila
    expect(m.h).toBeLessThanOrEqual(64);                                                      // una sola fila compacta
    await expect(page.locator('#codeBox [role=group]')).toHaveAccessibleName('Código del rally');
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => { Object.defineProperty(navigator, 'share', { value: undefined, configurable: true }); navigator.clipboard.writeText = () => Promise.resolve(); });
  await page.click('#shareBtn'); await expect(page.locator('#shareBtn')).toHaveText('Copiado'); await expect(page.locator('#shareBtn')).toHaveText('Compartir rally', { timeout: 4000 });
  page.on('dialog', d => d.accept()); await page.click('#newBtn');
});

test('meta push-api apunta al servidor desplegado', async ({ page }) => {
  await page.goto('/');
  expect(await page.locator('meta[name=push-api]').getAttribute('content')).toBe('https://eventos-push.blancolang.workers.dev');
});

test('sin servidor configurado: todo en local (sin código ni botón de unirse)', async ({ page }) => {
  await prep(page); await page.goto('/');
  await expect(page.locator('#joinBtn')).toBeHidden(); await expect(page.locator('#pushRow')).toBeHidden();
  await loadRally(page); await expect(page.locator('#codeBox')).toBeHidden(); await expect(page.locator('#syncNote')).toBeHidden();
  expect(await page.evaluate(() => window.Eventos.state.sync)).toBeNull();
});
