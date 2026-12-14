# Publicar BioticketsEuropa en producción

## 0. Dónde alojarla (importante)

La aplicación necesita **un servidor que ejecute Node.js** (API + base de datos). Un hosting compartido de GoDaddy con cPanel normalmente **solo sirve PHP y archivos estáticos**, así que **no basta** (confirma en tu plan si incluye «Setup Node.js App»; si no, no vale). Opciones:

| Opción | Cuándo |
|---|---|
| **VPS** (GoDaddy VPS, Hetzner, DigitalOcean…) | La más flexible. Pasos abajo. |
| **Render / Railway / Fly.io** | Más sencillo: conectas el repositorio. Necesitas un **disco persistente** para `data/` (la base de datos SQLite). |
| Frontend en GoDaddy + API en otro sitio | Posible (`ALLOWED_ORIGINS` + `VITE_API_URL`), pero complica las cookies. Recomendado: **todo en el mismo dominio**. |

Con cualquiera, tu dominio (`tickets.tudominio.com`) se apunta con un registro DNS (A o CNAME) al servidor; en GoDaddy se hace desde «DNS».

## 1. Preparar los secretos

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"   # ejecútalo 2 veces
```

Copia `.env.example` a `.env` y rellena como mínimo: `PUBLIC_URL` (https), `SESSION_SECRET`, `QR_SECRET`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, Stripe y SMTP.
**Guarda `QR_SECRET` en un gestor de contraseñas**: si se pierde o cambia, los QR ya enviados dejan de validar.

## 2. VPS paso a paso (Ubuntu)

```bash
# Node 22 LTS
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs build-essential
# El código
git clone https://github.com/RaulBallesterosF/BioticketsEuropa.git && cd BioticketsEuropa
cp .env.example .env && nano .env
npm ci || npm install
npm run build
npm test            # opcional pero recomendable
```

Servicio con systemd (`/etc/systemd/system/biotickets.service`):

```ini
[Unit]
Description=BioticketsEuropa
After=network.target

[Service]
WorkingDirectory=/home/deploy/BioticketsEuropa
ExecStart=/usr/bin/node server.js
Restart=always
User=deploy
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now biotickets && journalctl -u biotickets -f
```

Nginx como proxy con HTTPS (`sudo apt install nginx certbot python3-certbot-nginx`, luego `sudo certbot --nginx -d tickets.tudominio.com`):

```nginx
server {
  server_name tickets.tudominio.com;
  client_max_body_size 8m;
  location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

Con el proxy delante deja `TRUST_PROXY=true`. **No cambies `Host`** en el proxy: el servidor lo usa para validar el origen de las peticiones.

Para actualizar: `git pull && npm ci && npm run build && sudo systemctl restart biotickets`.

## 3. Stripe

1. Prueba primero con claves **de test** (`sk_test_…`) y la tarjeta `4242 4242 4242 4242`.
2. Stripe → Developers → Webhooks → *Add endpoint*: `https://tickets.tudominio.com/api/stripe/webhook`, eventos `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded` y `checkout.session.async_payment_failed`. Copia el *signing secret* (`whsec_…`) en `STRIPE_WEBHOOK_SECRET`.
3. Haz una compra de prueba completa y comprueba que llega el email con el PDF.
4. Cambia a claves `sk_live_…` y un webhook nuevo en modo live.

Si un cliente paga pero otra persona se quedó con su asiento (casi imposible: las reservas se alargan mientras se paga), la orden queda en estado `CONFLICTO` y **hay que reembolsarla desde Stripe**. Para listarlas:

```bash
sqlite3 data/biotickets.db "select id,email,total_minor,error from ordenes where estado='CONFLICTO';"
```

## 4. Email (SMTP)

Rellena `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` y `MAIL_FROM`. Si usas el correo de tu dominio en GoDaddy, el servidor suele ser `smtpout.secureserver.net` (puerto 465 con `SMTP_SECURE=true`, o 587); verifícalo en tu panel. Alternativas muy usadas: Brevo, Amazon SES, Resend (SMTP).
Para que no caigan en spam configura **SPF, DKIM y DMARC** del dominio remitente.

## 5. WhatsApp (opcional)

El envío automático usa la **WhatsApp Cloud API** de Meta:

1. Cuenta de Meta Business verificada, número de WhatsApp Business y token permanente → `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`.
2. Crea y aprueba una **plantilla** con cabecera tipo *Documento* y una variable en el cuerpo `{{1}}` (se rellena con el nombre del evento) → `WHATSAPP_TEMPLATE`. Sin plantilla solo se pueden enviar mensajes a quien te haya escrito en las últimas 24 h.
3. El PDF lo descarga Meta desde `PUBLIC_URL`, que debe ser accesible públicamente por https.
4. El cliente debe haber **aceptado recibirlo** (la casilla del checkout) o pedirlo desde «Mis entradas».

Sin esta configuración todo sigue funcionando: el botón de WhatsApp abre la app con un enlace al PDF.

## 6. Copias de seguridad y operación

* Todo el estado está en `data/biotickets.db`. Copia de seguridad en caliente: `sqlite3 data/biotickets.db ".backup 'copia-$(date +%F).db'"` (programa un `cron` diario y guarda las copias fuera del servidor).
* Los archivos `data/outbox/` solo existen en desarrollo.
* Logs: `journalctl -u biotickets`. `GET /api/health` responde `{ "ok": true }` para monitorización.
* Para crear usuarios de puerta o promotores: `npm run usuario` (ver README).

## Lista de comprobación antes de abrir la venta

- [ ] `NODE_ENV=production`; el servidor arranca sin avisos de configuración.
- [ ] HTTPS activo y `PUBLIC_URL` correcto.
- [ ] Compra de extremo a extremo con Stripe **en modo test**: reserva → pago → email con PDF → escaneo del QR en puerta → segundo escaneo rechazado.
- [ ] Probado desde un móvil real (zoom del plano, checkout, lectura del QR con la cámara; la cámara exige HTTPS).
- [ ] Email llega a la bandeja de entrada (no a spam) en Gmail y Outlook.
- [ ] Contraseña del administrador cambiada/fuerte; crear usuarios de puerta aparte.
- [ ] **Páginas legales publicadas** (condiciones de compra, derecho de desistimiento si aplica, privacidad/RGPD, cookies) y enlazadas desde el checkout. El checkout ya exige aceptarlas, pero el texto debe redactarlo tu asesor.
- [ ] Revisado con tu gestor: IVA/impuesto de espectáculos aplicado, tratamiento de los gastos de gestión y la factura/justificante que debas emitir. El recargo de pasarela al cliente (`RECARGO_PASARELA_PCT`) viene a 0 a propósito.
- [ ] Copias de seguridad automáticas y probada una restauración.
- [ ] `QR_SECRET` guardado fuera del servidor.
