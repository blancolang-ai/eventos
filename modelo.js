/* Eventos 3.4.1 · modelo de nieve (determinista: mismo rally + misma etapa = mismo resultado).
 * Parte: % de nieve por etapa (múltiplos de 10, de 10 a 90; 0 % = no nieva nunca).
 * Cuatro sorteos independientes por etapa (semilla del rally + nº de etapa):
 *   1) ¿nieva justo al empezar? probabilidad = % del parte × START_SNOW_FACTOR (0.5), así 20 % → 10 %, 50 % → 25 %, 90 % → 45 %; 0 % → nunca;
 *   2) si nieva al empezar, intensidad baja/media/alta, cada una 1/3;
 *   3) ¿hay nevadas durante la etapa? con probabilidad = % del parte; si las hay, el nº sigue la banda
 *      (baja <40 ≈1, media 40–59 ≈2, alta ≥60 ≈3). Uniformes en (0, duración], nunca exactamente en t=0
 *      (el comienzo es el sorteo 1). 3.3.2: separación mínima MIN_SEP = 15 min entre nevadas de durante la etapa (no se aplica respecto a la nieve del comienzo, que no reserva hueco).
 *      Si las sorteadas no caben en la duración con 15 min entre ellas, se colocan solo las que caben (las primeras del sorteo: n = min(sorteadas, ⌈duración/15⌉)),
 *      de forma determinista y sin romper nunca los 15 min (etapa de menos de 15 min: como mucho 1; de 15 a 30 min: 2…). Las posiciones son uniformes entre las válidas;
 *   4) 3.3: tramos afectados. Solo nieva en los tramos A, B y C de la sección que se está corriendo (las secciones van una tras otra: la
 *      1.ª mitad de la duración es la 1.ª sección, la 2.ª mitad la 2.ª; la nieve del comienzo cae en la 1.ª). Cada nevada afecta a 1, 2 o 3 tramos
 *      (1/3 cada nº; el subconjunto, uniforme; con menos de 3 tramos en la sección, solo los que haya) y cada tramo afectado saca su propia
 *      intensidad baja/media/alta (1/3 cada una, independiente). Flujo propio por (semilla, etapa, nº de nevada): no altera cuándo ni si nieva.
 *      La intensidad de la nevada (`nivel`, para color y sonido) es la máxima de sus tramos. */
