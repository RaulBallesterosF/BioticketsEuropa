import React, { useState, useEffect, useRef } from 'react';
import {
  Usuario,
  Promotor,
  Evento,
  MapaRecinto,
  AsientoItem,
  Ticket,
  ReporteLiquidacion,
  ReportePyG,
  ValidacionResultado,
  ConfigPublica,
} from './types';
import {
  logout,
  obtenerUsuarioActual,
  obtenerConfig,
  obtenerEmpresarios,
  crearEmpresario,
  obtenerEventos,
  crearEvento,
  actualizarEvento,
  eliminarEvento,
  obtenerMapaAsientos,
  guardarConfiguracionMapa,
  reservarAsientos,
  liberarAsientos,
  liberarTodosLosAsientos,
  iniciarCheckout,
  consultarPedido,
  cancelarPedido,
  obtenerMisTickets,
  obtenerTicketsStaff,
  validarTicketEnPuerta,
  obtenerReporteLiquidacion,
  obtenerReportePyG,
} from './services/ticketService';
import { mensajeDeError } from './services/api';
import { Navbar } from './components/Navbar';
import { SeatMapCanvas } from './components/SeatMapCanvas';
import { SeatMapStudio } from './components/SeatMapStudio';
import { CheckoutModal, DatosContacto } from './components/CheckoutModal';
import { GateScanner } from './components/GateScanner';
import { FinancialSettlement } from './components/FinancialSettlement';
import { AnalyticsDashboard } from './components/AnalyticsDashboard';
import { PromotersManager } from './components/PromotersManager';
import { EventManager } from './components/EventManager';
import { TicketPassModal } from './components/TicketPassModal';
import { NotificationCenterModal } from './components/NotificationCenterModal';
import { SmartSeatSuggester } from './components/SmartSeatSuggester';
import { LoginModal } from './components/LoginModal';
import {
  inicializarServiceWorker,
  suscribirNotificaciones,
  obtenerNotificaciones,
  notificarAsientoReservado,
  notificarAsientoExpirando,
  notificarAsientoLiberado,
  notificarCompraConfirmada,
  solicitarPermisoPush,
} from './services/notificationService';
import {
  Sparkles,
  Clock,
  ShoppingCart,
  ShieldAlert,
  ArrowRight,
  Ticket as TicketIcon,
  CheckCircle2,
  AlertCircle,
  Users,
  Compass,
  Bell,
} from 'lucide-react';

