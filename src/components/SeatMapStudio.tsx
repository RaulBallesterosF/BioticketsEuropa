import React, { useState, useRef } from 'react';
import {
  Layers, Plus, Trash2, Upload, Save, FolderOpen, CircleDot,
  Square, Grid, Users, ZoomIn, ZoomOut, RotateCcw, Calculator
} from 'lucide-react';
import {
  EventZoneConfig,
  MapSeatNode,
  MapShapeDecoration,
  VenueMapData,
  VenueTemplateSummary,
  ZoneType
} from '../types';

interface SeatMapStudioProps {
  currency: 'EUR' | 'COP';
  initialZones: EventZoneConfig[];
  initialMap: VenueMapData;
  templates: VenueTemplateSummary[];
  onLoadTemplate: (templateId: string) => Promise<void>;
  onSaveToLibrary: (
    meta: { name: string; city: string; country: string },
    mapData: VenueMapData,
    totalCapacity: number
  ) => Promise<void>;
  onChange: (zones: EventZoneConfig[], mapData: VenueMapData) => void;
}

export const SeatMapStudio: React.FC<SeatMapStudioProps> = ({
  currency,
  initialZones,
  initialMap,
  templates,
  onLoadTemplate,
  onSaveToLibrary,
  onChange
}) => {
  const [zones, setZones] = useState<EventZoneConfig[]>(initialZones);
  const [mapData, setMapData] = useState<VenueMapData>(initialMap);
  const [activeZoneId, setActiveZoneId] = useState<string>(initialZones[0]?.id || '');
  const [zoom, setZoom] = useState<number>(0.85);
  const [selectedTool, setSelectedTool] = useState<'SELECT' | 'ROW_BLOCK' | 'TABLE' | 'GA_ZONE' | 'STAGE'>('SELECT');

  // Generador de formas prediseñadas
  const [genRows, setGenRows] = useState(5);
  const [genCols, setGenCols] = useState(10);
  const [genStartRow, setGenStartRow] = useState('A');
  const [genCurve, setGenCurve] = useState(0);
  const [tableSeatsCount, setTableSeatsCount] = useState(8);
  const [tableLabel, setTableLabel] = useState('Mesa 1');

  // Biblioteca de mapas
  const [showLibraryModal, setShowLibraryModal] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [templateCity, setTemplateCity] = useState('Madrid');
  const [templateCountry, setTemplateCountry] = useState('España');

  // Arrastre de elementos en el lienzo
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragType, setDragType] = useState<'SEAT' | 'SHAPE' | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const symbol = currency === 'EUR' ? '€' : 'COP $';

  // Cálculo transparente: Base Neta + Comisión (% + Fija) + IVA = PVP Final Todo Incluido
  const computeFinalPrice = (base: number, feePct: number, feeFix: number, taxPct: number) => {
    const fee = base * (feePct / 100) + feeFix;
    const tax = (base + fee) * (taxPct / 100);
    return Number((base + fee + tax).toFixed(2));
  };

  const syncUp = (nextZones: EventZoneConfig[], nextMap: VenueMapData) => {
    setZones(nextZones);
    setMapData(nextMap);
    onChange(nextZones, nextMap);
  };

  const recalculateZoneCapacities = (currentZones: EventZoneConfig[], nextMap: VenueMapData) => {
    const updatedZones = currentZones.map((z) => {
      if (z.zone_type === 'GENERAL_ADMISSION') return z;
      const count = nextMap.seats.filter((s) => s.zone_id === z.id).length;
      return { ...z, total_capacity: count };
    });
    syncUp(updatedZones, nextMap);
  };

  const handleAddZone = () => {
    const id = `zone_${Date.now()}`;
    const defaultTax = currency === 'EUR' ? 21 : 19;
    const base = currency === 'EUR' ? 40 : 120000;
    const newZone: EventZoneConfig = {
      id,
      tempId: id,
      name: `Localidad ${zones.length + 1}`,
      color: ['#2563EB', '#10B981', '#F59E0B', '#EC4899', '#8B5CF6', '#06B6D4'][zones.length % 6],
      zone_type: 'SEATED',
      sell_whole_table: false,
      base_price: base,
      service_fee_percent: 10,
      service_fee_fixed: 0,
      tax_percent: defaultTax,
      final_public_price: computeFinalPrice(base, 10, 0, defaultTax),
      total_capacity: 0
    };
    const updated = [...zones, newZone];
    setActiveZoneId(id);
    syncUp(updated, mapData);
  };

  const handleDeleteZone = (zoneId: string) => {
    const hasSold = mapData.seats.some((s) => s.zone_id === zoneId && (s.status === 'SOLD' || s.status === 'RESERVED'));
    if (hasSold) {
      alert('No puedes eliminar una localidad que ya tiene asientos vendidos o reservados.');
      return;
    }
    const nextZones = zones.filter((z) => z.id !== zoneId);
    const nextSeats = mapData.seats.filter((s) => s.zone_id !== zoneId);
    const nextShapes = mapData.shapes.filter((sh) => sh.zone_id !== zoneId);
    if (activeZoneId === zoneId) setActiveZoneId(nextZones[0]?.id || '');
    syncUp(nextZones, { ...mapData, seats: nextSeats, shapes: nextShapes });
  };

  const updateZoneField = (zoneId: string, field: keyof EventZoneConfig, value: any) => {
    const updated = zones.map((z) => {
      if (z.id !== zoneId) return z;
      const next = { ...z, [field]: value };
      next.final_public_price = computeFinalPrice(
        Number(next.base_price),
        Number(next.service_fee_percent),
        Number(next.service_fee_fixed),
        Number(next.tax_percent)
      );
      return next;
    });

    // Sincronizar etiqueta si es una forma de admisión general
    const nextShapes = mapData.shapes.map((sh) => {
      if (sh.type === 'GENERAL_ZONE' && sh.zone_id === zoneId) {
        const zObj = updated.find((item) => item.id === zoneId);
        return {
          ...sh,
          color: zObj?.color || sh.color,
          label: `${zObj?.name || 'ZONA GENERAL'} (${zObj?.total_capacity || 0} cupos)`
        };
      }
      return sh;
    });

    syncUp(updated, { ...mapData, shapes: nextShapes });
  };

  const handleBackgroundUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      syncUp(zones, { ...mapData, backgroundImage: reader.result as string });
    };
    reader.readAsDataURL(file);
  };

  const handleCanvasClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (selectedTool === 'SELECT' || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const clickX = Math.round((e.clientX - rect.left) / zoom);
    const clickY = Math.round((e.clientY - rect.top) / zoom);

    if (selectedTool === 'STAGE') {
      const stage: MapShapeDecoration = {
        id: `shape_${Date.now()}`,
        type: 'STAGE',
        label: 'ESCENARIO',
        x: clickX - 180,
        y: clickY - 40,
        width: 360,
        height: 80,
        color: '#1E293B'
      };
      syncUp(zones, { ...mapData, shapes: [...mapData.shapes, stage] });
      setSelectedTool('SELECT');
      return;
    }

    if (!activeZoneId) {
      alert('Crea o selecciona primero una Localidad en el panel izquierdo.');
      return;
    }

    if (selectedTool === 'ROW_BLOCK') {
      const newSeats: MapSeatNode[] = [];
      const startCode = genStartRow.toUpperCase().charCodeAt(0) || 65;

      for (let r = 0; r < genRows; r++) {
        const rowName = String.fromCharCode(startCode + r);
        for (let c = 0; c < genCols; c++) {
          const offsetFromCenter = c - (genCols - 1) / 2;
          const curveOffsetY = Math.pow(offsetFromCenter, 2) * (genCurve * 0.4);
          newSeats.push({
            id: `seat_${Date.now()}_${r}_${c}`,
            zone_id: activeZoneId,
            seat_type: 'SEAT',
            row_label: rowName,
            seat_label: `${c + 1}`,
            pos_x: Math.round(clickX + c * 28),
            pos_y: Math.round(clickY + r * 28 + curveOffsetY),
            status: 'AVAILABLE'
          });
        }
      }
      const nextMap = { ...mapData, seats: [...mapData.seats, ...newSeats] };
      recalculateZoneCapacities(zones, nextMap);
      setSelectedTool('SELECT');
    }

    if (selectedTool === 'TABLE') {
      const radius = 38;
      const newSeats: MapSeatNode[] = [];
      for (let i = 0; i < tableSeatsCount; i++) {
        const angle = (2 * Math.PI * i) / tableSeatsCount;
        newSeats.push({
          id: `tbl_${Date.now()}_${i}`,
          zone_id: activeZoneId,
          seat_type: 'TABLE_SEAT',
          table_group: tableLabel,
          row_label: tableLabel,
          seat_label: `S${i + 1}`,
          pos_x: Math.round(clickX + radius * Math.cos(angle)),
          pos_y: Math.round(clickY + radius * Math.sin(angle)),
          status: 'AVAILABLE'
        });
      }
      const tableCircle: MapShapeDecoration = {
        id: `tshape_${Date.now()}`,
        type: 'CIRCLE',
        label: tableLabel,
        x: clickX - 24,
        y: clickY - 24,
        width: 48,
        height: 48,
        color: '#334155'
      };
      const nextMap = {
        ...mapData,
        shapes: [...mapData.shapes, tableCircle],
        seats: [...mapData.seats, ...newSeats]
      };
      recalculateZoneCapacities(zones, nextMap);
      setSelectedTool('SELECT');
    }

    if (selectedTool === 'GA_ZONE') {
      const zoneObj = zones.find((z) => z.id === activeZoneId);
      const gaShape: MapShapeDecoration = {
        id: `ga_${Date.now()}`,
        type: 'GENERAL_ZONE',
        label: `${zoneObj?.name || 'ZONA GENERAL'} (${zoneObj?.total_capacity || 100} cupos)`,
        zone_id: activeZoneId,
        x: clickX - 120,
        y: clickY - 70,
        width: 240,
        height: 140,
        color: zoneObj?.color || '#10B981'
      };
      syncUp(zones, { ...mapData, shapes: [...mapData.shapes, gaShape] });
      setSelectedTool('SELECT');
    }
  };

  // Doble clic sobre asiento en el editor: alternar entre Disponible y Bloqueado (Cortesía/Producción)
  const toggleSeatAdminBlock = (seatId: string) => {
    const nextSeats = mapData.seats.map((s) => {
      if (s.id !== seatId || s.status === 'SOLD' || s.status === 'RESERVED') return s;
      return { ...s, status: s.status === 'BLOCKED' ? 'AVAILABLE' : ('BLOCKED' as const) };
    });
    syncUp(zones, { ...mapData, seats: nextSeats });
  };

  const handleMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    if (!draggingId || !dragType || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = Math.round((e.clientX - rect.left) / zoom);
    const y = Math.round((e.clientY - rect.top) / zoom);

    if (dragType === 'SEAT') {
      setMapData({
        ...mapData,
        seats: mapData.seats.map((s) => (s.id === draggingId ? { ...s, pos_x: x, pos_y: y } : s))
      });
    } else if (dragType === 'SHAPE') {
      setMapData({
        ...mapData,
        shapes: mapData.shapes.map((sh) =>
          sh.id === draggingId ? { ...sh, x: x - sh.width / 2, y: y - sh.height / 2 } : sh
        )
      });
    }
  };

  const handleMouseUp = () => {
    if (draggingId) {
      onChange(zones, mapData);
      setDraggingId(null);
      setDragType(null);
    }
  };

  const totalEventCapacity = zones.reduce((acc, z) => acc + Number(z.total_capacity || 0), 0);
  const soldCount = mapData.seats.filter((s) => s.status === 'SOLD').length;
  const reservedCount = mapData.seats.filter((s) => s.status === 'RESERVED').length;
  const blockedCount = mapData.seats.filter((s) => s.status === 'BLOCKED').length;

  return (
    <div className="bg-slate-900 text-white rounded-2xl border border-slate-700 overflow-hidden shadow-xl">
      {/* CABECERA DEL ESTUDIO */}
      <div className="bg-slate-800 px-5 py-3.5 border-b border-slate-700 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Layers className="w-5 h-5 text-emerald-400" />
          <div>
            <h3 className="font-bold text-sm">Estudio de Mapas, Localidades y Tarifas</h3>
            <p className="text-xs text-slate-400">
              Aforo Total: <strong className="text-white">{totalEventCapacity}</strong> · Vendidos:{' '}
              <strong className="text-rose-400">{soldCount}</strong> · Reservados:{' '}
              <strong className="text-amber-400">{reservedCount}</strong> · Bloqueados:{' '}
              <strong className="text-slate-300">{blockedCount}</strong>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="cursor-pointer bg-slate-700 hover:bg-slate-600 px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition">
            <Upload className="w-3.5 h-3.5" /> Subir Plano Imagen
            <input type="file" accept="image/*" onChange={handleBackgroundUpload} className="hidden" />
          </label>

          <button
            type="button"
            onClick={() => setShowLibraryModal(true)}
            className="bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
          >
            <FolderOpen className="w-3.5 h-3.5" /> Biblioteca de Mapas ({templates.length})
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[700px]">
        {/* COLUMNA IZQUIERDA: LOCALIDADES + CALCULADORA FISCAL + HERRAMIENTAS */}
        <div className="lg:col-span-4 bg-slate-900 border-r border-slate-700 p-4 space-y-5 overflow-y-auto max-h-[780px]">
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <Calculator className="w-3.5 h-3.5 text-emerald-400" /> 1. Localidades y Desglose PVP
              </span>
              <button
                type="button"
                onClick={handleAddZone}
                className="bg-emerald-600 hover:bg-emerald-500 text-xs px-2.5 py-1 rounded-md font-semibold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Añadir
              </button>
            </div>

            <div className="space-y-3">
              {zones.map((z) => {
                const isSelected = z.id === activeZoneId;
                const feeAmount = Number(
                  (Number(z.base_price) * (Number(z.service_fee_percent) / 100) + Number(z.service_fee_fixed)).toFixed(2)
                );
                const taxAmount = Number(
                  ((Number(z.base_price) + feeAmount) * (Number(z.tax_percent) / 100)).toFixed(2)
                );

                return (
                  <div
                    key={z.id}
                    onClick={() => setActiveZoneId(z.id)}
                    className={`p-3 rounded-xl border transition cursor-pointer ${
                      isSelected ? 'bg-slate-800 border-emerald-500' : 'bg-slate-950/60 border-slate-800'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-2">
                      <input
                        type="color"
                        value={z.color}
                        onChange={(e) => updateZoneField(z.id, 'color', e.target.value)}
                        className="w-6 h-6 rounded cursor-pointer bg-transparent border-0"
                      />
                      <input
                        type="text"
                        value={z.name}
                        onChange={(e) => updateZoneField(z.id, 'name', e.target.value)}
                        className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs font-bold flex-1"
                      />
                      <select
                        value={z.zone_type}
                        onChange={(e) => updateZoneField(z.id, 'zone_type', e.target.value as ZoneType)}
                        className="bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-[11px]"
                      >
                        <option value="SEATED">Sillas</option>
                        <option value="TABLE">Mesa/Palco</option>
                        <option value="GENERAL_ADMISSION">General</option>
                      </select>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDeleteZone(z.id);
                        }}
                        className="text-slate-500 hover:text-rose-400 p-1"
                        title="Eliminar localidad"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Desglose Económico: Base + Comisión % + Comisión Fija + IVA */}
                    <div className="grid grid-cols-4 gap-1.5 text-[11px] mb-2">
                      <div>
                        <label className="text-slate-400 block">Neto ({symbol})</label>
                        <input
                          type="number"
                          step="0.01"
                          value={z.base_price}
                          onChange={(e) => updateZoneField(z.id, 'base_price', Number(e.target.value))}
                          className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1"
                        />
                      </div>
                      <div>
                        <label className="text-slate-400 block">Com. %</label>
                        <input
                          type="number"
                          step="0.1"
                          value={z.service_fee_percent}
                          onChange={(e) => updateZoneField(z.id, 'service_fee_percent', Number(e.target.value))}
                          className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1"
                        />
                      </div>
                      <div>
                        <label className="text-slate-400 block">Com. Fija</label>
                        <input
                          type="number"
                          step="0.01"
                          value={z.service_fee_fixed}
                          onChange={(e) => updateZoneField(z.id, 'service_fee_fixed', Number(e.target.value))}
                          className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1"
                        />
                      </div>
                      <div>
                        <label className="text-slate-400 block">IVA %</label>
                        <input
                          type="number"
                          step="0.1"
                          value={z.tax_percent}
                          onChange={(e) => updateZoneField(z.id, 'tax_percent', Number(e.target.value))}
                          className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1"
                        />
                      </div>
                    </div>

                    {/* Resumen Contable y Precio Final al Cliente */}
                    <div className="bg-slate-950 px-2.5 py-2 rounded-lg text-[11px] space-y-1 border border-slate-800">
                      <div className="flex justify-between text-slate-400">
                        <span>Gestión: {symbol}{feeAmount} · IVA: {symbol}{taxAmount}</span>
                        <span>Aforo: <strong className="text-white">{z.total_capacity}</strong></span>
                      </div>
                      <div className="flex items-center justify-between pt-1 border-t border-slate-800 text-xs">
                        <span className="text-slate-300 font-medium">PVP Final Todo Incluido:</span>
                        <span className="font-extrabold text-emerald-400">
                          {symbol} {z.final_public_price.toLocaleString()}
                        </span>
                      </div>
                    </div>

                    {z.zone_type === 'GENERAL_ADMISSION' && (
                      <div className="mt-2 flex items-center justify-between text-xs">
                        <span className="text-slate-400">Cupo Total Zona General:</span>
                        <input
                          type="number"
                          value={z.total_capacity}
                          onChange={(e) => updateZoneField(z.id, 'total_capacity', Number(e.target.value))}
                          className="w-24 bg-slate-950 border border-slate-700 rounded px-2 py-1 text-right font-bold"
                        />
                      </div>
                    )}

                    {z.zone_type === 'TABLE' && (
                      <label className="mt-2 flex items-center gap-2 text-xs text-slate-300">
                        <input
                          type="checkbox"
                          checked={z.sell_whole_table}
                          onChange={(e) => updateZoneField(z.id, 'sell_whole_table', e.target.checked)}
                        />
                        Vender mesa/palco completo (todos los puestos juntos)
                      </label>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* 2. FORMAS PREDISEÑADAS */}
          <div className="border-t border-slate-800 pt-4 space-y-3">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400 block">
              2. Insertar Formas en el Plano (Clic en el mapa)
            </span>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => setSelectedTool('STAGE')}
                className={`p-2 rounded-lg border flex items-center gap-2 ${
                  selectedTool === 'STAGE' ? 'bg-emerald-600 border-emerald-400' : 'bg-slate-800 border-slate-700'
                }`}
              >
                <Square className="w-4 h-4" /> Escenario
              </button>
              <button
                type="button"
                onClick={() => setSelectedTool('ROW_BLOCK')}
                className={`p-2 rounded-lg border flex items-center gap-2 ${
                  selectedTool === 'ROW_BLOCK' ? 'bg-emerald-600 border-emerald-400' : 'bg-slate-800 border-slate-700'
                }`}
              >
                <Grid className="w-4 h-4" /> Bloque Sillas
              </button>
              <button
                type="button"
                onClick={() => setSelectedTool('TABLE')}
                className={`p-2 rounded-lg border flex items-center gap-2 ${
                  selectedTool === 'TABLE' ? 'bg-emerald-600 border-emerald-400' : 'bg-slate-800 border-slate-700'
                }`}
              >
                <CircleDot className="w-4 h-4" /> Mesa / Palco
              </button>
              <button
                type="button"
                onClick={() => setSelectedTool('GA_ZONE')}
                className={`p-2 rounded-lg border flex items-center gap-2 ${
                  selectedTool === 'GA_ZONE' ? 'bg-emerald-600 border-emerald-400' : 'bg-slate-800 border-slate-700'
                }`}
              >
                <Users className="w-4 h-4" /> Zona General
              </button>
            </div>

            {selectedTool === 'ROW_BLOCK' && (
              <div className="bg-slate-800 p-3 rounded-xl space-y-2 text-xs">
                <p className="font-semibold text-emerald-400">Parámetros del Bloque de Sillas:</p>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-slate-400">Filas</label>
                    <input type="number" value={genRows} onChange={(e) => setGenRows(Number(e.target.value))} className="w-full bg-slate-950 rounded px-2 py-1" />
                  </div>
                  <div>
                    <label className="text-slate-400">Sillas/Fila</label>
                    <input type="number" value={genCols} onChange={(e) => setGenCols(Number(e.target.value))} className="w-full bg-slate-950 rounded px-2 py-1" />
                  </div>
                  <div>
                    <label className="text-slate-400">Fila Inicial</label>
                    <input type="text" maxLength={2} value={genStartRow} onChange={(e) => setGenStartRow(e.target.value)} className="w-full bg-slate-950 rounded px-2 py-1" />
                  </div>
                </div>
                <div>
                  <label className="text-slate-400">Curvatura Teatro ({genCurve})</label>
                  <input type="range" min="0" max="10" value={genCurve} onChange={(e) => setGenCurve(Number(e.target.value))} className="w-full" />
                </div>
              </div>
            )}

            {selectedTool === 'TABLE' && (
              <div className="bg-slate-800 p-3 rounded-xl space-y-2 text-xs">
                <p className="font-semibold text-emerald-400">Parámetros de Mesa / Palco:</p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-slate-400">Etiqueta Mesa</label>
                    <input type="text" value={tableLabel} onChange={(e) => setTableLabel(e.target.value)} className="w-full bg-slate-950 rounded px-2 py-1" />
                  </div>
                  <div>
                    <label className="text-slate-400">Puestos</label>
                    <input type="number" value={tableSeatsCount} onChange={(e) => setTableSeatsCount(Number(e.target.value))} className="w-full bg-slate-950 rounded px-2 py-1" />
                  </div>
                </div>
              </div>
            )}

            {mapData.backgroundImage && (
              <div className="text-xs">
                <label className="text-slate-400">Opacidad Plano Recinto ({Math.round(mapData.backgroundOpacity * 100)}%)</label>
                <input
                  type="range"
                  min="0.1"
                  max="1"
                  step="0.05"
                  value={mapData.backgroundOpacity}
                  onChange={(e) => syncUp(zones, { ...mapData, backgroundOpacity: Number(e.target.value) })}
                  className="w-full"
                />
              </div>
            )}
          </div>
        </div>

        {/* LIENZO INTERACTIVO */}
        <div className="lg:col-span-8 bg-slate-950 relative flex flex-col">
          <div className="px-4 py-2 bg-slate-900 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-full bg-emerald-500 inline-block" /> Disponible</span>
              <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-full bg-amber-500 inline-block" /> Reservado</span>
              <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-full bg-rose-600 inline-block" /> Vendido</span>
              <span className="flex items-center gap-1"><span className="w-3 h-3 rounded-full bg-slate-500 inline-block" /> Bloqueado (Doble clic)</span>
            </div>

            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => setZoom((z) => Math.max(0.4, z - 0.1))} className="p-1.5 bg-slate-800 rounded hover:bg-slate-700"><ZoomOut className="w-3.5 h-3.5" /></button>
              <span className="w-12 text-center font-mono">{Math.round(zoom * 100)}%</span>
              <button type="button" onClick={() => setZoom((z) => Math.min(1.8, z + 0.1))} className="p-1.5 bg-slate-800 rounded hover:bg-slate-700"><ZoomIn className="w-3.5 h-3.5" /></button>
              <button type="button" onClick={() => setZoom(0.85)} className="p-1.5 bg-slate-800 rounded hover:bg-slate-700"><RotateCcw className="w-3.5 h-3.5" /></button>
            </div>
          </div>

          <div className="flex-1 overflow-auto p-4 flex items-center justify-center">
            <svg
              ref={svgRef}
              width={mapData.canvasWidth * zoom}
              height={mapData.canvasHeight * zoom}
              viewBox={`0 0 ${mapData.canvasWidth} ${mapData.canvasHeight}`}
              onClick={handleCanvasClick}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              className="bg-slate-900 border border-slate-800 rounded-xl shadow-inner cursor-crosshair select-none"
            >
              {mapData.backgroundImage && (
                <image
                  href={mapData.backgroundImage}
                  x={0}
                  y={0}
                  width={mapData.canvasWidth}
                  height={mapData.canvasHeight}
                  opacity={mapData.backgroundOpacity}
                  preserveAspectRatio="xMidYMid meet"
                />
              )}

              {mapData.shapes.map((sh) => (
                <g
                  key={sh.id}
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    setDraggingId(sh.id);
                    setDragType('SHAPE');
                  }}
                  className="cursor-move"
                >
                  {sh.type === 'CIRCLE' ? (
                    <circle
                      cx={sh.x + sh.width / 2}
                      cy={sh.y + sh.height / 2}
                      r={sh.width / 2}
                      fill={sh.color}
                      stroke="#94A3B8"
                      strokeWidth={2}
                    />
                  ) : (
                    <rect
                      x={sh.x}
                      y={sh.y}
                      width={sh.width}
                      height={sh.height}
                      rx={10}
                      fill={sh.color}
                      fillOpacity={sh.type === 'GENERAL_ZONE' ? 0.35 : 0.9}
                      stroke={sh.color}
                      strokeWidth={2}
                    />
                  )}
                  <text
                    x={sh.x + sh.width / 2}
                    y={sh.y + sh.height / 2}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fill="#FFFFFF"
                    fontSize={12}
                    fontWeight="bold"
                  >
                    {sh.label}
                  </text>
                </g>
              ))}

              {mapData.seats.map((seat) => {
                const zone = zones.find((z) => z.id === seat.zone_id);
                let fill = zone?.color || '#10B981';
                if (seat.status === 'SOLD') fill = '#E11D48';
                if (seat.status === 'RESERVED') fill = '#F59E0B';
                if (seat.status === 'BLOCKED') fill = '#64748B';

                return (
                  <g
                    key={seat.id}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      setDraggingId(seat.id);
                      setDragType('SEAT');
                    }}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      toggleSeatAdminBlock(seat.id);
                    }}
                    className="cursor-pointer"
                  >
                    <circle cx={seat.pos_x} cy={seat.pos_y} r={10} fill={fill} stroke="#0F172A" strokeWidth={1.5} />
                    <text
                      x={seat.pos_x}
                      y={seat.pos_y + 3}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize={8}
                      fontWeight="bold"
                    >
                      {seat.seat_label}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      </div>

      {/* MODAL BIBLIOTECA DE MAPAS */}
      {showLibraryModal && (
        <div className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-lg w-full p-6 space-y-5">
            <h4 className="text-lg font-bold">Biblioteca de Mapas de Recintos</h4>

            <div className="bg-slate-800 p-4 rounded-xl space-y-3">
              <p className="text-xs font-semibold text-emerald-400 uppercase">Guardar plano actual en biblioteca</p>
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="text"
                  placeholder="Nombre Recinto"
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs"
                />
                <input
                  type="text"
                  placeholder="Ciudad"
                  value={templateCity}
                  onChange={(e) => setTemplateCity(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs"
                />
                <input
                  type="text"
                  placeholder="País"
                  value={templateCountry}
                  onChange={(e) => setTemplateCountry(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-2 text-xs"
                />
              </div>
              <button
                type="button"
                onClick={async () => {
                  if (!templateName.trim()) return;
                  await onSaveToLibrary(
                    { name: templateName, city: templateCity, country: templateCountry },
                    mapData,
                    totalEventCapacity
                  );
                  setShowLibraryModal(false);
                }}
                className="w-full bg-emerald-600 hover:bg-emerald-500 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-2"
              >
                <Save className="w-4 h-4" /> Guardar Plantilla Reutilizable
              </button>
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto">
              <p className="text-xs font-semibold text-slate-400 uppercase">
                Clonar plantilla existente (Copia independiente para este evento)
              </p>
              {templates.length === 0 && (
                <p className="text-xs text-slate-500 py-3 text-center">Aún no hay plantillas guardadas.</p>
              )}
              {templates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="flex items-center justify-between bg-slate-800/70 p-3 rounded-xl border border-slate-700"
                >
                  <div>
                    <p className="text-sm font-bold">{tpl.name}</p>
                    <p className="text-xs text-slate-400">
                      {tpl.city}, {tpl.country} · {tpl.total_capacity} localidades
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await onLoadTemplate(tpl.id);
                      setShowLibraryModal(false);
                    }}
                    className="bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 rounded-lg text-xs font-semibold"
                  >
                    Clonar al Evento
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowLibraryModal(false)}
              className="w-full bg-slate-800 hover:bg-slate-700 py-2 rounded-lg text-xs font-semibold"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
