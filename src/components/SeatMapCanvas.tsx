import React, { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import { MapaRecinto, AsientoItem, Evento } from '../types';
import {
  unidadesFijas,
  resolverUnidad,
  zonasVendibles,
  idConDia,
  sufijoDia,
  diasDelEvento,
  esMultidia,
  enConflicto,
  Unidad,
} from '../../shared/unidades.js';
import { ZoomIn, ZoomOut, RotateCcw, Hand, MousePointer, Crown, Calendar, Info } from 'lucide-react';

interface DisponibilidadZona {
  aforo: number;
  vendidas: number;
  bloqueadas: number;
  disponibles: number;
}

interface SeatMapCanvasProps {
  mapa: MapaRecinto;
  evento: Evento;
  asientosSeleccionados: AsientoItem[];
  idsVendidos: string[];
  /** Asientos retenidos por OTRAS personas. Los tuyos van en asientosSeleccionados. */
  idsBloqueados: string[];
  onToggleAsiento: (asiento: AsientoItem) => void;
  diaFeriaSeleccionado?: number;
  onCambiarDiaFeria?: (dia: number) => void;
  disponibilidadZonas?: Record<string, DisponibilidadZona>;
  ventaAbierta?: boolean;
}

type EstadoUnidad = 'libre' | 'mio' | 'vendido' | 'bloqueado';
type Forma = 'rect' | 'circulo' | 'elipse';

interface Objetivo {
  key: string;
  forma: Forma;
  x: number;
  y: number;
  ancho: number;
  alto: number;
  categoria: string;
  tipo: 'FILA' | 'PALCO' | 'MESA' | 'ZONA';
  asiento: AsientoItem | null;
  etiqueta: string;
  texto: string;
  fuente: number;
  color: string;
  capacidad: number;
  precio: number;
  zona?: { id: string; nombre: string; aforo: number; general: boolean };
}

type Decor =
  | { t: 'marco'; x: number; y: number; ancho: number; alto: number; color: string; categoria: string }
  | { t: 'texto'; x: number; y: number; texto: string; color: string; size: number; align: CanvasTextAlign; categoria: string };

const ANCHO = 1600;
const ALTO_MIN = 1000;
const ZOOM_MIN = 0.5;
const ZOOM_MAX = 4;

const aAsientoItem = (u: Unidad): AsientoItem => ({
  id: u.id,
  numero: u.numero,
  tipo: u.tipo,
  precioBase: u.precioBase,
  filaNombre: u.filaNombre,
  mesaId: u.mesaId,
  palcoId: u.palcoId,
  zonaId: u.zonaId,
  sillaIndex: u.sillaIndex,
  diaFeria: u.diaFeria,
  modoVenta: u.modoVenta,
});

/** Calcula la posición de todas las localidades. Las filas (butacas) no traen coordenadas: se colocan bajo el resto del recinto. */
export function construirLayout(mapa: MapaRecinto, evento: Evento, dia: number, unidades: Map<string, Unidad>) {
  const objetivos: Objetivo[] = [];
  const decor: Decor[] = [];
  let fondo = 0;
  const unidad = (base: string) => unidades.get(idConDia(evento, dia, base));

  // Zonas de pie
  for (const z of zonasVendibles(mapa).filter((q) => !q.general)) {
    const zx = z.x ?? 170, zy = z.y ?? 65, zw = z.ancho ?? 560, zh = z.alto ?? 50;
    fondo = Math.max(fondo, zy + zh);
    objetivos.push({
      key: `zona-${z.id}`, forma: 'rect', x: zx, y: zy, ancho: zw, alto: zh, categoria: z.nombre.trim(), tipo: 'ZONA', asiento: null,
      etiqueta: `${z.nombre} (de pie)`, texto: z.nombre, fuente: 15, color: z.color || '#38bdf8', capacidad: z.aforo, precio: z.precio,
      zona: { id: z.id, nombre: z.nombre, aforo: z.aforo, general: false },
    });
  }

  // Palcos
  for (const p of mapa.palcos ?? []) {
    const isSilla = Boolean((p as any).isSillaSuelta);
    const px = p.x ?? 100, py = p.y ?? 100;
    const pw = p.ancho ?? (isSilla ? 34 : 150), ph = p.alto ?? (isSilla ? 34 : 85);
    fondo = Math.max(fondo, py + ph);
    const color = (p as any).color || (isSilla ? '#38bdf8' : '#eab308');
    const num = String((p as any).numero || p.id.replace(/\D/g, '') || '1');
    const modo = p.modoVenta ?? 'COMPLETO';
    const total = Math.max(1, (p.capacidad || 0) + (p.sillasAdicionales || 0));

    if (modo === 'COMPLETO') {
      const u = unidad(`${p.id}-FULL`);
      if (!u) continue;
      objetivos.push({
        key: u.id, forma: isSilla ? 'circulo' : 'rect', x: px, y: py, ancho: pw, alto: ph, categoria: p.nombre.trim(), tipo: 'PALCO',
        asiento: aAsientoItem(u), etiqueta: u.numero, texto: num, fuente: isSilla ? 12 : 24, color, capacidad: p.capacidad, precio: u.precioBase,
      });
      continue;
    }

    // Palco por sillas o por parejas: marco + una localidad por silla/pareja
    decor.push({ t: 'marco', x: px, y: py, ancho: pw, alto: ph, color, categoria: p.nombre.trim() });
    decor.push({ t: 'texto', x: px + pw / 2, y: py + 11, texto: /#\s*\d/.test(p.nombre) ? p.nombre : `${p.nombre} #${num}`, color, size: 11, align: 'center', categoria: p.nombre.trim() });
    const n = modo === 'PAREJAS' ? Math.floor(total / 2) : total;
    const prefijo = modo === 'PAREJAS' ? 'P' : 'S';
    const cols = Math.max(1, Math.min(n, Math.floor(pw / 36)));
    const filas = Math.ceil(n / cols);
    const celdaW = pw / cols;
    const celdaH = (ph - 22) / filas;
    const d = Math.max(14, Math.min(celdaW - 6, celdaH - 4, 30));
    for (let i = 0; i < n; i++) {
      const u = unidad(`${p.id}-${prefijo}${i + 1}`);
      if (!u) continue;
      const c = i % cols, r = Math.floor(i / cols);
      objetivos.push({
        key: u.id, forma: modo === 'PAREJAS' ? 'rect' : 'circulo',
        x: px + c * celdaW + (celdaW - (modo === 'PAREJAS' ? d * 1.5 : d)) / 2, y: py + 22 + r * celdaH + (celdaH - d) / 2,
        ancho: modo === 'PAREJAS' ? d * 1.5 : d, alto: d, categoria: p.nombre.trim(), tipo: 'PALCO', asiento: aAsientoItem(u), etiqueta: u.numero,
        texto: String(i + 1), fuente: 11, color, capacidad: modo === 'PAREJAS' ? 2 : 1, precio: u.precioBase,
      });
    }
  }

  // Mesas (la mesa completa + una localidad por silla alrededor)
  for (const m of mapa.mesas ?? []) {
    const mx = m.x ?? 300, my = m.y ?? 300;
    const mw = (m as any).ancho ?? m.tamano ?? 90, mh = (m as any).alto ?? m.tamano ?? 90;
    const color = (m as any).color || '#6366f1';
    const num = String((m as any).numero || m.id.replace(/\D/g, '') || '1');
    const cuadrada = m.forma === 'CUADRADA' || (m.forma as string) === 'RECTANGULAR';
    fondo = Math.max(fondo, my + mh + 26);
    const full = unidad(`${m.id}-FULL`);
    if (full) {
      objetivos.push({
        key: full.id, forma: cuadrada ? 'rect' : 'elipse', x: mx, y: my, ancho: mw, alto: mh, categoria: m.nombre.trim(), tipo: 'MESA',
        asiento: aAsientoItem(full), etiqueta: `${full.numero} (mesa completa)`, texto: num, fuente: 18, color, capacidad: m.sillas || 4, precio: full.precioBase,
      });
    }
    const n = Math.max(1, m.sillas || 1);
    for (let i = 0; i < n; i++) {
      const u = unidad(`${m.id}-S${i + 1}`);
      if (!u) continue;
      const ang = (2 * Math.PI * i) / n - Math.PI / 2;
      const cx = mx + mw / 2 + (mw / 2 + 13) * Math.cos(ang);
      const cy = my + mh / 2 + (mh / 2 + 13) * Math.sin(ang);
      objetivos.push({
        key: u.id, forma: 'circulo', x: cx - 9, y: cy - 9, ancho: 18, alto: 18, categoria: m.nombre.trim(), tipo: 'MESA', asiento: aAsientoItem(u),
        etiqueta: u.numero, texto: '', fuente: 9, color, capacidad: 1, precio: u.precioBase,
      });
    }
  }

  // Filas de butacas
  const inicioFilas = Math.max(fondo + 70, 140);
  (mapa.filas ?? []).forEach((f, idx) => {
    const n = Math.max(0, Math.floor(f.asientos || 0));
    if (n === 0) return;
    const color = f.color || '#6366f1';
    const paso = Math.min(36, 1400 / n);
    const r = Math.min(14, paso / 2 - 2);
    const x0 = (ANCHO - n * paso) / 2 + paso / 2;
    const y = inicioFilas + idx * 50 + (f.yOffset ?? 0);
    decor.push({ t: 'texto', x: x0 - paso / 2, y: y - r - 9, texto: f.nombre, color, size: 11, align: 'left', categoria: f.nombre.trim() });
    for (let i = 1; i <= n; i++) {
      const u = unidad(`${f.id}-${i}`);
      if (!u) continue;
      objetivos.push({
        key: u.id, forma: 'circulo', x: x0 + (i - 1) * paso - r, y: y - r, ancho: r * 2, alto: r * 2, categoria: f.nombre.trim(), tipo: 'FILA',
        asiento: aAsientoItem(u), etiqueta: u.numero, texto: r >= 10 ? String(i) : '', fuente: 10, color, capacidad: 1, precio: u.precioBase,
      });
    }
    fondo = Math.max(fondo, y + r + 14);
  });

  // Admisión general
  const gen = zonasVendibles(mapa).find((q) => q.general);
  if (gen) {
    const gy = fondo + 40;
    objetivos.push({
      key: 'zona-GEN', forma: 'rect', x: 300, y: gy, ancho: 1000, alto: 70, categoria: gen.nombre.trim(), tipo: 'ZONA', asiento: null,
      etiqueta: `${gen.nombre} (admisión general)`, texto: gen.nombre, fuente: 16, color: gen.color || '#38bdf8', capacidad: gen.aforo, precio: gen.precio,
      zona: { id: 'GEN', nombre: gen.nombre, aforo: gen.aforo, general: true },
    });
    fondo = gy + 70;
  }

  return { objetivos, decor, alto: Math.max(ALTO_MIN, Math.ceil(fondo + 70)) };
}

export const SeatMapCanvas: React.FC<SeatMapCanvasProps> = ({
  mapa,
  evento,
  asientosSeleccionados,
  idsVendidos,
  idsBloqueados,
  onToggleAsiento,
  diaFeriaSeleccionado = 1,
  onCambiarDiaFeria,
  disponibilidadZonas,
  ventaAbierta = true,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const contenedorRef = useRef<HTMLDivElement | null>(null);
  const imgFondoRef = useRef<HTMLImageElement | null>(null);
  const [imgLista, setImgLista] = useState(0);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [herramienta, setHerramienta] = useState<'seleccionar' | 'pan'>('seleccionar');
  const [filtroCategoria, setFiltroCategoria] = useState<string>('TODOS');
  const [hover, setHover] = useState<{ o: Objetivo; x: number; y: number } | null>(null);
  const [foco, setFoco] = useState<number | null>(null);
  const [anuncio, setAnuncio] = useState('');
  const [aviso, setAviso] = useState('');
  const pendienteAnuncio = useRef(false);
  const temporizadorAviso = useRef<number | undefined>(undefined);
  const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;

  const dia = esMultidia(evento) ? Math.min(Math.max(1, diaFeriaSeleccionado), diasDelEvento(evento)) : 1;
  const unidades = useMemo(() => new Map(unidadesFijas(evento, mapa, dia).map((u) => [u.id, u])), [evento, mapa, dia]);
  const layout = useMemo(() => construirLayout(mapa, evento, dia, unidades), [mapa, evento, dia, unidades]);
  const { objetivos, decor, alto } = layout;
  const navegables = useMemo(() => objetivos.filter((o) => o.asiento || o.zona), [objetivos]);

  const vendidos = useMemo(() => new Set(idsVendidos), [idsVendidos]);
  const bloqueados = useMemo(() => new Set(idsBloqueados), [idsBloqueados]);
  const mios = useMemo(() => new Set(asientosSeleccionados.map((a) => a.id)), [asientosSeleccionados]);

  const sufijo = sufijoDia(evento, dia);

  /** Estado de una localidad (para las zonas: cuántas quedan disponibles). */
  const estadoDe = useCallback(
    (o: Objetivo): { estado: EstadoUnidad; disponibles?: number; mias?: number } => {
      if (o.zona) {
        const mias = asientosSeleccionados.filter((a) => a.zonaId === o.zona!.id && (a.diaFeria ?? 1) === dia).length;
        const d = disponibilidadZonas?.[o.zona.id + sufijo];
        let disponibles: number;
        if (d) disponibles = d.disponibles;
        else {
          const pref = `ZP-${o.zona.id}:`;
          const ocupadas = [...vendidos, ...bloqueados].filter((id) => id.startsWith(pref) && id.endsWith(sufijo)).length;
          disponibles = Math.max(0, o.zona.aforo - ocupadas);
        }
        if (mias > 0) return { estado: 'mio', disponibles: Math.max(0, disponibles - mias), mias };
        return { estado: disponibles <= 0 ? 'vendido' : 'libre', disponibles, mias: 0 };
      }
      const id = o.asiento!.id;
      if (mios.has(id)) return { estado: 'mio' };
      if (vendidos.has(id)) return { estado: 'vendido' };
      if (bloqueados.has(id)) return { estado: 'bloqueado' };
      return { estado: 'libre' };
    },
    [asientosSeleccionados, disponibilidadZonas, vendidos, bloqueados, mios, dia, sufijo]
  );

  const categorias = useMemo(() => ['TODOS', ...Array.from(new Set(objetivos.map((o) => o.categoria)))], [objetivos]);
  useEffect(() => {
    if (!categorias.includes(filtroCategoria)) setFiltroCategoria('TODOS');
  }, [categorias, filtroCategoria]);

  // Imagen de fondo
  useEffect(() => {
    if (!mapa.imagenFondo) {
      imgFondoRef.current = null;
      setImgLista((n) => n + 1);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imgFondoRef.current = img;
      setImgLista((n) => n + 1);
    };
    img.onerror = () => {
      imgFondoRef.current = null;
      setImgLista((n) => n + 1);
    };
    img.src = mapa.imagenFondo;
  }, [mapa.imagenFondo]);

  const limitarPan = useCallback(
    (p: { x: number; y: number }, z: number) => ({
      x: Math.min(ANCHO * 0.75, Math.max(ANCHO * 0.25 - ANCHO * z, p.x)),
      y: Math.min(alto * 0.75, Math.max(alto * 0.25 - alto * z, p.y)),
    }),
    [alto]
  );

  /** Cambia el zoom manteniendo fijo el punto (cx, cy) del plano base. */
  const zoomEn = useCallback(
    (nuevo: number, cx = ANCHO / 2, cy = alto / 2) => {
      const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, nuevo));
      setPan((p) => {
        const vx = (cx - p.x) / zoom;
        const vy = (cy - p.y) / zoom;
        return limitarPan({ x: cx - vx * z, y: cy - vy * z }, z);
      });
      setZoom(z);
    },
    [zoom, alto, limitarPan]
  );

  // ───── Dibujado ─────
  const dibujar = useCallback(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, ANCHO, alto);
    ctx.fillStyle = '#060913';
    ctx.fillRect(0, 0, ANCHO, alto);
    ctx.save();
    ctx.translate(pan.x, pan.y);
    ctx.scale(zoom, zoom);

    if (imgFondoRef.current) {
      ctx.save();
      ctx.globalAlpha = mapa.imagenFondoOpacidad ?? 0.75;
      ctx.drawImage(imgFondoRef.current, 0, 0, ANCHO, ALTO_MIN);
      ctx.restore();
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,0.04)';
      ctx.lineWidth = 1 / zoom;
      for (let x = -600; x < 2200; x += 40) { ctx.beginPath(); ctx.moveTo(x, -600); ctx.lineTo(x, alto + 600); ctx.stroke(); }
      for (let y = -600; y < alto + 600; y += 40) { ctx.beginPath(); ctx.moveTo(-600, y); ctx.lineTo(2200, y); ctx.stroke(); }
    }

    // Escenario
    const sw = 720, sx = (ANCHO - sw) / 2;
    const g = ctx.createLinearGradient(sx, 20, sx + sw, 75);
    g.addColorStop(0, '#1e1b4b'); g.addColorStop(0.5, '#4338ca'); g.addColorStop(1, '#312e81');
    ctx.save();
    ctx.fillStyle = g; ctx.strokeStyle = '#818cf8'; ctx.lineWidth = 2.5; ctx.shadowColor = '#6366f1'; ctx.shadowBlur = 15;
    ctx.beginPath(); ctx.roundRect(sx, 20, sw, 50, 12); ctx.fill(); ctx.stroke();
    ctx.shadowBlur = 0; ctx.fillStyle = '#fff'; ctx.font = 'bold 14px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    (ctx as any).letterSpacing = '3px';
    ctx.fillText('★ ESCENARIO PRINCIPAL ★', ANCHO / 2, 45);
    (ctx as any).letterSpacing = '0px';
    ctx.restore();

    const atenuado = (cat: string) => filtroCategoria !== 'TODOS' && cat !== filtroCategoria;

    // Decoración (marcos de palco, rótulos de fila)
    for (const d of decor) {
      const at = atenuado(d.categoria);
      ctx.save();
      if (d.t === 'marco') {
        ctx.strokeStyle = at ? 'rgba(255,255,255,0.12)' : d.color;
        ctx.fillStyle = at ? 'rgba(0,0,0,0.3)' : `${d.color}14`;
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.roundRect(d.x, d.y, d.ancho, d.alto, 8); ctx.fill(); ctx.stroke();
      } else {
        ctx.fillStyle = at ? '#475569' : d.color;
        ctx.font = `bold ${d.size}px system-ui, sans-serif`;
        ctx.textAlign = d.align; ctx.textBaseline = 'middle';
        ctx.fillText(d.texto, d.x, d.y);
      }
      ctx.restore();
    }

    // Localidades
    objetivos.forEach((o) => {
      const { estado, disponibles, mias } = estadoDe(o);
      const at = atenuado(o.categoria);
      const cx = o.x + o.ancho / 2, cy = o.y + o.alto / 2;
      const esZona = Boolean(o.zona);
      ctx.save();
      ctx.beginPath();
      if (o.forma === 'circulo') ctx.arc(cx, cy, o.ancho / 2, 0, Math.PI * 2);
      else if (o.forma === 'elipse') ctx.ellipse(cx, cy, o.ancho / 2, o.alto / 2, 0, 0, Math.PI * 2);
      else ctx.roundRect(o.x, o.y, o.ancho, o.alto, esZona ? 10 : 7);

      if (estado === 'mio') {
        ctx.fillStyle = 'rgba(16,185,129,0.85)'; ctx.strokeStyle = '#10b981'; ctx.lineWidth = 3; ctx.shadowColor = '#10b981'; ctx.shadowBlur = 12;
      } else if (estado === 'vendido') {
        ctx.fillStyle = 'rgba(51,65,85,0.88)'; ctx.strokeStyle = '#475569'; ctx.lineWidth = 1.5;
      } else if (estado === 'bloqueado') {
        ctx.fillStyle = 'rgba(100,116,139,0.45)'; ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]);
      } else {
        ctx.fillStyle = at ? 'rgba(0,0,0,0.4)' : `${o.color}${esZona ? '26' : '22'}`;
        ctx.strokeStyle = at ? 'rgba(255,255,255,0.15)' : o.color;
        ctx.lineWidth = esZona ? 1.8 : 2;
      }
      ctx.fill(); ctx.stroke();
      ctx.setLineDash([]); ctx.shadowBlur = 0;

      if (hover?.o.key === o.key && estado !== 'vendido') {
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 2.5; ctx.stroke();
      }
      const enFoco = foco !== null && navegables[foco]?.key === o.key;
      if (enFoco) {
        ctx.save();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.setLineDash([6, 4]);
        ctx.beginPath();
        if (o.forma === 'circulo') ctx.arc(cx, cy, o.ancho / 2 + 5, 0, Math.PI * 2);
        else ctx.roundRect(o.x - 5, o.y - 5, o.ancho + 10, o.alto + 10, 10);
        ctx.stroke();
        ctx.restore();
      }

      const colorTexto = estado === 'vendido' || estado === 'bloqueado' ? '#94a3b8' : estado === 'mio' ? '#ffffff' : at ? '#64748b' : esZona ? '#ffffff' : o.color;
      ctx.fillStyle = colorTexto;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (esZona) {
        ctx.font = `bold ${o.fuente}px system-ui, sans-serif`;
        ctx.fillText(o.texto, cx, cy - (o.alto > 40 ? 8 : 0), o.ancho - 20);
        if (o.alto > 40) {
          ctx.font = '600 12px system-ui, sans-serif';
          const txt = estado === 'vendido' ? 'AGOTADO' : `${disponibles} disponibles${mias ? ` · ${mias} elegidas` : ''}`;
          ctx.fillText(txt, cx, cy + 12, o.ancho - 20);
        } else if (mias) {
          ctx.font = '700 12px system-ui, sans-serif';
          ctx.fillText(`×${mias}`, o.x + o.ancho - 22, cy);
        }
      } else if (o.texto) {
        ctx.font = `bold ${o.fuente}px system-ui, sans-serif`;
        ctx.fillText(o.texto, cx, cy, o.ancho - 4);
      }
      ctx.restore();
    });
    ctx.restore();
  }, [alto, dpr, pan, zoom, mapa.imagenFondoOpacidad, decor, objetivos, estadoDe, filtroCategoria, hover, foco, navegables, imgLista]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.width = Math.round(ANCHO * dpr);
      canvas.height = Math.round(alto * dpr);
    }
  }, [alto, dpr]);

  useEffect(() => {
    const id = requestAnimationFrame(dibujar);
    return () => cancelAnimationFrame(id);
  }, [dibujar, alto, dpr]);

  // Zoom con Ctrl/⌘ + rueda (o gesto de pellizco del trackpad). Listener nativo no pasivo para poder cancelar el scroll de la página.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return; // sin Ctrl la rueda sigue haciendo scroll de la página
      e.preventDefault();
      const r = canvas.getBoundingClientRect();
      const cx = ((e.clientX - r.left) / r.width) * ANCHO;
      const cy = ((e.clientY - r.top) / r.height) * alto;
      zoomEn(zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12), cx, cy);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, [zoom, alto, zoomEn]);

  // ───── Interacción ─────
  const aVirtual = (clientX: number, clientY: number) => {
    const r = canvasRef.current!.getBoundingClientRect();
    const bx = ((clientX - r.left) / r.width) * ANCHO;
    const by = ((clientY - r.top) / r.height) * alto;
    return { bx, by, x: (bx - pan.x) / zoom, y: (by - pan.y) / zoom };
  };

  const objetivoEn = (vx: number, vy: number): Objetivo | null => {
    const holgura = 5 / zoom;
    for (let i = objetivos.length - 1; i >= 0; i--) {
      const o = objetivos[i];
      if (!o.asiento && !o.zona) continue;
      const cx = o.x + o.ancho / 2, cy = o.y + o.alto / 2;
      if (o.forma === 'circulo') {
        if (Math.hypot(vx - cx, vy - cy) <= o.ancho / 2 + holgura) return o;
      } else if (o.forma === 'elipse') {
        const a = o.ancho / 2 + holgura, b = o.alto / 2 + holgura;
        if (((vx - cx) / a) ** 2 + ((vy - cy) / b) ** 2 <= 1) return o;
      } else if (vx >= o.x - holgura && vx <= o.x + o.ancho + holgura && vy >= o.y - holgura && vy <= o.y + o.alto + holgura) return o;
    }
    return null;
  };

  const alElegir = (o: Objetivo, quitar = false) => {
    if (!ventaAbierta) return;
    if (o.zona) {
      const z = o.zona;
      const mias = asientosSeleccionados.filter((a) => a.zonaId === z.id && (a.diaFeria ?? 1) === dia);
      if (quitar) {
        if (mias.length) onToggleAsiento(mias[mias.length - 1]);
        return;
      }
      const usados = new Set<string>([...idsVendidos, ...idsBloqueados, ...asientosSeleccionados.map((a) => a.id)]);
      let k = 1;
      while (k <= z.aforo && usados.has(`ZP-${z.id}:${k}${sufijo}`)) k++;
      if (k > z.aforo) return;
      const u = resolverUnidad(evento, mapa, `ZP-${z.id}:${k}${sufijo}`);
      if (u) onToggleAsiento(aAsientoItem(u));
      return;
    }
    if (!o.asiento) return;
    const { estado } = estadoDe(o);
    if (estado === 'vendido' || estado === 'bloqueado') return;
    if (estado === 'libre') {
      const u = unidades.get(o.asiento.id) ?? null;
      if (u && asientosSeleccionados.some((a) => enConflicto(u, unidades.get(a.id) ?? null))) {
        const msg = 'No puedes combinar la mesa o palco completo con sillas sueltas de la misma mesa o palco. Quita antes la otra selección.';
        setAviso(msg);
        setAnuncio(msg);
        window.clearTimeout(temporizadorAviso.current);
        temporizadorAviso.current = window.setTimeout(() => setAviso(''), 5000);
        return;
      }
    }
    onToggleAsiento(o.asiento);
  };

  const punteros = useRef(new Map<number, { x: number; y: number }>());
  const gesto = useRef({ movido: false, x0: 0, y0: 0, pan0: { x: 0, y: 0 }, dist0: 0, zoom0: 1, c0: { x: 0, y: 0 }, pinch: false });

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    (e.currentTarget as HTMLCanvasElement).setPointerCapture?.(e.pointerId);
    punteros.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesto.current;
    if (punteros.current.size === 2) {
      const [a, b] = [...punteros.current.values()];
      const c = aVirtual((a.x + b.x) / 2, (a.y + b.y) / 2);
      Object.assign(g, { pinch: true, movido: true, dist0: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom0: zoom, pan0: { ...pan }, c0: { x: c.bx, y: c.by } });
    } else {
      Object.assign(g, { pinch: false, movido: false, x0: e.clientX, y0: e.clientY, pan0: { ...pan } });
    }
    setHover(null);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = gesto.current;
    if (punteros.current.has(e.pointerId)) punteros.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (g.pinch && punteros.current.size >= 2) {
      const [a, b] = [...punteros.current.values()];
      const z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, g.zoom0 * (Math.hypot(a.x - b.x, a.y - b.y) / g.dist0)));
      const c = aVirtual((a.x + b.x) / 2, (a.y + b.y) / 2);
      const vx = (g.c0.x - g.pan0.x) / g.zoom0, vy = (g.c0.y - g.pan0.y) / g.zoom0;
      setZoom(z);
      setPan(limitarPan({ x: c.bx - vx * z, y: c.by - vy * z }, z));
      return;
    }
    if (punteros.current.has(e.pointerId)) {
      const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
      if (!g.movido && Math.hypot(dx, dy) > 6) g.movido = true;
      if (g.movido) {
        const r = canvasRef.current!.getBoundingClientRect();
        setPan(limitarPan({ x: g.pan0.x + dx * (ANCHO / r.width), y: g.pan0.y + dy * (alto / r.height) }, zoom));
      }
      return;
    }
    if (e.pointerType === 'mouse') {
      const v = aVirtual(e.clientX, e.clientY);
      const o = objetivoEn(v.x, v.y);
      const cont = contenedorRef.current?.getBoundingClientRect();
      if (o && cont) setHover({ o, x: e.clientX - cont.left, y: e.clientY - cont.top });
      else setHover(null);
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const g = gesto.current;
    const eraToque = punteros.current.has(e.pointerId) && !g.movido && !g.pinch && herramienta === 'seleccionar';
    punteros.current.delete(e.pointerId);
    if (punteros.current.size < 2) g.pinch = false;
    if (eraToque) {
      const v = aVirtual(e.clientX, e.clientY);
      const o = objetivoEn(v.x, v.y);
      if (o) {
        alElegir(o, e.shiftKey || e.altKey);
        const idx = navegables.findIndex((n) => n.key === o.key);
        if (idx >= 0) setFoco(idx);
      }
    }
  };

  const onPointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    punteros.current.delete(e.pointerId);
    gesto.current.pinch = false;
  };

  const textoEstado = (o: Objetivo) => {
    const { estado, disponibles, mias } = estadoDe(o);
    const precio = `${o.precio.toLocaleString('es-ES')} ${evento.moneda}`;
    const base = o.etiqueta;
    if (o.zona) return `${base}. ${disponibles} disponibles${mias ? `, ${mias} elegidas` : ''}. ${precio} por entrada.`;
    const e = { libre: 'disponible', mio: 'en tu selección', vendido: 'agotado', bloqueado: 'reservado por otra persona' }[estado];
    return `${base}. ${precio}. ${e}.`;
  };

  useEffect(() => {
    if (pendienteAnuncio.current && foco !== null && navegables[foco]) {
      pendienteAnuncio.current = false;
      setAnuncio(textoEstado(navegables[foco]));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asientosSeleccionados]);

  useEffect(() => () => window.clearTimeout(temporizadorAviso.current), []);

  const onKeyDown = (e: React.KeyboardEvent<HTMLCanvasElement>) => {
    if (navegables.length === 0) return;
    const ir = (n: number) => {
      const i = (n + navegables.length) % navegables.length;
      setFoco(i);
      setAnuncio(textoEstado(navegables[i]));
    };
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); ir((foco ?? -1) + 1); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { e.preventDefault(); ir((foco ?? 1) - 1); }
    else if (e.key === 'Home') { e.preventDefault(); ir(0); }
    else if (e.key === 'End') { e.preventDefault(); ir(navegables.length - 1); }
    else if ((e.key === 'Enter' || e.key === ' ') && foco !== null) {
      e.preventDefault();
      pendienteAnuncio.current = true;
      alElegir(navegables[foco]);
    } else if ((e.key === 'Backspace' || e.key === 'Delete') && foco !== null) {
      e.preventDefault();
      pendienteAnuncio.current = true;
      alElegir(navegables[foco], true);
    } else if (e.key === 'Escape') setFoco(null);
  };

  // Tarjetas de localidades generadas a partir del mapa real
  const tarjetas = useMemo(() => {
    const por = new Map<string, { categoria: string; tipo: string; color: string; desde: number; libres: number; total: number; capacidad: number }>();
    for (const o of objetivos) {
      if (!o.asiento && !o.zona) continue;
      const clave = o.categoria;
      const { estado, disponibles } = estadoDe(o);
      const t = por.get(clave) ?? { categoria: o.categoria, tipo: o.tipo, color: o.color, desde: Infinity, libres: 0, total: 0, capacidad: 0 };
      t.desde = Math.min(t.desde, o.precio);
      if (o.zona) { t.total += o.zona.aforo; t.libres += disponibles ?? 0; }
      else { t.total += 1; t.libres += estado === 'libre' || estado === 'mio' ? 1 : 0; }
      t.capacidad = Math.max(t.capacidad, o.capacidad);
      por.set(clave, t);
    }
    return [...por.values()].filter((t) => Number.isFinite(t.desde));
  }, [objetivos, estadoDe]);

  const etiquetaTipo: Record<string, string> = { PALCO: 'Palco', MESA: 'Mesa', FILA: 'Butacas', ZONA: 'De pie / general' };
  const cursor = herramienta === 'pan' ? 'grab' : hover ? 'pointer' : 'default';
  const permiteGestos = zoom > 1 || herramienta === 'pan';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
        <div>
          <span className="text-[10px] uppercase font-bold tracking-widest text-indigo-400 block mb-1">DISTRIBUCIÓN DEL RECINTO Y LOCALIDADES</span>
          <h3 className="text-xl font-black text-white">Mapa interactivo de asientos</h3>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-2xl bg-slate-900 border border-white/10">
          {categorias.map((cat) => (
            <button
              key={cat}
              onClick={() => setFiltroCategoria(cat)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                filtroCategoria === cat ? 'bg-gradient-to-r from-indigo-600 to-purple-600 text-white shadow-md' : 'text-slate-400 hover:text-white'
              }`}
            >
              {cat === 'TODOS' ? '★ Todas las zonas' : cat}
            </button>
          ))}
        </div>
      </div>

      {esMultidia(evento) && onCambiarDiaFeria && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-bold text-slate-400 flex items-center gap-1"><Calendar className="w-3.5 h-3.5" /> Día:</span>
          {Array.from({ length: diasDelEvento(evento) }, (_, i) => i + 1).map((d) => (
            <button
              key={d}
              onClick={() => onCambiarDiaFeria(d)}
              className={`px-3 py-1 rounded-xl text-xs font-bold border cursor-pointer ${dia === d ? 'bg-indigo-600 text-white border-indigo-400' : 'bg-slate-900 text-slate-300 border-white/10 hover:text-white'}`}
            >
              Día {d}
            </button>
          ))}
        </div>
      )}

      {!ventaAbierta && (
        <div role="status" className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-sm font-semibold flex items-center gap-2">
          <Info className="w-4 h-4 shrink-0" /> La venta de entradas para este evento está cerrada.
        </div>
      )}

      <div className="glass-panel p-3.5 rounded-2xl border border-white/10 flex flex-wrap justify-between items-center gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-bold">
          <div className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-md border-2 border-amber-400 bg-amber-400/10" /><span className="text-slate-200">Disponible</span></div>
          <div className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-md bg-emerald-500 shadow-[0_0_8px_#10b981]" /><span className="text-emerald-400">Tu selección</span></div>
          <div className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-md border border-dashed border-slate-400 bg-slate-500/40" /><span className="text-slate-300">Otra persona lo está comprando</span></div>
          <div className="flex items-center gap-1.5"><span className="w-3.5 h-3.5 rounded-md bg-slate-700 border border-slate-600" /><span className="text-slate-400">Agotado</span></div>
        </div>
        <div className="flex items-center bg-slate-900 border border-white/10 rounded-2xl p-1 gap-1">
          <button onClick={() => setHerramienta('seleccionar')} aria-pressed={herramienta === 'seleccionar'} className={`p-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${herramienta === 'seleccionar' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`} title="Seleccionar localidad" aria-label="Herramienta: seleccionar">
            <MousePointer className="w-4 h-4" />
          </button>
          <button onClick={() => setHerramienta('pan')} aria-pressed={herramienta === 'pan'} className={`p-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${herramienta === 'pan' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'}`} title="Mover el plano" aria-label="Herramienta: mover el plano">
            <Hand className="w-4 h-4" />
          </button>
          <button onClick={() => zoomEn(zoom - 0.25)} className="p-1.5 text-slate-400 hover:text-white cursor-pointer" aria-label="Alejar"><ZoomOut className="w-4 h-4" /></button>
          <span className="text-xs font-mono font-bold text-white px-1 min-w-[3rem] text-center">{Math.round(zoom * 100)}%</span>
          <button onClick={() => zoomEn(zoom + 0.25)} className="p-1.5 text-slate-400 hover:text-white cursor-pointer" aria-label="Acercar"><ZoomIn className="w-4 h-4" /></button>
          <button onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} className="p-1.5 text-slate-400 hover:text-white cursor-pointer" title="Restablecer vista" aria-label="Restablecer vista"><RotateCcw className="w-3.5 h-3.5" /></button>
        </div>
      </div>

      <div ref={contenedorRef} className="relative glass-panel p-2 rounded-3xl border border-white/10 bg-slate-950 flex flex-col items-center overflow-hidden">
        {hover && (
          <div
            className="absolute z-30 pointer-events-none p-3 rounded-2xl bg-slate-950/95 border border-indigo-400/50 shadow-2xl backdrop-blur-xl text-xs space-y-1 -translate-x-1/2 -translate-y-full mb-3"
            style={{ left: `${hover.x}px`, top: `${hover.y - 8}px` }}
          >
            {(() => {
              const { estado, disponibles } = estadoDe(hover.o);
              const ok = estado === 'libre' || estado === 'mio';
              return (
                <>
                  <div className="flex items-center gap-1.5">
                    <span className={`w-2 h-2 rounded-full ${ok ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'}`} />
                    <span className="font-bold text-white">{hover.o.etiqueta}</span>
                  </div>
                  {hover.o.capacidad > 1 && !hover.o.zona && (
                    <div className="text-[11px] text-slate-300">Capacidad: <strong className="text-amber-300">{hover.o.capacidad} personas</strong></div>
                  )}
                  {hover.o.zona && <div className="text-[11px] text-slate-300">Quedan <strong className="text-amber-300">{disponibles}</strong> de {hover.o.zona.aforo}</div>}
                  <div className="font-mono font-black text-sm text-emerald-400">
                    {hover.o.precio.toLocaleString('es-ES')} {evento.moneda}{hover.o.zona ? ' / entrada' : ''}
                  </div>
                  <div className="text-[9px] uppercase font-bold text-slate-400">
                    {estado === 'mio' ? (hover.o.zona ? '＋ Clic para añadir otra · Mayús+clic para quitar' : '✓ En tu selección · clic para quitar')
                      : estado === 'libre' ? '✓ Haz clic para seleccionar'
                      : estado === 'bloqueado' ? '⏳ Otra persona lo está comprando'
                      : '✕ Agotado'}
                  </div>
                </>
              );
            })()}
          </div>
        )}

        <canvas
          ref={canvasRef}
          width={ANCHO}
          height={alto}
          tabIndex={0}
          role="application"
          aria-label={`Mapa interactivo de asientos de ${evento.nombre}. Usa las flechas para moverte entre localidades, Intro para elegir y Suprimir para quitar.`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onPointerLeave={() => setHover(null)}
          onKeyDown={onKeyDown}
          onBlur={() => setFoco(null)}
          style={{ touchAction: permiteGestos ? 'none' : 'pan-y', cursor, width: '100%', height: 'auto', aspectRatio: `${ANCHO} / ${alto}` }}
          className="rounded-2xl max-w-full border border-white/5 select-none outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        />
        <div className="sr-only" aria-live="polite">{anuncio}</div>
        {aviso && (
          <div role="alert" className="w-full mt-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs font-semibold flex items-center gap-2">
            <Info className="w-4 h-4 shrink-0" /> {aviso}
          </div>
        )}

        <div className="w-full flex flex-wrap justify-between items-center gap-1 text-[10px] text-slate-500 pt-2 px-3">
          <span>Toca o haz clic en una localidad para reservarla. Pellizca o usa Ctrl + rueda para acercar; arrastra para moverte.</span>
        </div>
      </div>

      {tarjetas.length > 0 && (
        <div className="space-y-3 pt-2">
          <h4 className="text-xs font-bold text-indigo-300 uppercase tracking-wider flex items-center gap-1.5">
            <Crown className="w-4 h-4 text-amber-400" /> Localidades disponibles:
          </h4>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {tarjetas.slice(0, 9).map((t) => (
              <div key={t.categoria} className="glass-panel p-5 rounded-3xl border space-y-3 relative overflow-hidden" style={{ borderColor: `${t.color}55` }}>
                <div className="flex justify-between items-start gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] uppercase font-mono font-bold block" style={{ color: t.color }}>{etiquetaTipo[t.tipo] ?? t.tipo}</span>
                    <h5 className="text-base font-black text-white mt-0.5 truncate">{t.categoria}</h5>
                  </div>
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${t.libres > 0 ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30' : 'bg-slate-700/40 text-slate-400 border-slate-600'}`}>
                    {t.libres > 0 ? `${t.libres} libres` : 'Agotado'}
                  </span>
                </div>
                <div className="pt-2 border-t border-white/10 flex justify-between items-center">
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase block font-bold">{t.total > 1 ? 'Desde:' : 'Precio:'}</span>
                    <span className="text-lg font-black text-emerald-400 font-mono">{t.desde.toLocaleString('es-ES')} {evento.moneda}</span>
                  </div>
                  <button onClick={() => setFiltroCategoria(t.categoria)} className="px-3.5 py-1.5 rounded-xl text-white font-bold text-xs transition cursor-pointer hover:brightness-110" style={{ backgroundColor: t.color }}>
                    Ver en mapa
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
