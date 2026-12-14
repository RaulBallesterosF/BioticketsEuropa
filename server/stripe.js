import crypto from 'node:crypto';
import { importeStripe } from './pricing.js';
import { HttpError } from './util.js';

/** Verifica la cabecera Stripe-Signature (esquema v1) con el cuerpo EXACTO recibido (Buffer). */
export function verificarFirmaStripe(rawBody, header, secret, { toleranciaSeg = 300, now = Date.now() } = {}) {
  if (!secret || !header || !rawBody) return false;
  const partes = String(header).split(',').map((p) => {
    const i = p.indexOf('=');
    return [p.slice(0, i).trim(), p.slice(i + 1).trim()];
  });
  const t = partes.find(([k]) => k === 't')?.[1];
  const firmas = partes.filter(([k]) => k === 'v1').map(([, v]) => v);
  if (!t || firmas.length === 0 || !/^\d+$/.test(t)) return false;
  if (Math.abs(now / 1000 - Number(t)) > toleranciaSeg) return false;
  const esperado = crypto.createHmac('sha256', secret).update(`${t}.`).update(rawBody).digest('hex');
  return firmas.some((f) => f.length === esperado.length && crypto.timingSafeEqual(Buffer.from(f), Buffer.from(esperado)));
}

/** Crea una sesión de Stripe Checkout (los datos de tarjeta los introduce el cliente en Stripe, nunca en nuestra web). */
export async function crearSesionCheckout({ cfg, orden, evento, items, now, fetchImpl = fetch }) {
  const moneda = String(evento.moneda).toLowerCase();
  const p = new URLSearchParams();
  p.set('mode', 'payment');
  p.set('client_reference_id', orden.id);
  p.set('customer_email', orden.email);
  p.set('success_url', `${cfg.publicUrl}/?pago=ok&orden=${orden.id}&t=${orden.token}`);
  p.set('cancel_url', `${cfg.publicUrl}/?pago=cancelado&orden=${orden.id}&t=${orden.token}`);
  p.set('expires_at', String(Math.floor(now / 1000) + 31 * 60));
  p.set('locale', 'es');
  p.set('metadata[orden_id]', orden.id);
  p.set('payment_intent_data[metadata][orden_id]', orden.id);
  items.forEach((it, i) => {
    p.set(`line_items[${i}][quantity]`, '1');
    p.set(`line_items[${i}][price_data][currency]`, moneda);
    p.set(`line_items[${i}][price_data][unit_amount]`, String(importeStripe(it.desglose.total, evento.moneda)));
    p.set(`line_items[${i}][price_data][product_data][name]`, `${evento.nombre} — ${it.numero}`.slice(0, 250));
  });

  const resp = await fetchImpl('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.pagos.stripeKey}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'Idempotency-Key': `orden-${orden.id}`,
    },
    body: p,
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok || !json.url) {
    console.error('[stripe] error al crear la sesión:', resp.status, json?.error?.message);
    throw new HttpError(502, 'No se pudo iniciar el pago. Inténtalo de nuevo en unos minutos.', 'STRIPE_ERROR');
  }
  return { id: json.id, url: json.url };
}
