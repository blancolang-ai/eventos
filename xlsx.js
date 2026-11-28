/* Eventos 3.0 · lector del Excel del rally (.xlsx) en el navegador, sin librerías.
 * - ZIP: se lee el directorio central; «deflate» con DecompressionStream('deflate-raw') o, si el navegador no lo tiene,
 *   con un descompresor mínimo incluido (inflateRaw).
 * - Estructura: mismo criterio que el lector de WRS-Live (uploader/parser.js): pestaña anterior a «Plantilla»,
 *   secciones «Rally … Día N (parte)», cabecera «Pos.», columnas «TC n …».
 * - SOLO se devuelve la estructura pública (nombre del rally, días/etapas, secciones y tramos). Los pilotos, dorsales
 *   y tiempos no se leen ni se guardan. */
var EventosXlsx = (function () {
  'use strict';
  var MAX_FILE = 30 * 1024 * 1024, MAX_XML = 80 * 1024 * 1024;

  // ---------- inflate (RFC 1951) mínimo ----------
  function inflateRaw(src) {
    var out = new Uint8Array(Math.max(1024, src.length * 4)), op = 0, bit = 0, pos = 0;
    function need(n) { if (op + n <= out.length) return; var len = out.length * 2; while (len < op + n) len *= 2; var o = new Uint8Array(len); o.set(out.subarray(0, op)); out = o; }
    function bits(n) { var v = 0; for (var i = 0; i < n; i++) { if (pos >= src.length) throw new Error('deflate truncado'); v |= ((src[pos] >> bit) & 1) << i; if (++bit === 8) { bit = 0; pos++; } } return v; }
    function build(lengths) { // tabla canónica: counts + símbolos ordenados
      var counts = new Uint16Array(16), offs = new Uint16Array(16), syms = new Uint16Array(lengths.length), i;
      for (i = 0; i < lengths.length; i++) counts[lengths[i]]++;
      counts[0] = 0; for (i = 1; i < 16; i++) offs[i] = offs[i - 1] + counts[i - 1];
      for (i = 0; i < lengths.length; i++) if (lengths[i]) syms[offs[lengths[i]]++] = i;
      return { counts: counts, syms: syms };
    }
    function decode(t) {
      var code = 0, first = 0, index = 0;
      for (var len = 1; len < 16; len++) {
        code |= bits(1); var count = t.counts[len];
        if (code - count < first) return t.syms[index + (code - first)];
        index += count; first += count; first <<= 1; code <<= 1;
      }
      throw new Error('código deflate no válido');
    }
    var LB = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258],
      LE = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0],
      DB = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577],
      DE = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13],
      CL = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
    var fixedL, fixedD, last;
    do {
      last = bits(1); var type = bits(2);
      if (type === 0) {
        if (bit) { bit = 0; pos++; }
        if (pos + 4 > src.length) throw new Error('deflate truncado');
        var len = src[pos] | src[pos + 1] << 8; pos += 4;
        if (pos + len > src.length) throw new Error('deflate truncado');
        need(len); out.set(src.subarray(pos, pos + len), op); op += len; pos += len;
        continue;
      }
      var lt, dt;
      if (type === 1) {
        if (!fixedL) { var l = new Uint8Array(288), i; for (i = 0; i < 144; i++) l[i] = 8; for (; i < 256; i++) l[i] = 9; for (; i < 280; i++) l[i] = 7; for (; i < 288; i++) l[i] = 8; fixedL = build(l); var d = new Uint8Array(30); d.fill(5); fixedD = build(d); }
        lt = fixedL; dt = fixedD;
      } else if (type === 2) {
        var hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4, cl = new Uint8Array(19), k;
        for (k = 0; k < hclen; k++) cl[CL[k]] = bits(3);
        var ct = build(cl), lens = new Uint8Array(hlit + hdist);
        for (k = 0; k < hlit + hdist;) {
          var sym = decode(ct);
          if (sym < 16) lens[k++] = sym;
          else { var prev = 0, rep; if (sym === 16) { if (!k) throw new Error('deflate no válido'); prev = lens[k - 1]; rep = 3 + bits(2); } else if (sym === 17) rep = 3 + bits(3); else rep = 11 + bits(7); while (rep--) lens[k++] = prev; }
        }
        lt = build(lens.subarray(0, hlit)); dt = build(lens.subarray(hlit));
      } else throw new Error('bloque deflate no válido');
      for (;;) {
        var s = decode(lt);
        if (s < 256) { need(1); out[op++] = s; }
        else if (s === 256) break;
        else {
          s -= 257; if (s >= 29) throw new Error('deflate no válido');
          var ln = LB[s] + bits(LE[s]), ds = decode(dt); if (ds >= 30) throw new Error('deflate no válido');
          var dist = DB[ds] + bits(DE[ds]); if (dist > op) throw new Error('deflate no válido');
          need(ln); for (var q = 0; q < ln; q++, op++) out[op] = out[op - dist];
        }
        if (op > MAX_XML) throw new Error('Archivo demasiado grande');
      }
    } while (!last);
    return out.subarray(0, op);
  }

  // ---------- ZIP ----------
  function zipEntries(u8) {
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), e = -1;
    for (var i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 65535); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('No es un archivo .xlsx válido');
    var n = dv.getUint16(e + 10, true), p = dv.getUint32(e + 16, true), list = {}, td = new TextDecoder();
    for (var k = 0; k < n; k++) {
      if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) throw new Error('No es un archivo .xlsx válido');
      var method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), size = dv.getUint32(p + 24, true),
        nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true);
      var name = td.decode(u8.subarray(p + 46, p + 46 + nl));
      list[name] = { method: method, csize: csize, size: size, off: off };
      p += 46 + nl + xl + cl;
    }
    return list;
  }
  async function entryBytes(u8, ent, forceFallback) {
    var dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (dv.getUint32(ent.off, true) !== 0x04034b50) throw new Error('No es un archivo .xlsx válido');
    var start = ent.off + 30 + dv.getUint16(ent.off + 26, true) + dv.getUint16(ent.off + 28, true), data = u8.subarray(start, start + ent.csize);
    if (ent.size > MAX_XML) throw new Error('Archivo demasiado grande');
    if (ent.method === 0) return data;
    if (ent.method !== 8) throw new Error('Compresión no admitida en el .xlsx');
    if (!forceFallback && typeof DecompressionStream === 'function') {
      try {
        var ds = new DecompressionStream('deflate-raw');
        var buf = await new Response(new Blob([data]).stream().pipeThrough(ds)).arrayBuffer();
        return new Uint8Array(buf);
      } catch (e) { /* navegador sin «deflate-raw»: descompresor propio */ }
    }
    return inflateRaw(data);
  }
  // Carga del libro: solo los XML que hacen falta (libro, relaciones, textos y hojas). Devuelve getXml síncrono.
  async function abrir(buffer, opts) {
    var u8 = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
    if (u8.length > MAX_FILE) throw new Error('El archivo es demasiado grande (máx. 30 MB)');
    if (u8.length < 22 || u8[0] !== 0x50 || u8[1] !== 0x4b) throw new Error('No es un archivo .xlsx (Excel). Si es .xls antiguo o .numbers, guárdalo como .xlsx');
    var list = zipEntries(u8), files = {}, td = new TextDecoder();
    var names = Object.keys(list).filter(function (n) { return n === 'xl/workbook.xml' || n === 'xl/_rels/workbook.xml.rels' || n === 'xl/sharedStrings.xml' || /^xl\/worksheets\/[^/]+\.xml$/.test(n); });
    for (var i = 0; i < names.length; i++) files[names[i]] = td.decode(await entryBytes(u8, list[names[i]], opts && opts.fallback)).replace(/^\uFEFF/, '');
    if (!files['xl/workbook.xml']) throw new Error('No es un archivo .xlsx válido (falta workbook.xml)');
    return function (n) { return files[n] != null ? files[n] : null; };
  }

  // ---------- hoja (mismo criterio que WRS-Live) ----------
  function decodeX(s) {
    return s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, function (m, e) {
      if (e === 'lt') return '<'; if (e === 'gt') return '>'; if (e === 'amp') return '&'; if (e === 'quot') return '"'; if (e === 'apos') return "'";
      return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    });
  }
  function attr(tag, name) { var m = new RegExp('\\s' + name + '="([^"]*)"').exec(tag); return m ? decodeX(m[1]) : null; }
  function texts(xml) { var out = '', re = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>|<t(?:\s[^>]*)?\/>/g, m; while ((m = re.exec(xml))) out += m[1] ? decodeX(m[1]) : ''; return out; }
  function colIndex(ref) { var c = /^[A-Z]+/.exec(ref)[0], n = 0; for (var i = 0; i < c.length; i++) n = n * 26 + (c.charCodeAt(i) - 64); return n - 1; }
  function norm(s) { return String(s).replace(/\s+/g, ' ').trim(); }
  function fold(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function hojas(getXml) { var wb = getXml('xl/workbook.xml') || ''; return (wb.match(/<sheet\s[^>]*>/g) || []).map(function (x) { return attr(x, 'name') || ''; }); }
  function hojaDirecto(names) {
    if (!names.length) throw new Error('El libro no tiene hojas');
    if (names.length === 1) return { name: names[0] };
    var pi = -1; for (var i = 0; i < names.length; i++) if (fold(names[i]) === 'plantilla') { pi = i; break; }
    if (pi === 0) throw new Error('La pestaña «Plantilla» es la primera del libro; el rally va en la pestaña anterior a «Plantilla». Elige la pestaña a mano.');
    if (pi < 0) return { name: names[names.length - 1], warning: 'El libro no tiene pestaña «Plantilla»; se usa la última («' + names[names.length - 1] + '»)' };
    return { name: names[pi - 1] };
  }
  function filas(getXml, wanted) {
    var wb = getXml('xl/workbook.xml'), sh = null;
    (wb.match(/<sheet\s[^>]*>/g) || []).forEach(function (x) { if (!sh && attr(x, 'name') === wanted) sh = x; });
    if (!sh) throw new Error('No existe la hoja «' + wanted + '»');
    var rid = attr(sh, 'r:id'), rels = getXml('xl/_rels/workbook.xml.rels') || '', target = null, rm, rre = /<Relationship\s[^>]*>/g;
    while ((rm = rre.exec(rels))) if (attr(rm[0], 'Id') === rid) target = attr(rm[0], 'Target');
    if (!target) target = 'worksheets/sheet1.xml';
    var path = target.charAt(0) === '/' ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    var xml = getXml(path); if (!xml) throw new Error('No se encuentra la hoja ' + path);
    var ssx = null, ss = null;
    function shared(i) { // los textos compartidos solo se leen si hacen falta
      if (!ss) { ss = []; ssx = getXml('xl/sharedStrings.xml') || ''; var sm, sre = /<si>([\s\S]*?)<\/si>|<si\/>/g; while ((sm = sre.exec(ssx))) ss.push(sm[1] ? texts(sm[1]) : ''); }
      return ss[i];
    }
    var rows = [], rowRe = /<row\s([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g, r;
    while ((r = rowRe.exec(xml))) {
      var rn = parseInt(attr(' ' + r[1], 'r'), 10) - 1, cells = [];
      if (r[2]) {
        var cre = /<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, c;
        while ((c = cre.exec(r[2]))) {
          var a = ' ' + c[1], ref = attr(a, 'r'), t = attr(a, 't'), body = c[2] || '';
          if (!ref) continue;
          var vm = /<v>([\s\S]*?)<\/v>/.exec(body), v = null;
          if (t === 's') v = vm ? shared(parseInt(vm[1], 10)) : null;
          else if (t === 'inlineStr') v = texts(body);
          else if (t === 'str') v = vm ? decodeX(vm[1]) : null;
          else if (t === 'b' || t === 'e') v = null;
          else v = vm ? parseFloat(vm[1]) : null;
          cells[colIndex(ref)] = v;
        }
      }
      if (rn >= 0) rows[rn] = cells;
    }
    for (var i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    return rows;
  }
  function tramo(h) {
    h = norm(h);
    var m = /^TC\s*(\d+)\s*[.\-]?\s*(.*)$/i.exec(h), rest = m[2];
    var ps = /power\s*stage/i.test(rest); rest = rest.replace(/power\s*stage/ig, '');
    var pm = /\(([^)]*)\)/.exec(rest); if (pm) rest = rest.slice(0, pm.index) + rest.slice(pm.index + pm[0].length);
    var km = /(\d+(?:[.,]\d+)?)\s*k\s*m\.?/i.exec(rest); if (km) rest = rest.slice(0, km.index) + rest.slice(km.index + km[0].length);
    return { num: parseInt(m[1], 10), name: rest.replace(/^[\s.\-]+/, '').replace(/[\s.\-]+$/, '').trim(), label: h, ps: ps };
  }
  var clip = function (s, n) { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n) : s; };
  /* Estructura del rally: { hojas, hoja, aviso, rally, etapas:[{ n, dia, corto, largo, secciones:[{ nombre, tramos:[{ id, nombre, ps }] }] }] } */
  function estructura(getXml, hoja) {
    var names = hojas(getXml), aviso = null;
    if (!hoja) { var pk = hojaDirecto(names); hoja = pk.name; aviso = pk.warning || null; }
    var rows = filas(getXml, hoja), date = null;
    (rows[1] || []).forEach(function (v) {
      if (typeof v === 'number' && isFinite(v) && v > 20000 && v < 80000 && !date) { var d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000); date = { wd: (d.getUTCDay() + 6) % 7 }; }
    });
    var secs = [], rally = null;
    for (var i = 0; i < rows.length; i++) {
      var a = rows[i][0];
      if (!(typeof a === 'string' && /^\s*Rally\b.*D[ií]a\s*\d/.test(a))) continue;
      var title = norm(a), dm = /D[ií]a\s*(\d+)\s*(?:\(([^)]*)\))?/.exec(title);
      rally = rally || norm(title.split('.')[0]);
      var hi = -1;
      for (var k = i + 1; k < Math.min(i + 12, rows.length); k++) if (rows[k][0] != null && norm(rows[k][0]) === 'Pos.') { hi = k; break; }
      if (hi < 0) continue;
      var hr = rows[hi], h = [], j, hasP = false;
      for (j = 0; j < hr.length; j++) { h[j] = hr[j] != null ? norm(hr[j]) : ''; if (h[j].toLowerCase() === 'piloto') hasP = true; }
      if (!hasP) continue;
      var tr = [];
      for (j = 0; j < h.length; j++) if (/^TC\s*\d+/i.test(h[j])) tr.push(tramo(hr[j]));
      secs.push({ day: parseInt(dm[1], 10), part: (dm[2] || '').trim(), tramos: tr });
    }
    if (!secs.length) throw new Error('No encuentro ninguna sección «Rally … Día N» en la pestaña «' + hoja + '»');
    var nums = []; secs.forEach(function (s) { s.tramos.forEach(function (t) { nums.push(t.num); }); });
    var renum = nums.some(function (n, i) { return n !== i + 1; });
    secs = secs.slice(0, 20);
    var days = []; secs.forEach(function (s) { if (days.indexOf(s.day) < 0) days.push(s.day); }); days.sort(function (x, y) { return x - y; }); days = days.slice(0, 10);
    var wdl = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];
    var etapas = days.map(function (d, x) {
      var w = date ? ((date.wd - (days.length - 1 - x)) % 7 + 7) % 7 : -1;
      return { n: x + 1, dia: d, corto: date ? wdl[w] : 'Día ' + d, largo: date ? wdl[w] + ' · Día ' + d : 'Día ' + d, secciones: [] };
    });
    var kk = 0;
    secs.forEach(function (s) {
      var nombre = 'Día ' + s.day + (s.part ? ' ' + s.part.charAt(0).toUpperCase() + s.part.slice(1).toLowerCase() : '');
      var ts = s.tramos.map(function (t) { kk++; return { id: clip(renum ? 'TC' + kk : 'TC' + t.num, 10), nombre: clip(t.name !== '' ? t.name : t.label, 80), ps: !!t.ps, k: kk }; })
        .filter(function (t) { return t.k <= 60; }).map(function (t) { return { id: t.id, nombre: t.nombre, ps: t.ps }; });
      var et = etapas.filter(function (e) { return e.dia === s.day; })[0];
      if (et) et.secciones.push({ nombre: clip(nombre, 60), tramos: ts });
    });
    return { hojas: names, hoja: hoja, aviso: aviso, rally: clip(rally || hoja, 80), etapas: etapas };
  }
  return { abrir: abrir, estructura: estructura, hojas: hojas, inflateRaw: inflateRaw, zipEntries: zipEntries };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = EventosXlsx;
