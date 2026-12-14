import React, { useState, useRef } from 'react';
import {
  Plus, Trash2, Layers, LayoutGrid, CircleDot, Square,
  Move, RotateCcw, Image as ImageIcon, CheckCircle2, ArrowRight, ArrowLeft
} from 'lucide-react';

export interface StudioZone {
  id: string;
  name: string;
  color: string;
  zone_type: 'SEATED' | 'GENERAL';
  sell_whole_table?: boolean;
  base_price: number;
  service_fee_percent: number;
  service_fee_fixed: number;
  tax_percent: number;
  total_capacity: number;
}

export interface StudioSeat {
  id: string;
  zone_id: string;
  seat_type: 'SEAT' | 'TABLE_SEAT';
  table_group?: string;
  table_shape?: 'ROUND' | 'RECT';
  row_label?: string;
  seat_label: string;
  pos_x: number;
  pos_y: number;
  status: 'AVAILABLE' | 'BLOCKED' | 'RESERVED' | 'SOLD';
}

export interface StudioShape {
  id: string;
  type: 'STAGE' | 'GENERAL_ZONE' | 'LABEL';
  zone_id?: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
}

export interface MapCanvasData {
  width: number;
  height: number;
  backgroundImage?: string;
  seats: StudioSeat[];
  shapes: StudioShape[];
}

interface SeatMapStudioProps {
  zones: StudioZone[];
  mapData: MapCanvasData;
  onChange: (zones: StudioZone[], mapData: MapCanvasData) => void;
}

type StructureKind = 'ROUND_TABLES' | 'RECT_TABLES' | 'SEATED_ROWS' | 'GENERAL_AREA';

interface ZoneWizardDraft {
  id: string;
  name: string;
  color: string;
  structure: StructureKind;
  unitCount: number;     // Nº de palcos, mesas o filas (o aforo si es General)
  seatsPerUnit: number;  // Personas por palco/mesa o sillas por fila
  sellWholeTable: boolean;
  basePrice: number;
  feePercent: number;
  taxPercent: number;
}

const PRESET_COLORS = ['#0071E3', '#10B981', '#8B5CF6', '#F59E0B', '#EC4899', '#06B6D4'];

