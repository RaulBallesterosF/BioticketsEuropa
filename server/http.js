import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from './util.js';

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json', '.map': 'application/json',
};

export function parseCookies(header) {
  const out = {};
  for (const par of String(header || '').split(';')) {
    const i = par.indexOf('=');
    if (i < 0) continue;
    const k = par.slice(0, i).trim();
    if (!k) continue;
    try {
      out[k] = decodeURIComponent(par.slice(i + 1).trim());
    } catch {
      /* cookie corrupta: se ignora */
    }
  }
  return out;
}

export function serializarCookie(nombre, valor, { maxAgeSeg, secure = false, sameSite = 'Lax' } = {}) {
  let c = `${nombre}=${encodeURIComponent(valor)}; Path=/; HttpOnly; SameSite=${sameSite}`;
  if (maxAgeSeg != null) c += `; Max-Age=${maxAgeSeg}`;
  if (secure || sameSite === 'None') c += '; Secure';
  return c;
}

export function crearRouter() {
  const rutas = [];
  const add = (metodo, patron, fn, opts = {}) => {
    const claves = [];
    const re = new RegExp('^' + patron.replace(/:([a-zA-Z]+)/g, (_, k) => (claves.push(k), '([^/]+)')) + '/?$');
    rutas.push({ metodo, re, claves, fn, opts });
  };
  return {
    get: (p, fn, o) => add('GET', p, fn, o),
    post: (p, fn, o) => add('POST', p, fn, o),
    put: (p, fn, o) => add('PUT', p, fn, o),
    delete: (p, fn, o) => add('DELETE', p, fn, o),
    buscar(metodo, pathname) {
      let coincidePath = false;
      for (const r of rutas) {
        const m = r.re.exec(pathname);
        if (!m) continue;
        coincidePath = true;
        if (r.metodo !== metodo && !(metodo === 'HEAD' && r.metodo === 'GET')) continue;
        const params = {};
        r.claves.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
        return { ruta: r, params };
      }
      return { ruta: null, params: {}, coincidePath };
    },
  };
}

export async function leerCuerpo(req, limite) {
  const declarado = Number(req.headers['content-length']);
  if (declarado > limite) throw new HttpError(413, 'El cuerpo de la petición es demasiado grande.', 'CUERPO_GRANDE');
  const partes = [];
  let total = 0;
  for await (const trozo of req) {
    total += trozo.length;
    if (total > limite) throw new HttpError(413, 'El cuerpo de la petición es demasiado grande.', 'CUERPO_GRANDE');
    partes.push(trozo);
  }
  return Buffer.concat(partes);
}

export function cabecerasSeguridad(cfg) {
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob:",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self' https://checkout.stripe.com",
    "frame-ancestors 'none'",
  ].join('; ');
  const h = {
    'Content-Security-Policy': csp,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=(self)',
    'Cross-Origin-Opener-Policy': 'same-origin',
  };
  if (cfg.prod) h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  return h;
}

/** Sirve ficheros estáticos de dist/ con fallback a index.html (SPA). Devuelve true si respondió. */
export function servirEstatico(distDir, pathname, req, res, cabeceras) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return false;
  }
  if (rel.includes('\0')) return false;
  const raiz = path.resolve(distDir);
  let archivo = path.resolve(raiz, '.' + rel);
  if (archivo !== raiz && !archivo.startsWith(raiz + path.sep)) return false;
  let st = null;
  try {
    st = fs.statSync(archivo);
    if (st.isDirectory()) {
      archivo = path.join(archivo, 'index.html');
      st = fs.statSync(archivo);
    }
  } catch {
    st = null;
  }
  if (!st) {
    if (path.extname(rel)) return false; // un .js/.css que no existe es un 404, no la SPA
    archivo = path.join(raiz, 'index.html');
    try {
      st = fs.statSync(archivo);
    } catch {
      return false;
    }
  }
  const ext = path.extname(archivo).toLowerCase();
  const esActivo = archivo.startsWith(path.join(raiz, 'assets') + path.sep);
  res.writeHead(200, {
    ...cabeceras,
    'Content-Type': TIPOS[ext] || 'application/octet-stream',
    'Content-Length': st.size,
    'Cache-Control': esActivo ? 'public, max-age=31536000, immutable' : 'no-cache',
  });
  if (req.method === 'HEAD') return res.end(), true;
  fs.createReadStream(archivo).pipe(res);
  return true;
}
