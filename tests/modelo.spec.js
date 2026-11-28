// 3.0.0: modelo de nieve (Monte Carlo con semillas fijas: siempre el mismo resultado).
const { test, expect } = require('@playwright/test');
const M = require('../modelo.js');
test.beforeEach(({}, ti) => test.skip(ti.project.name !== 'chromium-pixel7', 'prueba de Node: basta un proyecto'));
const N = 30000, seeds = Array.from({ length: N }, (_, i) => M.mix(20261128, i));

test('determinista: misma semilla y etapa = mismo parte y mismo resultado; otra etapa, otro sorteo', () => {
  expect(M.parte(42, 3)).toEqual(M.parte(42, 3));
  expect(M.etapa(42, 2, 70)).toEqual(M.etapa(42, 2, 70));
  let distinto = 0; for (const s of seeds.slice(0, 500)) if (JSON.stringify(M.etapa(s, 1, 50)) !== JSON.stringify(M.etapa(s, 2, 50))) distinto++;
  expect(distinto).toBeGreaterThan(300);
});
test('parte: múltiplos de 10 entre 10 y 90, repartidos por igual', () => {
  const c = {}; for (const s of seeds) for (const p of M.parte(s, 3)) c[p] = (c[p] || 0) + 1;
  expect(Object.keys(c).map(Number).sort((a, b) => a - b)).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90]);
  for (const k in c) expect(Math.abs(c[k] / (3 * N) - 1 / 9)).toBeLessThan(0.01);
});
for (const p of [10, 20, 30, 40, 50, 60, 70, 80, 90]) test(`Monte Carlo ${p} %: nieve = %, comienzo posible, nº de nevadas por banda, intensidad independiente`, () => {
  let hay = 0, ini = 0, cnt = 0; const lv = { baja: 0, media: 0, alta: 0 }, dist = {}, bad = [];
  for (const s of seeds) {
    const r = M.etapa(s, 1, p);
    if (!r.nieve) { if (r.nevadas.length || r.inicio !== null) bad.push(['sin nieve con nevadas', s]); continue; }
    hay++; cnt += r.nevadas.length; dist[r.nevadas.length] = (dist[r.nevadas.length] || 0) + 1;
    if (r.inicio) { ini++; if (r.nevadas[0].f !== 0 || r.inicio !== r.nevadas[0].nivel) bad.push(['comienzo', s]); } else if (r.nevadas[0].f < 0.08) bad.push(['demasiado pronto', s]);
    r.nevadas.forEach((x, i) => { lv[x.nivel]++; if (x.f > 0.9) bad.push(['último 10 %', s]); if (i && x.f - r.nevadas[i - 1].f < 0.1 - 1e-12) bad.push(['separación', s]); });
  }
  expect(bad).toEqual([]);
  expect(Math.abs(hay / N - p / 100)).toBeLessThan(0.012);                  // % del parte = probabilidad de nieve en la etapa
  expect(ini).toBeGreaterThan(0);                                            // nevada al comienzo posible siempre que % > 0
  expect(Math.abs(ini / hay - 1 / 3)).toBeLessThan(0.04);                     // sorteo aparte: 1 de cada 3 etapas con nieve
  const media = cnt / hay, esperado = p < 40 ? 1.2 : p < 60 ? 2 : 3;          // baja ≈1, media ≈2, alta ≈3
  expect(Math.abs(media - esperado)).toBeLessThan(0.06);
  const tot = lv.baja + lv.media + lv.alta;
  expect(Math.abs(lv.baja / tot - 0.45)).toBeLessThan(0.025); expect(Math.abs(lv.media / tot - 0.35)).toBeLessThan(0.025); expect(Math.abs(lv.alta / tot - 0.20)).toBeLessThan(0.025);
  expect(Math.max(...Object.keys(dist).map(Number))).toBeLessThanOrEqual(4);
});
test('0 %: nunca nieva', () => { expect(seeds.slice(0, 5000).some(s => M.etapa(s, 1, 0).nieve)).toBe(false); });
test('una etapa del 20 % que empieza seca puede tener después una nevada alta', () => {
  const ej = seeds.find(s => { const r = M.etapa(s, 2, 20); return r.nieve && !r.inicio && r.nevadas.some(x => x.nivel === 'alta'); });
  expect(ej).toBeDefined();
});
test('intensidad independiente del nº de nevadas (alta igual de probable con 1 que con 3 nevadas)', () => {
  const by = {}; for (const s of seeds) { const r = M.etapa(s, 1, 50); if (!r.nieve) continue; const k = r.nevadas.length; by[k] = by[k] || [0, 0]; r.nevadas.forEach(x => { by[k][0]++; if (x.nivel === 'alta') by[k][1]++; }); }
  for (const k of [1, 2, 3]) expect(Math.abs(by[k][1] / by[k][0] - 0.2)).toBeLessThan(0.03);
});
