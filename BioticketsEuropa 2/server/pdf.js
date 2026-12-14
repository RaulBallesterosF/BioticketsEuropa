import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib';

const A4 = [595.28, 841.89];
const NAVY = rgb(0.059, 0.09, 0.165);
const INDIGO = rgb(0.31, 0.275, 0.9);
const TEXTO = rgb(0.1, 0.12, 0.18);
const GRIS = rgb(0.4, 0.44, 0.52);
const CAJA = rgb(0.955, 0.96, 0.975);
const BORDE = rgb(0.84, 0.86, 0.9);

/** QR en PNG con la librería `qrcode` (corrección de errores M). Se puede sustituir en tests. */
export async function qrPngPorDefecto(texto) {
  const { default: QRCode } = await import('qrcode');
  return QRCode.toBuffer(texto, { errorCorrectionLevel: 'M', margin: 1, width: 560, type: 'png' });
}

// Las fuentes estándar de PDF solo cubren WinAnsi: sustituimos lo que no puedan pintar (emojis, etc.).
const limpiador = (font) => {
  const permitidos = new Set(font.getCharacterSet());
  return (s) => {
    const original = String(s ?? '').replace(/\s+/g, ' ');
    const limpio = [...original]
      .map((ch) => {
        if (permitidos.has(ch.codePointAt(0))) return ch;
        const base = ch.normalize('NFD')[0];
        return base && permitidos.has(base.codePointAt(0)) ? base : ''; // emojis y alfabetos no latinos se omiten
      })
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    return limpio || (original.trim() ? '?' : '');
  };
};

function envolver(texto, font, size, ancho) {
  const palabras = String(texto).split(' ');
  const lineas = [];
  let actual = '';
  for (const p of palabras) {
    let prueba = actual ? `${actual} ${p}` : p;
    if (font.widthOfTextAtSize(prueba, size) <= ancho) {
      actual = prueba;
      continue;
    }
    if (actual) lineas.push(actual);
    actual = p;
    while (font.widthOfTextAtSize(actual, size) > ancho && actual.length > 1) {
      let corte = actual.length - 1;
      while (corte > 1 && font.widthOfTextAtSize(actual.slice(0, corte), size) > ancho) corte--;
      lineas.push(actual.slice(0, corte));
      actual = actual.slice(corte);
    }
  }
  if (actual) lineas.push(actual);
  return lineas;
}

const formatoImporte = (n, moneda) => {
  try {
    return new Intl.NumberFormat('es-ES', { style: 'currency', currency: moneda }).format(n).replace(/\s/g, ' ');
  } catch {
    return `${Number(n).toFixed(2)} ${moneda}`;
  }
};

/**
 * Genera UN PDF con una página por entrada.
 * entradas: [{ codigo, qrToken, numero, zona, titular, email, total, moneda }]
 */
