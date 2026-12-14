import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { cargarConfig } from '../server/config.js';
import { abrirDb } from '../server/db.js';
import { crearApp } from '../server/app.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function levantar({ overrides = {}, deps = {}, reloj } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bt-'));
  const cfg = cargarConfig(
    { NODE_ENV: 'test', ADMIN_EMAIL: 'admin@test.es', ADMIN_PASSWORD: 'Admin12345678', QR_SECRET: 'q'.repeat(40), SESSION_SECRET: 's'.repeat(40) },
    { dataDir: dir, distDir: path.join(dir, 'dist-inexistente'), ...overrides }
  );
  const db = await abrirDb(':memory:');
  const correos = [];
  const whatsapps = [];
  const stripeLlamadas = [];
  const app = await crearApp({
    cfg, db, demo: true,
    deps: {
      now: reloj ? () => reloj.t : undefined,
      qrPng: async () => PNG,
      correo: async (m) => (correos.push(m), { estado: 'ENVIADO', detalle: 'id' }),
      whatsapp: async (a) => (whatsapps.push(a), { estado: 'ENVIADO', detalle: 'wamid' }),
      stripeFetch: async (url, init) => {
        stripeLlamadas.push({ url, body: Object.fromEntries(new URLSearchParams(init.body)) });
        return { ok: true, status: 200, json: async () => ({ id: `cs_test_${stripeLlamadas.length}`, url: 'https://checkout.stripe.com/pay/x' }) };
      },
      ...deps,
    },
  });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  return { app, db, cfg, base, correos, whatsapps, stripeLlamadas, cerrar: async () => { await app.cerrar(); db.close(); } };
}

