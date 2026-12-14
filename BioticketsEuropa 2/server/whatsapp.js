import { whatsappConfigurado } from './config.js';
import { HttpError } from './util.js';

/**
 * Envía el PDF por WhatsApp con la Cloud API de Meta.
 *  - Con WHATSAPP_TEMPLATE: plantilla aprobada con cabecera de tipo DOCUMENTO y una variable de cuerpo {{1}} (nombre del evento).
 *    Es la única forma de iniciar una conversación fuera de la ventana de 24 h.
 *  - Sin plantilla: mensaje de documento libre (solo llega si el cliente escribió al número en las últimas 24 h).
 * `urlPdf` debe ser una URL https pública (Meta descarga el archivo desde ahí).
 */
export async function enviarWhatsApp(cfg, { a, urlPdf, nombreArchivo, evento, fetchImpl = fetch }) {
  if (!whatsappConfigurado(cfg)) return { estado: 'NO_CONFIGURADO', detalle: 'WHATSAPP_TOKEN / WHATSAPP_PHONE_ID sin configurar' };
  const w = cfg.whatsapp;
  const caption = `Tus entradas para ${evento.nombre}`.slice(0, 1000);
  const mensaje = w.plantilla
    ? {
        messaging_product: 'whatsapp',
        to: a,
        type: 'template',
        template: {
          name: w.plantilla,
          language: { code: w.idioma },
          components: [
            { type: 'header', parameters: [{ type: 'document', document: { link: urlPdf, filename: nombreArchivo } }] },
            { type: 'body', parameters: [{ type: 'text', text: evento.nombre.slice(0, 200) }] },
          ],
        },
      }
    : { messaging_product: 'whatsapp', to: a, type: 'document', document: { link: urlPdf, filename: nombreArchivo, caption } };

  const resp = await fetchImpl(`https://graph.facebook.com/${w.apiVersion}/${w.phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${w.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(mensaje),
  });
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    console.error('[whatsapp] error', resp.status, json?.error?.message);
    throw new HttpError(502, `WhatsApp rechazó el envío${json?.error?.message ? `: ${json.error.message}` : ''}`, 'WHATSAPP_ERROR');
  }
  return { estado: 'ENVIADO', detalle: json?.messages?.[0]?.id ?? '' };
}
