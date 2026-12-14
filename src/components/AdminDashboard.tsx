import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard, PlusCircle, BarChart3, Users, BadgeCheck, LogOut,
  Save, Calendar, MapPin, CreditCard, Clock, CheckCircle2
} from 'lucide-react';
import {
  AuthUser,
  EventRecord,
  EventZoneConfig,
  VenueMapData,
  VenueTemplateSummary
} from '../types';
import { SeatMapStudio } from './SeatMapStudio';
import { StaffAccreditationsManager } from './StaffAccreditationsManager';

interface AdminDashboardProps {
  token: string;
  user: AuthUser;
  onLogout: () => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ token, user, onLogout }) => {
  const [activeTab, setActiveTab] = useState<'EVENTS' | 'EDITOR' | 'REPORTS' | 'STAFF' | 'OPERATORS'>('EVENTS');
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [templates, setTemplates] = useState<VenueTemplateSummary[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>('');

  // Estado del formulario de creación / edición de evento
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [category, setCategory] = useState('Concierto');
  const [venueName, setVenueName] = useState('');
  const [city, setCity] = useState('Madrid');
  const [country, setCountry] = useState('España');
  const [currency, setCurrency] = useState<'EUR' | 'COP'>('EUR');
  const [enabledGateways, setEnabledGateways] = useState<string[]>(['STRIPE_CARD', 'STRIPE_BIZUM']);
  const [eventDate, setEventDate] = useState('2026-12-30 21:00');
  const [bannerUrl, setBannerUrl] = useState('');
  const [status, setStatus] = useState<'DRAFT' | 'PUBLISHED' | 'SOLD_OUT' | 'PAST'>('PUBLISHED');
  const [reservationTimeout, setReservationTimeout] = useState<number>(15);
  const [sourceTemplateId, setSourceTemplateId] = useState<string | null>(null);

  const [zones, setZones] = useState<EventZoneConfig[]>([]);
  const [mapData, setMapData] = useState<VenueMapData>({
    canvasWidth: 1200,
    canvasHeight: 800,
    backgroundOpacity: 0.45,
    shapes: [],
    seats: []
  });
  const [savingEvent, setSavingEvent] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');

  // Reportes contables
  const [financialReport, setFinancialReport] = useState<any>(null);

  // Operarios y Usuarios
  const [usersList, setUsersList] = useState<any[]>([]);
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPass, setNewUserPass] = useState('');
  const [newUserRole, setNewUserRole] = useState('GATE_OPERATOR');
  const [newUserGate, setNewUserGate] = useState('Puerta Principal');

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`
  };

  const loadAll = async () => {
    const [evRes, tplRes] = await Promise.all([
      fetch('/api/admin/events', { headers: authHeaders }),
      fetch('/api/admin/templates', { headers: authHeaders })
    ]);
    if (evRes.ok) {
      const evData = await evRes.json();
      setEvents(evData);
      if (evData.length > 0 && !selectedEventId) {
        setSelectedEventId(evData[0].id);
      }
    }
    if (tplRes.ok) {
      setTemplates(await tplRes.json());
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  // Cargar reporte contable al cambiar evento seleccionado
  useEffect(() => {
    if (activeTab === 'REPORTS' && selectedEventId) {
      fetch(`/api/admin/events/${selectedEventId}/financial-report`, { headers: authHeaders })
        .then((r) => r.json())
        .then(setFinancialReport);
    }
    if (activeTab === 'OPERATORS' && user.role === 'SUPERADMIN') {
      fetch('/api/admin/users', { headers: authHeaders })
        .then((r) => r.json())
        .then(setUsersList);
    }
  }, [activeTab, selectedEventId]);

  const startNewEvent = () => {
    setEditingId(null);
    setTitle('');
    setSubtitle('');
    setCategory('Concierto');
    setVenueName('');
    setCity('Madrid');
    setCountry('España');
    setCurrency('EUR');
    setEnabledGateways(['STRIPE_CARD', 'STRIPE_BIZUM']);
    setEventDate('2026-12-30 21:00');
    setBannerUrl('');
    setStatus('PUBLISHED');
    setReservationTimeout(15);
    setSourceTemplateId(null);
    setZones([]);
    setMapData({
      canvasWidth: 1200,
      canvasHeight: 800,
      backgroundOpacity: 0.45,
      shapes: [],
      seats: []
    });
    setSaveMessage('');
    setActiveTab('EDITOR');
  };

  const editExistingEvent = async (evId: string) => {
    const res = await fetch(`/api/admin/events/${evId}`, { headers: authHeaders });
    if (!res.ok) return;
    const data = await res.json();
    const ev = data.event;

    setEditingId(ev.id);
    setTitle(ev.title);
    setSubtitle(ev.subtitle || '');
    setCategory(ev.category);
    setVenueName(ev.venue_name);
    setCity(ev.city);
    setCountry(ev.country);
    setCurrency(ev.currency);
    try {
      setEnabledGateways(JSON.parse(ev.enabled_gateways_json || '[]'));
    } catch {
      setEnabledGateways(['STRIPE_CARD']);
    }
    setEventDate(ev.event_date);
    setBannerUrl(ev.banner_url || '');
    setStatus(ev.status);
    setReservationTimeout(ev.reservation_timeout_minutes || 15);
    setSourceTemplateId(ev.source_template_id || null);

    setZones(
      (data.zones || []).map((z: any) => ({
        ...z,
        sell_whole_table: Boolean(z.sell_whole_table)
      }))
    );

    let parsedCanvas: VenueMapData = {
      canvasWidth: 1200,
      canvasHeight: 800,
      backgroundOpacity: 0.45,
      shapes: [],
      seats: []
    };
    try {
      if (ev.map_canvas_json) parsedCanvas = JSON.parse(ev.map_canvas_json);
    } catch {
      // Mantiene por defecto
    }
    setMapData({ ...parsedCanvas, seats: data.seats || parsedCanvas.seats || [] });
    setSaveMessage('');
    setActiveTab('EDITOR');
  };

  // Clonación independiente desde la Biblioteca de Mapas
  const handleLoadTemplate = async (templateId: string) => {
    const res = await fetch(`/api/admin/templates/${templateId}`, { headers: authHeaders });
    if (!res.ok) return;
    const tpl = await res.json();
    const rawMap = JSON.parse(tpl.map_json || '{}');

    // Re-generar IDs únicos para garantizar clonación 100% independiente
    const cloneSuffix = Date.now().toString().slice(-5);
    const clonedSeats = (rawMap.seats || []).map((s: any, idx: number) => ({
      ...s,
      id: `seat_${cloneSuffix}_${idx}`,
      status: 'AVAILABLE',
      locked_by_session: null,
      locked_until: null
    }));

    setSourceTemplateId(templateId);
    setMapData({
      canvasWidth: tpl.canvas_width || 1200,
      canvasHeight: tpl.canvas_height || 800,
      backgroundImage: tpl.background_image || null,
      backgroundOpacity: rawMap.backgroundOpacity ?? 0.45,
      shapes: rawMap.shapes || [],
      seats: clonedSeats
    });
  };

  const handleSaveToLibrary = async (
    meta: { name: string; city: string; country: string },
    currentMap: VenueMapData,
    totalCapacity: number
  ) => {
    await fetch('/api/admin/templates', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        name: meta.name,
        city: meta.city,
        country: meta.country,
        total_capacity: totalCapacity,
        background_image: currentMap.backgroundImage || null,
        canvas_width: currentMap.canvasWidth,
        canvas_height: currentMap.canvasHeight,
        map_json: {
          backgroundOpacity: currentMap.backgroundOpacity,
          shapes: currentMap.shapes,
          seats: currentMap.seats.map((s) => ({ ...s, status: 'AVAILABLE' }))
        }
      })
    });
    const tplRes = await fetch('/api/admin/templates', { headers: authHeaders });
    if (tplRes.ok) setTemplates(await tplRes.json());
  };

  const toggleGateway = (gw: string) => {
    setEnabledGateways((prev) =>
      prev.includes(gw) ? (prev.length > 1 ? prev.filter((item) => item !== gw) : prev) : [...prev, gw]
    );
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingEvent(true);
    setSaveMessage('');
    try {
      const res = await fetch('/api/admin/events', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          id: editingId,
          title,
          subtitle,
          category,
          venue_name: venueName,
          city,
          country,
          currency,
          enabled_gateways: enabledGateways,
          event_date: eventDate,
          banner_url: bannerUrl,
          status,
          reservation_timeout_minutes: reservationTimeout,
          source_template_id: sourceTemplateId,
          map_canvas_json: mapData,
          zones,
          seats: mapData.seats
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Error guardando evento');
      setEditingId(data.id);
      setSelectedEventId(data.id);
      setSaveMessage('Evento, localidades, precios finales y mapa guardados correctamente.');
      await loadAll();
    } catch (err: any) {
      setSaveMessage(`Error: ${err.message}`);
    } finally {
      setSavingEvent(false);
    }
  };

  const handleCreateOperator = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        full_name: newUserName,
        email: newUserEmail,
        password: newUserPass,
        role: newUserRole,
        assigned_gate: newUserGate
      })
    });
    if (res.ok) {
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPass('');
      const updated = await fetch('/api/admin/users', { headers: authHeaders });
      if (updated.ok) setUsersList(await updated.json());
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col">
      {/* BARRA SUPERIOR ADMIN */}
      <header className="bg-slate-900 border-b border-slate-800 px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-500 text-slate-950 flex items-center justify-center font-black">
            BT
          </div>
          <div>
            <span className="font-black text-base block leading-none">
              BIOTICKETS <span className="text-emerald-400">ADMIN STUDIO</span>
            </span>
            <span className="text-[11px] text-slate-400">
              {user.full_name} ({user.role})
            </span>
          </div>
        </div>

        <nav className="flex flex-wrap items-center gap-2 text-xs font-bold">
          <button
            type="button"
            onClick={() => setActiveTab('EVENTS')}
            className={`px-3.5 py-2 rounded-xl flex items-center gap-1.5 ${
              activeTab === 'EVENTS' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300'
            }`}
          >
            <LayoutDashboard className="w-4 h-4" /> Eventos
          </button>
          <button
            type="button"
            onClick={startNewEvent}
            className={`px-3.5 py-2 rounded-xl flex items-center gap-1.5 ${
              activeTab === 'EDITOR' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300'
            }`}
          >
            <PlusCircle className="w-4 h-4" /> Crear / Editar Evento
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('REPORTS')}
            className={`px-3.5 py-2 rounded-xl flex items-center gap-1.5 ${
              activeTab === 'REPORTS' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300'
            }`}
          >
            <BarChart3 className="w-4 h-4" /> Reportes Contables
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('STAFF')}
            className={`px-3.5 py-2 rounded-xl flex items-center gap-1.5 ${
              activeTab === 'STAFF' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300'
            }`}
          >
            <BadgeCheck className="w-4 h-4" /> Staff y Escarapelas
          </button>
          {user.role === 'SUPERADMIN' && (
            <button
              type="button"
              onClick={() => setActiveTab('OPERATORS')}
              className={`px-3.5 py-2 rounded-xl flex items-center gap-1.5 ${
                activeTab === 'OPERATORS' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300'
              }`}
            >
              <Users className="w-4 h-4" /> Operarios Puerta
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="px-3 py-2 rounded-xl bg-rose-600/20 text-rose-400 hover:bg-rose-600/30 flex items-center gap-1"
          >
            <LogOut className="w-4 h-4" /> Salir
          </button>
        </nav>
      </header>

      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 flex-1">
        {/* TAB 1: LISTA DE EVENTOS */}
        {activeTab === 'EVENTS' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-black">Eventos Configurados ({events.length})</h2>
              <button
                type="button"
                onClick={startNewEvent}
                className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold px-4 py-2 rounded-xl text-xs"
              >
                + Nuevo Evento
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {events.map((ev) => (
                <div key={ev.id} className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="bg-emerald-500/20 text-emerald-300 px-2.5 py-0.5 rounded-full font-bold">
                        {ev.status}
                      </span>
                      <span className="text-slate-400 font-mono">{ev.currency}</span>
                    </div>
                    <h3 className="font-bold text-base text-white">{ev.title}</h3>
                    <p className="text-xs text-slate-400 flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5" /> {ev.event_date}
                    </p>
                    <p className="text-xs text-slate-400 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5" /> {ev.venue_name} ({ev.city}, {ev.country})
                    </p>
                  </div>

                  <div className="border-t border-slate-800 pt-3 flex items-center justify-between text-xs">
                    <div>
                      <span className="text-slate-400 block">Vendidas / Aforo</span>
                      <strong className="text-white">
                        {ev.tickets_sold || 0} / {ev.total_capacity || 0}
                      </strong>
                    </div>
                    <button
                      type="button"
                      onClick={() => editExistingEvent(ev.id)}
                      className="bg-indigo-600 hover:bg-indigo-500 px-3.5 py-2 rounded-xl font-bold"
                    >
                      Editar Evento y Mapa
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 2: CREADOR / EDITOR DE EVENTOS + MAPA DE ASIENTOS */}
        {activeTab === 'EDITOR' && (
          <form onSubmit={handleSaveEvent} className="space-y-6">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-black">
                  {editingId ? 'Editar Evento y Configuración' : 'Crear Nuevo Evento'}
                </h2>
                <button
                  type="submit"
                  disabled={savingEvent}
                  className="bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black px-5 py-2.5 rounded-xl text-xs flex items-center gap-2"
                >
                  <Save className="w-4 h-4" />
                  {savingEvent ? 'Guardando...' : 'Guardar y Publicar Evento'}
                </button>
              </div>

              {saveMessage && (
                <div className="bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 px-4 py-3 rounded-xl text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{saveMessage}</span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="text-slate-400 block mb-1">Título del Evento *</label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Recinto / Teatro / Estadio *</label>
                  <input
                    type="text"
                    required
                    value={venueName}
                    onChange={(e) => setVenueName(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="text-slate-400 block mb-1">Fecha y Hora *</label>
                  <input
                    type="text"
                    required
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
                  />
                </div>

                <div>
                  <label className="text-slate-400 block mb-1">País y Moneda del Evento *</label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
                    />
                    <select
                      value={currency}
                      onChange={(e) => {
                        const nextCurr = e.target.value as 'EUR' | 'COP';
                        setCurrency(nextCurr);
                        setEnabledGateways(nextCurr === 'COP' ? ['WOMPI'] : ['STRIPE_CARD', 'STRIPE_BIZUM']);
                      }}
                      className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
                    >
                      <option value="EUR">EUR (€ Europa)</option>
                      <option value="COP">COP ($ Colombia)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-slate-400 block mb-1">Ciudad y Estado</label>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
                    />
                    <select
                      value={status}
                      onChange={(e) => setStatus(e.target.value as any)}
                      className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
                    >
                      <option value="PUBLISHED">Publicado (En Venta)</option>
                      <option value="DRAFT">Borrador (Oculto)</option>
                      <option value="SOLD_OUT">Agotado</option>
                      <option value="PAST">Evento Pasado</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="text-slate-400 block mb-1 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-amber-400" /> Tiempo Bloqueo Carrito (Minutos)
                  </label>
                  <input
                    type="number"
                    min="3"
                    max="60"
                    value={reservationTimeout}
                    onChange={(e) => setReservationTimeout(Number(e.target.value))}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white font-bold"
                  />
                </div>
              </div>

              {/* Configuración de Pasarelas Habilitadas para este Evento */}
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5 text-xs flex flex-wrap items-center gap-4">
                <span className="font-bold text-slate-300 flex items-center gap-1.5">
                  <CreditCard className="w-4 h-4 text-emerald-400" /> Pasarelas Activas en Checkout:
                </span>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enabledGateways.includes('STRIPE_CARD')}
                    onChange={() => toggleGateway('STRIPE_CARD')}
                  />
                  Stripe Tarjeta (EUR)
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enabledGateways.includes('STRIPE_BIZUM')}
                    onChange={() => toggleGateway('STRIPE_BIZUM')}
                  />
                  Bizum (EUR)
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enabledGateways.includes('WOMPI')}
                    onChange={() => toggleGateway('WOMPI')}
                  />
                  Wompi Colombia (COP)
                </label>
              </div>
            </div>

            {/* ESTUDIO DE MAPAS DE ASIENTOS Y CALCULADORA DE PRECIOS */}
            <SeatMapStudio
              currency={currency}
              initialZones={zones}
              initialMap={mapData}
              templates={templates}
              onLoadTemplate={handleLoadTemplate}
              onSaveToLibrary={handleSaveToLibrary}
              onChange={(nextZones, nextMap) => {
                setZones(nextZones);
                setMapData(nextMap);
              }}
            />
          </form>
        )}

        {/* TAB 3: REPORTES CONTABLES DESGLOSADOS */}
        {activeTab === 'REPORTS' && (
          <div className="space-y-6">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
              <h2 className="text-lg font-black">Liquidación Contable y Desglose Fiscal</h2>
              <select
                value={selectedEventId}
                onChange={(e) => setSelectedEventId(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-4 py-2 text-xs font-bold"
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title} ({ev.currency})
                  </option>
                ))}
              </select>
            </div>

            {financialReport && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-slate-900 border border-slate-800 p-5 rounded-2xl">
                    <span className="text-xs text-slate-400">Neto Organizador (Base)</span>
                    <p className="text-2xl font-black text-white mt-1">
                      {Number(financialReport.totals?.net_promoter || 0).toLocaleString()}
                    </p>
                  </div>
                  <div className="bg-slate-900 border border-slate-800 p-5 rounded-2xl">
                    <span className="text-xs text-slate-400">Gastos de Gestión (Comisiones)</span>
                    <p className="text-2xl font-black text-indigo-400 mt-1">
                      {Number(financialReport.totals?.ticketing_fees || 0).toLocaleString()}
                    </p>
                  </div>
                  <div className="bg-slate-900 border border-slate-800 p-5 rounded-2xl">
                    <span className="text-xs text-slate-400">IVA / Impuestos Recaudados</span>
                    <p className="text-2xl font-black text-amber-400 mt-1">
                      {Number(financialReport.totals?.taxes_collected || 0).toLocaleString()}
                    </p>
                  </div>
                  <div className="bg-slate-900 border border-emerald-500/40 p-5 rounded-2xl">
                    <span className="text-xs text-emerald-400 font-bold">Total Bruto Facturado</span>
                    <p className="text-2xl font-black text-emerald-400 mt-1">
                      {Number(financialReport.totals?.gross_total || 0).toLocaleString()}
                    </p>
                  </div>
                </div>

                <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 overflow-x-auto">
                  <h3 className="font-bold text-sm mb-3">Desglose por Localidad</h3>
                  <table className="w-full text-left text-xs">
                    <thead className="text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="py-2">Localidad</th>
                        <th className="py-2">PVP Final</th>
                        <th className="py-2">Vendidas</th>
                        <th className="py-2">Neto Base</th>
                        <th className="py-2">Comisiones</th>
                        <th className="py-2">IVA</th>
                        <th className="py-2">Total Bruto</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {(financialReport.byZone || []).map((row: any, i: number) => (
                        <tr key={i}>
                          <td className="py-2.5 font-bold">{row.zone_name}</td>
                          <td className="py-2.5">{Number(row.final_public_price).toLocaleString()}</td>
                          <td className="py-2.5">{row.sold_tickets}</td>
                          <td className="py-2.5">{Number(row.net_amount).toLocaleString()}</td>
                          <td className="py-2.5 text-indigo-400">{Number(row.fee_amount).toLocaleString()}</td>
                          <td className="py-2.5 text-amber-400">{Number(row.tax_amount).toLocaleString()}</td>
                          <td className="py-2.5 font-bold text-emerald-400">{Number(row.gross_amount).toLocaleString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 4: GESTIÓN DE STAFF, MÚSICOS, MESEROS Y ESCARAPELAS */}
        {activeTab === 'STAFF' && (
          <div className="space-y-4">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex items-center justify-between">
              <span className="text-xs font-bold text-slate-300">Selecciona el evento a acreditar:</span>
              <select
                value={selectedEventId}
                onChange={(e) => setSelectedEventId(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-4 py-2 text-xs font-bold"
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>
                    {ev.title}
                  </option>
                ))}
              </select>
            </div>

            {selectedEventId && (
              <StaffAccreditationsManager
                token={token}
                eventId={selectedEventId}
                eventTitle={events.find((e) => e.id === selectedEventId)?.title || ''}
              />
            )}
          </div>
        )}

        {/* TAB 5: CREACIÓN DE OPERARIOS DE CONTROL DE ACCESO */}
        {activeTab === 'OPERATORS' && user.role === 'SUPERADMIN' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form onSubmit={handleCreateOperator} className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-4 text-xs">
              <h3 className="font-bold text-base">Crear Usuario Operario / Taquilla</h3>
              <input
                type="text"
                required
                placeholder="Nombre completo"
                value={newUserName}
                onChange={(e) => setNewUserName(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2"
              />
              <input
                type="email"
                required
                placeholder="Correo de acceso"
                value={newUserEmail}
                onChange={(e) => setNewUserEmail(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2"
              />
              <input
                type="password"
                required
                placeholder="Contraseña"
                value={newUserPass}
                onChange={(e) => setNewUserPass(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2"
              />
              <select
                value={newUserRole}
                onChange={(e) => setNewUserRole(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2"
              >
                <option value="GATE_OPERATOR">Operario Control de Acceso (Puertas/Taquilla)</option>
                <option value="PROMOTER">Promotor / Productor de Eventos</option>
                <option value="FINANCE">Contabilidad / Finanzas</option>
              </select>
              <input
                type="text"
                placeholder="Puerta asignada (Ej: Puerta VIP / Taquilla 1)"
                value={newUserGate}
                onChange={(e) => setNewUserGate(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2"
              />
              <button type="submit" className="w-full bg-emerald-600 hover:bg-emerald-500 py-2.5 rounded-xl font-bold">
                Crear Usuario
              </button>
            </form>

            <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-3">
              <h3 className="font-bold text-base">Usuarios Activos ({usersList.length})</h3>
              <div className="space-y-2 text-xs">
                {usersList.map((u) => (
                  <div key={u.id} className="bg-slate-950 border border-slate-800 p-3 rounded-xl flex justify-between items-center">
                    <div>
                      <p className="font-bold">{u.full_name}</p>
                      <p className="text-slate-400">{u.email}</p>
                    </div>
                    <div className="text-right">
                      <span className="bg-indigo-500/20 text-indigo-300 px-2 py-0.5 rounded font-bold">{u.role}</span>
                      {u.assigned_gate && <p className="text-slate-400 mt-1">{u.assigned_gate}</p>}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
