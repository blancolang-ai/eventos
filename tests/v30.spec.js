// 3.4.4: rally creado con el nombre (3 etapas fijas), parte meteorológico, comienzo de etapa y nevadas. Sin servidor (API 'off'). Datos sintéticos.
const { test, expect } = require('@playwright/test');
const { lines, expLines, prep, loadRally, startStage, publishParte, SEEDS, M } = require('./fixtures/ui.js');
const MIN = 60e3;
const accept = page => page.on('dialog', d => d.accept());
const state = page => page.evaluate(() => window.Eventos.state);

test('crear el rally: solo el nombre (opcional, «Rally» por defecto); estructura fija; ya no hay Excel', async ({ page }) => {
  await prep(page); await page.goto('./');
  await expect(page.locator('#fileIn')).toHaveCount(0); await expect(page.locator('#fileBtn')).toHaveCount(0); await expect(page.locator('#load')).toHaveCount(0);
  expect(await page.evaluate(() => typeof window.EventosXlsx)).toBe('undefined');
  await expect(page.locator('#setup')).not.toContainText(/Excel|WRS/);
  await expect(page.locator('#rallyNameIn')).toHaveValue(''); await expect(page.locator('#rallyNameIn')).toHaveAttribute('placeholder', 'Rally');
  await expect(page.locator('#createBtn')).toHaveText('Crear rally');
  await loadRally(page);                                                       // sin nombre
  await expect(page.locator('#rallyName')).toHaveText('Rally');
  const R = await state(page);
  expect(R.rally.etapas.map(e => [e.n, e.corto, e.largo])).toEqual([[1, 'Viernes', 'Viernes'], [2, 'Sábado', 'Sábado'], [3, 'Domingo', 'Domingo']]);
  for (const e of R.rally.etapas) expect(e.secciones.map(s => s.tramos.map(t => t.id))).toEqual([['A', 'B', 'C'], ['A', 'B', 'C']]);
  expect(R.parte.length).toBe(3);
  // 3.4.4: sin desplegable de etapas/tramos; el parte está siempre visible, compacto, con un recuadro por etapa
  await expect(page.locator('#etapas')).toHaveCount(0); await expect(page.locator('#moreBox')).toHaveCount(0); await expect(page.locator('#race details')).toHaveCount(0);
  await expect(page.locator('#race')).not.toContainText(/Parte y tramos|Sección|6 tramos/);
  await expect(page.locator('#parte li')).toHaveCount(3);
  await expect(page.locator('#parte li').nth(0)).toContainText('Viernes'); await expect(page.locator('#parte li').nth(1)).toContainText('Sábado'); await expect(page.locator('#parte li').nth(2)).toContainText('Domingo');
  await expect(page.locator('#parteBox')).toBeVisible(); await expect(page.locator('#shareParteBtn')).toBeVisible(); await expect(page.locator('#rerollBtn')).toBeVisible(); await expect(page.locator('#publishBtn')).toBeVisible();
  await expect(page.locator('#nextBtn')).toHaveText('Comienzo etapa 1 · Viernes');
  // con nombre: se limpian espacios y se recorta a 60 caracteres
  page.once('dialog', d => d.accept()); await page.click('#newBtn'); await expect(page.locator('#setup')).toBeVisible();
  await loadRally(page, '   Rally   Cóbreces  ');
  await expect(page.locator('#rallyName')).toHaveText('Rally Cóbreces');
  page.once('dialog', d => d.accept()); await page.click('#newBtn');
  await loadRally(page, 'X'.repeat(100));
  expect((await state(page)).rally.nombre).toBe('X'.repeat(60));
  page.once('dialog', d => d.accept()); await page.click('#newBtn');
  await page.fill('#rallyNameIn', 'Mi rally'); await page.press('#rallyNameIn', 'Enter');   // Intro en el campo también crea
  await expect(page.locator('#rallyName')).toHaveText('Mi rally');
});

test('rallies de versiones anteriores (creados con Excel, 3.0–3.3) guardados en el aparato siguen abriendo con su estructura', async ({ page }) => {
  const evil = '<img src=x onerror="window.__x=1">';
  const tr = (id, nombre) => ({ id, nombre, ps: false });
  const old = { v: 3, seed: SEEDS.inicio2, publicado: true, run: null, done: [], sync: null, parte: [30, 60, 90, 20],
    rally: { nombre: 'Rally Antiguo', hoja: 'Rally Antiguo', etapas: [
      { n: 1, corto: 'Domingo', largo: 'Día 1', secciones: [{ nombre: 'Día 1 Mañana', tramos: [tr('TC1', 'Uno'), tr('TC2', evil)] }, { nombre: 'Día 1 Tarde', tramos: [tr('TC3', 'Tres')] }] },
      { n: 2, corto: 'Lunes', largo: 'Día 2', secciones: [{ nombre: 'Día 2', tramos: [tr('TC4', 'Cuatro'), tr('TC5', 'Cinco')] }] },
      { n: 3, corto: 'Martes', largo: 'Día 3', secciones: [{ nombre: 'Día 3', tramos: [tr('TC6', 'Seis')] }] },
      { n: 4, corto: 'Miércoles', largo: 'Día 4', secciones: [{ nombre: 'Día 4', tramos: [tr('TC7', 'Siete')] }] }] } };
  await prep(page); await page.addInitScript(o => { if (!sessionStorage.getItem('sembrado')) { sessionStorage.setItem('sembrado', '1'); localStorage.setItem('eventos.rally.v3', JSON.stringify(o)); } }, old);
  await page.goto('./');
  await expect(page.locator('#race')).toBeVisible(); await expect(page.locator('#rallyName')).toHaveText('Rally Antiguo');
  await expect(page.locator('#parte li')).toHaveCount(4); await expect(page.locator('#parte li').first()).toContainText('Día 1'); await expect(page.locator('#parte li').nth(3)).toContainText('Día 4');
  expect(await page.locator('#race img').count()).toBe(0);   // los nombres guardados no se insertan como HTML
  expect(await page.evaluate(() => window.__x)).toBeUndefined();
  await expect(page.locator('#nextBtn')).toHaveText('Comienzo etapa 1 · Domingo');
  // su estructura (2 secciones de 2 y 1 tramos) sigue mandando en el plan: mismos resultados que en 3.4.4
  await startStage(page, { h: 1, m: 0, go: false });
  const plan = await page.evaluate(() => window.Eventos.state.run.plan), res = M.etapa(SEEDS.inicio2, 1, 30, [2, 1], 3600e3);
  expect(plan.map(e => [e.at, e.label])).toEqual(res.nevadas.map(x => [Math.round(x.f * 3600e3), x.compacto]));
  expect(plan.every(e => e.text.startsWith('Etapa 1 (Domingo): '))).toBe(true);
  await page.reload(); await expect(page.locator('#rallyName')).toHaveText('Rally Antiguo'); await expect(page.locator('#stage')).toBeVisible();
});

test('rally cargado: etapas = días, parte en borrador con un % por etapa; en el móvil no se guardan pilotos ni tiempos', async ({ page }) => {
  await prep(page, { seed: SEEDS.seco }); await page.goto('./'); await loadRally(page);
  const p = M.parte(SEEDS.seco, 3);
  await expect(page.locator('#parte li')).toHaveCount(3);
  for (let i = 0; i < 3; i++) await expect(page.locator('#parte li').nth(i).locator('b')).toHaveText(p[i] + ' %');
  await expect(page.locator('#parteTag')).toHaveText('Borrador');
  await expect(page.locator('#parte li.st-pendiente')).toHaveCount(3);
  await expect(page.locator('#nextBtn')).toHaveText(/^Comienzo etapa 1 · /);
  const raw = await page.evaluate(() => JSON.stringify(localStorage));
  for (const s of ['Ana Sintética', 'Bea Inventada', 'Ciro Ficticio', 'Coche X', 'dorsal', 'Dorsal']) expect(raw).not.toContain(s);
  // tras recargar sigue igual
  await page.reload(); await expect(page.locator('#rallyName')).toHaveText('Rally');
  await expect(page.locator('#parte li').first().locator('b')).toHaveText(p[0] + ' %');
});

