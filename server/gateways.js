import Stripe from 'stripe';

const stripeSecret = process.env.STRIPE_SECRET_KEY || '';
export const stripeClient =
  stripeSecret && !stripeSecret.includes('reemplazar')
    ? new Stripe(stripeSecret)
    : null;

/**
 * Pasarelas disponibles.
 * Etapa 1 Producción: Stripe (Tarjeta EUR + Bizum EUR).
 * Etapa 2 (Futura): Wompi Colombia (COP) - desactivada hasta superar certificación.
 */
export const AVAILABLE_GATEWAYS = [
  {
    id: 'STRIPE_CARD',
    name: 'Tarjeta Crédito / Débito (Europa / Internacional EUR)',
    currencies: ['EUR'],
    countries: ['España', 'Francia', 'Portugal', 'Italia', 'Alemania', 'Internacional'],
    active: true
  },
  {
    id: 'STRIPE_BIZUM',
    name: 'Bizum (Pago Móvil Instantáneo España EUR)',
    currencies: ['EUR'],
    countries: ['España'],
    active: true
  },
  {
    id: 'WOMPI',
    name: 'Wompi Colombia (Próximamente - En certificación)',
    currencies: ['COP'],
    countries: ['Colombia'],
    active: false
  }
];

export async function createPaymentSession({ provider, order, sessionId }) {
  if (provider === 'WOMPI') {
    throw new Error('La pasarela Wompi (COP) está en fase de certificación. Utiliza eventos en EUR con Stripe.');
  }

  if (provider !== 'STRIPE_CARD' && provider !== 'STRIPE_BIZUM') {
    throw new Error(`Pasarela no soportada: ${provider}`);
  }

  if (!stripeClient) {
    if (process.env.ENABLE_PAYMENT_SIMULATION === 'true') {
      return {
        mode: 'SIMULATION',
        provider,
        paymentIntentId: `sim_pi_${order.id}`,
        message: 'Modo simulación habilitado explícitamente por ENABLE_PAYMENT_SIMULATION=true.'
      };
    }
    throw new Error('Pasarela de pago no configurada en el servidor (falta STRIPE_SECRET_KEY).');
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
    paymentIntentId: paymentIntent.id,
    clientSecret: paymentIntent.client_secret,
    publishableKey: process.env.STRIPE_PUBLIC_KEY || ''
  };
}

/**
 * Verificación criptográfica y directa contra Stripe antes de emitir entradas
 */
export async function verifyStripePayment({ paymentIntentId, expectedOrderId, expectedAmountCents }) {
  if (
    process.env.ENABLE_PAYMENT_SIMULATION === 'true' &&
    typeof paymentIntentId === 'string' &&
    paymentIntentId.startsWith('sim_pi_')
  ) {
    return { verified: true, reference: paymentIntentId, amountReceived: expectedAmountCents };
  }

  if (!stripeClient) {
    throw new Error('Stripe no está inicializado en el servidor.');
  }

  if (!paymentIntentId || typeof paymentIntentId !== 'string') {
    throw new Error('Identificador de transacción Stripe requerido.');
  }

  const intent = await stripeClient.paymentIntents.retrieve(paymentIntentId);

  if (intent.status !== 'succeeded') {
    throw new Error(`El pago aún no ha sido completado en Stripe (estado actual: ${intent.status}).`);
  }

  if (intent.metadata?.orderId !== expectedOrderId) {
    throw new Error('La transacción de Stripe no corresponde a esta orden de compra.');
  }

  if (intent.amount_received < expectedAmountCents) {
    throw new Error('El importe cobrado en Stripe es inferior al total de la orden.');
  }

  return {
    verified: true,
    reference: intent.id,
    amountReceived: intent.amount_received
  };
}
