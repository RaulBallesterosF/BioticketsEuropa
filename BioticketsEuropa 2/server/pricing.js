// Todo el dinero se calcula en el servidor y en unidades menores enteras (céntimos) para evitar errores de coma flotante.

export const ZERO_DECIMAL = new Set(['BIF', 'CLP', 'DJF', 'GNF', 'JPY', 'KMF', 'KRW', 'MGA', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF']);

export const aMinor = (n) => Math.round((Number(n) || 0) * 100);
export const aMayor = (m) => Math.round(Number(m) || 0) / 100;

/** Desglose de una entrada. Todas las cifras en céntimos. */
export function calcularDesglose(baseMinor, evento, cfg) {
  const base = Math.round(baseMinor);
  const iva = Math.round((base * (Number(evento.ivaPct) || 0)) / 100);
  const pulep = Math.round((base * (Number(evento.pulepPct) || 0)) / 100);
  const recargo = Math.round(((base + iva + pulep) * (Number(cfg.recargoPasarelaPct) || 0)) / 100);
  const fee = Math.round((base * (Number(cfg.feeServicioPct) || 0)) / 100);
  return { base, iva, pulep, recargo, fee, total: base + iva + pulep + recargo + fee, moneda: evento.moneda };
}

export function sumarDesgloses(lista, moneda) {
  const t = { base: 0, iva: 0, pulep: 0, recargo: 0, fee: 0, total: 0, moneda };
  for (const d of lista) for (const k of ['base', 'iva', 'pulep', 'recargo', 'fee', 'total']) t[k] += d[k];
  return t;
}

/** Desglose en formato que consume el frontend (importes decimales y nombres históricos). */
export function desgloseParaCliente(d) {
  return {
    precioBase: aMayor(d.base),
    iva: aMayor(d.iva),
    pulep: aMayor(d.pulep),
    comisionBancaria: aMayor(d.recargo),
    feeEuroTickets: aMayor(d.fee),
    precioTotal: aMayor(d.total),
    moneda: d.moneda,
  };
}

/** Céntimos internos -> importe que espera Stripe (las monedas sin decimales van en unidades enteras). */
export function importeStripe(minorInterno, moneda) {
  return ZERO_DECIMAL.has(String(moneda).toUpperCase()) ? Math.round(minorInterno / 100) : minorInterno;
}