test('«Otro parte» hasta publicar; publicar pide confirmación y lo bloquea (también tras recargar)', async ({ page }) => {
  await prep(page, { seed: 7 }); await page.goto('./'); await loadRally(page);
  const before = (await state(page)).parte;
  let changed = false; for (let i = 0; i < 6 && !changed; i++) { await page.click('#rerollBtn'); changed = JSON.stringify((await state(page)).parte) !== JSON.stringify(before); }
  expect(changed).toBe(true);
  page.once('dialog', d => d.dismiss()); await page.click('#publishBtn');
  await expect(page.locator('#parteTag')).toHaveText('Borrador');
  page.once('dialog', d => { expect(d.message()).toContain('Ya no se podrá cambiar'); d.accept(); }); await page.click('#publishBtn');
  await expect(page.locator('#parteTag')).toHaveText('Publicado');
  await expect(page.locator('#rerollBtn')).toBeHidden(); await expect(page.locator('#publishBtn')).toBeHidden();
  const locked = (await state(page)).parte;
  await page.evaluate(() => window.Eventos.reroll());
  expect((await state(page)).parte).toEqual(locked);
  await page.reload(); await expect(page.locator('#parteTag')).toHaveText('Publicado'); await expect(page.locator('#rerollBtn')).toBeHidden();
});

test('parte para redes: solo el % de cada etapa; un solo botón «Compartir parte» (sin «Copiar parte»)', async ({ page }) => {
  await prep(page, { seed: SEEDS.seco }); await page.goto('./'); await loadRally(page);
  const p = M.parte(SEEDS.seco, 3), t = await page.evaluate(() => window.Eventos.parteText());
  expect(t.split('\n')).toEqual(['❄️ Parte meteorológico · Rally',
    `Etapa 1 (Viernes): ${p[0]} % de probabilidad de nieve`, `Etapa 2 (Sábado): ${p[1]} % de probabilidad de nieve`, `Etapa 3 (Domingo): ${p[2]} % de probabilidad de nieve`]);
  expect(t).not.toMatch(/intensidad|nevadas|baja|media|alta|tramo [ABC]/i);
  await expect(page.locator('#copyBtn')).toHaveCount(0);
  await expect(page.locator('#shareParteBtn')).toBeVisible(); await expect(page.locator('#shareParteBtn')).toHaveText('Compartir parte');
  expect(await page.locator('#parteBox button').filter({ hasText: /copiar/i }).count()).toBe(0);
  expect(await page.evaluate(() => document.body.innerText.includes('Copiar parte'))).toBe(false);
});
test('Compartir parte: con navigator.share abre el menú de compartir; cancelar no hace nada; sin él, copia y avisa «Parte copiado»', async ({ page, context, browserName }) => {
  await prep(page, { seed: SEEDS.seco }); await page.goto('./'); await loadRally(page);
  const t = await page.evaluate(() => window.Eventos.parteText());
 
  // 1) hay navigator.share: se le pasa el texto del parte y no se copia
  await page.evaluate(() => { window.__sh = []; window.__cp = []; Object.defineProperty(navigator, 'share', { configurable: true, value: async d => { window.__sh.push(d); } }); const w = navigator.clipboard.writeText.bind(navigator.clipboard); navigator.clipboard.writeText = async x => { window.__cp.push(x); return w(x).catch(() => {}); }; });
  await page.click('#shareParteBtn');
  await expect.poll(() => page.evaluate(() => window.__sh)).toEqual([{ text: t }]);
  expect(await page.evaluate(() => window.__cp)).toEqual([]); await expect(page.locator('#shareParteBtn')).toHaveText('Compartir parte');
  // el usuario cancela el menú: sin copiar ni avisos
  await page.evaluate(() => { Object.defineProperty(navigator, 'share', { configurable: true, value: async () => { throw new DOMException('cancel', 'AbortError'); } }); });
  await page.click('#shareParteBtn'); await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__cp)).toEqual([]); await expect(page.locator('#shareParteBtn')).toHaveText('Compartir parte');
  // 2) no hay navigator.share: copia al portapapeles y avisa
  await page.evaluate(() => { Object.defineProperty(navigator, 'share', { configurable: true, value: undefined }); });
  if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.click('#shareParteBtn'); await expect(page.locator('#shareParteBtn')).toHaveText('Parte copiado');
  expect(await page.evaluate(() => window.__cp)).toEqual([t]);
  if (browserName === 'chromium') expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(t);
  await expect(page.locator('#shareParteBtn')).toHaveText('Compartir parte', { timeout: 5000 });
});

test('comienzo de etapa: 2 h por defecto; dice que NIEVA y con qué intensidad; nevadas a su hora; pausa; igual al recargar', async ({ page }) => {
  await prep(page, { seed: SEEDS.inicio2, clock: true }); await page.goto('./'); await loadRally(page);
  const res = M.etapa(SEEDS.inicio2, 1, M.parte(SEEDS.inicio2, 3)[0], [3, 3], 3600e3);
  await publishParte(page);
  await page.click('#nextBtn');
  await expect(page.locator('#startDlg')).toHaveJSProperty('open', true);
  await expect(page.locator('#hours')).toHaveValue('2'); await expect(page.locator('#minutes')).toHaveValue('0');
  await expect(page.locator('#startLock')).toBeHidden(); // el parte ya está publicado
  await page.fill('#hours', '1'); await page.click('#startGo');
  await expect(page.locator('#startRes')).toHaveText(`Comienzo de etapa: ${res.nevadas[0].texto}`);
  expect(await lines(page.locator('#current .ctext'))).toEqual(expLines(res.nevadas[0]));
  await expect(page.locator('#elapsed')).toHaveText('00:00:00');
  await expect(page.locator('#goBtn')).toBeVisible();
  await expect(page.locator('#waitTag')).toBeVisible();
  await expect(page.locator('#history li')).toHaveCount(1);
  await expect(page.locator('#stageLog li')).toHaveCount(1);
  await expect(page.locator('#parteTag')).toHaveText('Publicado');
  await expect(page.locator('#parte li').first()).toContainText('en curso');
  await expect(page.locator('#nextBtn')).toBeHidden();
  const at2 = Math.round(res.nevadas[1].f * 60 * MIN);
  // el crono no corre hasta «Arrancar etapa»: no caen nevadas de durante la etapa
  await page.clock.runFor(at2 + 10 * MIN);
  await expect(page.locator('#elapsed')).toHaveText('00:00:00');
  await expect(page.locator('#history li')).toHaveCount(1);
  await page.click('#goBtn');
  await expect(page.locator('#goBtn')).toBeHidden();
  await expect(page.locator('#waitTag')).toBeHidden();
 
  await page.clock.runFor(at2 - 3000);
  await expect(page.locator('#history li')).toHaveCount(1);
  await page.click('#pauseBtn'); await expect(page.locator('#pausedTag')).toBeVisible();
  await page.clock.runFor(10 * MIN); await expect(page.locator('#history li')).toHaveCount(1); // en pausa no nieva
  await page.click('#pauseBtn'); await page.clock.runFor(5000);
  await expect(page.locator('#history li')).toHaveCount(2);
  expect(await lines(page.locator('#current .ctext'))).toEqual(expLines(res.nevadas[1]));
  expect(await lines(page.locator('#stageLog li').first())).toEqual(expLines(res.nevadas[1]));
  expect(await lines(page.locator('#history li').first())).toEqual(expLines(res.nevadas[1]));
  const st = await state(page);
  await page.reload();
  await expect(page.locator('#startRes')).toHaveText(`Comienzo de etapa: ${res.nevadas[0].texto}`);
  expect((await state(page)).run.plan).toEqual(st.run.plan);
  // doble pulsación / repetir: no cambia nada
  expect(await page.evaluate(() => window.Eventos.startStage(1, 7200000))).toBe(false);
  expect((await state(page)).run.plan).toEqual(st.run.plan);
});

