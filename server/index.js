import { cargarConfig, validarConfigProduccion, correoConfigurado, whatsappConfigurado } from './config.js';
import { abrirDb } from './db.js';
import { crearApp } from './app.js';

export async function iniciar() {
  const cfg = cargarConfig();
  const problemas = validarConfigProduccion(cfg);
  if (problemas.length) {
    console.error('\n✖ Configuración de producción incompleta:\n' + problemas.map((p) => `  - ${p}`).join('\n') + '\n\nRevisa tu archivo .env (plantilla en .env.example).\n');
    process.exit(1);
  }
  const db = await abrirDb(cfg.dbPath);
  const demo = !cfg.prod && process.env.DEMO_SEED !== 'false';
  const app = await crearApp({ cfg, db, demo });
  await new Promise((resolve) => app.server.listen(cfg.port, cfg.host, resolve));

  console.log(`\n${cfg.marca} escuchando en ${cfg.publicUrl.startsWith('http://localhost') ? `http://localhost:${cfg.port}` : cfg.publicUrl} (puerto ${cfg.port})`);
  console.log(`  base de datos: ${cfg.dbPath} (${db.motor})`);
  console.log(`  pagos: ${cfg.pagos.modo === 'stripe' ? 'Stripe Checkout' : 'MODO DEMO (sin cobro real)'}`);
  console.log(`  email: ${correoConfigurado(cfg) ? 'SMTP configurado' : 'sin SMTP → los correos se guardan en data/outbox'}`);
  console.log(`  whatsapp automático: ${whatsappConfigurado(cfg) ? 'activado' : 'desactivado'}`);
  if (app.adminCreado) {
    console.log(`\n  Administrador creado: ${app.adminCreado.email}${app.adminCreado.password ? `\n  Contraseña temporal: ${app.adminCreado.password}   (cámbiala o define ADMIN_PASSWORD)` : ''}`);
  }
  console.log('');

  const apagar = async (senal) => {
    console.log(`\n${senal} recibido, cerrando…`);
    await app.cerrar();
    db.close();
    process.exit(0);
  };
  process.on('SIGINT', () => apagar('SIGINT'));
  process.on('SIGTERM', () => apagar('SIGTERM'));
  return app;
}
