import fs from 'node:fs';
import path from 'node:path';
import { correoConfigurado } from './config.js';
import { escapeHtml, HttpError } from './util.js';

let transporteCache = null;

/**
 * Envía un correo con adjuntos. Con SMTP configurado usa nodemailer; sin SMTP (solo desarrollo)
 * guarda el mensaje y los PDF en data/outbox para poder revisarlos.
 * adjuntos: [{ nombre, contenido: Uint8Array, tipo }]
 */
export async function enviarCorreo(cfg, { para, asunto, texto, html, adjuntos = [] }) {
  if (!correoConfigurado(cfg)) {
    if (cfg.prod) throw new HttpError(503, 'El envío de email no está configurado.', 'EMAIL_NO_CONFIGURADO');
    const dir = path.join(cfg.dataDir, 'outbox', `${new Date().toISOString().replace(/[:.]/g, '-')}_${para.replace(/[^\w.@-]/g, '_')}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'mensaje.txt'), `Para: ${para}\nAsunto: ${asunto}\n\n${texto}\n`);
    fs.writeFileSync(path.join(dir, 'mensaje.html'), html);
    for (const a of adjuntos) fs.writeFileSync(path.join(dir, a.nombre.replace(/[^\w.-]/g, '_')), Buffer.from(a.contenido));
    return { estado: 'GUARDADO_LOCAL', detalle: dir };
  }
  if (!transporteCache) {
    const nodemailer = (await import('nodemailer')).default;
    transporteCache = nodemailer.createTransport({
      host: cfg.correo.host,
      port: cfg.correo.port,
      secure: cfg.correo.secure,
      auth: cfg.correo.user ? { user: cfg.correo.user, pass: cfg.correo.pass } : undefined,
    });
  }
  const info = await transporteCache.sendMail({
    from: cfg.correo.from,
    to: para,
    subject: asunto,
    text: texto,
    html,
    attachments: adjuntos.map((a) => ({ filename: a.nombre, content: Buffer.from(a.contenido), contentType: a.tipo || 'application/pdf' })),
  });
  return { estado: 'ENVIADO', detalle: info.messageId || '' };
}

export function plantillaEntradas({ marca, evento, nombre, entradas, enlace, fechaTexto, demo }) {
  const asunto = `${demo ? '[PRUEBA] ' : ''}Tus entradas para ${evento.nombre}`;
  const filas = entradas.map((e) => `${e.codigo} - ${e.numero}`);
  const texto = [
    `Hola ${nombre},`,
    '',
    demo ? 'ESTE ES UN MENSAJE DE PRUEBA: las entradas no tienen valor.' : '¡Gracias por tu compra! Tus entradas van adjuntas en PDF.',
    '',
    `Evento: ${evento.nombre}`,
    `Lugar: ${evento.lugar} (${evento.ciudad})`,
    `Fecha: ${fechaTexto}`,
    '',
    ...filas,
    '',
    `También puedes verlas y descargarlas aquí: ${enlace}`,
    '',
    'Cada entrada solo puede usarse una vez. No compartas el PDF ni el código QR.',
    '',
    marca,
  ].join('\n');
  const li = entradas.map((e) => `<li style="margin:4px 0"><strong>${escapeHtml(e.codigo)}</strong> &middot; ${escapeHtml(e.numero)}</li>`).join('');
  const html = `<!doctype html><html lang="es"><body style="margin:0;background:#f3f4f8;font-family:Arial,Helvetica,sans-serif;color:#1a1f2e">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:#0f172a;color:#fff;padding:22px 28px;font-size:22px;font-weight:bold">${escapeHtml(marca)}</td></tr>
<tr><td style="padding:28px">
${demo ? '<p style="background:#fee2e2;color:#991b1b;padding:10px 12px;border-radius:8px;font-size:13px"><strong>Mensaje de prueba:</strong> estas entradas no tienen valor.</p>' : ''}
<p style="margin:0 0 12px">Hola ${escapeHtml(nombre)},</p>
<p style="margin:0 0 16px">${demo ? 'Estas son tus entradas de prueba' : 'Gracias por tu compra. Tus entradas van adjuntas en PDF'} para <strong>${escapeHtml(evento.nombre)}</strong>.</p>
<p style="margin:0 0 4px;color:#4b5563;font-size:14px">${escapeHtml(evento.lugar)} &middot; ${escapeHtml(evento.ciudad)}<br>${escapeHtml(fechaTexto)}</p>
<ul style="padding-left:18px;font-size:14px">${li}</ul>
<p style="margin:22px 0"><a href="${escapeHtml(enlace)}" style="background:#4f46e5;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold;display:inline-block">Ver mis entradas</a></p>
<p style="margin:0;font-size:12px;color:#6b7280">Cada entrada solo puede usarse una vez. No compartas el PDF ni el código QR.</p>
</td></tr></table></td></tr></table></body></html>`;
  return { asunto, texto, html };
}
