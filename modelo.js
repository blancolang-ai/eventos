/* Eventos 3.0 · modelo de nieve (determinista: mismo rally + misma etapa = mismo resultado).
 * Parte: % de nieve por etapa (múltiplos de 10, de 10 a 90).
 * Etapa (al pulsar «Comienzo etapa X»):
 *   1) ¿hay nieve en la etapa? con probabilidad = % del parte;
 *   2) si la hay, nº de nevadas según la banda del %: baja (<40) ≈1, media (40–50) ≈2, alta (≥60) ≈3;
 *   3) sorteo aparte: ¿nieva justo al empezar? (1 de cada 3 etapas con nieve; posible siempre que % > 0);
 *   4) el resto de nevadas caen al azar dentro de la etapa (separadas al menos un 10 % de la duración, nunca en el último 10 %);
 *   5) cada nevada tiene su intensidad (cuánta harina se echa), independiente: baja 45 %, media 35 %, alta 20 %. */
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
  var NIVELES = ['baja', 'media', 'alta'], INTENSIDAD = [0.45, 0.35, 0.20], P_INICIO = 1 / 3;
  var BANDAS = { baja: [[1, 0.8], [2, 0.2]], media: [[1, 0.2], [2, 0.6], [3, 0.2]], alta: [[2, 0.25], [3, 0.5], [4, 0.25]] };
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
    var base = n * 16, rNieve = rng(mix(seed, base + 1)), rN = rng(mix(seed, base + 2)), rIni = rng(mix(seed, base + 3)),
      rPos = rng(mix(seed, base + 4)), rInt = rng(mix(seed, base + 5));
    var hay = rNieve() < p / 100, n0 = elige(rN, BANDAS[banda(p)]), ini = rIni() < P_INICIO; // se sortea todo siempre (sorteos independientes)
    if (!hay || !(p > 0)) return { nieve: false, inicio: null, nevadas: [] };
    var fr = ini ? [0] : [], resto = n0 - fr.length, ok = false;
    for (var t = 0; t < 500 && !ok && resto > 0; t++) {
      var c = []; for (var i = 0; i < resto; i++) c.push(0.08 + rPos() * 0.82);
      var all = fr.concat(c).sort(function (a, b) { return a - b; });
      ok = all.every(function (x, i) { return i === 0 || x - all[i - 1] >= 0.1; });
      if (ok) fr = all;
    }
    if (!ok && resto > 0) { var lo = ini ? 0.1 : 0.08; for (var j = 0; j < resto; j++) fr.push(lo + (0.9 - lo) * (j + 0.5) / resto); }
    var nevadas = fr.map(function (f) { return { f: f, nivel: elige(rInt, NIVELES.map(function (k, i) { return [k, INTENSIDAD[i]]; })) }; });
    return { nieve: true, inicio: ini ? nevadas[0].nivel : null, nevadas: nevadas };
  }
  return { rng: rng, mix: mix, parte: parte, etapa: etapa, banda: banda, nuevaSemilla: nuevaSemilla, NIVELES: NIVELES, BANDAS: BANDAS, INTENSIDAD: INTENSIDAD, P_INICIO: P_INICIO };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = EventosModelo;
