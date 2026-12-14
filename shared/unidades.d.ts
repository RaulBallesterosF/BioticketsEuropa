export interface Unidad {
  id: string;
  base: string;
  tipo: 'FILA' | 'MESA' | 'PALCO' | 'ZONA_PIE';
  numero: string;
  zona: string;
  precioBase: number;
  grupo: string | null;
  parcial: boolean;
  diaFeria: number;
  filaNombre?: string;
  mesaId?: string;
  palcoId?: string;
  zonaId?: string;
  sillaIndex?: number;
  slot?: number;
  modoVenta?: 'COMPLETO' | 'INDIVIDUAL' | 'PAREJAS';
}
export interface ZonaVendible {
  id: string;
  nombre: string;
  precio: number;
  aforo: number;
  color?: string;
  x?: number;
  y?: number;
  ancho?: number;
  alto?: number;
  general: boolean;
}
export function esMultidia(evento: any): boolean;
export function diasDelEvento(evento: any): number;
export function sufijoDia(evento: any, dia?: number): string;
export function idConDia(evento: any, dia: number, base: string): string;
export function zonasVendibles(mapa: any): ZonaVendible[];
export function unidadesFijas(evento: any, mapa: any, dia?: number): Unidad[];
export function resolverUnidad(evento: any, mapa: any, id: string, indice?: Map<string, any>): Unidad | null;
export function indiceBase(mapa: any): Map<string, any>;
export function enConflicto(a: Unidad | null, b: Unidad | null): boolean;
export function validarMapa(mapa: any): string[];
