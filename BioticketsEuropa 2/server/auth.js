import crypto from 'node:crypto';

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pw, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return `scrypt$${salt.toString('base64')}$${h.toString('base64')}`;
}

const FALSO = hashPassword('contraseña-de-relleno'); // para igualar tiempos cuando el usuario no existe

export function verifyPassword(pw, guardado) {
  const [alg, saltB64, hashB64] = String(guardado || FALSO).split('$');
  if (alg !== 'scrypt' || !saltB64 || !hashB64) return false;
  const esperado = Buffer.from(hashB64, 'base64');
  const h = crypto.scryptSync(String(pw), Buffer.from(saltB64, 'base64'), esperado.length, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  return crypto.timingSafeEqual(h, esperado);
}

export function passwordFuerte(pw) {
  return typeof pw === 'string' && pw.length >= 10 && /[a-zA-Z]/.test(pw) && /\d/.test(pw);
}

const firma = (secreto, payload) => crypto.createHmac('sha256', secreto).update(payload).digest('base64url');

export function crearTokenSesion(secreto, uid, now, duracionMs = 12 * 60 * 60 * 1000) {
  const payload = Buffer.from(JSON.stringify({ uid, exp: now + duracionMs })).toString('base64url');
  return `${payload}.${firma(secreto, payload)}`;
}

export function leerTokenSesion(secreto, token, now) {
  if (typeof token !== 'string' || token.length > 400) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const esperado = firma(secreto, payload);
  if (sig.length !== esperado.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(esperado))) return null;
  try {
    const { uid, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return Number.isInteger(uid) && exp > now ? uid : null;
  } catch {
    return null;
  }
}

export const tokensIguales = (a, b) => {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
};
