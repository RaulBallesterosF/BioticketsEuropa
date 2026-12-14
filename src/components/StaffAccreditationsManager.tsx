import React, { useState, useEffect } from 'react';
import {
  UserPlus, Camera, Shield, QrCode, Ban, CheckCircle, Printer, BadgeCheck
} from 'lucide-react';
import { StaffAccreditation } from '../types';

interface StaffAccreditationsManagerProps {
  token: string;
  eventId: string;
  eventTitle: string;
}

const AVAILABLE_ZONES = [
  { id: 'ALL_ACCESS', label: 'ACCESO TOTAL (AAA - Todas las zonas)' },
  { id: 'ACCESO_GENERAL', label: 'Puertas Público General' },
  { id: 'PUERTA_VIP', label: 'Zona VIP / Palcos' },
  { id: 'TAQUILLAS', label: 'Taquillas y Acreditaciones' },
  { id: 'CAMERINOS', label: 'Camerinos / Backstage Artistas' },
  { id: 'ESCENARIO', label: 'Escenario / Producción Técnica' },
  { id: 'BARRA_CATERING', label: 'Barras / Meseros / Catering' }
];

export const StaffAccreditationsManager: React.FC<StaffAccreditationsManagerProps> = ({
  token,
  eventId,
  eventTitle
}) => {
  const [list, setList] = useState<StaffAccreditation[]>([]);
  const [loading, setLoading] = useState(false);

  // Campos del formulario de acreditación
  const [fullName, setFullName] = useState('');
  const [docId, setDocId] = useState('');
  const [company, setCompany] = useState('');
  const [staffRole, setStaffRole] = useState('Staff Producción');
  const [photoUrl, setPhotoUrl] = useState<string>('');
  const [credentialFormat, setCredentialFormat] = useState<'LANYARD' | 'WRISTBAND'>('LANYARD');
  const [allowedZones, setAllowedZones] = useState<string[]>(['ACCESO_GENERAL']);
  const [reentryAllowed, setReentryAllowed] = useState(true);
  const [saving, setSaving] = useState(false);

  const loadAccreditations = async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/events/${eventId}/accreditations`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setList(Array.isArray(data) ? data : []);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (eventId) loadAccreditations();
  }, [eventId]);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setPhotoUrl(reader.result as string);
    reader.readAsDataURL(file);
  };

  const toggleZone = (zoneId: string) => {
    if (zoneId === 'ALL_ACCESS') {
      setAllowedZones((prev) => (prev.includes('ALL_ACCESS') ? ['ACCESO_GENERAL'] : ['ALL_ACCESS']));
      return;
    }
    setAllowedZones((prev) => {
      const cleaned = prev.filter((z) => z !== 'ALL_ACCESS');
      return cleaned.includes(zoneId)
        ? cleaned.length > 1
          ? cleaned.filter((z) => z !== zoneId)
          : cleaned
        : [...cleaned, zoneId];
    });
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/events/${eventId}/accreditations`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          full_name: fullName,
          doc_id: docId,
          company,
          staff_role: staffRole,
          photo_url: photoUrl || null,
          credential_format: credentialFormat,
          allowed_zones: allowedZones,
          reentry_allowed: reentryAllowed
        })
      });

      if (res.ok) {
        setFullName('');
        setDocId('');
        setCompany('');
        setPhotoUrl('');
        await loadAccreditations();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRevoke = async (item: StaffAccreditation) => {
    await fetch(`/api/admin/accreditations/${item.id}/revoke`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ is_revoked: item.is_revoked ? 0 : 1 })
    });
    loadAccreditations();
  };

  return (
    <div className="space-y-6">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
        <h3 className="text-lg font-bold text-white flex items-center gap-2 mb-1">
          <BadgeCheck className="w-5 h-5 text-emerald-400" />
          Acreditaciones de Personal, Artistas y Proveedores — {eventTitle}
        </h3>
        <p className="text-xs text-slate-400 mb-5">
          Emite manillas o escarapelas QR con restricciones por puerta/zona y control de re-ingreso en tiempo real.
        </p>

        <form onSubmit={handleCreate} className="grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
          {/* Foto y formato */}
          <div className="lg:col-span-3 flex flex-col items-center justify-center bg-slate-950 border border-slate-800 rounded-2xl p-4 space-y-3">
            {photoUrl ? (
              <img src={photoUrl} alt="Foto Personal" className="w-24 h-24 rounded-2xl object-cover border-2 border-emerald-500" />
            ) : (
              <div className="w-24 h-24 rounded-2xl bg-slate-800 flex items-center justify-center text-slate-500">
                <Camera className="w-8 h-8" />
              </div>
            )}
            <label className="cursor-pointer bg-slate-800 hover:bg-slate-700 px-3 py-1.5 rounded-lg font-semibold text-white">
              Subir Fotografía
              <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
            </label>

            <div className="w-full pt-2 border-t border-slate-800">
              <label className="text-slate-400 block mb-1">Formato Credencial:</label>
              <select
                value={credentialFormat}
                onChange={(e) => setCredentialFormat(e.target.value as 'LANYARD' | 'WRISTBAND')}
                className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-2 text-white"
              >
                <option value="LANYARD">Escarapela / Gafete QR</option>
                <option value="WRISTBAND">Manilla / Pulsera QR</option>
              </select>
            </div>
          </div>

          {/* Datos personales y empresa */}
          <div className="lg:col-span-5 space-y-3">
            <div>
              <label className="text-slate-400 block mb-1">Nombre y Apellidos *</label>
              <input
                type="text"
                required
                placeholder="Ej: Carlos Mendoza"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-slate-400 block mb-1">DNI / NIE / Cédula *</label>
                <input
                  type="text"
                  required
                  placeholder="12345678X"
                  value={docId}
                  onChange={(e) => setDocId(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Empresa / Colectivo *</label>
                <input
                  type="text"
                  required
                  placeholder="Sonido Europa SL"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
                />
              </div>
            </div>

            <div>
              <label className="text-slate-400 block mb-1">Cargo / Función Operativa *</label>
              <select
                value={staffRole}
                onChange={(e) => setStaffRole(e.target.value)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-white"
              >
                <option value="Músico / Artista">Músico / Artista</option>
                <option value="Staff Producción">Staff Producción</option>
                <option value="Mesero / Barra">Mesero / Barra</option>
                <option value="Taquilla / Acreditación">Taquilla / Acreditación</option>
                <option value="Seguridad">Seguridad</option>
                <option value="Prensa / Fotografía">Prensa / Fotografía</option>
                <option value="Proveedor Técnico">Proveedor Técnico</option>
              </select>
            </div>

            <label className="flex items-center gap-2 text-slate-300 pt-1">
              <input
                type="checkbox"
                checked={reentryAllowed}
                onChange={(e) => setReentryAllowed(e.target.checked)}
              />
              Permitir múltiples entradas y salidas (Re-ingreso IN/OUT)
            </label>
          </div>

          {/* Criterio de movilidad y zonas permitidas */}
          <div className="lg:col-span-4 bg-slate-950 border border-slate-800 rounded-2xl p-4 flex flex-col justify-between space-y-3">
            <div>
              <p className="font-bold text-emerald-400 mb-2 flex items-center gap-1.5">
                <Shield className="w-4 h-4" /> Zonas de Paso Autorizadas:
              </p>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {AVAILABLE_ZONES.map((z) => (
                  <label key={z.id} className="flex items-center gap-2 text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowedZones.includes(z.id)}
                      onChange={() => toggleZone(z.id)}
                    />
                    <span>{z.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold py-2.5 rounded-xl flex items-center justify-center gap-2 transition"
            >
              <UserPlus className="w-4 h-4" />
              {saving ? 'Generando Credencial...' : 'Emitir Credencial QR'}
            </button>
          </div>
        </form>
      </div>

      {/* LISTADO DE PERSONAL ACREDITADO */}
      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
        <div className="flex items-center justify-between mb-4">
          <h4 className="font-bold text-sm text-white">Personal Acreditado ({list.length})</h4>
          <button
            type="button"
            onClick={() => window.print()}
            className="bg-slate-800 hover:bg-slate-700 text-xs px-3 py-1.5 rounded-lg flex items-center gap-1.5 text-slate-200"
          >
            <Printer className="w-3.5 h-3.5" /> Imprimir Escarapelas / Listado
          </button>
        </div>

        {loading ? (
          <p className="text-xs text-slate-400">Cargando acreditaciones...</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {list.map((item) => {
              const zonesList: string[] = (() => {
                try {
                  return JSON.parse(item.allowed_zones_json || '[]');
                } catch {
                  return [];
                }
              })();

              return (
                <div
                  key={item.id}
                  className={`p-4 rounded-2xl border flex flex-col justify-between gap-3 ${
                    item.is_revoked
                      ? 'bg-rose-950/20 border-rose-800/50 opacity-70'
                      : 'bg-slate-950 border-slate-800'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {item.photo_url ? (
                      <img src={item.photo_url} alt={item.full_name} className="w-14 h-14 rounded-xl object-cover shrink-0" />
                    ) : (
                      <div className="w-14 h-14 rounded-xl bg-slate-800 flex items-center justify-center text-slate-500 font-bold text-lg shrink-0">
                        {item.full_name.charAt(0)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10px] font-mono bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded">
                          {item.badge_code}
                        </span>
                        <span className="text-[10px] uppercase font-bold text-slate-400">
                          {item.credential_format === 'WRISTBAND' ? 'Manilla' : 'Escarapela'}
                        </span>
                      </div>
                      <p className="font-bold text-sm text-white truncate mt-1">{item.full_name}</p>
                      <p className="text-xs text-emerald-400 font-semibold">{item.staff_role}</p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {item.company} · ID: {item.doc_id}
                      </p>
                    </div>
                  </div>

                  <div className="text-[11px] text-slate-300 bg-slate-900 p-2 rounded-xl space-y-1">
                    <p className="text-slate-400 font-semibold">Zonas autorizadas:</p>
                    <p className="text-xs text-white">{zonesList.join(', ')}</p>
                    <p className="text-[10px] font-mono text-slate-500 break-all pt-1">
                      <QrCode className="w-3 h-3 inline mr-1" />
                      {item.qr_payload}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleToggleRevoke(item)}
                    className={`w-full py-1.5 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 ${
                      item.is_revoked
                        ? 'bg-emerald-600/20 text-emerald-400 hover:bg-emerald-600/30'
                        : 'bg-rose-600/20 text-rose-400 hover:bg-rose-600/30'
                    }`}
                  >
                    {item.is_revoked ? (
                      <>
                        <CheckCircle className="w-3.5 h-3.5" /> Reactivar Credencial
                      </>
                    ) : (
                      <>
                        <Ban className="w-3.5 h-3.5" /> Revocar / Bloquear Paso
                      </>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
