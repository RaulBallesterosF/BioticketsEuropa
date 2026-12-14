import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import nodemailer from 'nodemailer';
import db from './db.js';
import {
  AVAILABLE_GATEWAYS,
  createPaymentSession,
  verifyStripePayment,
  stripeClient
} from './gateways.js';
import { buildAppleWalletPassJson, buildGoogleWalletSaveUrl } from './wallet.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// 1. Validación estricta de JWT_SECRET
const JWT_SECRET = process.env.JWT_SECRET;
if ((!JWT_SECRET || JWT_SECRET.length < 24) && process.env.NODE_ENV === 'production') {
  throw new Error('FATAL: JWT_SECRET debe definirse en Secretos/env con al menos 24 caracteres.');
}
const ACTIVE_JWT_SECRET = JWT_SECRET || 'dev_only_local_secret_change_in_prod_2026';

// 2. CORS restringido a los subdominios oficiales
const ALLOWED_ORIGINS = [
  'https://eurobiotickets.3imarketingdigital.com',
  'https://admin-eurobiotickets.3imarketingdigital.com',
  'https://access-eurobiotickets.3imarketingdigital.com',
  process.env.PUBLIC_DOMAIN,
  process.env.ADMIN_DOMAIN,
  process.env.ACCESS_DOMAIN,
  'http://localhost:3000',
  'http://localhost:5173'
].filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || ALLOWED_ORIGINS.includes(origin) || origin.endsWith('.airoapp.ai')) {
        return callback(null, true);
      }
      return callback(new Error('Origen no autorizado por política CORS'));
    },
    credentials: true
  })
);

// Migraciones seguras en SQLite (idempotencia offline, entrega de tickets y trazabilidad de acreditaciones)
const safeMigrations = [
  `ALTER TABLE scan_logs ADD COLUMN scan_uuid TEXT;`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_scan_logs_uuid ON scan_logs(scan_uuid);`,
  `ALTER TABLE orders ADD COLUMN email_delivery_status TEXT DEFAULT 'PENDING';`,
  `ALTER TABLE orders ADD COLUMN whatsapp_delivery_status TEXT DEFAULT 'PENDING';`,
  `ALTER TABLE orders ADD COLUMN delivery_error TEXT;`,
  `ALTER TABLE event_accreditations ADD COLUMN category TEXT DEFAULT 'STAFF';`,
  `ALTER TABLE event_accreditations ADD COLUMN lifecycle_status TEXT DEFAULT 'GENERATED';`,
  `ALTER TABLE event_accreditations ADD COLUMN print_count INTEGER DEFAULT 0;`,
  `ALTER TABLE event_accreditations ADD COLUMN last_printed_at TEXT;`,
  `ALTER TABLE event_accreditations ADD COLUMN delivered_at TEXT;`,
  `ALTER TABLE event_accreditations ADD COLUMN badge_design_json TEXT;`
];
for (const sql of safeMigrations) {
  try {
    db.exec(sql);
  } catch {
    // Columna o índice ya existente
  }
}

// ============================================================================
// GENERADOR DE PDF OFICIAL DE ENTRADA + ENTREGA AUTOMÁTICA (EMAIL Y WHATSAPP)
// ============================================================================

async function generateTicketPdfBuffer({ event, order, ticket }) {
  const qrDataUrl = await QRCode.toDataURL(ticket.qr_payload, {
    width: 320,
    margin: 1,
    color: { dark: '#0F172A', light: '#FFFFFF' }
  });

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  // Cabecera corporativa
  doc.setFillColor(15, 23, 42);
  doc.rect(14, 14, 182, 34, 'F');
  doc.setTextColor(16, 185, 129);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text('BIOTICKETS EUROPA · ENTRADA OFICIAL', 22, 24);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text(String(event.title || 'Evento').slice(0, 48), 22, 34);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.text(`${event.venue_name} · ${event.city} (${event.country})`, 22, 41);

  // Cuerpo de datos del asistente y localidad
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(14, 54, 182, 92, 4, 4, 'FD');

  doc.setTextColor(100, 116, 139);
  doc.setFontSize(8);
  doc.text('CÓDIGO DE ENTRADA', 22, 64);
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text(ticket.ticket_code, 22, 70);

  doc.setTextColor(100, 116, 139);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.text('LOCALIDAD / UBICACIÓN', 22, 80);
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text(String(ticket.seat_display || ''), 22, 86);

  doc.setTextColor(100, 116, 139);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.text('ASISTENTE NOMINATIVO', 22, 97);
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'bold');
  doc.text(`${ticket.attendee_name} (${ticket.attendee_doc_id || 'N/A'})`, 22, 103);

  doc.setTextColor(100, 116, 139);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.text('FECHA Y APERTURA DE PUERTAS', 22, 114);
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(10);
  doc.text(`${new Date(event.event_date).toLocaleString('es-ES')} · Puertas: ${event.doors_open || 'Según cartel'}`, 22, 120);

  doc.setTextColor(100, 116, 139);
  doc.setFontSize(8);
  doc.text('DESGLOSE FISCAL (IVA INCLUIDO)', 22, 131);
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9);
  doc.text(
    `Base: €${Number(ticket.base_price).toFixed(2)} + Gestión: €${Number(ticket.fee_amount).toFixed(2)} + IVA: €${Number(ticket.tax_amount).toFixed(2)} = TOTAL: €${Number(ticket.final_price).toFixed(2)}`,
    22,
    137
  );

  // QR de alta legibilidad a la derecha
  doc.addImage(qrDataUrl, 'PNG', 142, 62, 46, 46);
  doc.setFontSize(7);
  doc.setTextColor(71, 85, 105);
  doc.text('Presenta este QR en puerta', 146, 113);
  doc.text(`Pedido: ${order.order_number}`, 146, 118);

  // Pie legal
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Entrada personal e intransferible de un solo uso. Cualquier duplicado será rechazado automáticamente en el control de acceso.',
    14,
    158
  );

  const arrayBuffer = doc.output('arraybuffer');
  return Buffer.from(arrayBuffer);
}

async function dispatchOrderDeliveries(orderId) {
  const order = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(orderId);
  if (!order || order.status !== 'PAID') return { email: 'SKIPPED', whatsapp: 'SKIPPED' };

  const event = db.prepare(`SELECT * FROM events WHERE id = ?`).get(order.event_id);
  const tickets = db.prepare(`SELECT * FROM tickets WHERE order_id = ? AND status = 'VALID'`).all(orderId);
  const channels = JSON.parse(order.delivery_channels_json || '["EMAIL"]');
  const publicDomain = process.env.PUBLIC_DOMAIN || 'https://eurobiotickets.3imarketingdigital.com';

  let emailStatus = channels.includes('EMAIL') ? 'PENDING' : 'NOT_REQUESTED';
  let whatsappStatus = channels.includes('WHATSAPP') ? 'PENDING' : 'NOT_REQUESTED';
  const errors = [];

  // 1. Envío automático por Email con PDFs adjuntos
  if (channels.includes('EMAIL')) {
    try {
      if (!process.env.SMTP_HOST || !process.env.SMTP_USER || !process.env.SMTP_PASS) {
        emailStatus = 'SMTP_NOT_CONFIGURED';
        errors.push('Faltan credenciales SMTP_HOST/SMTP_USER/SMTP_PASS en Secretos para enviar correos.');
      } else {
        const transporter = nodemailer.createTransport({
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT || 587),
          secure: Number(process.env.SMTP_PORT || 587) === 465,
          auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        });

        const attachments = [];
        for (const t of tickets) {
          const pdfBuf = await generateTicketPdfBuffer({ event, order, ticket: t });
          attachments.push({
            filename: `${t.ticket_code}_${event.slug}.pdf`,
            content: pdfBuf,
            contentType: 'application/pdf'
          });
        }

        const downloadLinksHtml = tickets
          .map(
            (t) =>
              `<li><strong>${t.ticket_code}</strong> (${t.seat_display}) - ${t.attendee_name} · <a href="${publicDomain}/api/public/tickets/${t.id}/pdf?token=${encodeURIComponent(t.qr_payload)}">Descargar PDF</a></li>`
          )
          .join('');

        await transporter.sendMail({
          from: process.env.SMTP_FROM || `"Biotickets Europa" <${process.env.SMTP_USER}>`,
          to: order.buyer_email,
          subject: `Tus entradas para ${event.title} · Pedido ${order.order_number}`,
          html: `
            <div style="font-family:sans-serif;max-width:600px;margin:auto;color:#0f172a">
              <h2 style="color:#059669">¡Compra confirmada!</h2>
              <p>Hola <strong>${order.buyer_name}</strong>, adjuntamos tus entradas oficiales en PDF para <strong>${event.title}</strong> (${event.venue_name}, ${event.city}).</p>
              <ul>${downloadLinksHtml}</ul>
              <p style="font-size:12px;color:#64748b">Referencia de pedido: ${order.order_number}</p>
            </div>
          `,
          attachments
        });
        emailStatus = 'SENT';
      }
    } catch (err) {
      emailStatus = 'FAILED';
      errors.push(`Email: ${err.message}`);
    }
  }

  // 2. Envío automático por WhatsApp (Meta WhatsApp Cloud API si está configurada)
  if (channels.includes('WHATSAPP')) {
    try {
      const waToken = process.env.WHATSAPP_API_TOKEN;
      const waPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
      const cleanPhone = String(order.buyer_phone || '').replace(/[^\d]/g, '');

      if (!waToken || !waPhoneId) {
        whatsappStatus = 'API_NOT_CONFIGURED';
        errors.push('Faltan WHATSAPP_API_TOKEN y WHATSAPP_PHONE_NUMBER_ID para envío automático por WhatsApp.');
      } else if (!cleanPhone) {
        whatsappStatus = 'INVALID_PHONE';
        errors.push('Teléfono del comprador inválido para WhatsApp.');
      } else {
        const firstTicket = tickets[0];
        const pdfUrl = `${publicDomain}/api/public/tickets/${firstTicket.id}/pdf?token=${encodeURIComponent(firstTicket.qr_payload)}`;

        const waRes = await fetch(`https://graph.facebook.com/v20.0/${waPhoneId}/messages`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${waToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: cleanPhone,
            type: 'text',
            text: {
              body: `🎟️ *Biotickets Europa* - ¡Hola ${order.buyer_name}! Tu compra *${order.order_number}* para *${event.title}* está confirmada (${tickets.length} entrada/s). Descarga tu entrada oficial PDF con QR aquí: ${pdfUrl}`
            }
          })
        });

        if (!waRes.ok) {
          const errBody = await waRes.text();
          throw new Error(errBody);
        }
        whatsappStatus = 'SENT';
      }
    } catch (err) {
      whatsappStatus = 'FAILED';
      errors.push(`WhatsApp: ${err.message}`);
    }
  }

  db.prepare(
    `UPDATE orders SET email_delivery_status = ?, whatsapp_delivery_status = ?, delivery_error = ? WHERE id = ?`
  ).run(emailStatus, whatsappStatus, errors.length > 0 ? errors.join(' | ') : null, orderId);

  return { emailStatus, whatsappStatus, errors };
}