function cliente(base) {
  const jar = new Map();
  const llamar = async (metodo, ruta, cuerpo, { cabeceras = {}, raw = false } = {}) => {
    const cookie = [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
    const esBuffer = cuerpo instanceof Buffer;
    const res = await fetch(base + ruta, {
      method: metodo,
      headers: { ...(cuerpo !== undefined && !esBuffer ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...cabeceras },
      body: cuerpo === undefined ? undefined : esBuffer ? cuerpo : JSON.stringify(cuerpo),
    });
    for (const sc of res.headers.getSetCookie()) {
      const [par] = sc.split(';');
      const i = par.indexOf('=');
      const k = par.slice(0, i);
      if (/Max-Age=0/i.test(sc)) jar.delete(k);
      else jar.set(k, decodeURIComponent(par.slice(i + 1)));
    }
    const tipo = res.headers.get('content-type') || '';
    const data = raw ? Buffer.from(await res.arrayBuffer()) : tipo.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data, headers: res.headers };
  };
  return { get: (r, o) => llamar('GET', r, undefined, o), post: (r, b, o) => llamar('POST', r, b ?? {}, o), put: (r, b, o) => llamar('PUT', r, b, o), del: (r, o) => llamar('DELETE', r, undefined, o), jar };
}

const DATOS = { nombre: 'Ana Pérez', email: 'ana@example.com', telefono: '+34 600 000 000', whatsappOptIn: true, aceptaCondiciones: true };
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

test('flujo completo: reservar → comprar (demo) → PDF → email → validar en puerta', async () => {
  const s = await levantar();
  try {
    const A = cliente(s.base);
    const B = cliente(s.base);

    const evs = (await A.get('/api/eventos')).data;
    assert.equal(evs.length, 2);
    const ev = evs.find((e) => e.moneda === 'EUR');

    // — reservas atómicas entre dos visitantes —
    const ra = await A.post('/api/reservas', { eventoId: ev.id, unidades: ['f-A-1', 'f-A-2', 'M1-S1'] });
    assert.equal(ra.status, 200);
    assert.equal(ra.data.items.length, 3);
    assert.ok(ra.data.segundosRestantes > 590 && ra.data.segundosRestantes <= 600);

    const rb = await B.post('/api/reservas', { eventoId: ev.id, unidades: ['f-A-2', 'f-A-3'] });
    assert.equal(rb.status, 409);
    assert.equal(rb.data.codigo, 'NO_DISPONIBLE');
    assert.deepEqual(rb.data.ids, ['f-A-2']);
    assert.equal((await B.get(`/api/reservas?eventoId=${ev.id}`)).data.items.length, 0, 'todo o nada: f-A-3 tampoco se retuvo');

    assert.equal((await B.post('/api/reservas', { eventoId: ev.id, unidades: ['M1-FULL'] })).status, 409, 'mesa completa choca con una silla ajena');
    assert.equal((await B.post('/api/reservas', { eventoId: ev.id, unidades: ['M1-S2', 'f-A-3'] })).status, 200);

    const mapaA = (await A.get(`/api/eventos/${ev.id}/mapa`)).data;
    assert.deepEqual(mapaA.misReservas.map((i) => i.id).sort(), ['M1-S1', 'f-A-1', 'f-A-2']);
    assert.ok(!mapaA.idsBloqueados.includes('f-A-1'), 'mis propias reservas no aparecen como bloqueadas');
    assert.ok(mapaA.idsBloqueados.includes('f-A-3') && mapaA.idsBloqueados.includes('M1-S2'));
    assert.ok(mapaA.idsBloqueados.includes('M1-FULL'), 'la mesa completa queda bloqueada para los demás');

    // — presupuesto calculado en el servidor —
    const cot = (await A.post('/api/cotizar', { eventoId: ev.id })).data;
    assert.equal(cot.lineas.length, 3);
    assert.equal(cot.total.precioBase, 255); // 95 + 95 + 65
    assert.equal(cot.total.iva, 25.5);
    assert.equal(cot.total.feeEuroTickets, 20.4);
    assert.equal(cot.total.precioTotal, 300.9);

    // — validaciones del checkout —
    assert.equal((await A.post('/api/checkout', { ...DATOS, eventoId: ev.id, aceptaCondiciones: false })).status, 400);
    assert.equal((await A.post('/api/checkout', { ...DATOS, eventoId: ev.id, email: 'no-es-email' })).status, 400);
    assert.equal((await A.post('/api/checkout', { ...DATOS, eventoId: ev.id, telefono: '600000000' })).status, 400, 'WhatsApp exige prefijo');
    assert.equal((await B.post('/api/checkout', { ...DATOS, eventoId: ev.id + 99 })).status, 404);

    // — compra (modo demo) —
    const compra = await A.post('/api/checkout', { ...DATOS, eventoId: ev.id });
    assert.equal(compra.status, 200);
    assert.equal(compra.data.modo, 'demo');
    assert.equal(compra.data.tickets.length, 3);
    for (const t of compra.data.tickets) {
      assert.match(t.qrData, /^BT1\.[\w-]{22}\.[\w-]{22}$/);
      assert.match(t.id, /^BT-[0-9A-Z]{8}$/);
      assert.equal(t.validado, false);
    }
    assert.equal(compra.data.tickets[0].desgloseFinanciero.moneda, 'EUR');

    await esperar(150); // la entrega por email/WhatsApp es en segundo plano
    assert.equal(s.correos.length, 1);
    assert.equal(s.correos[0].para, 'ana@example.com');
    assert.match(s.correos[0].asunto, /\[PRUEBA\].*Biotickets/);
    assert.equal(s.correos[0].adjuntos[0].nombre.endsWith('.pdf'), true);
    const pdfMail = await PDFDocument.load(s.correos[0].adjuntos[0].contenido);
    assert.equal(pdfMail.getPageCount(), 3, 'una página por entrada');
    assert.equal(s.whatsapps.length, 0, 'sin credenciales de WhatsApp no se intenta enviar');
    assert.equal(s.db.get("SELECT estado FROM envios WHERE canal = 'whatsapp'").estado, 'NO_CONFIGURADO');

    // — ya no se pueden retener —
    const rc = await B.post('/api/reservas', { eventoId: ev.id, unidades: ['f-A-1'] });
    assert.equal(rc.status, 409);
    const mapaB = (await B.get(`/api/eventos/${ev.id}/mapa`)).data;
    assert.ok(mapaB.idsVendidos.includes('f-A-1') && mapaB.idsVendidos.includes('M1-S1'));
    assert.ok(mapaB.idsVendidos.includes('M1-FULL'), 'la mesa completa ya no se puede vender: una silla está vendida');
    assert.ok(!mapaB.idsBloqueados.includes('M1-S2'), 'mi silla M1-S2 no aparece como bloqueada para mí');

    // — descargas de PDF con token —
    const { ordenId, token } = compra.data;
    const pdf = await A.get(`/api/ordenes/${ordenId}/pdf?t=${token}`, { raw: true });
    assert.equal(pdf.status, 200);
    assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    assert.equal(pdf.data.subarray(0, 5).toString(), '%PDF-');
    assert.equal((await B.get(`/api/ordenes/${ordenId}/pdf?t=${token.slice(0, -1)}x`)).status, 404, 'token incorrecto');
    assert.equal((await B.get(`/api/ordenes/${ordenId}/pdf`)).status, 404, 'sin token');
    const uno = await B.get(`/api/tickets/${compra.data.tickets[1].id}/pdf?t=${token}`, { raw: true });
    assert.equal(uno.status, 200);
    assert.equal((await PDFDocument.load(uno.data)).getPageCount(), 1);

    // — mis tickets: solo los de mi sesión (o por enlace con token) —
    assert.equal((await A.get('/api/mis-tickets')).data.length, 3);
    assert.equal((await B.get('/api/mis-tickets')).data.length, 0);
    assert.equal((await B.get(`/api/mis-tickets?orden=${ordenId}&t=${token}`)).data.length, 3);
    assert.equal((await B.get(`/api/mis-tickets?orden=${ordenId}&t=falso`)).data.length, 0);

    // — reenvío: email y WhatsApp —
    const re = await A.post(`/api/ordenes/${ordenId}/enviar?t=${token}`, { canal: 'email' });
    assert.equal(re.data.resultados[0].estado, 'ENVIADO');
    assert.equal(s.correos.length, 2);
    const rw = await A.post(`/api/ordenes/${ordenId}/enviar?t=${token}`, { canal: 'whatsapp', destino: '12025550123' });
    assert.equal(rw.status, 400, 'sin prefijo +');
    assert.equal((await A.post(`/api/ordenes/${ordenId}/enviar?t=${token}`, { canal: 'whatsapp', destino: '+1 202 555 0123' })).data.resultados[0].estado, 'NO_CONFIGURADO', 'WhatsApp automático sin configurar');

    // — puerta —
    const P = cliente(s.base);
    assert.equal((await P.post('/api/validar', { codigo: compra.data.tickets[0].qrData })).status, 401, 'sin sesión');
    assert.equal((await P.post('/api/auth/login', { email: 'admin@test.es', password: 'mala' })).status, 401);
    assert.equal((await P.post('/api/auth/login', { email: 'admin@test.es', password: 'Admin12345678' })).status, 200);

    const [t1, t2, t3] = compra.data.tickets;
    const v1 = (await P.post('/api/validar', { codigo: t1.qrData, eventoId: ev.id })).data;
    assert.equal(v1.estado, 'VALIDO');
    assert.equal(v1.ticket.validado, true);
    assert.equal(v1.ticket.qrData, '', 'el escáner nunca recibe el QR');
    const v1b = (await P.post('/api/validar', { codigo: t1.qrData })).data;
    assert.equal(v1b.estado, 'USADO');
    assert.equal(v1b.ok, false);
    assert.equal((await P.post('/api/validar', { codigo: t2.id.toLowerCase() })).data.estado, 'VALIDO', 'código manual');
    assert.equal((await P.post('/api/validar', { codigo: t3.qrData, eventoId: ev.id + 1 })).data.estado, 'INVALIDO', 'otro evento');

    const falso = t3.qrData.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'));
    assert.equal((await P.post('/api/validar', { codigo: falso })).data.estado, 'INVALIDO', 'QR manipulado');
    assert.equal((await P.post('/api/validar', { codigo: t3.qrData.split('.')[1] })).data.estado, 'INVALIDO', 'solo el ID, sin firma');
    assert.equal((await P.post('/api/validar', { codigo: 'BT-123456' })).data.estado, 'INVALIDO', 'formato antiguo');

    // — dos puertas a la vez: solo una entra —
    const carrera = await Promise.all(Array.from({ length: 12 }, () => P.post('/api/validar', { codigo: t3.qrData })));
    assert.equal(carrera.filter((r) => r.data.estado === 'VALIDO').length, 1);
    assert.equal(carrera.filter((r) => r.data.estado === 'USADO').length, 11);

    const staff = (await P.get(`/api/staff/tickets?eventoId=${ev.id}`)).data;
    assert.equal(staff.length, 3);
    assert.equal(staff.filter((t) => t.validado).length, 3);
    assert.ok(staff.every((t) => t.qrData === ''));

    const liq = (await P.get(`/api/reportes/liquidacion?eventoId=${ev.id}`)).data;
    assert.equal(liq.totalEntradasVendidas, 3);
    assert.equal(liq.recaudadoTotal, 300.9);
    assert.equal(liq.estadoTransferencia, 'PENDIENTE');
    assert.equal((await A.get(`/api/reportes/pyg?eventoId=${ev.id}`)).status, 401);
  } finally {
    await s.cerrar();
  }
});

test('carrera: 25 visitantes piden el mismo asiento y solo uno lo consigue', async () => {
  const s = await levantar();
  try {
    const ev = (await cliente(s.base).get('/api/eventos')).data.find((e) => e.moneda === 'EUR');
    const clientes = Array.from({ length: 25 }, () => cliente(s.base));
    const res = await Promise.all(clientes.map((c) => c.post('/api/reservas', { eventoId: ev.id, unidades: ['f-B-5'] })));
    assert.equal(res.filter((r) => r.status === 200).length, 1);
    assert.equal(res.filter((r) => r.status === 409).length, 24);
    assert.equal(s.db.get("SELECT COUNT(*) AS n FROM reservas WHERE unidad_id = 'f-B-5'").n, 1);
  } finally {
    await s.cerrar();
  }
});

test('las reservas caducan a los 10 minutos y el asiento vuelve a estar libre', async () => {
  const reloj = { t: Date.now() };
  const s = await levantar({ reloj });
  try {
    const A = cliente(s.base);
    const B = cliente(s.base);
    const ev = (await A.get('/api/eventos')).data.find((e) => e.moneda === 'EUR');
    await A.post('/api/reservas', { eventoId: ev.id, unidades: ['f-C-1'] });
    assert.equal((await B.post('/api/reservas', { eventoId: ev.id, unidades: ['f-C-1'] })).status, 409);
    reloj.t += 9 * 60_000;
    assert.equal((await B.post('/api/reservas', { eventoId: ev.id, unidades: ['f-C-1'] })).status, 409);
    reloj.t += 61_000;
    assert.equal((await B.post('/api/reservas', { eventoId: ev.id, unidades: ['f-C-1'] })).status, 200);
    // el carrito de A caducó: no puede pagar
    const r = await A.post('/api/checkout', { ...DATOS, eventoId: ev.id });
    assert.equal(r.status, 409);
    assert.equal(r.data.codigo, 'RESERVA_CADUCADA');
  } finally {
    await s.cerrar();
  }
});

test('límites: máximo de entradas, ids inventados, liberar y eventos cerrados', async () => {
  const s = await levantar();
  try {
    const A = cliente(s.base);
    const ev = (await A.get('/api/eventos')).data.find((e) => e.moneda === 'EUR');
    const nueve = Array.from({ length: 9 }, (_, i) => `ZP-z-pista-1:${i + 1}`);
    assert.equal((await A.post('/api/reservas', { eventoId: ev.id, unidades: nueve })).status, 400);
    assert.equal((await A.post('/api/reservas', { eventoId: ev.id, unidades: nueve.slice(0, 8) })).status, 200);
    assert.equal((await A.post('/api/reservas', { eventoId: ev.id, unidades: ['f-A-1'] })).data.codigo, 'LIMITE_ENTRADAS', 'el carrito suma las ya retenidas');
    assert.equal((await A.post('/api/reservas', { eventoId: ev.id, unidades: ['ZP-z-pista-1:201'] })).status, 400, 'más allá del aforo de la zona');
    assert.equal((await A.post('/api/reservas', { eventoId: ev.id, unidades: ['no-existe'] })).data.codigo, 'UNIDAD_INVALIDA');
    const lib = await A.post('/api/reservas/liberar', { eventoId: ev.id, unidades: ['ZP-z-pista-1:1', 'ZP-z-pista-1:2'] });
    assert.equal(lib.data.liberadas, 2);
    assert.equal(lib.data.items.length, 6);
    assert.equal((await A.post('/api/reservas/liberar', { eventoId: ev.id, todas: true })).data.items.length, 0);
    // mesa completa + sillas sueltas de la misma mesa: excluyentes también en tu propio carrito
    assert.equal((await A.post('/api/reservas', { eventoId: ev.id, unidades: ['M2-S1', 'M2-FULL'] })).data.codigo, 'CONFLICTO_CARRITO');
    assert.equal((await A.post('/api/reservas', { eventoId: ev.id, unidades: ['M2-S1'] })).status, 200);
    assert.equal((await A.post('/api/reservas', { eventoId: ev.id, unidades: ['M2-FULL'] })).data.codigo, 'CONFLICTO_CARRITO');
    assert.equal((await A.post('/api/reservas', { eventoId: ev.id, unidades: ['M2-S2'] })).status, 200, 'dos sillas de la misma mesa sí');
    await A.post('/api/reservas/liberar', { eventoId: ev.id, unidades: ['M2-S1', 'M2-S2'] });
    const mapa = (await A.get(`/api/eventos/${ev.id}/mapa`)).data;
    assert.equal(mapa.disponibilidadZonas['z-pista-1'].disponibles, 200);
    assert.equal(mapa.disponibilidadZonas.GEN.aforo, 100);

    // evento cancelado: no se vende ni se ve
    const admin = cliente(s.base);
    await admin.post('/api/auth/login', { email: 'admin@test.es', password: 'Admin12345678' });
    assert.equal((await admin.put(`/api/eventos/${ev.id}`, { estado: 'CANCELADO' })).status, 200);
    assert.equal((await A.post('/api/reservas', { eventoId: ev.id, unidades: ['f-A-1'] })).status, 404);
    assert.equal((await A.get('/api/eventos')).data.length, 1);
    assert.equal((await admin.get('/api/eventos')).data.length, 2, 'el staff sí lo ve');
  } finally {
    await s.cerrar();
  }
});

test('mapa: solo el staff edita, y no se pueden quitar asientos vendidos', async () => {
  const s = await levantar();
  try {
    const A = cliente(s.base);
    const ev = (await A.get('/api/eventos')).data.find((e) => e.moneda === 'EUR');
    const mapa = (await A.get(`/api/eventos/${ev.id}/mapa`)).data.mapa;
    assert.equal((await A.put(`/api/eventos/${ev.id}/mapa`, { mapa })).status, 401);

    await A.post('/api/reservas', { eventoId: ev.id, unidades: ['f-A-1'] });
    await A.post('/api/checkout', { ...DATOS, eventoId: ev.id, whatsappOptIn: false });

    const admin = cliente(s.base);
    await admin.post('/api/auth/login', { email: 'admin@test.es', password: 'Admin12345678' });
    const sinFila = { ...mapa, filas: mapa.filas.filter((f) => f.id !== 'f-A') };
    const r = await admin.put(`/api/eventos/${ev.id}/mapa`, { mapa: sinFila });
    assert.equal(r.status, 409);
    assert.equal(r.data.codigo, 'MAPA_CON_VENTAS');
    const ampliado = { ...mapa, filas: mapa.filas.map((f) => (f.id === 'f-A' ? { ...f, asientos: 14, precioBase: 120 } : f)) };
    assert.equal((await admin.put(`/api/eventos/${ev.id}/mapa`, { mapa: ampliado })).status, 200);
    assert.equal((await A.get(`/api/eventos/${ev.id}/mapa`)).data.mapa.filas[0].asientos, 14);
    const dup = { ...mapa, mesas: [{ id: 'f-A', nombre: 'x', sillas: 2, precioSillaBase: 1 }] };
    assert.equal((await admin.put(`/api/eventos/${ev.id}/mapa`, { mapa: dup })).data.codigo, 'MAPA_INVALIDO');
    assert.equal((await admin.del(`/api/eventos/${ev.id}`)).data.codigo, 'EVENTO_CON_VENTAS');
  } finally {
    await s.cerrar();
  }
});

test('Stripe: sesión de pago, webhook firmado, idempotencia y control del importe', async () => {
  const s = await levantar({ overrides: { pagos: { modo: 'stripe', stripeKey: 'sk_test_x', stripeWebhookSecret: 'whsec_t' } } });
  try {
    const A = cliente(s.base);
    const B = cliente(s.base);
    const ev = (await A.get('/api/eventos')).data.find((e) => e.moneda === 'EUR');
    await A.post('/api/reservas', { eventoId: ev.id, unidades: ['f-A-4', 'f-A-5'] });
    const total = (await A.post('/api/cotizar', { eventoId: ev.id })).data.total.precioTotal;

    const co = await A.post('/api/checkout', { ...DATOS, eventoId: ev.id, whatsappOptIn: false });
    assert.equal(co.data.modo, 'stripe');
    assert.match(co.data.url, /^https:\/\/checkout\.stripe\.com\//);
    const sesion = s.stripeLlamadas[0].body;
    assert.equal(sesion['line_items[0][price_data][unit_amount]'], '11210'); // 95 + 10% IVA (9,50) + 8% fee (7,60) = 112,10 €
    assert.equal(sesion['line_items[0][price_data][currency]'], 'eur');
    assert.equal(sesion['metadata[orden_id]'], co.data.ordenId);
    assert.equal(sesion.mode, 'payment');

    // pendiente: sin tickets, pero los asientos siguen retenidos
    const pend = (await A.get(`/api/ordenes/${co.data.ordenId}?t=${co.data.token}`)).data;
    assert.equal(pend.estado, 'PENDIENTE');
    assert.equal(pend.tickets.length, 0);
    assert.equal((await B.post('/api/reservas', { eventoId: ev.id, unidades: ['f-A-4'] })).status, 409);

    const evento = (importe, extra = {}) => Buffer.from(JSON.stringify({
      id: 'evt_1', type: 'checkout.session.completed',
      data: { object: { id: 'cs_test_1', client_reference_id: co.data.ordenId, payment_status: 'paid', amount_total: importe, currency: 'eur', payment_intent: 'pi_123', metadata: { orden_id: co.data.ordenId }, ...extra } },
    }));
    const firmar = (cuerpo, secreto = 'whsec_t', t = Math.floor(Date.now() / 1000)) =>
      `t=${t},v1=${crypto.createHmac('sha256', secreto).update(`${t}.`).update(cuerpo).digest('hex')}`;
    const enviarWebhook = (cuerpo, cab) => B.post('/api/stripe/webhook', cuerpo, { cabeceras: { 'Content-Type': 'application/json', 'stripe-signature': cab } });

    const importeOk = Math.round(total * 100);
    assert.equal(importeOk, 2 * 11210, 'el total lo fija el servidor, no el cliente');
    const cuerpoOk = evento(importeOk);
    assert.equal((await enviarWebhook(cuerpoOk, 'garbage')).status, 400, 'firma ausente/ilegible');
    assert.equal((await enviarWebhook(cuerpoOk, firmar(cuerpoOk, 'whsec_otro'))).status, 400, 'firma de otro secreto');
    assert.equal((await A.get(`/api/ordenes/${co.data.ordenId}?t=${co.data.token}`)).data.estado, 'PENDIENTE');

    // importe manipulado → no se emiten entradas
    const cuerpoMal = evento(importeOk - 1000);
    assert.equal((await enviarWebhook(cuerpoMal, firmar(cuerpoMal))).data.conflicto, true);
    assert.equal((await A.get(`/api/ordenes/${co.data.ordenId}?t=${co.data.token}`)).data.estado, 'CONFLICTO');
    assert.equal(s.db.get('SELECT COUNT(*) AS n FROM tickets').n, 0);

    // nueva orden con el importe correcto
    const co2 = await A.post('/api/checkout', { ...DATOS, eventoId: ev.id, whatsappOptIn: false });
    assert.equal(co2.status, 200);
    const cuerpo2 = Buffer.from(JSON.stringify({ id: 'evt_2', type: 'checkout.session.completed', data: { object: { id: 'cs_test_2', client_reference_id: co2.data.ordenId, payment_status: 'paid', amount_total: importeOk, currency: 'eur', payment_intent: 'pi_999' } } }));
    const w = await enviarWebhook(cuerpo2, firmar(cuerpo2));
    assert.equal(w.status, 200);
    assert.equal(w.data.estado, 'PAGADA');
    await esperar(150);
    assert.equal(s.db.get('SELECT COUNT(*) AS n FROM tickets').n, 2);
    assert.equal(s.correos.length, 1);
    const w2 = await enviarWebhook(cuerpo2, firmar(cuerpo2)); // Stripe reintenta: idempotente
    assert.equal(w2.status, 200);
    assert.equal(s.db.get('SELECT COUNT(*) AS n FROM tickets').n, 2);
    await esperar(100);
    assert.equal(s.correos.length, 1, 'no se reenvía el email en el reintento');

    const pagada = (await A.get(`/api/ordenes/${co2.data.ordenId}?t=${co2.data.token}`)).data;
    assert.equal(pagada.estado, 'PAGADA');
    assert.equal(pagada.tickets.length, 2);
    assert.equal(pagada.tickets[0].stripePaymentId, 'pi_999');
    assert.match(s.correos[0].asunto, /^Tus entradas/, 'sin marca de prueba en modo real');
  } finally {
    await s.cerrar();
  }
});

test('Stripe: sesión caducada libera los asientos', async () => {
  const s = await levantar({ overrides: { pagos: { modo: 'stripe', stripeKey: 'sk_test_x', stripeWebhookSecret: 'whsec_t' } } });
  try {
    const A = cliente(s.base);
    const ev = (await A.get('/api/eventos')).data.find((e) => e.moneda === 'EUR');
    await A.post('/api/reservas', { eventoId: ev.id, unidades: ['f-B-7'] });
    const co = await A.post('/api/checkout', { ...DATOS, eventoId: ev.id, whatsappOptIn: false });
    const cuerpo = Buffer.from(JSON.stringify({ id: 'evt_x', type: 'checkout.session.expired', data: { object: { id: 'cs_test_1', client_reference_id: co.data.ordenId } } }));
    const t = Math.floor(Date.now() / 1000);
    const sig = `t=${t},v1=${crypto.createHmac('sha256', 'whsec_t').update(`${t}.`).update(cuerpo).digest('hex')}`;
    assert.equal((await cliente(s.base).post('/api/stripe/webhook', cuerpo, { cabeceras: { 'Content-Type': 'application/json', 'stripe-signature': sig } })).status, 200);
    assert.equal(s.db.get('SELECT COUNT(*) AS n FROM reservas').n, 0);
    assert.equal((await cliente(s.base).post('/api/reservas', { eventoId: ev.id, unidades: ['f-B-7'] })).status, 200);
  } finally {
    await s.cerrar();
  }
});

test('WhatsApp automático (Cloud API) cuando está configurado', async () => {
  const s = await levantar({ overrides: { whatsapp: { token: 'tok', phoneId: '123' } } });
  try {
    const A = cliente(s.base);
    const ev = (await A.get('/api/eventos')).data.find((e) => e.moneda === 'EUR');
    await A.post('/api/reservas', { eventoId: ev.id, unidades: ['f-B-8'] });
    const co = (await A.post('/api/checkout', { ...DATOS, eventoId: ev.id })).data;
    await esperar(150);
    assert.equal(s.whatsapps.length, 1, 'con opt-in se envía solo tras la compra');
    assert.equal(s.whatsapps[0].a, '34600000000');
    assert.match(s.whatsapps[0].urlPdf, new RegExp(`/api/ordenes/${co.ordenId}/pdf\\?t=${co.token}$`));
    const r = await A.post(`/api/ordenes/${co.ordenId}/enviar?t=${co.token}`, { canal: 'whatsapp', destino: '+57 300 123 4567' });
    assert.equal(r.data.resultados[0].estado, 'ENVIADO');
    assert.equal(s.whatsapps.at(-1).a, '573001234567');
    assert.ok(s.db.get("SELECT 1 AS x FROM envios WHERE canal = 'whatsapp' AND estado = 'ENVIADO'"));
    // límite de reenvíos por pedido
    let ultimo;
    for (let i = 0; i < 8; i++) ultimo = await A.post(`/api/ordenes/${co.ordenId}/enviar?t=${co.token}`, { canal: 'email' });
    assert.equal(ultimo.status, 429);
  } finally {
    await s.cerrar();
  }
});

test('seguridad: origen cruzado, tipo de contenido, datos privados y permisos', async () => {
  const s = await levantar();
  try {
    const A = cliente(s.base);
    const ev = (await A.get('/api/eventos')).data[0];
    assert.equal((await A.post('/api/reservas', { eventoId: ev.id, unidades: ['f-A-1'] }, { cabeceras: { Origin: 'https://sitio-malicioso.example' } })).status, 403);
    assert.equal((await A.post('/api/reservas', { eventoId: ev.id, unidades: ['f-A-1'] }, { cabeceras: { Origin: s.base } })).status, 200);
    assert.equal((await A.post('/api/reservas', Buffer.from('eventoId=1'), { cabeceras: { 'Content-Type': 'application/x-www-form-urlencoded' } })).status, 415);
    assert.equal((await A.post('/api/reservas', Buffer.from('{mal'), { cabeceras: { 'Content-Type': 'application/json' } })).status, 400);
    const grande = Buffer.from(JSON.stringify({ eventoId: ev.id, basura: 'x'.repeat(300_000) }));
    assert.equal((await A.post('/api/reservas', grande, { cabeceras: { 'Content-Type': 'application/json' } })).status, 413);

    const prom = (await A.get('/api/promotores')).data;
    assert.ok(prom.length === 2 && prom.every((p) => p.iban === undefined && p.correo === undefined && p.retencionGarantiaPct === undefined), 'el público no ve IBAN ni datos de contrato');
    assert.equal((await A.post('/api/promotores', { nombreEmpresa: 'Intruso' })).status, 401);
    assert.equal((await A.post('/api/eventos', { nombre: 'x' })).status, 401);
    assert.equal((await A.get('/api/staff/tickets')).status, 401);
    assert.equal((await A.get('/api/auth/me')).data.usuario, null);

    const h = await A.get('/api/health');
    assert.equal(h.headers.get('x-content-type-options'), 'nosniff');
    assert.match(h.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal((await A.get('/api/no-existe')).status, 404);
    assert.equal((await A.get('/../../etc/passwd')).status, 404);

    // login: límite de intentos
    const L = cliente(s.base);
    let st;
    for (let i = 0; i < 10; i++) st = (await L.post('/api/auth/login', { email: 'admin@test.es', password: `mala-${i}` })).status;
    assert.equal(st, 429);
    assert.equal((await L.post('/api/auth/login', { email: 'admin@test.es', password: 'Admin12345678' })).status, 429, 'bloqueado también con la contraseña buena');
  } finally {
    await s.cerrar();
  }
});

test('promotor: solo ve y valida sus eventos, según permisos', async () => {
  const s = await levantar();
  try {
    const { hashPassword } = await import('../server/auth.js');
    s.db.run("INSERT INTO usuarios (email, nombre, rol, promotor_id, pass, creado) VALUES ('prom@test.es','Promotor ES','PROMOTOR',1,?,?)", hashPassword('Promotor12345'), new Date().toISOString());
    s.db.run("INSERT INTO usuarios (email, nombre, rol, promotor_id, pass, creado) VALUES ('val@test.es','Puerta','VALIDADOR',NULL,?,?)", hashPassword('Validador12345'), new Date().toISOString());
    const A = cliente(s.base);
    const eventos = (await A.get('/api/eventos')).data;
    const esp = eventos.find((e) => e.moneda === 'EUR');
    const col = eventos.find((e) => e.moneda === 'COP');
    await A.post('/api/reservas', { eventoId: col.id, unidades: ['f-VIP1-1'] });
    const compra = (await A.post('/api/checkout', { ...DATOS, eventoId: col.id, whatsappOptIn: false })).data;
    assert.equal(compra.tickets[0].desgloseFinanciero.moneda, 'COP');

    const P = cliente(s.base);
    await P.post('/api/auth/login', { email: 'prom@test.es', password: 'Promotor12345' });
    assert.equal((await P.get(`/api/reportes/pyg?eventoId=${esp.id}`)).status, 200);
    assert.equal((await P.get(`/api/reportes/pyg?eventoId=${col.id}`)).status, 403, 'evento de otro promotor');
    assert.equal((await P.post('/api/validar', { codigo: compra.tickets[0].qrData })).data.estado, 'INVALIDO', 'entrada de otro promotor');
    assert.equal((await P.post('/api/eventos', { nombre: 'x' })).status, 403);
    assert.equal((await P.get(`/api/staff/tickets?eventoId=${col.id}`)).status, 403);

    const V = cliente(s.base);
    await V.post('/api/auth/login', { email: 'val@test.es', password: 'Validador12345' });
    assert.equal((await V.post('/api/validar', { codigo: compra.tickets[0].qrData })).data.estado, 'VALIDO');
    assert.equal((await V.get(`/api/reportes/pyg?eventoId=${col.id}`)).status, 403, 'un validador no ve reportes');
  } finally {
    await s.cerrar();
  }
});
