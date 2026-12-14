// Punto de entrada de producción: sirve la API (/api/*) y la web compilada (dist/).
import { iniciar } from './server/index.js';

iniciar().catch((err) => {
  console.error('No se pudo iniciar el servidor:', err.message);
  process.exit(1);
});
