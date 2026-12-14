# BioticketsEuropa

Plataforma de venta de entradas para conciertos: **mapa de asientos interactivo**, reservas sin doble venta, pago con Stripe, **entradas en PDF con QR firmado** enviadas por email o WhatsApp, y control de acceso en puerta con lectura de QR.

> Versión 6.0 · Esta versión sustituye al prototipo anterior (que guardaba todo en la memoria del navegador). Mira [`CAMBIOS.md`](CAMBIOS.md) para saber qué se cambió y qué se ha probado, y [`DEPLOY.md`](DEPLOY.md) para publicarla.

## Cómo está montada

```
Navegador (React + Vite)  ──/api──▶  Servidor Node (server.js)  ──▶  SQLite (data/biotickets.db)
   plano de asientos                    reservas atómicas                  eventos, mapas, reservas,
   checkout, entradas, puerta           pagos (Stripe) · QR firmado         pedidos, tickets, envíos
                                        PDF · email (SMTP) · WhatsApp
```

* **El servidor manda.** Reservas, precios, pagos, emisión y validación de entradas ocurren en el servidor; el navegador solo muestra.
* Un solo proceso Node sirve la API (`/api/*`) y la web compilada (`dist/`). Sin Express ni más dependencias de servidor que `pdf-lib`, `qrcode` y `nodemailer`.
* Reglas de IDs y precios de cada asiento en un único archivo, [`shared/unidades.js`](shared/unidades.js), usado por el servidor y por el mapa.

## Requisitos

* **Node.js 22.5 o superior** (recomendado 22 LTS o 24).
* Para producción: un servidor donde puedas ejecutar Node (VPS, Render, Railway, Fly…). Ver [`DEPLOY.md`](DEPLOY.md).

## Arranque rápido (desarrollo)

```bash
npm install
cp .env.example .env        # en desarrollo puedes dejarlo casi vacío; ver abajo
npm run dev:api             # API en http://localhost:8787  (terminal 1)
npm run dev                 # web en http://localhost:3000  (terminal 2)
```

En desarrollo (`NODE_ENV` distinto de `production`):

* La base de datos se crea sola con **2 eventos de demostración** (con fechas futuras).
* El pago es **modo demo**: no se cobra nada y las entradas llevan marca de agua «PRUEBA».
* Los emails se guardan en `data/outbox/` (mensaje + PDF) en lugar de enviarse.
* Al primer arranque se crea el administrador `admin@biotickets.local` con una **contraseña temporal que se imprime en la consola** (o la que definas con `ADMIN_EMAIL` / `ADMIN_PASSWORD`).

Para probar la versión compilada, tal y como irá en producción: `npm run build && npm start` y abre http://localhost:8787.

## Cómo funciona

### Mapa de asientos
* Se dibujan filas de butacas, palcos (completos, por silla o por pareja), mesas (completas o por silla), zonas de pie y admisión general.
* Al elegir una localidad, el servidor la **reserva 10 minutos** (`HOLD_MINUTES`). Es atómico: si dos personas pulsan a la vez, solo una la consigue (`BEGIN IMMEDIATE` + clave primaria en SQLite). Las reservas caducan solas y se recuperan al recargar la página.
* Una mesa o un palco completo y sus sillas sueltas son excluyentes. Las zonas de pie y la admisión general se venden por aforo.
* Móvil: pellizco para zoom, arrastrar para moverse. Escritorio: `Ctrl + rueda` para zoom. Teclado: flechas, `Intro` para elegir, `Supr` para quitar.

### Compra y pago
* El importe (base + IVA + PULEP + gastos de gestión) lo calcula el servidor en céntimos enteros.
* Con `PAYMENTS_MODE=stripe` se redirige a **Stripe Checkout**; la web nunca ve datos de tarjeta. Las entradas se emiten **solo cuando llega el webhook firmado** `checkout.session.completed` (idempotente, y se comprueba que el importe cobrado coincide con la orden).
* Con `PAYMENTS_MODE=demo` se completa la compra sin cobrar (solo desarrollo).

### Entradas: QR, PDF, email y WhatsApp
* Cada entrada tiene un código legible `BT-XXXXXXXX` y un **QR firmado** `BT1.<id>.<firma>` (HMAC-SHA256 con `QR_SECRET`, solo en el servidor). Un QR falsificado o manipulado no pasa la verificación, y cada entrada se puede validar **una sola vez** (actualización atómica en la base de datos).
* El PDF (una página por entrada, con QR) se genera en el servidor y se adjunta al email de confirmación. También se puede descargar desde «Mis entradas» y reenviar por email o WhatsApp.
* **WhatsApp**: con credenciales de la *WhatsApp Cloud API* el servidor envía el PDF directamente (plantilla aprobada con documento adjunto). Sin credenciales, el botón abre WhatsApp con un enlace seguro al PDF para que lo envíe la propia persona.
* Los enlaces de los emails (`/?orden=…&t=…`) permiten recuperar las entradas desde cualquier dispositivo.

### Puerta
* «Control de acceso» (usuarios `VALIDADOR`, `PROMOTOR` con permiso, `SUPER_ADMIN`): lee el QR con la cámara (`BarcodeDetector` nativo o `jsQR`) o acepta el código escrito. Resultado: `VÁLIDO`, `USADO`, o `INVÁLIDO` (firma falsa, otro evento, anulada).

### Roles
| Rol | Puede |
|---|---|
| Público | Ver cartelera, elegir asientos, comprar, ver/descargar/reenviar sus entradas |
| `VALIDADOR` | Control de acceso (todos los eventos, o los de su promotor) |
| `PROMOTOR` | Sus eventos: reportes (`verReportes`), editar mapas (`editarMapas`), escáner (`accesoScanner`) |
| `SUPER_ADMIN` | Todo: eventos, promotores, mapas, reportes |

Los permisos se comprueban **en el servidor** en cada petición. Para crear más usuarios:

```bash
USUARIO_PASSWORD='ClaveSegura123' npm run usuario -- puerta@tudominio.com VALIDADOR "Puerta Norte"
USUARIO_PASSWORD='ClaveSegura123' npm run usuario -- ana@promotora.com PROMOTOR "Ana" 1   # 1 = id del promotor
```

## Tests

```bash
npm test      # 23 tests: reservas concurrentes, QR firmado, Stripe, precios, permisos, API completa
```

## Estructura

```
server.js            punto de entrada
server/              API: app.js (rutas), seats.js (reservas), ordenes.js (pedidos y tickets), qr.js,
                     pdf.js, mail.js, whatsapp.js, stripe.js, pricing.js, db.js, auth.js, config.js
shared/unidades.js   IDs y precios de asientos (servidor + navegador)
src/                 web React (App.tsx, components/, services/)
public/              favicon y service worker
test/                tests automáticos (node:test)
```

## Importante antes de vender de verdad

Lee la lista de comprobaciones de [`DEPLOY.md`](DEPLOY.md#lista-de-comprobación-antes-de-abrir-la-venta): páginas legales (condiciones, privacidad, cookies), prueba con Stripe en modo test, SMTP con SPF/DKIM/DMARC, copias de seguridad y revisión fiscal de IVA y gastos de gestión con tu asesor.
