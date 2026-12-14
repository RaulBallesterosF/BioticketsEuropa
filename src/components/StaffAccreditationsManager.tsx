import React, { useState, useEffect } from 'react';
import {
  UserPlus, Printer, ShieldAlert, CheckCircle2, Camera, Upload,
  Download, Palette, FileSpreadsheet, PackageCheck, Layers
} from 'lucide-react';
import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import { EventRecord } from '../types';

interface StaffAccreditationsManagerProps {
  token: string;
  events: EventRecord[];
}

const ZONE_OPTIONS = [
  { id: 'ACCESO_GENERAL', label: 'Acceso General' },
  { id: 'PUERTA_VIP', label: 'Puerta VIP / Palcos' },
  { id: 'CAMERINOS', label: 'Camerinos / Backstage' },
  { id: 'ESCENARIO', label: 'Escenario / Producción' },
  { id: 'BARRA_CATERING', label: 'Barras y Catering' },
  { id: 'ALL_ACCESS', label: 'ALL ACCESS (Todas las Áreas)' }
];

const PRINT_PROFILES = [
  { id: 'BADGE_100x150', label: 'Escarapela Vertical (100 × 150 mm)', widthMm: 100, heightMm: 150, format: 'LANYARD' },
  { id: 'BADGE_90x120', label: 'Escarapela Compacta (90 × 120 mm)', widthMm: 90, heightMm: 120, format: 'LANYARD' },
  { id: 'PVC_86x54', label: 'Tarjeta PVC Horizontal (86 × 54 mm)', widthMm: 86, heightMm: 54, format: 'LANYARD' },
  { id: 'TYVEK_250x20', label: 'Manilla / Pulsera Térmica Tyvek (250 × 20 mm)', widthMm: 250, heightMm: 20, format: 'WRISTBAND' }
];

