import { resolverUnidad, indiceBase, unidadesFijas, zonasVendibles, enConflicto, sufijoDia, diasDelEvento } from '../shared/unidades.js';
import { HttpError } from './util.js';

const ZONA_ID_RE = /^ZP-(.+):(\d+)(-D\d+)?$/;

export const limpiarReservas = (db, now) => db.run('DELETE FROM reservas WHERE expira <= ?', now);

function leerOcupacion(db, eventoId) {
  const vendidas = db.all("SELECT unidad_id AS id FROM tickets WHERE evento_id = ? AND estado <> 'ANULADO'", eventoId).map((r) => r.id);
  const reservas = db.all('SELECT unidad_id AS id, sid, expira, orden_id AS ordenId FROM reservas WHERE evento_id = ?', eventoId);
  return { vendidas, reservas };
}

/** Estado del mapa para un visitante: lo vendido, lo retenido por OTROS y lo retenido por mí. */
export function estadoMapa(db, { evento, mapa, sid, now }) {
  limpiarReservas(db, now);
  const { vendidas, reservas } = leerOcupacion(db, evento.id);
  const idsVendidos = new Set(vendidas);
  const idsBloqueados = new Set(reservas.filter((r) => r.sid !== sid).map((r) => r.id));
  const mias = reservas.filter((r) => r.sid === sid);

  // Mesas y palcos: si una silla está ocupada, la unidad "completa" también lo está (y viceversa).
  const indice = indiceBase(mapa);
  const conGrupo = [];
  for (const id of [...idsVendidos, ...idsBloqueados]) {
    const u = resolverUnidad(evento, mapa, id, indice);
    if (u?.grupo) conGrupo.push({ u, vendida: idsVendidos.has(id) });
  }
  if (conGrupo.length) {
    const porGrupo = new Map();
    for (const u of unidadesFijas(evento, mapa)) if (u.grupo) (porGrupo.get(u.grupo) ?? porGrupo.set(u.grupo, []).get(u.grupo)).push(u);
    for (const { u, vendida } of conGrupo) {
      for (const otra of porGrupo.get(u.grupo) ?? []) {
        if (enConflicto(u, otra) && !idsVendidos.has(otra.id)) (vendida ? idsVendidos : idsBloqueados).add(otra.id);
      }
    }
  }

  // Disponibilidad de zonas de pie / admisión general (por aforo y por día en ferias).
  const disponibilidadZonas = {};
  const dias = diasDelEvento(evento);
  for (const z of zonasVendibles(mapa)) {
    for (let d = 1; d <= dias; d++) {
      const clave = z.id + sufijoDia(evento, d);
      const prefijo = `ZP-${z.id}:`;
      const suf = sufijoDia(evento, d);
      const cuenta = (ids) => ids.filter((id) => id.startsWith(prefijo) && id.endsWith(suf) && ZONA_ID_RE.test(id)).length;
      const v = cuenta([...idsVendidos]);
      const b = cuenta([...idsBloqueados]);
      disponibilidadZonas[clave] = { aforo: z.aforo, vendidas: v, bloqueadas: b, disponibles: Math.max(0, z.aforo - v - b) };
    }
  }

  const expira = mias.length ? Math.min(...mias.map((m) => m.expira)) : null;
  return {
    idsVendidos: [...idsVendidos],
    idsBloqueados: [...idsBloqueados],
    misReservas: mias.map((m) => m.id),
    expira,
    segundosRestantes: expira ? Math.max(0, Math.ceil((expira - now) / 1000)) : 0,
    disponibilidadZonas,
  };
}

export function unidadesDeReservas(db, { evento, mapa, sid, now }) {
  limpiarReservas(db, now);
  const indice = indiceBase(mapa);
  return db
    .all('SELECT unidad_id AS id, expira FROM reservas WHERE evento_id = ? AND sid = ? ORDER BY rowid', evento.id, sid)
    .map((r) => ({ u: resolverUnidad(evento, mapa, r.id, indice), expira: r.expira }))
    .filter((x) => x.u);
}

