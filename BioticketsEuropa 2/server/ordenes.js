import { resolverUnidad, indiceBase } from '../shared/unidades.js';
import { calcularDesglose, sumarDesgloses, aMinor } from './pricing.js';
import { esViolacionUnica } from './db.js';
import { HttpError, codigoLegible, parseJson, rid } from './util.js';
import { limpiarReservas } from './seats.js';

/** Convierte las reservas vigentes del visitante en una orden pendiente de pago (precios calculados aquí, nunca por el cliente). */
export function crearOrden(db, { evento, mapa, sid, contacto, cfg, now, modo, ttlMs }) {
  return db.tx(() => {
    limpiarReservas(db, now);
    const indice = indiceBase(mapa);
    const mias = db.all('SELECT unidad_id AS id FROM reservas WHERE evento_id = ? AND sid = ? AND expira > ? ORDER BY rowid', evento.id, sid, now);
    if (mias.length === 0) throw new HttpError(409, 'Tu reserva ha caducado. Vuelve a elegir tus asientos.', 'RESERVA_CADUCADA');

    const items = [];
    for (const r of mias) {
      const u = resolverUnidad(evento, mapa, r.id, indice);
      if (!u) {
        db.run('DELETE FROM reservas WHERE evento_id = ? AND unidad_id = ?', evento.id, r.id);
        continue;
      }
      items.push({ unidadId: u.id, numero: u.numero, tipo: u.tipo, zona: u.zona, desglose: calcularDesglose(aMinor(u.precioBase), evento, cfg) });
    }
    if (items.length === 0) throw new HttpError(409, 'Tu reserva ya no es válida.', 'RESERVA_CADUCADA');

    // Una sola orden pendiente por visitante y evento.
    for (const p of db.all("SELECT id FROM ordenes WHERE sid = ? AND evento_id = ? AND estado = 'PENDIENTE'", sid, evento.id)) {
      db.run("UPDATE ordenes SET estado = 'CANCELADA' WHERE id = ?", p.id);
    }

    const total = sumarDesgloses(items.map((i) => i.desglose), evento.moneda);
    const id = rid(9);
    const token = rid(24);
    db.run(
      `INSERT INTO ordenes (id, token, evento_id, sid, email, nombre, telefono, whatsapp_ok, estado, moneda, total_minor, items, modo, creado)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PENDIENTE', ?, ?, ?, ?, ?)`,
      id, token, evento.id, sid, contacto.email, contacto.nombre, contacto.telefono || null, contacto.whatsappOk ? 1 : 0,
      evento.moneda, total.total, JSON.stringify(items), modo, new Date(now).toISOString()
    );
    // Mientras se paga, las reservas se alargan y quedan asociadas a la orden.
    db.run('UPDATE reservas SET expira = ?, orden_id = ? WHERE evento_id = ? AND sid = ?', now + ttlMs, id, evento.id, sid);
    return { id, token, items, total };
  });
}

export const obtenerOrden = (db, id) => {
  const o = db.get('SELECT * FROM ordenes WHERE id = ?', String(id));
  return o ? { ...o, items: parseJson(o.items, []) } : null;
};

export function cancelarOrden(db, ordenId, estado = 'CANCELADA') {
  return db.tx(() => {
    const o = db.get('SELECT estado FROM ordenes WHERE id = ?', ordenId);
    if (!o || o.estado !== 'PENDIENTE') return false;
    db.run('UPDATE ordenes SET estado = ? WHERE id = ?', estado, ordenId);
    db.run('DELETE FROM reservas WHERE orden_id = ?', ordenId);
    return true;
  });
}

export const ticketsDeOrden = (db, ordenId) => db.all('SELECT * FROM tickets WHERE orden_id = ? ORDER BY rowid', ordenId);

/**
 * Marca la orden como pagada y emite los tickets. Es idempotente (los webhooks de Stripe se reintentan).
 * Si entre medias alguien consiguió el mismo asiento, no se emite nada y la orden queda en CONFLICTO (reembolso manual).
 */
export function marcarPagada(db, ordenId, { paymentId = null, stripeSession = null, now }) {
  let resultado;
  try {
    resultado = db.tx(() => {
      const o = db.get('SELECT * FROM ordenes WHERE id = ?', ordenId);
      if (!o) throw new HttpError(404, 'Orden no encontrada.', 'ORDEN_NO_ENCONTRADA');
      if (o.estado === 'PAGADA') return { estado: 'PAGADA', yaProcesada: true };
      const items = parseJson(o.items, []);
      for (const it of items) {
        let codigo;
        for (let intento = 0; intento < 6; intento++) {
          codigo = codigoLegible();
          if (!db.get('SELECT 1 AS x FROM tickets WHERE codigo = ?', codigo)) break;
        }
        db.run(
          `INSERT INTO tickets (id, codigo, orden_id, evento_id, unidad_id, numero, zona, desglose, estado, tipo, comprador_email, comprador_nombre, telefono, creado)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PAGADO', 'PAGADO', ?, ?, ?, ?)`,
          rid(16), codigo, o.id, o.evento_id, it.unidadId, it.numero, it.zona, JSON.stringify(it.desglose), o.email, o.nombre, o.telefono, new Date(now).toISOString()
        );
      }
      db.run("UPDATE ordenes SET estado = 'PAGADA', pagado = ?, stripe_payment = COALESCE(?, stripe_payment), stripe_session = COALESCE(?, stripe_session), error = NULL WHERE id = ?", new Date(now).toISOString(), paymentId, stripeSession, o.id);
      db.run('DELETE FROM reservas WHERE orden_id = ? OR (evento_id = ? AND sid = ? AND unidad_id IN (' + items.map(() => '?').join(',') + '))', o.id, o.evento_id, o.sid, ...items.map((i) => i.unidadId));
      return { estado: 'PAGADA', yaProcesada: false };
    });
  } catch (e) {
    if (esViolacionUnica(e)) {
      db.run("UPDATE ordenes SET estado = 'CONFLICTO', error = ? WHERE id = ?", 'Asiento ya vendido a otra persona; requiere reembolso manual.', ordenId);
      return { estado: 'CONFLICTO', yaProcesada: false };
    }
    throw e;
  }
  return resultado;
}

/** Caduca órdenes pendientes antiguas y libera sus reservas. */
export function caducarOrdenes(db, now, maxEdadMs = 2 * 60 * 60 * 1000) {
  const limite = new Date(now - maxEdadMs).toISOString();
  let n = 0;
  for (const o of db.all("SELECT id FROM ordenes WHERE estado = 'PENDIENTE' AND creado < ?", limite)) {
    if (cancelarOrden(db, o.id, 'EXPIRADA')) n++;
  }
  return n;
}
