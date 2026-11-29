// Ayudas de las pruebas de navegador de 3.1.0 (Excel sintético).
const { expect } = require('@playwright/test');
const { makeXlsx } = require('./excel.js');
const M = require('../../modelo.js');
// Antes de page.goto: semilla fija (resultado conocido) y, si se pide, reloj simulado.
async function prep(page, { seed, clock = false, api = null, poll } = {}) {
  if (clock) await page.clock.install({ time: new Date('2026-12-04T09:00:00') });
  await page.addInitScript(([s, a, p]) => {
    if (s != null) window.__EVENTOS_TEST_SEED = s;
    if (a) localStorage.setItem('eventos.api', a);
    if (p) localStorage.setItem('eventos.poll', String(p));
  }, [seed ?? null, api, poll ?? null]);
}
async function loadExcel(page, path = makeXlsx().path) {
  await page.setInputFiles('#fileIn', path);
  await expect(page.locator('#load')).toHaveJSProperty('open', true);
}
async function loadRally(page, path) {
  await loadExcel(page, path);
  await page.click('#loadGo');
  await expect(page.locator('#race')).toBeVisible();
}
async function publishParte(page) {
  if (await page.locator('#publishBtn').isVisible()) {
    page.once('dialog', d => d.accept());
    await page.click('#publishBtn');
    await expect(page.locator('#parteTag')).toHaveText('Publicado');
  }
}
async function startStage(page, { h = 0, m = 1, go = true } = {}) {
  await publishParte(page);
  await expect(page.locator('#nextBtn')).toBeEnabled();
  await page.click('#nextBtn');
  await expect(page.locator('#startDlg')).toHaveJSProperty('open', true);
  await page.fill('#hours', String(h)); await page.fill('#minutes', String(m));
  await page.click('#startGo');
  await expect(page.locator('#stage')).toBeVisible();
  if (go && await page.locator('#goBtn').isVisible()) await page.click('#goBtn');
}
async function openMore(page) {
  const box = page.locator('#moreBox');
  if (!await box.evaluate(el => el.open)) await page.locator('#moreSum').click();
  await expect(box).toHaveJSProperty('open', true);
}
// Semillas con resultados conocidos para la etapa 1 de un rally de 3 etapas.
function findSeed(pred, from = 1) { for (let s = from; s < 500000; s++) { const p = M.parte(s, 3), e = M.etapa(s, 1, p[0]); if (pred(e, p, s)) return s; } throw new Error('sin semilla'); }
const SEEDS = {
  seco: findSeed(e => !e.nieve),
  inicio2: findSeed(e => e.inicio && e.nevadas.length >= 2 && e.nevadas[1].f >= 0.04 && e.nevadas[1].f < 0.17 && (!e.nevadas[2] || e.nevadas[2].f >= 0.3)),
  segunda: findSeed(e => e.nevadas.some(x => x.f > 0.6) && e.nevadas.some(x => x.f > 0 && x.f < 0.45)),
  secoLuego: findSeed(e => e.nieve && !e.inicio && e.nevadas[0].f >= 0.04 && e.nevadas[0].f < 0.17)
};
// Líneas «A ❄❄» (letra + copos) de un aviso: una por tramo, de la tarjeta, la lista o el historial.
const lines = async loc => loc.locator('.tl').evaluateAll(els => els.map(e => e.querySelector('.tlt').textContent + ' ' + e.querySelector('.tlf').textContent));
const expLines = x => x.tramos.map(t => t.t + ' ' + M.copos(t.nivel));
module.exports = { lines, expLines, prep, loadExcel, loadRally, startStage, publishParte, openMore, SEEDS, M, makeXlsx };
