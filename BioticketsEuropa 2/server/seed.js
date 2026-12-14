// Datos de demostración (solo para desarrollo). En producción la base de datos arranca vacía.
const fechaFutura = (ahora, dias, hora) => {
  const d = new Date(ahora + dias * 86_400_000);
  return `${d.toISOString().slice(0, 10)}T${hora}`;
};

export function sembarDemo(db, ahora = Date.now()) {
  const promotores = [
    {
      nombreEmpresa: 'Live Nation España / EuroEvents S.L.', nitNif: 'B-87654321', direccionLegal: 'Paseo de la Castellana 100, Madrid, España',
      representanteLegal: 'Carlos Mendoza', correo: 'contacto@euroevents.es', iban: 'ES9121000418450200051321', comisionPactadaPct: 5, retencionGarantiaPct: 10,
      contratoFirmado: true, colorPrimario: '#6366f1', subdominio: 'livenation.bioticketseuropa.com',
      logoUrl: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&w=120&q=80',
      permisos: { verReportes: true, emitirVentas: true, generarCortesias: true, editarMapas: true, accesoScanner: true },
    },
    {
      nombreEmpresa: 'Páramo & Ocesa Colombia S.A.S.', nitNif: '900.123.456-7', direccionLegal: 'Calle 93 # 11-19, Bogotá, Colombia',
      representanteLegal: 'Alejandro Gómez', correo: 'finanzas@paramocolombia.co', iban: 'COL-BANCOLOMBIA-031000982', comisionPactadaPct: 4.5, retencionGarantiaPct: 8,
      contratoFirmado: true, colorPrimario: '#10b981', subdominio: 'paramo.bioticketseuropa.com',
      logoUrl: 'https://images.unsplash.com/photo-1501386761578-eac5c94b800a?auto=format&fit=crop&w=120&q=80',
      permisos: { verReportes: true, emitirVentas: true, generarCortesias: false, editarMapas: false, accesoScanner: true },
    },
  ];
  const ids = promotores.map((p) => Number(db.run('INSERT INTO promotores (data) VALUES (?)', JSON.stringify(p)).lastInsertRowid));

  const eventos = [
    {
      nombre: 'Biotickets Tour 2026 — Live Nation', pais: 'España', ciudad: 'Madrid', lugar: 'Estadio Metropolitano',
      direccion: 'Av. de Luis Aragonés 4, 28022 Madrid', fecha: fechaFutura(ahora, 45, '21:00'), horaApertura: '18:30',
      descripcion: 'Gran concierto inaugural de la gira europea Biotickets. Alta fidelidad acústica y mapa de butacas interactivo.',
      imagenBanner: 'https://images.unsplash.com/photo-1540039155733-5bb30b53aa14?auto=format&fit=crop&w=1200&q=80',
      imagenTicket: 'https://images.unsplash.com/photo-1514525253161-7a46d19cd819?auto=format&fit=crop&w=400&q=80',
      responsable: 'Carlos Mendoza', codigoPulep: 'ESP-MAD-DEMO-01', ivaPct: 10, pulepPct: 0, moneda: 'EUR', estado: 'ACTIVO', aforoMaximo: 250,
    },
    {
      nombre: 'Estéreo Picnic VIP Gala', pais: 'Colombia', ciudad: 'Bogotá', lugar: 'Movistar Arena', direccion: 'Diagonal 61C # 26-36, Bogotá',
      fecha: fechaFutura(ahora, 100, '20:00'), horaApertura: '17:00', descripcion: 'Edición especial VIP con platea y zona general.',
      imagenBanner: 'https://images.unsplash.com/photo-1470225620780-dba8ba36b745?auto=format&fit=crop&w=1200&q=80',
      imagenTicket: 'https://images.unsplash.com/photo-1492684223066-81342ee5ff30?auto=format&fit=crop&w=400&q=80',
      responsable: 'Alejandro Gómez', codigoPulep: 'COL-PULEP-DEMO-02', ivaPct: 19, pulepPct: 10, moneda: 'COP', estado: 'ACTIVO', aforoMaximo: 180,
    },
  ];
  const mapas = [
    {
      imagenFondo: 'https://images.unsplash.com/photo-1501386761578-eac5c94b800a?auto=format&fit=crop&w=1200&q=80', imagenFondoOpacidad: 0.3,
      aforoGeneral: { total: 100, vendidas: 0, precioBase: 35, nombre: 'Pista General de Pie' },
      zonasDePie: [{ id: 'z-pista-1', nombre: 'Zona Front Stage (De Pie)', color: '#06b6d4', precioBase: 45, aforoMaximo: 200, vendidas: 0, x: 170, y: 65, ancho: 560, alto: 50 }],
      filas: [
        { id: 'f-A', nombre: 'Fila A (VIP Gold)', precioBase: 95, asientos: 10, color: '#eab308' },
        { id: 'f-B', nombre: 'Fila B (Platea Central)', precioBase: 75, asientos: 10, color: '#6366f1' },
        { id: 'f-C', nombre: 'Fila C (Preferente)', precioBase: 55, asientos: 12, color: '#38bdf8' },
      ],
      mesas: [
        { id: 'M1', nombre: 'Mesa Hexagonal #1', forma: 'HEXAGONAL', sillas: 6, disposicionSillas: 'ALREDEDOR', precioSillaBase: 65, x: 230, y: 340 },
        { id: 'M2', nombre: 'Mesa Redonda VIP #2', forma: 'REDONDA', sillas: 4, disposicionSillas: 'ALREDEDOR', precioSillaBase: 50, x: 450, y: 340 },
      ],
      palcos: [
        { id: 'P1', nombre: 'Palco Real Royal #1', capacidad: 8, precioPalcoBase: 600, modoVenta: 'INDIVIDUAL', precioSillaIndividual: 75, sillasAdicionales: 2, x: 100, y: 480, ancho: 280, alto: 130 },
        { id: 'P2', nombre: 'Palco Platinum #2', capacidad: 6, precioPalcoBase: 480, modoVenta: 'PAREJAS', precioSillaIndividual: 80, sillasAdicionales: 0, x: 520, y: 480, ancho: 280, alto: 130 },
      ],
    },
    {
      imagenFondo: '', imagenFondoOpacidad: 0.2,
      aforoGeneral: { total: 80, vendidas: 0, precioBase: 120000, nombre: 'General Campo' },
      zonasDePie: [],
      filas: [{ id: 'f-VIP1', nombre: 'Platea VIP A', precioBase: 350000, asientos: 8, color: '#eab308' }],
      mesas: [],
      palcos: [],
    },
  ];
  eventos.forEach((e, i) => {
    const id = Number(db.run('INSERT INTO eventos (promotor_id, data) VALUES (?, ?)', ids[i], JSON.stringify(e)).lastInsertRowid);
    db.run('INSERT INTO mapas (evento_id, data, actualizado) VALUES (?, ?, ?)', id, JSON.stringify(mapas[i]), new Date(ahora).toISOString());
  });
  return { promotores: ids.length, eventos: eventos.length };
}