export default function App() {
  // Estado de Autenticación
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const usuarioRef = useRef<Usuario | null>(null);
  usuarioRef.current = usuario;
  const [loginAbierto, setLoginAbierto] = useState(false);
  const [config, setConfig] = useState<ConfigPublica | null>(null);
  const [cargando, setCargando] = useState(true);

  // Estado de Navegación
  const [activeTab, setActiveTab] = useState<string>('b2c');

  // Estado de Datos Globales
  const [promotores, setPromotores] = useState<Promotor[]>([]);
  const [promotorActivo, setPromotorActivo] = useState<Promotor | null>(null);
  const [eventos, setEventos] = useState<Evento[]>([]);
  const [eventoSeleccionado, setEventoSeleccionado] = useState<Evento | null>(null);
  const [mapaActual, setMapaActual] = useState<MapaRecinto | null>(null);
  const [idsVendidos, setIdsVendidos] = useState<string[]>([]);
  const [idsBloqueados, setIdsBloqueados] = useState<string[]>([]);
  const [disponibilidadZonas, setDisponibilidadZonas] = useState<Record<string, any>>({});
  const [ventaAbierta, setVentaAbierta] = useState(true);
  const [ticketsStaff, setTicketsStaff] = useState<Ticket[]>([]);
  const [diaFeriaActivo, setDiaFeriaActivo] = useState<number>(1);

  // Carrito de Selección Multi-Asiento & SeatLock 10 Minutos
  const [asientosSeleccionados, setAsientosSeleccionados] = useState<AsientoItem[]>([]);
  const [tiempoRestante, setTiempoRestante] = useState<number>(0);
  const timerRef = useRef<any>(null);

  // Modales
  const [checkoutAbierto, setCheckoutAbierto] = useState(false);
  const [ticketModal, setTicketModal] = useState<Ticket | null>(null);
  const [ticketsComprados, setTicketsComprados] = useState<Ticket[]>([]);
  const [reporteLiquidacion, setReporteLiquidacion] = useState<ReporteLiquidacion | null>(null);
  const [reportePyG, setReportePyG] = useState<ReportePyG | null>(null);
  const [modalNotificacionesAbierto, setModalNotificacionesAbierto] = useState(false);
  const [unreadNotifCount, setUnreadNotifCount] = useState<number>(0);
  const [permisoNotif, setPermisoNotif] = useState<NotificationPermission>(
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default'
  );
  const avisoExpiracionEmitido = useRef<boolean>(false);

  // Notificaciones flotantes
  const [notificacion, setNotificacion] = useState<{ tipo: 'exito' | 'error'; texto: string } | null>(
    null
  );

  const mostrarMensaje = (texto: string, tipo: 'exito' | 'error' = 'exito') => {
    setNotificacion({ texto, tipo });
    setTimeout(() => setNotificacion(null), 4000);
  };

  // Carga Inicial
  useEffect(() => {
    obtenerUsuarioActual().then((u) => u && setUsuario(u));
    obtenerConfig().then(setConfig).catch(() => {});
    inicializarDatos();
    procesarRetornoDePago();

    // Inicializar Service Worker y sincronizar notificaciones
    inicializarServiceWorker();
    const items = obtenerNotificaciones();
    setUnreadNotifCount(items.filter((n) => !n.leida).length);

    const unsubscribe = suscribirNotificaciones((actualizadas) => {
      setUnreadNotifCount(actualizadas.filter((n) => !n.leida).length);
    });

    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPermisoNotif(Notification.permission);
    }

    return () => unsubscribe();
  }, []);

  const inicializarDatos = async () => {
    try {
      const [proms, evs, tks] = await Promise.all([obtenerEmpresarios(), obtenerEventos(), obtenerMisTickets()]);
      setPromotores(proms);
      setEventos(evs);
      if (evs.length > 0) {
        setPromotorActivo(proms.find((p) => p.id === evs[0].promotorId) ?? proms[0] ?? null);
        setEventoSeleccionado(evs[0]);
        cargarMapa(evs[0].id);
      } else if (proms.length > 0) {
        setPromotorActivo(proms[0]);
      }
      setTicketsComprados(tks);
    } catch (err) {
      console.error('Error inicializando datos:', err);
      mostrarMensaje(mensajeDeError(err, 'No se pudo cargar la cartelera.'), 'error');
    } finally {
      setCargando(false);
    }
  };

  // Carga lo que solo ve el personal (todas las entradas, eventos y promotores de su ámbito) cuando inicia sesión.
  useEffect(() => {
    if (!usuario) {
      setTicketsStaff([]);
      return;
    }
    (async () => {
      try {
        const [evs, proms, tks] = await Promise.all([obtenerEventos(), obtenerEmpresarios(), obtenerTicketsStaff()]);
        setEventos(evs);
        setPromotores(proms);
        setTicketsStaff(tks);
        if (eventoSeleccionado) cargarReporte(eventoSeleccionado.id);
      } catch (err) {
        console.error('Error cargando datos del personal:', err);
      }
    })();
  }, [usuario?.id, usuario?.rol]);

  // Vuelta desde Stripe (?pago=ok|cancelado) o desde el enlace del email (?orden=…&t=…)
  const procesarRetornoDePago = async () => {
    const q = new URLSearchParams(window.location.search);
    const orden = q.get('orden');
    const t = q.get('t');
    const pago = q.get('pago');
    if (!orden || !t) return;
    window.history.replaceState({}, '', window.location.pathname); // el token no debe quedarse en la barra de direcciones
    try {
      if (pago === 'cancelado') {
        await cancelarPedido(orden, t);
        mostrarMensaje('Has cancelado el pago. Los asientos se han liberado.', 'error');
        return;
      }
      mostrarMensaje(pago === 'ok' ? 'Confirmando tu pago…' : 'Cargando tus entradas…');
      for (let intento = 0; intento < 30; intento++) {
        const p = await consultarPedido(orden, t);
        if (p.estado === 'PAGADA') {
          setTicketsComprados(await obtenerMisTickets({ id: orden, token: t }));
          if (p.tickets[0]) setTicketModal(p.tickets[0]);
          setActiveTab('tickets');
          mostrarMensaje(pago === 'ok' ? '¡Pago confirmado! Te hemos enviado las entradas por email.' : 'Tus entradas.');
          return;
        }
        if (p.estado === 'CONFLICTO') {
          mostrarMensaje(p.mensaje ?? 'Hubo un problema con tu pedido. Contacta con nosotros.', 'error');
          return;
        }
        if (p.estado !== 'PENDIENTE') {
          mostrarMensaje('Este pedido ya no está activo.', 'error');
          return;
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
      mostrarMensaje('Tu pago aún se está confirmando. Recibirás las entradas por email en unos minutos.', 'error');
    } catch (err) {
      mostrarMensaje(mensajeDeError(err, 'No se pudo consultar tu pedido.'), 'error');
    }
  };

  /** El carrito y su cuenta atrás los manda el servidor: es la única fuente de verdad. */
  const aplicarCarrito = (items: AsientoItem[], segundos: number) => {
    setAsientosSeleccionados(items);
    setTiempoRestante(items.length > 0 ? segundos : 0);
  };

  const cargarMapa = async (eventoId: number) => {
    try {
      const data = await obtenerMapaAsientos(eventoId);
      setMapaActual(data.mapa);
      setIdsVendidos(data.idsVendidos);
      setIdsBloqueados(data.idsBloqueados);
      setDisponibilidadZonas(data.disponibilidadZonas);
      setVentaAbierta(data.ventaAbierta);
      aplicarCarrito(data.misReservas, data.segundosRestantes);
    } catch (err) {
      console.error('Error cargando mapa:', err);
      mostrarMensaje(mensajeDeError(err, 'No se pudo cargar el mapa del evento.'), 'error');
    }
  };

  // El mapa se refresca cada pocos segundos para ver lo que reservan o compran los demás.
  useEffect(() => {
    if (!eventoSeleccionado || activeTab !== 'b2c') return;
    const id = window.setInterval(() => {
      if (!document.hidden && !checkoutAbierto) cargarMapa(eventoSeleccionado.id);
    }, 8000);
    return () => window.clearInterval(id);
  }, [eventoSeleccionado?.id, activeTab, checkoutAbierto]);

  const cargarReporte = async (eventoId: number) => {
    const u = usuarioRef.current;
    if (!u || !(u.rol === 'SUPER_ADMIN' || (u.rol === 'PROMOTOR' && u.permisos?.includes('verReportes')))) return;
    try {
      const [rep, pyg] = await Promise.all([
        obtenerReporteLiquidacion(eventoId),
        obtenerReportePyG(eventoId),
      ]);
      setReporteLiquidacion(rep);
      setReportePyG(pyg);
    } catch (err) {
      console.error('Error cargando liquidación y PyG:', err);
    }
  };

  // Cuenta atrás de la reserva (el servidor libera los asientos por su cuenta al caducar)
  useEffect(() => {
    if (tiempoRestante > 0) {
      // Alerta Push cuando restan 2 minutos (120 segundos)
      if (tiempoRestante === 120 && !avisoExpiracionEmitido.current && eventoSeleccionado && asientosSeleccionados.length > 0) {
        avisoExpiracionEmitido.current = true;
        notificarAsientoExpirando(eventoSeleccionado.nombre, asientosSeleccionados.map((a) => a.numero), 120);
      }
      timerRef.current = setInterval(() => {
        setTiempoRestante((prev) => Math.max(0, prev - 1));
      }, 1000);
    } else if (tiempoRestante === 0 && asientosSeleccionados.length > 0) {
      notificarAsientoLiberado(eventoSeleccionado?.nombre || 'Evento', asientosSeleccionados.map((a) => a.numero));
      setAsientosSeleccionados([]);
      avisoExpiracionEmitido.current = false;
      setCheckoutAbierto(false);
      mostrarMensaje('⏱️ El tiempo de reserva ha expirado. Los asientos se han liberado.', 'error');
      if (eventoSeleccionado) cargarMapa(eventoSeleccionado.id);
    }
    return () => clearInterval(timerRef.current);
  }, [tiempoRestante, asientosSeleccionados, eventoSeleccionado]);

  // Selección y deselección de asientos: cada clic se confirma en el servidor
  const handleToggleAsiento = async (asiento: AsientoItem) => {
    if (!eventoSeleccionado) return;
    const eventoId = eventoSeleccionado.id;
    const yaSeleccionado = asientosSeleccionados.some((a) => a.id === asiento.id);
    try {
      if (yaSeleccionado) {
        const r = await liberarAsientos(eventoId, [asiento.id]);
        aplicarCarrito(r.items, r.segundosRestantes);
      } else {
        const maximo = config?.maxEntradas ?? 8;
        if (asientosSeleccionados.length >= maximo) {
          mostrarMensaje(`Máximo ${maximo} entradas por compra.`, 'error');
          return;
        }
        const primera = asientosSeleccionados.length === 0;
        const r = await reservarAsientos(eventoId, [asiento.id]);
        aplicarCarrito(r.items, r.segundosRestantes);
        if (primera) {
          avisoExpiracionEmitido.current = false;
          notificarAsientoReservado(eventoSeleccionado.nombre, [asiento.numero], r.segundosRestantes);
        }
      }
    } catch (err) {
      mostrarMensaje(mensajeDeError(err, 'El asiento no está disponible'), 'error');
    } finally {
      cargarMapa(eventoId);
    }
  };

  const handleQuitarDelCarrito = (a: AsientoItem) => {
    handleToggleAsiento(a);
  };

  const handleVaciarCarrito = async () => {
    if (!eventoSeleccionado) return;
    try {
      await liberarTodosLosAsientos(eventoSeleccionado.id);
    } catch (err) {
      mostrarMensaje(mensajeDeError(err), 'error');
    }
    setAsientosSeleccionados([]);
    setTiempoRestante(0);
    cargarMapa(eventoSeleccionado.id);
  };

  // Tras una compra completada: refresca todo y enseña las entradas
  const finalizarCompra = async (tickets: Ticket[]) => {
    if (!eventoSeleccionado) return;
    setAsientosSeleccionados([]);
    setTiempoRestante(0);
    setCheckoutAbierto(false);
    avisoExpiracionEmitido.current = false;
    cargarMapa(eventoSeleccionado.id);
    cargarReporte(eventoSeleccionado.id);
    try {
      setTicketsComprados(await obtenerMisTickets());
    } catch {
      setTicketsComprados(tickets);
    }
    if (tickets.length > 0) setTicketModal(tickets[0]);
    notificarCompraConfirmada(
      eventoSeleccionado.nombre,
      tickets.map((t) => t.asientoNumero),
      tickets.reduce((acc, t) => acc + (t.desgloseFinanciero?.precioTotal || 0), 0),
      eventoSeleccionado.moneda
    );
    mostrarMensaje(config?.pagos === 'demo' ? 'Compra de prueba completada. Te hemos enviado las entradas de prueba.' : '¡Pago confirmado! Te hemos enviado las entradas por email.');
    setActiveTab('tickets');
  };

  // Pago: el servidor calcula el importe y, con Stripe, devuelve la página de pago a la que redirigimos
  const handlePagar = async (datos: DatosContacto) => {
    if (!eventoSeleccionado) return;
    const res = await iniciarCheckout({
      eventoId: eventoSeleccionado.id,
      nombre: datos.nombre,
      email: datos.email,
      telefono: datos.telefono || undefined,
      whatsappOptIn: datos.whatsappOptIn,
      aceptaCondiciones: datos.aceptaCondiciones,
    });
    if (res.modo === 'stripe' && res.url) {
      window.location.assign(res.url);
      return new Promise<void>(() => {}); // la página se va a Stripe: no hay nada más que hacer aquí
    }
    await finalizarCompra(res.tickets ?? []);
  };

  const handleLoginExitoso = (u: Usuario) => {
    setUsuario(u);
    setLoginAbierto(false);
    mostrarMensaje(`Bienvenido, ${u.nombre}`);
    setActiveTab(u.rol === 'VALIDADOR' ? 'scanner' : 'events');
  };

  const handleLogout = async () => {
    await logout();
    setUsuario(null);
    setReporteLiquidacion(null);
    setReportePyG(null);
    setActiveTab('b2c');
    mostrarMensaje('Sesión cerrada');
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Subtotal del carrito
  const subtotalBase = asientosSeleccionados.reduce((acc, a) => acc + (a.precioBase || 0), 0);

  return (
    <div className="min-h-screen bg-slate-950 bg-[radial-gradient(ellipse_80%_80%_at_50%_-20%,rgba(99,102,241,0.25),rgba(2,6,23,0))] text-slate-100 flex flex-col items-center p-3 sm:p-6 md:p-8 font-sans pb-28">
      {/* Notificación Flotante */}
      {notificacion && (
        <div
          className={`fixed top-4 z-50 px-5 py-3 rounded-2xl text-xs font-bold border backdrop-blur-2xl shadow-2xl flex items-center gap-2 animate-in slide-in-from-top-4 duration-200 ${
            notificacion.tipo === 'exito'
              ? 'bg-emerald-950/90 border-emerald-500/50 text-emerald-300'
              : 'bg-rose-950/90 border-rose-500/50 text-rose-300'
          }`}
        >
          {notificacion.tipo === 'exito' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
          )}
          <span>{notificacion.texto}</span>
        </div>
      )}

      {/* Navbar Superior */}
      {(
        <div className="w-full max-w-6xl">
          <Navbar
            usuario={usuario}
            onLogout={handleLogout}
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            promotores={promotores}
            promotorActivo={promotorActivo}
            setPromotorActivo={(p) => {
              setPromotorActivo(p);
              // Filtrar o seleccionar evento del promotor
              const evPromotor = eventos.find((e) => e.promotorId === p.id);
              if (evPromotor) {
                setEventoSeleccionado(evPromotor);
                cargarMapa(evPromotor.id);
                cargarReporte(evPromotor.id);
              }
            }}
            ticketsCount={ticketsComprados.length}
            onAbrirLogin={() => setLoginAbierto(true)}
            unreadNotifCount={unreadNotifCount}
            onAbrirNotificaciones={() => setModalNotificacionesAbierto(true)}
          />

          {/* Banner de Activación de Notificaciones Push API */}
          {permisoNotif === 'default' && (
            <div className="mb-6 p-4 rounded-3xl bg-gradient-to-r from-indigo-950/70 via-purple-950/50 to-slate-900 border border-indigo-500/30 shadow-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 backdrop-blur-md">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-2xl bg-indigo-500/20 text-indigo-400 border border-indigo-500/30 flex items-center justify-center shrink-0">
                  <Bell className="w-4 h-4 animate-bounce" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                    Activar Notificaciones Web Push del Sistema
                    <span className="px-2 py-0.2 rounded-full bg-indigo-500/20 text-indigo-300 text-[10px]">Nuevo</span>
                  </h4>
                  <p className="text-[11px] text-slate-300">
                    Recibe avisos inmediatos cuando tus asientos reservados estén por expirar y cuando se abran las puertas de tus eventos.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 self-end sm:self-auto shrink-0">
                <button
                  onClick={async () => {
                    const res = await solicitarPermisoPush();
                    setPermisoNotif(res);
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-bold text-xs shadow-lg shadow-indigo-500/20 transition flex items-center gap-1.5 cursor-pointer"
                >
                  <Bell className="w-3.5 h-3.5" />
                  <span>Permitir Notificaciones</span>
                </button>
                <button
                  onClick={() => setPermisoNotif('denied')}
                  className="px-2.5 py-1.5 text-xs text-slate-400 hover:text-white transition cursor-pointer"
                >
                  Más tarde
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {(
        <main className="w-full max-w-6xl space-y-6">
          {/* Estados sin evento */}
          {activeTab === 'b2c' && cargando && (
            <div className="glass-panel rounded-3xl p-12 text-center text-sm text-slate-400" role="status">Cargando la cartelera…</div>
          )}
          {activeTab === 'b2c' && !cargando && !eventoSeleccionado && (
            <div className="glass-panel rounded-3xl p-12 text-center space-y-3">
              <TicketIcon className="w-12 h-12 text-slate-600 mx-auto" />
              <h3 className="text-lg font-bold text-white">Todavía no hay eventos a la venta</h3>
              <p className="text-xs text-slate-400">Vuelve pronto: publicaremos nuevas fechas en esta página.</p>
              {!usuario && (
                <button onClick={() => setLoginAbierto(true)} className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs transition cursor-pointer">
                  Acceso del personal
                </button>
              )}
            </div>
          )}

          {/* TAB 1: PORTAL FAN B2C */}
          {activeTab === 'b2c' && eventoSeleccionado && mapaActual && (
            <div className="space-y-6">
              {/* Banner Hero del Evento con Liquid Glass VisionOS */}
              <div className="relative overflow-hidden rounded-3xl border border-white/10 shadow-2xl h-72 md:h-84 flex items-end p-6 md:p-8">
                <img
                  src={eventoSeleccionado.imagenBanner}
                  alt={eventoSeleccionado.nombre}
                  className="absolute inset-0 w-full h-full object-cover scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/70 to-transparent"></div>

                <div className="relative z-10 space-y-2 max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-mono font-bold uppercase tracking-widest bg-amber-500/20 text-amber-300 border border-amber-500/30 px-3 py-1 rounded-full backdrop-blur-md">
                      PULEP / Licencia: {eventoSeleccionado.codigoPulep}
                    </span>
                    <span className="text-[10px] font-bold uppercase bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 px-3 py-1 rounded-full backdrop-blur-md">
                      Moneda: {eventoSeleccionado.moneda}
                    </span>
                  </div>

                  <h2 className="text-3xl md:text-5xl font-black text-white tracking-tight">
                    {eventoSeleccionado.nombre}
                  </h2>
                  <p className="text-xs md:text-sm text-slate-300">
                    📍 {eventoSeleccionado.lugar} — {eventoSeleccionado.ciudad}, {eventoSeleccionado.pais} ({eventoSeleccionado.direccion})
                  </p>
                  <p className="text-xs text-indigo-300 font-bold">
                    📅 {new Date(eventoSeleccionado.fecha).toLocaleString('es-ES', {
                      dateStyle: 'full',
                      timeStyle: 'short',
                    })}
                  </p>
                </div>
              </div>

              {/* Catálogo Rápido de Eventos Disponibles para el Fan */}
              <div className="space-y-2">
                <span className="text-[10px] uppercase font-black tracking-widest text-indigo-400 block">
                  🎪 Catálogo de Conciertos y Ferias Disponibles (Selecciona uno para ver su mapa):
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {eventos.map((ev) => (
                    <button
                      key={ev.id}
                      onClick={async () => {
                        if (ev.id === eventoSeleccionado.id) return;
                        if (asientosSeleccionados.length > 0) {
                          try {
                            await liberarTodosLosAsientos(eventoSeleccionado.id);
                          } catch {
                            /* si falla, la reserva caduca sola */
                          }
                        }
                        setAsientosSeleccionados([]);
                        setTiempoRestante(0);
                        setDiaFeriaActivo(1);
                        setEventoSeleccionado(ev);
                        const prom = promotores.find((p) => p.id === ev.promotorId);
                        if (prom) setPromotorActivo(prom);
                        cargarMapa(ev.id);
                        cargarReporte(ev.id);
                        mostrarMensaje(`Mostrando mapa interactivo de: ${ev.nombre}`);
                      }}
                      className={`p-3 rounded-2xl border text-left transition flex items-center gap-3 cursor-pointer ${
                        eventoSeleccionado.id === ev.id
                          ? 'bg-indigo-600/25 border-indigo-400 text-white shadow-lg shadow-indigo-500/20'
                          : 'bg-slate-900/60 border-white/5 text-slate-400 hover:text-white hover:border-white/10'
                      }`}
                    >
                      <img
                        src={ev.imagenBanner}
                        alt={ev.nombre}
                        className="w-12 h-12 rounded-xl object-cover shrink-0"
                      />
                      <div className="overflow-hidden">
                        <span className="font-bold text-xs text-white block truncate">{ev.nombre}</span>
                        <span className="text-[10px] text-slate-400 block truncate">
                          {ev.ciudad} • {ev.tipoEvento === 'FERIA_MULTIDIA' ? 'Feria Multidía' : 'Concierto'}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Asistente Inteligente de Compra (Smart Seat Suggester) */}
              <SmartSeatSuggester
                evento={eventoSeleccionado}
                mapa={mapaActual}
                idsVendidos={idsVendidos}
                idsBloqueados={idsBloqueados}
                diaFeria={diaFeriaActivo}
                onAplicarSugerencia={async (asientos) => {
                  try {
                    await liberarTodosLosAsientos(eventoSeleccionado.id);
                    const r = await reservarAsientos(eventoSeleccionado.id, asientos.map((a) => a.id));
                    aplicarCarrito(r.items, r.segundosRestantes);
                    avisoExpiracionEmitido.current = false;
                    notificarAsientoReservado(eventoSeleccionado.nombre, asientos.map((c) => c.numero), r.segundosRestantes);
                    mostrarMensaje(`¡${asientos.length} entradas reservadas para ti durante ${config?.holdMinutos ?? 10} minutos!`);
                  } catch (err) {
                    mostrarMensaje(mensajeDeError(err, 'No se pudieron reservar los asientos sugeridos'), 'error');
                  } finally {
                    cargarMapa(eventoSeleccionado.id);
                  }
                }}
              />

                <div className="glass-panel p-5 rounded-3xl flex items-center justify-between border-amber-500/20">
                  <div>
                    <h3 className="text-xs font-bold text-amber-400 uppercase tracking-wider flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-amber-400" />
                      Tiempo de reserva de tus asientos
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Reservados en exclusiva para ti mientras dura la cuenta atrás
                    </p>
                  </div>
                  <span
                    className={`text-2xl font-black font-mono ${
                      tiempoRestante > 0 ? 'text-amber-400 animate-pulse' : 'text-slate-600'
                    }`}
                  >
                    {formatTimer(tiempoRestante)}
                  </span>
                </div>

              {/* Mapa de Asientos Interactivo en Canvas */}
              <div className="glass-panel rounded-3xl p-6 space-y-4">
                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <Compass className="w-4 h-4 text-indigo-400" />
                    Plano del Recinto y Mapa de Asientos
                  </h3>
                  <span className="text-xs text-slate-400">
                    Elige tus localidades en el plano
                  </span>
                </div>

                <SeatMapCanvas
                  mapa={mapaActual}
                  evento={eventoSeleccionado}
                  asientosSeleccionados={asientosSeleccionados}
                  idsVendidos={idsVendidos}
                  idsBloqueados={idsBloqueados}
                  onToggleAsiento={handleToggleAsiento}
                  diaFeriaSeleccionado={diaFeriaActivo}
                  onCambiarDiaFeria={(dia) => setDiaFeriaActivo(dia)}
                  disponibilidadZonas={disponibilidadZonas}
                  ventaAbierta={ventaAbierta}
                />
              </div>

              {/* Barra Flotante de Carrito & Checkout */}
              {asientosSeleccionados.length > 0 && (
                <div className="fixed bottom-4 inset-x-4 md:inset-x-auto md:w-[680px] md:left-1/2 md:-translate-x-1/2 z-40 p-4 rounded-3xl bg-slate-900/95 backdrop-blur-2xl border border-indigo-500/40 shadow-[0_10px_40px_rgba(0,0,0,0.7)] flex flex-col sm:flex-row justify-between items-center gap-4 animate-in slide-in-from-bottom-6">
                  <div className="min-w-0 w-full sm:w-auto">
                    <div className="flex flex-wrap gap-1.5 mb-2 max-h-16 overflow-y-auto">
                      {asientosSeleccionados.map((a) => (
                        <span key={a.id} className="inline-flex items-center gap-1 text-[10px] font-semibold bg-white/5 border border-white/10 rounded-full pl-2 pr-1 py-0.5 text-slate-200">
                          <span className="truncate max-w-[10rem]">{a.numero}</span>
                          <button onClick={() => handleQuitarDelCarrito(a)} className="w-4 h-4 rounded-full hover:bg-rose-500/30 text-slate-400 hover:text-white leading-none cursor-pointer" aria-label={`Quitar ${a.numero}`}>×</button>
                        </span>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-black uppercase tracking-wider text-indigo-400 bg-indigo-500/10 px-2 py-0.5 rounded-full border border-indigo-500/20">
                        {asientosSeleccionados.length} entradas reservadas
                      </span>
                      <span className="text-xs text-amber-400 font-mono font-bold">
                        ⏱️ {formatTimer(tiempoRestante)}
                      </span>
                    </div>
                    <span className="text-sm font-bold text-white block mt-0.5">
                      Entradas: {subtotalBase.toFixed(2)} {eventoSeleccionado.moneda} <span className="text-[10px] font-normal text-slate-400">(+ impuestos y gastos al pagar)</span>
                    </span>
                  </div>

                  <div className="flex items-center gap-3 w-full sm:w-auto">
                    <button
                      onClick={handleVaciarCarrito}
                      className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-bold transition"
                    >
                      Vaciar
                    </button>
                    <button
                      onClick={() => setCheckoutAbierto(true)}
                      className="flex-1 sm:flex-initial px-6 py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs shadow-lg shadow-emerald-500/30 transition flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <ShoppingCart className="w-4 h-4" />
                      <span>{config?.pagos === 'demo' ? 'Continuar (modo prueba)' : 'Ir al pago'}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Acceso del personal: la comprobación real la hace el servidor en cada petición */}
          {((['events', 'studio', 'settlement', 'analytics', 'promoters'].includes(activeTab) && !(usuario && ['SUPER_ADMIN', 'PROMOTOR'].includes(usuario.rol))) ||
            (activeTab === 'scanner' && !(usuario && ['SUPER_ADMIN', 'PROMOTOR', 'VALIDADOR'].includes(usuario.rol)))) && (
            <div className="glass-panel rounded-3xl p-10 text-center space-y-3">
              <ShieldAlert className="w-10 h-10 text-indigo-400 mx-auto" />
              <h3 className="text-lg font-bold text-white">Zona reservada al personal</h3>
              <p className="text-xs text-slate-400">Inicia sesión con tu cuenta de administración, promotor o control de acceso.</p>
              <div className="flex justify-center gap-2">
                <button onClick={() => setLoginAbierto(true)} className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs transition cursor-pointer">Iniciar sesión</button>
                <button onClick={() => setActiveTab('b2c')} className="px-5 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-200 font-bold text-xs transition cursor-pointer">Volver a la cartelera</button>
              </div>
            </div>
          )}

          {/* TAB 2: SEATMAP STUDIO */}
          {activeTab === 'studio' && eventoSeleccionado && mapaActual && (
            <SeatMapStudio
              evento={eventoSeleccionado}
              mapaActual={mapaActual}
              onGuardar={async (nuevoMapa) => {
                try {
                  await guardarConfiguracionMapa(eventoSeleccionado.id, nuevoMapa);
                  await cargarMapa(eventoSeleccionado.id);
                  mostrarMensaje('¡Plano del recinto guardado!');
                } catch (err) {
                  mostrarMensaje(mensajeDeError(err, 'No se pudo guardar el plano.'), 'error');
                }
              }}
              onActualizarEvento={async (cambios) => {
                try {
                  const actualizado = await actualizarEvento(eventoSeleccionado.id, cambios);
                  setEventoSeleccionado(actualizado);
                  setEventos(eventos.map((e) => (e.id === actualizado.id ? actualizado : e)));
                  mostrarMensaje('¡Configuración de tipo de evento y jornadas actualizada!');
                } catch (err) {
                  mostrarMensaje(mensajeDeError(err, 'No se pudo actualizar el evento.'), 'error');
                }
              }}
              onCambiarTab={(tab) => setActiveTab(tab)}
            />
          )}

          {/* TAB 3: ESCÁNER EN PUERTA CON CÁMARA (5S COOLDOWN) */}
          {activeTab === 'scanner' && eventoSeleccionado && usuario && ['SUPER_ADMIN', 'PROMOTOR', 'VALIDADOR'].includes(usuario.rol) && (
            <GateScanner
              evento={eventoSeleccionado}
              tickets={ticketsStaff}
              onValidarTicket={async (codigo) => {
                const res = await validarTicketEnPuerta(codigo, eventoSeleccionado.id);
                try {
                  setTicketsStaff(await obtenerTicketsStaff());
                } catch {
                  /* el aforo se actualizará en la siguiente lectura */
                }
                return res;
              }}
            />
          )}

          {/* TAB 4: LIQUIDACIÓN FINANCIERA D+3 */}
          {activeTab === 'settlement' && eventoSeleccionado && promotorActivo && (
            <FinancialSettlement
              reporte={reporteLiquidacion}
              evento={eventoSeleccionado}
              promotor={promotorActivo}
            />
          )}

          {/* TAB 5: MIS ENTRADAS Y WALLETS */}
          {activeTab === 'tickets' && (
            <div className="space-y-6">
              <div className="glass-panel rounded-3xl p-6 flex justify-between items-center">
                <div>
                  <h2 className="text-xl md:text-2xl font-black text-white">
                    Billetera Digital de Entradas
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    Descarga tus entradas en PDF con QR o envíalas por email y WhatsApp.
                  </p>
                </div>
                <span className="px-3 py-1 rounded-full bg-indigo-500/20 text-indigo-300 text-xs font-bold border border-indigo-500/30">
                  {ticketsComprados.length} Entradas Registradas
                </span>
              </div>

              {ticketsComprados.length === 0 ? (
                <div className="glass-panel rounded-3xl p-12 text-center space-y-3">
                  <TicketIcon className="w-12 h-12 text-slate-600 mx-auto" />
                  <h4 className="text-base font-bold text-slate-300">No tienes entradas aún</h4>
                  <p className="text-xs text-slate-500">
                    Elige tus asientos en el plano y completa la compra. Si ya compraste, abre el enlace del email de confirmación.
                  </p>
                  <button
                    onClick={() => setActiveTab('b2c')}
                    className="px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs transition"
                  >
                    Ir a Cartelera y Comprar
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {ticketsComprados.map((ticket) => (
                    <div
                      key={ticket.id}
                      className="glass-panel rounded-3xl p-5 space-y-3 flex flex-col justify-between"
                    >
                      <div className="flex justify-between items-start">
                        <div>
                          <span className="font-mono text-xs font-extrabold text-indigo-400">
                            {ticket.id}
                          </span>
                          <h4 className="text-base font-bold text-white mt-1">{ticket.evento}</h4>
                          <p className="text-xs text-slate-400">📍 {ticket.lugar}</p>
                          <p className="text-xs text-slate-400">📅 {ticket.fechaEvento}</p>
                        </div>
                        <span
                          className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                            ticket.validado
                              ? 'bg-rose-500/10 text-rose-300 border-rose-500/30'
                              : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                          }`}
                        >
                          {ticket.validado ? 'Ingresada en Puerta' : 'Activa / Válida'}
                        </span>
                      </div>

                      <div className="p-3 rounded-2xl bg-slate-950/70 border border-white/5 flex justify-between items-center text-xs">
                        <div>
                          <span className="text-[10px] uppercase text-slate-400 font-bold block">
                            Asiento
                          </span>
                          <span className="font-bold text-white">{ticket.asientoNumero}</span>
                        </div>
                        <span className="font-mono text-emerald-400 font-black">
                          {ticket.desgloseFinanciero.precioTotal}{' '}
                          {ticket.desgloseFinanciero.moneda}
                        </span>
                      </div>

                      <button
                        onClick={() => setTicketModal(ticket)}
                        className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs transition flex items-center justify-center gap-2"
                      >
                        <TicketIcon className="w-4 h-4" />
                        <span>Ver entrada / Descargar PDF</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB 6: PROMOTORES (MÓDULO 1) */}
          {activeTab === 'promoters' && (
            <PromotersManager
              promotores={promotores}
              onCrearPromotor={async (datos) => {
                try {
                  const nuevo = await crearEmpresario(datos);
                  setPromotores([...promotores, nuevo]);
                  mostrarMensaje('¡Promotor guardado correctamente!');
                } catch (err) {
                  mostrarMensaje(mensajeDeError(err, 'No se pudo guardar el promotor.'), 'error');
                }
              }}
            />
          )}

          {/* TAB 7: EVENTOS Y PULEP (MÓDULO 2) */}
          {activeTab === 'events' && (
            <EventManager
              eventos={eventos}
              promotores={promotores}
              onCrearEvento={async (datos, mapa) => {
                try {
                  const nuevo = await crearEvento(datos);
                  if (mapa) await guardarConfiguracionMapa(nuevo.id, mapa);
                  setEventos([nuevo, ...eventos]);
                  setEventoSeleccionado(nuevo);
                  cargarMapa(nuevo.id);
                  cargarReporte(nuevo.id);
                  mostrarMensaje('¡Evento publicado!');
                } catch (err) {
                  mostrarMensaje(mensajeDeError(err, 'No se pudo crear el evento.'), 'error');
                }
              }}
              onEliminarEvento={async (id) => {
                try {
                  await eliminarEvento(id);
                  setEventos(eventos.filter((e) => e.id !== id));
                  mostrarMensaje('Evento eliminado');
                } catch (err) {
                  mostrarMensaje(mensajeDeError(err, 'No se pudo eliminar el evento.'), 'error');
                }
              }}
              onSeleccionarEvento={(ev) => {
                setEventoSeleccionado(ev);
                cargarMapa(ev.id);
                cargarReporte(ev.id);
                setActiveTab('b2c');
                mostrarMensaje(`Evento activo: ${ev.nombre}`);
              }}
              eventoSeleccionadoId={eventoSeleccionado?.id}
            />
          )}

          {/* TAB 8: ANALÍTICAS RECHARTS & ESTADO PYG (PROFIT & LOSS) */}
          {activeTab === 'analytics' && eventoSeleccionado && (
            <AnalyticsDashboard
              evento={eventoSeleccionado}
              eventos={eventos}
              promotores={promotores}
              tickets={ticketsStaff}
              mapa={mapaActual}
              reportePyG={reportePyG}
              onCambiarEvento={(id) => {
                const ev = eventos.find((e) => e.id === id);
                if (ev) {
                  setEventoSeleccionado(ev);
                  cargarMapa(ev.id);
                  cargarReporte(ev.id);
                  mostrarMensaje(`Analizando evento: ${ev.nombre}`);
                }
              }}
            />
          )}

        </main>
      )}

      {/* Modal de pago */}
      {checkoutAbierto && eventoSeleccionado && (
        <CheckoutModal
          evento={eventoSeleccionado}
          asientos={asientosSeleccionados}
          tiempoRestante={tiempoRestante}
          config={config}
          onCerrar={() => setCheckoutAbierto(false)}
          onPagar={handlePagar}
        />
      )}

      {/* Acceso del personal */}
      {loginAbierto && <LoginModal onLogin={handleLoginExitoso} onCerrar={() => setLoginAbierto(false)} />}

      {/* Entrada digital con QR */}
      {ticketModal && (
        <TicketPassModal ticket={ticketModal} onCerrar={() => setTicketModal(null)} />
      )}

      {/* Modal del Centro de Notificaciones Push API */}
      {modalNotificacionesAbierto && (
        <NotificationCenterModal
          onCerrar={() => setModalNotificacionesAbierto(false)}
          eventos={eventos}
          eventoSeleccionado={eventoSeleccionado}
          rolUsuario={usuario?.rol}
          onVerEntradas={() => {
            setModalNotificacionesAbierto(false);
            setActiveTab('tickets');
          }}
        />
      )}
    </div>
  );
}
