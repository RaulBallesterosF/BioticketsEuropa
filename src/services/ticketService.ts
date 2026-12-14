import { api, urlApi } from './api';
import {
  Usuario,
  Promotor,
  Evento,
  MapaRecinto,
  Ticket,
  ReporteLiquidacion,
  ReportePyG,
  ValidacionResultado,
  PlantillaRecintoMaestro,
  EstadoMapaServidor,
  CotizacionServidor,
  DatosCheckout,
  ResultadoCheckout,
  PedidoServidor,
  ResultadoEnvio,
  ConfigPublica,
  AsientoItem,
} from '../types';

// --- Configuración pública ---
export const obtenerConfig = () => api<ConfigPublica>('/api/config');

// --- Sesión del personal (admin / promotor / validador) ---
export const login = async (credentials: { email: string; password: string }): Promise<{ ok: boolean; usuario: Usuario }> => {
  const r = await api<{ usuario: Usuario }>('/api/auth/login', { method: 'POST', body: credentials });
  return { ok: true, usuario: r.usuario };
};

export const logout = async (): Promise<void> => {
  try {
    await api('/api/auth/logout', { method: 'POST', body: {} });
  } catch {
    /* si falla la red, la cookie caduca sola */
  }
};

export const obtenerUsuarioActual = async (): Promise<Usuario | null> => {
  try {
    return (await api<{ usuario: Usuario | null }>('/api/auth/me')).usuario;
  } catch {
    return null;
  }
};

// --- Promotores ---
export const obtenerEmpresarios = () => api<Promotor[]>('/api/promotores');
export const crearEmpresario = (datos: Omit<Promotor, 'id'>) => api<Promotor>('/api/promotores', { method: 'POST', body: datos });

// --- Eventos ---
export const obtenerEventos = () => api<Evento[]>('/api/eventos');
export const crearEvento = (datos: Omit<Evento, 'id'>) => api<Evento>('/api/eventos', { method: 'POST', body: datos });
export const actualizarEvento = (id: number, cambios: Partial<Evento>) => api<Evento>(`/api/eventos/${id}`, { method: 'PUT', body: cambios });
export const eliminarEvento = async (id: number): Promise<boolean> => {
  await api(`/api/eventos/${id}`, { method: 'DELETE' });
  return true;
};

// --- Mapa de asientos y reservas (la verdad vive en el servidor) ---
export const obtenerMapaAsientos = (eventoId: number) => api<EstadoMapaServidor>(`/api/eventos/${eventoId}/mapa`);

export const guardarConfiguracionMapa = async (eventoId: number, configuracion: Partial<MapaRecinto>): Promise<MapaRecinto> => {
  const actual = (await obtenerMapaAsientos(eventoId)).mapa;
  const mapa = { ...actual, ...configuracion } as MapaRecinto;
  await api(`/api/eventos/${eventoId}/mapa`, { method: 'PUT', body: { mapa } });
  return mapa;
};

export interface ReservasServidor {
  items: AsientoItem[];
  segundosRestantes: number;
}
/** Retiene los asientos (todo o nada). Lanza ApiError 409 con `datos.ids` si alguno ya no está libre. */
export const reservarAsientos = (eventoId: number, unidades: string[]) =>
  api<ReservasServidor>('/api/reservas', { method: 'POST', body: { eventoId, unidades } });
export const liberarAsientos = (eventoId: number, unidades: string[]) =>
  api<ReservasServidor>('/api/reservas/liberar', { method: 'POST', body: { eventoId, unidades } });
export const liberarTodosLosAsientos = (eventoId: number) =>
  api<ReservasServidor>('/api/reservas/liberar', { method: 'POST', body: { eventoId, todas: true } });
export const obtenerMisReservas = (eventoId: number) => api<ReservasServidor>(`/api/reservas?eventoId=${eventoId}`);

// --- Compra ---
export const cotizarCarrito = (eventoId: number) => api<CotizacionServidor>('/api/cotizar', { method: 'POST', body: { eventoId } });
export const iniciarCheckout = (datos: DatosCheckout) => api<ResultadoCheckout>('/api/checkout', { method: 'POST', body: datos });
export const consultarPedido = (ordenId: string, token: string) => api<PedidoServidor>(`/api/ordenes/${encodeURIComponent(ordenId)}?t=${encodeURIComponent(token)}`);
export const cancelarPedido = (ordenId: string, token: string) =>
  api<{ cancelada: boolean }>(`/api/ordenes/${encodeURIComponent(ordenId)}/cancelar?t=${encodeURIComponent(token)}`, { method: 'POST', body: {} });

