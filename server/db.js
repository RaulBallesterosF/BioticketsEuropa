import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dataDir = path.join(__dirname, '..', 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = process.env.DB_PATH || path.join(dataDir, 'biotickets.sqlite');
const db = new Database(dbPath);

// Optimización para alta concurrencia en GoDaddy Node.js
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

db.exec(`
  -- 1. USUARIOS (Admin, Promotores, Finanzas y Operarios de Puerta)
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'GATE_OPERATOR', -- SUPERADMIN | PROMOTER | FINANCE | GATE_OPERATOR
    assigned_gate TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- 2. AUDITORÍA INMUTABLE
  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT,
    action TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT,
    details_json TEXT,
    ip_address TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- 3. BIBLIOTECA DE MAPAS DE RECINTOS (PLANTILLAS MAESTRAS REUTILIZABLES)
  CREATE TABLE IF NOT EXISTS venue_templates (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    city TEXT NOT NULL,
    country TEXT NOT NULL DEFAULT 'España',
    total_capacity INTEGER NOT NULL DEFAULT 0,
    background_image TEXT,
    canvas_width INTEGER NOT NULL DEFAULT 1200,
    canvas_height INTEGER NOT NULL DEFAULT 800,
    map_json TEXT NOT NULL,
    created_by TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- 4. EVENTOS (Con país, moneda, pasarelas habilitadas y tiempo de bloqueo configurable)
  CREATE TABLE IF NOT EXISTS events (
    id TEXT PRIMARY KEY,
    slug TEXT NOT NULL UNIQUE,
    title TEXT NOT NULL,
    subtitle TEXT,
    description TEXT,
    category TEXT NOT NULL DEFAULT 'Concierto',
    venue_name TEXT NOT NULL,
    city TEXT NOT NULL,
    country TEXT NOT NULL DEFAULT 'España',
    currency TEXT NOT NULL DEFAULT 'EUR', -- EUR | COP
    enabled_gateways_json TEXT NOT NULL DEFAULT '["STRIPE_CARD","STRIPE_BIZUM"]',
    event_date TEXT NOT NULL,
    doors_open TEXT,
    banner_url TEXT,
    status TEXT NOT NULL DEFAULT 'DRAFT', -- DRAFT | PUBLISHED | SOLD_OUT | PAST | CANCELLED
    reservation_timeout_minutes INTEGER NOT NULL DEFAULT 15,
    source_template_id TEXT,
    map_canvas_json TEXT,
    created_by TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- 5. LOCALIDADES / ZONAS (Con desglose fiscal y precio final todo incluido)
  CREATE TABLE IF NOT EXISTS event_zones (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#2563EB',
    zone_type TEXT NOT NULL DEFAULT 'SEATED', -- SEATED | TABLE | GENERAL_ADMISSION
    sell_whole_table INTEGER NOT NULL DEFAULT 0,
    base_price REAL NOT NULL DEFAULT 0,
    service_fee_percent REAL NOT NULL DEFAULT 0,
    service_fee_fixed REAL NOT NULL DEFAULT 0,
    tax_percent REAL NOT NULL DEFAULT 21,
    final_public_price REAL NOT NULL DEFAULT 0,
    total_capacity INTEGER NOT NULL DEFAULT 0,
    sold_count INTEGER NOT NULL DEFAULT 0,
    reserved_count INTEGER NOT NULL DEFAULT 0
  );

  -- 6. ASIENTOS Y MESAS INDIVIDUALES POR EVENTO
  CREATE TABLE IF NOT EXISTS event_seats (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    zone_id TEXT NOT NULL REFERENCES event_zones(id) ON DELETE CASCADE,
    seat_type TEXT NOT NULL DEFAULT 'SEAT', -- SEAT | TABLE | TABLE_SEAT
    table_group TEXT,
    row_label TEXT,
    seat_label TEXT NOT NULL,
    pos_x REAL NOT NULL,
    pos_y REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'AVAILABLE', -- AVAILABLE | RESERVED | SOLD | BLOCKED
    locked_by_session TEXT,
    locked_until TEXT,
    order_id TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_seats_event_status ON event_seats(event_id, status);
  CREATE INDEX IF NOT EXISTS idx_seats_locked_until ON event_seats(locked_until);

  -- 7. BLOQUEOS TEMPORALES DE ZONAS GENERALES (DE PIE / SIN NUMERAR)
  CREATE TABLE IF NOT EXISTS general_admission_locks (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    zone_id TEXT NOT NULL REFERENCES event_zones(id) ON DELETE CASCADE,
    session_id TEXT NOT NULL,
    quantity INTEGER NOT NULL,
    expires_at TEXT NOT NULL
  );

  -- 8. ÓRDENES DE COMPRA Y CUMPLIMIENTO RGPD
  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    order_number TEXT NOT NULL UNIQUE,
    event_id TEXT NOT NULL REFERENCES events(id),
    buyer_name TEXT NOT NULL,
    buyer_email TEXT NOT NULL,
    buyer_phone TEXT NOT NULL,
    buyer_doc_id TEXT NOT NULL,
    buyer_country TEXT NOT NULL,
    delivery_channels_json TEXT NOT NULL DEFAULT '["EMAIL"]',
    gdpr_privacy_accepted INTEGER NOT NULL DEFAULT 1,
    gdpr_marketing_accepted INTEGER NOT NULL DEFAULT 0,
    gdpr_ip TEXT,
    gdpr_token TEXT NOT NULL,
    currency TEXT NOT NULL,
    subtotal_base REAL NOT NULL,
    total_fees REAL NOT NULL,
    total_taxes REAL NOT NULL,
    total_paid REAL NOT NULL,
    payment_provider TEXT NOT NULL,
    payment_reference TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING', -- PENDING | PAID | FAILED | EXPIRED | REFUNDED
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- 9. ENTRADAS NOMINATIVAS
  CREATE TABLE IF NOT EXISTS tickets (
    id TEXT PRIMARY KEY,
    ticket_code TEXT NOT NULL UNIQUE,
    qr_payload TEXT NOT NULL UNIQUE,
    order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    event_id TEXT NOT NULL REFERENCES events(id),
    zone_id TEXT NOT NULL REFERENCES event_zones(id),
    seat_id TEXT,
    seat_display TEXT NOT NULL,
    attendee_name TEXT NOT NULL,
    attendee_doc_id TEXT NOT NULL,
    attendee_email TEXT,
    base_price REAL NOT NULL,
    fee_amount REAL NOT NULL,
    tax_amount REAL NOT NULL,
    final_price REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'VALID', -- VALID | USED | CANCELLED
    checked_in_at TEXT,
    checked_in_by TEXT,
    checked_in_gate TEXT
  );

  -- 10. ACREDITACIONES DE STAFF, MÚSICOS, MESEROS, TAQUILLA Y CAMERINOS
  CREATE TABLE IF NOT EXISTS event_accreditations (
    id TEXT PRIMARY KEY,
    event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    badge_code TEXT NOT NULL UNIQUE,
    qr_payload TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    doc_id TEXT NOT NULL,
    company TEXT NOT NULL,
    staff_role TEXT NOT NULL,
    photo_url TEXT,
    credential_format TEXT NOT NULL DEFAULT 'LANYARD', -- WRISTBAND (Manilla) | LANYARD (Escarapela)
    allowed_zones_json TEXT NOT NULL DEFAULT '["ACCESO_GENERAL"]',
    reentry_allowed INTEGER NOT NULL DEFAULT 1,
    current_inside INTEGER NOT NULL DEFAULT 0,
    is_revoked INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  -- 11. HISTORIAL DE ESCANEOS EN PUERTA (SOPORTA SINCRONIZACIÓN OFFLINE)
  CREATE TABLE IF NOT EXISTS scan_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_id TEXT NOT NULL,
    qr_payload TEXT NOT NULL,
    item_type TEXT NOT NULL, -- TICKET | ACCREDITATION | UNKNOWN
    scan_direction TEXT NOT NULL DEFAULT 'IN', -- IN | OUT
    gate_name TEXT NOT NULL,
    result TEXT NOT NULL, -- GRANTED | DENIED_ALREADY_USED | DENIED_WRONG_ZONE | DENIED_REVOKED | INVALID
    operator_id TEXT,
    scanned_at TEXT NOT NULL,
    synced_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

export default db;
