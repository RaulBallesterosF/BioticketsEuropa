import React, { useState } from 'react';
import { Evento, MapaRecinto, AsientoItem } from '../types';
import { Sparkles, Users, Crown, Zap, DollarSign, Coffee, Check, ArrowRight } from 'lucide-react';
import { unidadesFijas, zonasVendibles, resolverUnidad, sufijoDia, Unidad } from '../../shared/unidades.js';

const aItem = (u: Unidad): AsientoItem => ({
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

interface SmartSeatSuggesterProps {
  evento: Evento;
  mapa: MapaRecinto;
  idsVendidos: string[];
  idsBloqueados: string[];
  diaFeria?: number;
  onAplicarSugerencia: (asientos: AsientoItem[]) => void;
}

export const SmartSeatSuggester: React.FC<SmartSeatSuggesterProps> = ({
  evento,
  mapa,
  idsVendidos,
  idsBloqueados,
  diaFeria = 1,
  onAplicarSugerencia,
}) => {
  const [cantidad, setCantidad] = useState(2);
  const [preferencia, setPreferencia] = useState<'VIP' | 'CENTRAL' | 'MESAS' | 'ECONOMICO' | 'FRONT_STAGE'>('CENTRAL');
  const [sugerenciaEncontrada, setSugerenciaEncontrada] = useState<AsientoItem[] | null>(null);
  const [mensajeResultado, setMensajeResultado] = useState('');

  const buscarSugerenciaInteligente = () => {
    // Usa las mismas reglas de identificación y precio que el servidor (shared/unidades), así que lo sugerido siempre es reservable.
    const dia = evento.tipoEvento === 'FERIA_MULTIDIA' ? diaFeria : 1;
    const ocupados = new Set([...idsVendidos, ...idsBloqueados]);
    const todas = unidadesFijas(evento, mapa, dia);
    const libres = todas.filter((u) => !ocupados.has(u.id));
    const indice = (u: Unidad) => u.sillaIndex ?? Number(/-(\d+)$/.exec(u.base)?.[1] ?? 0);

    /** N unidades consecutivas dentro de un mismo grupo (fila, palco o mesa). */
    const contiguas = (candidatas: Unidad[], clave: (u: Unidad) => string | undefined, n: number): Unidad[] => {
      const grupos = new Map<string, Unidad[]>();
      for (const u of candidatas) {
        const k = clave(u);
        if (k) (grupos.get(k) ?? grupos.set(k, []).get(k)!).push(u);
      }
      for (const lista of grupos.values()) {
        lista.sort((a, b) => indice(a) - indice(b));
        for (let i = 0; i + n <= lista.length; i++) {
          const trozo = lista.slice(i, i + n);
          if (trozo.every((u, k) => k === 0 || indice(u) === indice(trozo[k - 1]) + 1)) return trozo;
        }
      }
      return [];
    };

    let seleccion: AsientoItem[] = [];
    const publicar = (items: AsientoItem[], mensaje: string) => {
      setSugerenciaEncontrada(items);
      setMensajeResultado(mensaje);
    };

    // 1. Zona de pie / Front Stage
    if (preferencia === 'FRONT_STAGE') {
      const zonas = zonasVendibles(mapa);
      const zona = zonas.find((z) => !z.general) ?? zonas[0];
      if (zona) {
        const items: AsientoItem[] = [];
        for (let k = 1; k <= zona.aforo && items.length < cantidad; k++) {
          const u = resolverUnidad(evento, mapa, `ZP-${zona.id}:${k}${sufijoDia(evento, dia)}`);
          if (u && !ocupados.has(u.id)) items.push(aItem(u));
        }
        if (items.length === cantidad) return publicar(items, `¡Encontramos ${cantidad} entradas de pie en ${zona.nombre} por ${zona.precio} ${evento.moneda} c/u!`);
      }
    }

    // 2. VIP / Palcos (por sillas, por parejas o palco completo)
    if (preferencia === 'VIP') {
      const palcos = [...(mapa.palcos ?? [])].sort((a, b) => b.precioPalcoBase - a.precioPalcoBase);
      for (const palco of palcos) {
        const delPalco = libres.filter((u) => u.palcoId === palco.id);
        const modo = palco.modoVenta ?? 'COMPLETO';
        let elegidas: Unidad[] = [];
        if (modo === 'COMPLETO') {
          if (palco.capacidad >= cantidad) elegidas = delPalco.slice(0, 1);
        } else if (modo === 'PAREJAS') {
          elegidas = contiguas(delPalco, (u) => u.palcoId, Math.ceil(cantidad / 2));
        } else {
          elegidas = contiguas(delPalco, (u) => u.palcoId, cantidad);
        }
        if (elegidas.length > 0) {
          seleccion = elegidas.map(aItem);
          return publicar(seleccion, `¡Encontramos ${cantidad} plazas exclusivas en ${palco.nombre}!`);
        }
      }
    }

    // 3. Mesas lounge (sillas contiguas)
    if (preferencia === 'MESAS') {
      const sillas = contiguas(libres.filter((u) => u.mesaId && u.parcial), (u) => u.mesaId, cantidad);
      if (sillas.length > 0) return publicar(sillas.map(aItem), `¡Encontramos ${cantidad} sillas juntas en ${sillas[0].zona}!`);
    }

    // 4. Butacas de fila: central/VIP = más caras primero, económico = más baratas primero
    const filas = libres.filter((u) => u.tipo === 'FILA');
    const orden = [...new Set(filas.map((u) => u.filaNombre))].sort((a, b) => {
      const pa = filas.find((u) => u.filaNombre === a)!.precioBase;
      const pb = filas.find((u) => u.filaNombre === b)!.precioBase;
      return preferencia === 'ECONOMICO' ? pa - pb : pb - pa;
    });
    for (const nombre of orden) {
      const trozo = contiguas(filas.filter((u) => u.filaNombre === nombre), (u) => u.filaNombre, cantidad);
      if (trozo.length > 0) {
        seleccion = trozo.map(aItem);
        break;
      }
    }

    if (seleccion.length > 0) publicar(seleccion, `¡Encontramos ${cantidad} butacas contiguas en ${seleccion[0].numero.split(' - ')[0]}!`);
    else {
      setSugerenciaEncontrada(null);
      setMensajeResultado('No se encontraron suficientes asientos contiguos con ese criterio.');
    }
  };

  const aplicarYBloquear = () => {
    if (sugerenciaEncontrada && sugerenciaEncontrada.length > 0) {
      onAplicarSugerencia(sugerenciaEncontrada);
      setSugerenciaEncontrada(null);
      setMensajeResultado('');
    }
  };

  return (
    <div className="glass-panel rounded-3xl p-5 border border-indigo-500/30 bg-gradient-to-r from-indigo-950/40 via-purple-950/30 to-slate-900 shadow-xl space-y-4">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-2xl bg-indigo-600/30 border border-indigo-400/40 flex items-center justify-center text-indigo-400">
            <Sparkles className="w-5 h-5 text-indigo-300 animate-pulse" />
          </div>
          <div>
            <h4 className="text-sm font-black text-white flex items-center gap-2">
              Asistente Inteligente de Compra
              <span className="text-[10px] uppercase font-bold text-indigo-300 bg-indigo-500/20 px-2 py-0.5 rounded-full border border-indigo-500/30">
                IA Smart Seats
              </span>
            </h4>
            <p className="text-xs text-slate-400">
              ¿No sabes qué elegir? Deja que el algoritmo busque los mejores asientos contiguos disponibles.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-1">
        {/* Selector de personas */}
        <div className="sm:col-span-4 space-y-1.5">
          <label className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
            <Users className="w-3.5 h-3.5 text-indigo-400" /> Cantidad de Personas:
          </label>
          <div className="grid grid-cols-5 gap-1 bg-slate-950/60 p-1 rounded-2xl border border-white/10">
            {[1, 2, 3, 4, 6].map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => setCantidad(num)}
                className={`py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${
                  cantidad === num
                    ? 'bg-indigo-600 text-white shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {num}
              </button>
            ))}
          </div>
        </div>

        {/* Preferencia de ubicación */}
        <div className="sm:col-span-8 space-y-1.5">
          <label className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
            <Zap className="w-3.5 h-3.5 text-amber-400" /> Preferencia de Ubicación:
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={() => setPreferencia('CENTRAL')}
              className={`p-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1 border cursor-pointer ${
                preferencia === 'CENTRAL'
                  ? 'bg-indigo-600/30 border-indigo-400 text-white'
                  : 'bg-slate-950/60 border-white/5 text-slate-400 hover:text-white'
              }`}
            >
              <Sparkles className="w-3 h-3 text-indigo-300" />
              <span>Platea Central</span>
            </button>

            <button
              type="button"
              onClick={() => setPreferencia('VIP')}
              className={`p-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1 border cursor-pointer ${
                preferencia === 'VIP'
                  ? 'bg-purple-600/30 border-purple-400 text-white'
                  : 'bg-slate-950/60 border-white/5 text-slate-400 hover:text-white'
              }`}
            >
              <Crown className="w-3 h-3 text-amber-400" />
              <span>Palco VIP</span>
            </button>

            <button
              type="button"
              onClick={() => setPreferencia('MESAS')}
              className={`p-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1 border cursor-pointer ${
                preferencia === 'MESAS'
                  ? 'bg-emerald-600/30 border-emerald-400 text-white'
                  : 'bg-slate-950/60 border-white/5 text-slate-400 hover:text-white'
              }`}
            >
              <Coffee className="w-3 h-3 text-emerald-400" />
              <span>Mesa Lounge</span>
            </button>

            <button
              type="button"
              onClick={() => setPreferencia('ECONOMICO')}
              className={`p-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1 border cursor-pointer ${
                preferencia === 'ECONOMICO'
                  ? 'bg-sky-600/30 border-sky-400 text-white'
                  : 'bg-slate-950/60 border-white/5 text-slate-400 hover:text-white'
              }`}
            >
              <DollarSign className="w-3 h-3 text-sky-400" />
              <span>Económico</span>
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-1">
        <button
          onClick={buscarSugerenciaInteligente}
          className="w-full sm:w-auto px-5 py-2.5 rounded-2xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-bold text-xs transition flex items-center justify-center gap-2 shadow-lg shadow-indigo-500/25 cursor-pointer"
        >
          <Sparkles className="w-4 h-4 text-indigo-200" />
          <span>Analizar y Sugerir Mejores {cantidad} Entradas</span>
        </button>

        {sugerenciaEncontrada && (
          <div className="flex items-center gap-3 w-full sm:w-auto animate-in slide-in-from-left-4">
            <span className="text-xs text-emerald-400 font-bold">
              {mensajeResultado}
            </span>
            <button
              onClick={aplicarYBloquear}
              className="px-4 py-2.5 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs transition flex items-center gap-1.5 shadow-lg shadow-emerald-500/30 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>Aceptar y Reservar (10m)</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