test('tramos afectados en la app: el plan sale del modelo (semilla + etapa + nº), solo A/B/C, 2 secciones por mitades de duración (la sección no se muestra)', async ({ page }) => {
  await prep(page, { seed: SEEDS.segunda }); await page.goto('./'); await loadRally(page);
  await startStage(page, { h: 1, m: 0, go: false });
  const plan = await page.evaluate(() => window.Eventos.state.run.plan), res = M.etapa(SEEDS.segunda, 1, M.parte(SEEDS.segunda, 3)[0], [3, 3], 3600e3); // 2 secciones de A, B, C
  expect(plan.map(e => [e.at, e.label])).toEqual(res.nevadas.map(x => [Math.round(x.f * 3600e3), x.compacto]));
  expect(plan.every(e => /^[ABC] ❄{1,3}( · [ABC] ❄{1,3}){0,2}$/.test(e.label) && !/ecci/i.test(e.label) && e.text === `Etapa 1 (Viernes): ${e.label}` + (e.at === 0 ? ' al comienzo' : ''))).toBe(true);
  const segunda = plan.filter(e => e.at > 1800e3), primera = plan.filter(e => e.at > 0 && e.at < 1800e3);
  expect(segunda.length).toBeGreaterThan(0); expect(primera.length).toBeGreaterThan(0);
  expect(plan.every(e => e.tramos.every(t => 'ABC'.includes(t.t)))).toBe(true);
  expect(plan.every(e => e.level === ['baja', 'media', 'alta'][Math.max(...e.tramos.map(t => ['baja', 'media', 'alta'].indexOf(t.nivel)))])).toBe(true);
  const again = await page.evaluate(() => { const R = window.Eventos.state; return window.Eventos.stagePlan(1, R.run.durationMs).plan.map(e => e.label); });
  expect(again).toEqual(plan.map(e => e.label)); // igual al recalcular (y en todos los aparatos: misma semilla)
});