/** Reenvía las entradas (PDF con QR) por email o WhatsApp desde el servidor. */
export const enviarEntradas = (ordenId: string, token: string, canal: 'email' | 'whatsapp', destino?: string) =>
  api<{ resultados: ResultadoEnvio[] }>(`/api/ordenes/${encodeURIComponent(ordenId)}/enviar?t=${encodeURIComponent(token)}`, { method: 'POST', body: { canal, destino } });

export const urlPdfPedido = (ordenId: string, token: string) => urlApi(`/api/ordenes/${encodeURIComponent(ordenId)}/pdf?t=${encodeURIComponent(token)}`);
export const urlPdfTicket = (codigo: string, token: string) => urlApi(`/api/tickets/${encodeURIComponent(codigo)}/pdf?t=${encodeURIComponent(token)}`);

// --- Mis tickets (comprador) ---
export const obtenerMisTickets = (orden?: { id: string; token: string }) =>
  api<Ticket[]>(`/api/mis-tickets${orden ? `?orden=${encodeURIComponent(orden.id)}&t=${encodeURIComponent(orden.token)}` : ''}`);

// --- Personal: puerta y reportes ---
export const obtenerTicketsStaff = (eventoId?: number) => api<Ticket[]>(`/api/staff/tickets${eventoId ? `?eventoId=${eventoId}` : ''}`);
export const validarTicketEnPuerta = (codigo: string, eventoId?: number) =>
  api<ValidacionResultado>('/api/validar', { method: 'POST', body: { codigo, eventoId } });
export const obtenerReporteLiquidacion = (eventoId: number) => api<ReporteLiquidacion>(`/api/reportes/liquidacion?eventoId=${eventoId}`);
export const obtenerReportePyG = (eventoId: number) => api<ReportePyG>(`/api/reportes/pyg?eventoId=${eventoId}`);

