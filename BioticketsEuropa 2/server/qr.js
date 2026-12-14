import crypto from 'node:crypto';

// Formato del QR:  BT1.<idTicket>.<firma>
//   idTicket: 22 caracteres aleatorios (128 bits), nunca secuencial ni adivinable.
//   firma:    primeros 128 bits de HMAC-SHA256("BT1." + idTicket) con QR_SECRET (solo en el servidor).
// Un QR falsificado no pasa la verificación aunque el atacante conozca el formato.

const PREFIJO = 'BT1';
const ID_RE = /^[A-Za-z0-9_-]{22}$/;
const CODIGO_RE = /^BT-[0-9A-HJKMNP-TV-Z]{8}$/;

const hmac = (secreto, idTicket) =>
  crypto.createHmac('sha256', secreto).update(`${PREFIJO}.${idTicket}`).digest().subarray(0, 16);

export function firmarQR(secreto, idTicket) {
  if (!secreto || secreto.length < 16) throw new Error('QR_SECRET ausente o demasiado corto');
  if (!ID_RE.test(idTicket)) throw new Error('idTicket con formato inválido');
  return `${PREFIJO}.${idTicket}.${hmac(secreto, idTicket).toString('base64url')}`;
}

/** Devuelve el idTicket si la firma es válida; null en otro caso. */
export function verificarQR(secreto, token) {
  if (typeof token !== 'string' || token.length > 100) return null;
  const partes = token.trim().split('.');
  if (partes.length !== 3 || partes[0] !== PREFIJO || !ID_RE.test(partes[1])) return null;
  const recibido = Buffer.from(partes[2], 'base64url');
  const esperado = hmac(secreto, partes[1]);
  // Rechaza codificaciones no canónicas (el último carácter base64url admite variantes que decodifican igual).
  if (recibido.toString('base64url') !== partes[2]) return null;
  if (recibido.length !== esperado.length || !crypto.timingSafeEqual(recibido, esperado)) return null;
  return partes[1];
}

/** Interpreta lo leído en puerta: QR firmado o código manual BT-XXXXXXXX. */
export function interpretarCodigo(secreto, crudo) {
  const s = String(crudo ?? '').trim();
  if (!s) return { tipo: 'VACIO' };
  if (s.startsWith(`${PREFIJO}.`)) {
    const id = verificarQR(secreto, s);
    return id ? { tipo: 'QR', id } : { tipo: 'FIRMA_INVALIDA' };
  }
  const cod = s.toUpperCase();
  if (CODIGO_RE.test(cod)) return { tipo: 'CODIGO', codigo: cod };
  return { tipo: 'DESCONOCIDO' };
}