test('diseño del aviso: parte izquierda igual; a la derecha una línea por tramo con letra y copos (baja 1, media 2, alta 3); sin texto «Nieve…»', async ({ page }) => {
  await prep(page, { seed: SEEDS.inicio2, clock: true }); await page.goto('./'); await loadRally(page);
  const res = M.etapa(SEEDS.inicio2, 1, M.parte(SEEDS.inicio2, 3)[0], [3, 3], 3600e3);
  await startStage(page, { h: 1, m: 0, go: false });
  const card = page.locator('#current .ctext');
  expect(await lines(card)).toEqual(expLines(res.nevadas[0]));
  expect(await card.locator('.tl').count()).toBe(res.nevadas[0].tramos.length);
  await expect(card).not.toContainText(/Nieve tramo|Baja|Media|Alta(?!\w)/); // sin texto de «Nieve tramos… Media»
  await expect(card.locator('.tl .tlf').first()).toHaveAttribute('aria-hidden', 'true');
  const copos = await card.locator('.tl').evaluateAll(els => els.map(e => [e.className.match(/tl-(\w+)/)[1], e.querySelector('.tlf').textContent.length]));
  expect(copos.every(([nivel, n]) => n === { baja: 1, media: 2, alta: 3 }[nivel])).toBe(true);
  await page.click('#goBtn');
  await page.clock.runFor(Math.round(res.nevadas[1].f * 3600e3) + 3000);
  // tarjeta, lista de últimas e historial: mismas líneas; el historial conserva la hora y el icono de la izquierda
  expect(await lines(page.locator('#current .ctext'))).toEqual(expLines(res.nevadas[1]));
  expect(await lines(page.locator('#stageLog li').first())).toEqual(expLines(res.nevadas[1]));
  expect(await lines(page.locator('#history li').first())).toEqual(expLines(res.nevadas[1]));
  await expect(page.locator('#history li').first().locator('time')).toContainText('E1 ');
  await expect(page.locator('#history li').first().locator('svg, .hi')).toHaveCount(0);   // 3.4.4: sin símbolo grande de copo
  await expect(page.locator('#stageLog li').first().locator('time')).toHaveText(/\d\d:\d\d:\d\d/);
  await expect(page.locator('#history')).not.toContainText(/Nieve tramo|Etapa 1 \(Domingo\)/);
  await expect(page.locator('#current .ctime')).toContainText('hace');
});
test('diseño del aviso con 3 tramos: una línea cada uno, sin desbordes en móvil ni en escritorio', async ({ page }) => {
  const pick = (() => { for (let s = 1; s < 200000; s++) { const e = M.etapa(s, 1, M.parte(s, 3)[0], [3, 3], 3600e3); if (e.inicio && e.nevadas[0].tramos.length === 3 && new Set(e.nevadas[0].tramos.map(t => t.nivel)).size === 3) return s; } throw new Error('sin semilla'); })();
  await prep(page, { seed: pick }); await page.goto('./'); await loadRally(page);
  const res = M.etapa(pick, 1, M.parte(pick, 3)[0], [3, 3], 3600e3);
  await startStage(page, { h: 1, m: 0, go: false });
  expect(await lines(page.locator('#current .ctext'))).toEqual(expLines(res.nevadas[0]));
  expect((await lines(page.locator('#current .ctext'))).length).toBe(3);
  for (const [w, h] of [[390, 844], [1280, 800]]) {
    await page.setViewportSize({ width: w, height: h });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const rows = await page.locator('#current .ctext .tl').evaluateAll(els => els.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.height)]; }));
    expect(new Set(rows.map(r => r[0])).size).toBe(3);              // cada tramo en su propia línea
    const box = await page.locator('#current').boundingBox(); expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(w);
    await expect(page.locator('#goBtn')).toBeVisible();
    await expect(page.locator('#stageSticky')).toBeVisible();
  }
});
test('3.4.4: tarjeta con las letras de los tramos alineadas a la izquierda (copos detrás) e historial en una sola línea, sin desbordes en 360, 390 y 1280 px', async ({ page }) => {
  const pick = (() => { for (let s = 1; s < 200000; s++) { const e = M.etapa(s, 1, M.parte(s, 3)[0], [3, 3], 3600e3); if (e.inicio && e.nevadas[0].tramos.length === 3 && new Set(e.nevadas[0].tramos.map(t => t.nivel)).size === 3) return s; } throw new Error('sin semilla'); })();
  await prep(page, { seed: pick }); await page.goto('./'); await loadRally(page);
  const res = M.etapa(pick, 1, M.parte(pick, 3)[0], [3, 3], 3600e3);
  await startStage(page, { h: 1, m: 0, go: false });
  expect(await lines(page.locator('#current .ctext'))).toEqual(expLines(res.nevadas[0]));
  expect(await lines(page.locator('#history li').first())).toEqual(expLines(res.nevadas[0]));
  for (const [w, h] of [[360, 640], [390, 844], [1280, 800]]) {
    await page.setViewportSize({ width: w, height: h });
    // tarjeta: una línea por tramo, letras en una misma columna a la izquierda, copos a su derecha
    const c = await page.evaluate(() => { const ct = document.querySelector('#current').getBoundingClientRect(), cx = document.querySelector('#current .ctext').getBoundingClientRect();
      return { card: [ct.left, ct.right], ctext: [cx.left, cx.right], rows: [...document.querySelectorAll('#current .ctext .tl')].map(e => { const t = e.querySelector('.tlt').getBoundingClientRect(), f = e.querySelector('.tlf').getBoundingClientRect(), r = e.getBoundingClientRect(); return { tl: t.left, tr: t.right, fl: f.left, fr: f.right, top: Math.round(r.top), right: r.right }; }) }; });
    expect(c.rows.length).toBe(3); expect(new Set(c.rows.map(r => r.top)).size).toBe(3);        // una línea por tramo
    expect(new Set(c.rows.map(r => Math.round(r.tl))).size).toBe(1);                             // letras en columna
    expect(c.rows[0].tl - c.ctext[0]).toBeLessThan(24);                                          // pegadas a la izquierda de la tarjeta
    expect(c.rows[0].tl).toBeLessThan((c.card[0] + c.card[1]) / 2 - 40);                         // y no centradas
    for (const r of c.rows) { expect(r.fl).toBeGreaterThanOrEqual(r.tr - 0.5); expect(r.right).toBeLessThanOrEqual(c.card[1]); }
    expect(new Set(c.rows.map(r => Math.round(r.fl))).size).toBe(1);                            // los copos también arrancan alineados
    // historial: todos los tramos en la misma línea (con salto natural solo si no cabe; nunca uno por línea) y sin desbordes
    const hl = await page.evaluate(() => { const li = document.querySelector('#history li').getBoundingClientRect(); const t = [...document.querySelectorAll('#history li:first-child .tl')].map(e => e.getBoundingClientRect());
      return { n: t.length, tops: [...new Set(t.map(r => Math.round(r.top)))].length, right: Math.max(...t.map(r => r.right)), liRight: li.right, over: document.documentElement.scrollWidth - innerWidth, h: li.height, time: document.querySelector('#history li:first-child time').getBoundingClientRect().top }; });
    expect(hl.n).toBe(3); expect(hl.over).toBeLessThanOrEqual(0); expect(hl.right).toBeLessThanOrEqual(hl.liRight);
    expect(hl.tops).toBe(1);                                             // 3.4.4: todo en una sola línea
  }
  // 1 y 2 tramos: una sola línea en el historial en móvil
  await page.setViewportSize({ width: 360, height: 640 });
  await page.evaluate(() => { const R = window.Eventos.state; R.run.events.push({ id: 'x1', at: 1000, level: 'media', label: 'A ❄❄ · C ❄', text: 'Etapa 1 (Viernes): A ❄❄ · C ❄', icon: 'snow', kind: 'clima', etapa: 1, tramos: [{ t: 'A', nivel: 'media' }, { t: 'C', nivel: 'baja' }] }); window.Eventos.catchUp && 0; });
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await expect.poll(async () => page.locator('#history li').count()).toBeGreaterThanOrEqual(2);
  const dos = await page.evaluate(() => { const li = [...document.querySelectorAll('#history li')].find(l => l.querySelectorAll('.tl').length === 2); const t = [...li.querySelectorAll('.tl')].map(e => Math.round(e.getBoundingClientRect().top)); return new Set(t).size; });
  expect(dos).toBe(1);
});
test('3.4.4: sin símbolo grande de copo en la tarjeta ni en el historial; cada aviso del historial en una sola línea, también con 3 tramos de intensidad alta, a 360/375/390 px', async ({ page }) => {
  await prep(page, { seed: SEEDS.seco }); await page.goto('./'); await loadRally(page);
  await startStage(page, { h: 0, m: 30 });
  const tr = n => ['A', 'B', 'C'].slice(0, n).map(t => ({ t, nivel: 'alta' }));
  await page.evaluate(([a, b]) => { const R = window.Eventos.state, mk = (id, at, tramos) => ({ id, at, level: 'alta', label: tramos.map(t => t.t + ' ❄❄❄').join(' · '), text: 'Etapa 1 (Viernes): x', icon: 'snow', kind: 'clima', etapa: 1, tramos });
    R.run.events.push(mk('h1', 1000, a), mk('h2', 2000, b)); }, [tr(3), tr(1)]);
  await expect.poll(async () => page.locator('#history li').count()).toBe(2);
  expect(await lines(page.locator('#history li').first())).toEqual(['A ❄❄❄']);   // el más reciente (1 tramo) arriba
  expect(await lines(page.locator('#history li').nth(1))).toEqual(['A ❄❄❄', 'B ❄❄❄', 'C ❄❄❄']);
  // nada de símbolo grande: ni icono decorativo en el historial ni en la tarjeta ni en la lista de últimas
  await expect(page.locator('#history svg, #history .hi, #current svg, #current .cicon, #stageLog svg')).toHaveCount(0);
  await expect(page.locator('#history li').first().locator('time')).toContainText('E1 ');            // la parte azul de la izquierda (hora) se mantiene
  await expect(page.locator('#current .ctext .tl')).toHaveCount(1);
  for (const [w, h] of [[360, 640], [375, 667], [390, 844], [1280, 800]]) {
    await page.setViewportSize({ width: w, height: h });
    const m = await page.evaluate(() => { const li = [...document.querySelectorAll('#history li')].find(l => l.querySelectorAll('.tl').length === 3), hl = li.querySelector('.hl'), tm = li.querySelector('time').getBoundingClientRect(), L = li.getBoundingClientRect();
      const t = [...li.querySelectorAll('.tl')].map(e => e.getBoundingClientRect());
      return { tops: new Set(t.map(r => Math.round(r.top))).size, timeTop: Math.round(tm.top), tlTop: Math.round(t[0].top), right: Math.max(...t.map(r => r.right)), liRight: L.right, clip: hl.scrollWidth - hl.clientWidth, h: L.height, over: document.documentElement.scrollWidth - innerWidth, txt: li.textContent.replace(/\s+/g, ' ').trim() }; });
    expect(m.tops, `${w}px: una línea`).toBe(1);
    expect(Math.abs(m.timeTop - m.tlTop)).toBeLessThan(8);          // hora y tramos en la misma fila
    expect(m.clip, `${w}px: sin recorte (la elipsis es solo el último recurso)`).toBeLessThanOrEqual(0);
    expect(m.right).toBeLessThanOrEqual(m.liRight); expect(m.over).toBeLessThanOrEqual(0); expect(m.h).toBeLessThan(48);
    expect(m.txt).toMatch(/^E1 \d\d:\d\d:\d\dA❄❄❄.*B❄❄❄.*C❄❄❄/);
  }
  // en una pantalla muy estrecha no desborda nunca (elipsis como último recurso)
  await page.setViewportSize({ width: 320, height: 568 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.evaluate(() => [...document.querySelectorAll('#history li')].every(l => { const hl = l.querySelector('.hl'), c = getComputedStyle(hl); return c.whiteSpace === 'nowrap' && c.textOverflow === 'ellipsis' && hl.getBoundingClientRect().right <= l.getBoundingClientRect().right; }))).toBe(true);
});
test('leer los tramos de avisos de otras versiones (texto 3.3.0 «Nieve tramos…», compacto, y sin tramos)', async ({ page }) => {
  await prep(page, { seed: SEEDS.seco }); await page.goto('./');
  const T = lab => page.evaluate(l => window.Eventos.tramosOf({ label: l }), lab);
  expect(await T('A ❄❄ · C ❄')).toEqual([{ t: 'A', nivel: 'media' }, { t: 'C', nivel: 'baja' }]);
  expect(await T('Nieve tramo B. Alta')).toEqual([{ t: 'B', nivel: 'alta' }]);
  expect(await T('Nieve tramos A. Media + C. Baja')).toEqual([{ t: 'A', nivel: 'media' }, { t: 'C', nivel: 'baja' }]);
  expect(await T('Nieve tramos A, B y C. Alta')).toEqual(['A', 'B', 'C'].map(t => ({ t, nivel: 'alta' })));
  expect(await T('Nieve tramos A y C. Baja')).toEqual(['A', 'C'].map(t => ({ t, nivel: 'baja' })));
  expect(await T('Nevada alta')).toBeNull();                                              // avisos 3.0–3.2: se muestra su texto
  expect(await page.evaluate(() => window.Eventos.tramosHTML({ label: 'Nevada alta' }))).toBe('Nevada alta');
});

test('3.4.4 el plan de la etapa respeta 15 min entre nevadas: etapa corta → solo las que caben, y no las que caerían a menos de 15 min', async ({ page }) => {
  const seed = (() => { for (let s = 1; s < 200000; s++) { if (M.parte(s, 3)[0] < 80) continue; const lg = M.etapa(s, 1, M.parte(s, 3)[0], [3, 3], 600 * 60000); if (lg.nevadas.filter(x => x.f > 0).length >= 3) return s; } throw new Error('sin semilla'); })();
  await prep(page, { seed }); await page.goto('./'); await loadRally(page);
  await startStage(page, { h: 0, m: 20, go: false });
  const plan = await page.evaluate(() => window.Eventos.state.run.plan), D = 20 * 60000;
  const res = M.etapa(seed, 1, M.parte(seed, 3)[0], [3, 3], D);
  expect(plan.map(e => e.at)).toEqual(res.nevadas.map(x => Math.round(x.f * D)));
  expect(plan.map(e => e.label)).toEqual(res.nevadas.map(x => x.compacto));
  const dur = plan.filter(e => e.at > 0).map(e => e.at);
  expect(dur.length).toBeLessThanOrEqual(2); expect(dur.length).toBeGreaterThan(0);
  for (let i = 1; i < dur.length; i++) expect(dur[i] - dur[i - 1]).toBeGreaterThanOrEqual(15 * 60000);
  expect(dur[0]).toBeGreaterThanOrEqual(1000); expect(dur.at(-1)).toBeLessThanOrEqual(D);
});
test('etapa que empieza seca: NO NIEVA y más tarde puede nevar; sin nieve: no nieva en toda la etapa', async ({ page }) => {
  await prep(page, { seed: SEEDS.secoLuego, clock: true }); await page.goto('./'); await loadRally(page);
  const res = M.etapa(SEEDS.secoLuego, 1, M.parte(SEEDS.secoLuego, 3)[0], [3, 3], 3600e3);
  await startStage(page, { h: 1, m: 0 });
  await expect(page.locator('#startRes')).toHaveText('Comienzo de etapa: NO NIEVA');
  await expect(page.locator('#goBtn')).toBeHidden();
  await expect(page.locator('#current .ctext')).toHaveText('No nieva al comienzo');
  await page.clock.runFor(Math.round(res.nevadas[0].f * 60 * MIN) + 2000);
  expect(await lines(page.locator('#current .ctext'))).toEqual(expLines(res.nevadas[0]));
  expect(await lines(page.locator('#stageLog li').first())).toEqual(expLines(res.nevadas[0]));
});


// Botones de etapa visibles en la cabecera fija, sin hacer scroll; el parte sigue visible debajo (sin desplegables).
async function assertStickyCtrls(page) {
  await expect(page.locator('#parteBox')).toBeVisible(); await expect(page.locator('#race details')).toHaveCount(0);
  for (const s of ['#pauseBtn', '#endStageBtn']) {
    const btn = page.locator(s);
    await expect(btn).toBeVisible();
    const box = await btn.boundingBox();
    expect(box, s + ' sin caja').toBeTruthy();
    expect(box.y, s + ' por encima del viewport').toBeGreaterThanOrEqual(0);
    expect(box.y + box.height, s + ' exige scroll').toBeLessThanOrEqual(await page.evaluate(() => innerHeight));
    expect(await btn.evaluate(el => !!el.closest('#stageSticky')), s + ' debe estar en la cabecera fija').toBe(true);
  }
}


test('3.4.4: los avisos de pantalla bloqueada, «Mantener pantalla encendida» y las notificaciones van al final, debajo del historial', async ({ page }) => {
  await prep(page, { seed: SEEDS.seco }); await page.goto('./'); await loadRally(page);
  const ids = ['#bgWarn', '#wakeToggle', '#pushOk', '#pushRowRace', '#notifBtn', '#notifStatusRace'];
  const pos = await page.evaluate(ids => { const q = s => document.querySelector(s), h = q('#history'), n = q('#newBtn'), all = [...q('#race').querySelectorAll('*')];
    return { histAntes: ids.map(s => !!(h.compareDocumentPosition(q(s)) & Node.DOCUMENT_POSITION_FOLLOWING)), newAntes: ids.map(s => !!(n.compareDocumentPosition(q(s)) & Node.DOCUMENT_POSITION_FOLLOWING)),
      ultimo: all.filter(e => ids.includes('#' + e.id)).length, bgTop: q('#bgWarn').getBoundingClientRect().top, histBottom: h.getBoundingClientRect().bottom, wakeTop: q('#wakeToggle').getBoundingClientRect().top }; }, ids);
  expect(pos.histAntes).toEqual(ids.map(() => true));  // todos después del historial
  expect(pos.newAntes).toEqual(ids.map(() => true));   // y de «Nuevo rally»: abajo del todo
  expect(pos.bgTop).toBeGreaterThanOrEqual(pos.histBottom); expect(pos.wakeTop).toBeGreaterThan(pos.bgTop);
  // arriba, tras el nombre y el parte, ya no hay avisos de pantalla bloqueada antes del historial
  const antes = await page.evaluate(() => { const h = document.querySelector('#history'); return [...document.querySelectorAll('#race > *')].filter(e => h.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_PRECEDING && /bloquead|encendida|notificaciones/i.test(e.textContent) && !e.contains(h) && !e.querySelector('#moreInner') ).map(e => e.id || e.tagName); });
  expect(antes).toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('3.4.4: el parte se ve siempre (antes, durante y después de publicar) y es compacto: los 3 recuadros en una fila en 390 px y en escritorio', async ({ page }) => {
  await prep(page, { seed: SEEDS.seco }); await page.goto('./'); await loadRally(page);
  const p = M.parte(SEEDS.seco, 3);
  const medir = () => page.evaluate(() => { const li = [...document.querySelectorAll('#parte li')].map(e => e.getBoundingClientRect()), box = document.querySelector('#parteBox').getBoundingClientRect();
    return { tops: li.map(r => Math.round(r.top)), lefts: li.map(r => r.left), rights: li.map(r => r.right), box: [box.left, box.right, box.height], over: document.documentElement.scrollWidth - innerWidth, vis: getComputedStyle(document.querySelector('#parteBox')).display !== 'none' }; });
  for (const [w, h] of [[390, 844], [375, 667], [1280, 800]]) {
    await page.setViewportSize({ width: w, height: h });
    const m = await medir();
    expect(m.vis).toBe(true); expect(m.over).toBeLessThanOrEqual(0);
    expect(new Set(m.tops).size).toBe(1);                                    // una sola fila
    expect(m.lefts[0]).toBeGreaterThanOrEqual(m.box[0]); expect(m.rights[2]).toBeLessThanOrEqual(m.box[1]);
    expect(m.box[2]).toBeLessThan(w < 500 ? 330 : 300);                      // tarjeta compacta (con sus 3 botones)
  }
  await page.setViewportSize({ width: 390, height: 844 });
  for (let i = 0; i < 3; i++) await expect(page.locator('#parte li').nth(i).locator('b')).toHaveText(p[i] + ' %');
  await expect(page.locator('#parteTag')).toHaveText('Borrador');
  // al publicar queda visible, con «Compartir parte»; sin «Otro parte» ni «Marcar como publicado»
  await publishParte(page);
  await expect(page.locator('#parteBox')).toBeVisible(); await expect(page.locator('#parteTag')).toHaveText('Publicado');
  await expect(page.locator('#shareParteBtn')).toBeVisible(); await expect(page.locator('#rerollBtn')).toBeHidden(); await expect(page.locator('#publishBtn')).toBeHidden();
  // durante la etapa sigue visible (sin desplegar nada), con la etapa en curso marcada
  await startStage(page, { h: 0, m: 30 });
  await expect(page.locator('#parteBox')).toBeVisible(); await expect(page.locator('#shareParteBtn')).toBeVisible();
  await expect(page.locator('#parte li.st-en-curso')).toHaveCount(1); await expect(page.locator('#parte li').first()).toContainText('en curso');
  await expect(page.locator('#race details')).toHaveCount(0);
  const o = await medir(); expect(o.over).toBeLessThanOrEqual(0); expect(new Set(o.tops).size).toBe(1);
  expect(await page.evaluate(() => document.querySelector('#parteBox').getBoundingClientRect().top > document.querySelector('#stageSticky').getBoundingClientRect().bottom - 1)).toBe(true); // debajo del crono, no escondido
  accept(page); await page.click('#endStageBtn');
  await expect(page.locator('#parte li').first()).toContainText('terminada'); await expect(page.locator('#parteBox')).toBeVisible();
});
test('no se puede empezar una etapa hasta publicar el parte', async ({ page }) => {
  await prep(page, { seed: SEEDS.seco }); await page.goto('./'); await loadRally(page);
  await expect(page.locator('#parteTag')).toHaveText('Borrador');
  await expect(page.locator('#nextBtn')).toBeVisible();
  await expect(page.locator('#nextBtn')).toBeDisabled();
  await expect(page.locator('#startNeedPub')).toHaveText('Publica el parte para poder empezar');
  await expect(page.locator('#startNeedPub')).toBeVisible();
  await page.click('#nextBtn', { force: true });
  await expect(page.locator('#startDlg')).toHaveJSProperty('open', false);
  expect(await page.evaluate(() => window.Eventos.startStage(1, 60 * 1000))).toBe(false);
  expect(await page.evaluate(() => window.Eventos.state.run)).toBeNull();
  await publishParte(page);
  await expect(page.locator('#nextBtn')).toBeEnabled();
  await expect(page.locator('#startNeedPub')).toBeHidden();
  await startStage(page, { h: 0, m: 10 });
  await expect(page.locator('#stage')).toBeVisible();
});

test('sin nieve al comienzo: Pausa y Finalizar etapa se ven junto al crono, sin scroll ni desplegar el parte', async ({ page }) => {
  await prep(page, { seed: SEEDS.seco }); await page.goto('./'); await loadRally(page);
  await startStage(page, { h: 0, m: 30 });
  await expect(page.locator('#goBtn')).toBeHidden();
  await expect(page.locator('#current .ctext')).toHaveText('No nieva al comienzo');
  await expect(page.locator('#elapsed')).toHaveText('00:00:00');
  await assertStickyCtrls(page);
  await expect(page.locator('#pauseBtn')).toBeEnabled();
});

test('con nieve al comienzo, tras Arrancar: Pausa y Finalizar etapa se ven junto al crono, sin scroll ni desplegar el parte', async ({ page }) => {
  await prep(page, { seed: SEEDS.inicio2 }); await page.goto('./'); await loadRally(page);
  await startStage(page, { h: 0, m: 30, go: false });
  await expect(page.locator('#goBtn')).toBeVisible();
  await expect(page.locator('#current .ctext .tl').first()).toBeVisible();
  // durante la espera también están a la vista (Pausa, inactiva); Finalizar sí se puede usar
  await assertStickyCtrls(page);
  await expect(page.locator('#pauseBtn')).toBeDisabled();
  await page.click('#goBtn');
  await expect(page.locator('#goBtn')).toBeHidden();
  await assertStickyCtrls(page);
  await expect(page.locator('#pauseBtn')).toBeEnabled();
});

test('etapa sin nieve, finalizar etapa (con confirmación), siguiente etapa y fin de todas', async ({ page }) => {
  await prep(page, { seed: SEEDS.seco, clock: true }); await page.goto('./'); await loadRally(page);
  await startStage(page, { h: 0, m: 30 });
  await expect(page.locator('#startRes')).toHaveText('Comienzo de etapa: NO NIEVA');
  await page.clock.runFor(31 * MIN);
  await expect(page.locator('#history li')).toHaveText(['Sin nevadas todavía']);
  await expect(page.locator('#stageTitle')).toHaveText(/Etapa 1 · Viernes · terminada/);
  await expect(page.locator('#nextBtn')).toHaveText('Comienzo etapa 2 · Sábado');
  await startStage(page);
  page.once('dialog', d => d.dismiss()); await page.click('#endStageBtn');
  await expect(page.locator('#endStageBtn')).toBeVisible();
  page.once('dialog', d => d.accept()); await page.click('#endStageBtn');
  await expect(page.locator('#parte li').nth(1)).toContainText('terminada');
  await startStage(page);
  accept(page); await page.click('#endStageBtn');
  await expect(page.locator('#nextBtn')).toBeHidden(); await expect(page.locator('#allDone')).toBeVisible();
  expect((await state(page)).done.map(d => d.n)).toEqual([1, 2]);
});

test('determinista por rally: dos móviles con la misma semilla obtienen la misma etapa', async ({ browser }) => {
  const plans = [];
  for (let k = 0; k < 2; k++) {
    const c = await browser.newContext(); const p = await c.newPage();
    await prep(p, { seed: SEEDS.inicio2 }); await p.goto('./'); await loadRally(p); await startStage(p, { h: 2, m: 0 });
    plans.push((await state(p)).run.plan); await c.close();
  }
  expect(plans[1]).toEqual(plans[0]);
  expect(plans[0][0]).toMatchObject({ at: 0, icon: 'snow', kind: 'clima', etapa: 1 });
});

test('Nuevo rally: siempre disponible, con confirmación; ✕ y Atrás también preguntan', async ({ page }) => {
  await prep(page); await page.goto('./'); await loadRally(page);
  page.once('dialog', d => { expect(d.message()).toContain('Se borrará este rally'); d.dismiss(); }); await page.click('#newBtn');
  await expect(page.locator('#race')).toBeVisible();
  page.once('dialog', d => d.dismiss()); await page.click('#raceClose'); await expect(page.locator('#race')).toBeVisible();
  page.once('dialog', d => d.dismiss()); await page.goBack(); await expect(page.locator('#race')).toBeVisible();
  page.once('dialog', d => d.accept()); await page.goBack(); await expect(page.locator('#setup')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('eventos.rally.v3'))).toBeNull();
  await loadRally(page);
  page.once('dialog', d => d.accept()); await page.click('#newBtn'); await expect(page.locator('#setup')).toBeVisible();
});

test('diálogos: Ayuda y Comienzo de etapa se cierran con ✕, Atrás y fondo', async ({ page }) => {
  await prep(page); await page.goto('./');
  await page.click('#helpBtn'); await expect(page.locator('#help')).toHaveJSProperty('open', true);
  await page.goBack(); await expect(page.locator('#help')).toHaveJSProperty('open', false);
  await page.click('#helpBtn'); await page.mouse.click(3, 3); await expect(page.locator('#help')).toHaveJSProperty('open', false);
  await page.click('#helpBtn'); await page.click('#helpClose'); await expect(page.locator('#help')).toHaveJSProperty('open', false);
  await loadRally(page); await publishParte(page);
  await page.click('#nextBtn'); await page.click('#startClose'); await expect(page.locator('#startDlg')).toHaveJSProperty('open', false);
  await page.click('#nextBtn'); await page.goBack(); await expect(page.locator('#startDlg')).toHaveJSProperty('open', false); await expect(page.locator('#race')).toBeVisible();
  await page.click('#nextBtn'); await page.click('#startCancel'); await expect(page.locator('#startDlg')).toHaveJSProperty('open', false);
  expect((await state(page)).run).toBeNull();
  await page.click('#helpBtn'); await page.goBack(); await expect(page.locator('#help')).toHaveJSProperty('open', false); await expect(page.locator('#race')).toBeVisible();
});

test('duración de la etapa: validación y límites (máx. 48:00)', async ({ page }) => {
  await prep(page); await page.goto('./'); await loadRally(page); await publishParte(page);
  await page.click('#nextBtn');
  await page.fill('#hours', '0'); await page.fill('#minutes', '0'); await page.click('#startGo'); await expect(page.locator('#startErr')).toHaveText('Indica una duración');
  await page.fill('#hours', '1.5'); await page.click('#startGo'); await expect(page.locator('#startErr')).toContainText('enteros');
  await page.fill('#hours', '75'); await page.locator('#hours').blur(); await expect(page.locator('#hours')).toHaveValue('48');
  await page.fill('#minutes', '75'); await page.locator('#minutes').blur(); await expect(page.locator('#minutes')).toHaveValue('59');
  await page.click('#startGo'); await expect(page.locator('#startErr')).toContainText('48 h');
  await page.fill('#minutes', '0'); await page.click('#startGo');
  await expect(page.locator('#remaining')).toHaveText(/^4[78]:/);
});

test('XSS: el nombre del rally y los datos guardados se escapan y no ejecutan', async ({ page }) => {
  await prep(page); await page.goto('./');
  const evil = '<img src=x onerror="window.__x=1">';
  await loadRally(page, evil);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__x)).toBeUndefined();
  await expect(page.locator('#rallyName')).toContainText('<img');
  expect(await page.locator('#race img').count()).toBe(0);
  expect(await page.locator('#race img').count()).toBe(0);
  await page.reload(); await page.waitForTimeout(200);
  expect(await page.evaluate(() => window.__x)).toBeUndefined(); expect(await page.locator('#race img').count()).toBe(0);
});