// ========================================================
// --- GESTIÓN DE PLANTILLAS Y BIBLIOTECA DE RECINTOS ---
// ========================================================
const PLANTILLAS_PREDETERMINADAS: PlantillaRecintoMaestro[] = [
  {
    id: 'PLANTILLA-ARENA-360',
    nombre: 'Arena Multieventos 360° - Formato Concierto',
    recinto: 'Estadio Metropolitano / Movistar Arena',
    ciudad: 'Madrid / Bogotá',
    comentarios: 'Diseño arquitectónico con 2 zonas de pie en pista central, 20 palcos VIP perimetrales numerados y platea en herradura.',
    aforoTotal: 5500,
    totalPalcos: 20,
    totalMesas: 10,
    totalZonas: 2,
    fechaCreacion: '2026-01-15',
    mapa: {
      imagenFondo: 'https://images.unsplash.com/photo-1501386761578-eac5c94b800a?auto=format&fit=crop&w=1600&q=80',
      imagenFondoOpacidad: 0.65,
      aforoGeneral: { total: 1000, vendidas: 0, precioBase: 45.0, nombre: 'Pista General' },
      zonasDePie: [
        { id: 'z-front', nombre: 'Front Stage Diamante', color: '#06b6d4', precioBase: 55.0, aforoMaximo: 600, vendidas: 0, x: 250, y: 120, ancho: 1100, alto: 160 },
        { id: 'z-general', nombre: 'Pista General de Pie', color: '#38bdf8', precioBase: 40.0, aforoMaximo: 1800, vendidas: 0, x: 250, y: 310, ancho: 1100, alto: 180 },
      ],
      filas: [],
      mesas: [],
      palcos: [
        { id: 'P-1', nombre: 'Palco Real', capacidad: 10, precioPalcoBase: 1200.0, modoVenta: 'COMPLETO', x: 260, y: 530, ancho: 140, alto: 90 },
        { id: 'P-2', nombre: 'Palco Real', capacidad: 10, precioPalcoBase: 1200.0, modoVenta: 'COMPLETO', x: 430, y: 530, ancho: 140, alto: 90 },
        { id: 'P-3', nombre: 'Palco Real', capacidad: 10, precioPalcoBase: 1200.0, modoVenta: 'COMPLETO', x: 600, y: 530, ancho: 140, alto: 90 },
        { id: 'P-4', nombre: 'Palco Real', capacidad: 10, precioPalcoBase: 1200.0, modoVenta: 'COMPLETO', x: 770, y: 530, ancho: 140, alto: 90 },
        { id: 'P-5', nombre: 'Palco Real', capacidad: 10, precioPalcoBase: 1200.0, modoVenta: 'COMPLETO', x: 940, y: 530, ancho: 140, alto: 90 },
        { id: 'P-6', nombre: 'Palco Real', capacidad: 10, precioPalcoBase: 1200.0, modoVenta: 'COMPLETO', x: 1110, y: 530, ancho: 140, alto: 90 },
      ],
    },
  },
  {
    id: 'PLANTILLA-CLUB-VIP',
    nombre: 'Club Nocturno & Discoteca Lounge - 45 Palcos',
    recinto: 'Teatro Central / Club Discoteca',
    ciudad: 'Medellín / Barcelona',
    comentarios: 'Distribución íntima con 45 palcos numerados sobre plataforma elevada y mesas redondas VIP frente a cabina de sonido.',
    aforoTotal: 850,
    totalPalcos: 45,
    totalMesas: 15,
    totalZonas: 1,
    fechaCreacion: '2026-02-01',
    mapa: {
      imagenFondo: 'https://images.unsplash.com/photo-1566737236500-c8ac43014a67?auto=format&fit=crop&w=1600&q=80',
      imagenFondoOpacidad: 0.7,
      aforoGeneral: { total: 200, vendidas: 0, precioBase: 30.0, nombre: 'Acceso General' },
      zonasDePie: [
        { id: 'z-lounge', nombre: 'Pista Central Baile', color: '#a855f7', precioBase: 35.0, aforoMaximo: 250, vendidas: 0, x: 300, y: 150, ancho: 1000, alto: 180 },
      ],
      filas: [],
      mesas: [],
      palcos: [
        { id: 'P-1', nombre: 'Palco Oro', capacidad: 8, precioPalcoBase: 800.0, modoVenta: 'COMPLETO', x: 300, y: 370, ancho: 130, alto: 80 },
        { id: 'P-2', nombre: 'Palco Oro', capacidad: 8, precioPalcoBase: 800.0, modoVenta: 'COMPLETO', x: 450, y: 370, ancho: 130, alto: 80 },
        { id: 'P-3', nombre: 'Palco Oro', capacidad: 8, precioPalcoBase: 800.0, modoVenta: 'COMPLETO', x: 600, y: 370, ancho: 130, alto: 80 },
        { id: 'P-4', nombre: 'Palco Oro', capacidad: 8, precioPalcoBase: 800.0, modoVenta: 'COMPLETO', x: 750, y: 370, ancho: 130, alto: 80 },
      ],
    },
  },
];

export const obtenerPlantillasMapas = (): PlantillaRecintoMaestro[] => {
  try {
    const raw = localStorage.getItem('biotickets_master_map_library');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {}
  localStorage.setItem('biotickets_master_map_library', JSON.stringify(PLANTILLAS_PREDETERMINADAS));
  return PLANTILLAS_PREDETERMINADAS;
};

export const guardarPlantillaMapa = (plantilla: PlantillaRecintoMaestro): PlantillaRecintoMaestro[] => {
  const actuales = obtenerPlantillasMapas();
  const filtradas = actuales.filter((p) => p.id !== plantilla.id);
  const nuevaLista = [plantilla, ...filtradas];
  localStorage.setItem('biotickets_master_map_library', JSON.stringify(nuevaLista));
  return nuevaLista;
};

export const eliminarPlantillaMapa = (id: string): PlantillaRecintoMaestro[] => {
  const actuales = obtenerPlantillasMapas();
  const nuevaLista = actuales.filter((p) => p.id !== id);
  localStorage.setItem('biotickets_master_map_library', JSON.stringify(nuevaLista));
  return nuevaLista;
};
