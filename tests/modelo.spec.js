// 3.0.3: modelo de nieve (Monte Carlo con semillas fijas: siempre el mismo resultado).
const { test, expect } = require('@playwright/test');
const M = require('../modelo.js');
test.beforeEach(({}, ti) => test.skip(ti.project.name !== 'chromium-pixel7', 'prueba de Node: basta un proyecto'));
const N = 30000, seeds = Array.from({ length: N }, (_, i) => M.mix(20261128, i));
const unif = x => Math.abs(x - 1 / 3);

test('determinista: misma semilla y etapa = mismo parte y mismo resultado; otra etapa, otro sorteo', () => {
  expect(M.parte(42, 3)).toEqual(M.parte(42, 3));
  expect(M.etapa(42, 2, 70)).toEqual(M.etapa(42, 2, 70));
  let distinto = 0; for (const s of seeds.slice(0, 500)) if (JSON.stringify(M.etapa(s, 1, 50)) !== JSON.stringify(M.etapa(s, 2, 50))) distinto++;
  expect(distinto).toBeGreaterThan(300);
  expect(M.START_SNOW_FACTOR).toBe(0.5);
  expect(M.MIN_SEP).toBe(3 / 120);
});
test('parte: múltiplos de 10 entre 10 y 90, repartidos por igual', () => {
  const c = {}; for (const s of seeds) for (const p of M.parte(s, 3)) c[p] = (c[p] || 0) + 1;
  expect(Object.keys(c).map(Number).sort((a, b) => a - b)).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90]);
  for (const k in c) expect(Math.abs(c[k] / (3 * N) - 1 / 9)).toBeLessThan(0.01);
});
for (const p of [10, 20, 30, 40, 50, 60, 70, 80, 90]) test(`Monte Carlo ${p} %: comienzo ≈ %×0.5, nieve durante ≈ %, intensidades ≈ 1/3, sin duplicar t=0`, () => {
  let ini = 0, hay = 0, cnt = 0;
  const lvIni = { baja: 0, media: 0, alta: 0 }, lvDur = { baja: 0, media: 0, alta: 0 }, dist = {}, bad = [];
  for (const s of seeds) {
    const r = M.etapa(s, 1, p), enCurso = r.nevadas.filter(x => x.f > 0);
    if (r.nevadas.some(x => x.f === 0) !== !!r.inicio) bad.push(['inicio inconsistente', s]);
    if (r.inicio) {
      ini++; lvIni[r.inicio]++;
      if (r.nevadas[0].f !== 0 || r.inicio !== r.nevadas[0].nivel) bad.push(['comienzo', s]);
    } else if (r.nevadas[0] && r.nevadas[0].f <= 0) bad.push(['durante en t=0', s]);
    if (enCurso.length) {
      hay++; cnt += enCurso.length; dist[enCurso.length] = (dist[enCurso.length] || 0) + 1;
    }
    if (!r.inicio && !enCurso.length && r.nieve) bad.push(['nieve vacía', s]);
    if ((r.inicio || enCurso.length) && !r.nieve) bad.push(['nieve false', s]);
    enCurso.forEach((x, i) => {
      lvDur[x.nivel]++;
      if (x.f <= 0 || x.f > 1) bad.push(['fuera de (0, 1]', s]);
      if (i && x.f - enCurso[i - 1].f < M.MIN_SEP - 1e-12) bad.push(['separación', s]);
    });
  }
  expect(bad).toEqual([]);
  expect(Math.abs(ini / N - (p / 100) * M.START_SNOW_FACTOR)).toBeLessThan(0.015); // comienzo: % del parte × 0.5
  expect(Math.abs(hay / N - p / 100)).toBeLessThan(0.012);                   // % del parte = probabilidad de nieve durante la etapa
  const media = hay ? cnt / hay : 0, esperado = p < 40 ? 1.2 : p < 60 ? 2 : 3;
  expect(Math.abs(media - esperado)).toBeLessThan(0.06);
  const ti = lvIni.baja + lvIni.media + lvIni.alta, td = lvDur.baja + lvDur.media + lvDur.alta;
  expect(unif(lvIni.baja / ti)).toBeLessThan(0.025); expect(unif(lvIni.media / ti)).toBeLessThan(0.025); expect(unif(lvIni.alta / ti)).toBeLessThan(0.025);
  expect(unif(lvDur.baja / td)).toBeLessThan(0.025); expect(unif(lvDur.media / td)).toBeLessThan(0.025); expect(unif(lvDur.alta / td)).toBeLessThan(0.025);
  expect(Math.max(0, ...Object.keys(dist).map(Number))).toBeLessThanOrEqual(4);
});
test('los primeros 10 % de la etapa reciben su parte proporcional de nevadas, también si ya nevó al comienzo', () => {
  for (const p of [20, 50, 90]) {
    let tot = 0, early = 0, totIni = 0, earlyIni = 0;
    for (const s of seeds) {
      const r = M.etapa(s, 1, p), enCurso = r.nevadas.filter(x => x.f > 0);
      if (!enCurso.length) continue;
      tot += enCurso.length; early += enCurso.filter(x => x.f <= 0.1).length;
      if (r.inicio) { totIni += enCurso.length; earlyIni += enCurso.filter(x => x.f <= 0.1).length; }
    }
    expect(tot).toBeGreaterThan(1000);
    expect(Math.abs(early / tot - 0.1)).toBeLessThan(0.02);           // ≈ 10 % de las nevadas caen en el primer 10 %
    expect(totIni).toBeGreaterThan(200);
    expect(Math.abs(earlyIni / totIni - 0.1)).toBeLessThan(0.02);     // igual aunque ya nieve al comienzo (no se apartan de t=0)
  }
});
test('0 %: nunca nieva, ni al comienzo ni durante la etapa', () => {
  expect(seeds.slice(0, 5000).some(s => { const r = M.etapa(s, 1, 0); return r.nieve || r.inicio || r.nevadas.length; })).toBe(false);
});
test('una etapa del 20 % que empieza seca puede tener después una nevada alta', () => {
  const ej = seeds.find(s => { const r = M.etapa(s, 2, 20); return r.nieve && !r.inicio && r.nevadas.some(x => x.nivel === 'alta'); });
  expect(ej).toBeDefined();
});
test('intensidad independiente del nº de nevadas y del comienzo (1/3 también con 1 o con 3)', () => {
  const by = {};
  for (const s of seeds) {
    const r = M.etapa(s, 1, 50), enCurso = r.nevadas.filter(x => x.f > 0);
    if (!enCurso.length) continue;
    const k = enCurso.length; by[k] = by[k] || [0, 0, 0];
    enCurso.forEach(x => { by[k][0]++; if (x.nivel === 'alta') by[k][1]++; if (x.nivel === 'baja') by[k][2]++; });
  }
  for (const k of [1, 2, 3]) {
    expect(unif(by[k][1] / by[k][0])).toBeLessThan(0.03);
    expect(unif(by[k][2] / by[k][0])).toBeLessThan(0.03);
  }
});
