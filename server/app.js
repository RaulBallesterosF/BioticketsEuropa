import http from 'node:http';
import { correoConfigurado, whatsappConfigurado } from './config.js';
import { metaGet, metaSet } from './db.js';
import { HttpError, rid, parseJson, emailValido, normalizarTelefono, formatearFechaEvento, crearLimitador } from './util.js';
import { hashPassword, verifyPassword, passwordFuerte, crearTokenSesion, leerTokenSesion, tokensIguales } from './auth.js';
import { firmarQR, interpretarCodigo } from './qr.js';
import { aMayor, calcularDesglose, sumarDesgloses, desgloseParaCliente, importeStripe } from './pricing.js';
import { resolverUnidad, validarMapa, indiceBase } from '../shared/unidades.js';
import { estadoMapa, reservar, liberar, unidadesDeReservas, limpiarReservas } from './seats.js';
import { crearOrden, obtenerOrden, cancelarOrden, marcarPagada, ticketsDeOrden, caducarOrdenes } from './ordenes.js';
import { crearSesionCheckout, verificarFirmaStripe } from './stripe.js';
import { generarPdfEntradas, qrPngPorDefecto } from './pdf.js';
import { enviarCorreo, plantillaEntradas } from './mail.js';
import { enviarWhatsApp } from './whatsapp.js';
import { eventoDTO, promotorPublicoDTO, promotorCompletoDTO, ticketDTO } from './dto.js';
import { liquidacionD3, reportePyG } from './reportes.js';
import { parseCookies, serializarCookie, crearRouter, leerCuerpo, cabecerasSeguridad, servirEstatico } from './http.js';
import { sembarDemo } from './seed.js';

const TODOS_LOS_PERMISOS = { verReportes: true, emitirVentas: true, generarCortesias: true, editarMapas: true, accesoScanner: true };
const MAPA_VACIO = {
  imagenFondo: '', imagenFondoOpacidad: 0.3,
  aforoGeneral: { total: 0, vendidas: 0, precioBase: 0, nombre: 'Admisión general' },
  zonasDePie: [],
  filas: [{ id: 'f-A', nombre: 'Fila A', precioBase: 50, asientos: 10, color: '#6366f1' }],
  mesas: [], palcos: [],
};
const MAX_BODY = 256 * 1024;
const MAX_BODY_MAPA = 6 * 1024 * 1024;