var EventosModelo = (function () {
  'use strict';
  function rng(a) { // mulberry32
    return function () { a |= 0; a = a + 0x6D2B79F5 | 0; var t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  }
  function mix(seed, k) { // semilla del rally + nº de flujo → semilla independiente
    var h = (seed >>> 0) ^ Math.imul(k + 1, 0x9E3779B1);
    h = Math.imul(h ^ h >>> 16, 0x85EBCA6B); h = Math.imul(h ^ h >>> 13, 0xC2B2AE35);
    return (h ^ h >>> 16) >>> 0;
  }
  var NIVELES = ['baja', 'media', 'alta'], INTENSIDAD = [1 / 3, 1 / 3, 1 / 3], START_SNOW_FACTOR = 0.5;
  var MIN_SEP = 15 * 60000; // 3.3.2: 15 min (en ms) entre nevadas de durante la etapa; no se aplica respecto a la nieve del comienzo
  var DUR_DEF = 2 * 3600000; // duración por defecto si no se indica (2 h)
  var BANDAS = { baja: [[1, 0.8], [2, 0.2]], media: [[1, 0.2], [2, 0.6], [3, 0.2]], alta: [[2, 0.25], [3, 0.5], [4, 0.25]] };
  var LETRAS = ['A', 'B', 'C'];
  var banda = function (p) { return p < 40 ? 'baja' : p < 60 ? 'media' : 'alta'; };
  function elige(r, pares) { var u = r(), acc = 0; for (var i = 0; i < pares.length; i++) { acc += pares[i][1]; if (u < acc) return pares[i][0]; } return pares[pares.length - 1][0]; }
  function nuevaSemilla() {
    var c = typeof crypto !== 'undefined' && crypto.getRandomValues ? crypto.getRandomValues(new Uint32Array(1))[0] : Math.floor(Math.random() * 4294967296);
    return c >>> 0;
  }
  // Parte: un % por etapa (10, 20 … 90). La semilla se guarda con el rally: el parte no cambia al recargar.
  function parte(seed, nEtapas) {
    var r = rng(mix(seed, 999)), out = [];
    for (var i = 0; i < nEtapas; i++) out.push(10 * (1 + Math.floor(r() * 9)));
    return out;
  }
  var CAP = { baja: 'Baja', media: 'Media', alta: 'Alta' };
  // Tramos afectados por la nevada nº idx de la etapa n que cae en la sección sec; disp = tramos que tiene esa sección (0/desconocido = 3).
  function tramos(seed, n, idx, disp) {
    var r = rng(mix(mix(seed, n * 16 + 7), idx)), m = Math.min(3, disp > 0 ? disp : 3);
    var k = 1 + Math.floor(r() * m), orden = LETRAS.slice(0, m), u = [r(), r(), r()], niv = [r(), r(), r()];
    for (var i = m - 1; i > 0; i--) { var j = Math.floor(u[i] * (i + 1)), t = orden[i]; orden[i] = orden[j]; orden[j] = t; } // Fisher–Yates: subconjunto uniforme
    return orden.slice(0, k).sort().map(function (l) { return { t: l, nivel: NIVELES[Math.floor(niv[LETRAS.indexOf(l)] * 3)] }; });
  }
  var rango = function (x) { return NIVELES.indexOf(x); };
  var maximo = function (tr) { return tr.reduce(function (a, t) { return rango(t.nivel) > rango(a) ? t.nivel : a; }, 'baja'); };
  // Texto del aviso: «Nieve tramo A. Media» · «Nieve tramos A. Media + C. Baja» · «Nieve tramos A, B y C. Alta» (todos igual: se agrupan).
  function texto(tr) {
    var ls = tr.map(function (t) { return t.t; });
    if (tr.length === 1) return 'Nieve tramo ' + ls[0] + '. ' + CAP[tr[0].nivel];
    if (tr.every(function (t) { return t.nivel === tr[0].nivel; })) return 'Nieve tramos ' + ls.slice(0, -1).join(', ') + ' y ' + ls[ls.length - 1] + '. ' + CAP[tr[0].nivel];
    return 'Nieve tramos ' + tr.map(function (t) { return t.t + '. ' + CAP[t.nivel]; }).join(' + ');
  }
  // 3.3.1: copos por intensidad (baja ❄, media ❄❄, alta ❄❄❄) y texto compacto «A ❄❄ · C ❄» (notificaciones y texto plano).
  function copos(nivel) { return new Array(Math.max(0, rango(nivel)) + 2).join('\u2744'); }
  function compacto(tr) { return tr.map(function (t) { return t.t + ' ' + copos(t.nivel); }).join(' \u00b7 '); }
  // Resultado de la etapa n (1, 2…) con probabilidad p (%). Fracciones de la duración (0 = justo al empezar).
  // dur = duración de la etapa en ms (3.3.2: limita cuántas nevadas caben con 15 min de separación; por defecto 2 h).
  // secs = nº de tramos de cada sección de la etapa, en orden (opcional; por defecto dos secciones de 3 tramos).
  function etapa(seed, n, p, secs, dur) {
    secs = Array.isArray(secs) && secs.length ? secs : [3, 3];
    var base = n * 16;
    var rNieve = rng(mix(seed, base + 1)), rN = rng(mix(seed, base + 2)), rIni = rng(mix(seed, base + 3)),
      rPos = rng(mix(seed, base + 4));
    var ini = rIni() < (p / 100) * START_SNOW_FACTOR; // 1: comienzo = % × 0.5, independiente de las nevadas de durante la etapa
    var hay = p > 0 && rNieve() < p / 100;             // 3: ¿nieve durante la etapa? = % del parte
    var n0 = elige(rN, BANDAS[banda(p)]);
    if (!ini && !hay) return { nieve: false, inicio: null, nevadas: [] };
    // 3.3.2: nº que cabe con MIN_SEP entre ellas en (0, dur]: k nevadas ocupan (k−1)·MIN_SEP y la primera cae como pronto al segundo 1 (nunca a t = 0) → k ≤ ⌈(dur−1 s)/15 min⌉
    var D = dur > 0 ? dur : DUR_DEF, cabe = Math.max(1, Math.ceil((D - 1000) / (MIN_SEP + 1)));
    var k = hay ? Math.min(n0, cabe) : 0, fr = [];
    if (k > 0) {
      var s = (MIN_SEP + 1) / D, g = 1000 / D, libre = 1 - (k - 1) * s - g, u = [];  // libre = fracción de la etapa que sobra tras reservar los (k−1) huecos
      for (var i = 0; i < k; i++) { var q = rPos(); u.push(q === 0 ? Number.EPSILON : q); }
      u.sort(function (a, b) { return a - b; });             // uniformes en (0, libre]; al sumar i·s queda la separación exacta y todas ≤ 1
      for (var j = 0; j < k; j++) fr.push(Math.min(1, g + u[j] * libre + j * s));
    }
    var nevadas = [], fs = (ini ? [0] : []).concat(fr);
    fs.forEach(function (f, idx) {
      var sec = f === 0 ? 0 : Math.min(Math.floor(f * secs.length), secs.length - 1), tr = tramos(seed, n, idx, secs[sec]);
      nevadas.push({ f: f, seccion: sec, tramos: tr, nivel: maximo(tr), texto: texto(tr), compacto: compacto(tr) });
    });
    return { nieve: true, inicio: ini ? nevadas[0].nivel : null, nevadas: nevadas };
  }
  return { rng: rng, mix: mix, parte: parte, etapa: etapa, tramos: tramos, texto: texto, compacto: compacto, copos: copos, LETRAS: LETRAS, banda: banda, nuevaSemilla: nuevaSemilla, NIVELES: NIVELES, BANDAS: BANDAS, INTENSIDAD: INTENSIDAD, START_SNOW_FACTOR: START_SNOW_FACTOR, MIN_SEP: MIN_SEP };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = EventosModelo;
