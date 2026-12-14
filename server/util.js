import crypto from 'node:crypto';

export const rid = (bytes = 16) => crypto.randomBytes(bytes).toString('base64url');

const ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford: sin I, L, O, U
/** Código legible de entrada: BT-XXXXXXXX (40 bits aleatorios). */
export function codigoLegible() {
  const b = crypto.randomBytes(8);
  let s = '';
  for (let i = 0; i < 8; i++) s += ALFABETO[b[i] % 32];
  return `BT-${s}`;
}

export class HttpError extends Error {
  constructor(status, message, code = 'ERROR', extra = undefined) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const parseJson = (s, d = null) => {
  try {
    return s == null ? d : JSON.parse(s);
  } catch {
    return d;
  }
};

export const emailValido = (e) => typeof e === 'string' && e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);

/** Normaliza un teléfono a dígitos E.164 (sin +). Devuelve null si no parece válido. */
export function normalizarTelefono(raw) {
  if (typeof raw !== 'string') return null;
  let s = raw.trim();
  if (!s) return null;
  s = s.replace(/[^\d+]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (!s.startsWith('+')) return null; // exigimos prefijo de país para no adivinar
  const digitos = s.slice(1).replace(/\D/g, '');
  return digitos.length >= 8 && digitos.length <= 15 ? digitos : null;
}

export const escapeHtml = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** Fecha "wall-clock" (YYYY-MM-DDTHH:mm) formateada en español sin depender de la zona del servidor. */
export function formatearFechaEvento(fecha) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/.exec(String(fecha || ''));
  if (!m) return String(fecha || '');
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0)));
  const f = new Intl.DateTimeFormat('es-ES', { dateStyle: 'long', timeZone: 'UTC' }).format(d);
  return m[4] != null ? `${f}, ${m[4]}:${m[5]} h` : f;
}

/** Limitador de ritmo en memoria (suficiente para una instancia única). */
export function crearLimitador() {
  const cubos = new Map();
  const limpiar = () => {
    const now = Date.now();
    for (const [k, v] of cubos) if (v.reset <= now) cubos.delete(k);
  };
  const timer = setInterval(limpiar, 60_000);
  timer.unref?.();
  return {
    /** Lanza HttpError 429 si se supera el máximo. */
    consumir(clave, max, ventanaMs) {
      const now = Date.now();
      let c = cubos.get(clave);
      if (!c || c.reset <= now) {
        c = { n: 0, reset: now + ventanaMs };
        cubos.set(clave, c);
      }
      c.n += 1;
      if (c.n > max) {
        throw new HttpError(429, 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.', 'LIMITE_RITMO', { reintentarEnSeg: Math.ceil((c.reset - now) / 1000) });
      }
    },
    reset: () => cubos.clear(),
    parar: () => clearInterval(timer),
  };
}
