import test from 'node:test';
import assert from 'node:assert/strict';
import { unidadesFijas, resolverUnidad, zonasVendibles, enConflicto, validarMapa, diasDelEvento } from '../shared/unidades.js';
import { sembarDemo } from '../server/seed.js';

const evento = { tipoEvento: 'CONCIERTO_UNICO', moneda: 'EUR' };
const mapa = {
  aforoGeneral: { total: 5, precioBase: 30, nombre: 'General' },
  zonasDePie: [{ id: 'z1', nombre: 'Front', precioBase: 45, aforoMaximo: 3 }],
  filas: [{ id: 'f-A', nombre: 'Fila A', precioBase: 95, asientos: 3 }],
  mesas: [{ id: 'M1', nombre: 'Mesa 1', sillas: 4, precioSillaBase: 50 }],
  palcos: [
    { id: 'P1', nombre: 'Palco 1', capacidad: 4, precioPalcoBase: 400, modoVenta: 'INDIVIDUAL', precioSillaIndividual: 75, sillasAdicionales: 2 },
    { id: 'P2', nombre: 'Palco 2', capacidad: 6, precioPalcoBase: 480, modoVenta: 'PAREJAS', precioSillaIndividual: 80 },
    { id: 'P3', nombre: 'Palco 3', capacidad: 8, precioPalcoBase: 600 },
  ],
};

test('IDs y precios de cada tipo de unidad', () => {
  const u = (id) => resolverUnidad(evento, mapa, id);
  assert.equal(u('f-A-2').precioBase, 95);
  assert.equal(u('f-A-4'), null, 'butaca fuera de rango');
  assert.equal(u('M1-FULL').precioBase, 200, 'mesa completa = sillas × precio silla');
  assert.equal(u('M1-S3').precioBase, 50);
  assert.equal(u('P1-S6').precioBase, 75, 'palco individual: capacidad + adicionales');
  assert.equal(u('P1-S7'), null);
  assert.equal(u('P2-P3').precioBase, 160, 'pareja = 2 sillas');
  assert.equal(u('P2-P4'), null);
  assert.equal(u('P3-FULL').precioBase, 600);
  assert.equal(u('P1-FULL'), null, 'un palco INDIVIDUAL no se vende completo');
  assert.equal(u('ZP-z1:3').precioBase, 45);
  assert.equal(u('ZP-z1:4'), null, 'más allá del aforo de la zona');
  assert.equal(u('ZP-GEN:5').precioBase, 30);
  assert.equal(u('ZP-GEN:6'), null);
  assert.equal(u('inventado'), null);
  assert.equal(u('x'.repeat(200)), null);
});

test('mesa completa y sus sillas son excluyentes; sillas entre sí no', () => {
  const full = resolverUnidad(evento, mapa, 'M1-FULL');
  const s1 = resolverUnidad(evento, mapa, 'M1-S1');
  const s2 = resolverUnidad(evento, mapa, 'M1-S2');
  assert.equal(enConflicto(full, s1), true);
  assert.equal(enConflicto(s1, s2), false);
  assert.equal(enConflicto(s1, resolverUnidad(evento, mapa, 'f-A-1')), false);
});

test('zonas vendibles incluyen la admisión general', () => {
  assert.deepEqual(zonasVendibles(mapa).map((z) => z.id), ['z1', 'GEN']);
});

test('feria multidía: cada día es un inventario distinto', () => {
  const feria = { tipoEvento: 'FERIA_MULTIDIA', diasFeria: 3 };
  assert.equal(diasDelEvento(feria), 3);
  assert.equal(resolverUnidad(feria, mapa, 'f-A-1'), null, 'sin sufijo de día no es válido');
  assert.equal(resolverUnidad(feria, mapa, 'f-A-1-D2').diaFeria, 2);
  assert.equal(resolverUnidad(feria, mapa, 'f-A-1-D4'), null);
  assert.equal(resolverUnidad(feria, mapa, 'ZP-z1:2-D3').slot, 2);
  const a = resolverUnidad(feria, mapa, 'M1-FULL-D1');
  const b = resolverUnidad(feria, mapa, 'M1-S1-D2');
  assert.equal(enConflicto(a, b), false, 'días distintos no chocan');
  assert.equal(unidadesFijas(feria, mapa).length, 3 * unidadesFijas(feria, mapa, 1).length);
});

test('validarMapa detecta IDs repetidos, ":" y precios negativos', () => {
  assert.deepEqual(validarMapa(mapa), []);
  assert.ok(validarMapa({ filas: [{ id: 'a', asientos: 1, precioBase: 1 }], mesas: [{ id: 'a', sillas: 2, precioSillaBase: 1 }] }).some((e) => /repetido/.test(e)));
  assert.ok(validarMapa({ filas: [{ id: 'a:b', asientos: 1, precioBase: 1 }] }).some((e) => /no puede contener/.test(e)));
  assert.ok(validarMapa({ filas: [{ id: 'a', asientos: 1, precioBase: -5 }] }).length > 0);
});

test('el mapa demo es coherente', () => {
  const filas = [];
  const db = { run: (sql, ...p) => (filas.push([sql, p]), { lastInsertRowid: filas.length }) };
  sembarDemo(db, Date.parse('2026-12-01T00:00:00Z'));
  const mapaDemo = JSON.parse(filas.find(([s]) => s.includes('INTO mapas'))[1][1]);
  assert.deepEqual(validarMapa(mapaDemo), []);
});
