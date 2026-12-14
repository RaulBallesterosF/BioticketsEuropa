import React, { useState, useEffect } from 'react';
import {
  X, ShieldCheck, Mail, MessageSquare, Wallet, CreditCard,
  Smartphone, Globe, Clock, CheckCircle2, Download, RefreshCw, ExternalLink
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

  const [deliveryChannels, setDeliveryChannels] = useState<string[]>(['EMAIL', 'WHATSAPP', 'WALLET']);
  const [gdprPrivacyAccepted, setGdprPrivacyAccepted] = useState(false);
  const [gdprMarketingAccepted, setGdprMarketingAccepted] = useState(false);
  const [paymentProvider, setPaymentProvider] = useState<string>(enabledGateways[0] || 'STRIPE_CARD');

  const [secondsLeft, setSecondsLeft] = useState<number>(900);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [pendingStripeOrder, setPendingStripeOrder] = useState<any | null>(null);
  const [completedTickets, setCompletedTickets] = useState<any[] | null>(null);
  const [completedOrder, setCompletedOrder] = useState<any | null>(null);
  const [deliveryReport, setDeliveryReport] = useState<any | null>(null);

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
      body: JSON.stringify({ paymentIntentId, sessionId })
    });

    const confirmData = await confirmRes.json();
    if (!confirmRes.ok) {
      throw new Error(confirmData.error || 'El pago aún no figura como confirmado en Stripe.');
    }

    setCompletedOrder(confirmData.order);
    setCompletedTickets(confirmData.tickets);
    setDeliveryReport(confirmData.deliveryReport);
    setPendingStripeOrder(null);
    onOrderCompleted();
  };

  const handleConfirmPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (secondsLeft <= 0) {
      setErrorMsg('El tiempo de reserva de tus asientos ha expirado.');
      return;
    }

    if (!gdprPrivacyAccepted) {
      setErrorMsg('Debes aceptar la Política de Privacidad (RGPD) para continuar.');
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

      if (checkoutData.gateway?.mode === 'SIMULATION') {
        await verifyAndFinalizeOrder(checkoutData.orderId, checkoutData.gateway.paymentIntentId);
        return;
      }

      setPendingStripeOrder(checkoutData);
    } catch (err: any) {
      setErrorMsg(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!completedOrder) return;
    setResending(true);
    try {
      const res = await fetch(`/api/public/orders/${completedOrder.id}/resend`, { method: 'POST' });
      const data = await res.json();
      if (res.ok) setDeliveryReport(data.report);
    } finally {
      setResending(false);
    }
  };

  const formatClock = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  if (completedTickets && completedOrder) {
    const cleanWaPhone = String(completedOrder.buyer_phone || '').replace(/[^\d]/g, '');
    const heroImg = (event as any).banner_url || (event as any).thumbnail_url || '';

    return (
      <div className="fixed inset-0 bg-black/80 backdrop-blur-md z-50 flex items-center justify-center p-4 overflow-y-auto">
        <div className="bg-[#f5f5f7] rounded-[32px] max-w-3xl w-full p-6 md:p-8 shadow-2xl space-y-6 my-8 border border-white/60">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#d2d2d7] pb-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-[#0071e3]/10 text-[#0071e3] rounded-2xl flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div>
                <h3 className="text-xl font-extrabold text-[#1d1d1f] tracking-tight">¡Entradas Emitidas!</h3>
                <p className="text-xs text-[#86868b]">
                  Pedido <strong>{completedOrder.order_number}</strong> · Titular: <strong>{completedOrder.buyer_name}</strong>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleResend}
              disabled={resending}
              className="bg-white hover:bg-slate-50 text-[#1d1d1f] border border-[#d2d2d7] text-xs font-bold px-4 py-2.5 rounded-full flex items-center gap-1.5 shadow-sm"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
              {resending ? 'Reenviando...' : 'Reenviar Correo'}
            </button>
          </div>

          {deliveryReport && (
            <div className="bg-white border border-[#d2d2d7] rounded-2xl p-4 text-xs space-y-1 shadow-sm">
              <p className="font-bold text-[#1d1d1f]">Estado de Entrega:</p>
              <div className="flex flex-wrap gap-4">
                <span>
                  Correo ({completedOrder.buyer_email}):{' '}
                  <strong className={deliveryReport.emailStatus === 'SENT' ? 'text-emerald-600' : 'text-rose-600'}>
                    {deliveryReport.emailStatus}
                  </strong>
                </span>
                <span>
                  WhatsApp ({completedOrder.buyer_phone}):{' '}
                  <strong className="text-[#0071e3]">{deliveryReport.whatsappStatus}</strong>
                </span>
              </div>
              {deliveryReport.errors?.length > 0 && (
                <p className="text-[11px] text-rose-600 font-semibold pt-1">
                  Detalle: {deliveryReport.errors.join(' · ')}
                </p>
              )}
            </div>
          )}

          {/* ESTÉTICA DIGITAL PASS ESTILO ver_ticket.php */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 max-h-[58vh] overflow-y-auto pr-1">
            {completedTickets.map((t) => {
              const absolutePassUrl = `${window.location.origin}${t.digitalPassUrl}`;
              const waText = encodeURIComponent(
                `🎟️ Digital Pass | Biotickets Europa\nEvento: ${event.title}\nAsistente: ${t.attendee_name}\nLocalidad: ${t.seat_display}\nCódigo: ${t.ticket_code}\nVer Pase: ${absolutePassUrl}`
              );
              const waShareUrl = cleanWaPhone ? `https://wa.me/${cleanWaPhone}?text=${waText}` : `https://wa.me/?text=${waText}`;
              const zoneName = String(t.seat_display || '').split('·')[0].trim();

              return (
                <div
                  key={t.id}
                  className="bg-white rounded-[28px] overflow-hidden shadow-lg border border-[#d2d2d7] flex flex-col justify-between"
                >
                  <div>
                    {heroImg && (
                      <img src={heroImg} alt={event.title} className="w-full h-36 object-cover" />
                    )}
                    <div className="p-5 text-center">
                      <div className="text-lg font-extrabold text-[#1d1d1f] leading-tight">
                        {event.subtitle || event.title}
                      </div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-[#86868b] mt-1">
                        {event.title}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 px-5 py-3.5 bg-[#fbfbfd] border-y border-dashed border-[#d2d2d7] text-left">
                      <div>
                        <div className="text-[10px] uppercase font-bold text-[#86868b]">Localidad</div>
                        <div className="text-sm font-extrabold text-[#0071e3]">{zoneName}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase font-bold text-[#86868b]">Ubicación</div>
                        <div className="text-xs font-bold text-[#1d1d1f]">{t.seat_display}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase font-bold text-[#86868b]">Asistente</div>
                        <div className="text-xs font-bold text-[#1d1d1f]">{t.attendee_name}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase font-bold text-[#86868b]">Fecha</div>
                        <div className="text-xs font-bold text-[#1d1d1f]">
                          {new Date(event.event_date).toLocaleDateString('es-ES')}
                        </div>
                      </div>
                    </div>

                    <div className="p-5 text-center">
                      {t.qrDataUrl && (
                        <img
                          src={t.qrDataUrl}
                          alt={`QR ${t.ticket_code}`}
                          className="w-36 h-36 mx-auto rounded-2xl border border-[#e5e5ea] p-1.5 mb-2"
                        />
                      )}
                      <div className="font-mono text-base font-extrabold tracking-widest text-[#1d1d1f]">
                        {t.ticket_code}
                      </div>
                    </div>
                  </div>

                  <div className="p-4 pt-0 space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <a
                        href={t.pdfDownloadUrl}
                        download={`${t.ticket_code}.pdf`}
                        className="bg-[#0071e3] hover:bg-[#0077ed] text-white text-xs font-bold py-2.5 px-3 rounded-xl flex items-center justify-center gap-1.5 transition"
                      >
                        <Download className="w-3.5 h-3.5" /> PDF
                      </a>
                      <a
                        href={t.digitalPassUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="bg-[#1d1d1f] hover:bg-black text-white text-xs font-bold py-2.5 px-3 rounded-xl flex items-center justify-center gap-1.5 transition"
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> Digital Pass
                      </a>
                    </div>

                    <a
                      href={waShareUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="w-full bg-[#25D366] hover:bg-[#20bd5a] text-white text-xs font-bold py-2.5 px-3 rounded-xl flex items-center justify-center gap-1.5 transition"
                    >
                      <MessageSquare className="w-3.5 h-3.5" /> Enviar por WhatsApp
                    </a>
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-full bg-[#1d1d1f] hover:bg-black text-white font-bold py-3.5 rounded-2xl transition"
          >
            Finalizar y Volver a Cartelera
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-sm z-50 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-[28px] max-w-4xl w-full shadow-2xl overflow-hidden my-6 border border-[#d2d2d7]">
        <div className="bg-[#1d1d1f] text-white px-6 py-4 flex items-center justify-between">
          <div>
            <h3 className="font-bold text-lg">{event.title}</h3>
            <p className="text-xs text-[#a1a1a6]">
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
            <h4 className="text-xl font-black text-[#1d1d1f]">Pasarela Segura Stripe Iniciada</h4>
            <p className="text-xs text-[#86868b] max-w-md mx-auto">
              Orden <strong>{pendingStripeOrder.orderNumber}</strong> creada en estado pendiente. Una vez completado el
              cargo en Stripe, pulsa verificar para emitir tus entradas digitales.
            </p>
            {errorMsg && (
              <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-xl text-xs font-semibold max-w-md mx-auto">
                {errorMsg}
              </div>
            )}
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
              className="bg-[#0071e3] hover:bg-[#0077ed] text-white font-bold px-6 py-3 rounded-xl text-xs"
            >
              {submitting ? 'Verificando con Stripe...' : 'Verificar Pago y Emitir Entradas'}
            </button>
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
                <h4 className="font-bold text-[#1d1d1f] text-sm mb-3 flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#0071e3]" /> 1. Datos del Comprador
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <input
                    type="text"
                    required
                    placeholder="Nombre y Apellidos completos *"
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    className="border border-[#d2d2d7] rounded-xl px-3 py-2.5"
                  />
                  <input
                    type="text"
                    required
                    placeholder="DNI / NIE / Pasaporte *"
                    value={buyerDocId}
                    onChange={(e) => setBuyerDocId(e.target.value)}
                    className="border border-[#d2d2d7] rounded-xl px-3 py-2.5"
                  />
                  <input
                    type="email"
                    required
                    placeholder="Correo electrónico *"
                    value={buyerEmail}
                    onChange={(e) => setBuyerEmail(e.target.value)}
                    className="border border-[#d2d2d7] rounded-xl px-3 py-2.5"
                  />
                  <input
                    type="tel"
                    required
                    placeholder="Teléfono WhatsApp (+34 ...) *"
                    value={buyerPhone}
                    onChange={(e) => setBuyerPhone(e.target.value)}
                    className="border border-[#d2d2d7] rounded-xl px-3 py-2.5"
                  />
                  <select
                    value={buyerCountry}
                    onChange={(e) => setBuyerCountry(e.target.value)}
                    className="border border-[#d2d2d7] rounded-xl px-3 py-2.5 sm:col-span-2 bg-white"
                  >
                    <option value="España">España</option>
                    <option value="Francia">Francia</option>
                    <option value="Portugal">Portugal</option>
                    <option value="Italia">Italia</option>
                    <option value="Alemania">Alemania</option>
                    <option value="Colombia">Colombia</option>
                    <option value="Reino Unido">Reino Unido</option>
                    <option value="Estados Unidos">Estados Unidos</option>
                  </select>
                </div>
              </div>

              <div className="bg-[#f5f5f7] p-3.5 rounded-2xl border border-[#d2d2d7] space-y-3">
                <label className="flex items-center gap-2 text-xs font-semibold text-[#1d1d1f] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={sameAsBuyer}
                    onChange={(e) => setSameAsBuyer(e.target.checked)}
                  />
                  Todas las entradas irán a nombre del comprador principal ({buyerName || 'Titular'})
                </label>

                {!sameAsBuyer && (
                  <div className="space-y-2 pt-2 border-t border-[#d2d2d7]">
                    {items.map((item, idx) => (
                      <div key={item.key} className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs bg-white p-2.5 rounded-xl border border-[#d2d2d7]">
                        <p className="sm:col-span-2 font-bold text-[#1d1d1f]">Asistente {idx + 1}: {item.label}</p>
                        <input
                          type="text"
                          required
                          placeholder="Nombre completo asistente"
                          value={attendees[idx]?.name || ''}
                          onChange={(e) => updateAttendee(idx, 'name', e.target.value)}
                          className="border border-[#d2d2d7] rounded-lg px-2.5 py-1.5"
                        />
                        <input
                          type="text"
                          required
                          placeholder="DNI / NIE / Pasaporte"
                          value={attendees[idx]?.docId || ''}
                          onChange={(e) => updateAttendee(idx, 'docId', e.target.value)}
                          className="border border-[#d2d2d7] rounded-lg px-2.5 py-1.5"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h4 className="font-bold text-[#1d1d1f] text-sm mb-2">2. Canales de Envío</h4>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => toggleChannel('EMAIL')}
                    className={`p-3 rounded-xl border font-semibold flex flex-col items-center gap-1.5 transition ${
                      deliveryChannels.includes('EMAIL')
                        ? 'bg-[#0071e3]/10 border-[#0071e3] text-[#0071e3]'
                        : 'bg-white border-[#d2d2d7] text-[#86868b]'
                    }`}
                  >
                    <Mail className="w-4 h-4" /> Email PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleChannel('WHATSAPP')}
                    className={`p-3 rounded-xl border font-semibold flex flex-col items-center gap-1.5 transition ${
                      deliveryChannels.includes('WHATSAPP')
                        ? 'bg-[#0071e3]/10 border-[#0071e3] text-[#0071e3]'
                        : 'bg-white border-[#d2d2d7] text-[#86868b]'
                    }`}
                  >
                    <MessageSquare className="w-4 h-4" /> WhatsApp
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleChannel('WALLET')}
                    className={`p-3 rounded-xl border font-semibold flex flex-col items-center gap-1.5 transition ${
                      deliveryChannels.includes('WALLET')
                        ? 'bg-[#0071e3]/10 border-[#0071e3] text-[#0071e3]'
                        : 'bg-white border-[#d2d2d7] text-[#86868b]'
                    }`}
                  >
                    <Wallet className="w-4 h-4" /> Digital Pass
                  </button>
                </div>
              </div>

              <div className="bg-[#f5f5f7] border border-[#d2d2d7] p-3.5 rounded-2xl space-y-2.5 text-xs text-[#1d1d1f]">
                <p className="font-bold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#0071e3]" /> Protección de Datos (RGPD Unión Europea)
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
                    He leído y acepto la <strong>Política de Privacidad</strong> y las Condiciones Generales de Venta. *
                  </span>
                </label>
                <label className="flex items-start gap-2 cursor-pointer text-[#86868b]">
                  <input
                    type="checkbox"
                    checked={gdprMarketingAccepted}
                    onChange={(e) => setGdprMarketingAccepted(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>(Opcional) Deseo recibir información sobre preventas exclusivas.</span>
                </label>
              </div>
            </div>

            <div className="lg:col-span-5 bg-[#f5f5f7] rounded-2xl border border-[#d2d2d7] p-4 flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <h4 className="font-bold text-[#1d1d1f] text-sm">Resumen de Localidades</h4>
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {items.map((item) => (
                    <div key={item.key} className="bg-white p-2.5 rounded-xl border border-[#d2d2d7] flex justify-between items-center text-xs">
                      <div>
                        <p className="font-bold text-[#1d1d1f]">{item.label}</p>
                        <p className="text-[11px] text-[#86868b]">
                          Base: {symbol}{item.basePrice} + Gestión: {symbol}{item.feeAmount} + IVA: {symbol}{item.taxAmount}
                        </p>
                      </div>
                      <span className="font-extrabold text-[#1d1d1f]">
                        {symbol} {item.finalPrice.toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="border-t border-[#d2d2d7] pt-3 space-y-1 text-xs">
                  <div className="flex justify-between text-[#86868b]">
                    <span>Subtotal Base Neta:</span>
                    <span>{symbol} {totalBase.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-[#86868b]">
                    <span>Gastos de Gestión:</span>
                    <span>{symbol} {totalFees.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-[#86868b]">
                    <span>IVA / Impuestos:</span>
                    <span>{symbol} {totalTaxes.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-base font-extrabold text-[#1d1d1f] pt-2 border-t border-[#d2d2d7]">
                    <span>TOTAL A PAGAR:</span>
                    <span className="text-[#0071e3]">{symbol} {totalFinal.toLocaleString()}</span>
                  </div>
                </div>

                <div className="pt-2 space-y-2">
                  <label className="text-xs font-bold text-[#1d1d1f] block">Método de Pago Seguro (EUR):</label>
                  {enabledGateways.map((gw) => (
                    <label
                      key={gw}
                      className={`flex items-center justify-between p-2.5 rounded-xl border text-xs font-semibold cursor-pointer ${
                        paymentProvider === gw ? 'bg-[#1d1d1f] text-white border-[#1d1d1f]' : 'bg-white text-[#1d1d1f] border-[#d2d2d7]'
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
                className="w-full bg-[#0071e3] hover:bg-[#0077ed] disabled:opacity-50 text-white font-extrabold py-3.5 rounded-2xl shadow-lg transition text-sm"
              >
                {submitting ? 'Procesando...' : `Confirmar y Emitir (${symbol} ${totalFinal.toLocaleString()})`}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
