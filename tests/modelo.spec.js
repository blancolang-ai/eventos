// 3.3.0: modelo de nieve (con tramos afectados) (Monte Carlo con semillas fijas: siempre el mismo resultado).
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
for (const p of [10, 20, 30, 40, 50, 60, 70, 80, 90]) test(`Monte Carlo ${p} %: comienzo ≈ %×0.5, nieve durante ≈ %, intensidades por tramo ≈ 1/3, sin duplicar t=0`, () => {
  let ini = 0, hay = 0, cnt = 0;
  const lvIni = { baja: 0, media: 0, alta: 0 }, lvDur = { baja: 0, media: 0, alta: 0 }, dist = {}, bad = [];
  for (const s of seeds) {
    const r = M.etapa(s, 1, p), enCurso = r.nevadas.filter(x => x.f > 0);
    if (r.nevadas.some(x => x.f === 0) !== !!r.inicio) bad.push(['inicio inconsistente', s]);
    if (r.inicio) {
      ini++; r.nevadas[0].tramos.forEach(t => lvIni[t.nivel]++);
      if (r.nevadas[0].f !== 0 || r.inicio !== r.nevadas[0].nivel) bad.push(['comienzo', s]);
    } else if (r.nevadas[0] && r.nevadas[0].f <= 0) bad.push(['durante en t=0', s]);
    if (enCurso.length) {
      hay++; cnt += enCurso.length; dist[enCurso.length] = (dist[enCurso.length] || 0) + 1;
    }
    if (!r.inicio && !enCurso.length && r.nieve) bad.push(['nieve vacía', s]);
    if ((r.inicio || enCurso.length) && !r.nieve) bad.push(['nieve false', s]);
    enCurso.forEach((x, i) => {
      x.tramos.forEach(t => lvDur[t.nivel]++);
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
test('intensidad por tramo independiente del nº de nevadas y del comienzo (1/3 también con 1 o con 3 nevadas)', () => {
  const by = {};
  for (const s of seeds) {
    const r = M.etapa(s, 1, 50), enCurso = r.nevadas.filter(x => x.f > 0);
    if (!enCurso.length) continue;
    const k = enCurso.length; by[k] = by[k] || [0, 0, 0];
    enCurso.forEach(x => x.tramos.forEach(t => { by[k][0]++; if (t.nivel === 'alta') by[k][1]++; if (t.nivel === 'baja') by[k][2]++; }));
  }
  for (const k of [1, 2, 3]) {
    expect(unif(by[k][1] / by[k][0])).toBeLessThan(0.03);
    expect(unif(by[k][2] / by[k][0])).toBeLessThan(0.03);
  }
});

// ---------- 3.3: tramos afectados ----------
const ETAPAS = []; for (const s of seeds.slice(0, 3000)) for (const [p, secs] of [[90, [3, 3]], [60, [2, 1]], [50, [4, 5]], [90, [1, 1, 1]]]) ETAPAS.push({ s, secs, r: M.etapa(s, 1 + (s % 3), p, secs) });
const nev = ETAPAS.flatMap(e => e.r.nevadas.map(x => ({ ...x, secs: e.secs })));
test('3.3 no cambia si ni cuándo nieva: mismas fracciones y comienzo que el modelo 3.2.0 (valores fijados)', () => {
  expect(M.etapa(11, 1, 50).nevadas.map(x => x.f)).toEqual([]);
  expect(M.etapa(22, 2, 70).nevadas.map(x => +x.f.toFixed(6))).toEqual([0.286839, 0.407847, 0.74337, 0.958754]);
  expect(M.etapa(33, 3, 90).nevadas.map(x => +x.f.toFixed(6))).toEqual([0, 0.091204, 0.387607, 0.520145]);
  expect(M.etapa(44, 1, 30).nevadas.map(x => +x.f.toFixed(6))).toEqual([0.514472]);
  // y no depende de los tramos de las secciones
  let bad = 0; for (const s of seeds.slice(0, 3000)) if (JSON.stringify(M.etapa(s, 2, 70, [1, 1]).nevadas.map(x => x.f)) !== JSON.stringify(M.etapa(s, 2, 70, [3, 3]).nevadas.map(x => x.f))) bad++;
  expect(bad).toBe(0);
});
test('3.3 determinista: misma semilla + etapa + nº de nevada = mismos tramos e intensidades (y otra semilla/etapa/nº, otro sorteo)', () => {
  expect(M.etapa(42, 2, 90, [3, 3])).toEqual(M.etapa(42, 2, 90, [3, 3]));
  expect(M.tramos(42, 2, 0, 3)).toEqual(M.tramos(42, 2, 0, 3));
  const k = (s, n, i) => JSON.stringify(M.tramos(s, n, i, 3));
  let dif = 0; for (let i = 0; i < 400; i++) if (k(i, 1, 0) !== k(i, 2, 0) || k(i, 1, 0) !== k(i, 1, 1)) dif++;
  expect(dif).toBeGreaterThan(300);
});
test('3.3 solo tramos A, B y C; entre 1 y 3 por nevada, sin repetir y en orden; limitado a los que tenga la sección', () => {
  expect(nev.length).toBeGreaterThan(10000);
  const bad = [];
  for (const x of nev) {
    const ls = x.tramos.map(t => t.t), disp = Math.min(3, x.secs[x.seccion]);
    if (ls.length < 1 || ls.length > 3) bad.push('nº');
    if (!ls.every(l => ['A', 'B', 'C'].includes(l))) bad.push('letra');
    if (JSON.stringify(ls) !== JSON.stringify([...new Set(ls)].sort())) bad.push('orden/repetido');
    if (!ls.every(l => 'ABC'.indexOf(l) < disp)) bad.push('más de los que hay');
    if (!x.tramos.every(t => ['baja', 'media', 'alta'].includes(t.nivel))) bad.push('nivel');
    if (disp === 1 && !(ls.length === 1 && ls[0] === 'A')) bad.push('sección de 1 tramo');
    if (disp === 2 && ls.length > 2) bad.push('sección de 2 tramos');
  }
  expect([...new Set(bad)]).toEqual([]);
});
test('3.3 sección en curso: 1.ª mitad = 1.ª sección, 2.ª mitad = 2.ª; el comienzo cae en la 1.ª (con 3 secciones, tercios)', () => {
  const bad = [];
  for (const e of ETAPAS) for (const x of e.r.nevadas) {
    const n = e.secs.length, esp = x.f === 0 ? 0 : Math.min(Math.floor(x.f * n), n - 1);
    if (x.seccion !== esp || (n === 2 && x.seccion !== (x.f < 0.5 ? 0 : 1)) || (x.f === 0 && x.seccion !== 0)) bad.push([x.f, x.seccion, n]);
  }
  expect(bad).toEqual([]);
  expect(M.etapa(1, 1, 90, [3, 3]).nevadas.every(x => x.seccion === (x.f < 0.5 ? 0 : 1))).toBe(true);
});
test('3.3 nº de tramos 1/3 cada uno y subconjunto uniforme sin tramo central ni preferido; intensidad por tramo 1/3 independiente', () => {
  const por = { 1: 0, 2: 0, 3: 0 }, sub = {}, niv = { baja: 0, media: 0, alta: 0 }, par = {}; let tn = 0;
  for (let i = 0; i < 60000; i++) {
    const tr = M.tramos(M.mix(5150, i), 1, i % 7, 3), key = tr.map(t => t.t).join('');
    por[tr.length]++; sub[key] = (sub[key] || 0) + 1;
    tr.forEach(t => { niv[t.nivel]++; tn++; });
    if (tr.length === 3) { const k = tr.map(t => t.nivel[0]).join(''); par[k] = (par[k] || 0) + 1; }
  }
  for (const k of [1, 2, 3]) expect(Math.abs(por[k] / 60000 - 1 / 3)).toBeLessThan(0.01);
  for (const k of ['A', 'B', 'C']) expect(Math.abs(sub[k] / por[1] - 1 / 3)).toBeLessThan(0.02);   // 1 tramo: A, B o C por igual
  for (const k of ['AB', 'AC', 'BC']) expect(Math.abs(sub[k] / por[2] - 1 / 3)).toBeLessThan(0.02); // 2 tramos: los tres pares por igual
  for (const k of ['baja', 'media', 'alta']) expect(Math.abs(niv[k] / tn - 1 / 3)).toBeLessThan(0.01);
  const nk = Object.keys(par).length; expect(nk).toBe(27);                                          // 3 tramos: las 27 combinaciones de intensidad
  for (const k in par) expect(Math.abs(par[k] / por[3] - 1 / 27)).toBeLessThan(0.008);
});
test('3.3 sección con menos de 3 tramos: el nº de tramos es uniforme entre los posibles', () => {
  const c = { 1: 0, 2: 0 }; for (let i = 0; i < 20000; i++) c[M.tramos(M.mix(9, i), 1, 0, 2).length]++;
  expect(Math.abs(c[1] / 20000 - 0.5)).toBeLessThan(0.015);
  expect(M.tramos(1, 1, 0, 1).map(t => t.t)).toEqual(['A']);
  expect(M.tramos(1, 1, 0, 0).length).toBeGreaterThan(0); // sin dato: hasta 3
});
test('3.3 intensidad de la nevada (color y sonido) = la máxima de sus tramos', () => {
  const o = { baja: 0, media: 1, alta: 2 }; let bad = 0;
  for (const x of nev) if (x.nivel !== x.tramos.reduce((a, t) => o[t.nivel] > o[a] ? t.nivel : a, 'baja')) bad++;
  expect(bad).toBe(0);
});
test('3.3 formato del aviso', () => {
  const T = (...a) => M.texto(a.map(([t, nivel]) => ({ t, nivel })));
  expect(T(['A', 'media'])).toBe('Nieve tramo A. Media');
  expect(T(['B', 'baja'])).toBe('Nieve tramo B. Baja');
  expect(T(['C', 'alta'])).toBe('Nieve tramo C. Alta');
  expect(T(['A', 'media'], ['C', 'baja'])).toBe('Nieve tramos A. Media + C. Baja');
  expect(T(['A', 'alta'], ['B', 'baja'], ['C', 'media'])).toBe('Nieve tramos A. Alta + B. Baja + C. Media');
  expect(T(['A', 'alta'], ['B', 'alta'], ['C', 'baja'])).toBe('Nieve tramos A. Alta + B. Alta + C. Baja');
  expect(T(['A', 'alta'], ['B', 'alta'], ['C', 'alta'])).toBe('Nieve tramos A, B y C. Alta');
  expect(T(['A', 'baja'], ['C', 'baja'])).toBe('Nieve tramos A y C. Baja');
  expect(T(['B', 'media'], ['C', 'media'])).toBe('Nieve tramos B y C. Media');
  let bad = 0; for (const x of nev) if (x.texto !== M.texto(x.tramos) || !/^Nieve tramos? [ABC]/.test(x.texto) || /ecci/i.test(x.texto)) bad++;
  expect(bad).toBe(0);
});

test('3.3.1 copos por intensidad y texto compacto «A ❄❄ · C ❄»', () => {
  expect(['baja', 'media', 'alta'].map(M.copos)).toEqual(['❄', '❄❄', '❄❄❄']);
  expect(M.compacto([{ t: 'A', nivel: 'media' }, { t: 'C', nivel: 'baja' }])).toBe('A ❄❄ · C ❄');
  expect(M.compacto([{ t: 'B', nivel: 'alta' }])).toBe('B ❄❄❄');
  expect(M.compacto([{ t: 'A', nivel: 'alta' }, { t: 'B', nivel: 'alta' }, { t: 'C', nivel: 'baja' }])).toBe('A ❄❄❄ · B ❄❄❄ · C ❄');
  let bad = 0; for (const x of nev) if (x.compacto !== M.compacto(x.tramos) || !/^[ABC] ❄{1,3}( · [ABC] ❄{1,3}){0,2}$/.test(x.compacto)) bad++;
  expect(bad).toBe(0);
});
