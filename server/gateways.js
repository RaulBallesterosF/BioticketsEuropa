import crypto from 'crypto';
import Stripe from 'stripe';

const stripeClient =
  process.env.STRIPE_SECRET_KEY && !process.env.STRIPE_SECRET_KEY.includes('reemplazar')
    ? new Stripe(process.env.STRIPE_SECRET_KEY)
    : null;

/**
 * Registro central de pasarelas disponibles.
 * Para añadir una pasarela futura (ej. REDSYS, PAYPAL, MERCADOPAGO),
 * basta con registrar su objeto aquí y añadir su adaptador en createPaymentSession.
 */
export const AVAILABLE_GATEWAYS = [
  {
    id: 'STRIPE_CARD',
    name: 'Tarjeta Crédito / Débito (Europa / Internacional)',
    currencies: ['EUR'],
    countries: ['España', 'Francia', 'Portugal', 'Italia', 'Alemania', 'Internacional'],
    active: true
  },
  {
    id: 'STRIPE_BIZUM',
    name: 'Bizum (Pago Móvil Instantáneo España)',
    currencies: ['EUR'],
    countries: ['España'],
    active: true
  },
  {
    id: 'WOMPI',
    name: 'Wompi Colombia (PSE, Nequi, Tarjetas COP)',
    currencies: ['COP'],
    countries: ['Colombia'],
    active: true
  }
];

export async function createPaymentSession({ provider, order, sessionId }) {
  // 1. STRIPE TARJETA O BIZUM (EUR)
  if (provider === 'STRIPE_CARD' || provider === 'STRIPE_BIZUM') {
    if (!stripeClient) {
      return {
        mode: 'SANDBOX',
        provider,
        message: 'Stripe en modo prueba local (configura STRIPE_SECRET_KEY en .env para cobro real).'
      };
    }

    const paymentIntent = await stripeClient.paymentIntents.create({
      amount: Math.round(Number(order.total_paid) * 100),
      currency: 'eur',
      payment_method_types: provider === 'STRIPE_BIZUM' ? ['bizum', 'card'] : ['card'],
      metadata: {
        orderId: order.id,
        orderNumber: order.order_number,
        sessionId
      }
    });

    return {
      mode: 'STRIPE',
      provider,
      clientSecret: paymentIntent.client_secret,
      publishableKey: process.env.STRIPE_PUBLIC_KEY || ''
    };
  }

  // 2. WOMPI COLOMBIA (COP)
  if (provider === 'WOMPI') {
    const publicKey = process.env.WOMPI_PUBLIC_KEY || '';
    const integritySecret = process.env.WOMPI_EVENTS_SECRET || '';
    if (!publicKey || publicKey.includes('reemplazar')) {
      return {
        mode: 'SANDBOX',
        provider,
        message: 'Wompi en modo prueba local (configura WOMPI_PUBLIC_KEY en .env para cobro real).'
      };
    }

    const amountInCents = Math.round(Number(order.total_paid) * 100);
    const signature = crypto
      .createHash('sha256')
      .update(`${order.order_number}${amountInCents}COP${integritySecret}`)
      .digest('hex');

    return {
      mode: 'WOMPI',
      provider,
      publicKey,
      reference: order.order_number,
      amountInCents,
      currency: 'COP',
      signature
    };
  }

  throw new Error(`Pasarela de pago no soportada: ${provider}`);
}
