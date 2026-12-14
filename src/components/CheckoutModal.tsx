import React, { useEffect, useState } from 'react';
import { AsientoItem, ConfigPublica, CotizacionServidor, Evento } from '../types';
import { cotizarCarrito } from '../services/ticketService';
import { mensajeDeError } from '../services/api';
import { X, Clock, ShieldCheck, CreditCard, Loader2, Mail, MessageCircle, Lock } from 'lucide-react';

export interface DatosContacto {
  nombre: string;
  email: string;
  telefono: string;
  whatsappOptIn: boolean;
  aceptaCondiciones: boolean;
}

interface CheckoutModalProps {
  evento: Evento;
  asientos: AsientoItem[];
  tiempoRestante: number;
  config: ConfigPublica | null;
  onCerrar: () => void;
  /** Lanza el pago. Con Stripe redirige a su página de pago; en modo demo muestra las entradas. Debe lanzar un Error si falla. */
  onPagar: (datos: DatosContacto) => Promise<void>;
}

const fmt = (n: number, moneda: string) => `${n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${moneda}`;
const reloj = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

export const CheckoutModal: React.FC<CheckoutModalProps> = ({ evento, asientos, tiempoRestante, config, onCerrar, onPagar }) => {
  const [cot, setCot] = useState<CotizacionServidor | null>(null);
  const [errorCot, setErrorCot] = useState('');
  const [datos, setDatos] = useState<DatosContacto>({ nombre: '', email: '', telefono: '', whatsappOptIn: false, aceptaCondiciones: false });
  const [procesando, setProcesando] = useState(false);
  const [error, setError] = useState('');

  // El importe lo calcula el servidor a partir de TUS asientos reservados; aquí solo se muestra.
  useEffect(() => {
    let vivo = true;
    setCot(null);
    setErrorCot('');
    cotizarCarrito(evento.id)
      .then((c) => vivo && setCot(c))
      .catch((e) => vivo && setErrorCot(mensajeDeError(e, 'No se pudo calcular el importe.')));
    return () => {
      vivo = false;
    };
  }, [evento.id, asientos.map((a) => a.id).join('|')]);

  const set = <K extends keyof DatosContacto>(k: K, v: DatosContacto[K]) => setDatos((d) => ({ ...d, [k]: v }));
  const demo = config?.pagos === 'demo';
  const puedeWhatsapp = Boolean(config?.whatsappAutomatico);
  const listo = datos.nombre.trim().length >= 2 && /\S+@\S+\.\S+/.test(datos.email) && datos.aceptaCondiciones && (!datos.whatsappOptIn || datos.telefono.trim().length > 6) && Boolean(cot) && tiempoRestante > 0;

  const pagar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!listo || procesando) return;
    setProcesando(true);
    setError('');
    try {
      await onPagar({ ...datos, nombre: datos.nombre.trim(), email: datos.email.trim() });
    } catch (err) {
      setError(mensajeDeError(err, 'No se pudo completar el pago.'));
      setProcesando(false);
    }
  };

  const campo = 'w-full bg-slate-950/80 border border-white/10 rounded-xl p-3 text-sm text-white focus:outline-none focus:border-indigo-500';
  const etiqueta = 'text-[10px] uppercase font-bold text-slate-400 block mb-1';

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="checkout-titulo">
      <div className="w-full sm:max-w-2xl max-h-[95vh] overflow-y-auto glass-panel rounded-t-3xl sm:rounded-3xl p-5 sm:p-7 space-y-5 shadow-2xl relative">
        <button onClick={onCerrar} disabled={procesando} className="absolute top-4 right-4 p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer" aria-label="Cerrar">
          <X className="w-4 h-4" />
        </button>

        <div className="space-y-1 pr-8">
          <span className="text-[10px] uppercase font-black tracking-widest text-indigo-400">Finalizar compra</span>
          <h2 id="checkout-titulo" className="text-xl font-black text-white">{evento.nombre}</h2>
          <p className="text-xs text-slate-400 flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-amber-400" />
            Tus asientos están reservados <strong className="text-amber-300 font-mono">{reloj(tiempoRestante)}</strong>
          </p>
        </div>

        {demo && (
          <div role="status" className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs font-semibold">
            Modo de prueba: no se realizará ningún cobro y las entradas generadas no tienen valor.
          </div>
        )}

        <div className="rounded-2xl bg-slate-950/60 border border-white/10 divide-y divide-white/5">
          {errorCot && <p role="alert" className="p-3 text-xs text-rose-300">{errorCot}</p>}
          {!cot && !errorCot && <p className="p-3 text-xs text-slate-400 flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Calculando importe…</p>}
          {cot?.lineas.map((l) => (
            <div key={l.id} className="p-3 flex justify-between gap-3 text-xs">
              <span className="text-slate-200 font-semibold">{l.numero}</span>
              <span className="font-mono text-slate-300 shrink-0">{fmt(l.desglose.precioBase, cot.moneda)}</span>
            </div>
          ))}
          {cot && (
            <div className="p-3 space-y-1 text-xs">
              <Fila t="Subtotal entradas" v={fmt(cot.total.precioBase, cot.moneda)} />
              {cot.total.iva > 0 && <Fila t="IVA" v={fmt(cot.total.iva, cot.moneda)} />}
              {cot.total.pulep > 0 && <Fila t="PULEP / impuesto de espectáculo" v={fmt(cot.total.pulep, cot.moneda)} />}
              {cot.total.comisionBancaria > 0 && <Fila t="Gastos de pasarela de pago" v={fmt(cot.total.comisionBancaria, cot.moneda)} />}
              {cot.total.feeEuroTickets > 0 && <Fila t="Gastos de gestión del servicio" v={fmt(cot.total.feeEuroTickets, cot.moneda)} />}
              <div className="flex justify-between pt-2 mt-1 border-t border-white/10 text-sm">
                <span className="font-black text-white">Total a pagar</span>
                <span className="font-black font-mono text-emerald-400">{fmt(cot.total.precioTotal, cot.moneda)}</span>
              </div>
            </div>
          )}
        </div>

        <form onSubmit={pagar} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="ck-nombre" className={etiqueta}>Nombre y apellidos</label>
              <input id="ck-nombre" className={campo} autoComplete="name" value={datos.nombre} onChange={(e) => set('nombre', e.target.value)} required maxLength={100} />
            </div>
            <div>
              <label htmlFor="ck-email" className={etiqueta}><Mail className="inline w-3 h-3 mr-1" />Correo (recibirás aquí tus entradas)</label>
              <input id="ck-email" type="email" className={campo} autoComplete="email" value={datos.email} onChange={(e) => set('email', e.target.value)} required />
            </div>
          </div>

          <div>
            <label htmlFor="ck-tel" className={etiqueta}><MessageCircle className="inline w-3 h-3 mr-1" />Teléfono con prefijo de país (opcional)</label>
            <input id="ck-tel" type="tel" className={campo} autoComplete="tel" placeholder="+34 600 000 000" value={datos.telefono} onChange={(e) => set('telefono', e.target.value)} />
            {puedeWhatsapp ? (
              <label className="flex items-start gap-2 mt-2 text-xs text-slate-300 cursor-pointer">
                <input type="checkbox" className="mt-0.5 accent-emerald-500" checked={datos.whatsappOptIn} onChange={(e) => set('whatsappOptIn', e.target.checked)} />
                <span>Quiero recibir también mis entradas en PDF por WhatsApp en este número.</span>
              </label>
            ) : (
              <p className="text-[11px] text-slate-500 mt-1.5">Recibirás las entradas por email. Después podrás enviarlas por WhatsApp desde «Mis entradas».</p>
            )}
          </div>

          <label className="flex items-start gap-2 text-xs text-slate-300 cursor-pointer">
            <input type="checkbox" className="mt-0.5 accent-indigo-500" checked={datos.aceptaCondiciones} onChange={(e) => set('aceptaCondiciones', e.target.checked)} required />
            <span>He leído y acepto las condiciones de compra y la política de privacidad, y autorizo el tratamiento de mis datos para gestionar mi pedido.</span>
          </label>

          {error && <p role="alert" className="text-xs font-semibold text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl p-2.5">{error}</p>}
          {tiempoRestante <= 0 && <p role="alert" className="text-xs font-semibold text-amber-300">Tu reserva ha caducado. Cierra esta ventana y vuelve a elegir tus asientos.</p>}

          <button type="submit" disabled={!listo || procesando}
            className="w-full py-3.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-sm shadow-lg shadow-emerald-500/30 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
            {procesando ? <Loader2 className="w-4 h-4 animate-spin" /> : <CreditCard className="w-4 h-4" />}
            <span>{demo ? 'Completar compra de prueba' : 'Pagar con tarjeta'}{cot ? ` · ${fmt(cot.total.precioTotal, cot.moneda)}` : ''}</span>
          </button>
          <p className="text-[11px] text-slate-500 flex items-center justify-center gap-1.5">
            {demo ? <ShieldCheck className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            {demo ? 'No se solicitan datos de tarjeta en modo de prueba.' : 'Serás redirigido a Stripe para pagar de forma segura. Nunca vemos ni guardamos los datos de tu tarjeta.'}
          </p>
        </form>
      </div>
    </div>
  );
};

const Fila: React.FC<{ t: string; v: string }> = ({ t, v }) => (
  <div className="flex justify-between text-slate-400">
    <span>{t}</span>
    <span className="font-mono">{v}</span>
  </div>
);
