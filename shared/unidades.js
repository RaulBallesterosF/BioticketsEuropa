// Reglas ÚNICAS de identificación y precio de las "unidades vendibles" del recinto.
// Las usan el servidor (reservas, compra, validación) y el mapa interactivo del navegador,
// así que un asiento tiene siempre el mismo ID en los dos lados.
//
// Formato de ID de unidad:
//   butaca de fila ........ "<fila.id>-<n>"            ej. f-A-3
//   palco completo ........ "<palco.id>-FULL"
//   silla de palco ........ "<palco.id>-S<n>"          (modoVenta INDIVIDUAL)
//   pareja de palco ....... "<palco.id>-P<k>"          (modoVenta PAREJAS)
//   mesa completa ......... "<mesa.id>-FULL"
//   silla de mesa ......... "<mesa.id>-S<n>"
//   zona de pie / general . "ZP-<zona.id>:<k>"         (k = nº de entrada 1..aforo; general = ZP-GEN:k)
// En ferias multidía se añade el sufijo "-D<día>" a cualquiera de ellos.

const DIA_RE = /-D(\d+)$/;
const ZONA_RE = /^ZP-(.+):(\d+)$/;

export const esMultidia = (evento) => evento?.tipoEvento === 'FERIA_MULTIDIA';

export function diasDelEvento(evento) {
  if (!esMultidia(evento)) return 1;
  const n = Number(evento.diasFeria) || (Array.isArray(evento.fechasFeria) ? evento.fechasFeria.length : 0);
  return Math.max(1, Math.min(n || 1, 31));
}

