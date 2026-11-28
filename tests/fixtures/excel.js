// Excel SINTÉTICO del rally para las pruebas (pilotos inventados). Mismo formato que las pruebas de WRS-Live.
const { spawnSync } = require('child_process');
const { mkdirSync } = require('fs');
const { tmpdir } = require('os');
const { join } = require('path');
const WRITE = join(__dirname, 'write-xlsx.py');
const colL = i => { let s = ''; i++; while (i) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; };
function rowsXml(rows, sIdx) {
  return rows.map((r, ri) => `<row r="${ri + 1}">` + r.map((v, ci) => {
    if (v == null) return ''; const ref = colL(ci) + (ri + 1);
    if (typeof v === 'number') return `<c r="${ref}"><v>${v}</v></c>`;
    return `<c r="${ref}" t="s"><v>${sIdx(v)}</v></c>`;
  }).join('') + '</row>').join('');
}
function filesFor(bodies, sheets) {
  const ss = [], sIdx = v => { let i = ss.indexOf(v); if (i < 0) { ss.push(v); i = ss.length - 1; } return i; };
  const x = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const files = {
    'xl/workbook.xml': `<workbook><sheets>${sheets.map((n, i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<Relationships>${sheets.map((n, i) => `<Relationship Id="rId${i + 1}" Type="w" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`
  };
  sheets.forEach((n, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = `<worksheet><sheetData>${rowsXml(bodies[n] || [], sIdx)}</sheetData></worksheet>`; });
  files['xl/sharedStrings.xml'] = `<sst>${ss.map(s => `<si><t xml:space="preserve">${x(s)}</t></si>`).join('')}</sst>`;
  return files;
}
const PILOTOS = [[1, 'Ana Sintética', 'Rally1'], [2, 'Bea Inventada', 'Rally1'], [7, 'Ciro Ficticio', 'Rally2']];
const H = tcs => ['Pos.', 'Dorsal', 'Piloto', 'Coche', 'Categoría', 'Pesos', 'Incidencias acumuladas', ...tcs.flatMap(t => [t, 'C.', 'T.']), 'Suma', 'Total Rally Leg 1.1', 'Penalizaciones'];
// secs: [[título, [cabeceras TC…]], …]; date: serial de Excel del último día (opcional).
function sheet({ name = 'Rally Sintético', secs, date = 46000, times = true } = {}) {
  secs = secs || [
    [`${name}. Día 1 (Mañana)`, ['TC1 Uno 10 km', 'TC2 Dos 5 km']], [`${name}. Día 1 (Tarde)`, ['TC3 Tres 8 km (Tierra)']],
    [`${name}. Día 2`, ['TC4 Cuatro', 'TC5 Cinco 7,5 km']], [`${name}. Día 3`, ['TC6 Seis POWER STAGE']]];
  const rows = [['Leyenda:'], ['Pista Sintética', null, date, 'Indidencia'], []];
  secs.forEach(([title, tcs]) => {
    rows.push([title], []); rows.push(H(tcs));
    PILOTOS.forEach(([d, n, c], k) => rows.push([k + 1, d, n, 'Coche X' + d, c, '33/90', 0, ...tcs.flatMap((_, ti) => [times ? 100 + d + ti : null, 0, 0]), 0, 0, 0]));
    rows.push([]);
  });
  return rows;
}
let n = 0;
function makeXlsx({ sheets = ['Rally Sintético', 'Plantilla'], bodies } = {}) {
  bodies = bodies || { 'Rally Sintético': sheet(), Plantilla: [['Plantilla']] };
  const dir = join(tmpdir(), 'eventos-test-xlsx'); mkdirSync(dir, { recursive: true });
  const path = join(dir, `rally-${process.pid}-${Date.now()}-${n++}.xlsx`);
  const files = filesFor(bodies, sheets);
  const py = spawnSync('python3', [WRITE, path], { input: JSON.stringify(files), encoding: 'utf8' });
  if (py.status !== 0) throw new Error(py.stderr || 'write-xlsx failed');
  return { path, files };
}
module.exports = { sheet, makeXlsx, filesFor, PILOTOS };
