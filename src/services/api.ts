/** Cliente HTTP de la API. Las cookies de sesión viajan solas (credentials: 'include'). */
const BASE = ((import.meta as any).env?.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';

export class ApiError extends Error {
  status: number;
  codigo: string;
  datos: any;
  constructor(mensaje: string, status: number, codigo: string, datos?: any) {
    super(mensaje);
    this.name = 'ApiError';
    this.status = status;
    this.codigo = codigo;
    this.datos = datos;
  }
}

export const mensajeDeError = (e: unknown, porDefecto = 'Ha ocurrido un error. Inténtalo de nuevo.'): string =>
  e instanceof ApiError || e instanceof Error ? e.message : porDefecto;

export async function api<T = any>(ruta: string, opciones: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + ruta, {
      method: opciones.method ?? 'GET',
      credentials: 'include',
      headers: opciones.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: opciones.body !== undefined ? JSON.stringify(opciones.body) : undefined,
    });
  } catch {
    throw new ApiError('No se pudo conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.', 0, 'RED');
  }
  const esJson = (res.headers.get('content-type') || '').includes('json');
  const datos = esJson ? await res.json().catch(() => null) : null;
  if (!res.ok) throw new ApiError(datos?.error ?? `Error ${res.status}`, res.status, datos?.codigo ?? 'ERROR', datos);
  return datos as T;
}

export const urlApi = (ruta: string) => BASE + ruta;
