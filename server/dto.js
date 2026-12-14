import { firmarQR } from './qr.js';
import { desgloseParaCliente } from './pricing.js';
import { formatearFechaEvento, parseJson } from './util.js';

export const eventoDTO = (row) => ({ ...parseJson(row.data, {}), id: row.id, promotorId: row.promotor_id });

const PUBLICOS = ['id', 'nombreEmpresa', 'colorPrimario', 'subdominio', 'logoUrl'];
/** Datos de un promotor visibles para el público (sin IBAN, contrato ni retenciones). */
export const promotorPublicoDTO = (row) => {
  const d = parseJson(row.data, {});
  const out = { id: row.id, nitNif: d.nitNif ?? '' };
  for (const k of PUBLICOS) if (k !== 'id' && d[k] !== undefined) out[k] = d[k];
  return out;
};
export const promotorCompletoDTO = (row) => ({ ...parseJson(row.data, {}), id: row.id });

/**
 * Ticket en el formato que consume el frontend.
 * conQr=true solo para el comprador (con su token de orden): incluye el QR firmado y el token de la orden.
 */
export function ticketDTO(row, { evento, promotor, orden, secretoQR, conQr = false }) {
  const d = parseJson(row.desglose, {});
  const emision = new Date(row.creado);
  return {
    id: row.codigo,
    ordenId: row.orden_id,
    ordenToken: conQr && orden ? orden.token : undefined,
    eventoId: row.evento_id,
    evento: evento?.nombre ?? '',
    lugar: evento?.lugar ?? '',
    codigoPulep: evento?.codigoPulep ?? '',
    fechaEvento: formatearFechaEvento(evento?.fecha),
    asientoId: row.unidad_id,
    asientoNumero: row.numero,
    zonaNombre: row.zona,
    desgloseFinanciero: desgloseParaCliente(d),
    tipo: row.tipo,
    comprador: row.comprador_email,
    nombreComprador: row.comprador_nombre,
    telefono: row.telefono || '',
    qrData: conQr ? firmarQR(secretoQR, row.id) : '',
    validado: Boolean(row.validado_en),
    fechaValidacion: row.validado_en ?? null,
    validadorNombre: row.validado_por || undefined,
    fechaEmision: row.creado,
    fechaCompra: row.creado,
    horaEmision: Number.isNaN(emision.getTime()) ? '' : emision.toISOString().slice(11, 16),
    ciudadComprador: '',
    puntoDeVenta: 'WEB_OFICIAL',
    metodoPago: 'TARJETA_STRIPE',
    promotorId: evento?.promotorId ?? 0,
    promotorNombre: promotor?.nombreEmpresa ?? '',
    stripePaymentId: orden?.stripe_payment || undefined,
  };
}
