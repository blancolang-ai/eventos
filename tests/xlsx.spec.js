// 3.0.0: lector del Excel en el navegador (zip + inflate + estructura) frente al lector de WRS-Live. Datos sintéticos.
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const X = require('../xlsx.js');
const W = require('./fixtures/wrs-parser.js');
const { sheet, makeXlsx, filesFor, PILOTOS } = require('./fixtures/excel.js');
test.beforeEach(({}, ti) => test.skip(ti.project.name !== 'chromium-pixel7', 'prueba de Node: basta un proyecto'));

const book = files => n => files[n] != null ? files[n] : null;
// Lo que ve WRS-Live (sections/tramos/dayLabels) expresado como etapas de Eventos.
function fromWrs(getXml, hoja) {
  const { data, sheet: s } = W.parse(getXml, hoja ? { sheet: hoja } : {});
  const etapas = data.dayLabels.map((d, i) => ({ largo: d.long, secciones: data.sections.filter(x => x.day === i).map(x => ({
    nombre: x.name, tramos: data.tramos.filter(t => x.tramos.includes(t.id)).map(t => ({ id: t.id, nombre: t.name, ps: t.ps })) })) }));
  return { hoja: s, rally: data.rally, etapas };
}
const mine = (getXml, hoja) => { const e = X.estructura(getXml, hoja); return { hoja: e.hoja, rally: e.rally, etapas: e.etapas.map(x => ({ largo: x.largo, secciones: x.secciones })) }; };
const CASES = {
  'completo (3 días, mañana/tarde, PS, superficie, km)': { sheets: ['Rally Sintético', 'Plantilla'], bodies: { 'Rally Sintético': sheet(), Plantilla: [['x']] } },
  'sin fecha (Día N)': { sheets: ['Rally Sintético'], bodies: { 'Rally Sintético': sheet({ date: null }) } },
  'un solo día': { sheets: ['Uno', 'plántilla '], bodies: { Uno: sheet({ name: 'Rally Uno', secs: [['Rally Uno. Día 1', ['TC1 A', 'TC2 B', 'TC3 C']]] }) } },
  'numeración irregular': { sheets: ['R'], bodies: { R: sheet({ secs: [['Rally R. Día 1', ['TC1 A', 'TC3 B']], ['Rally R. Día 2', ['TC3 C']]] }) } },
  'Excel limpio (sin tiempos)': { sheets: ['Limpio', 'Plantilla'], bodies: { Limpio: sheet({ times: false }) } },
  'pestaña anterior a Plantilla entre otras': { sheets: ['Viejo', 'Nuevo', 'PLANTILLA', 'Otra'], bodies: { Viejo: sheet({ name: 'Rally Viejo' }), Nuevo: sheet({ name: 'Rally Nuevo' }), Otra: [['nada']] } },
  'sin Plantilla: la última': { sheets: ['A', 'B'], bodies: { A: [['nada']], B: sheet({ name: 'Rally B' }) } },
  'días 2 y 4 (huecos)': { sheets: ['R'], bodies: { R: sheet({ secs: [['Rally R. Día 2', ['TC1 A']], ['Rally R. Día 4 (tarde)', ['TC2 B']]] }) } }
};
for (const [name, c] of Object.entries(CASES)) test(`misma estructura que WRS-Live: ${name}`, () => {
  const g = book(filesFor(c.bodies, c.sheets));
  expect(mine(g)).toEqual(fromWrs(g));
});
test('misma estructura que WRS-Live al elegir otra pestaña', () => {
  const c = CASES['pestaña anterior a Plantilla entre otras'], g = book(filesFor(c.bodies, c.sheets));
  expect(mine(g, 'Viejo')).toEqual(fromWrs(g, 'Viejo'));
  expect(X.estructura(g).rally).toBe('Rally Nuevo');
  expect(() => X.estructura(g, 'Otra')).toThrow(/No encuentro ninguna sección/);
});
test('etapa = día: secciones agrupadas por día con su nombre (viernes/sábado/domingo)', () => {
  const e = X.estructura(book(filesFor(CASES['completo (3 días, mañana/tarde, PS, superficie, km)'].bodies, ['Rally Sintético', 'Plantilla'])));
  expect(e.hoja).toBe('Rally Sintético'); expect(e.rally).toBe('Rally Sintético');
  // serial 46000 = 9-dic-2025 (martes) es el último día: domingo/lunes/martes
  expect(e.etapas.map(x => [x.n, x.corto, x.secciones.map(s => s.nombre)])).toEqual([[1, 'Domingo', ['Día 1 Mañana', 'Día 1 Tarde']], [2, 'Lunes', ['Día 2']], [3, 'Martes', ['Día 3']]]);
  expect(e.etapas[0].secciones[0].tramos).toEqual([{ id: 'TC1', nombre: 'Uno', ps: false }, { id: 'TC2', nombre: 'Dos', ps: false }]);
  expect(e.etapas[2].secciones[0].tramos[0]).toEqual({ id: 'TC6', nombre: 'Seis', ps: true });
});
test('privacidad: la estructura no contiene pilotos, dorsales, coches ni tiempos', () => {
  const e = JSON.stringify(X.estructura(book(filesFor({ R: sheet() }, ['R']))));
  for (const [d, n] of PILOTOS) { expect(e).not.toContain(n); expect(e).not.toContain('Coche X' + d); }
  expect(e).not.toMatch(/dorsal|piloto|pilotos|"t":|101|102/i);
});
test('zip real (.xlsx escrito con deflate): DecompressionStream y descompresor propio dan lo mismo', async () => {
  const { path } = makeXlsx();
  const buf = fs.readFileSync(path);
  const a = X.estructura(await X.abrir(new Uint8Array(buf))), b = X.estructura(await X.abrir(new Uint8Array(buf), { fallback: true }));
  expect(b).toEqual(a);
  expect(a.etapas).toHaveLength(3);
  const wrs = W.parse(n => { const g = require('child_process').spawnSync('unzip', ['-p', path, n], { encoding: 'utf8' }); return g.status === 0 && g.stdout ? g.stdout : null; });
  expect(a.rally).toBe(wrs.data.rally);
});
test('descompresor propio = zlib (aleatorio, repetitivo, guardado, fijo y dinámico)', () => {
  const z = require('zlib'), crypto = require('crypto');
  for (const n of [0, 1, 100, 5000, 200000]) for (const level of [0, 1, 6, 9]) {
    const b = Buffer.concat([crypto.randomBytes(n % 3000), Buffer.from('<row r="1"><c r="A1" t="s"><v>0</v></c></row>'.repeat(n / 50 | 0))]);
    expect(Buffer.from(X.inflateRaw(new Uint8Array(z.deflateRawSync(b, { level })))).equals(b)).toBe(true);
    expect(Buffer.from(X.inflateRaw(new Uint8Array(z.deflateRawSync(b, { strategy: z.constants.Z_FIXED })))).equals(b)).toBe(true);
  }
});
test('errores claros: no es xlsx, zip roto, Plantilla primera, sin secciones', async () => {
  await expect(X.abrir(new TextEncoder().encode('hola, esto no es un Excel'))).rejects.toThrow(/No es un archivo .xlsx/);
  await expect(X.abrir(new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).rejects.toThrow(/No es un archivo .xlsx válido/);
  expect(() => X.estructura(book(filesFor({ R: sheet() }, ['Plantilla', 'R'])))).toThrow(/Plantilla» es la primera/);
  expect(() => X.estructura(book(filesFor({ R: [['nada']] }, ['R'])))).toThrow(/No encuentro ninguna sección/);
});