// ============================================================================
// WEBHOOK OFICIAL DE STRIPE
// ============================================================================
app.post('/api/webhooks/stripe', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['stripe-signature'];
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!stripeClient || !webhookSecret || webhookSecret.includes('reemplazar')) {
    return res.status(503).json({ error: 'Webhook de Stripe no configurado' });
  }

  let event;
  try {
    event = stripeClient.webhooks.constructEvent(req.body, sig, webhookSecret);
  } catch (err) {
    return res.status(400).send(`Webhook Signature Error: ${err.message}`);
  }

  if (event.type === 'payment_intent.succeeded') {
    const intent = event.data.object;
    const orderId = intent.metadata?.orderId;
    const sessionId = intent.metadata?.sessionId;
    if (orderId) {
      try {
        confirmOrderTx(orderId, intent.id, sessionId || '');
        await dispatchOrderDeliveries(orderId);
      } catch (err) {
        console.error('[Stripe Webhook Confirm Error]:', err.message);
      }
    }
  }

  res.json({ received: true });
});

app.use(express.json({ limit: '25mb' }));

// ============================================================================
// AUDITORÍA, PRECIOS Y AUTENTICACIÓN
// ============================================================================

function logAudit({ userId = null, action, entityType, entityId = null, details = null, ip = '' }) {
  try {
    db.prepare(
      `INSERT INTO audit_logs (user_id, action, entity_type, entity_id, details_json, ip_address)
       VALUES (?, ?, ?, ?, ?, ?)`
    ).run(userId, action, entityType, entityId, details ? JSON.stringify(details) : null, ip);
  } catch (err) {
    console.error('[Audit Error]:', err.message);
  }
}

export function calculatePricing(basePrice, feePercent, feeFixed, taxPercent) {
  const base = Number(basePrice || 0);
  const fee = Number(((base * (Number(feePercent || 0) / 100)) + Number(feeFixed || 0)).toFixed(2));
  const taxableBase = base + fee;
  const tax = Number((taxableBase * (Number(taxPercent || 0) / 100)).toFixed(2));
  const finalPrice = Number((base + fee + tax).toFixed(2));
  return { base, fee, tax, finalPrice };
}

function requireAuth(allowedRoles = []) {
  return (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Autenticación requerida' });
    }
    try {
      const token = authHeader.split(' ')[1];
      const decoded = jwt.verify(token, ACTIVE_JWT_SECRET);
      if (allowedRoles.length > 0 && !allowedRoles.includes(decoded.role)) {
        return res.status(403).json({ error: 'Permisos insuficientes' });
      }
      req.user = decoded;
      next();
    } catch {
      return res.status(401).json({ error: 'Sesión expirada o inválida' });
    }
  };
}

// Liberación automática cada 20s
const releaseExpiredLocksTx = db.transaction(() => {
  db.prepare(
    `UPDATE event_seats
     SET status = 'AVAILABLE', locked_by_session = NULL, locked_until = NULL
     WHERE status = 'RESERVED' AND datetime(locked_until) < datetime('now')`
  ).run();

  const expiredGa = db.prepare(
    `SELECT id, zone_id, quantity FROM general_admission_locks WHERE datetime(expires_at) < datetime('now')`
  ).all();

  for (const lock of expiredGa) {
    db.prepare(`UPDATE event_zones SET reserved_count = MAX(0, reserved_count - ?) WHERE id = ?`).run(lock.quantity, lock.zone_id);
    db.prepare(`DELETE FROM general_admission_locks WHERE id = ?`).run(lock.id);
  }
});

setInterval(() => {
  try {
    releaseExpiredLocksTx();
  } catch (err) {
    console.error('[Cron Reservas]:', err.message);
  }
}, 20000);

// Healthcheck
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, status: 'RUNNING', timestamp: new Date().toISOString() });
});

// Auth & Bootstrap
app.get('/api/auth/setup-status', (_req, res) => {
  const row = db.prepare(`SELECT COUNT(*) AS total FROM users WHERE role = 'SUPERADMIN'`).get();
  res.json({ needsSetup: row.total === 0 });
});

app.post('/api/auth/bootstrap-admin', async (req, res) => {
  const { full_name, email, password, setup_token } = req.body;
  const row = db.prepare(`SELECT COUNT(*) AS total FROM users WHERE role = 'SUPERADMIN'`).get();
  if (row.total > 0) return res.status(403).json({ error: 'El administrador principal ya fue creado.' });

  const requiredToken = process.env.ADMIN_SETUP_TOKEN;
  if (requiredToken && setup_token !== requiredToken) {
    return res.status(403).json({ error: 'Código ADMIN_SETUP_TOKEN inválido.' });
  }
  if (!password || password.length < 10) {
    return res.status(400).json({ error: 'La contraseña debe tener al menos 10 caracteres.' });
  }

  const id = uuidv4();
  const hash = await bcrypt.hash(password, 12);
  db.prepare(`INSERT INTO users (id, full_name, email, password_hash, role) VALUES (?, ?, ?, ?, 'SUPERADMIN')`)
    .run(id, full_name, email.toLowerCase().trim(), hash);

  logAudit({ userId: id, action: 'BOOTSTRAP_SUPERADMIN', entityType: 'USER', entityId: id, ip: req.ip });
  res.json({ created: true });
});

