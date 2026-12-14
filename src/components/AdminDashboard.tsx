import React, { useState, useEffect } from 'react';
import {
  Calendar, Plus, BarChart3, Users, LogOut, Image as ImageIcon,
  ExternalLink, FileText, Trash2, CheckCircle2, Edit3
} from 'lucide-react';
import { EventRecord } from '../types';
import { SeatMapStudio, StudioZone, MapCanvasData } from './SeatMapStudio';
import { StaffAccreditationsManager } from './StaffAccreditationsManager';

interface AdminDashboardProps {
  token: string;
  user: any;
  onLogout: () => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ token, user, onLogout }) => {
  const [activeTab, setActiveTab] = useState<'EVENTS' | 'EDITOR' | 'STAFF' | 'REPORTS'>('EVENTS');
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  // Formulario de Evento (con Artista, Dresscode, Banner y Miniatura)
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [artistName, setArtistName] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [category, setCategory] = useState('Concierto');
  const [dresscode, setDresscode] = useState('');
  const [venueName, setVenueName] = useState('');
  const [city, setCity] = useState('Madrid');
  const [country, setCountry] = useState('España');
  const [eventDate, setEventDate] = useState('');
  const [doorsOpen, setDoorsOpen] = useState('20:00');
  const [bannerUrl, setBannerUrl] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  const [eventStatus, setEventStatus] = useState<'PUBLISHED' | 'DRAFT'>('PUBLISHED');

  const [zones, setZones] = useState<StudioZone[]>([]);
  const [mapData, setMapData] = useState<MapCanvasData>({
    width: 1000,
    height: 650,
    seats: [],
    shapes: []
  });

  // Reportes
  const [reportEventId, setReportEventId] = useState<string>('');
  const [reportData, setReportData] = useState<any | null>(null);

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`
  };

  const fetchEvents = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/events', { headers: authHeaders });
      if (res.ok) {
        const data = await res.json();
        setEvents(data);
        if (!reportEventId && data.length > 0) {
          setReportEventId(data[0].id);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchEvents();
  }, []);

  const loadReport = async (evId: string) => {
    if (!evId) return;
    const res = await fetch(`/api/admin/events/${evId}/financial-report`, { headers: authHeaders });
    if (res.ok) {
      setReportData(await res.json());
    }
  };

  useEffect(() => {
    if (activeTab === 'REPORTS' && reportEventId) {
      loadReport(reportEventId);
    }
  }, [activeTab, reportEventId]);

  const handleImageFile = (e: React.ChangeEvent<HTMLInputElement>, target: 'BANNER' | 'THUMB') => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      if (target === 'BANNER') {
        setBannerUrl(dataUrl);
        if (!thumbnailUrl) setThumbnailUrl(dataUrl);
      } else {
        setThumbnailUrl(dataUrl);
      }
    };
    reader.readAsDataURL(file);
  };

  const startNewEvent = () => {
    setEditingEventId(null);
    setTitle('');
    setArtistName('');
    setSubtitle('');
    setCategory('Concierto');
    setDresscode('');
    setVenueName('');
    setCity('Madrid');
    setCountry('España');
    setEventDate('');
    setDoorsOpen('20:00');
    setBannerUrl('');
    setThumbnailUrl('');
    setEventStatus('PUBLISHED');
    setZones([]);
    setMapData({ width: 1000, height: 650, seats: [], shapes: [] });
    setActiveTab('EDITOR');
  };

  const handleEditEvent = async (evId: string) => {
    const res = await fetch(`/api/admin/events/${evId}`, { headers: authHeaders });
    if (!res.ok) return;
    const data = await res.json();
    const ev = data.event;
    setEditingEventId(ev.id);
    setTitle(ev.title || '');
    setArtistName(ev.artist_name || '');
    setSubtitle(ev.subtitle || '');
    setCategory(ev.category || 'Concierto');
    setDresscode(ev.dresscode || '');
    setVenueName(ev.venue_name || '');
    setCity(ev.city || 'Madrid');
    setCountry(ev.country || 'España');
    setEventDate(ev.event_date ? ev.event_date.slice(0, 16) : '');
    setDoorsOpen(ev.doors_open || '20:00');
    setBannerUrl(ev.banner_url || '');
    setThumbnailUrl(ev.thumbnail_url || '');
    setEventStatus(ev.status || 'PUBLISHED');

    setZones(
      (data.zones || []).map((z: any) => ({
        id: z.id,
        name: z.name,
        color: z.color,
        zone_type: z.zone_type,
        sell_whole_table: Boolean(z.sell_whole_table),
        base_price: z.base_price,
        service_fee_percent: z.service_fee_percent,
        service_fee_fixed: z.service_fee_fixed,
        tax_percent: z.tax_percent,
        total_capacity: z.total_capacity
      }))
    );

    let parsedCanvas = { width: 1000, height: 650, shapes: [] };
    try {
      parsedCanvas = JSON.parse(ev.map_canvas_json || '{}');
    } catch {}

    setMapData({
      width: parsedCanvas.width || 1000,
      height: parsedCanvas.height || 650,
      backgroundImage: (parsedCanvas as any).backgroundImage,
      shapes: parsedCanvas.shapes || [],
      seats: (data.seats || []).map((s: any) => ({
        id: s.id,
        zone_id: s.zone_id,
        seat_type: s.seat_type,
        table_group: s.table_group,
        row_label: s.row_label,
        seat_label: s.seat_label,
        pos_x: s.pos_x,
        pos_y: s.pos_y,
        status: s.status
      }))
    });

    setActiveTab('EDITOR');
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (zones.length === 0) {
      alert('Primero configura al menos una localidad en el Asistente de Localidades y pulsa "Generar Localidades y Ubicar en el Mapa".');
      return;
    }

    const res = await fetch('/api/admin/events', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        id: editingEventId,
        title,
        artist_name: artistName || title,
        subtitle,
        category,
        dresscode,
        venue_name: venueName,
        city,
        country,
        event_date: eventDate,
        doors_open: doorsOpen,
        banner_url: bannerUrl,
        thumbnail_url: thumbnailUrl || bannerUrl,
        status: eventStatus,
        map_canvas_json: mapData,
        zones,
        seats: mapData.seats
      })
    });

    const data = await res.json();
    if (res.ok) {
      setStatusMsg('Evento guardado y publicado correctamente.');
      await fetchEvents();
      setActiveTab('EVENTS');
      setTimeout(() => setStatusMsg(''), 4000);
    } else {
      alert(data.error || 'Error guardando evento');
    }
  };

  const handleDeleteTicket = async (ticketId: string) => {
    if (!confirm('¿Eliminar esta entrada y liberar su asiento?')) return;
    const res = await fetch(`/api/admin/tickets/${ticketId}`, { method: 'DELETE', headers: authHeaders });
    if (res.ok && reportEventId) {
      loadReport(reportEventId);
    }
  };

  return (
    <div className="min-h-screen bg-[#f5f5f7] text-[#1d1d1f] font-sans">
      {/* Barra superior estilo Apple */}
      <header className="bg-white/85 backdrop-blur-xl border-b border-[#d2d2d7] sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#1d1d1f] text-white flex items-center justify-center font-black text-sm">
              BT
            </div>
            <div>
              <h1 className="font-extrabold text-sm leading-tight">Biotickets Europa · Admin Studio</h1>
              <p className="text-[11px] text-[#86868b]">{user?.full_name} ({user?.role})</p>
            </div>
          </div>

          <nav className="flex items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('EVENTS')}
              className={`px-3.5 py-2 rounded-xl font-bold flex items-center gap-1.5 transition ${
                activeTab === 'EVENTS' ? 'bg-[#0071e3] text-white' : 'hover:bg-[#f5f5f7] text-[#1d1d1f]'
              }`}
            >
              <Calendar className="w-4 h-4" /> Eventos
            </button>
            <button
              type="button"
              onClick={startNewEvent}
              className={`px-3.5 py-2 rounded-xl font-bold flex items-center gap-1.5 transition ${
                activeTab === 'EDITOR' ? 'bg-[#0071e3] text-white' : 'hover:bg-[#f5f5f7] text-[#1d1d1f]'
              }`}
            >
              <Plus className="w-4 h-4" /> Crear Evento
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('STAFF')}
              className={`px-3.5 py-2 rounded-xl font-bold flex items-center gap-1.5 transition ${
                activeTab === 'STAFF' ? 'bg-[#0071e3] text-white' : 'hover:bg-[#f5f5f7] text-[#1d1d1f]'
              }`}
            >
              <Users className="w-4 h-4" /> Staff y Escarapelas
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('REPORTS')}
              className={`px-3.5 py-2 rounded-xl font-bold flex items-center gap-1.5 transition ${
                activeTab === 'REPORTS' ? 'bg-[#0071e3] text-white' : 'hover:bg-[#f5f5f7] text-[#1d1d1f]'
              }`}
            >
              <BarChart3 className="w-4 h-4" /> Reportes y Boletas
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="ml-2 p-2 rounded-xl text-[#86868b] hover:text-rose-600 hover:bg-rose-50"
              title="Cerrar sesión"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </nav>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {statusMsg && (
          <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 px-4 py-3 rounded-2xl text-xs font-bold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" /> {statusMsg}
          </div>
        )}

        {/* PESTAÑA 1: LISTADO DE EVENTOS */}
        {activeTab === 'EVENTS' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-extrabold">Eventos en Cartelera ({events.length})</h2>
              <button
                type="button"
                onClick={startNewEvent}
                className="bg-[#0071e3] hover:bg-blue-600 text-white text-xs font-bold px-4 py-2.5 rounded-xl flex items-center gap-1.5 shadow"
              >
                <Plus className="w-4 h-4" /> Nuevo Evento
              </button>
            </div>

            {loading ? (
              <p className="text-xs text-[#86868b]">Cargando eventos...</p>
            ) : events.length === 0 ? (
              <div className="bg-white border border-[#d2d2d7] rounded-[24px] p-12 text-center space-y-3">
                <h3 className="font-extrabold text-base">Aún no hay eventos creados</h3>
                <p className="text-xs text-[#86868b]">Crea tu primer evento con flyer, miniatura, localidades y mapa de asientos.</p>
                <button
                  type="button"
                  onClick={startNewEvent}
                  className="bg-[#0071e3] text-white text-xs font-bold px-5 py-2.5 rounded-xl"
                >
                  Crear Primer Evento
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                {events.map((ev: any) => (
                  <div key={ev.id} className="bg-white border border-[#d2d2d7] rounded-[24px] overflow-hidden shadow-sm flex flex-col justify-between">
                    <div>
                      <div className="h-40 bg-[#1d1d1f] relative">
                        {(ev.thumbnail_url || ev.banner_url) && (
                          <img src={ev.thumbnail_url || ev.banner_url} alt={ev.title} className="w-full h-full object-cover" />
                        )}
                        <span className="absolute top-3 right-3 bg-white/90 text-[#1d1d1f] text-[10px] font-extrabold px-2.5 py-1 rounded-full">
                          {ev.status}
                        </span>
                      </div>
                      <div className="p-5 space-y-1.5">
                        <p className="text-[11px] font-bold text-[#0071e3] uppercase">{ev.artist_name || ev.category}</p>
                        <h3 className="font-extrabold text-base leading-tight">{ev.title}</h3>
                        <p className="text-xs text-[#86868b]">{ev.venue_name} · {ev.city}</p>
                        <p className="text-xs text-[#86868b]">{new Date(ev.event_date).toLocaleString('es-ES')}</p>
                      </div>
                    </div>

                    <div className="px-5 pb-5 pt-3 border-t border-[#f5f5f7] flex items-center justify-between text-xs">
                      <span className="font-bold text-[#1d1d1f]">
                        {ev.tickets_sold || 0} / {ev.total_capacity || 0} vendidas
                      </span>
                      <button
                        type="button"
                        onClick={() => handleEditEvent(ev.id)}
                        className="text-[#0071e3] hover:underline font-bold flex items-center gap-1"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Editar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* PESTAÑA 2: CREAR / EDITAR EVENTO (IMÁGENES + LOCALIDADES + MAPA) */}
        {activeTab === 'EDITOR' && (
          <form onSubmit={handleSaveEvent} className="space-y-6">
            <div className="bg-white border border-[#d2d2d7] rounded-[24px] p-6 space-y-5 shadow-sm">
              <h2 className="text-base font-extrabold border-b border-[#d2d2d7] pb-3">
                {editingEventId ? 'Editar Evento y Cartelera' : 'Información Principal y Artes del Evento'}
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="text-[#86868b] font-semibold block mb-1">Artista / Headliner Principal *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: DJ Holmes / Noche de Gala"
                    value={artistName}
                    onChange={(e) => setArtistName(e.target.value)}
                    className="w-full bg-[#f5f5f7] border border-[#d2d2d7] rounded-xl px-3.5 py-2.5 font-bold"
                  />
                </div>
                <div>
                  <label className="text-[#86868b] font-semibold block mb-1">Nombre del Evento / Tour *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: La Movie Salsera Madrid"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full bg-[#f5f5f7] border border-[#d2d2d7] rounded-xl px-3.5 py-2.5 font-bold"
                  />
                </div>
                <div>
                  <label className="text-[#86868b] font-semibold block mb-1">Dresscode / Etiqueta (Opcional)</label>
                  <input
                    type="text"
                    placeholder="Ej: Gala / Formal / Blanco"
                    value={dresscode}
                    onChange={(e) => setDresscode(e.target.value)}
                    className="w-full bg-[#f5f5f7] border border-[#d2d2d7] rounded-xl px-3.5 py-2.5"
                  />
                </div>

                <div>
                  <label className="text-[#86868b] font-semibold block mb-1">Recinto / Sala *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: Latin Palace Madrid"
                    value={venueName}
                    onChange={(e) => setVenueName(e.target.value)}
                    className="w-full bg-[#f5f5f7] border border-[#d2d2d7] rounded-xl px-3.5 py-2.5"
                  />
                </div>
                <div>
                  <label className="text-[#86868b] font-semibold block mb-1">Ciudad *</label>
                  <input
                    type="text"
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full bg-[#f5f5f7] border border-[#d2d2d7] rounded-xl px-3.5 py-2.5"
                  />
                </div>
                <div>
                  <label className="text-[#86868b] font-semibold block mb-1">Fecha y Hora del Evento *</label>
                  <input
                    type="datetime-local"
                    required
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    className="w-full bg-[#f5f5f7] border border-[#d2d2d7] rounded-xl px-3.5 py-2.5 font-bold"
                  />
                </div>
              </div>

              {/* Subida de Banner Principal y Miniatura */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 text-xs">
                <div className="border border-dashed border-[#d2d2d7] rounded-2xl p-4 bg-[#fbfbfd] flex items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="font-extrabold text-[#1d1d1f]">Banner / Flyer Principal (Boleta y Cabecera)</p>
                    <p className="text-[11px] text-[#86868b]">Se muestra arriba del Digital Pass y del PDF</p>
                    <label className="inline-flex items-center gap-1.5 bg-[#0071e3] text-white font-bold px-3 py-1.5 rounded-xl cursor-pointer mt-1">
                      <ImageIcon className="w-3.5 h-3.5" /> Subir Banner
                      <input type="file" accept="image/*" onChange={(e) => handleImageFile(e, 'BANNER')} className="hidden" />
                    </label>
                  </div>
                  {bannerUrl && <img src={bannerUrl} alt="Banner" className="w-28 h-16 object-cover rounded-xl border border-[#d2d2d7]" />}
                </div>

                <div className="border border-dashed border-[#d2d2d7] rounded-2xl p-4 bg-[#fbfbfd] flex items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="font-extrabold text-[#1d1d1f]">Miniatura de Cartelera (Card Pública)</p>
                    <p className="text-[11px] text-[#86868b]">Imagen de portada en la tienda pública</p>
                    <label className="inline-flex items-center gap-1.5 bg-[#1d1d1f] text-white font-bold px-3 py-1.5 rounded-xl cursor-pointer mt-1">
                      <ImageIcon className="w-3.5 h-3.5" /> Subir Miniatura
                      <input type="file" accept="image/*" onChange={(e) => handleImageFile(e, 'THUMB')} className="hidden" />
                    </label>
                  </div>
                  {thumbnailUrl && <img src={thumbnailUrl} alt="Miniatura" className="w-16 h-16 object-cover rounded-xl border border-[#d2d2d7]" />}
                </div>
              </div>
            </div>

            {/* Asistente de Localidades y Mapa de Asientos */}
            <SeatMapStudio
              zones={zones}
              mapData={mapData}
              onChange={(nextZones, nextMap) => {
                setZones(nextZones);
                setMapData(nextMap);
              }}
            />

            <div className="flex justify-end">
              <button
                type="submit"
                className="bg-[#0071e3] hover:bg-blue-600 text-white font-extrabold px-8 py-3.5 rounded-2xl shadow-lg text-sm"
              >
                Guardar y Publicar Evento
              </button>
            </div>
          </form>
        )}

        {/* PESTAÑA 3: STAFF, ESCARAPELAS, MANILLAS Y CSV */}
        {activeTab === 'STAFF' && <StaffAccreditationsManager token={token} events={events} />}

        {/* PESTAÑA 4: REPORTES FINANCIEROS Y BOLETAS EMITIDAS (ESTILO reportes.php) */}
        {activeTab === 'REPORTS' && (
          <div className="space-y-6">
            <div className="bg-white border border-[#d2d2d7] rounded-[24px] p-5 flex flex-wrap items-center justify-between gap-4 shadow-sm">
              <div>
                <h2 className="font-extrabold text-base">Reportes de Ventas y Boletas Emitidas</h2>
                <p className="text-xs text-[#86868b]">Consulta recaudación, abre el Digital Pass, descarga PDF o anula entradas</p>
              </div>
              <select
                value={reportEventId}
                onChange={(e) => setReportEventId(e.target.value)}
                className="bg-[#f5f5f7] border border-[#d2d2d7] rounded-xl px-4 py-2 text-xs font-bold"
              >
                {events.map((ev) => (
                  <option key={ev.id} value={ev.id}>{ev.title}</option>
                ))}
              </select>
            </div>

            {reportData && (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <div className="bg-white border border-[#d2d2d7] rounded-[24px] p-5">
                    <span className="text-[11px] font-bold text-[#86868b] uppercase">Pedidos Pagados</span>
                    <p className="text-2xl font-black mt-1">{reportData.totals.total_orders}</p>
                  </div>
                  <div className="bg-white border border-[#d2d2d7] rounded-[24px] p-5">
                    <span className="text-[11px] font-bold text-[#86868b] uppercase">Base Neta Promotor</span>
                    <p className="text-2xl font-black mt-1">€{Number(reportData.totals.net_promoter).toFixed(2)}</p>
                  </div>
                  <div className="bg-white border border-[#d2d2d7] rounded-[24px] p-5">
                    <span className="text-[11px] font-bold text-[#86868b] uppercase">Gestión + IVA</span>
                    <p className="text-2xl font-black mt-1">
                      €{(Number(reportData.totals.ticketing_fees) + Number(reportData.totals.taxes_collected)).toFixed(2)}
                    </p>
                  </div>
                  <div className="bg-white border border-[#d2d2d7] rounded-[24px] p-5">
                    <span className="text-[11px] font-bold text-[#86868b] uppercase">Total Bruto</span>
                    <p className="text-2xl font-black text-[#0071e3] mt-1">€{Number(reportData.totals.gross_total).toFixed(2)}</p>
                  </div>
                </div>

                <div className="bg-white border border-[#d2d2d7] rounded-[24px] p-6 shadow-sm overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="text-[#86868b] border-b border-[#d2d2d7]">
                        <th className="pb-3">CÓDIGO QR</th>
                        <th className="pb-3">ASISTENTE</th>
                        <th className="pb-3">LOCALIDAD / UBICACIÓN</th>
                        <th className="pb-3">ESTADO</th>
                        <th className="pb-3 text-right">ACCIONES</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#f5f5f7]">
                      {(reportData.ticketsList || []).map((t: any) => (
                        <tr key={t.id}>
                          <td className="py-3 font-mono font-extrabold text-[#0071e3]">{t.ticket_code}</td>
                          <td className="py-3">
                            <p className="font-bold">{t.attendee_name}</p>
                            <p className="text-[11px] text-[#86868b]">{t.attendee_email}</p>
                          </td>
                          <td className="py-3 font-semibold">{t.seat_display}</td>
                          <td className="py-3">
                            <span className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold ${
                              t.status === 'USED' ? 'bg-slate-200 text-slate-700' : 'bg-emerald-100 text-emerald-800'
                            }`}>
                              {t.status === 'USED' ? 'VALIDADA EN PUERTA' : 'ACTIVA'}
                            </span>
                          </td>
                          <td className="py-3 text-right">
                            <div className="inline-flex items-center gap-2">
                              <a
                                href={`/api/public/tickets/${t.id}/pdf?token=${encodeURIComponent(t.qr_payload)}`}
                                className="bg-rose-600 text-white px-3 py-1.5 rounded-xl font-bold flex items-center gap-1"
                              >
                                <FileText className="w-3.5 h-3.5" /> PDF
                              </a>
                              <a
                                href={`/pass/${encodeURIComponent(t.ticket_code)}`}
                                target="_blank"
                                rel="noreferrer"
                                className="bg-[#1d1d1f] text-white px-3 py-1.5 rounded-xl font-bold flex items-center gap-1"
                              >
                                <ExternalLink className="w-3.5 h-3.5" /> PASS
                              </a>
                              {user?.role === 'SUPERADMIN' && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTicket(t.id)}
                                  className="border border-rose-500 text-rose-600 hover:bg-rose-600 hover:text-white p-1.5 rounded-xl transition"
                                  title="Eliminar ticket"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {(!reportData.ticketsList || reportData.ticketsList.length === 0) && (
                        <tr>
                          <td colSpan={5} className="text-center py-8 text-[#86868b]">
                            No hay entradas vendidas todavía para este evento.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}
      </main>
    </div>
  );
};
