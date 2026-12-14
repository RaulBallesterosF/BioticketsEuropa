import React from 'react';
import { StudioZone, StudioSeat, MapCanvasData } from './SeatMapStudio';

interface SeatMapCanvasProps {
  zones: any[];
  seats: any[];
  mapData: MapCanvasData;
  selectedSeatIds: string[];
  generalQuantities: Record<string, number>;
  onToggleSeat: (seat: any) => void;
  onChangeGeneralQty: (zoneId: string, qty: number) => void;
}

export const SeatMapCanvas: React.FC<SeatMapCanvasProps> = ({
  zones,
  seats,
  mapData,
  selectedSeatIds,
  generalQuantities,
  onToggleSeat,
  onChangeGeneralQty
}) => {
  // Agrupar mesas para dibujar su tablero central en la tienda pública
  const tableCenters = React.useMemo(() => {
    const groups = new Map<string, { seats: any[]; shape: string; label: string; color: string }>();
    for (const s of seats) {
      if (s.seat_type === 'TABLE_SEAT' && s.table_group) {
        const z = zones.find((zn) => zn.id === s.zone_id);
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
  }, [seats, zones]);

  return (
    <div className="space-y-4">
      {/* Leyenda clara */}
      <div className="flex flex-wrap items-center gap-4 text-xs bg-[#f5f5f7] px-4 py-2.5 rounded-2xl border border-[#d2d2d7]">
        <span className="flex items-center gap-1.5 font-semibold">
          <span className="w-3 h-3 rounded-full bg-[#0071e3] inline-block" /> Disponible
        </span>
        <span className="flex items-center gap-1.5 font-semibold">
          <span className="w-3 h-3 rounded-full bg-emerald-500 inline-block" /> Seleccionada
        </span>
        <span className="flex items-center gap-1.5 font-semibold text-[#86868b]">
          <span className="w-3 h-3 rounded-full bg-amber-400 inline-block" /> Reservada
        </span>
        <span className="flex items-center gap-1.5 font-semibold text-[#86868b]">
          <span className="w-3 h-3 rounded-full bg-slate-300 inline-block" /> Vendida
        </span>
      </div>

      {/* Lienzo SVG interactivo */}
      <div className="border border-[#d2d2d7] rounded-[24px] overflow-hidden bg-white shadow-sm">
        <svg
          viewBox={`0 0 ${mapData.width || 1000} ${mapData.height || 650}`}
          className="w-full h-[460px] select-none"
        >
          {mapData.backgroundImage && (
            <image
              href={mapData.backgroundImage}
              x="0"
              y="0"
              width={mapData.width || 1000}
              height={mapData.height || 650}
              opacity="0.3"
            />
          )}

          {(mapData.shapes || []).map((sh) => {
            const linkedZone = sh.zone_id ? zones.find((z) => z.id === sh.zone_id) : null;
            const currentQty = linkedZone ? generalQuantities[linkedZone.id] || 0 : 0;
            const maxAvail = linkedZone ? Math.min(10, linkedZone.available_capacity ?? linkedZone.total_capacity) : 0;

            return (
              <g
                key={sh.id}
                onClick={() => {
                  if (sh.type === 'GENERAL_ZONE' && linkedZone && maxAvail > 0) {
                    const nextQty = Math.min(maxAvail, currentQty + 1);
                    onChangeGeneralQty(linkedZone.id, nextQty);
                  }
                }}
                className={sh.type === 'GENERAL_ZONE' ? 'cursor-pointer' : ''}
              >
                <rect
                  x={sh.x}
                  y={sh.y}
                  width={sh.width}
                  height={sh.height}
                  rx={16}
                  fill={sh.color}
                  fillOpacity={sh.type === 'STAGE' ? 0.94 : 0.16}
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
                  {sh.label} {linkedZone ? `· €${Number(linkedZone.final_public_price).toFixed(2)}` : ''}
                </text>
              </g>
            );
          })}

          {tableCenters.map((tbl) => (
            <g key={tbl.groupKey}>
              {tbl.shape === 'RECT' ? (
                <rect
                  x={tbl.avgX - 52}
                  y={tbl.avgY - 12}
                  width={104}
                  height={24}
                  rx={8}
                  fill="#fbfbfd"
                  stroke={tbl.color}
                  strokeWidth={2}
                />
              ) : (
                <circle
                  cx={tbl.avgX}
                  cy={tbl.avgY}
                  r={24}
                  fill="#fbfbfd"
                  stroke={tbl.color}
                  strokeWidth={2}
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

          {seats.map((seat) => {
            const z = zones.find((item) => item.id === seat.zone_id);
            const isSelected = selectedSeatIds.includes(seat.id);
            const isAvailable = seat.status === 'AVAILABLE' || isSelected;
            const fill = isSelected
              ? '#10B981'
              : seat.status === 'AVAILABLE'
              ? z?.color || '#0071E3'
              : seat.status === 'RESERVED'
              ? '#FBBF24'
              : '#CBD5E1';

            return (
              <g
                key={seat.id}
                onClick={() => isAvailable && onToggleSeat(seat)}
                className={isAvailable ? 'cursor-pointer' : 'cursor-not-allowed'}
              >
                <circle
                  cx={seat.pos_x}
                  cy={seat.pos_y}
                  r={11.5}
                  fill={fill}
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
    </div>
  );
};