/**
 * Reserva atómica. Todo o nada: si alguna unidad no está libre no se retiene ninguna.
 * La exclusión la garantiza BEGIN IMMEDIATE + la clave primaria (evento_id, unidad_id).
 */
export function reservar(db, { evento, mapa, sid, ids, now, cfg }) {
  if (!Array.isArray(ids) || ids.length === 0) throw new HttpError(400, 'No has indicado ningún asiento.', 'SIN_UNIDADES');
  const pedidas = [...new Set(ids.map(String))];
  if (pedidas.length > cfg.maxEntradasPorCompra) {
    throw new HttpError(400, `Máximo ${cfg.maxEntradasPorCompra} entradas por compra.`, 'LIMITE_ENTRADAS');
  }
  if (evento.estado !== 'ACTIVO') throw new HttpError(409, 'Este evento no está disponible para la venta.', 'EVENTO_NO_ACTIVO');

  return db.tx(() => {
    limpiarReservas(db, now);
    const indice = indiceBase(mapa);
    const unidades = pedidas.map((id) => resolverUnidad(evento, mapa, id, indice));
    const invalidas = pedidas.filter((_, i) => !unidades[i]);
    if (invalidas.length) throw new HttpError(400, 'Alguno de los asientos no existe en este evento.', 'UNIDAD_INVALIDA', { ids: invalidas });

    const mias = db.all('SELECT unidad_id AS id, expira FROM reservas WHERE evento_id = ? AND sid = ?', evento.id, sid);
    const totalCarrito = new Set([...mias.map((m) => m.id), ...pedidas]);
    if (totalCarrito.size > cfg.maxEntradasPorCompra) {
      throw new HttpError(400, `Máximo ${cfg.maxEntradasPorCompra} entradas por compra.`, 'LIMITE_ENTRADAS');
    }

    const { vendidas, reservas } = leerOcupacion(db, evento.id);
    const vendidasSet = new Set(vendidas);
    const deOtros = reservas.filter((r) => r.sid !== sid);
    const ocupadasU = [...vendidas, ...deOtros.map((r) => r.id)].map((id) => resolverUnidad(evento, mapa, id, indice)).filter(Boolean);

    // Mesa/palco completo y sus sillas sueltas son excluyentes también dentro de TU carrito.
    const propias = mias.map((m) => resolverUnidad(evento, mapa, m.id, indice)).filter(Boolean);
    for (const u of unidades) {
      if ([...unidades, ...propias].some((o) => enConflicto(u, o))) {
        throw new HttpError(409, 'No puedes combinar la mesa o palco completo con sillas sueltas de la misma mesa o palco. Quita antes la otra selección.', 'CONFLICTO_CARRITO');
      }
    }

    const noDisponibles = [];
    for (const u of unidades) {
      const ocupada = vendidasSet.has(u.id) || deOtros.some((r) => r.id === u.id) || ocupadasU.some((o) => enConflicto(u, o));
      if (ocupada) noDisponibles.push(u.id);
    }
    if (noDisponibles.length) {
      throw new HttpError(409, 'Alguno de los asientos ya no está disponible. Elige otros.', 'NO_DISPONIBLE', { ids: noDisponibles });
    }

    const expira = mias.length ? Math.min(...mias.map((m) => m.expira)) : now + cfg.holdMinutos * 60_000;
    for (const u of unidades) {
      db.run(
        'INSERT INTO reservas (evento_id, unidad_id, sid, expira, orden_id) VALUES (?, ?, ?, ?, NULL) ON CONFLICT(evento_id, unidad_id) DO UPDATE SET expira = excluded.expira, orden_id = NULL WHERE reservas.sid = excluded.sid',
        evento.id, u.id, sid, expira
      );
    }
    return { expira, segundosRestantes: Math.max(0, Math.ceil((expira - now) / 1000)) };
  });
}

export function liberar(db, { eventoId, sid, ids }) {
  if (!Array.isArray(ids) || ids.length === 0) return 0;
  return db.tx(() => {
    let n = 0;
    for (const id of new Set(ids.map(String))) n += Number(db.run('DELETE FROM reservas WHERE evento_id = ? AND unidad_id = ? AND sid = ?', eventoId, id, sid).changes);
    return n;
  });
}
