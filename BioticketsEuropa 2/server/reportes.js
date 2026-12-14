import { parseJson, formatearFechaEvento } from './util.js';
import { aMayor } from './pricing.js';

const r2 = (n) => Number((Math.round(n * 100) / 100).toFixed(2));

function totales(db, eventoId) {
  const t = { n: 0, total: 0, base: 0, iva: 0, pulep: 0, recargo: 0, fee: 0 };
  for (const r of db.all("SELECT desglose FROM tickets WHERE evento_id = ? AND estado <> 'ANULADO' AND tipo = 'PAGADO'", eventoId)) {
    const d = parseJson(r.desglose, {});
    t.n++;
    for (const k of ['total', 'base', 'iva', 'pulep', 'recargo', 'fee']) t[k] += d[k] || 0;
  }
  return t;
}

export function liquidacionD3(db, evento, promotor) {
  const t = totales(db, evento.id);
  const recaudado = aMayor(t.total);
  const fee = aMayor(t.fee);
  const retPct = Number(promotor.retencionGarantiaPct) || 10;
  const retencion = (recaudado * retPct) / 100;
  const neto = Math.max(0, recaudado - fee - retencion);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(evento.fecha || '');
  const fechaLiq = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + 3)).toISOString().slice(0, 10) : '';
  return {
    evento: evento.nombre,
    promotor: promotor.nombreEmpresa,
    iban: promotor.iban,
    totalEntradasVendidas: t.n,
    recaudadoTotal: r2(recaudado),
    desglose: { totalBase: r2(aMayor(t.base)), totalIva: r2(aMayor(t.iva)), totalPulep: r2(aMayor(t.pulep)), totalFeeEuroTickets: r2(fee), retencionGarantiaD3: r2(retencion) },
    netoAPagarPromotor: r2(neto),
    moneda: evento.moneda,
    fechaLiquidacionD3: fechaLiq ? formatearFechaEvento(fechaLiq) : '',
    // La plataforma no ejecuta transferencias: el estado real lo gestiona el equipo financiero.
    estadoTransferencia: 'PENDIENTE',
  };
}

export function reportePyG(db, evento, promotor) {
  const t = totales(db, evento.id);
  const bruto = aMayor(t.total);
  const base = aMayor(t.base);
  const iva = aMayor(t.iva);
  const pulep = aMayor(t.pulep);
  const recargo = aMayor(t.recargo);
  const fee = aMayor(t.fee);
  const retPct = Number(promotor.retencionGarantiaPct) || 10;
  const fondo = (bruto * retPct) / 100;
  const neta = Math.max(0, bruto - fee - fondo);
  const margen = bruto > 0 ? (neta / bruto) * 100 : 0;
  const pct = (x) => (bruto > 0 ? Number(((x / bruto) * 100).toFixed(1)) : 0);
  return {
    evento: evento.nombre,
    promotor: promotor.nombreEmpresa,
    moneda: evento.moneda,
    ingresosBrutos: r2(bruto),
    baseImponible: r2(base),
    impuestosTotal: r2(iva + pulep),
    ivaMonto: r2(iva),
    pulepMonto: r2(pulep),
    comisionesStripe: r2(recargo),
    feeEuroTickets: r2(fee),
    fondoGarantiaD3: r2(fondo),
    utilidadOperativaBruta: r2(base),
    utilidadNetaPromotor: r2(neta),
    margenNetoPct: Number(margen.toFixed(1)),
    items: [
      { concepto: '(+) Ingresos brutos de taquilla y web', categoria: 'INGRESOS', monto: r2(bruto), porcentaje: 100, tipo: 'POSITIVO' },
      { concepto: '(-) IVA repercutido', categoria: 'IMPUESTOS', monto: r2(iva), porcentaje: pct(iva), tipo: 'NEGATIVO' },
      { concepto: '(-) PULEP / impuestos de espectáculo', categoria: 'IMPUESTOS', monto: r2(pulep), porcentaje: pct(pulep), tipo: 'NEGATIVO' },
      { concepto: '(-) Recargo de pasarela de pago', categoria: 'COSTOS_PASARELA', monto: r2(recargo), porcentaje: pct(recargo), tipo: 'NEGATIVO' },
      { concepto: '(-) Fee de servicio de la plataforma', categoria: 'COMISIONES_PLATAFORMA', monto: r2(fee), porcentaje: pct(fee), tipo: 'NEGATIVO' },
      { concepto: '(=) Neto a transferir al promotor (tras retención de garantía)', categoria: 'UTILIDAD_NETA', monto: r2(neta), porcentaje: Number(margen.toFixed(1)), tipo: 'TOTAL' },
    ],
  };
}