test('estado guardado inválido se descarta; el de la versión 2.0 (eventos.race.v1) no se toca', async ({ page }) => {
  await prep(page); await page.goto('./');
  await page.evaluate(() => { localStorage.setItem('eventos.rally.v3', '{"v":3,"rally":1}'); localStorage.setItem('eventos.race.v1', '{"de":"v2"}'); });
  await page.reload(); await expect(page.locator('#setup')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('eventos.race.v1'))).toBe('{"de":"v2"}');
});

test('fuera pinchazos, tramos simultáneos, tipo, frecuencia y ajustes', async ({ page }) => {
  await prep(page); await page.goto('./'); await loadRally(page);
  const html = await page.content(), js = await (await page.request.get('app.js')).text(), sw = await (await page.request.get('sw.js')).text();
  for (const s of ['Pinchazo', 'pinchazo', 'Reventón', 'Tramos simultáneos', 'Frecuencia', 'suave', 'moderada', 'intensa', 'setBtn', 'Ajustes']) { expect(html).not.toContain(s); expect(js).not.toContain(s); }
  expect(sw).not.toContain('pinchazos');
  await expect(page.locator('#setBtn')).toHaveCount(0);
});

test('accesibilidad: región viva, nombres y campo de nombre con etiqueta', async ({ page }) => {
  await prep(page); await page.goto('./');
  await expect(page.locator('#rallyNameIn')).toHaveAccessibleName(/Nombre del rally/); await expect(page.locator('#createBtn')).toHaveAccessibleName('Crear rally');
  await expect(page.locator('#current')).toHaveAttribute('aria-live', 'assertive');
  await loadRally(page); await expect(page.locator('#raceClose')).toHaveAccessibleName(/Cerrar rally/);
  await publishParte(page);
  await page.click('#nextBtn'); await expect(page.locator('#hours')).toHaveAccessibleName(/Horas|Duración/);
  await expect(page.locator('#startClose')).toHaveAccessibleName('Cerrar');
});

