# Qué se ha cambiado (y qué se ha probado)

## Cómo sustituir el contenido de tu repositorio

En una copia local de tu repositorio (así también se eliminan los archivos antiguos que ya no existen, como `src/services/store.ts`):

```bash
git clone https://github.com/RaulBallesterosF/BioticketsEuropa.git && cd BioticketsEuropa
git rm -r -q src index.html package.json vite.config.ts server.js README.md
# copia aquí TODO el contenido de la carpeta BioticketsEuropa/ del ZIP (incluidos los archivos ocultos .gitignore y .env.example)
npm install
npm test
npm run build
git add -A && git commit -m "v6: backend real, reservas atómicas, QR firmado, PDF, email/WhatsApp" && git push
```

## Problemas encontrados en el prototipo → solución

| Problema | Ahora |
|---|---|
| **No había backend**: todo vivía en memoria del navegador; cada visitante tenía su «universo» y al recargar se perdía todo. | Servidor Node + SQLite (`server/`). Eventos, mapas, reservas, pedidos, tickets y envíos persisten. |
| **Doble venta posible** (el bloqueo era local, y todos los invitados compartían el mismo usuario). | Reserva atómica en servidor (`BEGIN IMMEDIATE` + clave primaria) y índice único en la tabla `tickets` como segunda barrera. Probado con 25 peticiones simultáneas por el mismo asiento: gana 1. |
| **Pago simulado** con tarjeta `4242…` rellenada y precios enviados por el cliente. | Stripe Checkout (sin datos de tarjeta en la web), importe calculado en servidor, entradas emitidas solo tras webhook firmado, idempotente y con comprobación del importe. |
| **Autenticación falsa** (cualquiera era SUPER_ADMIN; selector de rol en la barra; credenciales en código). | Login real (scrypt + sesión firmada en cookie HttpOnly), roles y permisos verificados en el servidor, límite de intentos. Eliminado el selector de rol y los accesos «de prueba». |
| **El PDF no tenía QR** y el PNG dibujaba un cuadro vacío. | PDF generado en servidor con el QR real, una página por entrada, con marca «PRUEBA» en modo demo. |
| **QR falsificable**: «HMAC» de 32 bits con la clave en el navegador; la validación aceptaba solo el ID o cualquier texto con `BT-`. | QR `BT1.<id>.<firma>` con HMAC-SHA256 (clave solo en servidor, 128 bits de firma, ID aleatorio de 128 bits). Validación atómica de uso único. |
| **«QR dinámico SafeTix»** inexistente (sufijo aleatorio sin verificación) y botón de Wallet que no hacía nada. | Eliminados. La entrada es un QR firmado de un solo uso, texto honesto. |
| **Email «enviado»** sin enviar nada; WhatsApp solo abría un enlace sin PDF. | Envío real por SMTP con PDF adjunto; WhatsApp Cloud API (si se configura) o enlace seguro al PDF. Cada envío queda registrado en `envios`. |
| **Escáner**: la cámara se encendía pero no decodificaba (y el vídeo ni se conectaba). | Lectura real con `BarcodeDetector`/`jsQR`, pausa de 2 s (antes 5 s) y validación contra el servidor. |
| **Mapa**: no dibujaba las filas de butacas (el evento 2 salía vacío); los asientos propios no se podían deseleccionar; las zonas de pie no controlaban el aforo; palcos por silla/pareja y sillas de mesa inalcanzables; mesas ignoraban los bloqueos; IDs de distintos eventos chocaban; sin pellizco ni rueda correcta; `user-scalable=no`; fuente inválida; borroso en pantallas retina. | Mapa reescrito (`SeatMapCanvas.tsx`): filas, palcos completos/por silla/por pareja, mesas con sillas, zonas y admisión general por aforo, estados «mío / otra persona / agotado», táctil (pellizco, arrastre), `Ctrl+rueda`, teclado y lector de pantalla, DPR, días de feria. Quitado `user-scalable=no`. |
| **Rutas rotas** (`base: './'`, `/ticket/ID` inexistente), `sw.js` ausente, sin `.gitignore`/`.env.example`. | `base: '/'`, enlaces de recuperación `/?orden=…&t=…`, `public/sw.js`, `.gitignore`, `.env.example`. |
| **Datos de demo caducados** (eventos de mayo y septiembre de 2026), notificaciones inventadas, «hash de certificación» aleatorio en el PDF de liquidación, guía de despliegue que describía una arquitectura inexistente. | Demo con fechas futuras (solo en desarrollo), bandeja de notificaciones vacía, PDF de liquidación sin hash inventado, guía real en `DEPLOY.md`. |
| **Recargo del 2,9 % por «comisión bancaria»** al cliente. | `RECARGO_PASARELA_PCT`, a 0 por defecto (en la UE el recargo por tarjeta de consumo está restringido; consúltalo con tu asesor). |
| Dependencias sobrantes (`@google/genai`, `dotenv`, `express`). | Eliminadas. Añadidas `pdf-lib`, `qrcode`, `nodemailer`, `jsqr` (y `better-sqlite3` opcional). |