export const sufijoDia = (evento, dia = 1) => (esMultidia(evento) ? `-D${dia}` : '');
export const idConDia = (evento, dia, base) => base + sufijoDia(evento, dia);

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const numeroDe = (o) => String(o.numero ?? (String(o.id).replace(/\D/g, '') || '1'));
/** "Palco Oro" + 3 -> "Palco Oro #3"; si el nombre ya lleva el número ("Palco Oro #3") no se repite. */
const etiquetaNumerada = (o, num) => (/#\s*\d/.test(o.nombre) ? o.nombre : `${o.nombre} #${num}`);

/** Zonas de pie + admisión general, tratadas igual (se venden por aforo). */
export function zonasVendibles(mapa) {
  const zonas = (mapa?.zonasDePie ?? []).map((z) => ({
    id: String(z.id),
    nombre: z.nombre,
    precio: r2(z.precioBase),
    aforo: Math.max(0, Math.floor(Number(z.aforoMaximo) || 0)),
    color: z.color,
    x: z.x,
    y: z.y,
    ancho: z.ancho,
    alto: z.alto,
    general: false,
  }));
  const g = mapa?.aforoGeneral;
  if (g && Number(g.total) > 0) {
    zonas.push({
      id: 'GEN',
      nombre: g.nombre || 'Admisión general',
      precio: r2(g.precioBase),
      aforo: Math.floor(Number(g.total)),
      color: '#38bdf8',
      general: true,
    });
  }
  return zonas;
}

/** Unidades "fijas" (con posición propia) sin sufijo de día. */
function unidadesBase(mapa) {
  const out = [];
  for (const f of mapa?.filas ?? []) {
    const n = Math.max(0, Math.floor(Number(f.asientos) || 0));
    for (let i = 1; i <= n; i++) {
      out.push({
        base: `${f.id}-${i}`,
        tipo: 'FILA',
        numero: `${f.nombre} - Butaca ${i}`,
        zona: f.nombre,
        precio: r2(f.precioBase),
        grupo: null,
        parcial: false,
        extra: { filaNombre: f.nombre },
      });
    }
  }
  for (const p of mapa?.palcos ?? []) {
    const num = numeroDe(p);
    const modo = p.modoVenta || 'COMPLETO';
    const total = Math.max(1, Math.floor((Number(p.capacidad) || 0) + (Number(p.sillasAdicionales) || 0)));
    const precioSilla = r2(p.precioSillaIndividual ?? (Number(p.precioPalcoBase) || 0) / total);
    const grupo = `G:${p.id}`;
    if (modo === 'INDIVIDUAL') {
      for (let s = 1; s <= total; s++) {
        out.push({ base: `${p.id}-S${s}`, tipo: 'PALCO', numero: `${etiquetaNumerada(p, num)} - Silla ${s}`, zona: p.nombre, precio: precioSilla, grupo, parcial: true, extra: { palcoId: p.id, sillaIndex: s, modoVenta: 'INDIVIDUAL' } });
      }
    } else if (modo === 'PAREJAS') {
      for (let k = 1; k <= Math.floor(total / 2); k++) {
        out.push({ base: `${p.id}-P${k}`, tipo: 'PALCO', numero: `${etiquetaNumerada(p, num)} - Pareja ${k}`, zona: p.nombre, precio: r2(precioSilla * 2), grupo, parcial: true, extra: { palcoId: p.id, sillaIndex: k, modoVenta: 'PAREJAS' } });
      }
    } else {
      out.push({ base: `${p.id}-FULL`, tipo: 'PALCO', numero: etiquetaNumerada(p, num), zona: p.nombre, precio: r2(p.precioPalcoBase), grupo, parcial: false, extra: { palcoId: p.id, modoVenta: 'COMPLETO' } });
    }
  }
  for (const m of mapa?.mesas ?? []) {
    const num = numeroDe(m);
    const sillas = Math.max(1, Math.floor(Number(m.sillas) || 1));
    const grupo = `G:${m.id}`;
    out.push({ base: `${m.id}-FULL`, tipo: 'MESA', numero: etiquetaNumerada(m, num), zona: m.nombre, precio: r2((Number(m.precioSillaBase) || 0) * sillas), grupo, parcial: false, extra: { mesaId: m.id } });
    for (let s = 1; s <= sillas; s++) {
      out.push({ base: `${m.id}-S${s}`, tipo: 'MESA', numero: `${etiquetaNumerada(m, num)} - Silla ${s}`, zona: m.nombre, precio: r2(m.precioSillaBase), grupo, parcial: true, extra: { mesaId: m.id, sillaIndex: s } });
    }
  }
  return out;
}

function construir(evento, u, dia, idFinal) {
  const sufijo = esMultidia(evento) ? ` · Día ${dia}` : '';
  return {
    id: idFinal,
    base: u.base,
    tipo: u.tipo,
    numero: u.numero + sufijo,
    zona: u.zona,
    precioBase: u.precio,
    grupo: u.grupo ? u.grupo + sufijoDia(evento, dia) : null,
    parcial: u.parcial,
    diaFeria: dia,
    ...u.extra,
  };
}

/** Todas las unidades fijas (de un día concreto, o de todos si no se indica). */
export function unidadesFijas(evento, mapa, dia) {
  const dias = dia ? [dia] : Array.from({ length: diasDelEvento(evento) }, (_, i) => i + 1);
  const base = unidadesBase(mapa);
  const out = [];
  const vistos = new Set();
  for (const d of dias) {
    for (const u of base) {
      const id = u.base + sufijoDia(evento, d);
      if (vistos.has(id)) continue;
      vistos.add(id);
      out.push(construir(evento, u, d, id));
    }
  }
  return out;
}

export function indiceBase(mapa) {
  const idx = new Map();
  for (const u of unidadesBase(mapa)) if (!idx.has(u.base)) idx.set(u.base, u);
  return idx;
}

/** Devuelve la unidad (con precio) para un ID, o null si no existe en el mapa. */
export function resolverUnidad(evento, mapa, id, indice) {
  if (typeof id !== 'string' || id.length === 0 || id.length > 120) return null;
  let base = id;
  let dia = 1;
  if (esMultidia(evento)) {
    const m = DIA_RE.exec(id);
    if (!m) return null;
    dia = Number(m[1]);
    if (dia < 1 || dia > diasDelEvento(evento)) return null;
    base = id.slice(0, m.index);
  }
  const z = ZONA_RE.exec(base);
  if (z) {
    const zona = zonasVendibles(mapa).find((q) => q.id === z[1]);
    const k = Number(z[2]);
    if (!zona || !Number.isInteger(k) || k < 1 || k > zona.aforo) return null;
    return {
      id,
      base,
      tipo: 'ZONA_PIE',
      numero: `${zona.nombre} (Entrada ${k})${esMultidia(evento) ? ` · Día ${dia}` : ''}`,
      zona: zona.nombre,
      precioBase: zona.precio,
      grupo: null,
      parcial: false,
      zonaId: zona.id,
      slot: k,
      diaFeria: dia,
    };
  }
  const idx = indice ?? indiceBase(mapa);
  const u = idx.get(base);
  return u ? construir(evento, u, dia, id) : null;
}

/** ¿Chocan dos unidades? (misma mesa/palco y alguna es "completa") */
export function enConflicto(a, b) {
  if (!a || !b || a.id === b.id) return false;
  if (!a.grupo || a.grupo !== b.grupo) return false;
  return !a.parcial || !b.parcial;
}

/** Errores de coherencia de un mapa (IDs repetidos, precios o aforos inválidos). */
export function validarMapa(mapa) {
  const errores = [];
  if (!mapa || typeof mapa !== 'object') return ['El mapa no es válido.'];
  const ids = new Map();
  const reg = (tipo, id) => {
    const k = String(id);
    if (ids.has(k)) errores.push(`ID repetido "${k}" (${ids.get(k)} y ${tipo}).`);
    else ids.set(k, tipo);
    if (/[:\s]/.test(k)) errores.push(`El ID "${k}" no puede contener espacios ni ":".`);
  };
  (mapa.filas ?? []).forEach((f) => { reg('fila', f.id); if (!(f.precioBase >= 0)) errores.push(`Fila ${f.id}: precio inválido.`); if (!(f.asientos >= 0 && f.asientos <= 500)) errores.push(`Fila ${f.id}: nº de asientos inválido (0-500).`); });
  (mapa.palcos ?? []).forEach((p) => { reg('palco', p.id); if (!(p.precioPalcoBase >= 0)) errores.push(`Palco ${p.id}: precio inválido.`); });
  (mapa.mesas ?? []).forEach((m) => { reg('mesa', m.id); if (!(m.precioSillaBase >= 0)) errores.push(`Mesa ${m.id}: precio inválido.`); if (!(m.sillas >= 1 && m.sillas <= 40)) errores.push(`Mesa ${m.id}: nº de sillas inválido (1-40).`); });
  (mapa.zonasDePie ?? []).forEach((z) => { reg('zona', z.id); if (!(z.precioBase >= 0)) errores.push(`Zona ${z.id}: precio inválido.`); if (!(z.aforoMaximo >= 0 && z.aforoMaximo <= 100000)) errores.push(`Zona ${z.id}: aforo inválido.`); });
  if (ids.has('GEN')) errores.push('El ID "GEN" está reservado para la admisión general.');
  return errores;
}