test('estado de notificaciones: denegado / no soportado / iPhone sin instalar / concedido', async ({ browser }, ti) => {
  test.skip(ti.project.name === 'webkit-iphone13', 'iPhone en Safari sin instalar no tiene notificaciones (cubierto por el aviso de iPhone)');
  const mk = async (init, ua) => { const c = await browser.newContext(ua ? { userAgent: ua, viewport: { width: 390, height: 844 } } : {}); const p = await c.newPage(); await p.addInitScript(() => localStorage.setItem('eventos.api', 'off')); if (init) await p.addInitScript(init); await p.goto('./'); return [c, p]; };
  let [c, p] = await mk(() => { Object.defineProperty(Notification, 'permission', { get: () => 'denied' }); });
  await expect(p.locator('#notifStatus')).toContainText('bloqueadas'); await c.close();
  [c, p] = await mk(() => { delete window.Notification; });
  await expect(p.locator('#notifStatus')).toContainText('no admite'); await c.close();
  [c, p] = await mk(null, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1');
  await expect(p.locator('#notifStatus')).toContainText('Añadir a pantalla de inicio'); await c.close();
  [c, p] = await mk(() => { Object.defineProperty(Notification, 'permission', { get: () => 'granted' }); });
  await expect(p.locator('#notifStatus')).toBeHidden(); await c.close();
});

test('el comienzo suena un timbre corto (nieve o no); las nevadas de durante la etapa, la alarma fuerte', async ({ page, browser }) => {
  await prep(page, { seed: SEEDS.seco, clock: true }); await page.goto('./'); await loadRally(page);
  await page.evaluate(() => window.Eventos.clearSounds());
  await startStage(page, { h: 0, m: 10 });
  expect(await page.evaluate(() => window.Eventos.sounds)).toEqual(['chime']); // no nieva al comienzo: solo el timbre
  const ctx = await browser.newContext(); const p = await ctx.newPage();
  await prep(p, { seed: SEEDS.inicio2, clock: true }); await p.goto('./'); await loadRally(p);
  await p.evaluate(() => window.Eventos.clearSounds());
  await startStage(p, { h: 0, m: 10, go: false });
  expect(await p.evaluate(() => window.Eventos.sounds)).toEqual(['chime']); // nieva al comienzo: también el timbre, no la alarma
  await p.click('#goBtn');
  expect(await p.evaluate(() => window.Eventos.sounds)).toEqual(['chime']); // arrancar el crono no vuelve a sonar
  const at = await p.evaluate(() => (window.Eventos.state.run.plan.find(e => e.at > 0) || {}).at);
  expect(at).toBeGreaterThan(0);
  await p.clock.runFor(at + 1000);
  expect(await p.evaluate(() => window.Eventos.sounds)).toEqual(['chime', 'alarm']);
  await ctx.close();
});

test('un rally guardado por un invitado de 3.0–3.1 (sin semilla) puede controlarlo tras actualizar', async ({ page }) => {
  await prep(page, { seed: SEEDS.seco }); await page.goto('./'); await loadRally(page);
  await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('eventos.rally.v3')); s.seed = null; s.sync = { role: 'guest', code: 'ABCDEF', off: 0, status: 'ok' }; s.publicado = true; localStorage.setItem('eventos.rally.v3', JSON.stringify(s)); });
  await page.reload(); await expect(page.locator('#race')).toBeVisible();
  expect(await page.evaluate(() => Number.isInteger(window.Eventos.state.seed))).toBe(true);
  for (const s of ['#nextBtn', '#newBtn']) await expect(page.locator(s)).toBeVisible();
  await expect(page.locator('#nextBtn')).toBeEnabled();
});

