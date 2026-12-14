import fs from 'node:fs';
import path from 'node:path';

async function abrirNativo(file) {
  try {
    const { default: Database } = await import('better-sqlite3');
    return { raw: new Database(file), motor: 'better-sqlite3' };
  } catch (err) {
    // better-sqlite3 no instalado o sin binario para este sistema: usamos el SQLite integrado de Node.
    if (!['ERR_MODULE_NOT_FOUND', 'MODULE_NOT_FOUND'].includes(err?.code)) {
      console.warn('[db] better-sqlite3 no se pudo cargar (' + err.message + '). Usando node:sqlite.');
    }
    const { DatabaseSync } = await import('node:sqlite');
    return { raw: new DatabaseSync(file), motor: 'node:sqlite' };
  }
}

export async function abrirDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const { raw, motor } = await abrirNativo(file);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;');

  const cache = new Map();
  const stmt = (sql) => {
    let s = cache.get(sql);
    if (!s) {
      s = raw.prepare(sql);
      cache.set(sql, s);
    }
    return s;
  };

  let enTx = false;
  const db = {
    motor,
    raw,
    exec: (sql) => raw.exec(sql),
    run: (sql, ...p) => stmt(sql).run(...p),
    get: (sql, ...p) => stmt(sql).get(...p),
    all: (sql, ...p) => stmt(sql).all(...p),
    /** Transacción con escritura exclusiva (BEGIN IMMEDIATE): serializa las reservas y compras. */
    tx(fn) {
      if (enTx) return fn();
      raw.exec('BEGIN IMMEDIATE');
      enTx = true;
      try {
        const r = fn();
        raw.exec('COMMIT');
        return r;
      } catch (e) {
        try {
          raw.exec('ROLLBACK');
        } catch {
          /* ya revertida */
        }
        throw e;
      } finally {
        enTx = false;
      }
    },
    close: () => raw.close(),
  };
  migrar(db);
  return db;
}

export const esViolacionUnica = (e) => /UNIQUE constraint failed|constraint failed: UNIQUE|SQLITE_CONSTRAINT/i.test(String(e?.message || e));

function migrar(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);

    CREATE TABLE IF NOT EXISTS usuarios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      nombre TEXT NOT NULL,
      rol TEXT NOT NULL CHECK (rol IN ('SUPER_ADMIN','PROMOTOR','VALIDADOR')),
      promotor_id INTEGER,
      pass TEXT NOT NULL,
      activo INTEGER NOT NULL DEFAULT 1,
      creado TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS promotores (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      data TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS eventos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      promotor_id INTEGER,
      data TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS mapas (
      evento_id INTEGER PRIMARY KEY,
      data TEXT NOT NULL,
      actualizado TEXT NOT NULL
    );

    -- Reservas temporales de asientos. La clave primaria impide que dos personas retengan la misma unidad.
    CREATE TABLE IF NOT EXISTS reservas (
      evento_id INTEGER NOT NULL,
      unidad_id TEXT NOT NULL,
      sid TEXT NOT NULL,
      expira INTEGER NOT NULL,
      orden_id TEXT,
      PRIMARY KEY (evento_id, unidad_id)
    );
    CREATE INDEX IF NOT EXISTS ix_reservas_sid ON reservas (sid);
    CREATE INDEX IF NOT EXISTS ix_reservas_expira ON reservas (expira);

    CREATE TABLE IF NOT EXISTS ordenes (
      id TEXT PRIMARY KEY,
      token TEXT NOT NULL,
      evento_id INTEGER NOT NULL,
      sid TEXT NOT NULL,
      email TEXT NOT NULL,
      nombre TEXT NOT NULL,
      telefono TEXT,
      whatsapp_ok INTEGER NOT NULL DEFAULT 0,
      estado TEXT NOT NULL,          -- PENDIENTE | PAGADA | CANCELADA | EXPIRADA | CONFLICTO
      moneda TEXT NOT NULL,
      total_minor INTEGER NOT NULL,
      items TEXT NOT NULL,
      modo TEXT NOT NULL,            -- stripe | demo
      stripe_session TEXT,
      stripe_payment TEXT,
      error TEXT,
      creado TEXT NOT NULL,
      pagado TEXT
    );
    CREATE INDEX IF NOT EXISTS ix_ordenes_sid ON ordenes (sid);
    CREATE UNIQUE INDEX IF NOT EXISTS ux_ordenes_stripe_session ON ordenes (stripe_session) WHERE stripe_session IS NOT NULL;

    CREATE TABLE IF NOT EXISTS tickets (
      id TEXT PRIMARY KEY,           -- identificador interno (va firmado dentro del QR)
      codigo TEXT NOT NULL UNIQUE,   -- código legible BT-XXXXXXXX
      orden_id TEXT NOT NULL,
      evento_id INTEGER NOT NULL,
      unidad_id TEXT NOT NULL,
      numero TEXT NOT NULL,
      zona TEXT NOT NULL,
      desglose TEXT NOT NULL,        -- JSON en unidades menores (céntimos)
      estado TEXT NOT NULL DEFAULT 'PAGADO',  -- PAGADO | ANULADO
      tipo TEXT NOT NULL DEFAULT 'PAGADO',
      comprador_email TEXT NOT NULL,
      comprador_nombre TEXT NOT NULL,
      telefono TEXT,
      validado_en TEXT,
      validado_por TEXT,
      creado TEXT NOT NULL
    );
    -- Garantía de base de datos contra la doble venta: una unidad solo puede tener un ticket vigente.
    CREATE UNIQUE INDEX IF NOT EXISTS ux_ticket_unidad ON tickets (evento_id, unidad_id) WHERE estado <> 'ANULADO';
    CREATE INDEX IF NOT EXISTS ix_tickets_orden ON tickets (orden_id);
    CREATE INDEX IF NOT EXISTS ix_tickets_evento ON tickets (evento_id);

    CREATE TABLE IF NOT EXISTS envios (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      orden_id TEXT NOT NULL,
      canal TEXT NOT NULL,           -- email | whatsapp
      destino TEXT NOT NULL,
      estado TEXT NOT NULL,          -- ENVIADO | GUARDADO_LOCAL | ERROR | NO_CONFIGURADO
      detalle TEXT,
      creado TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS ix_envios_orden ON envios (orden_id);
  `);
}

export function metaGet(db, k) {
  return db.get('SELECT v FROM meta WHERE k = ?', k)?.v ?? null;
}
export function metaSet(db, k, v) {
  db.run('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v', k, v);
}