app.post('/api/auth/login', async (req, res) => {
  const { email, password, portal } = req.body;
  const user = db.prepare(`SELECT * FROM users WHERE email = ? AND is_active = 1`).get((email || '').toLowerCase().trim());
  if (!user) return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });

  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) return res.status(401).json({ error: 'Usuario o contraseña incorrectos' });

  if (portal === 'ADMIN' && user.role === 'GATE_OPERATOR') {
    return res.status(403).json({ error: 'Cuenta exclusiva de Control de Acceso.' });
  }

  const token = jwt.sign(
    { id: user.id, email: user.email, name: user.full_name, role: user.role, gate: user.assigned_gate },
    ACTIVE_JWT_SECRET,
    { expiresIn: '12h' }
  );

  res.json({
    token,
    user: { id: user.id, full_name: user.full_name, email: user.email, role: user.role, assigned_gate: user.assigned_gate }
  });
});

app.get('/api/admin/users', requireAuth(['SUPERADMIN']), (_req, res) => {
  res.json(db.prepare(`SELECT id, full_name, email, role, assigned_gate, is_active, created_at FROM users ORDER BY created_at DESC`).all());
});

app.post('/api/admin/users', requireAuth(['SUPERADMIN']), async (req, res) => {
  const { full_name, email, password, role, assigned_gate } = req.body;
  try {
    const id = uuidv4();
    const hash = await bcrypt.hash(password, 10);
    db.prepare(`INSERT INTO users (id, full_name, email, password_hash, role, assigned_gate) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(id, full_name, email.toLowerCase().trim(), hash, role || 'GATE_OPERATOR', assigned_gate || null);
    res.json({ id, full_name, email, role, assigned_gate });
  } catch {
    res.status(400).json({ error: 'El correo ya está registrado.' });
  }
});

// ============================================================================
// PASARELAS, PLANTILLAS Y EVENTOS (CON REMAPEO DE ZONAS EN MAP_CANVAS_JSON)
// ============================================================================

app.get('/api/admin/gateways', requireAuth(['SUPERADMIN', 'PROMOTER']), (_req, res) => {
  res.json(AVAILABLE_GATEWAYS);
});

app.get('/api/admin/templates', requireAuth(['SUPERADMIN', 'PROMOTER']), (_req, res) => {
  res.json(
    db.prepare(`SELECT id, name, city, country, total_capacity, canvas_width, canvas_height, updated_at FROM venue_templates ORDER BY updated_at DESC`).all()
  );
});

app.get('/api/admin/templates/:id', requireAuth(['SUPERADMIN', 'PROMOTER']), (req, res) => {
  const tpl = db.prepare(`SELECT * FROM venue_templates WHERE id = ?`).get(req.params.id);
  if (!tpl) return res.status(404).json({ error: 'Plantilla no encontrada' });
  res.json(tpl);
});

app.post('/api/admin/templates', requireAuth(['SUPERADMIN', 'PROMOTER']), (req, res) => {
  const { id, name, city, country, total_capacity, background_image, canvas_width, canvas_height, map_json } = req.body;
  const templateId = id || uuidv4();
  db.prepare(
    `INSERT INTO venue_templates (id, name, city, country, total_capacity, background_image, canvas_width, canvas_height, map_json, created_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(id) DO UPDATE SET
       name = excluded.name, city = excluded.city, country = excluded.country,
       total_capacity = excluded.total_capacity, background_image = excluded.background_image,
       canvas_width = excluded.canvas_width, canvas_height = excluded.canvas_height,
       map_json = excluded.map_json, updated_at = datetime('now')`
  ).run(
    templateId, name, city || 'Madrid', country || 'España', Number(total_capacity || 0),
    background_image || null, Number(canvas_width || 1200), Number(canvas_height || 800),
    typeof map_json === 'string' ? map_json : JSON.stringify(map_json), req.user.id
  );
  res.json({ id: templateId, message: 'Mapa guardado en la biblioteca' });
});

app.get('/api/admin/events', requireAuth(['SUPERADMIN', 'PROMOTER', 'FINANCE', 'GATE_OPERATOR']), (_req, res) => {
  const rows = db.prepare(
    `SELECT e.*,
       (SELECT COALESCE(SUM(total_capacity), 0) FROM event_zones WHERE event_id = e.id) AS total_capacity,
       (SELECT COUNT(*) FROM tickets WHERE event_id = e.id AND status IN ('VALID', 'USED')) AS tickets_sold,
       (SELECT COALESCE(SUM(total_paid), 0) FROM orders WHERE event_id = e.id AND status = 'PAID') AS gross_revenue
     FROM events e ORDER BY e.event_date DESC`
  ).all();
  res.json(rows);
});

app.get('/api/admin/events/:id', requireAuth(['SUPERADMIN', 'PROMOTER', 'FINANCE']), (req, res) => {
  const event = db.prepare(`SELECT * FROM events WHERE id = ?`).get(req.params.id);
  if (!event) return res.status(404).json({ error: 'Evento no encontrado' });

  const zones = db.prepare(`SELECT * FROM event_zones WHERE event_id = ?`).all(req.params.id);
  const seats = db.prepare(`SELECT * FROM event_seats WHERE event_id = ?`).all(req.params.id);
  res.json({ event, zones, seats });
});

const upsertEventTx = db.transaction((payload, userId) => {
  const {
    id, title, subtitle, description, category, venue_name, city, country,
    enabled_gateways, event_date, doors_open, banner_url, status, reservation_timeout_minutes,
    source_template_id, map_canvas_json, zones, seats
  } = payload;

  const evId = id || uuidv4();
  const baseSlug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  const slug = `${baseSlug}-${evId.slice(0, 6)}`;
  const gatewaysStr = JSON.stringify(
    Array.isArray(enabled_gateways) && enabled_gateways.length > 0
      ? enabled_gateways.filter((g) => g === 'STRIPE_CARD' || g === 'STRIPE_BIZUM')
      : ['STRIPE_CARD', 'STRIPE_BIZUM']
  );

  // 1. Generar mapa de IDs temporales -> UUID reales
  const zoneIdMap = {};
  const resolvedZones = (zones || []).map((z) => {
    const zId = z.id && !z.id.startsWith('zone_') ? z.id : uuidv4();
    if (z.id) zoneIdMap[z.id] = zId;
    if (z.tempId) zoneIdMap[z.tempId] = zId;
    return { ...z, resolvedId: zId };
  });

  // 2. Remapear shapes[].zone_id dentro de map_canvas_json para que coincida con UUID real
  let parsedCanvas = {};
  try {
    parsedCanvas = typeof map_canvas_json === 'string' ? JSON.parse(map_canvas_json) : (map_canvas_json || {});
  } catch {
    parsedCanvas = {};
  }
  if (Array.isArray(parsedCanvas.shapes)) {
    parsedCanvas.shapes = parsedCanvas.shapes.map((sh) => ({
      ...sh,
      zone_id: sh.zone_id && zoneIdMap[sh.zone_id] ? zoneIdMap[sh.zone_id] : sh.zone_id
    }));
  }

  db.prepare(
    `INSERT INTO events (id, slug, title, subtitle, description, category, venue_name, city, country, currency, enabled_gateways_json, event_date, doors_open, banner_url, status, reservation_timeout_minutes, source_template_id, map_canvas_json, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'EUR', ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       title = excluded.title, subtitle = excluded.subtitle, description = excluded.description,
       category = excluded.category, venue_name = excluded.venue_name, city = excluded.city,
       country = excluded.country, currency = 'EUR', enabled_gateways_json = excluded.enabled_gateways_json,
       event_date = excluded.event_date, doors_open = excluded.doors_open, banner_url = excluded.banner_url,
       status = excluded.status, reservation_timeout_minutes = excluded.reservation_timeout_minutes,
       map_canvas_json = excluded.map_canvas_json`
  ).run(
    evId, slug, title, subtitle || '', description || '', category || 'Concierto',
    venue_name, city, country || 'España', gatewaysStr, event_date,
    doors_open || null, banner_url || null, status || 'PUBLISHED', Number(reservation_timeout_minutes || 15),
    source_template_id || null, JSON.stringify(parsedCanvas), userId
  );

  // 3. Sincronizar eliminación segura de zonas retiradas
  const incomingZoneIds = new Set(resolvedZones.map((z) => z.resolvedId));
  const existingZones = db.prepare(`SELECT id, name FROM event_zones WHERE event_id = ?`).all(evId);
  for (const ez of existingZones) {
    if (!incomingZoneIds.has(ez.id)) {
      const hasSales = db.prepare(`SELECT COUNT(*) AS c FROM tickets WHERE zone_id = ?`).get(ez.id).c;
      if (hasSales > 0) {
        throw new Error(`No se puede eliminar la localidad "${ez.name}" porque ya tiene entradas asociadas.`);
      }
      db.prepare(`DELETE FROM event_seats WHERE zone_id = ?`).run(ez.id);
      db.prepare(`DELETE FROM event_zones WHERE id = ?`).run(ez.id);
    }
  }

  for (const z of resolvedZones) {
    const pricing = calculatePricing(z.base_price, z.service_fee_percent, z.service_fee_fixed, z.tax_percent);
    db.prepare(
      `INSERT INTO event_zones (id, event_id, name, color, zone_type, sell_whole_table, base_price, service_fee_percent, service_fee_fixed, tax_percent, final_public_price, total_capacity)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name, color = excluded.color, zone_type = excluded.zone_type,
         sell_whole_table = excluded.sell_whole_table, base_price = excluded.base_price,
         service_fee_percent = excluded.service_fee_percent, service_fee_fixed = excluded.service_fee_fixed,
         tax_percent = excluded.tax_percent, final_public_price = excluded.final_public_price,
         total_capacity = excluded.total_capacity`
    ).run(
      z.resolvedId, evId, z.name, z.color || '#2563EB', z.zone_type || 'SEATED',
      z.sell_whole_table ? 1 : 0, pricing.base, Number(z.service_fee_percent || 0),
      Number(z.service_fee_fixed || 0), Number(z.tax_percent || 21), pricing.finalPrice,
      Number(z.total_capacity || 0)
    );
  }

  if (Array.isArray(seats)) {
    db.prepare(`DELETE FROM event_seats WHERE event_id = ? AND status IN ('AVAILABLE', 'BLOCKED')`).run(evId);
    const insertSeat = db.prepare(
      `INSERT OR IGNORE INTO event_seats (id, event_id, zone_id, seat_type, table_group, row_label, seat_label, pos_x, pos_y, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const s of seats) {
      if (s.status === 'SOLD' || s.status === 'RESERVED') continue;
      const resolvedZoneId = zoneIdMap[s.zone_id] || s.zone_id;
      insertSeat.run(
        s.id || `${evId}_${uuidv4().slice(0, 8)}`, evId, resolvedZoneId,
        s.seat_type || 'SEAT', s.table_group || null, s.row_label || null,
        s.seat_label, s.pos_x, s.pos_y, s.status || 'AVAILABLE'
      );
    }
  }

  return evId;
});

app.post('/api/admin/events', requireAuth(['SUPERADMIN', 'PROMOTER']), (req, res) => {
  try {
    const eventId = upsertEventTx(req.body, req.user.id);
    logAudit({ userId: req.user.id, action: 'UPSERT_EVENT', entityType: 'EVENT', entityId: eventId, ip: req.ip });
    res.json({ id: eventId, message: 'Evento guardado correctamente' });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.get('/api/admin/events/:id/financial-report', requireAuth(['SUPERADMIN', 'PROMOTER', 'FINANCE']), (req, res) => {
  const { id } = req.params;
  const totals = db.prepare(
    `SELECT COUNT(*) AS total_orders,
            COALESCE(SUM(subtotal_base), 0) AS net_promoter,
            COALESCE(SUM(total_fees), 0) AS ticketing_fees,
            COALESCE(SUM(total_taxes), 0) AS taxes_collected,
            COALESCE(SUM(total_paid), 0) AS gross_total
     FROM orders WHERE event_id = ? AND status = 'PAID'`
  ).get(id);

  const byZone = db.prepare(
    `SELECT z.name AS zone_name, z.final_public_price, COUNT(t.id) AS sold_tickets,
            COALESCE(SUM(t.base_price), 0) AS net_amount,
            COALESCE(SUM(t.fee_amount), 0) AS fee_amount,
            COALESCE(SUM(t.tax_amount), 0) AS tax_amount,
            COALESCE(SUM(t.final_price), 0) AS gross_amount
     FROM event_zones z
     LEFT JOIN tickets t ON t.zone_id = z.id AND t.status IN ('VALID', 'USED')
     WHERE z.event_id = ?
     GROUP BY z.id`
  ).all(id);

  const byGateway = db.prepare(
    `SELECT payment_provider, COUNT(*) AS count, COALESCE(SUM(total_paid), 0) AS total
     FROM orders WHERE event_id = ? AND status = 'PAID' GROUP BY payment_provider`
  ).all(id);

  res.json({ totals, byZone, byGateway });
});

// ============================================================================
// TIENDA PÚBLICA, BLOQUEOS, CHECKOUT Y DESCARGA DE PDF
// ============================================================================

app.get('/api/public/events', (_req, res) => {
  const events = db.prepare(
    `SELECT e.id, e.slug, e.title, e.subtitle, e.category, e.venue_name, e.city, e.country, e.currency,
            e.enabled_gateways_json, e.event_date, e.doors_open, e.banner_url, e.status,
            (SELECT MIN(final_public_price) FROM event_zones WHERE event_id = e.id) AS min_price
     FROM events e
     WHERE e.status IN ('PUBLISHED', 'SOLD_OUT', 'PAST')
     ORDER BY CASE WHEN e.status = 'PAST' THEN 1 ELSE 0 END, e.event_date ASC`
  ).all();
  res.json(events);
});

app.get('/api/public/events/:slugOrId', (req, res) => {
  const event = db.prepare(`SELECT * FROM events WHERE slug = ? OR id = ?`).get(req.params.slugOrId, req.params.slugOrId);
  if (!event || event.status === 'DRAFT' || event.status === 'CANCELLED') {
    return res.status(404).json({ error: 'Evento no disponible' });
  }

  const zones = db.prepare(
    `SELECT id, name, color, zone_type, sell_whole_table, base_price, service_fee_percent, service_fee_fixed, tax_percent, final_public_price,
            total_capacity, sold_count, reserved_count,
            MAX(0, total_capacity - sold_count - reserved_count) AS available_capacity
     FROM event_zones WHERE event_id = ?`
  ).all(event.id);

  const seats = db.prepare(
    `SELECT id, zone_id, seat_type, table_group, row_label, seat_label, pos_x, pos_y, status
     FROM event_seats WHERE event_id = ?`
  ).all(event.id);

  res.json({ event, zones, seats });
});

const lockSelectionTx = db.transaction(({ eventId, sessionId, seatIds, generalItems }) => {
  const event = db.prepare(`SELECT reservation_timeout_minutes, status FROM events WHERE id = ?`).get(eventId);
  if (!event || event.status !== 'PUBLISHED') {
    throw new Error('Este evento no admite reservas en este momento.');
  }

  const timeoutMin = event.reservation_timeout_minutes || 15;
  const expiresAtIso = new Date(Date.now() + timeoutMin * 60 * 1000).toISOString();

  // Liberar bloqueos previos de esta sesión
  db.prepare(
    `UPDATE event_seats SET status = 'AVAILABLE', locked_by_session = NULL, locked_until = NULL
     WHERE event_id = ? AND status = 'RESERVED' AND locked_by_session = ?`
  ).run(eventId, sessionId);

  const prevGa = db.prepare(`SELECT id, zone_id, quantity FROM general_admission_locks WHERE event_id = ? AND session_id = ?`).all(eventId, sessionId);
  for (const item of prevGa) {
    db.prepare(`UPDATE event_zones SET reserved_count = MAX(0, reserved_count - ?) WHERE id = ?`).run(item.quantity, item.zone_id);
    db.prepare(`DELETE FROM general_admission_locks WHERE id = ?`).run(item.id);
  }

  if ((!seatIds || seatIds.length === 0) && (!generalItems || generalItems.length === 0)) {
    return { expiresAt: null, timeoutMinutes: timeoutMin };
  }

  for (const seatId of seatIds) {
    const seat = db.prepare(`SELECT id, seat_label, status, locked_by_session FROM event_seats WHERE event_id = ? AND id = ?`).get(eventId, seatId);
    if (!seat) throw new Error('Uno de los asientos seleccionados ya no existe.');
    if (seat.status !== 'AVAILABLE' && !(seat.status === 'RESERVED' && seat.locked_by_session === sessionId)) {
      throw new Error(`El asiento ${seat.seat_label} acaba de ser ocupado.`);
    }
    db.prepare(`UPDATE event_seats SET status = 'RESERVED', locked_by_session = ?, locked_until = ? WHERE id = ?`)
      .run(sessionId, expiresAtIso, seatId);
  }

  for (const ga of generalItems) {
    if (!ga.quantity || ga.quantity <= 0) continue;
    const zone = db.prepare(`SELECT id, name, total_capacity, sold_count, reserved_count FROM event_zones WHERE id = ? AND event_id = ?`).get(ga.zoneId, eventId);
    if (!zone) throw new Error('Localidad general no encontrada.');
    const available = zone.total_capacity - zone.sold_count - zone.reserved_count;
    if (available < ga.quantity) {
      throw new Error(`Solo quedan ${available} entradas disponibles en ${zone.name}.`);
    }
    db.prepare(`UPDATE event_zones SET reserved_count = reserved_count + ? WHERE id = ?`).run(ga.quantity, ga.zoneId);
    db.prepare(`INSERT INTO general_admission_locks (id, event_id, zone_id, session_id, quantity, expires_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(uuidv4(), eventId, ga.zoneId, sessionId, ga.quantity, expiresAtIso);
  }

  return { expiresAt: expiresAtIso, timeoutMinutes: timeoutMin };
});

app.post('/api/public/events/:eventId/lock', (req, res) => {
  const { sessionId, seatIds = [], generalItems = [] } = req.body;
  if (!sessionId) return res.status(400).json({ error: 'sessionId requerido' });
  try {
    const result = lockSelectionTx({ eventId: req.params.eventId, sessionId, seatIds, generalItems });
    res.json({ locked: true, ...result });
  } catch (err) {
    res.status(409).json({ locked: false, error: err.message });
  }
});

const createOrderTx = db.transaction((payload, clientIp) => {
  const { eventId, sessionId, buyer, attendees, deliveryChannels, gdprMarketingAccepted, paymentProvider } = payload;

  const event = db.prepare(`SELECT * FROM events WHERE id = ?`).get(eventId);
  if (!event || event.status !== 'PUBLISHED') throw new Error('Evento no disponible para venta.');

  const lockedSeats = db.prepare(
    `SELECT s.*, z.base_price, z.service_fee_percent, z.service_fee_fixed, z.tax_percent, z.name AS zone_name
     FROM event_seats s JOIN event_zones z ON s.zone_id = z.id
     WHERE s.event_id = ? AND s.status = 'RESERVED' AND s.locked_by_session = ?`
  ).all(eventId, sessionId);

  const lockedGa = db.prepare(
    `SELECT g.*, z.base_price, z.service_fee_percent, z.service_fee_fixed, z.tax_percent, z.name AS zone_name
     FROM general_admission_locks g JOIN event_zones z ON g.zone_id = z.id
     WHERE g.event_id = ? AND g.session_id = ?`
  ).all(eventId, sessionId);

  if (lockedSeats.length === 0 && lockedGa.length === 0) {
    throw new Error('Tu tiempo de reserva ha expirado. Vuelve a seleccionar tus localidades.');
  }

  const orderId = uuidv4();
  const orderNumber = `BT-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
  const gdprToken = uuidv4();

  let subtotalBase = 0;
  let totalFees = 0;
  let totalTaxes = 0;
  let totalPaid = 0;
  const ticketsToCreate = [];
  let idx = 0;

  for (const seat of lockedSeats) {
    const p = calculatePricing(seat.base_price, seat.service_fee_percent, seat.service_fee_fixed, seat.tax_percent);
    subtotalBase += p.base;
    totalFees += p.fee;
    totalTaxes += p.tax;
    totalPaid += p.finalPrice;

    const att = attendees?.[idx++] || { name: buyer.name, docId: buyer.docId, email: buyer.email };
    ticketsToCreate.push({
      zoneId: seat.zone_id,
      seatId: seat.id,
      seatDisplay: `${seat.zone_name} · ${seat.row_label ? `Fila ${seat.row_label} · ` : ''}${seat.seat_label}`,
      attendee: att,
      pricing: p
    });
  }

  for (const ga of lockedGa) {
    const p = calculatePricing(ga.base_price, ga.service_fee_percent, ga.service_fee_fixed, ga.tax_percent);
    for (let i = 0; i < ga.quantity; i++) {
      subtotalBase += p.base;
      totalFees += p.fee;
      totalTaxes += p.tax;
      totalPaid += p.finalPrice;

      const att = attendees?.[idx++] || { name: buyer.name, docId: buyer.docId, email: buyer.email };
      ticketsToCreate.push({
        zoneId: ga.zone_id,
        seatId: null,
        seatDisplay: `${ga.zone_name} · Admisión General`,
        attendee: att,
        pricing: p
      });
    }
  }

  const orderRecord = {
    id: orderId,
    order_number: orderNumber,
    total_paid: Number(totalPaid.toFixed(2)),
    currency: 'EUR'
  };

  db.prepare(
    `INSERT INTO orders (id, order_number, event_id, buyer_name, buyer_email, buyer_phone, buyer_doc_id, buyer_country, delivery_channels_json, gdpr_privacy_accepted, gdpr_marketing_accepted, gdpr_ip, gdpr_token, currency, subtotal_base, total_fees, total_taxes, total_paid, payment_provider, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 'EUR', ?, ?, ?, ?, ?, 'PENDING')`
  ).run(
    orderId, orderNumber, eventId, buyer.name, buyer.email, buyer.phone, buyer.docId, buyer.country,
    JSON.stringify(deliveryChannels || ['EMAIL']), gdprMarketingAccepted ? 1 : 0, clientIp, gdprToken,
    subtotalBase.toFixed(2), totalFees.toFixed(2), totalTaxes.toFixed(2), totalPaid.toFixed(2), paymentProvider
  );

  const insertTicket = db.prepare(
    `INSERT INTO tickets (id, ticket_code, qr_payload, order_id, event_id, zone_id, seat_id, seat_display, attendee_name, attendee_doc_id, attendee_email, base_price, fee_amount, tax_amount, final_price, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')`
  );

  for (const t of ticketsToCreate) {
    const tId = uuidv4();
    const ticketCode = `TKT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const qrPayload = `BT_TKT|${eventId}|${tId}|${crypto.createHmac('sha256', ACTIVE_JWT_SECRET).update(tId).digest('hex').slice(0, 16)}`;

    insertTicket.run(
      tId, ticketCode, qrPayload, orderId, eventId, t.zoneId, t.seatId, t.seatDisplay,
      t.attendee.name, t.attendee.docId, t.attendee.email || buyer.email,
      t.pricing.base, t.pricing.fee, t.pricing.tax, t.pricing.finalPrice
    );
  }

  return { order: orderRecord };
});

app.post('/api/public/checkout', async (req, res) => {
  if (!req.body.gdprPrivacyAccepted) {
    return res.status(400).json({ error: 'Debes aceptar la Política de Privacidad (RGPD) para continuar.' });
  }
  try {
    const { order } = createOrderTx(req.body, req.ip);
    const gateway = await createPaymentSession({
      provider: req.body.paymentProvider,
      order,
      sessionId: req.body.sessionId
    });

    if (gateway.paymentIntentId) {
      db.prepare(`UPDATE orders SET payment_reference = ? WHERE id = ?`).run(gateway.paymentIntentId, order.id);
    }

    res.json({
      orderId: order.id,
      orderNumber: order.order_number,
      totalPaid: order.total_paid,
      currency: order.currency,
      gateway
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Transacción atómica con validación de propiedad de reserva
const confirmOrderTx = db.transaction((orderId, verifiedReference, sessionId) => {
  const order = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(orderId);
  if (!order) throw new Error('Orden no encontrada');
  if (order.status === 'PAID') return order;

  const tickets = db.prepare(`SELECT id, seat_id FROM tickets WHERE order_id = ?`).all(orderId);

  // Verificar que los asientos sigan reservados por esta sesión y no hayan sido vendidos a otro
  for (const t of tickets) {
    if (t.seat_id) {
      const seat = db.prepare(`SELECT status, locked_by_session, seat_label FROM event_seats WHERE id = ?`).get(t.seat_id);
      if (!seat || seat.status === 'SOLD' || (sessionId && seat.status === 'RESERVED' && seat.locked_by_session !== sessionId)) {
        throw new Error(`Conflicto de inventario en ${seat?.seat_label || 'localidad'}: la reserva expiró antes de confirmar el pago.`);
      }
    }
  }

  db.prepare(`UPDATE orders SET status = 'PAID', payment_reference = ? WHERE id = ?`).run(verifiedReference, orderId);
  db.prepare(`UPDATE tickets SET status = 'VALID' WHERE order_id = ? AND status = 'PENDING'`).run(orderId);

  for (const t of tickets) {
    if (t.seat_id) {
      db.prepare(`UPDATE event_seats SET status = 'SOLD', order_id = ?, locked_by_session = NULL, locked_until = NULL WHERE id = ?`)
        .run(orderId, t.seat_id);
    }
  }

  if (sessionId) {
    const gaLocks = db.prepare(`SELECT id, zone_id, quantity FROM general_admission_locks WHERE event_id = ? AND session_id = ?`).all(order.event_id, sessionId);
    for (const lock of gaLocks) {
      db.prepare(`UPDATE event_zones SET sold_count = sold_count + ?, reserved_count = MAX(0, reserved_count - ?) WHERE id = ?`)
        .run(lock.quantity, lock.quantity, lock.zone_id);
      db.prepare(`DELETE FROM general_admission_locks WHERE id = ?`).run(lock.id);
    }
  }

  return db.prepare(`SELECT * FROM orders WHERE id = ?`).get(orderId);
});

app.post('/api/public/orders/:orderId/confirm', async (req, res) => {
  try {
    const existingOrder = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(req.params.orderId);
    if (!existingOrder) return res.status(404).json({ error: 'Orden no encontrada' });

    if (existingOrder.status !== 'PAID') {
      const paymentIntentId = req.body.paymentIntentId || existingOrder.payment_reference;
      const expectedCents = Math.round(Number(existingOrder.total_paid) * 100);

      const verification = await verifyStripePayment({
        paymentIntentId,
        expectedOrderId: existingOrder.id,
        expectedAmountCents: expectedCents
      });

      confirmOrderTx(existingOrder.id, verification.reference, req.body.sessionId);
    }

    // Disparar entrega automática por Email y WhatsApp
    const deliveryReport = await dispatchOrderDeliveries(existingOrder.id);

    const order = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(existingOrder.id);
    const event = db.prepare(`SELECT * FROM events WHERE id = ?`).get(order.event_id);
    const rawTickets = db.prepare(`SELECT * FROM tickets WHERE order_id = ? AND status = 'VALID'`).all(order.id);

    const tickets = await Promise.all(
      rawTickets.map(async (t) => ({
        ...t,
        qrDataUrl: await QRCode.toDataURL(t.qr_payload, { width: 220, margin: 1 }),
        pdfDownloadUrl: `/api/public/tickets/${t.id}/pdf?token=${encodeURIComponent(t.qr_payload)}`,
        appleWalletPass: buildAppleWalletPassJson({ event, order, ticket: t }),
        googleWalletUrl: buildGoogleWalletSaveUrl({ event, ticket: t })
      }))
    );

    res.json({ confirmed: true, order, event, tickets, deliveryReport });
  } catch (err) {
    res.status(402).json({ confirmed: false, error: err.message });
  }
});

// Descarga directa de entrada oficial en PDF
app.get('/api/public/tickets/:ticketId/pdf', async (req, res) => {
  const { token } = req.query;
  const ticket = db.prepare(`SELECT * FROM tickets WHERE id = ?`).get(req.params.ticketId);
  if (!ticket || ticket.status === 'PENDING' || ticket.qr_payload !== token) {
    return res.status(403).json({ error: 'Enlace de entrada no autorizado o pendiente de pago.' });
  }
  const order = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(ticket.order_id);
  const event = db.prepare(`SELECT * FROM events WHERE id = ?`).get(ticket.event_id);
  const pdfBuffer = await generateTicketPdfBuffer({ event, order, ticket });

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${ticket.ticket_code}.pdf"`);
  res.send(pdfBuffer);
});

// Reenvío manual de entradas (Email / WhatsApp)
app.post('/api/public/orders/:orderId/resend', async (req, res) => {
  const order = db.prepare(`SELECT * FROM orders WHERE id = ?`).get(req.params.orderId);
  if (!order || order.status !== 'PAID') {
    return res.status(404).json({ error: 'Orden pagada no encontrada' });
  }
  const report = await dispatchOrderDeliveries(order.id);
  res.json({ ok: true, report });
});

// ============================================================================
// ACREDITACIONES: DISEÑO, IMPORTACIÓN MASIVA CSV Y TRAZABILIDAD DE IMPRESIÓN
// ============================================================================

app.get('/api/admin/events/:eventId/accreditations', requireAuth(['SUPERADMIN', 'PROMOTER']), (req, res) => {
  const rows = db.prepare(`SELECT * FROM event_accreditations WHERE event_id = ? ORDER BY created_at DESC`).all(req.params.eventId);
  res.json(rows);
});

app.post('/api/admin/events/:eventId/accreditations', requireAuth(['SUPERADMIN', 'PROMOTER']), (req, res) => {
  const { eventId } = req.params;
  const {
    full_name, doc_id, company, staff_role, category, photo_url,
    credential_format, allowed_zones, reentry_allowed, badge_design_json
  } = req.body;

  try {
    const id = uuidv4();
    const badgeCode = `STF-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const qrPayload = `BT_STF|${eventId}|${id}|${crypto.createHmac('sha256', ACTIVE_JWT_SECRET).update(id).digest('hex').slice(0, 16)}`;

    db.prepare(
      `INSERT INTO event_accreditations (id, event_id, badge_code, qr_payload, full_name, doc_id, company, staff_role, category, photo_url, credential_format, allowed_zones_json, reentry_allowed, lifecycle_status, badge_design_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'GENERATED', ?)`
    ).run(
      id, eventId, badgeCode, qrPayload, full_name, doc_id, company, staff_role,
      category || 'STAFF', photo_url || null, credential_format || 'LANYARD',
      JSON.stringify(Array.isArray(allowed_zones) && allowed_zones.length > 0 ? allowed_zones : ['ACCESO_GENERAL']),
      reentry_allowed !== false ? 1 : 0,
      badge_design_json ? JSON.stringify(badge_design_json) : null
    );

    logAudit({ userId: req.user.id, action: 'CREATE_ACCREDITATION', entityType: 'ACCREDITATION', entityId: id, ip: req.ip });
    res.json({ id, badge_code: badgeCode, qr_payload: qrPayload });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Importación masiva CSV con detección de duplicados y reporte por fila
app.post('/api/admin/events/:eventId/accreditations/import-csv', requireAuth(['SUPERADMIN', 'PROMOTER']), (req, res) => {
  const { eventId } = req.params;
  const { rows = [], defaultFormat = 'LANYARD', badgeDesign = null } = req.body;

  if (!Array.isArray(rows) || rows.length === 0) {
    return res.status(400).json({ error: 'El archivo CSV no contiene filas válidas.' });
  }

  let created = 0;
  const errors = [];

  const importTx = db.transaction(() => {
    const checkDup = db.prepare(`SELECT id FROM event_accreditations WHERE event_id = ? AND doc_id = ?`);
    const insertStmt = db.prepare(
      `INSERT INTO event_accreditations (id, event_id, badge_code, qr_payload, full_name, doc_id, company, staff_role, category, credential_format, allowed_zones_json, reentry_allowed, lifecycle_status, badge_design_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'GENERATED', ?)`
    );

    rows.forEach((row, index) => {
      const lineNum = index + 2;
      const fullName = String(row.full_name || '').trim();
      const docId = String(row.doc_id || '').trim();
      const company = String(row.company || 'Organización').trim();
      const staffRole = String(row.staff_role || 'Personal').trim();
      const category = String(row.category || 'STAFF').toUpperCase().trim();
      const format = String(row.credential_format || defaultFormat).toUpperCase().includes('WRIST')
        ? 'WRISTBAND'
        : 'LANYARD';

      if (!fullName || !docId) {
        errors.push({ row: lineNum, reason: 'Falta Nombre o Documento' });
        return;
      }

      const existing = checkDup.get(eventId, docId);
      if (existing) {
        errors.push({ row: lineNum, docId, reason: `Documento duplicado (${docId})` });
        return;
      }

      const zonesRaw = String(row.allowed_zones || 'ACCESO_GENERAL')
        .split(/[;|]/)
        .map((z) => z.trim().toUpperCase())
        .filter(Boolean);

      const id = uuidv4();
      const badgeCode = `STF-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const qrPayload = `BT_STF|${eventId}|${id}|${crypto.createHmac('sha256', ACTIVE_JWT_SECRET).update(id).digest('hex').slice(0, 16)}`;

      insertStmt.run(
        id, eventId, badgeCode, qrPayload, fullName, docId, company, staffRole,
        category, format, JSON.stringify(zonesRaw.length > 0 ? zonesRaw : ['ACCESO_GENERAL']),
        badgeDesign ? JSON.stringify(badgeDesign) : null
      );
      created++;
    });
  });

  importTx();
  logAudit({ userId: req.user.id, action: 'IMPORT_ACCREDITATIONS_CSV', entityType: 'EVENT', entityId: eventId, details: { created, errorsCount: errors.length }, ip: req.ip });
  res.json({ created, failed: errors.length, errors });
});

// Trazabilidad de impresión, reimpresión y entrega física
app.patch('/api/admin/accreditations/:id/status', requireAuth(['SUPERADMIN', 'PROMOTER']), (req, res) => {
  const { status } = req.body;
  const current = db.prepare(`SELECT * FROM event_accreditations WHERE id = ?`).get(req.params.id);
  if (!current) return res.status(404).json({ error: 'Acreditación no encontrada' });

  if (status === 'PRINTED') {
    const nextCount = Number(current.print_count || 0) + 1;
    const nextLife = nextCount > 1 ? 'REPRINTED' : 'PRINTED';
    db.prepare(`UPDATE event_accreditations SET lifecycle_status = ?, print_count = ?, last_printed_at = datetime('now') WHERE id = ?`)
      .run(nextLife, nextCount, req.params.id);
  } else if (status === 'DELIVERED') {
    db.prepare(`UPDATE event_accreditations SET lifecycle_status = 'DELIVERED', delivered_at = datetime('now') WHERE id = ?`)
      .run(req.params.id);
  } else if (status === 'REVOKED') {
    db.prepare(`UPDATE event_accreditations SET is_revoked = 1, lifecycle_status = 'REVOKED' WHERE id = ?`)
      .run(req.params.id);
  }

  logAudit({ userId: req.user.id, action: `ACCREDITATION_${status}`, entityType: 'ACCREDITATION', entityId: req.params.id, ip: req.ip });
  res.json({ updated: true });
});

app.patch('/api/admin/accreditations/:id/revoke', requireAuth(['SUPERADMIN', 'PROMOTER']), (req, res) => {
  const rev = req.body.is_revoked ? 1 : 0;
  db.prepare(`UPDATE event_accreditations SET is_revoked = ?, lifecycle_status = ? WHERE id = ?`)
    .run(rev, rev ? 'REVOKED' : 'GENERATED', req.params.id);
  res.json({ updated: true });
});

// ============================================================================
// PORTAL DE CONTROL DE ACCESO (ONLINE + OFFLINE IDEMPOTENTE)
// ============================================================================

app.get('/api/access/events/:eventId/offline-bundle', requireAuth(['SUPERADMIN', 'PROMOTER', 'GATE_OPERATOR']), (req, res) => {
  const { eventId } = req.params;
  const tickets = db.prepare(
    `SELECT t.ticket_code, t.qr_payload, t.attendee_name, t.seat_display, t.status, z.name AS zone_name
     FROM tickets t JOIN event_zones z ON t.zone_id = z.id
     WHERE t.event_id = ? AND t.status IN ('VALID', 'USED')`
  ).all(eventId);

  const accreditations = db.prepare(
    `SELECT badge_code, qr_payload, full_name, company, staff_role, credential_format, allowed_zones_json, reentry_allowed, current_inside, is_revoked
     FROM event_accreditations WHERE event_id = ? AND is_revoked = 0`
  ).all(eventId);

  res.json({ syncedAt: new Date().toISOString(), tickets, accreditations });
});

const atomicScanTx = db.transaction(({ eventId, qrPayload, gateZone, direction, operatorId }) => {
  if (qrPayload.startsWith('BT_TKT|')) {
    const ticket = db.prepare(
      `SELECT t.*, z.name AS zone_name FROM tickets t JOIN event_zones z ON t.zone_id = z.id
       WHERE t.qr_payload = ? AND t.event_id = ?`
    ).get(qrPayload, eventId);

    if (!ticket) {
      db.prepare(`INSERT INTO scan_logs (event_id, qr_payload, item_type, scan_direction, gate_name, result, operator_id, scanned_at) VALUES (?, ?, 'UNKNOWN', ?, ?, 'INVALID', ?, datetime('now'))`)
        .run(eventId, qrPayload, direction, gateZone, operatorId);
      return { status: 404, body: { granted: false, reason: 'ENTRADA NO VÁLIDA PARA ESTE EVENTO' } };
    }

    if (ticket.status === 'USED') {
      db.prepare(`INSERT INTO scan_logs (event_id, qr_payload, item_type, scan_direction, gate_name, result, operator_id, scanned_at) VALUES (?, ?, 'TICKET', ?, ?, 'DENIED_ALREADY_USED', ?, datetime('now'))`)
        .run(eventId, qrPayload, direction, gateZone, operatorId);
      return {
        status: 409,
        body: {
          granted: false,
          reason: `ENTRADA YA UTILIZADA (${ticket.checked_in_gate || 'Puerta'} · ${ticket.checked_in_at})`,
          holder: { name: ticket.attendee_name, docId: ticket.attendee_doc_id, detail: ticket.seat_display }
        }
      };
    }

    if (ticket.status !== 'VALID') {
      return { status: 403, body: { granted: false, reason: `ENTRADA NO ACTIVA (ESTADO: ${ticket.status})` } };
    }

    const updated = db.prepare(
      `UPDATE tickets SET status = 'USED', checked_in_at = datetime('now'), checked_in_by = ?, checked_in_gate = ?
       WHERE id = ? AND status = 'VALID'`
    ).run(operatorId, gateZone, ticket.id);

    if (updated.changes === 0) {
      return { status: 409, body: { granted: false, reason: 'ENTRADA VALIDADA SIMULTÁNEAMENTE EN OTRA PUERTA' } };
    }

    db.prepare(`INSERT INTO scan_logs (event_id, qr_payload, item_type, scan_direction, gate_name, result, operator_id, scanned_at) VALUES (?, ?, 'TICKET', 'IN', ?, 'GRANTED', ?, datetime('now'))`)
      .run(eventId, qrPayload, gateZone, operatorId);

    return {
      status: 200,
      body: {
        granted: true,
        type: 'PUBLIC_TICKET',
        holder: { name: ticket.attendee_name, docId: ticket.attendee_doc_id, detail: ticket.seat_display, zone: ticket.zone_name }
      }
    };
  }

  if (qrPayload.startsWith('BT_STF|')) {
    const badge = db.prepare(`SELECT * FROM event_accreditations WHERE qr_payload = ? AND event_id = ?`).get(qrPayload, eventId);
    if (!badge || badge.is_revoked) {
      return { status: 403, body: { granted: false, reason: 'CREDENCIAL REVOCADA O INEXISTENTE' } };
    }

    const allowedZones = JSON.parse(badge.allowed_zones_json || '[]');
    if (gateZone && !allowedZones.includes('ALL_ACCESS') && !allowedZones.includes(gateZone)) {
      db.prepare(`INSERT INTO scan_logs (event_id, qr_payload, item_type, scan_direction, gate_name, result, operator_id, scanned_at) VALUES (?, ?, 'ACCREDITATION', ?, ?, 'DENIED_WRONG_ZONE', ?, datetime('now'))`)
        .run(eventId, qrPayload, direction, gateZone, operatorId);
      return {
        status: 403,
        body: {
          granted: false,
          reason: `ACCESO DENEGADO EN ZONA: ${gateZone}`,
          holder: { name: badge.full_name, role: badge.staff_role, company: badge.company, photo: badge.photo_url }
        }
      };
    }

    if (direction === 'IN' && !badge.reentry_allowed && badge.current_inside === 1) {
      return {
        status: 409,
        body: {
          granted: false,
          reason: 'CREDENCIAL SIN RE-INGRESO Y YA FIGURA DENTRO',
          holder: { name: badge.full_name, role: badge.staff_role, company: badge.company, photo: badge.photo_url }
        }
      };
    }

    const nextInside = direction === 'IN' ? 1 : 0;
    db.prepare(`UPDATE event_accreditations SET current_inside = ? WHERE id = ?`).run(nextInside, badge.id);
    db.prepare(`INSERT INTO scan_logs (event_id, qr_payload, item_type, scan_direction, gate_name, result, operator_id, scanned_at) VALUES (?, ?, 'ACCREDITATION', ?, ?, 'GRANTED', ?, datetime('now'))`)
      .run(eventId, qrPayload, direction, gateZone, operatorId);

    return {
      status: 200,
      body: {
        granted: true,
        type: 'STAFF_ACCREDITATION',
        direction,
        holder: {
          name: badge.full_name,
          docId: badge.doc_id,
          role: badge.staff_role,
          company: badge.company,
          format: badge.credential_format,
          photo: badge.photo_url,
          allowedZones
        }
      }
    };
  }

  return { status: 400, body: { granted: false, reason: 'CÓDIGO QR DESCONOCIDO' } };
});

app.post('/api/access/scan', requireAuth(['SUPERADMIN', 'PROMOTER', 'GATE_OPERATOR']), (req, res) => {
  const { eventId, qrPayload, gateZone, direction = 'IN' } = req.body;
  if (!qrPayload) return res.status(400).json({ granted: false, reason: 'QR VACÍO' });

  const enforcedGate = req.user.role === 'GATE_OPERATOR' && req.user.gate ? req.user.gate : gateZone;
  const outcome = atomicScanTx({
    eventId,
    qrPayload: qrPayload.trim(),
    gateZone: enforcedGate,
    direction,
    operatorId: req.user.id
  });
  res.status(outcome.status).json(outcome.body);
});

app.post('/api/access/sync-offline-logs', requireAuth(['SUPERADMIN', 'PROMOTER', 'GATE_OPERATOR']), (req, res) => {
  const { eventId, logs = [] } = req.body;
  let syncedCount = 0;
  let conflictsCount = 0;

  const syncTx = db.transaction(() => {
    for (const item of logs) {
      if (item.scanUuid) {
        const exists = db.prepare(`SELECT id FROM scan_logs WHERE scan_uuid = ?`).get(item.scanUuid);
        if (exists) continue;
      }

      let finalResult = item.result;
      if (item.qrPayload.startsWith('BT_TKT|') && item.result === 'GRANTED') {
        const upd = db.prepare(
          `UPDATE tickets SET status = 'USED', checked_in_at = ?, checked_in_by = ?, checked_in_gate = ?
           WHERE qr_payload = ? AND event_id = ? AND status = 'VALID'`
        ).run(item.scannedAt, req.user.id, item.gateZone, item.qrPayload, eventId);

        if (upd.changes === 0) {
          finalResult = 'DENIED_ALREADY_USED';
          conflictsCount++;
        }
      }

      if (item.qrPayload.startsWith('BT_STF|') && item.result === 'GRANTED') {
        const nextInside = item.direction === 'OUT' ? 0 : 1;
        db.prepare(`UPDATE event_accreditations SET current_inside = ? WHERE qr_payload = ? AND event_id = ?`)
          .run(nextInside, item.qrPayload, eventId);
      }

      db.prepare(
        `INSERT OR IGNORE INTO scan_logs (scan_uuid, event_id, qr_payload, item_type, scan_direction, gate_name, result, operator_id, scanned_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        item.scanUuid || uuidv4(), eventId, item.qrPayload, item.itemType,
        item.direction || 'IN', item.gateZone, finalResult, req.user.id, item.scannedAt
      );
      syncedCount++;
    }
  });

  syncTx();
  res.json({ synced: syncedCount, conflicts: conflictsCount });
});

app.get('/api/access/events/:eventId/live-stats', requireAuth(['SUPERADMIN', 'PROMOTER', 'GATE_OPERATOR']), (req, res) => {
  const { eventId } = req.params;
  const ticketStats = db.prepare(
    `SELECT COUNT(*) AS total_sold, COALESCE(SUM(CASE WHEN status = 'USED' THEN 1 ELSE 0 END), 0) AS total_entered
     FROM tickets WHERE event_id = ? AND status IN ('VALID', 'USED')`
  ).get(eventId);

  const zoneBreakdown = db.prepare(
    `SELECT z.name,
            COUNT(CASE WHEN t.status IN ('VALID', 'USED') THEN 1 END) AS sold,
            COALESCE(SUM(CASE WHEN t.status = 'USED' THEN 1 ELSE 0 END), 0) AS entered
     FROM event_zones z LEFT JOIN tickets t ON t.zone_id = z.id
     WHERE z.event_id = ? GROUP BY z.id`
  ).all(eventId);

  const staffStats = db.prepare(
    `SELECT COUNT(*) AS total_accredited, COALESCE(SUM(current_inside), 0) AS staff_inside
     FROM event_accreditations WHERE event_id = ? AND is_revoked = 0`
  ).get(eventId);

  const recentScans = db.prepare(
    `SELECT sl.*, u.full_name AS operator_name
     FROM scan_logs sl LEFT JOIN users u ON sl.operator_id = u.id
     WHERE sl.event_id = ? ORDER BY sl.id DESC LIMIT 25`
  ).all(eventId);

  res.json({ ticketStats, zoneBreakdown, staffStats, recentScans });
});

const distPath = path.join(__dirname, '..', 'dist');
app.use(express.static(distPath));
app.get('*', (_req, res) => {
  res.sendFile(path.join(distPath, 'index.html'));
});

export default app;
