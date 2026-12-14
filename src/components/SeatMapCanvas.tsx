import React, { useState } from 'react';
import { ZoomIn, ZoomOut, Info, Users } from 'lucide-react';
import { EventZoneConfig, MapSeatNode, VenueMapData } from '../types';

interface SeatMapCanvasProps {
  currency: 'EUR' | 'COP';
  zones: EventZoneConfig[];
  seats: MapSeatNode[];
  mapData: VenueMapData;
  selectedSeatIds: string[];
  generalQuantities: Record<string, number>;
  onToggleSeat: (seat: MapSeatNode, tableGroupSeats?: MapSeatNode[]) => void;
  onChangeGeneralQty: (zoneId: string, qty: number) => void;
}

export const SeatMapCanvas: React.FC<SeatMapCanvasProps> = ({
  currency,
  zones,
  seats,
  mapData,
  selectedSeatIds,
  generalQuantities,
  onToggleSeat,
  onChangeGeneralQty
}) => {
  const [zoom, setZoom] = useState(0.85);
  const [hoveredSeat, setHoveredSeat] = useState<MapSeatNode | null>(null);
  const symbol = currency === 'EUR' ? '€' : 'COP $';

  const handleSeatClick = (seat: MapSeatNode) => {
    const isAlreadySelected = selectedSeatIds.includes(seat.id);
    if (seat.status !== 'AVAILABLE' && !isAlreadySelected) return;

    const zone = zones.find((z) => z.id === seat.zone_id);
    if (zone?.zone_type === 'TABLE' && zone.sell_whole_table && seat.table_group) {
      const groupSeats = seats.filter((s) => s.zone_id === zone.id && s.table_group === seat.table_group);
      const anyOccupied = groupSeats.some((s) => s.status !== 'AVAILABLE' && !selectedSeatIds.includes(s.id));
      if (anyOccupied) return;
      onToggleSeat(seat, groupSeats);
      return;
    }

    onToggleSeat(seat);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* LOCALIDADES Y TARIFAS FINALES TODO INCLUIDO */}
      <div className="lg:col-span-4 space-y-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <h3 className="font-bold text-slate-900 text-base mb-1">Localidades y Precios</h3>
          <p className="text-xs text-slate-500 mb-4">
            Tarifas finales por entrada con gastos de gestión e IVA incluidos.
          </p>

          <div className="space-y-3">
            {zones.map((z) => {
              const availableCount =
                z.zone_type === 'GENERAL_ADMISSION'
                  ? z.available_capacity ?? z.total_capacity
                  : seats.filter((s) => s.zone_id === z.id && s.status === 'AVAILABLE').length;

              const currentGaQty = generalQuantities[z.id] || 0;

              return (
                <div key={z.id} className="p-3 rounded-xl border border-slate-200 hover:border-slate-300 transition">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-3.5 h-3.5 rounded-full shrink-0 mt-0.5" style={{ backgroundColor: z.color }} />
                      <div>
                        <p className="font-bold text-sm text-slate-900">{z.name}</p>
                        <p className="text-[11px] text-slate-500">
                          {z.zone_type === 'GENERAL_ADMISSION'
                            ? `Admisión General · ${availableCount} disp.`
                            : z.sell_whole_table
                            ? `Mesa/Palco Completo · ${availableCount} puestos disp.`
                            : `Numerado · ${availableCount} asientos disp.`}
                        </p>
                      </div>
                    </div>

                    <div className="text-right">
                      <p className="font-extrabold text-sm text-slate-900">
                        {symbol} {Number(z.final_public_price).toLocaleString()}
                      </p>
                      <p className="text-[10px] text-slate-400">PVP Final</p>
                    </div>
                  </div>

                  {z.zone_type === 'GENERAL_ADMISSION' && (
                    <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between">
                      <span className="text-xs font-medium text-slate-600 flex items-center gap-1">
                        <Users className="w-3.5 h-3.5" /> Entradas:
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onChangeGeneralQty(z.id, Math.max(0, currentGaQty - 1))}
                          className="w-7 h-7 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-slate-700"
                        >
                          -
                        </button>
                        <span className="w-6 text-center font-bold text-sm">{currentGaQty}</span>
                        <button
                          type="button"
                          disabled={currentGaQty >= Math.min(10, availableCount)}
                          onClick={() => onChangeGeneralQty(z.id, currentGaQty + 1)}
                          className="w-7 h-7 rounded-lg bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-40 font-bold"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* PLANO INTERACTIVO DEL RECINTO */}
      <div className="lg:col-span-8 bg-slate-950 rounded-2xl overflow-hidden border border-slate-800 flex flex-col">
        <div className="bg-slate-900 px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-300">
          <div className="flex flex-wrap items-center gap-4">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full bg-emerald-500" /> Disponible
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full bg-cyan-400 ring-2 ring-white" /> Tu Selección
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full bg-amber-500" /> Reservado (En proceso)
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-full bg-slate-700" /> No disponible
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => setZoom((z) => Math.max(0.45, z - 0.1))} className="p-1.5 bg-slate-800 rounded-lg hover:bg-slate-700">
              <ZoomOut className="w-4 h-4" />
            </button>
            <span className="w-12 text-center font-mono">{Math.round(zoom * 100)}%</span>
            <button type="button" onClick={() => setZoom((z) => Math.min(1.6, z + 0.1))} className="p-1.5 bg-slate-800 rounded-lg hover:bg-slate-700">
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="h-9 bg-slate-900/60 px-4 flex items-center text-xs text-slate-300 border-b border-slate-800/80">
          {hoveredSeat ? (
            (() => {
              const z = zones.find((item) => item.id === hoveredSeat.zone_id);
              return (
                <span className="flex items-center gap-2">
                  <Info className="w-3.5 h-3.5 text-cyan-400" />
                  <strong>{z?.name}</strong> ·{' '}
                  {hoveredSeat.row_label ? `Fila ${hoveredSeat.row_label} · ` : ''}
                  Asiento <strong>{hoveredSeat.seat_label}</strong> · Precio Final:{' '}
                  <strong className="text-emerald-400">
                    {symbol} {Number(z?.final_public_price || 0).toLocaleString()}
                  </strong>
                </span>
              );
            })()
          ) : (
            <span className="text-slate-500">
              Pasa el cursor o toca cualquier asiento/zona del plano para ver localidad, numeración y precio final.
            </span>
          )}
        </div>

        <div className="flex-1 overflow-auto p-4 flex items-center justify-center min-h-[480px]">
          <svg
            width={(mapData?.canvasWidth || 1200) * zoom}
            height={(mapData?.canvasHeight || 800) * zoom}
            viewBox={`0 0 ${mapData?.canvasWidth || 1200} ${mapData?.canvasHeight || 800}`}
            className="select-none"
          >
            {mapData?.backgroundImage && (
              <image
                href={mapData.backgroundImage}
                x={0}
                y={0}
                width={mapData.canvasWidth || 1200}
                height={mapData.canvasHeight || 800}
                opacity={mapData.backgroundOpacity ?? 0.45}
              />
            )}

            {(mapData?.shapes || []).map((sh) => (
              <g
                key={sh.id}
                onClick={() => {
                  if (sh.type === 'GENERAL_ZONE' && sh.zone_id) {
                    const current = generalQuantities[sh.zone_id] || 0;
                    onChangeGeneralQty(sh.zone_id, current + 1);
                  }
                }}
                className={sh.type === 'GENERAL_ZONE' ? 'cursor-pointer' : ''}
              >
                {sh.type === 'CIRCLE' ? (
                  <circle cx={sh.x + sh.width / 2} cy={sh.y + sh.height / 2} r={sh.width / 2} fill={sh.color} />
                ) : (
                  <rect
                    x={sh.x}
                    y={sh.y}
                    width={sh.width}
                    height={sh.height}
                    rx={12}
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

            {seats.map((seat) => {
              const zone = zones.find((z) => z.id === seat.zone_id);
              const isSelected = selectedSeatIds.includes(seat.id);
              let fill = zone?.color || '#10B981';
              let cursor = 'cursor-pointer';

              if (isSelected) {
                fill = '#22D3EE';
              } else if (seat.status === 'RESERVED') {
                fill = '#F59E0B';
                cursor = 'cursor-not-allowed';
              } else if (seat.status === 'SOLD' || seat.status === 'BLOCKED') {
                fill = '#334155';
                cursor = 'cursor-not-allowed';
              }

              return (
                <g
                  key={seat.id}
                  onMouseEnter={() => setHoveredSeat(seat)}
                  onMouseLeave={() => setHoveredSeat(null)}
                  onClick={() => handleSeatClick(seat)}
                  className={cursor}
                >
                  <circle
                    cx={seat.pos_x}
                    cy={seat.pos_y}
                    r={isSelected ? 11.5 : 10}
                    fill={fill}
                    stroke={isSelected ? '#FFFFFF' : '#0F172A'}
                    strokeWidth={isSelected ? 2.5 : 1.5}
                  />
                  <text
                    x={seat.pos_x}
                    y={seat.pos_y + 3}
                    textAnchor="middle"
                    fill={isSelected ? '#0F172A' : '#FFFFFF'}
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
  );
};