export async function generarPdfEntradas({ entradas, evento, promotor, marca, publicUrl, fechaTexto, demo = false, qrPng = qrPngPorDefecto }) {
  const pdf = await PDFDocument.create();
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const negrita = await pdf.embedFont(StandardFonts.HelveticaBold);
  const L = limpiador(normal);
  const [W, H] = A4;
  const M = 40;
  const ancho = W - 2 * M;
  pdf.setTitle(L(`Entradas - ${evento.nombre}`));
  pdf.setAuthor(L(marca));
  pdf.setProducer(L(marca));
  pdf.setCreationDate(new Date());

  for (const e of entradas) {
    const page = pdf.addPage(A4);
    const y = (arriba) => H - arriba;
    const texto = (t, x, arriba, { size = 11, font = normal, color = TEXTO, maxW } = {}) => {
      const lineas = maxW ? envolver(L(t), font, size, maxW) : [L(t)];
      lineas.forEach((l, i) => page.drawText(l, { x, y: y(arriba + i * (size + 3)), size, font, color }));
      return lineas.length * (size + 3);
    };

    // Cabecera
    page.drawRectangle({ x: 0, y: y(130), width: W, height: 130, color: NAVY });
    page.drawRectangle({ x: 0, y: y(134), width: W, height: 4, color: INDIGO });
    texto(marca, M, 62, { size: 26, font: negrita, color: rgb(1, 1, 1) });
    texto(promotor?.nombreEmpresa ? `Organiza: ${promotor.nombreEmpresa}` : 'Entrada digital', M, 86, { size: 11, color: rgb(0.8, 0.83, 0.9) });
    const cod = L(e.codigo);
    page.drawText(cod, { x: W - M - negrita.widthOfTextAtSize(cod, 13), y: y(62), size: 13, font: negrita, color: rgb(1, 1, 1) });
    const lbl = 'ENTRADA';
    page.drawText(lbl, { x: W - M - normal.widthOfTextAtSize(lbl, 9), y: y(80), size: 9, font: normal, color: rgb(0.8, 0.83, 0.9) });

    // Evento
    let cursor = 170;
    cursor += texto(evento.nombre, M, cursor, { size: 24, font: negrita, maxW: ancho }) + 6;
    cursor += texto(`${evento.lugar} - ${evento.ciudad}, ${evento.pais}`, M, cursor, { size: 12, maxW: ancho });
    if (evento.direccion) cursor += texto(evento.direccion, M, cursor, { size: 10, color: GRIS, maxW: ancho });
    cursor += 4;
    cursor += texto(fechaTexto, M, cursor, { size: 14, font: negrita, color: INDIGO, maxW: ancho });

    // Cajas de datos
    const top0 = cursor + 14;
    const colW = (ancho - 14) / 2;
    const caja = (x, arriba, alto, etiqueta, lineas, tam = 13) => {
      page.drawRectangle({ x, y: y(arriba + alto), width: colW, height: alto, color: CAJA, borderColor: BORDE, borderWidth: 0.8 });
      texto(etiqueta, x + 12, arriba + 20, { size: 8.5, color: GRIS });
      let c = arriba + 38;
      lineas.forEach((l, i) => {
        c += texto(l, x + 12, c, { size: i === 0 ? tam : 10, font: i === 0 ? negrita : normal, color: i === 0 ? TEXTO : GRIS, maxW: colW - 24 });
      });
    };
    caja(M, top0, 86, 'LOCALIDAD', [e.numero, e.zona]);
    caja(M + colW + 14, top0, 86, 'TITULAR', [e.titular, e.email], 12);
    caja(M, top0 + 98, 62, 'PRECIO TOTAL', [formatoImporte(e.total, e.moneda)], 15);
    caja(M + colW + 14, top0 + 98, 62, 'LICENCIA / PULEP', [evento.codigoPulep || '-'], 12);

    // Línea de corte
    const corte = top0 + 98 + 62 + 30;
    for (let x = M; x < W - M; x += 10) page.drawLine({ start: { x, y: y(corte) }, end: { x: x + 5, y: y(corte) }, thickness: 0.8, color: BORDE });
    texto('Presenta este código QR en la puerta', M, corte - 8, { size: 8.5, color: GRIS });

    // QR
    const tam = 200;
    const png = await pdf.embedPng(await qrPng(e.qrToken));
    const qy = corte + 24;
    page.drawRectangle({ x: M - 6, y: y(qy + tam + 6), width: tam + 12, height: tam + 12, color: rgb(1, 1, 1), borderColor: BORDE, borderWidth: 0.8 });
    page.drawImage(png, { x: M, y: y(qy + tam), width: tam, height: tam });
    const cw = negrita.widthOfTextAtSize(cod, 12);
    page.drawText(cod, { x: M + (tam - cw) / 2, y: y(qy + tam + 26), size: 12, font: negrita, color: TEXTO });

    // Instrucciones
    const ix = M + tam + 34;
    const iw = W - M - ix;
    let ic = qy + 6;
    ic += texto('Cómo entrar', ix, ic + 10, { size: 14, font: negrita }) + 8;
    for (const t of [
      'Muestra este QR en la pantalla del móvil o impreso, con buen brillo y sin recortes.',
      'Cada entrada se puede usar una sola vez: en cuanto se escanea queda invalidada.',
      'No compartas esta entrada ni su código. Quien llegue primero a la puerta, entra.',
      'Si el QR no se lee, el personal puede validar el código de arriba a mano.',
    ]) ic += texto(`- ${t}`, ix, ic + 10, { size: 10, color: GRIS, maxW: iw }) + 5;

    // Pie
    texto('Esta entrada es personal e intransferible salvo indicación expresa del organizador. Reventa no autorizada prohibida. El organizador puede exigir documento de identidad.', M, H - 56, { size: 7.5, color: GRIS, maxW: ancho });
    texto(`${marca} - ${publicUrl}`, M, H - 30, { size: 8, color: GRIS });

    if (demo) {
      page.drawText('PRUEBA', { x: 120, y: 260, size: 150, font: negrita, color: rgb(0.85, 0.1, 0.1), opacity: 0.1, rotate: degrees(35) });
      const aviso = 'PRUEBA - SIN VALOR';
      page.drawText(aviso, { x: W - M - negrita.widthOfTextAtSize(aviso, 10), y: y(104), size: 10, font: negrita, color: rgb(1, 0.6, 0.6) });
    }
  }
  return pdf.save();
}