## Qué se ha probado aquí

* **`npm test` — 23 tests pasan** (se ejecutaron varias veces): reglas de asientos, QR firmado (manipulaciones, firmas no canónicas), firma del webhook de Stripe, precios, contraseñas y sesiones, y la API completa contra un servidor real: reservas concurrentes, caducidad, conflictos mesa/sillas, límites, compra, emails con PDF, descargas con token, validación en puerta (incluida la carrera de 12 lecturas simultáneas), permisos por rol, Stripe (sesión, webhook, reintentos, importe manipulado, sesión caducada), WhatsApp, origen cruzado, límites de tamaño y de intentos.
* **Mapa de asientos en Chromium** con los datos de demo: selección, deselección, asientos vendidos/reservados, palcos por silla y pareja, sillas de mesa, zonas (añadir y quitar), teclado, zoom y aviso de conflicto.
* **Extremo a extremo en Chromium** contra el servidor real: elegir asientos → recargar (el carrito se restaura) → checkout → QR firmado → descarga del PDF → email enviado → «Mis entradas» → login de personal (también rechazo de contraseña mala) → validar en puerta → segunda lectura rechazada → cerrar sesión.
* El PDF se generó y se revisó visualmente.

## Qué NO se ha podido probar aquí (hazlo tú antes de vender)

El entorno de trabajo no tenía acceso a internet, así que **no se instalaron dependencias ni se ejecutó `vite build`**:

* El **build de Vite** y las librerías reales del frontend (`lucide-react`, `recharts`, `jspdf`, `qrcode.react`, `jsqr`). En las pruebas de navegador se compiló con esbuild y se sustituyeron esas librerías por piezas vacías. Si `npm run build` da algún error, es probable que sea de tipos/versiones y sea fácil de corregir.
* La librería **`qrcode`** (PNG del QR del PDF) y **`better-sqlite3`**: en las pruebas se usó un PNG de relleno y el SQLite integrado de Node (el servidor usa `better-sqlite3` si está instalado y, si no, `node:sqlite`).
* **Stripe real, SMTP real y WhatsApp Cloud API real**: el código está probado contra simulaciones de sus respuestas, no contra sus servidores.
* Lectura de QR con **cámara real en un móvil**.

## Limitaciones conocidas

* SQLite sirve para una sola instancia del servidor (suficiente para empezar; para varias instancias habría que pasar a PostgreSQL).
* No hay reembolsos/anulaciones desde la interfaz (se hacen en Stripe; para anular un ticket: `update tickets set estado='ANULADO'`).
* El texto de las condiciones de compra, privacidad y cookies **no está incluido**.
* Las plantillas de mapa del administrador siguen guardándose en el navegador del administrador (no en el servidor); los mapas de cada evento sí están en el servidor.
* Los tickets de ferias multidía se pueden escanear cualquier día (no se valida la fecha de la jornada).