export async function crearApp({ cfg, db, deps = {}, demo = false }) {
  const ahora = deps.now ?? (() => Date.now());
  const qrPng = deps.qrPng ?? qrPngPorDefecto;
  const correo = deps.correo ?? ((m) => enviarCorreo(cfg, m));
  const whatsapp = deps.whatsapp ?? ((a) => enviarWhatsApp(cfg, a));
  const stripeFetch = deps.stripeFetch ?? fetch;
  const limitador = crearLimitador();
  const seguridad = cabecerasSeguridad(cfg);
  const origenPublico = new URL(cfg.publicUrl).origin;

  // ───────────── secretos y primer administrador ─────────────
  const secreto = (clave, env) => {
    if (env) return env;
    let v = metaGet(db, clave);
    if (!v) metaSet(db, clave, (v = rid(48)));
    return v;
  };
  const secretos = { sesion: secreto('secreto_sesion', cfg.secretos.sesion), qr: secreto('secreto_qr', cfg.secretos.qr) };

  const adminCreado = (() => {
    if (db.get("SELECT 1 AS x FROM usuarios WHERE rol = 'SUPER_ADMIN' AND activo = 1")) return null;
    const email = (cfg.admin.email || 'admin@biotickets.local').toLowerCase();
    let password = cfg.admin.password;
    let generada = false;
    if (!password) {
      if (cfg.prod) throw new Error('Define ADMIN_EMAIL y ADMIN_PASSWORD para crear el primer administrador.');
      password = `${rid(9)}a1`;
      generada = true;
    }
    if (!passwordFuerte(password)) throw new Error('ADMIN_PASSWORD debe tener al menos 10 caracteres con letras y números.');
    db.run('INSERT INTO usuarios (email, nombre, rol, pass, creado) VALUES (?, ?, ?, ?, ?)', email, cfg.admin.nombre, 'SUPER_ADMIN', hashPassword(password), new Date(ahora()).toISOString());
    return { email, password: generada ? password : null };
  })();

  if (demo && !db.get('SELECT 1 AS x FROM eventos LIMIT 1')) sembarDemo(db, ahora());

  // ───────────── acceso a datos ─────────────
  const filaEvento = (id) => db.get('SELECT * FROM eventos WHERE id = ?', Number(id));
  const filaPromotor = (id) => db.get('SELECT * FROM promotores WHERE id = ?', Number(id));
  const mapaDe = (id) => parseJson(db.get('SELECT data FROM mapas WHERE evento_id = ?', Number(id))?.data, null) ?? structuredClone(MAPA_VACIO);
  const datosPromotor = (id) => parseJson(filaPromotor(id)?.data, {});

  function permisosDe(user) {
    if (!user) return {};
    if (user.rol === 'SUPER_ADMIN') return TODOS_LOS_PERMISOS;
    if (user.rol === 'VALIDADOR') return { accesoScanner: true };
    const d = datosPromotor(user.promotor_id).permisos ?? {};
    return { verReportes: d.verReportes ?? true, editarMapas: d.editarMapas ?? false, accesoScanner: d.accesoScanner ?? true, emitirVentas: d.emitirVentas ?? false, generarCortesias: d.generarCortesias ?? false };
  }
  function accesoEvento(user, fila) {
    if (!user) return false;
    if (user.rol === 'SUPER_ADMIN') return true;
    if (user.rol === 'VALIDADOR' && user.promotor_id == null) return true;
    return user.promotor_id != null && user.promotor_id === fila.promotor_id;
  }
  const usuarioDTO = (u) => ({
    id: u.id, nombre: u.nombre, email: u.email, rol: u.rol, promotorId: u.promotor_id ?? undefined,
    permisos: Object.entries(permisosDe(u)).filter(([, v]) => v).map(([k]) => k),
  });

  // Último día en el que se puede comprar (fecha del evento + margen de 36 h).
  function finVenta(evento) {
    const fechas = [evento.fecha, ...(Array.isArray(evento.fechasFeria) ? evento.fechasFeria : [])].filter(Boolean);
    let max = 0;
    for (const f of fechas) {
      const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f);
      if (m) max = Math.max(max, Date.UTC(+m[1], +m[2] - 1, +m[3]) + 36 * 3600_000);
    }
    return max || Infinity;
  }
  const eventoVendible = (evento, now) => evento.estado === 'ACTIVO' && now <= finVenta(evento);

  function eventoParaPublico(ctx, id, { exigirVendible = false } = {}) {
    const fila = filaEvento(id);
    if (!fila) throw new HttpError(404, 'Evento no encontrado.', 'EVENTO_NO_ENCONTRADO');
    const evento = eventoDTO(fila);
    const staff = accesoEvento(ctx.user, fila);
    if (!staff && ['CANCELADO', 'FINALIZADO'].includes(evento.estado)) throw new HttpError(404, 'Evento no encontrado.', 'EVENTO_NO_ENCONTRADO');
    if (exigirVendible && !eventoVendible(evento, ctx.now)) throw new HttpError(409, 'La venta de entradas de este evento está cerrada.', 'VENTA_CERRADA');
    return { fila, evento };
  }

  // ───────────── validación de entradas de datos ─────────────
  const texto = (v, nombre, { min = 0, max = 200, requerido = false } = {}) => {
    if (v == null || v === '') {
      if (requerido) throw new HttpError(400, `Falta el campo «${nombre}».`, 'VALIDACION');
      return '';
    }
    if (typeof v !== 'string') throw new HttpError(400, `«${nombre}» no es válido.`, 'VALIDACION');
    const s = v.trim();
    if (s.length < min || s.length > max) throw new HttpError(400, `«${nombre}» debe tener entre ${min} y ${max} caracteres.`, 'VALIDACION');
    return s;
  };
  const numero = (v, nombre, min, max) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, `«${nombre}» debe estar entre ${min} y ${max}.`, 'VALIDACION');
    return n;
  };
  const urlImagen = (v, nombre) => {
    if (v == null || v === '') return '';
    if (typeof v !== 'string') throw new HttpError(400, `«${nombre}» no es válido.`, 'VALIDACION');
    if (/^https?:\/\/[^\s]{3,2000}$/i.test(v)) return v;
    if (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length < 2_500_000) return v;
    throw new HttpError(400, `«${nombre}» debe ser una URL http(s) o una imagen incrustada válida.`, 'VALIDACION');
  };
  const FECHA_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/;

  function sanearEvento(e, { parcial = false } = {}) {
    if (!e || typeof e !== 'object') throw new HttpError(400, 'Datos del evento no válidos.', 'VALIDACION');
    const out = {};
    const tiene = (k) => e[k] !== undefined;
    const set = (k, fn) => { if (!parcial || tiene(k)) out[k] = fn(); };
    set('nombre', () => texto(e.nombre, 'nombre', { min: 2, max: 160, requerido: true }));
    set('pais', () => texto(e.pais, 'país', { max: 80 }));
    set('ciudad', () => texto(e.ciudad, 'ciudad', { max: 80 }));
    set('lugar', () => texto(e.lugar, 'lugar', { max: 160 }));
    set('direccion', () => texto(e.direccion, 'dirección', { max: 200 }));
    set('descripcion', () => texto(e.descripcion, 'descripción', { max: 4000 }));
    set('responsable', () => texto(e.responsable, 'responsable', { max: 120 }));
    set('codigoPulep', () => texto(e.codigoPulep, 'código PULEP', { max: 60 }));
    set('fecha', () => {
      if (typeof e.fecha !== 'string' || !FECHA_RE.test(e.fecha)) throw new HttpError(400, 'La fecha debe tener formato AAAA-MM-DDTHH:mm.', 'VALIDACION');
      return e.fecha;
    });
    if (tiene('horaApertura')) out.horaApertura = /^\d{2}:\d{2}$/.test(e.horaApertura || '') ? e.horaApertura : '';
    set('moneda', () => {
      if (!['EUR', 'COP', 'USD'].includes(e.moneda)) throw new HttpError(400, 'Moneda no soportada (EUR, COP o USD).', 'VALIDACION');
      return e.moneda;
    });
    set('ivaPct', () => numero(e.ivaPct ?? 0, 'IVA %', 0, 100));
    set('pulepPct', () => numero(e.pulepPct ?? 0, 'PULEP %', 0, 100));
    if (tiene('estado')) {
      if (!['ACTIVO', 'SOLD_OUT', 'FINALIZADO', 'CANCELADO'].includes(e.estado)) throw new HttpError(400, 'Estado no válido.', 'VALIDACION');
      out.estado = e.estado;
    } else if (!parcial) out.estado = 'ACTIVO';
    if (tiene('tipoEvento')) {
      if (!['CONCIERTO_UNICO', 'FERIA_MULTIDIA'].includes(e.tipoEvento)) throw new HttpError(400, 'Tipo de evento no válido.', 'VALIDACION');
      out.tipoEvento = e.tipoEvento;
    }
    if (tiene('diasFeria')) out.diasFeria = Math.floor(numero(e.diasFeria, 'días de feria', 1, 31));
    if (tiene('fechasFeria')) {
      if (!Array.isArray(e.fechasFeria) || e.fechasFeria.length > 31 || e.fechasFeria.some((f) => typeof f !== 'string' || !FECHA_RE.test(f))) throw new HttpError(400, 'Fechas de feria no válidas.', 'VALIDACION');
      out.fechasFeria = e.fechasFeria;
    }
    if (tiene('aforoMaximo')) out.aforoMaximo = Math.floor(numero(e.aforoMaximo, 'aforo máximo', 0, 1_000_000));
    set('imagenBanner', () => urlImagen(e.imagenBanner, 'imagen del banner'));
    set('imagenTicket', () => urlImagen(e.imagenTicket, 'imagen del ticket'));
    if (tiene('mapaAsociadoId')) out.mapaAsociadoId = texto(e.mapaAsociadoId, 'mapa asociado', { max: 80 });
    return out;
  }

  function sanearPromotor(p) {
    if (!p || typeof p !== 'object') throw new HttpError(400, 'Datos del promotor no válidos.', 'VALIDACION');
    const permisos = {};
    for (const k of Object.keys(TODOS_LOS_PERMISOS)) permisos[k] = Boolean(p.permisos?.[k]);
    const correoP = texto(p.correo, 'correo', { max: 254 });
    if (correoP && !emailValido(correoP)) throw new HttpError(400, 'El correo del promotor no es válido.', 'VALIDACION');
    const color = p.colorPrimario ?? '#6366f1';
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) throw new HttpError(400, 'El color primario debe ser #RRGGBB.', 'VALIDACION');
    return {
      nombreEmpresa: texto(p.nombreEmpresa, 'nombre de la empresa', { min: 2, max: 160, requerido: true }),
      nitNif: texto(p.nitNif, 'NIT/NIF', { max: 40 }),
      direccionLegal: texto(p.direccionLegal, 'dirección legal', { max: 250 }),
      representanteLegal: texto(p.representanteLegal, 'representante legal', { max: 120 }),
      correo: correoP,
      iban: texto(p.iban, 'IBAN', { max: 60 }),
      comisionPactadaPct: numero(p.comisionPactadaPct ?? 0, 'comisión pactada %', 0, 100),
      retencionGarantiaPct: numero(p.retencionGarantiaPct ?? 10, 'retención de garantía %', 0, 100),
      contratoFirmado: Boolean(p.contratoFirmado),
      colorPrimario: color,
      subdominio: texto(p.subdominio, 'subdominio', { max: 120 }),
      logoUrl: urlImagen(p.logoUrl, 'logo'),
      permisos,
    };
  }

  function sanearMapa(m) {
    if (!m || typeof m !== 'object') throw new HttpError(400, 'Mapa no válido.', 'VALIDACION');
    const arr = (x) => (Array.isArray(x) ? x : []);
    const g = m.aforoGeneral && typeof m.aforoGeneral === 'object' ? m.aforoGeneral : {};
    const mapa = {
      imagenFondo: urlImagen(m.imagenFondo, 'imagen de fondo'),
      imagenFondoOpacidad: numero(m.imagenFondoOpacidad ?? 0.3, 'opacidad', 0, 1),
      aforoGeneral: { total: Math.floor(numero(g.total ?? 0, 'aforo general', 0, 100000)), vendidas: 0, precioBase: numero(g.precioBase ?? 0, 'precio general', 0, 1e9), nombre: texto(g.nombre ?? 'Admisión general', 'nombre general', { max: 80 }) },
      zonasDePie: arr(m.zonasDePie), filas: arr(m.filas), mesas: arr(m.mesas), palcos: arr(m.palcos),
    };
    const errores = validarMapa(mapa);
    if (errores.length) throw new HttpError(400, errores.slice(0, 4).join(' '), 'MAPA_INVALIDO', { errores });
    return mapa;
  }

  // ───────────── entrega de entradas (PDF + email + WhatsApp) ─────────────
  const registrarEnvio = (ordenId, canal, destino, estado, detalle = '') =>
    db.run('INSERT INTO envios (orden_id, canal, destino, estado, detalle, creado) VALUES (?, ?, ?, ?, ?, ?)', ordenId, canal, destino, estado, String(detalle).slice(0, 500), new Date(ahora()).toISOString());

  async function construirPdf(orden, filtroCodigo) {
    const filaEv = filaEvento(orden.evento_id);
    const evento = eventoDTO(filaEv);
    const promotor = datosPromotor(filaEv.promotor_id);
    let rows = ticketsDeOrden(db, orden.id).filter((t) => t.estado !== 'ANULADO');
    if (filtroCodigo) rows = rows.filter((t) => t.codigo === filtroCodigo);
    if (rows.length === 0) throw new HttpError(404, 'Entrada no encontrada.', 'TICKET_NO_ENCONTRADO');
    const entradas = rows.map((r) => ({
      codigo: r.codigo, qrToken: firmarQR(secretos.qr, r.id), numero: r.numero, zona: r.zona, titular: r.comprador_nombre,
      email: r.comprador_email, total: aMayor(parseJson(r.desglose, {}).total), moneda: evento.moneda,
    }));
    const bytes = await generarPdfEntradas({
      entradas, evento, promotor, marca: cfg.marca, publicUrl: cfg.publicUrl, fechaTexto: formatearFechaEvento(evento.fecha), demo: orden.modo === 'demo', qrPng,
    });
    const nombreSeguro = evento.nombre.normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'evento';
    const nombre = filtroCodigo ? `entrada-${filtroCodigo}.pdf` : `entradas-${nombreSeguro}-${orden.id}.pdf`;
    return { bytes, nombre, entradas, evento };
  }

  const enlaceOrden = (o) => `${cfg.publicUrl}/?orden=${o.id}&t=${o.token}`;

  /** Envía las entradas por los canales pedidos y deja constancia en la tabla `envios`. Nunca lanza: devuelve el estado de cada canal. */
  async function entregarOrden(ordenId, { canales = ['email'], destinoWa } = {}) {
    const resultados = [];
    let orden;
    try {
      orden = obtenerOrden(db, ordenId);
      if (!orden || orden.estado !== 'PAGADA') return [{ canal: 'todos', estado: 'ERROR', detalle: 'La orden no está pagada.' }];
      const pdf = await construirPdf(orden);
      const demoOrden = orden.modo === 'demo';
      if (canales.includes('email')) {
        try {
          const msg = plantillaEntradas({ marca: cfg.marca, evento: pdf.evento, nombre: orden.nombre, entradas: pdf.entradas, enlace: enlaceOrden(orden), fechaTexto: formatearFechaEvento(pdf.evento.fecha), demo: demoOrden });
          const r = await correo({ para: orden.email, asunto: msg.asunto, texto: msg.texto, html: msg.html, adjuntos: [{ nombre: pdf.nombre, contenido: pdf.bytes, tipo: 'application/pdf' }] });
          registrarEnvio(orden.id, 'email', orden.email, r.estado, r.detalle);
          resultados.push({ canal: 'email', estado: r.estado, detalle: r.estado === 'GUARDADO_LOCAL' ? 'Modo desarrollo: guardado en data/outbox' : '' });
        } catch (e) {
          console.error('[entrega] email falló:', e.message);
          registrarEnvio(orden.id, 'email', orden.email, 'ERROR', e.message);
          resultados.push({ canal: 'email', estado: 'ERROR', detalle: 'No se pudo enviar el correo.' });
        }
      }
      if (canales.includes('whatsapp')) {
        const destino = destinoWa ?? (orden.whatsapp_ok ? normalizarTelefono(orden.telefono || '') : null);
        if (!destino) {
          resultados.push({ canal: 'whatsapp', estado: 'ERROR', detalle: 'Indica un número con prefijo de país (ej. +34600000000).' });
        } else if (!whatsappConfigurado(cfg)) {
          registrarEnvio(orden.id, 'whatsapp', destino, 'NO_CONFIGURADO');
          resultados.push({ canal: 'whatsapp', estado: 'NO_CONFIGURADO', detalle: 'El envío automático por WhatsApp no está activado.' });
        } else {
          try {
            const r = await whatsapp({ a: destino, urlPdf: `${cfg.publicUrl}/api/ordenes/${orden.id}/pdf?t=${orden.token}`, nombreArchivo: pdf.nombre, evento: pdf.evento });
            registrarEnvio(orden.id, 'whatsapp', destino, r.estado, r.detalle);
            resultados.push({ canal: 'whatsapp', estado: r.estado, detalle: '' });
          } catch (e) {
            registrarEnvio(orden.id, 'whatsapp', destino, 'ERROR', e.message);
            resultados.push({ canal: 'whatsapp', estado: 'ERROR', detalle: e.message });
          }
        }
      }
    } catch (e) {
      console.error('[entrega] error:', e);
      resultados.push({ canal: 'todos', estado: 'ERROR', detalle: 'No se pudieron preparar las entradas.' });
    }
    return resultados;
  }
  const entregarEnSegundoPlano = (ordenId) => {
    const o = obtenerOrden(db, ordenId);
    const canales = ['email', ...(o?.whatsapp_ok ? ['whatsapp'] : [])];
    entregarOrden(ordenId, { canales }).catch((e) => console.error('[entrega]', e));
  };

  const ticketsPara = (orden, { conQr }) => {
    const filaEv = filaEvento(orden.evento_id);
    const evento = filaEv ? eventoDTO(filaEv) : null;
    const promotor = filaEv ? datosPromotor(filaEv.promotor_id) : null;
    return ticketsDeOrden(db, orden.id).filter((t) => t.estado !== 'ANULADO').map((t) => ticketDTO(t, { evento, promotor, orden, secretoQR: secretos.qr, conQr }));
  };

  const itemDTO = (u) => {
    const o = { id: u.id, numero: u.numero, tipo: u.tipo, precioBase: u.precioBase, diaFeria: u.diaFeria };
    for (const k of ['filaNombre', 'mesaId', 'palcoId', 'zonaId', 'sillaIndex', 'modoVenta']) if (u[k] !== undefined) o[k] = u[k];
    return o;
  };

  const autorizarOrden = (ctx) => {
    const o = obtenerOrden(db, ctx.params.id);
    const t = ctx.query.t || ctx.body?.t;
    if (!o || !tokensIguales(o.token, t)) throw new HttpError(404, 'Pedido no encontrado.', 'ORDEN_NO_ENCONTRADA');
    return o;
  };

  // ───────────── rutas ─────────────
  const r = crearRouter();
  const exigirStaff = (ctx, roles) => {
    if (!ctx.user) throw new HttpError(401, 'Inicia sesión para continuar.', 'NO_AUTENTICADO');
    if (roles && !roles.includes(ctx.user.rol)) throw new HttpError(403, 'No tienes permiso para esta acción.', 'SIN_PERMISO');
    return ctx.user;
  };
  const pdfResp = (bytes, nombre) => ({ _resp: { status: 200, raw: Buffer.from(bytes), headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${nombre}"`, 'Cache-Control': 'private, no-store' } } });
  const creado = (data) => ({ _resp: { status: 201, json: data } });

  r.get('/api/health', () => ({ ok: true, db: db.motor }), { sinSesion: true });

  r.get('/api/config', () => ({
    marca: cfg.marca,
    pagos: cfg.pagos.modo,
    whatsappAutomatico: whatsappConfigurado(cfg),
    emailConfigurado: correoConfigurado(cfg),
    maxEntradas: cfg.maxEntradasPorCompra,
    holdMinutos: cfg.holdMinutos,
  }));

  // — autenticación —
  r.get('/api/auth/me', (ctx) => ({ usuario: ctx.user ? usuarioDTO(ctx.user) : null }));
  r.post('/api/auth/login', (ctx) => {
    const email = String(ctx.body?.email || '').trim().toLowerCase();
    const password = String(ctx.body?.password || '');
    limitador.consumir(`login:${ctx.ip}`, 30, 15 * 60_000);
    limitador.consumir(`login:${ctx.ip}:${email}`, 8, 15 * 60_000);
    const u = db.get('SELECT * FROM usuarios WHERE email = ? AND activo = 1', email);
    const ok = verifyPassword(password, u?.pass);
    if (!u || !ok) throw new HttpError(401, 'Correo o contraseña incorrectos.', 'CREDENCIALES');
    ctx.setCookie('bt_auth', crearTokenSesion(secretos.sesion, u.id, ctx.now), { maxAgeSeg: 12 * 3600 });
    return { usuario: usuarioDTO(u) };
  });
  r.post('/api/auth/logout', (ctx) => {
    ctx.setCookie('bt_auth', '', { maxAgeSeg: 0 });
    return { ok: true };
  });

  // — catálogo —
  r.get('/api/promotores', (ctx) => {
    const filas = db.all('SELECT * FROM promotores ORDER BY id');
    if (ctx.user?.rol === 'SUPER_ADMIN') return filas.map(promotorCompletoDTO);
    if (ctx.user?.rol === 'PROMOTOR') return filas.map((f) => (f.id === ctx.user.promotor_id ? promotorCompletoDTO(f) : promotorPublicoDTO(f)));
    return filas.map(promotorPublicoDTO);
  });
  r.post('/api/promotores', (ctx) => {
    exigirStaff(ctx, ['SUPER_ADMIN']);
    const datos = sanearPromotor(ctx.body);
    const id = Number(db.run('INSERT INTO promotores (data) VALUES (?)', JSON.stringify(datos)).lastInsertRowid);
    return creado({ ...datos, id });
  });

  r.get('/api/eventos', (ctx) => {
    const filas = db.all('SELECT * FROM eventos ORDER BY id DESC');
    const visibles = filas.filter((f) => accesoEvento(ctx.user, f) || !['CANCELADO', 'FINALIZADO'].includes(parseJson(f.data, {}).estado));
    return visibles.map(eventoDTO).sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
  });
  r.post('/api/eventos', (ctx) => {
    exigirStaff(ctx, ['SUPER_ADMIN']);
    const datos = sanearEvento(ctx.body);
    const promotorId = Number(ctx.body.promotorId);
    if (!filaPromotor(promotorId)) throw new HttpError(400, 'Elige un promotor válido.', 'VALIDACION');
    const id = db.tx(() => {
      const nuevo = Number(db.run('INSERT INTO eventos (promotor_id, data) VALUES (?, ?)', promotorId, JSON.stringify(datos)).lastInsertRowid);
      db.run('INSERT INTO mapas (evento_id, data, actualizado) VALUES (?, ?, ?)', nuevo, JSON.stringify(MAPA_VACIO), new Date(ctx.now).toISOString());
      return nuevo;
    });
    return creado(eventoDTO(filaEvento(id)));
  });
  r.put('/api/eventos/:id', (ctx) => {
    const user = exigirStaff(ctx, ['SUPER_ADMIN', 'PROMOTOR']);
    const fila = filaEvento(ctx.params.id);
    if (!fila) throw new HttpError(404, 'Evento no encontrado.', 'EVENTO_NO_ENCONTRADO');
    if (user.rol === 'PROMOTOR' && !(accesoEvento(user, fila) && permisosDe(user).editarMapas)) throw new HttpError(403, 'No tienes permiso para editar este evento.', 'SIN_PERMISO');
    const cambios = sanearEvento(ctx.body, { parcial: true });
    if (user.rol === 'PROMOTOR') for (const k of Object.keys(cambios)) if (!['tipoEvento', 'diasFeria', 'fechasFeria'].includes(k)) delete cambios[k];
    const actual = parseJson(fila.data, {});
    const nuevo = { ...actual, ...cambios };
    delete nuevo.id; delete nuevo.promotorId;
    let promotorId = fila.promotor_id;
    if (user.rol === 'SUPER_ADMIN' && ctx.body.promotorId !== undefined) {
      if (!filaPromotor(ctx.body.promotorId)) throw new HttpError(400, 'Promotor no válido.', 'VALIDACION');
      promotorId = Number(ctx.body.promotorId);
    }
    db.run('UPDATE eventos SET data = ?, promotor_id = ? WHERE id = ?', JSON.stringify(nuevo), promotorId, fila.id);
    return eventoDTO(filaEvento(fila.id));
  });
  r.delete('/api/eventos/:id', (ctx) => {
    exigirStaff(ctx, ['SUPER_ADMIN']);
    const fila = filaEvento(ctx.params.id);
    if (!fila) throw new HttpError(404, 'Evento no encontrado.', 'EVENTO_NO_ENCONTRADO');
    if (db.get("SELECT 1 AS x FROM tickets WHERE evento_id = ? AND estado <> 'ANULADO' LIMIT 1", fila.id)) {
      throw new HttpError(409, 'No se puede borrar un evento con entradas vendidas. Cámbialo a «Cancelado» o «Finalizado».', 'EVENTO_CON_VENTAS');
    }
    db.tx(() => {
      db.run('DELETE FROM reservas WHERE evento_id = ?', fila.id);
      db.run('DELETE FROM mapas WHERE evento_id = ?', fila.id);
      db.run('DELETE FROM eventos WHERE id = ?', fila.id);
    });
    return { ok: true };
  });

  // — mapa de asientos y reservas —
  r.get('/api/eventos/:id/mapa', (ctx) => {
    const { evento } = eventoParaPublico(ctx, ctx.params.id);
    const mapa = mapaDe(evento.id);
    const estado = estadoMapa(db, { evento, mapa, sid: ctx.sid, now: ctx.now });
    const mias = unidadesDeReservas(db, { evento, mapa, sid: ctx.sid, now: ctx.now });
    return {
      evento, mapa,
      idsVendidos: estado.idsVendidos, idsBloqueados: estado.idsBloqueados,
      misReservas: mias.map((m) => itemDTO(m.u)), segundosRestantes: estado.segundosRestantes,
      disponibilidadZonas: estado.disponibilidadZonas, ventaAbierta: eventoVendible(evento, ctx.now),
    };
  });
  r.put('/api/eventos/:id/mapa', (ctx) => {
    const user = exigirStaff(ctx, ['SUPER_ADMIN', 'PROMOTOR']);
    const fila = filaEvento(ctx.params.id);
    if (!fila) throw new HttpError(404, 'Evento no encontrado.', 'EVENTO_NO_ENCONTRADO');
    if (user.rol === 'PROMOTOR' && !(accesoEvento(user, fila) && permisosDe(user).editarMapas)) throw new HttpError(403, 'No tienes permiso para editar mapas de este evento.', 'SIN_PERMISO');
    const evento = eventoDTO(fila);
    const mapa = sanearMapa(ctx.body?.mapa ?? ctx.body);
    const vendidas = db.all("SELECT unidad_id AS id FROM tickets WHERE evento_id = ? AND estado <> 'ANULADO'", fila.id).map((x) => x.id);
    const indice = indiceBase(mapa);
    const huerfanas = vendidas.filter((id) => !resolverUnidad(evento, mapa, id, indice));
    if (huerfanas.length) {
      throw new HttpError(409, `No puedes quitar ni renombrar asientos ya vendidos (${huerfanas.slice(0, 4).join(', ')}${huerfanas.length > 4 ? '…' : ''}).`, 'MAPA_CON_VENTAS', { ids: huerfanas });
    }
    db.tx(() => {
      db.run('INSERT INTO mapas (evento_id, data, actualizado) VALUES (?, ?, ?) ON CONFLICT(evento_id) DO UPDATE SET data = excluded.data, actualizado = excluded.actualizado', fila.id, JSON.stringify(mapa), new Date(ctx.now).toISOString());
      for (const x of db.all('SELECT unidad_id AS id FROM reservas WHERE evento_id = ?', fila.id)) {
        if (!resolverUnidad(evento, mapa, x.id, indice)) db.run('DELETE FROM reservas WHERE evento_id = ? AND unidad_id = ?', fila.id, x.id);
      }
    });
    return { ok: true };
  }, { maxBody: MAX_BODY_MAPA });

  const respuestaReservas = (ctx, evento, mapa) => {
    const mias = unidadesDeReservas(db, { evento, mapa, sid: ctx.sid, now: ctx.now });
    const expira = mias.length ? Math.min(...mias.map((m) => m.expira)) : null;
    return { items: mias.map((m) => itemDTO(m.u)), segundosRestantes: expira ? Math.max(0, Math.ceil((expira - ctx.now) / 1000)) : 0 };
  };
  r.get('/api/reservas', (ctx) => {
    const { evento } = eventoParaPublico(ctx, ctx.query.eventoId);
    return respuestaReservas(ctx, evento, mapaDe(evento.id));
  });
  r.post('/api/reservas', (ctx) => {
    limitador.consumir(`reservas:${ctx.ip}`, 120, 60_000);
    const { evento } = eventoParaPublico(ctx, ctx.body?.eventoId, { exigirVendible: true });
    const mapa = mapaDe(evento.id);
    reservar(db, { evento, mapa, sid: ctx.sid, ids: ctx.body?.unidades, now: ctx.now, cfg });
    return respuestaReservas(ctx, evento, mapa);
  });
  r.post('/api/reservas/liberar', (ctx) => {
    const { evento } = eventoParaPublico(ctx, ctx.body?.eventoId);
    let ids = ctx.body?.unidades;
    if (ctx.body?.todas) ids = db.all('SELECT unidad_id AS id FROM reservas WHERE evento_id = ? AND sid = ?', evento.id, ctx.sid).map((x) => x.id);
    const n = liberar(db, { eventoId: evento.id, sid: ctx.sid, ids });
    return { liberadas: n, ...respuestaReservas(ctx, evento, mapaDe(evento.id)) };
  });

  // — presupuesto y compra —
  const presupuesto = (ctx, evento, mapa) => {
    const mias = unidadesDeReservas(db, { evento, mapa, sid: ctx.sid, now: ctx.now });
    const items = mias.map(({ u }) => ({ unidad: u, desglose: calcularDesglose(Math.round(u.precioBase * 100), evento, cfg) }));
    return { items, total: sumarDesgloses(items.map((i) => i.desglose), evento.moneda) };
  };
  r.post('/api/cotizar', (ctx) => {
    const { evento } = eventoParaPublico(ctx, ctx.body?.eventoId);
    const p = presupuesto(ctx, evento, mapaDe(evento.id));
    return {
      moneda: evento.moneda,
      lineas: p.items.map((i) => ({ id: i.unidad.id, numero: i.unidad.numero, desglose: desgloseParaCliente(i.desglose) })),
      total: desgloseParaCliente(p.total),
      modoPago: cfg.pagos.modo,
    };
  });

  r.post('/api/checkout', async (ctx) => {
    limitador.consumir(`checkout:${ctx.ip}`, 20, 10 * 60_000);
    const b = ctx.body || {};
    const { evento } = eventoParaPublico(ctx, b.eventoId, { exigirVendible: true });
    const nombre = texto(b.nombre, 'nombre', { min: 2, max: 100, requerido: true });
    const email = texto(b.email, 'correo', { max: 254, requerido: true }).toLowerCase();
    if (!emailValido(email)) throw new HttpError(400, 'Escribe un correo válido: ahí recibirás tus entradas.', 'VALIDACION');
    if (b.aceptaCondiciones !== true) throw new HttpError(400, 'Debes aceptar las condiciones de compra y la política de privacidad.', 'VALIDACION');
    let telefono = '';
    const whatsappOk = b.whatsappOptIn === true;
    if (b.telefono) {
      const t = normalizarTelefono(String(b.telefono));
      if (!t) {
        if (whatsappOk) throw new HttpError(400, 'Para recibir las entradas por WhatsApp escribe el teléfono con prefijo de país (ej. +34 600 000 000).', 'VALIDACION');
      } else telefono = `+${t}`;
    } else if (whatsappOk) throw new HttpError(400, 'Indica tu teléfono para recibir las entradas por WhatsApp.', 'VALIDACION');

    const mapa = mapaDe(evento.id);
    const modo = cfg.pagos.modo === 'stripe' ? 'stripe' : 'demo';
    const orden = crearOrden(db, {
      evento, mapa, sid: ctx.sid, contacto: { email, nombre, telefono, whatsappOk }, cfg, now: ctx.now, modo,
      ttlMs: (modo === 'stripe' ? 35 : 15) * 60_000,
    });

    if (modo === 'stripe') {
      try {
        const s = await crearSesionCheckout({ cfg, orden: { ...orden, email }, evento, items: orden.items, now: ctx.now, fetchImpl: stripeFetch });
        db.run('UPDATE ordenes SET stripe_session = ? WHERE id = ?', s.id, orden.id);
        return { ordenId: orden.id, token: orden.token, modo: 'stripe', url: s.url };
      } catch (e) {
        db.run("UPDATE ordenes SET estado = 'CANCELADA' WHERE id = ?", orden.id);
        db.run('UPDATE reservas SET orden_id = NULL WHERE orden_id = ?', orden.id);
        throw e;
      }
    }

    const res = marcarPagada(db, orden.id, { paymentId: `demo_${rid(6)}`, now: ctx.now });
    if (res.estado !== 'PAGADA') throw new HttpError(409, 'Alguno de los asientos acaba de venderse. Elige otros.', 'NO_DISPONIBLE');
    entregarEnSegundoPlano(orden.id);
    const o = obtenerOrden(db, orden.id);
    return { ordenId: o.id, token: o.token, modo: 'demo', estado: 'PAGADA', tickets: ticketsPara(o, { conQr: true }) };
  });

  // — pedidos y entradas del comprador —
  r.get('/api/ordenes/:id', (ctx) => {
    const o = autorizarOrden(ctx);
    const pagada = o.estado === 'PAGADA';
    return {
      id: o.id, estado: o.estado, modo: o.modo, eventoId: o.evento_id, email: o.email,
      tickets: pagada ? ticketsPara(o, { conQr: true }) : [],
      envios: db.all('SELECT canal, destino, estado, creado FROM envios WHERE orden_id = ? ORDER BY id DESC LIMIT 10', o.id),
      mensaje: o.estado === 'CONFLICTO' ? 'Hubo un problema con tus asientos. Escríbenos y te devolvemos el importe.' : undefined,
    };
  });
  r.post('/api/ordenes/:id/cancelar', (ctx) => {
    const o = autorizarOrden(ctx);
    return { cancelada: cancelarOrden(db, o.id) };
  });
  r.get('/api/ordenes/:id/pdf', async (ctx) => {
    const o = autorizarOrden(ctx);
    if (o.estado !== 'PAGADA') throw new HttpError(409, 'El pedido todavía no está pagado.', 'ORDEN_NO_PAGADA');
    const p = await construirPdf(o);
    return pdfResp(p.bytes, p.nombre);
  }, { sinSesion: true });
  r.get('/api/tickets/:codigo/pdf', async (ctx) => {
    const codigo = String(ctx.params.codigo).toUpperCase();
    const t = db.get('SELECT orden_id FROM tickets WHERE codigo = ?', codigo);
    const o = t && obtenerOrden(db, t.orden_id);
    if (!o || !tokensIguales(o.token, ctx.query.t)) throw new HttpError(404, 'Entrada no encontrada.', 'TICKET_NO_ENCONTRADO');
    const p = await construirPdf(o, codigo);
    return pdfResp(p.bytes, p.nombre);
  }, { sinSesion: true });
  r.post('/api/ordenes/:id/enviar', async (ctx) => {
    const o = autorizarOrden(ctx);
    limitador.consumir(`enviar:${o.id}`, 6, 10 * 60_000);
    if (o.estado !== 'PAGADA') throw new HttpError(409, 'El pedido todavía no está pagado.', 'ORDEN_NO_PAGADA');
    const canal = ctx.body?.canal;
    if (!['email', 'whatsapp'].includes(canal)) throw new HttpError(400, 'Canal no válido.', 'VALIDACION');
    let destinoWa;
    if (canal === 'whatsapp') {
      destinoWa = normalizarTelefono(String(ctx.body?.destino || o.telefono || ''));
      if (!destinoWa) throw new HttpError(400, 'Escribe el número con prefijo de país (ej. +34 600 000 000).', 'VALIDACION');
    }
    const resultados = await entregarOrden(o.id, { canales: [canal], destinoWa });
    return { resultados };
  });
  r.get('/api/mis-tickets', (ctx) => {
    const ordenes = db.all("SELECT * FROM ordenes WHERE sid = ? AND estado = 'PAGADA' ORDER BY creado DESC LIMIT 50", ctx.sid).map((o) => ({ ...o, items: [] }));
    const extra = ctx.query.orden ? obtenerOrden(db, ctx.query.orden) : null;
    if (extra && extra.estado === 'PAGADA' && tokensIguales(extra.token, ctx.query.t) && !ordenes.some((o) => o.id === extra.id)) ordenes.unshift(extra);
    return ordenes.flatMap((o) => ticketsPara(o, { conQr: true }));
  });

  // — webhook de Stripe —
  r.post('/api/stripe/webhook', async (ctx) => {
    if (cfg.pagos.modo !== 'stripe') throw new HttpError(404, 'No disponible.', 'NO_DISPONIBLE');
    if (!verificarFirmaStripe(ctx.rawBody, ctx.req.headers['stripe-signature'], cfg.pagos.stripeWebhookSecret, { now: ctx.now })) {
      throw new HttpError(400, 'Firma no válida.', 'FIRMA_INVALIDA');
    }
    const evt = parseJson(ctx.rawBody.toString('utf8'), null);
    const obj = evt?.data?.object;
    const ordenId = obj?.client_reference_id || obj?.metadata?.orden_id;
    if (!evt || !obj || !ordenId) return { recibido: true, ignorado: true };
    const o = obtenerOrden(db, ordenId);
    if (!o) return { recibido: true, ignorado: true };

    if (evt.type === 'checkout.session.completed' || evt.type === 'checkout.session.async_payment_succeeded') {
      if (obj.payment_status !== 'paid') return { recibido: true, pendiente: true };
      const esperado = importeStripe(o.total_minor, o.moneda);
      if (Number(obj.amount_total) !== esperado || String(obj.currency).toUpperCase() !== o.moneda) {
        console.error('[stripe] importe o moneda no coinciden', ordenId, obj.amount_total, esperado);
        db.run("UPDATE ordenes SET estado = 'CONFLICTO', error = ? WHERE id = ? AND estado <> 'PAGADA'", 'El importe cobrado no coincide con la orden.', o.id);
        return { recibido: true, conflicto: true };
      }
      const res = marcarPagada(db, o.id, { paymentId: obj.payment_intent || null, stripeSession: obj.id, now: ctx.now });
      if (res.estado === 'PAGADA' && !res.yaProcesada) entregarEnSegundoPlano(o.id);
      return { recibido: true, estado: res.estado };
    }
    if (evt.type === 'checkout.session.expired' || evt.type === 'checkout.session.async_payment_failed') {
      cancelarOrden(db, o.id, 'EXPIRADA');
      return { recibido: true };
    }
    return { recibido: true, ignorado: true };
  }, { raw: true, sinOrigen: true, sinSesion: true });

  // — puerta: validación —
  r.post('/api/validar', (ctx) => {
    const user = exigirStaff(ctx, ['SUPER_ADMIN', 'VALIDADOR', 'PROMOTOR']);
    if (!permisosDe(user).accesoScanner) throw new HttpError(403, 'Tu usuario no tiene acceso al escáner.', 'SIN_PERMISO');
    const parsed = interpretarCodigo(secretos.qr, ctx.body?.codigo);
    const invalido = (mensaje) => ({ ok: false, estado: 'INVALIDO', mensaje });
    if (parsed.tipo === 'VACIO') return invalido('Escanea un QR o escribe el código de la entrada.');
    if (parsed.tipo === 'FIRMA_INVALIDA') return invalido('QR no válido: la firma no coincide (posible falsificación).');
    if (parsed.tipo === 'DESCONOCIDO') return invalido('Formato de código no reconocido.');
    const row = parsed.tipo === 'QR' ? db.get('SELECT * FROM tickets WHERE id = ?', parsed.id) : db.get('SELECT * FROM tickets WHERE codigo = ?', parsed.codigo);
    if (!row) return invalido('Entrada no encontrada.');
    const filaEv = filaEvento(row.evento_id);
    if (!filaEv || !accesoEvento(user, filaEv)) return invalido('Esta entrada pertenece a un evento al que no tienes acceso.');
    const evento = eventoDTO(filaEv);
    const dto = (t) => ticketDTO(t, { evento, promotor: datosPromotor(filaEv.promotor_id), secretoQR: secretos.qr, conQr: false });
    const eventoSolicitado = ctx.body?.eventoId != null ? Number(ctx.body.eventoId) : null;
    if (eventoSolicitado && eventoSolicitado !== row.evento_id) return { ...invalido(`Entrada de otro evento: «${evento.nombre}».`), ticket: dto(row) };
    if (row.estado === 'ANULADO') return { ...invalido('Entrada anulada.'), ticket: dto(row) };

    const iso = new Date(ctx.now).toISOString();
    // UPDATE condicional: aunque dos puertas escaneen a la vez, solo una gana.
    const cambio = db.run("UPDATE tickets SET validado_en = ?, validado_por = ? WHERE id = ? AND validado_en IS NULL AND estado <> 'ANULADO'", iso, user.nombre, row.id);
    const fresco = db.get('SELECT * FROM tickets WHERE id = ?', row.id);
    if (Number(cambio.changes) === 1) return { ok: true, estado: 'VALIDO', mensaje: `Acceso permitido · ${row.numero}`, ticket: dto(fresco), fechaValidacion: iso };
    return { ok: false, estado: 'USADO', mensaje: `Entrada ya utilizada el ${fresco.validado_en?.replace('T', ' ').slice(0, 16)} UTC${fresco.validado_por ? ` (${fresco.validado_por})` : ''}.`, ticket: dto(fresco), fechaValidacion: fresco.validado_en };
  });

  r.get('/api/staff/tickets', (ctx) => {
    const user = exigirStaff(ctx, ['SUPER_ADMIN', 'VALIDADOR', 'PROMOTOR']);
    const p = permisosDe(user);
    if (!p.accesoScanner && !p.verReportes) throw new HttpError(403, 'Sin permiso.', 'SIN_PERMISO');
    const filas = ctx.query.eventoId ? [filaEvento(ctx.query.eventoId)].filter(Boolean) : db.all('SELECT * FROM eventos');
    const permitidas = filas.filter((f) => accesoEvento(user, f));
    if (ctx.query.eventoId && permitidas.length === 0) throw new HttpError(403, 'Sin acceso a este evento.', 'SIN_PERMISO');
    const out = [];
    for (const f of permitidas) {
      const evento = eventoDTO(f);
      const promotor = datosPromotor(f.promotor_id);
      const ordenes = new Map();
      for (const t of db.all("SELECT * FROM tickets WHERE evento_id = ? AND estado <> 'ANULADO' ORDER BY rowid DESC LIMIT 20000", f.id)) {
        if (!ordenes.has(t.orden_id)) ordenes.set(t.orden_id, db.get('SELECT stripe_payment FROM ordenes WHERE id = ?', t.orden_id));
        out.push(ticketDTO(t, { evento, promotor, orden: ordenes.get(t.orden_id), secretoQR: secretos.qr, conQr: false }));
      }
    }
    return out;
  });

  const eventoParaReporte = (ctx) => {
    const user = exigirStaff(ctx, ['SUPER_ADMIN', 'PROMOTOR']);
    const fila = filaEvento(ctx.query.eventoId);
    if (!fila) throw new HttpError(404, 'Evento no encontrado.', 'EVENTO_NO_ENCONTRADO');
    if (!accesoEvento(user, fila) || !permisosDe(user).verReportes) throw new HttpError(403, 'No tienes acceso a los reportes de este evento.', 'SIN_PERMISO');
    return { evento: eventoDTO(fila), promotor: datosPromotor(fila.promotor_id) };
  };
  r.get('/api/reportes/liquidacion', (ctx) => { const x = eventoParaReporte(ctx); return liquidacionD3(db, x.evento, x.promotor); });
  r.get('/api/reportes/pyg', (ctx) => { const x = eventoParaReporte(ctx); return reportePyG(db, x.evento, x.promotor); });

  // ───────────── servidor ─────────────
  const esMutacion = (m) => !['GET', 'HEAD', 'OPTIONS'].includes(m);
  const esHttps = (req) => Boolean(req.socket.encrypted) || (cfg.trustProxy && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https') || cfg.publicUrl.startsWith('https://');
  const ipDe = (req) => (cfg.trustProxy ? String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() : '') || req.socket.remoteAddress || 'desconocida';

  function enviar(res, cabeceras, status, cuerpo, extra = {}) {
    res.writeHead(status, { ...cabeceras, ...extra });
    res.end(cuerpo);
  }
  function enviarError(res, cabeceras, err) {
    if (err instanceof HttpError) {
      const extra = err.status === 429 && err.extra?.reintentarEnSeg ? { 'Retry-After': String(err.extra.reintentarEnSeg) } : {};
      return enviar(res, { ...cabeceras, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, err.status, JSON.stringify({ error: err.message, codigo: err.code, ...(err.extra ?? {}) }), extra);
    }
    console.error('[error]', err);
    return enviar(res, { ...cabeceras, 'Content-Type': 'application/json; charset=utf-8' }, 500, JSON.stringify({ error: 'Error interno del servidor.', codigo: 'ERROR_INTERNO' }));
  }

  async function manejarApi(req, res, url, cab) {
    const origen = req.headers.origin;
    const corsOk = Boolean(origen && cfg.allowedOrigins.includes(origen));
    if (corsOk) Object.assign(cab, { 'Access-Control-Allow-Origin': origen, 'Access-Control-Allow-Credentials': 'true', Vary: 'Origin' });
    if (req.method === 'OPTIONS') {
      if (corsOk) Object.assign(cab, { 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600' });
      return enviar(res, cab, 204, '');
    }
    const { ruta, params, coincidePath } = r.buscar(req.method, url.pathname);
    if (!ruta) throw new HttpError(coincidePath ? 405 : 404, coincidePath ? 'Método no permitido.' : 'Recurso no encontrado.', coincidePath ? 'METODO' : 'NO_ENCONTRADO');

    if (esMutacion(req.method) && !ruta.opts.sinOrigen && origen) {
      const mismoHost = origen === `${esHttps(req) ? 'https' : 'http'}://${req.headers.host}`;
      if (!(mismoHost || origen === origenPublico || corsOk)) throw new HttpError(403, 'Origen no permitido.', 'ORIGEN');
    }

    const cookiesSalida = [];
    const cookies = parseCookies(req.headers.cookie);
    const ctx = {
      req, res, url, params, query: Object.fromEntries(url.searchParams), now: ahora(), ip: ipDe(req), body: null, rawBody: null,
      sid: null, user: null,
      setCookie(nombre, valor, o = {}) {
        cookiesSalida.push(serializarCookie(nombre, valor, { ...o, secure: esHttps(req), sameSite: corsOk ? 'None' : 'Lax' }));
      },
    };
    if (!ruta.opts.sinSesion) {
      ctx.sid = /^[A-Za-z0-9_-]{16,64}$/.test(cookies.bt_sid || '') ? cookies.bt_sid : null;
      if (!ctx.sid) {
        ctx.sid = rid(18);
        ctx.setCookie('bt_sid', ctx.sid, { maxAgeSeg: 365 * 24 * 3600 });
      }
      const uid = cookies.bt_auth ? leerTokenSesion(secretos.sesion, cookies.bt_auth, ctx.now) : null;
      if (uid) ctx.user = db.get('SELECT * FROM usuarios WHERE id = ? AND activo = 1', uid) ?? null;
    }
    if (esMutacion(req.method)) {
      const buf = await leerCuerpo(req, ruta.opts.maxBody ?? MAX_BODY);
      ctx.rawBody = buf;
      if (!ruta.opts.raw && buf.length) {
        if (!String(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) throw new HttpError(415, 'Se esperaba application/json.', 'TIPO_CONTENIDO');
        try {
          ctx.body = JSON.parse(buf.toString('utf8'));
        } catch {
          throw new HttpError(400, 'JSON mal formado.', 'JSON_INVALIDO');
        }
      }
    }
    ctx.params = params;
    const salida = await ruta.fn(ctx);
    const base = { ...cab, 'Cache-Control': 'no-store' };
    if (cookiesSalida.length) base['Set-Cookie'] = cookiesSalida;
    if (salida && salida._resp) {
      const { status, json, raw, headers } = salida._resp;
      if (raw) return enviar(res, { ...base, ...headers, 'Content-Length': raw.length }, status, req.method === 'HEAD' ? undefined : raw);
      return enviar(res, { ...base, 'Content-Type': 'application/json; charset=utf-8' }, status, JSON.stringify(json));
    }
    return enviar(res, { ...base, 'Content-Type': 'application/json; charset=utf-8' }, 200, JSON.stringify(salida ?? { ok: true }));
  }

  const server = http.createServer(async (req, res) => {
    const cab = { ...seguridad };
    try {
      const url = new URL(req.url, 'http://local');
      if (url.pathname.startsWith('/api/')) return await manejarApi(req, res, url, cab);
      if (!servirEstatico(cfg.distDir, url.pathname, req, res, cab)) {
        return enviar(res, { ...cab, 'Content-Type': 'text/plain; charset=utf-8' }, 404, 'No encontrado. ¿Has ejecutado «npm run build»?');
      }
    } catch (e) {
      if (!res.headersSent) enviarError(res, cab, e);
      else res.end();
    }
  });
  server.requestTimeout = 60_000;
  server.headersTimeout = 20_000;

  const mantenimiento = setInterval(() => {
    try {
      limpiarReservas(db, ahora());
      caducarOrdenes(db, ahora());
    } catch (e) {
      console.error('[mantenimiento]', e.message);
    }
  }, 60_000);
  mantenimiento.unref?.();

  return {
    server, cfg, db, secretos, limitador, adminCreado, entregarOrden,
    cerrar: () => new Promise((resolve) => {
      clearInterval(mantenimiento);
      limitador.parar();
      server.close(() => resolve());
      server.closeAllConnections?.();
    }),
  };
}
