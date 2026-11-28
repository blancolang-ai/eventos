/* Eventos 3.0.3 · modelo de nieve (determinista: mismo rally + misma etapa = mismo resultado).
 * Parte: % de nieve por etapa (múltiplos de 10, de 10 a 90; 0 % = no nieva nunca).
 * Cuatro sorteos independientes por etapa (semilla del rally + nº de etapa):
 *   1) ¿nieva justo al empezar? probabilidad = % del parte × START_SNOW_FACTOR (0.5), así 20 % → 10 %, 50 % → 25 %, 90 % → 45 %; 0 % → nunca;
 *   2) si nieva al empezar, intensidad baja/media/alta, cada una 1/3;
 *   3) ¿hay nevadas durante la etapa? con probabilidad = % del parte; si las hay, el nº sigue la banda
 *      (baja <40 ≈1, media 40–59 ≈2, alta ≥60 ≈3). Uniformes en (0, duración], nunca exactamente en t=0
 *      (el comienzo es el sorteo 1). Separación mínima MIN_SEP entre ellas (≈ 3 min en 2 h); no se apartan de la nevada del comienzo;
 *   4) cada nevada de durante la etapa tiene su intensidad, independiente, también 1/3 cada una. */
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
  var MIN_SEP = 3 / 120; // ≈ 3 min en una etapa de 2 h; solo entre nevadas de durante la etapa, no respecto al comienzo
  var BANDAS = { baja: [[1, 0.8], [2, 0.2]], media: [[1, 0.2], [2, 0.6], [3, 0.2]], alta: [[2, 0.25], [3, 0.5], [4, 0.25]] };
  var UNIFORME = NIVELES.map(function (k, i) { return [k, INTENSIDAD[i]]; });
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
  // Resultado de la etapa n (1, 2…) con probabilidad p (%). Fracciones de la duración (0 = justo al empezar).
  function etapa(seed, n, p) {
    var base = n * 16;
    var rNieve = rng(mix(seed, base + 1)), rN = rng(mix(seed, base + 2)), rIni = rng(mix(seed, base + 3)),
      rPos = rng(mix(seed, base + 4)), rInt = rng(mix(seed, base + 5)), rIniInt = rng(mix(seed, base + 6));
    var ini = rIni() < (p / 100) * START_SNOW_FACTOR; // 1: comienzo = % × 0.5, independiente de las nevadas de durante la etapa
    var hay = p > 0 && rNieve() < p / 100;             // 3: ¿nieve durante la etapa? = % del parte
    var n0 = elige(rN, BANDAS[banda(p)]);
    if (!ini && !hay) return { nieve: false, inicio: null, nevadas: [] };
    var fr = [], resto = hay ? n0 : 0, ok = false;
    for (var t = 0; t < 500 && !ok && resto > 0; t++) {
      var c = [];
      for (var i = 0; i < resto; i++) { var f = rPos(); c.push(f === 0 ? Number.EPSILON : f); } // (0, 1]: en cualquier momento, también los primeros minutos
      var all = c.slice().sort(function (a, b) { return a - b; });
      ok = all[0] > 0 && all.every(function (x, i) { return i === 0 || x - all[i - 1] >= MIN_SEP; });
      if (ok) fr = all;
    }
    if (!ok && resto > 0) { for (var j = 0; j < resto; j++) fr.push((j + 0.5) / resto); }
    var nevadas = [];
    if (ini) nevadas.push({ f: 0, nivel: elige(rIniInt, UNIFORME) }); // 2: intensidad del comienzo
    fr.forEach(function (f) { nevadas.push({ f: f, nivel: elige(rInt, UNIFORME) }); }); // 4: intensidad de cada una durante la etapa
    return { nieve: true, inicio: ini ? nevadas[0].nivel : null, nevadas: nevadas };
  }
  return { rng: rng, mix: mix, parte: parte, etapa: etapa, banda: banda, nuevaSemilla: nuevaSemilla, NIVELES: NIVELES, BANDAS: BANDAS, INTENSIDAD: INTENSIDAD, START_SNOW_FACTOR: START_SNOW_FACTOR, MIN_SEP: MIN_SEP };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = EventosModelo;
