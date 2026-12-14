import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Carga .env si existe (Node >= 20.12). Las variables ya definidas en el entorno tienen prioridad.
try {
  process.loadEnvFile?.(path.join(ROOT, '.env'));
} catch {
  /* sin .env: se usa solo el entorno */
}

const bool = (v, d = false) => (v == null || v === '' ? d : ['1', 'true', 'yes', 'on', 'si', 'sí'].includes(String(v).toLowerCase()));
const num = (v, d) => (v == null || v === '' || Number.isNaN(Number(v)) ? d : Number(v));
const list = (v) => String(v || '').split(',').map((s) => s.trim()).filter(Boolean);

/** Lee la configuración del entorno. Se llama una vez al arrancar (y desde los tests con overrides). */
export function cargarConfig(env = process.env, overrides = {}) {
  const prod = env.NODE_ENV === 'production';
  const port = num(env.PORT, 8787);
  const publicUrl = String(env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/+$/, '');
  const stripeKey = env.STRIPE_SECRET_KEY || '';
  const modoPago = (env.PAYMENTS_MODE || (stripeKey ? 'stripe' : 'demo')).toLowerCase();

  const cfg = {
    prod,
    port,
    host: env.HOST || '0.0.0.0',
    publicUrl,
    dbPath: env.DB_PATH || path.join(ROOT, 'data', 'biotickets.db'),
    dataDir: env.DATA_DIR || path.join(ROOT, 'data'),
    distDir: env.DIST_DIR || path.join(ROOT, 'dist'),
    trustProxy: bool(env.TRUST_PROXY, false),
    allowedOrigins: list(env.ALLOWED_ORIGINS),
    marca: env.BRAND_NAME || 'BioticketsEuropa',
    holdMinutos: num(env.HOLD_MINUTES, 10),
    maxEntradasPorCompra: num(env.MAX_ENTRADAS_POR_COMPRA, 8),
    feeServicioPct: num(env.FEE_SERVICIO_PCT, 8),
    // En la UE el recargo al cliente por pagar con tarjeta de consumo está restringido (PSD2). 0 por defecto.
    recargoPasarelaPct: num(env.RECARGO_PASARELA_PCT, 0),
    secretos: {
      sesion: env.SESSION_SECRET || '',
      qr: env.QR_SECRET || '',
    },
    admin: { email: env.ADMIN_EMAIL || '', password: env.ADMIN_PASSWORD || '', nombre: env.ADMIN_NAME || 'Administrador' },
    pagos: {
      modo: modoPago, // 'stripe' | 'demo'
      stripeKey,
      stripeWebhookSecret: env.STRIPE_WEBHOOK_SECRET || '',
      permitirDemoEnProd: bool(env.ALLOW_DEMO_PAYMENTS, false),
    },
    correo: {
      host: env.SMTP_HOST || '',
      port: num(env.SMTP_PORT, 587),
      secure: bool(env.SMTP_SECURE, num(env.SMTP_PORT, 587) === 465),
      user: env.SMTP_USER || '',
      pass: env.SMTP_PASS || '',
      from: env.MAIL_FROM || '',
    },
    whatsapp: {
      token: env.WHATSAPP_TOKEN || '',
      phoneId: env.WHATSAPP_PHONE_ID || '',
      plantilla: env.WHATSAPP_TEMPLATE || '',
      idioma: env.WHATSAPP_TEMPLATE_LANG || 'es',
      apiVersion: env.WHATSAPP_API_VERSION || 'v21.0',
    },
  };
  return deepMerge(cfg, overrides);
}

function deepMerge(base, extra) {
  for (const [k, v] of Object.entries(extra || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object') deepMerge(base[k], v);
    else base[k] = v;
  }
  return base;
}

export const correoConfigurado = (cfg) => Boolean(cfg.correo.host && cfg.correo.from);
export const whatsappConfigurado = (cfg) => Boolean(cfg.whatsapp.token && cfg.whatsapp.phoneId);

/** Comprobaciones de arranque. Devuelve una lista de problemas que impiden arrancar en producción. */
export function validarConfigProduccion(cfg) {
  const problemas = [];
  if (!cfg.prod) return problemas;
  if (!cfg.publicUrl.startsWith('https://')) problemas.push('PUBLIC_URL debe empezar por https:// en producción.');
  if (cfg.secretos.sesion.length < 32) problemas.push('SESSION_SECRET debe tener al menos 32 caracteres.');
  if (cfg.secretos.qr.length < 32) problemas.push('QR_SECRET debe tener al menos 32 caracteres.');
  if (cfg.pagos.modo === 'demo' && !cfg.pagos.permitirDemoEnProd) problemas.push('PAYMENTS_MODE=demo no está permitido en producción (configura Stripe o ALLOW_DEMO_PAYMENTS=true bajo tu responsabilidad).');
  if (cfg.pagos.modo === 'stripe' && (!cfg.pagos.stripeKey || !cfg.pagos.stripeWebhookSecret)) problemas.push('Faltan STRIPE_SECRET_KEY y/o STRIPE_WEBHOOK_SECRET.');
  if (!correoConfigurado(cfg)) problemas.push('Configura SMTP_HOST y MAIL_FROM para enviar las entradas por email.');
  return problemas;
}
