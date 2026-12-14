import React, { useState, useEffect, useMemo } from 'react';
import {
  Calendar, MapPin, Ticket, ArrowLeft, ShoppingBag, Clock, Sparkles
} from 'lucide-react';
import { EventRecord, EventZoneConfig, MapSeatNode, VenueMapData } from '../types';
import { SeatMapCanvas } from './SeatMapCanvas';
import { CartSelectionItem, CheckoutModal } from './CheckoutModal';

export const PublicStorefront: React.FC = () => {
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [filterTab, setFilterTab] = useState<'UPCOMING' | 'PAST'>('UPCOMING');
  const [loading, setLoading] = useState(true);

  // Detalle de evento seleccionado para compra
  const [activeEvent, setActiveEvent] = useState<EventRecord | null>(null);
  const [zones, setZones] = useState<EventZoneConfig[]>([]);
  const [seats, setSeats] = useState<MapSeatNode[]>([]);
  const [mapData, setMapData] = useState<VenueMapData>({
    canvasWidth: 1200,
    canvasHeight: 800,
    backgroundOpacity: 0.45,
    shapes: [],
    seats: []
  });

  // Estado de carrito y bloqueo en tiempo real
  const [sessionId] = useState<string>(() => {
    const existing = sessionStorage.getItem('bt_buyer_session');
    if (existing) return existing;
    const created = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    sessionStorage.setItem('bt_buyer_session', created);
    return created;
  });

  const [selectedSeatIds, setSelectedSeatIds] = useState<string[]>([]);
  const [generalQuantities, setGeneralQuantities] = useState<Record<string, number>>({});
  const [lockExpiresAt, setLockExpiresAt] = useState<string | null>(null);
  const [lockError, setLockError] = useState<string>('');
  const [showCheckout, setShowCheckout] = useState(false);

  const loadCatalog = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/public/events');
      const data = await res.json();
      setEvents(Array.isArray(data) ? data : []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCatalog();
  }, []);

  const openEventDetail = async (slugOrId: string) => {
    const res = await fetch(`/api/public/events/${slugOrId}`);
    if (!res.ok) return;
    const data = await res.json();
    setActiveEvent(data.event);
    setZones(data.zones || []);
    setSeats(data.seats || []);

    let parsedCanvas: VenueMapData = {
      canvasWidth: 1200,
      canvasHeight: 800,
      backgroundOpacity: 0.45,
      shapes: [],
      seats: []
    };
    try {
      if (data.event.map_canvas_json) {
        parsedCanvas = JSON.parse(data.event.map_canvas_json);
      }
    } catch {
      // Mantiene canvas por defecto
    }
    setMapData(parsedCanvas);
    setSelectedSeatIds([]);
    setGeneralQuantities({});
    setLockExpiresAt(null);
    setLockError('');
  };

  // Sincronización periódica cada 10s para ver en tiempo real asientos ocupados por otros usuarios
  useEffect(() => {
    if (!activeEvent || activeEvent.status === 'PAST') return;
    const interval = setInterval(async () => {
      const res = await fetch(`/api/public/events/${activeEvent.id}`);
      if (res.ok) {
        const data = await res.json();
        setSeats(data.seats || []);
        setZones(data.zones || []);
      }
    }, 10000);
    return () => clearInterval(interval);
  }, [activeEvent]);

  // Ejecutar bloqueo atómico en el servidor cada vez que cambia la selección
  const syncLockWithServer = async (nextSeatIds: string[], nextGa: Record<string, number>) => {
    if (!activeEvent) return;
    setLockError('');

    const generalItems = Object.entries(nextGa)
      .filter(([, qty]) => qty > 0)
      .map(([zoneId, quantity]) => ({ zoneId, quantity }));

    if (nextSeatIds.length === 0 && generalItems.length === 0) {
      setLockExpiresAt(null);
      return;
    }

    const res = await fetch(`/api/public/events/${activeEvent.id}/lock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId,
        seatIds: nextSeatIds,
        generalItems
      })
    });

    const data = await res.json();
    if (!res.ok) {
      setLockError(data.error || 'Localidad ocupada por otro comprador');
      // Refrescar mapa inmediatamente
      const refresh = await fetch(`/api/public/events/${activeEvent.id}`);
      if (refresh.ok) {
        const refData = await refresh.json();
        setSeats(refData.seats || []);
      }
      return;
    }

    setLockExpiresAt(data.expiresAt);
  };

  const handleToggleSeat = (seat: MapSeatNode, tableGroupSeats?: MapSeatNode[]) => {
    const targetIds = tableGroupSeats ? tableGroupSeats.map((s) => s.id) : [seat.id];
    const allSelected = targetIds.every((id) => selectedSeatIds.includes(id));

    const nextSeatIds = allSelected
      ? selectedSeatIds.filter((id) => !targetIds.includes(id))
      : Array.from(new Set([...selectedSeatIds, ...targetIds]));

    setSelectedSeatIds(nextSeatIds);
    syncLockWithServer(nextSeatIds, generalQuantities);
  };

  const handleChangeGeneralQty = (zoneId: string, qty: number) => {
    const nextGa = { ...generalQuantities, [zoneId]: qty };
    setGeneralQuantities(nextGa);
    syncLockWithServer(selectedSeatIds, nextGa);
  };

  // Construir ítems del carrito con desglose de precios
  const cartItems: CartSelectionItem[] = useMemo(() => {
    const list: CartSelectionItem[] = [];

    for (const sId of selectedSeatIds) {
      const seat = seats.find((s) => s.id === sId);
      const zone = zones.find((z) => z.id === seat?.zone_id);
      if (!seat || !zone) continue;

      const base = Number(zone.base_price);
      const fee = Number((base * (zone.service_fee_percent / 100) + zone.service_fee_fixed).toFixed(2));
      const tax = Number(((base + fee) * (zone.tax_percent / 100)).toFixed(2));

      list.push({
        key: seat.id,
        zoneId: zone.id,
        zoneName: zone.name,
        seatId: seat.id,
        label: `${zone.name} · ${seat.row_label ? `Fila ${seat.row_label} · ` : ''}${seat.seat_label}`,
        basePrice: base,
        feeAmount: fee,
        taxAmount: tax,
        finalPrice: Number(zone.final_public_price)
      });
    }

    for (const [zoneId, qty] of Object.entries(generalQuantities)) {
      if (qty <= 0) continue;
      const zone = zones.find((z) => z.id === zoneId);
      if (!zone) continue;

      const base = Number(zone.base_price);
      const fee = Number((base * (zone.service_fee_percent / 100) + zone.service_fee_fixed).toFixed(2));
      const tax = Number(((base + fee) * (zone.tax_percent / 100)).toFixed(2));

      for (let i = 0; i < qty; i++) {
        list.push({
          key: `ga_${zoneId}_${i}`,
          zoneId: zone.id,
          zoneName: zone.name,
          label: `${zone.name} · Admisión General #${i + 1}`,
          basePrice: base,
          feeAmount: fee,
          taxAmount: tax,
          finalPrice: Number(zone.final_public_price)
        });
      }
    }

    return list;
  }, [selectedSeatIds, generalQuantities, seats, zones]);

  const totalCartAmount = cartItems.reduce((acc, i) => acc + i.finalPrice, 0);
  const filteredEvents = events.filter((ev) =>
    filterTab === 'PAST' ? ev.status === 'PAST' : ev.status !== 'PAST'
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* NAVBAR EXCLUSIVO DE VENTA AL PÚBLICO (CERO ENLACES ADMIN) */}
      <header className="bg-slate-950 text-white sticky top-0 z-40 border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setActiveEvent(null)}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="w-9 h-9 rounded-xl bg-emerald-500 text-slate-950 flex items-center justify-center font-black">
              <Ticket className="w-5 h-5" />
            </div>
            <div>
              <span className="font-extrabold tracking-tight text-lg block leading-none">
                BIOTICKETS <span className="text-emerald-400">EUROPA</span>
              </span>
              <span className="text-[10px] text-slate-400 tracking-widest uppercase">
                Taquilla Oficial · Europa & Internacional
              </span>
            </div>
          </button>

          {!activeEvent && (
            <div className="flex items-center gap-2 bg-slate-900 p-1 rounded-xl border border-slate-800 text-xs">
              <button
                type="button"
                onClick={() => setFilterTab('UPCOMING')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition ${
                  filterTab === 'UPCOMING' ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                Eventos Disponibles
              </button>
              <button
                type="button"
                onClick={() => setFilterTab('PAST')}
                className={`px-3 py-1.5 rounded-lg font-semibold transition ${
                  filterTab === 'PAST' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                Eventos Pasados
              </button>
            </div>
          )}
        </div>
      </header>

      {/* VISTA 1: DETALLE DEL EVENTO Y SELECCIÓN DE ASIENTOS */}
      {activeEvent ? (
        <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6 pb-28">
          <button
            type="button"
            onClick={() => setActiveEvent(null)}
            className="inline-flex items-center gap-2 text-xs font-bold text-slate-600 hover:text-slate-950 bg-white px-3.5 py-2 rounded-xl border border-slate-200 shadow-sm"
          >
            <ArrowLeft className="w-4 h-4" /> Volver a todos los eventos
          </button>

          {/* Cabecera del Evento */}
          <div className="bg-slate-900 text-white rounded-3xl p-6 md:p-8 flex flex-col md:flex-row gap-6 items-center justify-between shadow-xl">
            <div className="space-y-2 max-w-2xl">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider bg-emerald-500/20 text-emerald-300 px-3 py-1 rounded-full">
                <Sparkles className="w-3.5 h-3.5" /> {activeEvent.category} · {activeEvent.country}
              </span>
              <h1 className="text-2xl md:text-4xl font-black tracking-tight">{activeEvent.title}</h1>
              {activeEvent.subtitle && <p className="text-slate-300 text-sm">{activeEvent.subtitle}</p>}
              <div className="flex flex-wrap gap-4 pt-2 text-xs text-slate-300">
                <span className="flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-emerald-400" /> {activeEvent.event_date}
                </span>
                <span className="flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-emerald-400" /> {activeEvent.venue_name} · {activeEvent.city}
                </span>
              </div>
            </div>

            {activeEvent.banner_url && (
              <img
                src={activeEvent.banner_url}
                alt={activeEvent.title}
                className="w-full md:w-64 h-40 object-cover rounded-2xl border border-slate-700"
              />
            )}
          </div>

          {lockError && (
            <div className="bg-amber-50 border border-amber-300 text-amber-900 px-4 py-3 rounded-2xl text-xs font-semibold">
              {lockError}
            </div>
          )}

          {activeEvent.status === 'PAST' ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2">
              <p className="text-lg font-bold text-slate-800">Este evento ya se ha celebrado</p>
              <p className="text-xs text-slate-500">Consulta la pestaña "Eventos Disponibles" para próximas fechas.</p>
            </div>
          ) : (
            <SeatMapCanvas
              currency={activeEvent.currency}
              zones={zones}
              seats={seats}
              mapData={mapData}
              selectedSeatIds={selectedSeatIds}
              generalQuantities={generalQuantities}
              onToggleSeat={handleToggleSeat}
              onChangeGeneralQty={handleChangeGeneralQty}
            />
          )}

          {/* BARRA FLOTANTE DE COMPRA */}
          {cartItems.length > 0 && activeEvent.status !== 'PAST' && (
            <div className="fixed bottom-0 inset-x-0 bg-slate-950/95 backdrop-blur border-t border-slate-800 text-white p-4 z-40">
              <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center">
                    <ShoppingBag className="w-5 h-5" />
                  </div>
                  <div>
                    <p className="text-sm font-bold">
                      {cartItems.length} {cartItems.length === 1 ? 'localidad seleccionada' : 'localidades seleccionadas'}
                    </p>
                    <p className="text-xs text-slate-400">
                      Total Todo Incluido:{' '}
                      <strong className="text-emerald-400 text-sm">
                        {activeEvent.currency === 'EUR' ? '€' : 'COP $'} {totalCartAmount.toLocaleString()}
                      </strong>
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowCheckout(true)}
                  className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold px-6 py-3 rounded-xl text-sm shadow-lg transition"
                >
                  Continuar al Pago Seguro
                </button>
              </div>
            </div>
          )}

          {showCheckout && lockExpiresAt && (
            <CheckoutModal
              event={activeEvent}
              items={cartItems}
              sessionId={sessionId}
              lockExpiresAt={lockExpiresAt}
              onClose={() => setShowCheckout(false)}
              onOrderCompleted={() => {
                setSelectedSeatIds([]);
                setGeneralQuantities({});
                openEventDetail(activeEvent.id);
              }}
            />
          )}
        </main>
      ) : (
        /* VISTA 2: CARTELERA PÚBLICA DE EVENTOS */
        <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-8">
          <div className="bg-gradient-to-r from-slate-950 via-slate-900 to-emerald-950 text-white rounded-3xl p-8 md:p-10 shadow-xl">
            <h1 className="text-3xl md:text-4xl font-black tracking-tight mb-2">
              Entradas Oficiales con Selección Exacta en Plano
            </h1>
            <p className="text-slate-300 text-sm max-w-2xl">
              Compra nacional e internacionalmente con precios finales transparentes, entrega inmediata en Email,
              WhatsApp y Apple/Google Wallet.
            </p>
          </div>

          {loading ? (
            <div className="text-center py-16 text-slate-500 text-sm">Cargando cartelera oficial...</div>
          ) : filteredEvents.length === 0 ? (
            <div className="bg-white rounded-3xl border border-slate-200 p-12 text-center space-y-2">
              <p className="font-bold text-slate-800">No hay eventos en esta categoría todavía.</p>
              <p className="text-xs text-slate-500">Vuelve pronto para descubrir nuevos conciertos y espectáculos.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredEvents.map((ev) => {
                const symbol = ev.currency === 'EUR' ? '€' : 'COP $';
                return (
                  <div
                    key={ev.id}
                    className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm hover:shadow-xl transition flex flex-col justify-between"
                  >
                    <div>
                      <div className="h-48 bg-slate-900 relative overflow-hidden">
                        {ev.banner_url ? (
                          <img src={ev.banner_url} alt={ev.title} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-slate-600 font-black text-xl">
                            {ev.category.toUpperCase()}
                          </div>
                        )}
                        <span className="absolute top-3 left-3 bg-slate-950/80 backdrop-blur text-white text-[11px] font-bold px-3 py-1 rounded-full">
                          {ev.city} · {ev.country}
                        </span>
                      </div>

                      <div className="p-5 space-y-2">
                        <p className="text-xs font-bold text-emerald-600 uppercase">{ev.category}</p>
                        <h2 className="font-extrabold text-lg text-slate-900 leading-snug">{ev.title}</h2>
                        <p className="text-xs text-slate-500 flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5" /> {ev.event_date}
                        </p>
                        <p className="text-xs text-slate-500 flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5" /> {ev.venue_name}
                        </p>
                      </div>
                    </div>

                    <div className="px-5 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between">
                      <div>
                        <span className="text-[10px] text-slate-400 block uppercase">Desde (IVA incl.)</span>
                        <span className="font-black text-base text-slate-900">
                          {ev.min_price ? `${symbol} ${Number(ev.min_price).toLocaleString()}` : 'Consultar'}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => openEventDetail(ev.slug || ev.id)}
                        className={`px-4 py-2.5 rounded-xl text-xs font-bold transition ${
                          ev.status === 'PAST'
                            ? 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                            : 'bg-slate-950 text-white hover:bg-emerald-600'
                        }`}
                      >
                        {ev.status === 'PAST' ? 'Ver Resumen' : 'Elegir Localidades'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </main>
      )}
    </div>
  );
};