test('notificación con etiqueta única por nevada y aviso de móvil bloqueado', async ({ page }, ti) => {
  test.skip(ti.project.name === 'webkit-iphone13', 'iPhone en Safari sin instalar no tiene notificaciones');
  await page.addInitScript(() => { Object.defineProperty(Notification, 'permission', { get: () => 'granted' }); });
  await prep(page, { seed: SEEDS.inicio2, clock: true }); await page.goto('./');
  await page.evaluate(async () => { const reg = await navigator.serviceWorker.ready; window.__n = []; reg.showNotification = (t, o) => { window.__n.push([t, o.tag, o.body]); return Promise.resolve(); }; });
  await loadRally(page); await expect(page.locator('#bgWarn')).toContainText('bloqueado');
  await startStage(page, { h: 0, m: 5 });
  const lastAt = await page.evaluate(() => window.Eventos.state.run.plan.at(-1).at);
  await page.clock.runFor(lastAt + 2000);
  const n = await page.evaluate(() => window.__n), res = M.etapa(SEEDS.inicio2, 1, M.parte(SEEDS.inicio2, 3)[0], [3, 3], 5 * 60e3);
  expect(n.length).toBe(res.nevadas.length);
  expect(new Set(n.map(x => x[1])).size).toBe(n.length);
  expect(n[0][0]).toBe(`❄ Comienzo etapa 1 · ${res.nevadas[0].compacto}`);
  expect(n[1][0]).toBe(`❄ Etapa 1 (Viernes): ${res.nevadas[1].compacto}`); expect(n[0][2]).toBe('Etapa 1 · al comienzo');
  expect(n.slice(1).every(x => /^❄ /.test(x[0]) && !x[0].includes('Comienzo'))).toBe(true);
});

