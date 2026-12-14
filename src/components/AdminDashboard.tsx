import React, { useState, useEffect } from 'react';
import {
  Calendar, Plus, BarChart3, Users, LogOut, Save, Shield,
  Trash2, CheckCircle2, Image as ImageIcon, Download, ExternalLink, RefreshCw
} from 'lucide-react';
import { AuthUser, EventRecord, EventZone, MapShape, SeatItem } from '../types';
import { SeatMapStudio } from './SeatMapStudio';
import { StaffAccreditationsManager } from './StaffAccreditationsManager';

interface AdminDashboardProps {
  user: AuthUser;
  token: string;
  onLogout: () => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ user, token, onLogout }) => {
  const [activeTab, setActiveTab] = useState<'EVENTS' | 'EDITOR' | 'REPORTS' | 'STAFF' | 'USERS'>('EVENTS');
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Campos de creación/edición de evento + Miniatura + Banner + Dresscode
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Concierto');
  const [venueName, setVenueName] = useState('');
  const [city, setCity] = useState('Madrid');
  const [country, setCountry] = useState('España');
  const [enabledGateways, setEnabledGateways] = useState<string[]>(['STRIPE_CARD', 'STRIPE_BIZUM']);
  const [eventDate, setEventDate] = useState('2026-12-20T21:00');
  const [doorsOpen, setDoorsOpen] = useState('19:30');
  const [dresscode, setDresscode] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [eventStatus, setEventStatus] = useState('PUBLISHED');
  const [timeoutMin, setTimeoutMin] = useState(15);

  const [zones, setZones] = useState<EventZone[]>([]);
  const [seats, setSeats] = useState<SeatItem[]>([]);
  const [mapData, setMapData] = useState<{
    canvasWidth: number;
    canvasHeight: number;
    backgroundImage?: string;
    shapes: MapShape[];
  }>({ canvasWidth: 1200, canvasHeight: 800, shapes: [] });

  // Reportes
  const [reportEventId, setReportEventId] = useState<string>('');
  const [reportData, setReportData] = useState<any>(null);
  const [resendingOrderId, setResendingOrderId] = useState<string | null>(null);

  // Usuarios
  const [usersList, setUsersList] = useState<any[]>([]);
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPass, setNewUserPass] = useState('');
  const [newUserRole, setNewUserRole] = useState<'PROMOTER' | 'FINANCE' | 'GATE_OPERATOR'>('GATE_OPERATOR');
  const [newUserGate, setNewUserGate] = useState('ACCESO_GENERAL');

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`
  };

  const loadEvents = async () => {
    const res = await fetch('/api/admin/events', { headers: authHeaders });
    if (res.ok) {
      const data = await res.json();
      setEvents(data);
      if (data.length > 0 && !reportEventId) setReportEventId(data[0].id);
    }
  };

  const loadUsers = async () => {
    if (user.role !== 'SUPERADMIN') return;
    const res = await fetch('/api/admin/users', { headers: authHeaders });
    if (res.ok) setUsersList(await res.json());
  };

  useEffect(() => {
    loadEvents();
    loadUsers();
  }, []);

  const handleImageFileUpload = (e: React.ChangeEvent<HTMLInputElement>, target: 'BANNER' | 'THUMBNAIL') => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (target === 'BANNER') setBannerUrl(reader.result as string);
      else setThumbnailUrl(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const startNewEvent = () => {
    setEditingEventId(null);
    setTitle('');
    setSubtitle('');
    setDescription('');
    setCategory('Concierto');
    setVenueName('');
    setCity('Madrid');
    setCountry('España');
    setEnabledGateways(['STRIPE_CARD', 'STRIPE_BIZUM']);
    setEventDate('2026-12-20T21:00');
    setDoorsOpen('19:30');
    setDresscode('');
    setBannerUrl('');
    setThumbnailUrl('');
    setEventStatus('PUBLISHED');
    setTimeoutMin(15);
    setZones([
      {
        id: `zone_${Date.now()}`,
        name: 'Platea General',
        color: '#0071e3',
        zone_type: 'SEATED',
        sell_whole_table: 0,
        base_price: 50,
        service_fee_percent: 10,
        service_fee_fixed: 1.5,
        tax_percent: 21,
        final_public_price: 68.37,
        total_capacity: 0
      }
    ]);
    setSeats([]);
    setMapData({ canvasWidth: 1200, canvasHeight: 800, shapes: [] });
    setActiveTab('EDITOR');
  };

  const handleEditEvent = async (evId: string) => {
    const res = await fetch(`/api/admin/events/${evId}`, { headers: authHeaders });
    if (!res.ok) return;
    const data = await res.json();
    const ev = data.event;
    setEditingEventId(ev.id);
    setTitle(ev.title);
    setSubtitle(ev.subtitle || '');
    setDescription(ev.description || '');
    setCategory(ev.category || 'Concierto');
    setVenueName(ev.venue_name);
    setCity(ev.city);
    setCountry(ev.country || 'España');
    setEventDate(ev.event_date ? ev.event_date.slice(0, 16) : '2026-12-20T21:00');
    setDoorsOpen(ev.doors_open || '');
    setDresscode(ev.dresscode || '');
    setBannerUrl(ev.banner_url || '');
    setThumbnailUrl(ev.thumbnail_url || '');
    setEventStatus(ev.status);
    setTimeoutMin(ev.reservation_timeout_minutes || 15);
    try {
      setEnabledGateways(JSON.parse(ev.enabled_gateways_json || '["STRIPE_CARD","STRIPE_BIZUM"]'));
    } catch {
      setEnabledGateways(['STRIPE_CARD', 'STRIPE_BIZUM']);
    }
    setZones(data.zones || []);
    setSeats(data.seats || []);
    try {
      const parsedMap = ev.map_canvas_json ? JSON.parse(ev.map_canvas_json) : null;
      setMapData(parsedMap && parsedMap.canvasWidth ? parsedMap : { canvasWidth: 1200, canvasHeight: 800, shapes: [] });
    } catch {
      setMapData({ canvasWidth: 1200, canvasHeight: 800, shapes: [] });
    }
    setActiveTab('EDITOR');
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');

    const syncedZones = zones.map((z) => {
      if (z.zone_type === 'GENERAL') return z;
      const count = seats.filter((s) => s.zone_id === z.id).length;
      return { ...z, total_capacity: count > 0 ? count : z.total_capacity };
    });

    const res = await fetch('/api/admin/events', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        id: editingEventId,
        title,
        subtitle,
        description,
        category,
        venue_name: venueName,
        city,
        country,
        enabled_gateways: enabledGateways,
        event_date: eventDate,
        doors_open: doorsOpen,
        dresscode,
        banner_url: bannerUrl,
        thumbnail_url: thumbnailUrl,
        status: eventStatus,
        reservation_timeout_minutes: timeoutMin,
        map_canvas_json: mapData,
        zones: syncedZones,
        seats
      })
    });

    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.error || 'Error guardando el evento');
      return;
    }

    setStatusMsg('Evento, imágenes y mapa guardados correctamente.');
    setEditingEventId(data.id);
    loadEvents();
  };

  const loadFinancialReport = async (evId: string) => {
    if (!evId) return;
    const res = await fetch(`/api/admin/events/${evId}/financial-report`, { headers: authHeaders });
    if (res.ok) setReportData(await res.json());
  };

  useEffect(() => {
    if (activeTab === 'REPORTS' && reportEventId) {
      loadFinancialReport(reportEventId);
    }
  }, [activeTab, reportEventId]);

  const handleResendTicketEmail = async (orderId: string) => {
    setResendingOrderId(orderId);
    try {
      await fetch(`/api/public/orders/${orderId}/resend`, { method: 'POST' });
      await loadFinancialReport(reportEventId);
    } finally {
      setResendingOrderId(null);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch('/api/admin/users', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        full_name: newUserName,
        email: newUserEmail,
        password: newUserPass,
        role: newUserRole,
        assigned_gate: newUserRole === 'GATE_OPERATOR' ? newUserGate : null
      })
    });
    if (res.ok) {
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPass('');
      loadUsers();
    }
  };

  return (
    <div className="min-h-screen bg-[#f5f5f7] text-[#1d1d1f]">
      {/* Barra superior estilo Apple */}
      <header className="bg-white/90 backdrop-blur-md border-b border-[#d2d2d7] px-6 py-3.5 flex flex-wrap items-center justify-between gap-4 sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#0071e3] flex items-center justify-center font-black text-white shadow-sm">
            B
          </div>
          <div>
            <h1 className="font-extrabold text-sm tracking-tight text-[#1d1d1f]">
              Biotickets Europa <span className="text-[#0071e3]">Admin Studio</span>
            </h1>
            <p className="text-[11px] text-[#86868b]">
              {user.full_name} · <span className="font-semibold text-[#1d1d1f]">{user.role}</span>
            </p>
          </div>
        </div>

        <nav className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setActiveTab('EVENTS')}
            className={`px-3.5 py-2 rounded-full font-bold flex items-center gap-1.5 transition ${
              activeTab === 'EVENTS' ? 'bg-[#1d1d1f] text-white' : 'bg-[#f5f5f7] text-[#1d1d1f] hover:bg-slate-200'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" /> Mis Eventos
          </button>
          <button
            type="button"
            onClick={startNewEvent}
            className={`px-3.5 py-2 rounded-full font-bold flex items-center gap-1.5 transition ${
              activeTab === 'EDITOR' ? 'bg-[#0071e3] text-white' : 'bg-[#f5f5f7] text-[#1d1d1f] hover:bg-slate-200'
            }`}
          >
            <Plus className="w-3.5 h-3.5" /> Crear / Editar Evento
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('STAFF')}
            className={`px-3.5 py-2 rounded-full font-bold flex items-center gap-1.5 transition ${
              activeTab === 'STAFF' ? 'bg-[#1d1d1f] text-white' : 'bg-[#f5f5f7] text-[#1d1d1f] hover:bg-slate-200'
            }`}
          >
            <Shield className="w-3.5 h-3.5" /> Staff y Escarapelas
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('REPORTS')}
            className={`px-3.5 py-2 rounded-full font-bold flex items-center gap-1.5 transition ${
              activeTab === 'REPORTS' ? 'bg-[#1d1d1f] text-white' : 'bg-[#f5f5f7] text-[#1d1d1f] hover:bg-slate-200'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" /> Reportes y Entradas
          </button>
          {user.role === 'SUPERADMIN' && (
            <button
              type="button"
              onClick={() => setActiveTab('USERS')}
              className={`px-3.5 py-2 rounded-full font-bold flex items-center gap-1.5 transition ${
                activeTab === 'USERS' ? 'bg-[#1d1d1f] text-white' : 'bg-[#f5f5f7] text-[#1d1d1f] hover:bg-slate-200'
              }`}
            >
              <Users className="w-3.5 h-3.5" /> Equipo
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="px-3 py-2 rounded-full bg-rose-50 text-rose-600 border border-rose-200 font-bold flex items-center gap-1"
          >
            <LogOut className="w-3.5 h-3.5" /> Salir
          </button>
        </nav>
      </header>

      <main className="max-w-7xl mx-auto p-6">
        {/* TAB 1: EVENTOS */}
        {activeTab === 'EVENTS' && (
          <div className="space-y-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-2xl font-extrabold tracking-tight">Eventos Activos y Cartelera</h2>
                <p className="text-xs text-[#86868b]">Gestiona imágenes, localidades, precios y planos de sala</p>
              </div>
              <button
                type="button"
                onClick={startNewEvent}
                className="bg-[#0071e3] hover:bg-[#0077ed] text-white font-bold px-5 py-2.5 rounded-full text-xs flex items-center gap-2 shadow-sm"
              >
                <Plus className="w-4 h-4" /> Nuevo Evento
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {events.map((ev: any) => {
                const cover = ev.thumbnail_url || ev.banner_url;
                return (
                  <div key={ev.id} className="bg-white border border-[#d2d2d7] rounded-[24px] overflow-hidden shadow-sm flex flex-col justify-between">
                    <div>
                      {cover ? (
                        <img src={cover} alt={ev.title} className="w-full h-40 object-cover" />
                      ) : (
                        <div className="w-full h-40 bg-slate-100 flex items-center justify-center text-xs text-[#86868b]">
                          Sin imagen de portada
                        </div>
                      )}
                      <div className="p-5 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-bold uppercase px-2.5 py-1 rounded-full bg-[#0071e3]/10 text-[#0071e3]">
                            {ev.status}
                          </span>
                          <span className="text-xs text-[#86868b] font-semibold">{ev.city}</span>
                        </div>
                        <h3 className="font-extrabold text-base text-[#1d1d1f]">{ev.title}</h3>
                        {ev.subtitle && <p className="text-xs text-[#86868b]">{ev.subtitle}</p>}
                        <p className="text-xs text-[#1d1d1f]">
                          {ev.venue_name} · {new Date(ev.event_date).toLocaleDateString('es-ES')}
                        </p>
                      </div>
                    </div>

                    <div className="p-5 pt-0 space-y-3">
                      <div className="grid grid-cols-2 gap-2 bg-[#f5f5f7] p-3 rounded-2xl text-xs">
                        <div>
                          <span className="text-[#86868b] block text-[10px] uppercase font-bold">Vendidas</span>
                          <strong className="text-[#1d1d1f]">{ev.tickets_sold || 0} / {ev.total_capacity || 0}</strong>
                        </div>
                        <div>
                          <span className="text-[#86868b] block text-[10px] uppercase font-bold">Recaudación</span>
                          <strong className="text-[#0071e3]">€ {Number(ev.gross_revenue || 0).toFixed(2)}</strong>
                        </div>
                      </div>

                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleEditEvent(ev.id)}
                          className="flex-1 bg-[#1d1d1f] hover:bg-black text-white font-bold py-2.5 rounded-xl text-xs"
                        >
                          Editar Evento y Mapa
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setReportEventId(ev.id);
                            setActiveTab('REPORTS');
                          }}
                          className="px-3.5 bg-[#f5f5f7] hover:bg-slate-200 border border-[#d2d2d7] rounded-xl text-xs font-bold"
                        >
                          Reportes
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 2: CREAR / EDITAR EVENTO + IMÁGENES BANNER / MINIATURA + MAPA */}
        {activeTab === 'EDITOR' && (
          <form onSubmit={handleSaveEvent} className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-[#d2d2d7] p-5 rounded-[24px] shadow-sm">
              <div>
                <h2 className="text-xl font-extrabold">{editingEventId ? 'Editar Evento y Plano' : 'Nuevo Evento'}</h2>
                <p className="text-xs text-[#86868b]">Configura la ficha visual, banner, miniatura, localidades y mapa de sala</p>
              </div>
              <button
                type="submit"
                className="bg-[#0071e3] hover:bg-[#0077ed] text-white font-bold px-6 py-3 rounded-full text-xs flex items-center gap-2 shadow-sm"
              >
                <Save className="w-4 h-4" /> Guardar y Publicar Evento
              </button>
            </div>

            {statusMsg && (
              <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-2xl text-xs font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" /> {statusMsg}
              </div>
            )}
            {errorMsg && (
              <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-2xl text-xs font-bold">
                {errorMsg}
              </div>
            )}

            {/* Información General + Imágenes */}
            <div className="bg-white border border-[#d2d2d7] rounded-[24px] p-6 space-y-5">
              <h3 className="font-extrabold text-sm text-[#0071e3]">1. Información del Evento e Identidad Visual</h3>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="font-bold text-[#86868b] block mb-1">Nombre del Evento *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: Noche de Gala Madrid"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full border border-[#d2d2d7] rounded-xl px-3.5 py-2.5"
                  />
                </div>
                <div>
                  <label className="font-bold text-[#86868b] block mb-1">Artista Principal / Subtítulo *</label>
                  <input
                    type="text"
                    placeholder="Ej: DJ Holmes · En Vivo"
                    value={subtitle}
                    onChange={(e) => setSubtitle(e.target.value)}
                    className="w-full border border-[#d2d2d7] rounded-xl px-3.5 py-2.5"
                  />
                </div>
                <div>
                  <label className="font-bold text-[#86868b] block mb-1">Categoría</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full border border-[#d2d2d7] rounded-xl px-3.5 py-2.5 bg-white"
                  >
                    <option value="Concierto">Concierto</option>
                    <option value="Festival">Festival</option>
                    <option value="Teatro">Teatro / Espectáculo</option>
                    <option value="Gala / Club">Gala / Club</option>
                    <option value="Congreso">Congreso / Conferencia</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-[#86868b] block mb-1">Recinto / Lugar *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: Latin Palace Madrid"
                    value={venueName}
                    onChange={(e) => setVenueName(e.target.value)}
                    className="w-full border border-[#d2d2d7] rounded-xl px-3.5 py-2.5"
                  />
                </div>
                <div>
                  <label className="font-bold text-[#86868b] block mb-1">Ciudad *</label>
                  <input
                    type="text"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full border border-[#d2d2d7] rounded-xl px-3.5 py-2.5"
                  />
                </div>
                <div>
                  <label className="font-bold text-[#86868b] block mb-1">Código de Vestimenta (Dresscode)</label>
                  <input
                    type="text"
                    placeholder="Ej: Gala / Etiqueta"
                    value={dresscode}
                    onChange={(e) => setDresscode(e.target.value)}
                    className="w-full border border-[#d2d2d7] rounded-xl px-3.5 py-2.5"
                  />
                </div>

                <div>
                  <label className="font-bold text-[#86868b] block mb-1">Fecha y Hora del Evento *</label>
                  <input
                    type="datetime-local"
                    required
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    className="w-full border border-[#d2d2d7] rounded-xl px-3.5 py-2.5"
                  />
                </div>
                <div>
                  <label className="font-bold text-[#86868b] block mb-1">Apertura de Puertas</label>
                  <input
                    type="text"
                    placeholder="Ej: 20:00"
                    value={doorsOpen}
                    onChange={(e) => setDoorsOpen(e.target.value)}
                    className="w-full border border-[#d2d2d7] rounded-xl px-3.5 py-2.5"
                  />
                </div>
                <div>
                  <label className="font-bold text-[#86868b] block mb-1">Estado en Cartelera</label>
                  <select
                    value={eventStatus}
                    onChange={(e) => setEventStatus(e.target.value)}
                    className="w-full border border-[#d2d2d7] rounded-xl px-3.5 py-2.5 bg-white font-bold"
                  >
                    <option value="PUBLISHED">PUBLISHED (En Venta Pública)</option>
                    <option value="DRAFT">DRAFT (Borrador Oculto)</option>
                    <option value="SOLD_OUT">SOLD_OUT (Agotado)</option>
                  </select>
                </div>
              </div>

              {/* SUBIDA DE IMÁGENES: BANNER PRINCIPAL (TICKET/CABECERA) Y MINIATURA CARTELERA */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#d2d2d7] text-xs">
                <div className="bg-[#f5f5f7] p-4 rounded-2xl border border-[#d2d2d7] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-[#1d1d1f] flex items-center gap-1.5">
                      <ImageIcon className="w-4 h-4 text-[#0071e3]" /> Imagen Banner Principal (Entrada PDF / Digital Pass)
                    </span>
                    <label className="bg-[#0071e3] text-white px-3 py-1.5 rounded-lg font-bold cursor-pointer">
                      Subir Archivo
                      <input type="file" accept="image/*" onChange={(e) => handleImageFileUpload(e, 'BANNER')} className="hidden" />
                    </label>
                  </div>
                  <input
                    type="text"
                    placeholder="O pega URL de imagen banner (https://...)"
                    value={bannerUrl.startsWith('data:') ? 'Imagen cargada desde ordenador' : bannerUrl}
                    onChange={(e) => setBannerUrl(e.target.value)}
                    className="w-full bg-white border border-[#d2d2d7] rounded-xl px-3 py-
