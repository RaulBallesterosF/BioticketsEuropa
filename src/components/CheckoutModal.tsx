import React, { useState, useEffect } from 'react';
import {
  X, ShieldCheck, Mail, MessageSquare, Wallet, CreditCard,
  Smartphone, Globe, Clock, CheckCircle2, Download, ExternalLink
} from 'lucide-react';
import { EventRecord } from '../types';

export interface CartSelectionItem {
  key: string;
  zoneId: string;
  zoneName: string;
  seatId?: string;
  label: string;
  basePrice: number;
  feeAmount: number;
  taxAmount: number;
  finalPrice: number;
}

interface CheckoutModalProps {
  event: EventRecord;
  items: CartSelectionItem[];
  sessionId: string;
  lockExpiresAt: string;
  onClose: () => void;
  onOrderCompleted: () => void;
}

export const CheckoutModal: React.FC<CheckoutModalProps> = ({
  event,
  items,
  sessionId,
  lockExpiresAt,
  onClose,
  onOrderCompleted
}) => {
  const symbol = '€';
  const enabledGateways: string[] = (() => {
    try {
      const parsed = JSON.parse(event.enabled_gateways_json || '[]');
      const filtered = parsed.filter((g: string) => g === 'STRIPE_CARD' || g === 'STRIPE_BIZUM');
      return filtered.length > 0 ? filtered : ['STRIPE_CARD', 'STRIPE_BIZUM'];
    } catch {
      return ['STRIPE_CARD', 'STRIPE_BIZUM'];
    }
  })();

  const [buyerName, setBuyerName] = useState('');
  const [buyerEmail, setBuyerEmail] = useState('');
  const [buyerPhone, setBuyerPhone] = useState('');
  const [buyerDocId, setBuyerDocId] = useState('');
  const [buyerCountry, setBuyerCountry] = useState(event.country || 'España');

  const [sameAsBuyer, setSameAsBuyer] = useState(true);
  const [attendees, setAttendees] = useState<Array<{ name: string; docId: string; email: string }>>(
    items.map(() => ({ name: '', docId: '', email: '' }))
  );

  const [deliveryChannels, setDeliveryChannels] = useState<string[]>(['EMAIL', 'WALLET']);
  const [gdprPrivacyAccepted, setGdprPrivacyAccepted] = useState(false);
  const [gdprMarketingAccepted, setGdprMarketingAccepted] = useState(false);
  const [paymentProvider, setPaymentProvider] = useState<string>(enabledGateways[0] || 'STRIPE_CARD');

  const [secondsLeft, setSecondsLeft] = useState<number>(900);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [pendingStripeOrder, setPendingStripeOrder] = useState<any | null>(null);
  const [completedTickets, setCompletedTickets] = useState<any[] | null>(null);
  const [completedOrder, setCompletedOrder] = useState<any | null>(null);

  useEffect(() => {
    const updateTimer = () => {
      const diff = Math.max(0, Math.floor((new Date(lockExpiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    updateTimer();
    const timer = setInterval(updateTimer, 1000);
    return () => clearInterval(timer);
  }, [lockExpiresAt]);

  const toggleChannel = (channel: string) => {
    setDeliveryChannels((prev) =>
      prev.includes(channel) ? (prev.length > 1 ? prev.filter((c) => c !== channel) : prev) : [...prev, channel]
    );
  };

  const updateAttendee = (index: number, field: 'name' | 'docId' | 'email', val: string) => {
    setAttendees((prev) => prev.map((att, i) => (i === index ? { ...att, [field]: val } : att)));
  };

  const totalBase = items.reduce((acc, i) => acc + i.basePrice, 0);
  const totalFees = items.reduce((acc, i) => acc + i.feeAmount, 0);
  const totalTaxes = items.reduce((acc, i) => acc + i.taxAmount, 0);
  const totalFinal = items.reduce((acc, i) => acc + i.finalPrice, 0);

  const verifyAndFinalizeOrder = async (orderId: string, paymentIntentId: string) => {
    const confirmRes = await fetch(`/api/public/orders/${orderId}/confirm`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        paymentIntentId,
        sessionId
      })
    });

    const confirmData = await confirmRes.json();
    if (!confirmRes.ok) {
      throw new Error(confirmData.error || 'El pago aún no figura como confirmado en Stripe.');
    }

    setCompletedOrder(confirmData.order);
    setCompletedTickets(confirmData.tickets);
    setPendingStripeOrder(null);
    onOrderCompleted();
  };

  const handleConfirmPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (secondsLeft <= 0) {
      setErrorMsg('El tiempo de reserva de tus asientos ha expirado. Vuelve a seleccionarlos.');
      return;
    }

    if (!gdprPrivacyAccepted) {
      setErrorMsg('Debes aceptar la Política de Privacidad y Protección de Datos (RGPD) para continuar.');
      return;
    }

    const finalAttendees = items.map((_, idx) =>
      sameAsBuyer
        ? { name: buyerName, docId: buyerDocId, email: buyerEmail }
        : {
            name: attendees[idx]?.name || buyerName,
            docId: attendees[idx]?.docId || buyerDocId,
            email: attendees[idx]?.email || buyerEmail
          }
    );

    setSubmitting(true);
    try {
      const res = await fetch('/api/public/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          eventId: event.id,
          sessionId,
          buyer: {
            name: buyerName,
            email: buyerEmail,
            phone: buyerPhone,
            docId: buyerDocId,
            country: buyerCountry
          },
          attendees: finalAttendees,
          deliveryChannels,
          gdprPrivacyAccepted,
          gdprMarketingAccepted,
          paymentProvider
        })
      });

      const checkoutData = await res.json();
      if (!res.ok) throw new Error(checkoutData.error || 'Error iniciando el pago');

      // Si el servidor está en modo simulación explícita (ENABLE_PAYMENT_SIMULATION=true)
      if (checkoutData.gateway?.mode === 'SIMULATION') {
        await verifyAndFinalizeOrder(checkoutData.orderId, checkoutData.gateway.paymentIntentId);
        return;
      }

      // En producción real con Stripe: retiene emisión hasta completar PaymentIntent
      setPendingStripeOrder(checkoutData);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const formatClock = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  if (completedTickets && completedOrder) {
    return (
      <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
        <div className="bg-white rounded-3xl max-w-2xl w-full p-6 md:p-8 shadow-2xl space-y-6 my-8">
          <div className="text-center space-y-2">
            <div className="w-14 h-14 bg-emerald-100 text-emerald-600 rounded-2xl flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h3 className="text-2xl font-extrabold text-slate-900">¡Pago Verificado y Entradas Emitidas!</h3>
            <p className="text-sm text-slate-500">
              Pedido <strong>{completedOrder.order_number}</strong> · Ref. Stripe:{' '}
              <span className="font-mono text-xs">{completedOrder.payment_reference}</span>
            </p>
          </div>

          <div className="space-y-3 max-h-96 overflow-y-auto pr-1">
            {completedTickets.map((t) => (
              <div
                key={t.id}
                className="border border-slate-200 rounded-2xl p-4 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <span className="text-[11px] font-mono bg-slate-900 text-emerald-400 px-2 py-0.5 rounded">
                    {t.ticket_code}
                  </span>
                  <p className="font-bold text-slate-900 text-sm">{t.seat_display}</p>
                  <p className="text-xs text-slate-600">
                    Asistente: <strong>{t.attendee_name}</strong> ({t.attendee_doc_id})
                  </p>
                  <p className="text-[11px] text-slate-400 font-mono break-all">QR: {t.qr_payload}</p>
                </div>

                <div className="flex flex-col gap-2 shrink-0">
                  {t.googleWalletUrl && (
                    <a
                      href={t.googleWalletUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold px-3 py-2 rounded-xl flex items-center justify-center gap-1.5"
                    >
                      <Wallet className="w-3.5 h-3.5 text-emerald-400" /> Google Wallet
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      const blob = new Blob([JSON.stringify(t.appleWalletPass, null, 2)], { type: 'application/json' });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = `${t.ticket_code}_apple_wallet.json`;
                      a.click();
                    }}
                    className="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-semibold px-3 py-2 rounded-xl flex items-center justify-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" /> Pase Apple Wallet
                  </button>
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-3 rounded-xl transition"
          >
            Finalizar y Volver a Cartelera
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-4xl w-full shadow-2xl overflow-hidden my-6">
        <div className="bg-slate-900 text-white px-6 py-4 flex items-center justify-between">
          <div>
            <h3 className="font-bold text-lg">{event.title}</h3>
            <p className="text-xs text-slate-400">
              {event.venue_name} · {event.city} ({event.country})
            </p>
          </div>

          <div className="flex items-center gap-4">
            <div className="bg-amber-500/20 border border-amber-500/40 text-amber-300 px-3 py-1.5 rounded-xl flex items-center gap-2 text-xs font-bold">
              <Clock className="w-4 h-4" />
              <span>Reserva: {formatClock(secondsLeft)}</span>
            </div>
            <button type="button" onClick={onClose} className="text-slate-400 hover:text-white p-1">
              <X className="w-6 h-6" />
            </button>
          </div>
        </div>

        {pendingStripeOrder ? (
          <div className="p-8 text-center space-y-5">
            <h4 className="text-xl font-black text-slate-900">Pasarela Segura Stripe Iniciada</h4>
            <p className="text-xs text-slate-600 max-w-md mx-auto">
              Orden <strong>{pendingStripeOrder.orderNumber}</strong> creada en estado pendiente. Una vez completado el
              cargo en Stripe (<span className="font-mono">{pendingStripeOrder.gateway.paymentIntentId}</span>), pulsa
              verificar para emitir tus entradas oficiales.
            </p>
            {errorMsg && (
              <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-xl text-xs font-semibold max-w-md mx-auto">
                {errorMsg}
              </div>
            )}
            <div className="flex justify-center gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  setErrorMsg('');
                  setSubmitting(true);
                  try {
                    await verifyAndFinalizeOrder(
                      pendingStripeOrder.orderId,
                      pendingStripeOrder.gateway.paymentIntentId
                    );
                  } catch (err: any) {
                    setErrorMsg(err.message);
                  } finally {
                    setSubmitting(false);
                  }
                }}
                className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-6 py-3 rounded-xl text-xs"
              >
                {submitting ? 'Verificando con Stripe...' : 'Verificar Pago y Emitir Entradas'}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleConfirmPurchase} className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 max-h-[82vh] overflow-y-auto">
            <div className="lg:col-span-7 space-y-5">
              {errorMsg && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-xl text-xs font-semibold">
                  {errorMsg}
                </div>
              )}

              <div>
                <h4 className="font-bold text-slate-900 text-sm mb-3 flex items-center gap-2">
                  <Globe className="w-4 h-4 text-emerald-600" /> 1. Datos del Comprador (Nacional e Internacional)
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <input
                    type="text"
                    required
                    placeholder="Nombre y Apellidos completos *"
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    className="border border-slate-300 rounded-xl px-3 py-2.5"
                  />
                  <input
                    type="text"
                    required
                    placeholder="DNI / NIE / Pasaporte *"
                    value={buyerDocId}
                    onChange={(e) => setBuyerDocId(e.target.value)}
                    className="border border-slate-300 rounded-xl px-3 py-2.5"
                  />
                  <input
                    type="email"
                    required
                    placeholder="Correo electrónico *"
                    value={buyerEmail}
                    onChange={(e) => setBuyerEmail(e.target.value)}
                    className="border border-slate-300 rounded-xl px-3 py-2.5"
                  />
                  <input
                    type="tel"
                    required
                    placeholder="Teléfono móvil (+34 ...) *"
                    value={buyerPhone}
                    onChange={(e) => setBuyerPhone(e.target.value)}
                    className="border border-slate-300 rounded-xl px-3 py-2.5"
                  />
                  <select
                    value={buyerCountry}
                    onChange={(e) => setBuyerCountry(e.target.value)}
                    className="border border-slate-300 rounded-xl px-3 py-2.5 sm:col-span-2 bg-white"
                  >
                    <option value="España">España</option>
                    <option value="Francia">Francia</option>
                    <option value="Portugal">Portugal</option>
                    <option value="Italia">Italia</option>
                    <option value="Alemania">Alemania</option>
                    <option value="Colombia">Colombia</option>
                    <option value="Reino Unido">Reino Unido</option>
                    <option value="Estados Unidos">Estados Unidos</option>
                    <option value="Otro Internacional">Otro País (Internacional)</option>
                  </select>
                </div>
              </div>

              <div className="bg-slate-50 p-3.5 rounded-2xl border border-slate-200 space-y-3">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sameAsBuyer}
                    onChange={(e) => setSameAsBuyer(e.target.checked)}
                  />
                  Todas las entradas irán a nombre del comprador principal ({buyerName || 'Titular'})
                </label>

                {!sameAsBuyer && (
                  <div className="space-y-2 pt-2 border-t border-slate-200">
                    {items.map((item, idx) => (
                      <div key={item.key} className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs bg-white p-2.5 rounded-xl border border-slate-200">
                        <p className="sm:col-span-2 font-bold text-slate-700">Asistente {idx + 1}: {item.label}</p>
                        <input
                          type="text"
                          required
                          placeholder="Nombre completo asistente"
                          value={attendees[idx]?.name || ''}
                          onChange={(e) => updateAttendee(idx, 'name', e.target.value)}
                          className="border border-slate-300 rounded-lg px-2.5 py-1.5"
                        />
                        <input
                          type="text"
                          required
                          placeholder="DNI / NIE / Pasaporte"
                          value={attendees[idx]?.docId || ''}
                          onChange={(e) => updateAttendee(idx, 'docId', e.target.value)}
                          className="border border-slate-300 rounded-lg px-2.5 py-1.5"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h4 className="font-bold text-slate-900 text-sm mb-2">
                  2. ¿Cómo quieres recibir tus entradas digitales?
                </h4>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => toggleChannel('EMAIL')}
                    className={`p-3 rounded-xl border font-semibold flex flex-col items-center gap-1.5 transition ${
                      deliveryChannels.includes('EMAIL')
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    <Mail className="w-4 h-4" /> Email PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleChannel('WHATSAPP')}
                    className={`p-3 rounded-xl border font-semibold flex flex-col items-center gap-1.5 transition ${
                      deliveryChannels.includes('WHATSAPP')
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    <MessageSquare className="w-4 h-4" /> WhatsApp QR
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleChannel('WALLET')}
                    className={`p-3 rounded-xl border font-semibold flex flex-col items-center gap-1.5 transition ${
                      deliveryChannels.includes('WALLET')
                        ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    <Wallet className="w-4 h-4" /> Apple / Google Wallet
                  </button>
                </div>
              </div>

              <div className="bg-indigo-50/60 border border-indigo-100 p-3.5 rounded-2xl space-y-2.5 text-xs text-slate-700">
                <p className="font-bold text-indigo-950 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-indigo-600" /> Protección de Datos (RGPD Unión Europea)
                </p>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    required
                    checked={gdprPrivacyAccepted}
                    onChange={(e) => setGdprPrivacyAccepted(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    He leído y acepto la <strong>Política de Privacidad</strong> y las Condiciones Generales de Venta.
                    Autorizo el tratamiento de mis datos para la emisión y control de acceso de mis entradas. *
                  </span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer text-slate-600">
                  <input
                    type="checkbox"
                    checked={gdprMarketingAccepted}
                    onChange={(e) => setGdprMarketingAccepted(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    (Opcional) Deseo recibir información sobre preventas exclusivas y próximos eventos.
                  </span>
                </label>
              </div>
            </div>

            <div className="lg:col-span-5 bg-slate-50 rounded-2xl border border-slate-200 p-4 flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <h4 className="font-bold text-slate-900 text-sm">Resumen de Localidades</h4>
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {items.map((item) => (
                    <div key={item.key} className="bg-white p-2.5 rounded-xl border border-slate-200 flex justify-between items-center text-xs">
                      <div>
                        <p className="font-bold text-slate-800">{item.label}</p>
                        <p className="text-[11px] text-slate-400">
                          Base: {symbol}{item.basePrice} + Gestión: {symbol}{item.feeAmount} + IVA: {symbol}{item.taxAmount}
                        </p>
                      </div>
                      <span className="font-extrabold text-slate-900">
                        {symbol} {item.finalPrice.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="border-t border-slate-200 pt-3 space-y-1 text-xs">
                  <div className="flex justify-between text-slate-500">
                    <span>Subtotal Entradas (Base Neta):</span>
                    <span>{symbol} {totalBase.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-500">
                    <span>Gastos de Gestión:</span>
                    <span>{symbol} {totalFees.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-500">
                    <span>IVA / Impuestos incluidos:</span>
                    <span>{symbol} {totalTaxes.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-base font-extrabold text-slate-900 pt-2 border-t border-slate-200">
                    <span>TOTAL A PAGAR:</span>
                    <span className="text-emerald-600">{symbol} {totalFinal.toLocaleString()}</span>
                  </div>
                </div>

                <div className="pt-2 space-y-2">
                  <label className="text-xs font-bold text-slate-800 block">Método de Pago Seguro (EUR):</label>
                  {enabledGateways.map((gw) => (
                    <label
                      key={gw}
                      className={`flex items-center justify-between p-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                        paymentProvider === gw ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        {gw === 'STRIPE_BIZUM' ? (
                          <Smartphone className="w-4 h-4 text-cyan-400" />
                        ) : (
                          <CreditCard className="w-4 h-4 text-emerald-400" />
                        )}
                        {gw === 'STRIPE_CARD' && 'Tarjeta Crédito / Débito (Stripe EUR)'}
                        {gw === 'STRIPE_BIZUM' && 'Bizum Instantáneo (España EUR)'}
                      </span>
                      <input
                        type="radio"
                        name="gateway"
                        checked={paymentProvider === gw}
                        onChange={() => setPaymentProvider(gw)}
                      />
                    </label>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting || secondsLeft <= 0}
                className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-extrabold py-3.5 rounded-2xl shadow-lg transition text-sm"
              >
                {submitting ? 'Conectando con Stripe...' : `Continuar al Pago (${symbol} ${totalFinal.toLocaleString()})`}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