for (const [w, h] of [[390, 844], [1280, 800]]) test(`layout ${w}x${h} sin desbordes y sin errores de consola`, async ({ browser }) => {
  const c = await browser.newContext({ viewport: { width: w, height: h } }); const p = await c.newPage(); const errs = [];
  p.on('console', m => m.type() === 'error' && errs.push(m.text())); p.on('pageerror', e => errs.push(e.message));
  await prep(p, { seed: SEEDS.inicio2 }); await p.goto('./'); await p.waitForTimeout(300);
  const noOverflow = () => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  expect(await noOverflow()).toBe(true);
  await p.fill('#rallyNameIn', 'Rally con un nombre bastante largo para probar el desborde 123456789'); expect(await noOverflow()).toBe(true);
  await p.click('#createBtn'); expect(await noOverflow()).toBe(true);
  await startStage(p); expect(await noOverflow()).toBe(true);
  expect(await noOverflow()).toBe(true);
  const cb = await p.locator('#raceClose').boundingBox(); expect(cb.x + cb.width).toBeLessThanOrEqual(w);
  for (const s of ['#pauseBtn', '#endStageBtn', '#shareParteBtn', '#newBtn']) await expect(p.locator(s)).toBeVisible();
  await p.click('#helpBtn'); const hb = await p.locator('#helpClose').boundingBox(); expect(hb.y).toBeGreaterThanOrEqual(0);
  expect(errs).toEqual([]); await c.close();
});

// ---- service worker y copia congelada de 2.0.0 en /v2/ ----
test('service worker: versión coherente, solo borra sus cachés «eventos-» y no toca /v2/', async ({ page }) => {
  await prep(page); await page.goto('./');
  const sw = await (await page.request.get('sw.js')).text(), v = sw.match(/'eventos-v(\d+\.\d+\.\d+)'/)[1];
  expect(v).toBe('3.4.4');
  const html = await (await page.request.get('./')).text();
  for (const f of ['app.js', 'style.css', 'modelo.js']) expect(html).toContain(f + '?v=' + v);
  expect(html).toContain('name="app-version" content="' + v + '"');
  expect(sw).not.toContain('xlsx.js'); expect(sw).toContain("'app.js','modelo.js'");
  expect(html).not.toContain('xlsx.js');
  const vm = require('vm');
  const run = url => { const h = {}; let responded = false;
    vm.runInNewContext(sw, { self: { addEventListener: (t, f) => { h[t] = f; }, registration: { scope: 'https://x.github.io/eventos/' } }, caches: {}, location: { origin: 'https://x.github.io', href: 'https://x.github.io/eventos/sw.js' }, Request: class {}, fetch: () => new Promise(() => {}), URL });
    h.fetch({ request: { method: 'GET', url, mode: 'navigate' }, respondWith: () => { responded = true; } }); return responded; };
  expect(run('https://x.github.io/eventos/')).toBe(true);
  expect(run('https://x.github.io/eventos/v2/')).toBe(false);
  expect(run('https://x.github.io/eventos/v2/app.js')).toBe(false);
});

test('copia congelada de 2.0.0 en /v2/: funciona con su propio service worker y caché, sin chocar con 3.4.4', async ({ page }) => {
  await prep(page); await page.goto('./'); await page.evaluate(() => navigator.serviceWorker.ready);
  await page.goto('v2/');
  await expect(page.locator('meta[name=app-version]')).toHaveAttribute('content', '2.0.0');
  await expect(page.locator('#startBtn')).toBeVisible(); await expect(page.locator('.seg[data-name=type]')).toBeVisible();
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration('./'))?.scope || '').catch(() => ''), { timeout: 15000 }).toMatch(/\/v2\/$/);
  await expect.poll(() => page.evaluate(() => caches.keys()).catch(() => []), { timeout: 15000 }).toEqual(expect.arrayContaining(['eventos2-v2.0.0', 'eventos-v3.4.4']));
  await page.waitForLoadState('load'); await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller).catch(() => false), { timeout: 15000 }).toBe(true);
  // la 2.0 sigue funcionando (rally local)
  await page.fill('#hours', '0'); await page.fill('#minutes', '5'); await page.click('#startBtn'); await expect(page.locator('#race')).toBeVisible();
  await page.goto('./'); await expect(page.locator('#setup')).toBeVisible(); // la 3.0 no ve el rally de la 2.0
  await page.reload();
  await expect.poll(() => page.evaluate(() => caches.keys()).catch(() => []), { timeout: 15000 }).toEqual(expect.arrayContaining(['eventos2-v2.0.0', 'eventos-v3.4.4']));
  await page.waitForLoadState('load'); await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller).catch(() => false), { timeout: 15000 }).toBe(true);
  const v2sw = await (await page.request.get('v2/sw.js')).text();
  expect(v2sw).toContain("const CACHE = 'eventos2-v2.0.0'"); expect(v2sw).toContain("k.startsWith('eventos2-')");
});
