import 'dotenv/config';
import app from './server/app.js';

const PORT = process.env.PORT || 3000;
app.listen(PORT, '0.0.0.0', () => {
  console.log(`BioticketsEuropa activo en puerto ${PORT}`);
});