export const SeatMapStudio: React.FC<SeatMapStudioProps> = ({ zones, mapData, onChange }) => {
  // Paso 1: Configurar localidades mediante formulario | Paso 2: Ubicar/Arrastrar en el plano
  const [step, setStep] = useState<'WIZARD' | 'CANVAS'>(mapData.seats.length > 0 || mapData.shapes.length > 0 ? 'CANVAS' : 'WIZARD');

  const [drafts, setDrafts] = useState<ZoneWizardDraft[]>(() => {
    if (zones.length > 0) {
      return zones.map((z, idx) => ({
        id: z.id,
        name: z.name,
        color: z.color || PRESET_COLORS[idx % PRESET_COLORS.length],
        structure: z.zone_type === 'GENERAL' ? 'GENERAL_AREA' : (z.sell_whole_table ? 'ROUND_TABLES' : 'SEATED_ROWS'),
        unitCount: z.zone_type === 'GENERAL' ? (z.total_capacity || 100) : 4,
        seatsPerUnit: z.zone_type === 'GENERAL' ? 1 : 6,
        sellWholeTable: Boolean(z.sell_whole_table),
        basePrice: Number(z.base_price || 30),
        feePercent: Number(z.service_fee_percent || 10),
        taxPercent: Number(z.tax_percent || 21)
      }));
    }
    return [
      {
        id: `zone_${Date.now()}_1`,
        name: 'Palcos Diamante',
        color: '#0071E3',
        structure: 'ROUND_TABLES',
        unitCount: 4,
        seatsPerUnit: 6,
        sellWholeTable: true,
        basePrice: 120,
        feePercent: 10,
        taxPercent: 21
      },
      {
        id: `zone_${Date.now()}_2`,
        name: 'Zona General',
        color: '#10B981',
        structure: 'GENERAL_AREA',
        unitCount: 200,
        seatsPerUnit: 1,
        sellWholeTable: false,
        basePrice: 35,
        feePercent: 10,
        taxPercent: 21
      }
    ];
  });

  // Estado de arrastre fluido con referencias para no perder ningún píxel al soltar
  const svgRef = useRef<SVGSVGElement | null>(null);
  const draggingRef = useRef<{
    kind: 'SHAPE' | 'GROUP' | 'SEAT';
    key: string;
    lastSvgX: number;
    lastSvgY: number;
  } | null>(null);

  const [localMap, setLocalMap] = useState<MapCanvasData>(mapData);
  const localMapRef = useRef<MapCanvasData>(mapData);
  localMapRef.current = localMap;

  const [localZones, setLocalZones] = useState<StudioZone[]>(zones);
  const localZonesRef = useRef<StudioZone[]>(zones);
  localZonesRef.current = localZones;

  // Sincronizar si el padre carga un evento existente
  React.useEffect(() => {
    setLocalMap(mapData);
    setLocalZones(zones);
  }, [mapData, zones]);

  const addDraftZone = () => {
    const idx = drafts.length;
    setDrafts([
      ...drafts,
      {
        id: `zone_${Date.now()}_${idx}`,
        name: `Localidad ${idx + 1}`,
        color: PRESET_COLORS[idx % PRESET_COLORS.length],
        structure: 'SEATED_ROWS',
        unitCount: 3,
        seatsPerUnit: 8,
        sellWholeTable: false,
        basePrice: 45,
        feePercent: 10,
        taxPercent: 21
      }
    ]);
  };

  const updateDraft = (id: string, patch: Partial<ZoneWizardDraft>) => {
    setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)));
  };

  const removeDraft = (id: string) => {
    if (drafts.length <= 1) return;
    setDrafts((prev) => prev.filter((d) => d.id !== id));
  };

  // Construye automáticamente el plano ordenado a partir del formulario
  const buildMapFromWizard = () => {
    const builtZones: StudioZone[] = [];
    const builtSeats: StudioSeat[] = [];
    const builtShapes: StudioShape[] = [
      {
        id: 'stage_main',
        type: 'STAGE',
        label: 'ESCENARIO PRINCIPAL',
        x: 280,
        y: 24,
        width: 440,
        height: 58,
        color: '#1d1d1f'
      }
    ];

    let cursorY = 125;

    drafts.forEach((d, zIdx) => {
      const capacity = d.structure === 'GENERAL_AREA'
        ? Math.max(1, Number(d.unitCount))
        : Math.max(1, Number(d.unitCount)) * Math.max(1, Number(d.seatsPerUnit));

      builtZones.push({
        id: d.id,
        name: d.name,
        color: d.color,
        zone_type: d.structure === 'GENERAL_AREA' ? 'GENERAL' : 'SEATED',
        sell_whole_table: d.structure === 'ROUND_TABLES' || d.structure === 'RECT_TABLES' ? d.sellWholeTable : false,
        base_price: Number(d.basePrice || 0),
        service_fee_percent: Number(d.feePercent || 0),
        service_fee_fixed: 0,
        tax_percent: Number(d.taxPercent || 21),
        total_capacity: capacity
      });

      if (d.structure === 'GENERAL_AREA') {
        builtShapes.push({
          id: `gzone_${d.id}`,
          type: 'GENERAL_ZONE',
          zone_id: d.id,
          label: `${d.name.toUpperCase()} · Aforo: ${capacity} personas`,
          x: 200,
          y: cursorY,
          width: 600,
          height: 110,
          color: d.color
        });
        cursorY += 135;
      } else if (d.structure === 'ROUND_TABLES') {
        const tables = Math.max(1, Number(d.unitCount));
        const perTable = Math.max(2, Number(d.seatsPerUnit));
        const cols = Math.min(4, tables);
        const spacingX = 210;
        const startX = 500 - ((cols - 1) * spacingX) / 2;

        for (let t = 0; t < tables; t++) {
          const col = t % cols;
          const row = Math.floor(t / cols);
          const cx = startX + col * spacingX;
          const cy = cursorY + 45 + row * 145;
          const groupKey = `${d.id}_round_${t + 1}`;
          const tableTitle = `${d.name} #${t + 1}`;
          const radius = 38;

          for (let s = 0; s < perTable; s++) {
            const angle = (2 * Math.PI * s) / perTable - Math.PI / 2;
            builtSeats.push({
              id: `st_${d.id}_${t}_${s}_${Math.random().toString(36).slice(2, 5)}`,
              zone_id: d.id,
              seat_type: 'TABLE_SEAT',
              table_group: groupKey,
              table_shape: 'ROUND',
              row_label: tableTitle,
              seat_label: `${tableTitle} · Silla ${s + 1}`,
              pos_x: Math.round(cx + radius * Math.cos(angle)),
              pos_y: Math.round(cy + radius * Math.sin(angle)),
              status: 'AVAILABLE'
            });
          }
        }
        const totalTableRows = Math.ceil(tables / cols);
        cursorY += totalTableRows * 145 + 25;
      } else if (d.structure === 'RECT_TABLES') {
        const tables = Math.max(1, Number(d.unitCount));
        const perTable = Math.max(2, Number(d.seatsPerUnit));
        const topCount = Math.ceil(perTable / 2);
        const cols = Math.min(3, tables);
        const spacingX = 260;
        const startX = 500 - ((cols - 1) * spacingX) / 2;

        for (let t = 0; t < tables; t++) {
          const col = t % cols;
          const row = Math.floor(t / cols);
          const cx = startX + col * spacingX;
          const cy = cursorY + 40 + row * 120;
          const groupKey = `${d.id}_rect_${t + 1}`;
          const tableTitle = `${d.name} #${t + 1}`;

          for (let s = 0; s < perTable; s++) {
            const isTop = s < topCount;
            const idxInSide = isTop ? s : s - topCount;
            const sideTotal = isTop ? topCount : perTable - topCount;
            const offsetX = (idxInSide - (sideTotal - 1) / 2) * 32;
            const offsetY = isTop ? -24 : 24;

            builtSeats.push({
              id: `st_${d.id}_${t}_${s}_${Math.random().toString(36).slice(2, 5)}`,
              zone_id: d.id,
              seat_type: 'TABLE_SEAT',
              table_group: groupKey,
              table_shape: 'RECT',
              row_label: tableTitle,
              seat_label: `${tableTitle} · Silla ${s + 1}`,
              pos_x: Math.round(cx + offsetX),
              pos_y: Math.round(cy + offsetY),
              status: 'AVAILABLE'
            });
          }
        }
        const totalTableRows = Math.ceil(tables / cols);
        cursorY += totalTableRows * 120 + 25;
      } else {
        // Filas numeradas
        const rows = Math.max(1, Number(d.unitCount));
        const cols = Math.max(1, Number(d.seatsPerUnit));
        const spacingX = 32;
        const startX = 500 - ((cols - 1) * spacingX) / 2;

        for (let r = 0; r < rows; r++) {
          const rowLetter = String.fromCharCode(65 + ((zIdx * 5 + r) % 26));
          const groupKey = `${d.id}_row_${rowLetter}`;
          for (let s = 0; s < cols; s++) {
            builtSeats.push({
              id: `st_${d.id}_${r}_${s}_${Math.random().toString(36).slice(2, 5)}`,
              zone_id: d.id,
              seat_type: 'SEAT',
              table_group: groupKey,
              row_label: `Fila ${rowLetter}`,
              seat_label: `${rowLetter}-${s + 1}`,
              pos_x: Math.round(startX + s * spacingX),
              pos_y: Math.round(cursorY + r * 34),
              status: 'AVAILABLE'
            });
          }
        }
        cursorY += rows * 34 + 35;
      }
    });

    const finalHeight = Math.max(650, cursorY + 60);
    const nextMap: MapCanvasData = {
      width: 1000,
      height: finalHeight,
      backgroundImage: localMap.backgroundImage,
      seats: builtSeats,
      shapes: builtShapes
    };

    setLocalZones(builtZones);
    setLocalMap(nextMap);
    onChange(builtZones, nextMap);
    setStep('CANVAS');
  };

  // Conversión exacta de píxeles de pantalla a coordenadas del viewBox SVG
  const clientToSvg = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = clientX;
    pt.y = clientY;
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const transformed = pt.matrixTransform(ctm.inverse());
    return { x: transformed.x, y: transformed.y };
  };

  const handlePointerDown = (
    e: React.PointerEvent,
    kind: 'SHAPE' | 'GROUP' | 'SEAT',
    key: string
  ) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const pt = clientToSvg(e.clientX, e.clientY);
    draggingRef.current = { kind, key, lastSvgX: pt.x, lastSvgY: pt.y };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const drag = draggingRef.current;
    if (!drag) return;
    const pt = clientToSvg(e.clientX, e.clientY);
    const dx = pt.x - drag.lastSvgX;
    const dy = pt.y - drag.lastSvgY;
    if (Math.abs(dx) < 0.2 && Math.abs(dy) < 0.2) return;

    drag.lastSvgX = pt.x;
    drag.lastSvgY = pt.y;

    setLocalMap((prev) => {
      if (drag.kind === 'SHAPE') {
        return {
          ...prev,
          shapes: prev.shapes.map((sh) =>
            sh.id === drag.key ? { ...sh, x: Math.round(sh.x + dx), y: Math.round(sh.y + dy) } : sh
          )
        };
      }
      if (drag.kind === 'GROUP') {
        return {
          ...prev,
          seats: prev.seats.map((st) =>
            st.table_group === drag.key
              ? { ...st, pos_x: Math.round(st.pos_x + dx), pos_y: Math.round(st.pos_y + dy) }
              : st
          )
        };
      }
      return {
        ...prev,
        seats: prev.seats.map((st) =>
          st.id === drag.key
            ? { ...st, pos_x: Math.round(st.pos_x + dx), pos_y: Math.round(st.pos_y + dy) }
            : st
        )
      };
    });
  };

  const handlePointerUp = () => {
    if (draggingRef.current) {
      draggingRef.current = null;
      onChange(localZonesRef.current, localMapRef.current);
    }
  };

  const handleBackgroundUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const next = { ...localMapRef.current, backgroundImage: reader.result as string };
      setLocalMap(next);
      onChange(localZonesRef.current, next);
    };
    reader.readAsDataURL(file);
  };

  // Agrupar mesas para dibujar su tablero central (redondo o rectangular) debajo de las sillas
  const tableCenters = React.useMemo(() => {
    const groups = new Map<string, { seats: StudioSeat[]; shape: 'ROUND' | 'RECT'; label: string; color: string }>();
    for (const s of localMap.seats) {
      if (s.seat_type === 'TABLE_SEAT' && s.table_group) {
        const z = localZones.find((zn) => zn.id === s.zone_id);
        const existing = groups.get(s.table_group);
        if (existing) {
          existing.seats.push(s);
        } else {
          groups.set(s.table_group, {
            seats: [s],
            shape: s.table_shape || 'ROUND',
            label: s.row_label || 'Mesa',
            color: z?.color || '#0071E3'
          });
        }
      }
    }
    return Array.from(groups.entries()).map(([groupKey, info]) => {
      const avgX = info.seats.reduce((acc, s) => acc + s.pos_x, 0) / info.seats.length;
      const avgY = info.seats.reduce((acc, s) => acc + s.pos_y, 0) / info.seats.length;
      return { groupKey, avgX, avgY, ...info };
    });
  }, [localMap.seats, localZones]);

  return (
    <div className="bg-white border border-[#d2d2d7] rounded-[24px] p-6 space-y-5 text-[#1d1d1f] shadow-sm">
      {/* Cabecera de navegación entre Formulario de Localidades y Lienzo Visual */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#d2d2d7] pb-4">
        <div>
          <h3 className="text-base font-extrabold text-[#1d1d1f]">
            Configuración de Localidades y Plano del Recinto
          </h3>
          <p className="text-xs text-[#86868b]">
            1. Define zonas, palcos, mesas y personas · 2. Arrastra y ubica cada bloque en el mapa
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => setStep('WIZARD')}
            className={`px-3.5 py-2 rounded-xl font-bold flex items-center gap-1.5 transition ${
              step === 'WIZARD' ? 'bg-[#0071e3] text-white' : 'bg-[#f5f5f7] text-[#1d1d1f]'
            }`}
          >
            <Layers className="w-4 h-4" /> 1. Formulario de Zonas ({drafts.length})
          </button>
          <button
            type="button"
            onClick={() => setStep('CANVAS')}
            className={`px-3.5 py-2 rounded-xl font-bold flex items-center gap-1.5 transition ${
              step === 'CANVAS' ? 'bg-[#0071e3] text-white' : 'bg-[#f5f5f7] text-[#1d1d1f]'
            }`}
          >
            <Move className="w-4 h-4" /> 2. Ubicar en el Mapa ({localMap.seats.length} plazas)
          </button>
        </div>
      </div>

      {/* PASO 1: FORMULARIO GUIADO DE ZONAS, PALCOS, MESAS Y PERSONAS */}
      {step === 'WIZARD' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-bold text-[#1d1d1f]">
              ¿Cuántas localidades o zonas tendrá tu evento? ({drafts.length} configuradas)
            </p>
            <button
              type="button"
              onClick={addDraftZone}
              className="bg-[#f5f5f7] hover:bg-slate-200 border border-[#d2d2d7] text-[#1d1d1f] text-xs font-bold px-3.5 py-2 rounded-xl flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4 text-[#0071e3]" /> Añadir Otra Zona
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {drafts.map((d, index) => {
              const totalPeople = d.structure === 'GENERAL_AREA'
                ? d.unitCount
                : d.unitCount * d.seatsPerUnit;

              return (
                <div
                  key={d.id}
                  className="bg-[#fbfbfd] border border-[#d2d2d7] rounded-2xl p-4 space-y-3 text-xs relative"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={d.color}
                        onChange={(e) => updateDraft(d.id, { color: e.target.value })}
                        className="w-7 h-7 rounded-lg cursor-pointer border-0"
                      />
                      <span className="font-extrabold text-[#0071e3]">ZONA {index + 1}</span>
                    </div>
                    {drafts.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeDraft(d.id)}
                        className="text-rose-600 hover:bg-rose-50 p-1.5 rounded-lg"
                        title="Eliminar zona"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[#86868b] font-semibold block mb-1">Nombre de la Localidad *</label>
                      <input
                        type="text"
                        value={d.name}
                        onChange={(e) => updateDraft(d.id, { name: e.target.value })}
                        placeholder="Ej: Palcos VIP, Platea..."
                        className="w-full bg-white border border-[#d2d2d7] rounded-xl px-3 py-2 font-bold"
                      />
                    </div>

                    <div>
                      <label className="text-[#86868b] font-semibold block mb-1">Tipo de Distribución *</label>
                      <select
                        value={d.structure}
                        onChange={(e) => updateDraft(d.id, { structure: e.target.value as StructureKind })}
                        className="w-full bg-white border border-[#d2d2d7] rounded-xl px-3 py-2 font-bold"
                      >
                        <option value="ROUND_TABLES">Palcos / Mesas Redondas</option>
                        <option value="RECT_TABLES">Mesas Rectangulares</option>
                        <option value="SEATED_ROWS">Sillas Numeradas por Filas</option>
                        <option value="GENERAL_AREA">Zona General / De Pie (Sin silla)</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5 bg-white p-3 rounded-xl border border-[#d2d2d7]">
                    {d.structure === 'GENERAL_AREA' ? (
                      <div className="col-span-2">
                        <label className="text-[#86868b] font-semibold block mb-1">
                          Aforo máximo de personas en esta zona:
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={d.unitCount}
                          onChange={(e) => updateDraft(d.id, { unitCount: Number(e.target.value) })}
                          className="w-full bg-[#f5f5f7] border border-[#d2d2d7] rounded-xl px-3 py-2 font-extrabold"
                        />
                      </div>
                    ) : (
                      <>
                        <div>
                          <label className="text-[#86868b] font-semibold block mb-1">
                            {d.structure === 'SEATED_ROWS' ? '¿Cuántas filas?' : '¿Cuántos palcos / mesas?'}
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={40}
                            value={d.unitCount}
                            onChange={(e) => updateDraft(d.id, { unitCount: Number(e.target.value) })}
                            className="w-full bg-[#f5f5f7] border border-[#d2d2d7] rounded-xl px-3 py-2 font-extrabold"
                          />
                        </div>
                        <div>
                          <label className="text-[#86868b] font-semibold block mb-1">
                            {d.structure === 'SEATED_ROWS' ? 'Sillas por cada fila:' : 'Personas por mesa:'}
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={50}
                            value={d.seatsPerUnit}
                            onChange={(e) => updateDraft(d.id, { seatsPerUnit: Number(e.target.value) })}
                            className="w-full bg-[#f5f5f7] border border-[#d2d2d7] rounded-xl px-3 py-2 font-extrabold"
                          />
                        </div>
                      </>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="text-[#86868b] font-semibold block mb-1">Precio Base (€)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={d.basePrice}
                        onChange={(e) => updateDraft(d.id, { basePrice: Number(e.target.value) })}
                        className="w-full bg-white border border-[#d2d2d7] rounded-xl px-2.5 py-1.5 font-bold"
                      />
                    </div>
                    <div>
                      <label className="text-[#86868b] font-semibold block mb-1">Gestión (%)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.1"
                        value={d.feePercent}
                        onChange={(e) => updateDraft(d.id, { feePercent: Number(e.target.value) })}
                        className="w-full bg-white border border-[#d2d2d7] rounded-xl px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <label className="text-[#86868b] font-semibold block mb-1">IVA (%)</label>
                      <input
                        type="number"
                        min={0}
                        step="0.1"
                        value={d.taxPercent}
                        onChange={(e) => updateDraft(d.id, { taxPercent: Number(e.target.value) })}
                        className="w-full bg-white border border-[#d2d2d7] rounded-xl px-2.5 py-1.5"
                      />
                    </div>
                  </div>

                  {(d.structure === 'ROUND_TABLES' || d.structure === 'RECT_TABLES') && (
                    <label className="flex items-center gap-2 text-[#1d1d1f] font-medium cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={d.sellWholeTable}
                        onChange={(e) => updateDraft(d.id, { sellWholeTable: e.target.checked })}
                      />
                      Vender palco/mesa completa ({d.seatsPerUnit} entradas juntas)
                    </label>
                  )}

                  <div className="pt-2 border-t border-[#d2d2d7] flex items-center justify-between text-[11px] font-bold">
                    <span className="text-[#86868b]">Aforo total de esta zona:</span>
                    <span className="text-[#0071e3]">{totalPeople} plazas</span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              onClick={buildMapFromWizard}
              className="bg-[#0071e3] hover:bg-blue-600 text-white font-extrabold px-6 py-3 rounded-2xl text-xs shadow-lg flex items-center gap-2 transition"
            >
              <span>Generar Localidades y Ubicar en el Mapa</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* PASO 2: LIENZO CON ARRASTRE FLUIDO DE PALCOS, FILAS Y ZONAS */}
      {step === 'CANVAS' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-[#f5f5f7] p-3 rounded-2xl border border-[#d2d2d7] text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setStep('WIZARD')}
                className="bg-white border border-[#d2d2d7] px-3 py-1.5 rounded-xl font-bold flex items-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Editar Zonas / Cantidades
              </button>

              <label className="bg-white border border-[#d2d2d7] px-3 py-1.5 rounded-xl font-bold flex items-center gap-1 cursor-pointer">
                <ImageIcon className="w-3.5 h-3.5 text-[#0071e3]" /> Subir Plano de Fondo
                <input type="file" accept="image/*" onChange={handleBackgroundUpload} className="hidden" />
              </label>
            </div>

            <span className="text-[#86868b] font-semibold">
              Arrastra cualquier palco, mesa, fila o el escenario con el ratón para colocarlo
            </span>
          </div>

          <div className="border border-[#d2d2d7] rounded-2xl overflow-hidden bg-[#fbfbfd]">
            <svg
              ref={svgRef}
              viewBox={`0 0 ${localMap.width || 1000} ${localMap.height || 650}`}
              className="w-full h-[520px] touch-none select-none"
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
            >
              {/* Cuadrícula guía sutil estilo estudio */}
              <defs>
                <pattern id="appleGrid" width="40" height="40" patternUnits="userSpaceOnUse">
                  <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#e5e5ea" strokeWidth="1" />
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#appleGrid)" />

              {localMap.backgroundImage && (
                <image
                  href={localMap.backgroundImage}
                  x="0"
                  y="0"
                  width={localMap.width || 1000}
                  height={localMap.height || 650}
                  opacity="0.35"
                />
              )}

              {/* Escenario y Zonas Generales */}
              {localMap.shapes.map((sh) => (
                <g
                  key={sh.id}
                  onPointerDown={(e) => handlePointerDown(e, 'SHAPE', sh.id)}
                  className="cursor-grab active:cursor-grabbing"
                >
                  <rect
                    x={sh.x}
                    y={sh.y}
                    width={sh.width}
                    height={sh.height}
                    rx={16}
                    fill={sh.color}
                    fillOpacity={sh.type === 'STAGE' ? 0.94 : 0.18}
                    stroke={sh.color}
                    strokeWidth={2}
                  />
                  <text
                    x={sh.x + sh.width / 2}
                    y={sh.y + sh.height / 2 + 4}
                    textAnchor="middle"
                    fill={sh.type === 'STAGE' ? '#FFFFFF' : '#1d1d1f'}
                    fontSize="13"
                    fontWeight="bold"
                  >
                    {sh.label}
                  </text>
                </g>
              ))}

              {/* Tableros centrales de Palcos Redondos y Mesas Rectangulares */}
              {tableCenters.map((tbl) => (
                <g
                  key={tbl.groupKey}
                  onPointerDown={(e) => handlePointerDown(e, 'GROUP', tbl.groupKey)}
                  className="cursor-grab active:cursor-grabbing"
                >
                  {tbl.shape === 'ROUND' ? (
                    <circle
                      cx={tbl.avgX}
                      cy={tbl.avgY}
                      r={24}
                      fill="#FFFFFF"
                      stroke={tbl.color}
                      strokeWidth={2.5}
                    />
                  ) : (
                    <rect
                      x={tbl.avgX - 52}
                      y={tbl.avgY - 12}
                      width={104}
                      height={24}
                      rx={8}
                      fill="#FFFFFF"
                      stroke={tbl.color}
                      strokeWidth={2.5}
                    />
                  )}
                  <text
                    x={tbl.avgX}
                    y={tbl.avgY + 3}
                    textAnchor="middle"
                    fill="#1d1d1f"
                    fontSize="8.5"
                    fontWeight="bold"
                  >
                    {tbl.label.slice(0, 14)}
                  </text>
                </g>
              ))}

              {/* Sillas individuales (arrastrables por grupo o individualmente con Alt) */}
              {localMap.seats.map((seat) => {
                const z = localZones.find((item) => item.id === seat.zone_id);
                return (
                  <g
                    key={seat.id}
                    onPointerDown={(e) =>
                      handlePointerDown(
                        e,
                        !e.altKey && seat.table_group ? 'GROUP' : 'SEAT',
                        !e.altKey && seat.table_group ? seat.table_group : seat.id
                      )
                    }
                    className="cursor-grab active:cursor-grabbing"
                  >
                    <circle
                      cx={seat.pos_x}
                      cy={seat.pos_y}
                      r={11.5}
                      fill={z?.color || '#0071E3'}
                      stroke="#FFFFFF"
                      strokeWidth={2}
                    />
                    <text
                      x={seat.pos_x}
                      y={seat.pos_y + 3.5}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize="7.5"
                      fontWeight="bold"
                    >
                      {seat.seat_label.split(' ').pop()?.split('-').pop()?.slice(-2)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
          <p className="text-[11px] text-[#86868b]">
            Consejo: Arrastra cualquier silla para mover todo su palco o fila completa; mantén pulsada la tecla <strong>Alt / Option</strong> si deseas mover una silla suelta.
          </p>
        </div>
      )}
    </div>
  );
};