export const StaffAccreditationsManager: React.FC<StaffAccreditationsManagerProps> = ({ token, events }) => {
  const [selectedEventId, setSelectedEventId] = useState<string>(events[0]?.id || '');
  const [activeSubTab, setActiveSubTab] = useState<'LIST' | 'DESIGNER' | 'CSV'>('LIST');
  const [list, setList] = useState<any[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Alta individual
  const [fullName, setFullName] = useState('');
  const [docId, setDocId] = useState('');
  const [company, setCompany] = useState('');
  const [staffRole, setStaffRole] = useState('Músico / Artista');
  const [category, setCategory] = useState('ARTISTA');
  const [credentialFormat, setCredentialFormat] = useState<'LANYARD' | 'WRISTBAND'>('LANYARD');
  const [photoUrl, setPhotoUrl] = useState('');
  const [allowedZones, setAllowedZones] = useState<string[]>(['ACCESO_GENERAL']);
  const [reentryAllowed, setReentryAllowed] = useState(true);

  // Diseñador Visual y Perfil de Impresión
  const [printProfileId, setPrintProfileId] = useState('BADGE_100x150');
  const [headerTitle, setHeaderTitle] = useState('ACREDITACIÓN OFICIAL');
  const [bgColor, setBgColor] = useState('#0F172A');
  const [accentColor, setAccentColor] = useState('#10B981');
  const [textColor, setTextColor] = useState('#FFFFFF');
  const [logoUrl, setLogoUrl] = useState('');
  const [showZonesOnBadge, setShowZonesOnBadge] = useState(true);

  // Importador CSV
  const [csvPreviewRows, setCsvPreviewRows] = useState<any[]>([]);
  const [csvReport, setCsvReport] = useState<any | null>(null);
  const [importingCsv, setImportingCsv] = useState(false);

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`
  };

  const activeEvent = events.find((e) => e.id === selectedEventId);
  const activeProfile = PRINT_PROFILES.find((p) => p.id === printProfileId) || PRINT_PROFILES[0];

  const loadAccreditations = async () => {
    if (!selectedEventId) return;
    const res = await fetch(`/api/admin/events/${selectedEventId}/accreditations`, { headers: authHeaders });
    if (res.ok) {
      const data = await res.json();
      setList(data);
    }
  };

  useEffect(() => {
    loadAccreditations();
    setSelectedIds([]);
  }, [selectedEventId]);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>, target: 'PERSON' | 'LOGO') => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (target === 'PERSON') setPhotoUrl(reader.result as string);
      else setLogoUrl(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const toggleZone = (zId: string) => {
    setAllowedZones((prev) => (prev.includes(zId) ? prev.filter((z) => z !== zId) : [...prev, zId]));
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEventId) return;

    const designPayload = {
      printProfileId,
      headerTitle,
      bgColor,
      accentColor,
      textColor,
      logoUrl,
      showZonesOnBadge
    };

    const res = await fetch(`/api/admin/events/${selectedEventId}/accreditations`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        full_name: fullName,
        doc_id: docId,
        company,
        staff_role: staffRole,
        category,
        photo_url: photoUrl,
        credential_format: credentialFormat,
        allowed_zones: allowedZones,
        reentry_allowed: reentryAllowed,
        badge_design_json: designPayload
      })
    });

    if (res.ok) {
      setFullName('');
      setDocId('');
      setPhotoUrl('');
      loadAccreditations();
    }
  };

  const updateLifecycleStatus = async (id: string, status: 'PRINTED' | 'DELIVERED' | 'REVOKED') => {
    await fetch(`/api/admin/accreditations/${id}/status`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ status })
    });
    loadAccreditations();
  };

  // Generación de PDF calibrado en milímetros (sin fondo oscuro del panel admin)
  const generatePrintPdf = async (itemsToPrint: any[], autoPrintDialog = false) => {
    if (itemsToPrint.length === 0) return;
    const isLandscape = activeProfile.widthMm > activeProfile.heightMm;

    const doc = new jsPDF({
      orientation: isLandscape ? 'landscape' : 'portrait',
      unit: 'mm',
      format: [activeProfile.widthMm, activeProfile.heightMm]
    });

    for (let i = 0; i < itemsToPrint.length; i++) {
      if (i > 0) doc.addPage([activeProfile.widthMm, activeProfile.heightMm], isLandscape ? 'landscape' : 'portrait');
      const item = itemsToPrint[i];
      const qrData = await QRCode.toDataURL(item.qr_payload, { width: 260, margin: 1 });
      const zones = JSON.parse(item.allowed_zones_json || '[]').join(' · ');

      if (activeProfile.id === 'TYVEK_250x20') {
        // Diseño horizontal para manilla / pulsera Tyvek (250 x 20 mm)
        doc.setFillColor(bgColor);
        doc.rect(0, 0, 250, 20, 'F');
        doc.setFillColor(accentColor);
        doc.rect(35, 0, 145, 20, 'F');

        doc.setTextColor('#0F172A');
        doc.setFontSize(9);
        doc.setFont('helvetica', 'bold');
        doc.text(`${headerTitle} · ${item.category || 'STAFF'}`, 40, 7);
        doc.setFontSize(10);
        doc.text(`${item.full_name} (${item.company})`, 40, 13);
        doc.setFontSize(7);
        doc.text(`${item.badge_code} · ${zones}`, 40, 17.5);

        doc.addImage(qrData, 'PNG', 184, 1.5, 17, 17);
      } else {
        // Diseño Escarapela / Tarjeta PVC
        const w = activeProfile.widthMm;
        const h = activeProfile.heightMm;

        doc.setFillColor(bgColor);
        doc.rect(0, 0, w, h, 'F');

        // Banda superior de categoría
        doc.setFillColor(accentColor);
        doc.rect(0, 0, w, h * 0.16, 'F');
        doc.setTextColor('#0F172A');
        doc.setFontSize(w < 90 ? 8 : 10);
        doc.setFont('helvetica', 'bold');
        doc.text(headerTitle.toUpperCase(), w / 2, h * 0.08, { align: 'center' });
        doc.setFontSize(w < 90 ? 7 : 8);
        doc.text(String(activeEvent?.title || '').slice(0, 34), w / 2, h * 0.135, { align: 'center' });

        if (isLandscape) {
          // Tarjeta PVC Horizontal (86 x 54 mm)
          doc.setTextColor(textColor);
          doc.setFontSize(11);
          doc.setFont('helvetica', 'bold');
          doc.text(item.full_name.slice(0, 26), 6, 20);
          doc.setFontSize(8);
          doc.setFont('helvetica', 'normal');
          doc.text(`${item.staff_role} · ${item.company}`, 6, 26);
          doc.setFontSize(7);
          doc.text(`ID: ${item.doc_id} · ${item.badge_code}`, 6, 32);
          if (showZonesOnBadge) {
            doc.text(zones.slice(0, 38), 6, 46);
          }
          doc.addImage(qrData, 'PNG', w - 27, 14, 22, 22);
        } else {
          // Escarapela Vertical (100x150 o 90x120 mm)
          let cursorY = h * 0.24;
          if (item.photo_url && item.photo_url.startsWith('data:image')) {
            const photoSize = w * 0.34;
            doc.addImage(item.photo_url, 'JPEG', (w - photoSize) / 2, cursorY, photoSize, photoSize);
            cursorY += photoSize + 6;
          } else {
            cursorY += 6;
          }

          doc.setTextColor(textColor);
          doc.setFontSize(13);
          doc.setFont('helvetica', 'bold');
          doc.text(item.full_name.slice(0, 26), w / 2, cursorY, { align: 'center' });

          doc.setFontSize(9);
          doc.setFont('helvetica', 'normal');
          doc.text(`${item.staff_role} · ${item.company}`, w / 2, cursorY + 6, { align: 'center' });

          doc.setFontSize(8);
          doc.text(`Doc: ${item.doc_id} · Cód: ${item.badge_code}`, w / 2, cursorY + 11.5, { align: 'center' });

          const qrSize = w * 0.32;
          doc.addImage(qrData, 'PNG', (w - qrSize) / 2, h - qrSize - 16, qrSize, qrSize);

          if (showZonesOnBadge) {
            doc.setFillColor(accentColor);
            doc.rect(0, h - 10, w, 10, 'F');
            doc.setTextColor('#0F172A');
            doc.setFontSize(7.5);
            doc.setFont('helvetica', 'bold');
            doc.text(zones.slice(0, 44), w / 2, h - 3.8, { align: 'center' });
          }
        }
      }

      await updateLifecycleStatus(item.id, 'PRINTED');
    }

    if (autoPrintDialog) {
      doc.autoPrint();
      window.open(doc.output('bloburl'), '_blank');
    } else {
      doc.save(`Acreditaciones_${activeProfile.id}_${itemsToPrint.length}.pdf`);
    }
  };

  // Descargar plantilla CSV
  const downloadCsvTemplate = () => {
    const csvContent = [
      'Nombre,Documento,Empresa,Cargo,Categoria,Formato,Zonas',
      'Carlos Mendoza,12345678A,Sonido Europa SL,Técnico de Escenario,PRODUCCION,LANYARD,ESCENARIO;CAMERINOS',
      'Laura Pérez,87654321B,Prensa Cultural,Fotógrafa Oficial,PRENSA,LANYARD,PUERTA_VIP;ACCESO_GENERAL',
      'Andrés Gómez,11223344C,Seguridad Integral,Coordinador Puerta,SEGURIDAD,WRISTBAND,ALL_ACCESS'
    ].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'plantilla_acreditaciones_biotickets.csv';
    a.click();
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvReport(null);

    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || '');
      const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
      if (lines.length < 2) return;

      const parsed = lines.slice(1).map((line) => {
        const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
        return {
          full_name: cols[0] || '',
          doc_id: cols[1] || '',
          company: cols[2] || '',
          staff_role: cols[3] || '',
          category: cols[4] || 'STAFF',
          credential_format: cols[5] || 'LANYARD',
          allowed_zones: cols[6] || 'ACCESO_GENERAL'
        };
      });
      setCsvPreviewRows(parsed);
    };
    reader.readAsText(file);
  };

  const handleExecuteCsvImport = async () => {
    if (!selectedEventId || csvPreviewRows.length === 0) return;
    setImportingCsv(true);
    try {
      const res = await fetch(`/api/admin/events/${selectedEventId}/accreditations/import-csv`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          rows: csvPreviewRows,
          defaultFormat: activeProfile.format,
          badgeDesign: { printProfileId, headerTitle, bgColor, accentColor, textColor, logoUrl, showZonesOnBadge }
        })
      });
      const data = await res.json();
      if (res.ok) {
        setCsvReport(data);
        setCsvPreviewRows([]);
        loadAccreditations();
      }
    } finally {
      setImportingCsv(false);
    }
  };

  const toggleSelectRow = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="space-y-6">
      {/* Barra superior de selección de evento, perfil de impresora y sub-módulos */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <h2 className="font-bold text-base">Acreditaciones y Producción de Credenciales</h2>
            <p className="text-xs text-slate-400">Diseñador visual, importación masiva CSV, impresión PDF en mm y trazabilidad</p>
          </div>
          <select
            value={selectedEventId}
            onChange={(e) => setSelectedEventId(e.target.value)}
            className="bg-slate-950 border border-slate-700 rounded-xl px-3.5 py-2 text-xs text-white font-semibold"
          >
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>{ev.title}</option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          <button
            type="button"
            onClick={() => setActiveSubTab('LIST')}
            className={`px-3.5 py-2 rounded-xl font-bold flex items-center gap-1.5 ${
              activeSubTab === 'LIST' ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'
            }`}
          >
            <Layers className="w-4 h-4" /> Personas y Lotes ({list.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('DESIGNER')}
            className={`px-3.5 py-2 rounded-xl font-bold flex items-center gap-1.5 ${
              activeSubTab === 'DESIGNER' ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-300'
            }`}
          >
            <Palette className="w-4 h-4" /> Diseñador Escarapela / Manilla
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('CSV')}
            className={`px-3.5 py-2 rounded-xl font-bold flex items-center gap-1.5 ${
              activeSubTab === 'CSV' ? 'bg-amber-600 text-white' : 'bg-slate-800 text-slate-300'
            }`}
          >
            <FileSpreadsheet className="w-4 h-4" /> Importación Masiva CSV
          </button>
        </div>
      </div>

      {/* SUB-TAB 1: DISEÑADOR VISUAL Y PERFILES DE IMPRESIÓN */}
      {activeSubTab === 'DESIGNER' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4 text-xs">
            <h3 className="font-bold text-sm text-indigo-400">1. Configuración Física, Tamaños y Colores</h3>

            <div>
              <label className="text-slate-400 block mb-1">Perfil de Impresora y Dimensiones Físicas (mm):</label>
              <select
                value={printProfileId}
                onChange={(e) => {
                  setPrintProfileId(e.target.value);
                  const prof = PRINT_PROFILES.find((p) => p.id === e.target.value);
                  if (prof) setCredentialFormat(prof.format as 'LANYARD' | 'WRISTBAND');
                }}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2.5 text-white font-semibold"
              >
                {PRINT_PROFILES.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-slate-400 block mb-1">Título Superior de la Credencial:</label>
              <input
                type="text"
                value={headerTitle}
                onChange={(e) => setHeaderTitle(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="text-slate-400 block mb-1">Color Fondo</label>
                <input type="color" value={bgColor} onChange={(e) => setBgColor(e.target.value)} className="w-full h-9 rounded cursor-pointer bg-transparent" />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Color Banda</label>
                <input type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} className="w-full h-9 rounded cursor-pointer bg-transparent" />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Color Texto</label>
                <input type="color" value={textColor} onChange={(e) => setTextColor(e.target.value)} className="w-full h-9 rounded cursor-pointer bg-transparent" />
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                <input type="checkbox" checked={showZonesOnBadge} onChange={(e) => setShowZonesOnBadge(e.target.checked)} />
                Mostrar zonas autorizadas en la banda inferior
              </label>

              <label className="bg-slate-800 hover:bg-slate-700 px-3 py-2 rounded-xl cursor-pointer flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 text-emerald-400" />
                <span>{logoUrl ? 'Logo cargado' : 'Subir Logo Evento'}</span>
                <input type="file" accept="image/*" onChange={(e) => handlePhotoUpload(e, 'LOGO')} className="hidden" />
              </label>
            </div>
          </div>

          {/* Vista previa en tiempo real */}
          <div className="lg:col-span-6 bg-slate-900 border border-slate-800 rounded-2xl p-6 flex flex-col items-center justify-center space-y-4">
            <span className="text-xs text-slate-400 uppercase font-bold tracking-wider">
              Vista Previa en Tiempo Real ({activeProfile.widthMm} × {activeProfile.heightMm} mm)
            </span>

            {activeProfile.id === 'TYVEK_250x20' ? (
              <div
                style={{ backgroundColor: bgColor }}
                className="w-full max-w-xl h-16 rounded-xl border border-slate-700 flex items-center justify-between px-4 overflow-hidden shadow-xl"
              >
                <div style={{ backgroundColor: accentColor }} className="px-4 py-2 rounded-lg text-slate-950 font-black text-xs">
                  {headerTitle} · {category}
                </div>
                <div style={{ color: textColor }} className="text-xs font-bold">
                  {fullName || 'Nombre del Acreditado'} · {company || 'Empresa'}
                </div>
                <div className="w-10 h-10 bg-white rounded flex items-center justify-center text-[9px] text-slate-900 font-mono font-bold">
                  QR
                </div>
              </div>
            ) : (
              <div
                style={{ backgroundColor: bgColor, color: textColor }}
                className={`${
                  activeProfile.widthMm > activeProfile.heightMm ? 'w-80 h-52' : 'w-64 h-96'
                } rounded-2xl border-2 border-slate-700 shadow-2xl overflow-hidden flex flex-col justify-between`}
              >
                <div style={{ backgroundColor: accentColor }} className="py-2.5 px-3 text-center text-slate-950">
                  <p className="font-black text-xs tracking-wider">{headerTitle}</p>
                  <p className="text-[10px] font-bold truncate">{activeEvent?.title || 'Evento Biotickets'}</p>
                </div>

                <div className="p-4 text-center space-y-2 my-auto">
                  {logoUrl && <img src={logoUrl} alt="Logo" className="h-7 mx-auto object-contain" />}
                  <div className="w-16 h-16 rounded-xl bg-slate-800/80 border border-slate-600 mx-auto flex items-center justify-center overflow-hidden">
                    {photoUrl ? (
                      <img src={photoUrl} alt="Foto" className="w-full h-full object-cover" />
                    ) : (
                      <span className="text-[10px] text-slate-400">FOTO</span>
                    )}
                  </div>
                  <div>
                    <p className="font-extrabold text-sm leading-tight">{fullName || 'Nombre y Apellidos'}</p>
                    <p className="text-[11px] opacity-80">{staffRole} · {company || 'Empresa'}</p>
                  </div>
                  <div className="w-16 h-16 bg-white rounded-lg mx-auto flex items-center justify-center text-slate-900 font-mono text-xs font-bold">
                    QR
                  </div>
                </div>

                {showZonesOnBadge && (
                  <div style={{ backgroundColor: accentColor }} className="py-1.5 px-2 text-center text-[10px] font-black text-slate-950 truncate">
                    {allowedZones.join(' · ')}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 2: IMPORTACIÓN MASIVA CSV */}
      {activeSubTab === 'CSV' && (
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="font-bold text-sm text-amber-400">Importación Masiva de Personal, Artistas y Proveedores (CSV)</h3>
              <p className="text-slate-400 mt-0.5">
                Columnas esperadas: <code>Nombre,Documento,Empresa,Cargo,Categoria,Formato,Zonas</code>
              </p>
            </div>
            <button
              type="button"
              onClick={downloadCsvTemplate}
              className="bg-slate-800 hover:bg-slate-700 text-white font-bold px-4 py-2.5 rounded-xl flex items-center gap-2"
            >
              <Download className="w-4 h-4 text-emerald-400" /> Descargar Plantilla CSV
            </button>
          </div>

          <label className="border-2 border-dashed border-slate-700 hover:border-amber-500 rounded-2xl p-8 flex flex-col items-center justify-center gap-2 cursor-pointer transition">
            <Upload className="w-8 h-8 text-amber-400" />
            <span className="font-bold text-sm">Haz clic para seleccionar tu archivo .CSV</span>
            <span className="text-slate-400">Se detectarán automáticamente duplicados por documento</span>
            <input type="file" accept=".csv,text/csv" onChange={handleCsvFileUpload} className="hidden" />
          </label>

          {csvPreviewRows.length > 0 && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="font-bold text-emerald-400">{csvPreviewRows.length} registros listos para importar</span>
                <button
                  type="button"
                  disabled={importingCsv}
                  onClick={handleExecuteCsvImport}
                  className="bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold px-5 py-2.5 rounded-xl"
                >
                  {importingCsv ? 'Generando QRs...' : `Generar ${csvPreviewRows.length} Acreditaciones Ahora`}
                </button>
              </div>
              <div className="max-h-60 overflow-y-auto border border-slate-800 rounded-xl">
                <table className="w-full text-left">
                  <thead className="bg-slate-950 text-slate-400">
                    <tr>
                      <th className="p-2.5">Nombre</th>
                      <th className="p-2.5">Documento</th>
                      <th className="p-2.5">Empresa</th>
                      <th className="p-2.5">Cargo</th>
                      <th className="p-2.5">Formato</th>
                      <th className="p-2.5">Zonas</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {csvPreviewRows.map((r, i) => (
                      <tr key={i}>
                        <td className="p-2.5 font-semibold">{r.full_name}</td>
                        <td className="p-2.5 font-mono">{r.doc_id}</td>
                        <td className="p-2.5">{r.company}</td>
                        <td className="p-2.5">{r.staff_role}</td>
                        <td className="p-2.5">{r.credential_format}</td>
                        <td className="p-2.5">{r.allowed_zones}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {csvReport && (
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2">
              <p className="font-bold text-emerald-400">
                Resultado de Importación: {csvReport.created} creadas · {csvReport.failed} rechazadas
              </p>
              {csvReport.errors?.map((err: any, idx: number) => (
                <p key={idx} className="text-rose-400 text-[11px]">Fila {err.row}: {err.reason}</p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: ALTA INDIVIDUAL, CENTRO DE IMPRESIÓN PDF Y TRAZABILIDAD */}
      {activeSubTab === 'LIST' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleCreate} className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-3.5 text-xs">
            <h3 className="font-bold text-sm text-emerald-400 flex items-center gap-2">
              <UserPlus className="w-4 h-4" /> Alta Individual Rápida
            </h3>

            <input
              type="text"
              required
              placeholder="Nombre y Apellidos *"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
            />
            <input
              type="text"
              required
              placeholder="DNI / NIE / Pasaporte *"
              value={docId}
              onChange={(e) => setDocId(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
            />
            <input
              type="text"
              required
              placeholder="Empresa / Banda / Colectivo *"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
              >
                <option value="ARTISTA">Artista / Banda</option>
                <option value="PRODUCCION">Producción</option>
                <option value="PRENSA">Prensa / VIP</option>
                <option value="SEGURIDAD">Seguridad</option>
                <option value="PROVEEDOR">Proveedor / Barra</option>
              </select>
              <input
                type="text"
                placeholder="Cargo"
                value={staffRole}
                onChange={(e) => setStaffRole(e.target.value)}
                className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setCredentialFormat('LANYARD')}
                className={`py-2 rounded-xl border font-semibold ${
                  credentialFormat === 'LANYARD' ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-950 border-slate-700 text-slate-400'
                }`}
              >
                Escarapela
              </button>
              <button
                type="button"
                onClick={() => setCredentialFormat('WRISTBAND')}
                className={`py-2 rounded-xl border font-semibold ${
                  credentialFormat === 'WRISTBAND' ? 'bg-indigo-600 border-indigo-500 text-white' : 'bg-slate-950 border-slate-700 text-slate-400'
                }`}
              >
                Manilla / Pulsera
              </button>
            </div>

            <label className="w-full bg-slate-950 border border-dashed border-slate-700 rounded-xl p-2.5 flex items-center justify-center gap-2 cursor-pointer text-slate-300">
              <Camera className="w-4 h-4 text-emerald-400" />
              <span>{photoUrl ? 'Fotografía lista' : 'Subir Fotografía (Opcional)'}</span>
              <input type="file" accept="image/*" onChange={(e) => handlePhotoUpload(e, 'PERSON')} className="hidden" />
            </label>

            <div className="space-y-1">
              <span className="text-slate-400 block">Zonas Autorizadas:</span>
              <div className="grid grid-cols-1 gap-1">
                {ZONE_OPTIONS.map((z) => (
                  <label key={z.id} className="flex items-center gap-2 bg-slate-950 px-2.5 py-1.5 rounded-lg border border-slate-800 cursor-pointer">
                    <input type="checkbox" checked={allowedZones.includes(z.id)} onChange={() => toggleZone(z.id)} />
                    <span>{z.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <label className="flex items-center gap-2 text-slate-300 pt-1">
              <input type="checkbox" checked={reentryAllowed} onChange={(e) => setReentryAllowed(e.target.checked)} />
              Permitir re-ingreso múltiple (IN / OUT)
            </label>

            <button type="submit" className="w-full bg-emerald-600 hover:bg-emerald-500 py-2.5 rounded-xl font-bold text-white">
              Emitir Acreditación y QR
            </button>
          </form>

          {/* Listado y Centro de Impresión por Lotes */}
          <div className="lg:col-span-8 bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-400">Formato Impresión:</span>
                <select
                  value={printProfileId}
                  onChange={(e) => setPrintProfileId(e.target.value)}
                  className="bg-slate-950 border border-slate-700 rounded-xl px-2.5 py-1.5 text-white font-semibold"
                >
                  {PRINT_PROFILES.map((p) => (
                    <option key={p.id} value={p.id}>{p.label}</option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap gap-2 text-xs">
                <button
                  type="button"
                  disabled={selectedIds.length === 0}
                  onClick={() => generatePrintPdf(list.filter((i) => selectedIds.includes(i.id)), true)}
                  className="bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 px-3.5 py-2 rounded-xl font-bold flex items-center gap-1.5"
                >
                  <Printer className="w-4 h-4" /> Imprimir Seleccionados ({selectedIds.length})
                </button>
                <button
                  type="button"
                  disabled={list.length === 0}
                  onClick={() => generatePrintPdf(list.filter((i) => !i.is_revoked), false)}
                  className="bg-slate-800 hover:bg-slate-700 disabled:opacity-40 px-3.5 py-2 rounded-xl font-bold flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4 text-emerald-400" /> Exportar Lote PDF ({list.filter((i) => !i.is_revoked).length})
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[620px] overflow-y-auto pr-1">
              {list.map((item) => {
                const isSelected = selectedIds.includes(item.id);
                return (
                  <div
                    key={item.id}
                    className={`border rounded-2xl p-3.5 flex flex-col justify-between gap-3 text-xs ${
                      item.is_revoked
                        ? 'bg-rose-950/20 border-rose-800/50 opacity-60'
                        : isSelected
                        ? 'bg-indigo-950/30 border-indigo-500'
                        : 'bg-slate-950 border-slate-800'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectRow(item.id)}
                        className="mt-1"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] text-emerald-400 font-bold">{item.badge_code}</span>
                          <span className="text-[10px] px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-bold">
                            {item.lifecycle_status || 'GENERATED'} ({item.print_count || 0} imp.)
                          </span>
                        </div>
                        <p className="font-bold text-white text-sm truncate mt-0.5">{item.full_name}</p>
                        <p className="text-slate-400 truncate">{item.staff_role} · {item.company}</p>
                        <p className="text-[11px] text-slate-500">ID: {item.doc_id}</p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-slate-800 pt-2">
                      <button
                        type="button"
                        onClick={() => generatePrintPdf([item], true)}
                        className="text-indigo-400 hover:underline font-semibold flex items-center gap-1"
                      >
                        <Printer className="w-3.5 h-3.5" /> Imprimir / PDF
                      </button>

                      <button
                        type="button"
                        onClick={() => updateLifecycleStatus(item.id, 'DELIVERED')}
                        className="text-emerald-400 hover:underline font-semibold flex items-center gap-1"
                      >
                        <PackageCheck className="w-3.5 h-3.5" /> Entregada
                      </button>

                      <button
                        type="button"
                        onClick={() => updateLifecycleStatus(item.id, 'REVOKED')}
                        className="text-rose-400 hover:underline flex items-center gap-1"
                      >
                        {item.is_revoked ? <CheckCircle2 className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
                        {item.is_revoked ? 'Revocada' : 'Revocar'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
