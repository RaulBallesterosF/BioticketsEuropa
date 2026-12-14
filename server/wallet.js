 import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'BioticketsEuropa_Secret_2026';

/**
 * Genera el payload estructurado de Apple Wallet (pass.json)
 * Listo para firmar con certificados Apple Pass Type ID (.p12)
 */
export function buildAppleWalletPassJson({ event, order, ticket }) {
  return {
    formatVersion: 1,
    passTypeIdentifier: process.env.APPLE_PASS_TYPE_ID || 'pass.com.biotickets.europa',
    serialNumber: ticket.ticket_code,
    teamIdentifier: process.env.APPLE_TEAM_ID || 'BIOTICKETS01',
    organizationName: 'Biotickets Europa',
    description: `${event.title} - ${ticket.seat_display}`,
    logoText: 'BIOTICKETS',
    foregroundColor: 'rgb(255, 255, 255)',
    backgroundColor: 'rgb(15, 23, 42)',
    labelColor: 'rgb(52, 211, 153)',
    eventTicket: {
      primaryFields: [
        { key: 'event', label: 'EVENTO', value: event.title }
      ],
      secondaryFields: [
        { key: 'venue', label: 'RECINTO', value: `${event.venue_name} (${event.city})` },
        { key: 'date', label: 'FECHA', value: event.event_date }
      ],
      auxiliaryFields: [
        { key: 'seat', label: 'LOCALIDAD / ASIENTO', value: ticket.seat_display },
        { key: 'attendee', label: 'ASISTENTE', value: ticket.attendee_name }
      ],
      backFields: [
        { key: 'order', label: 'PEDIDO', value: order.order_number },
        { key: 'doc', label: 'DOCUMENTO ID', value: ticket.attendee_doc_id },
        { key: 'price', label: 'IMPORTE TOTAL (IVA INCL.)', value: `${ticket.final_price} ${order.currency}` }
      ]
    },
    barcode: {
      message: ticket.qr_payload,
      format: 'PKBarcodeFormatQR',
      messageEncoding: 'iso-8859-1',
      altText: ticket.ticket_code
    }
  };
}

/**
 * Genera enlace JWT de Google Wallet Save-to-Phone
 */
export function buildGoogleWalletSaveUrl({ event, ticket }) {
  const issuerId = process.env.GOOGLE_WALLET_ISSUER_ID || '3388000000022222222';
  const claims = {
    iss: process.env.GOOGLE_WALLET_SERVICE_EMAIL || 'wallet@biotickets.iam.gserviceaccount.com',
    aud: 'google',
    typ: 'savetowallet',
    iat: Math.floor(Date.now() / 1000),
    payload: {
      eventTicketObjects: [
        {
          id: `${issuerId}.${ticket.ticket_code}`,
          classId: `${issuerId}.biotickets_event_${event.id}`,
          state: 'ACTIVE',
          ticketHolderName: ticket.attendee_name,
          ticketNumber: ticket.ticket_code,
          seatInfo: {
            seat: { defaultValue: { language: 'es', value: ticket.seat_display } }
          },
          barcode: {
            type: 'QR_CODE',
            value: ticket.qr_payload,
            alternateText: ticket.ticket_code
          }
        }
      ]
    }
  };

  const token = jwt.sign(claims, JWT_SECRET);
  return `https://pay.google.com/gp/v/save/${token}`;
}
