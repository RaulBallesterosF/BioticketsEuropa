// Crea o actualiza un usuario de staff desde la terminal:
//   npm run usuario -- correo@dominio.com SUPER_ADMIN|PROMOTOR|VALIDADOR "Nombre Apellido" [promotorId]
// La contraseña se pide por la variable USUARIO_PASSWORD (no queda en el historial del shell si la defines antes).
import { cargarConfig } from './config.js';
import { abrirDb } from './db.js';
import { hashPassword, passwordFuerte } from './auth.js';
import { emailValido } from './util.js';

const [email, rol, nombre, promotorId] = process.argv.slice(2);
const password = process.env.USUARIO_PASSWORD;
const ROLES = ['SUPER_ADMIN', 'PROMOTOR', 'VALIDADOR'];

if (!email || !emailValido(email) || !ROLES.includes(rol) || !nombre) {
  console.error('Uso: USUARIO_PASSWORD=... npm run usuario -- correo@dominio.com SUPER_ADMIN|PROMOTOR|VALIDADOR "Nombre" [promotorId]');
  process.exit(1);
}
if (!passwordFuerte(password)) {
  console.error('Define USUARIO_PASSWORD con al menos 10 caracteres, letras y números.');
  process.exit(1);
}
if (rol === 'PROMOTOR' && !promotorId) {
  console.error('Un usuario PROMOTOR necesita el id del promotor (último argumento).');
  process.exit(1);
}
const cfg = cargarConfig();
const db = await abrirDb(cfg.dbPath);
const existe = db.get('SELECT id FROM usuarios WHERE email = ?', email.toLowerCase());
if (existe) {
  db.run('UPDATE usuarios SET nombre = ?, rol = ?, promotor_id = ?, pass = ?, activo = 1 WHERE id = ?', nombre, rol, promotorId ? Number(promotorId) : null, hashPassword(password), existe.id);
  console.log(`Usuario actualizado: ${email} (${rol})`);
} else {
  db.run('INSERT INTO usuarios (email, nombre, rol, promotor_id, pass, creado) VALUES (?, ?, ?, ?, ?, ?)', email.toLowerCase(), nombre, rol, promotorId ? Number(promotorId) : null, hashPassword(password), new Date().toISOString());
  console.log(`Usuario creado: ${email} (${rol})`);
}
db.close();
