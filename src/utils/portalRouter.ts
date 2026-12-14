export type PortalMode = 'PUBLIC' | 'ADMIN' | 'ACCESS';

export function detectCurrentPortal(): PortalMode {
  const hostname = window.location.hostname.toLowerCase();
  const pathname = window.location.pathname.toLowerCase();

  // 1. Subdominios oficiales con guion medio (Estándar DNS / AutoSSL) y retrocompatibilidad
  if (
    hostname.startsWith('admin-eurobiotickets.') ||
    hostname.startsWith('admin_eurobiotickets.') ||
    hostname.startsWith('admin.')
  ) {
    return 'ADMIN';
  }

  if (
    hostname.startsWith('access-eurobiotickets.') ||
    hostname.startsWith('access_eurobiotickets.') ||
    hostname.startsWith('access.')
  ) {
    return 'ACCESS';
  }

  // 2. Fallback por ruta en entornos de preview o desarrollo local
  if (pathname.startsWith('/admin')) return 'ADMIN';
  if (pathname.startsWith('/access')) return 'ACCESS';

  return 'PUBLIC';
}

export const PORTAL_DOMAINS = {
  PUBLIC: 'https://eurobiotickets.3imarketingdigital.com',
  ADMIN: 'https://admin-eurobiotickets.3imarketingdigital.com',
  ACCESS: 'https://access-eurobiotickets.3imarketingdigital.com'
};
