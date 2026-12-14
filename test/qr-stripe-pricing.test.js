import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { firmarQR, verificarQR, interpretarCodigo } from '../server/qr.js';
import { verificarFirmaStripe } from '../server/stripe.js';
import { calcularDesglose, importeStripe, sumarDesgloses } from '../server/pricing.js';
import { hashPassword, verifyPassword, crearTokenSesion, leerTokenSesion } from '../server/auth.js';
import { codigoLegible, normalizarTelefono, formatearFechaEvento } from '../server/util.js';

const SECRETO = 'x'.repeat(40);
const ID = crypto.randomBytes(16).toString('base64url');

test('QR: firma válida, manipulada y con otro secreto', () => {
  const token = firmarQR(SECRETO, ID);
  assert.match(token, /^BT1\.[\w-]{22}\.[\w-]{22}$/);
  assert.equal(verificarQR(SECRETO, token), ID);
  assert.equal(verificarQR('y'.repeat(40), token), null, 'otro secreto');
  const [a, id, sig] = token.split('.');
  const otroId = crypto.randomBytes(16).toString('base64url');
  assert.equal(verificarQR(SECRETO, `${a}.${otroId}.${sig}`), null, 'firma de otro ticket');
  assert.equal(verificarQR(SECRETO, `${a}.${id}.${sig.slice(0, -2)}AA`), null, 'firma alterada');
  // última letra con los mismos bits útiles pero distinta codificación: no se acepta
  const ultima = sig.at(-1);
  const alterna = ultima === 'A' ? 'B' : ultima === 'B' ? 'A' : null;
  if (alterna) assert.equal(verificarQR(SECRETO, `${a}.${id}.${sig.slice(0, -1)}${alterna}`), null, 'codificación no canónica');
  assert.equal(verificarQR(SECRETO, id), null, 'solo el ID, sin firma');
  assert.equal(verificarQR(SECRETO, `BT-${id}`), null);
  assert.equal(verificarQR(SECRETO, 'BT1.a.b'), null);
  assert.equal(verificarQR(SECRETO, 'A'.repeat(500)), null);
});

test('interpretarCodigo distingue QR, código manual y basura', () => {
  const token = firmarQR(SECRETO, ID);
  assert.deepEqual(interpretarCodigo(SECRETO, token), { tipo: 'QR', id: ID });
  assert.equal(interpretarCodigo(SECRETO, 'BT1.' + ID + '.AAAAAAAAAAAAAAAAAAAAAA').tipo, 'FIRMA_INVALIDA');
  const cod = codigoLegible();
  assert.match(cod, /^BT-[0-9A-HJKMNP-TV-Z]{8}$/);
  assert.deepEqual(interpretarCodigo(SECRETO, ` ${cod.toLowerCase()} `), { tipo: 'CODIGO', codigo: cod });
  assert.equal(interpretarCodigo(SECRETO, 'BT-123456').tipo, 'DESCONOCIDO', 'el formato antiguo ya no vale');
  assert.equal(interpretarCodigo(SECRETO, '').tipo, 'VACIO');
});

test('los códigos legibles no se repiten en 20.000 muestras', () => {
  const s = new Set();
  for (let i = 0; i < 20000; i++) s.add(codigoLegible());
  assert.equal(s.size, 20000);
});

test('Stripe: verificación de firma del webhook', () => {
  const secreto = 'whsec_test_123';
  const cuerpo = Buffer.from(JSON.stringify({ id: 'evt_1', type: 'checkout.session.completed' }));
  const now = 1_800_000_000_000;
  const t = Math.floor(now / 1000);
  const v1 = crypto.createHmac('sha256', secreto).update(`${t}.`).update(cuerpo).digest('hex');
  assert.equal(verificarFirmaStripe(cuerpo, `t=${t},v1=${v1}`, secreto, { now }), true);
  assert.equal(verificarFirmaStripe(cuerpo, `t=${t},v1=${'0'.repeat(64)},v1=${v1}`, secreto, { now }), true, 'varias v1');
  assert.equal(verificarFirmaStripe(Buffer.from('{"alterado":1}'), `t=${t},v1=${v1}`, secreto, { now }), false, 'cuerpo alterado');
  assert.equal(verificarFirmaStripe(cuerpo, `t=${t},v1=${v1}`, 'otro', { now }), false, 'secreto distinto');
  assert.equal(verificarFirmaStripe(cuerpo, `t=${t},v1=${v1}`, secreto, { now: now + 10 * 60_000 }), false, 'caducada (replay)');
  assert.equal(verificarFirmaStripe(cuerpo, undefined, secreto, { now }), false);
  assert.equal(verificarFirmaStripe(cuerpo, `v1=${v1}`, secreto, { now }), false);
});

test('Precios: céntimos enteros y desglose', () => {
  const ev = { ivaPct: 10, pulepPct: 0, moneda: 'EUR' };
  const d = calcularDesglose(9500, ev, { feeServicioPct: 8, recargoPasarelaPct: 0 });
  assert.deepEqual(d, { base: 9500, iva: 950, pulep: 0, recargo: 0, fee: 760, total: 11210, moneda: 'EUR' });
  const col = calcularDesglose(12_000_000, { ivaPct: 19, pulepPct: 10, moneda: 'COP' }, { feeServicioPct: 8, recargoPasarelaPct: 2.9 });
  assert.equal(col.total, col.base + col.iva + col.pulep + col.recargo + col.fee);
  assert.equal(sumarDesgloses([d, d], 'EUR').total, 22420);
  assert.equal(importeStripe(11210, 'EUR'), 11210);
  assert.equal(importeStripe(1_000_000, 'CLP'), 10000, 'moneda sin decimales');
  // suma de redondeos por línea == total de la orden (evita descuadres con Stripe)
  const lineas = [0.01, 0.07, 19.99, 33.33].map((p) => calcularDesglose(Math.round(p * 100), { ivaPct: 21, pulepPct: 0, moneda: 'EUR' }, { feeServicioPct: 8, recargoPasarelaPct: 0 }));
  assert.equal(sumarDesgloses(lineas, 'EUR').total, lineas.reduce((a, l) => a + l.total, 0));
});

test('Contraseñas y sesiones', () => {
  const h = hashPassword('Correcta12345');
  assert.equal(verifyPassword('Correcta12345', h), true);
  assert.equal(verifyPassword('incorrecta', h), false);
  assert.equal(verifyPassword('lo-que-sea', undefined), false);
  const tok = crearTokenSesion(SECRETO, 7, 1000, 5000);
  assert.equal(leerTokenSesion(SECRETO, tok, 2000), 7);
  assert.equal(leerTokenSesion(SECRETO, tok, 7000), null, 'caducado');
  assert.equal(leerTokenSesion('otro-secreto-distinto-largo-xxxxxxxxxx', tok, 2000), null);
  assert.equal(leerTokenSesion(SECRETO, tok.replace(/.$/, 'A'), 2000), null);
});

test('Teléfonos y fechas', () => {
  assert.equal(normalizarTelefono('+34 600 000 000'), '34600000000');
  assert.equal(normalizarTelefono('0034600000000'), '34600000000');
  assert.equal(normalizarTelefono('600000000'), null, 'sin prefijo no se adivina');
  assert.equal(normalizarTelefono('+1'), null);
  assert.equal(formatearFechaEvento('2026-05-15T21:00'), '15 de mayo de 2026, 21:00 h');
});
