import React, { useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Ticket } from '../types';
import { enviarEntradas, urlPdfPedido, urlPdfTicket } from '../services/ticketService';
import { mensajeDeError } from '../services/api';
import { X, Download, Mail, MessageCircle, Loader2, CheckCircle2, AlertCircle, FileText, ShieldCheck } from 'lucide-react';

interface TicketPassModalProps {
  ticket: Ticket;
  onCerrar: () => void;
}

type Aviso = { tipo: 'ok' | 'error'; texto: string } | null;

/** Entrada digital: QR firmado (de un solo uso), descarga del PDF y envío por email o WhatsApp desde el servidor. */
export const TicketPassModal: React.FC<TicketPassModalProps> = ({ ticket, onCerrar }) => {
  const [telefono, setTelefono] = useState(ticket.telefono || '');
  const [ocupado, setOcupado] = useState<'email' | 'whatsapp' | null>(null);
  const [aviso, setAviso] = useState<Aviso>(null);

  const ordenId = ticket.ordenId;
  const token = ticket.ordenToken;
  const puedeEnviar = Boolean(ordenId && token);
  const pdfTicket = puedeEnviar ? urlPdfTicket(ticket.id, token!) : '';
  const pdfPedido = puedeEnviar ? urlPdfPedido(ordenId!, token!) : '';
  const d = ticket.desgloseFinanciero;

  const enviar = async (canal: 'email' | 'whatsapp') => {
    if (!puedeEnviar) return;
    setOcupado(canal);
    setAviso(null);
    try {
      const r = await enviarEntradas(ordenId!, token!, canal, canal === 'whatsapp' ? telefono : undefined);
      const res = r.resultados[0];
      if (res?.estado === 'ENVIADO') {
        setAviso({ tipo: 'ok', texto: canal === 'email' ? `Te hemos enviado las entradas a ${ticket.comprador}.` : 'Entradas enviadas por WhatsApp.' });
      } else if (res?.estado === 'GUARDADO_LOCAL') {
        setAviso({ tipo: 'ok', texto: 'Modo desarrollo: el correo se ha guardado en la carpeta data/outbox del servidor (no hay SMTP configurado).' });
      } else if (res?.estado === 'NO_CONFIGURADO' && canal === 'whatsapp') {
        // Sin API de WhatsApp en el servidor: abre WhatsApp con un enlace seguro al PDF para que lo envíes tú.
        const url = new URL(pdfPedido, window.location.origin).href;
        const numero = telefono.replace(/\D/g, '');
        const texto = encodeURIComponent(`Mis entradas para ${ticket.evento}: ${url}`);
        window.open(`https://wa.me/${numero}?text=${texto}`, '_blank', 'noopener');
        setAviso({ tipo: 'ok', texto: 'Se ha abierto WhatsApp con el enlace a tu PDF. Pulsa enviar en WhatsApp.' });
      } else {
        setAviso({ tipo: 'error', texto: res?.detalle || 'No se pudo enviar. Inténtalo de nuevo.' });
      }
    } catch (e) {
      setAviso({ tipo: 'error', texto: mensajeDeError(e, 'No se pudo enviar.') });
    } finally {
      setOcupado(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={`Entrada ${ticket.id}`}>
      <div className="w-full sm:max-w-md max-h-[96vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-slate-900 border border-white/10 shadow-2xl relative">
        <button onClick={onCerrar} className="absolute top-3 right-3 z-10 p-1.5 rounded-xl bg-black/40 text-slate-200 hover:bg-black/60 cursor-pointer" aria-label="Cerrar">
          <X className="w-4 h-4" />
        </button>

        <div className="p-6 pb-4 bg-gradient-to-br from-indigo-700 via-indigo-600 to-purple-700 text-white rounded-t-3xl">
          <span className="text-[10px] uppercase font-black tracking-widest text-indigo-200">Entrada digital</span>
          <h3 className="text-xl font-black leading-tight mt-1 pr-8">{ticket.evento}</h3>
          <p className="text-xs text-indigo-100 mt-1">📍 {ticket.lugar}</p>
          <p className="text-xs text-indigo-100">📅 {ticket.fechaEvento}</p>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex flex-col items-center gap-3">
            {ticket.validado ? (
              <div className="w-56 h-56 rounded-2xl bg-slate-800 border border-rose-500/40 flex flex-col items-center justify-center text-center p-4">
                <AlertCircle className="w-10 h-10 text-rose-400 mb-2" />
                <span className="text-sm font-bold text-rose-300">Entrada ya utilizada</span>
                <span className="text-[11px] text-slate-400 mt-1">Validada en puerta{ticket.fechaValidacion ? ` el ${ticket.fechaValidacion.replace('T', ' ').slice(0, 16)} UTC` : ''}</span>
              </div>
            ) : ticket.qrData ? (
              <div className="p-3 bg-white rounded-2xl shadow-lg">
                <QRCodeSVG value={ticket.qrData} size={220} level="M" marginSize={1} title={`Código QR de la entrada ${ticket.id}`} />
              </div>
            ) : (
              <p className="text-xs text-amber-300">El QR no está disponible en este dispositivo. Abre el enlace de tu email.</p>
            )}
            <span className="font-mono text-lg font-black tracking-wider text-white">{ticket.id}</span>
            <p className="text-[11px] text-slate-400 text-center flex items-center gap-1.5"><ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> Código firmado y de un solo uso: no lo compartas.</p>
          </div>

          <dl className="grid grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-2xl bg-slate-950/60 border border-white/5 col-span-2">
              <dt className="text-[10px] uppercase font-bold text-slate-400">Localidad</dt>
              <dd className="font-bold text-white mt-0.5">{ticket.asientoNumero}</dd>
            </div>
            <div className="p-3 rounded-2xl bg-slate-950/60 border border-white/5">
              <dt className="text-[10px] uppercase font-bold text-slate-400">Titular</dt>
              <dd className="font-bold text-white mt-0.5 truncate">{ticket.nombreComprador || ticket.comprador}</dd>
            </div>
            <div className="p-3 rounded-2xl bg-slate-950/60 border border-white/5">
              <dt className="text-[10px] uppercase font-bold text-slate-400">Total pagado</dt>
              <dd className="font-black font-mono text-emerald-400 mt-0.5">{d.precioTotal.toLocaleString('es-ES', { minimumFractionDigits: 2 })} {d.moneda}</dd>
            </div>
          </dl>

          {puedeEnviar && (
            <div className="space-y-3">
              <a href={pdfTicket} download className="w-full py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm transition flex items-center justify-center gap-2">
                <Download className="w-4 h-4" /> Descargar PDF de esta entrada
              </a>
              <a href={pdfPedido} download className="w-full py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 font-bold text-xs transition flex items-center justify-center gap-2 border border-white/10">
                <FileText className="w-4 h-4" /> Descargar todas las entradas del pedido (1 PDF)
              </a>

              <button onClick={() => enviar('email')} disabled={ocupado !== null}
                className="w-full py-2.5 rounded-xl bg-sky-600/20 hover:bg-sky-600/30 text-sky-200 font-bold text-xs transition flex items-center justify-center gap-2 border border-sky-500/30 cursor-pointer disabled:opacity-60">
                {ocupado === 'email' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
                Enviar a mi correo ({ticket.comprador})
              </button>

              <div className="p-3 rounded-2xl bg-emerald-950/30 border border-emerald-500/20 space-y-2">
                <label htmlFor="tp-wa" className="text-[10px] uppercase font-bold text-emerald-300 block">Enviar por WhatsApp (con prefijo de país)</label>
                <div className="flex gap-2">
                  <input id="tp-wa" type="tel" value={telefono} onChange={(e) => setTelefono(e.target.value)} placeholder="+34 600 000 000"
                    className="flex-1 min-w-0 bg-slate-950/80 border border-white/10 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-emerald-500" />
                  <button onClick={() => enviar('whatsapp')} disabled={ocupado !== null || telefono.replace(/\D/g, '').length < 8}
                    className="px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
                    {ocupado === 'whatsapp' ? <Loader2 className="w-4 h-4 animate-spin" /> : <MessageCircle className="w-4 h-4" />}
                    Enviar
                  </button>
                </div>
              </div>
            </div>
          )}

          {aviso && (
            <p role={aviso.tipo === 'error' ? 'alert' : 'status'} className={`text-xs font-semibold rounded-xl p-2.5 border flex items-start gap-2 ${aviso.tipo === 'ok' ? 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30' : 'text-rose-300 bg-rose-500/10 border-rose-500/30'}`}>
              {aviso.tipo === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
              <span>{aviso.texto}</span>
            </p>
          )}
        </div>
      </div>
    </div>
  );
};
