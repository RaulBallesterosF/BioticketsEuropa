export type PortalMode = 'PUBLIC' | 'ADMIN' | 'ACCESS';

export function detectCurrentPortal(): PortalMode {
  const hostname = window.location.hostname.toLowerCase();
  const pathname = window.location.pathname.toLowerCase();

  // 1. Detección exacta por subdominios de producción en 3imarketingdigital.com
  if (
    hostname.startsWith('admin_eurobiotickets.') ||
    hostname.startsWith('admin-eurobiotickets.') ||
    hostname.startsWith('admin.')
  ) {
    return 'ADMIN';
  }

  if (
    hostname.startsWith('access_eurobiotickets.') ||
    hostname.startsWith('access-eurobiotickets.') ||
    hostname.startsWith('access.')
  ) {
    return 'ACCESS';
  }

  // 2. Fallback por ruta (Para entorno de preview airoapp.ai o localhost)
  if (pathname.startsWith('/admin')) return 'ADMIN';
  if (pathname.startsWith('/access')) return 'ACCESS';

  return 'PUBLIC';
}

export const PORTAL_DOMAINS = {
  PUBLIC: 'https://eurobiotickets.3imarketingdigital.com',
  ADMIN: 'https://admin_eurobiotickets.3imarketingdigital.com',
  ACCESS: 'https://access_eurobiotickets.3imarketingdigital.com'
};
