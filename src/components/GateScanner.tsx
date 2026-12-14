import React, { useState, useEffect } from 'react';
import {
  ScanLine, Wifi, WifiOff, DownloadCloud, RefreshCw, CheckCircle2,
  XCircle, Users, ShieldCheck, ArrowDownLeft, ArrowUpRight, AlertTriangle
} from 'lucide-react';
import { AuthUser, EventRecord } from '../types';

interface GateScannerProps {
  token: string;
  user: AuthUser;
}

export const GateScanner: React.FC<GateScannerProps> = ({ token, user }) => {
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [gateZone, setGateZone] = useState<string>(user.assigned_gate || 'ACCESO_GENERAL');
  const [direction, setDirection] = useState<'IN' | 'OUT'>('IN');
  const [qrInput, setQrInput] = useState<string>('');

  const [offlineMode, setOfflineMode] = useState<boolean>(false);
  const [offlineSyncedAt, setOfflineSyncedAt] = useState<string | null>(null);
  const [pendingOfflineLogs, setPendingOfflineLogs] = useState<any[]>(() => {
    const saved = localStorage.getItem('bt_offline_pending_logs');
    return saved ? JSON.parse(saved) : [];
  });

  const [lastScanResult, setLastScanResult] = useState<any>(null);
  const [liveStats, setLiveStats] = useState<any>(null);

  const authHeaders = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`
  };

  useEffect(() => {
    fetch('/api/admin/events', { headers: authHeaders })
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data)) {
          setEvents(data);
          if (data.length > 0) setSelectedEventId(data[0].id);
        }
      });
  }, []);

  const fetchLiveStats = async () => {
    if (!selectedEventId || offlineMode) return;
    const res = await fetch(`/api/access/events/${selectedEventId}/live-stats`, { headers: authHeaders });
    if (res.ok) setLiveStats(await res.json());
  };

  useEffect(() => {
    fetchLiveStats();
    const interval = setInterval(fetchLiveStats, 8000);
    return () => clearInterval(interval);
  }, [selectedEventId, offlineMode]);

  const downloadOfflineBundle = async () => {
    if (!selectedEventId) return;
    const res = await fetch(`/api/access/events/${selectedEventId}/offline-bundle`, { headers: authHeaders });
    if (!res.ok) return;
    const bundle = await res.json();
    localStorage.setItem(`bt_offline_bundle_${selectedEventId}`, JSON.stringify(bundle));
    setOfflineSyncedAt(bundle.syncedAt);
    alert(`Caché offline actualizada: ${bundle.tickets.length} entradas válidas y ${bundle.accreditations.length} acreditaciones.`);
  };

  const syncPendingLogs = async () => {
    if (pendingOfflineLogs.length === 0 || !selectedEventId) return;
    const res = await fetch('/api/access/sync-offline-logs', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ eventId: selectedEventId, logs: pendingOfflineLogs })
    });
    if (res.ok) {
      const summary = await res.json();
      localStorage.removeItem('bt_offline_pending_logs');
      setPendingOfflineLogs([]);
      fetchLiveStats();
      alert(`Sincronización idempotente completada: ${summary.synced} lecturas procesadas (${summary.conflicts} conflictos detectados).`);
    }
  };

  const validateOffline = (payload: string) => {
    const raw = localStorage.getItem(`bt_offline_bundle_${selectedEventId}`);
    if (!raw) {
      return { granted: false, reason: 'SIN CACHÉ OFFLINE DESCARGADA PARA ESTE EVENTO' };
    }
    const bundle = JSON.parse(raw);
    const nowIso = new Date().toISOString();
    const scanUuid = `off_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;

    if (payload.startsWith('BT_TKT|')) {
      const idx = bundle.tickets.findIndex((t: any) => t.qr_payload === payload);
      if (idx === -1) return { granted: false, reason: 'ENTRADA NO VÁLIDA O PENDIENTE DE PAGO' };
      const tkt = bundle.tickets[idx];
      if (tkt.status !== 'VALID') {
        return {
          granted: false,
          reason: `ENTRADA NO DISPONIBLE (ESTADO LOCAL: ${tkt.status})`,
          holder: { name: tkt.attendee_name, detail: tkt.seat_display }
        };
      }
      bundle.tickets[idx].status = 'USED';
      localStorage.setItem(`bt_offline_bundle_${selectedEventId}`, JSON.stringify(bundle));

      const nextLogs = [
        ...pendingOfflineLogs,
        { scanUuid, qrPayload: payload, itemType: 'TICKET', direction: 'IN', gateZone, result: 'GRANTED', scannedAt: nowIso }
      ];
      setPendingOfflineLogs(nextLogs);
      localStorage.setItem('bt_offline_pending_logs', JSON.stringify(nextLogs));

      return {
        granted: true,
        provisional: true,
        type: 'PUBLIC_TICKET',
        holder: { name: tkt.attendee_name, detail: tkt.seat_display }
      };
    }

    if (payload.startsWith('BT_STF|')) {
      const badgeIdx = bundle.accreditations.findIndex((a: any) => a.qr_payload === payload);
      if (badgeIdx === -1) return { granted: false, reason: 'ACREDITACIÓN REVOCADA O INEXISTENTE' };
      const badge = bundle.accreditations[badgeIdx];

      const allowed = JSON.parse(badge.allowed_zones_json || '[]');
      if (!allowed.includes('ALL_ACCESS') && !allowed.includes(gateZone)) {
        return {
          granted: false,
          reason: `SIN PERMISO PARA ZONA ${gateZone}`,
          holder: { name: badge.full_name, role: badge.staff_role, company: badge.company }
        };
      }

      if (direction === 'IN' && !badge.reentry_allowed && badge.current_inside === 1) {
        return {
          granted: false,
          reason: 'CREDENCIAL SIN RE-INGRESO (YA FIGURA DENTRO)',
          holder: { name: badge.full_name, role: badge.staff_role, company: badge.company }
        };
      }

      bundle.accreditations[badgeIdx].current_inside = direction === 'IN' ? 1 : 0;
      localStorage.setItem(`bt_offline_bundle_${selectedEventId}`, JSON.stringify(bundle));

      const nextLogs = [
        ...pendingOfflineLogs,
        { scanUuid, qrPayload: payload, itemType: 'ACCREDITATION', direction, gateZone, result: 'GRANTED', scannedAt: nowIso }
      ];
      setPendingOfflineLogs(nextLogs);
      localStorage.setItem('bt_offline_pending_logs', JSON.stringify(nextLogs));

      return {
        granted: true,
        provisional: true,
        type: 'STAFF_ACCREDITATION',
        direction,
        holder: { name: badge.full_name, role: badge.staff_role, company: badge.company }
      };
    }

    return { granted: false, reason: 'FORMATO QR NO VÁLIDO' };
  };

  const handleScanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = qrInput.trim();
    if (!code || !selectedEventId) return;
    setQrInput('');

    if (offlineMode) {
      setLastScanResult(validateOffline(code));
      return;
    }

    try {
      const res = await fetch('/api/access/scan', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          eventId: selectedEventId,
          qrPayload: code,
          gateZone,
          direction
        })
      });
      const data = await res.json();
      setLastScanResult(data);
      fetchLiveStats();
    } catch {
      setLastScanResult(validateOffline(code));
    }
  };

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
      {offlineMode && (
        <div className="bg-amber-500/15 border border-amber-500/40 text-amber-200 px-4 py-3 rounded-2xl text-xs flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          <span>
            <strong>Modo Desconectado Provisional:</strong> Las validaciones se guardan localmente en este dispositivo y
            se reconciliarán con el servidor central al pulsar <em>Subir</em> cuando recuperes conexión.
          </span>
        </div>
      )}

      <div className="bg-slate-900 border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <select
            value={selectedEventId}
            onChange={(e) => setSelectedEventId(e.target.value)}
            className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 font-bold text-white"
          >
            {events.map((ev) => (
              <option key={ev.id} value={ev.id}>
                {ev.title}
              </option>
            ))}
          </select>

          <select
            value={gateZone}
            onChange={(e) => setGateZone(e.target.value)}
            className="bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 font-bold text-emerald-400"
          >
            <option value="ACCESO_GENERAL">Puerta Público General</option>
            <option value="PUERTA_VIP">Puerta VIP / Palcos</option>
            <option value="TAQUILLAS">Taquillas / Acreditaciones</option>
            <option value="CAMERINOS">Acceso Camerinos / Backstage</option>
            <option value="ESCENARIO">Acceso Escenario</option>
            <option value="BARRA_CATERING">Zona Barras / Catering</option>
          </select>

          <div className="flex rounded-xl overflow-hidden border border-slate-700">
            <button
              type="button"
              onClick={() => setDirection('IN')}
              className={`px-3 py-2 font-bold flex items-center gap-1 ${
                direction === 'IN' ? 'bg-emerald-600 text-white' : 'bg-slate-950 text-slate-400'
              }`}
            >
              <ArrowDownLeft className="w-3.5 h-3.5" /> ENTRADA (IN)
            </button>
            <button
              type="button"
              onClick={() => setDirection('OUT')}
              className={`px-3 py-2 font-bold flex items-center gap-1 ${
                direction === 'OUT' ? 'bg-amber-600 text-white' : 'bg-slate-950 text-slate-400'
              }`}
            >
              <ArrowUpRight className="w-3.5 h-3.5" /> SALIDA (OUT)
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={downloadOfflineBundle}
            className="bg-indigo-600 hover:bg-indigo-500 px-3 py-2 rounded-xl font-bold flex items-center gap-1.5"
          >
            <DownloadCloud className="w-4 h-4" /> Descargar Caché Offline
          </button>

          <button
            type="button"
            onClick={() => setOfflineMode(!offlineMode)}
            className={`px-3 py-2 rounded-xl font-bold flex items-center gap-1.5 ${
              offlineMode ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-emerald-400'
            }`}
          >
            {offlineMode ? <WifiOff className="w-4 h-4" /> : <Wifi className="w-4 h-4" />}
            {offlineMode ? 'Modo Sin Internet' : 'En Línea'}
          </button>

          {pendingOfflineLogs.length > 0 && (
            <button
              type="button"
              onClick={syncPendingLogs}
              className="bg-emerald-600 hover:bg-emerald-500 px-3 py-2 rounded-xl font-bold flex items-center gap-1.5"
            >
              <RefreshCw className="w-4 h-4" /> Subir ({pendingOfflineLogs.length})
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="font-black text-base flex items-center gap-2">
              <ScanLine className="w-5 h-5 text-emerald-400" /> Lector de Entradas, Manillas y Escarapelas
            </h2>
            {offlineSyncedAt && (
              <span className="text-[10px] text-slate-400">Caché: {offlineSyncedAt.slice(11, 19)}</span>
            )}
          </div>

          <form onSubmit={handleScanSubmit} className="space-y-3">
            <input
              type="text"
              autoFocus
              placeholder="Escanea el código QR con pistola o pega el payload aquí..."
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
              className="w-full bg-slate-950 border-2 border-emerald-500/60 focus:border-emerald-400 rounded-2xl px-4 py-4 text-sm font-mono text-white outline-none"
            />
            <button
              type="submit"
              className="w-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black py-3.5 rounded-2xl text-sm transition"
            >
              VALIDAR ACCESO AHORA
            </button>
          </form>

          {lastScanResult && (
            <div
              className={`rounded-2xl p-5 border-2 space-y-3 ${
                lastScanResult.granted
                  ? 'bg-emerald-950/50 border-emerald-500 text-emerald-100'
                  : 'bg-rose-950/60 border-rose-500 text-rose-100'
              }`}
            >
              <div className="flex items-center gap-3">
                {lastScanResult.granted ? (
                  <CheckCircle2 className="w-10 h-10 text-emerald-400 shrink-0" />
                ) : (
                  <XCircle className="w-10 h-10 text-rose-400 shrink-0" />
                )}
                <div>
                  <p className="text-lg font-black uppercase">
                    {lastScanResult.granted
                      ? lastScanResult.provisional
                        ? 'ACCESO PROVISIONAL (OFFLINE)'
                        : 'ACCESO PERMITIDO'
                      : 'ACCESO DENEGADO'}
                  </p>
                  <p className="text-xs font-semibold">
                    {lastScanResult.granted
                      ? lastScanResult.type === 'STAFF_ACCREDITATION'
                        ? `ACREDITACIÓN STAFF (${lastScanResult.direction})`
                        : 'ENTRADA DE PÚBLICO VÁLIDA'
                      : lastScanResult.reason}
                  </p>
                </div>
              </div>

              {lastScanResult.holder && (
                <div className="bg-slate-950/70 rounded-xl p-3 flex items-center gap-3 text-xs">
                  {lastScanResult.holder.photo && (
                    <img
                      src={lastScanResult.holder.photo}
                      alt={lastScanResult.holder.name}
                      className="w-14 h-14 rounded-xl object-cover border border-slate-700"
                    />
                  )}
                  <div className="space-y-0.5">
                    <p className="font-bold text-white text-sm">{lastScanResult.holder.name}</p>
                    {lastScanResult.holder.docId && <p className="text-slate-300">ID: {lastScanResult.holder.docId}</p>}
                    {lastScanResult.holder.detail && <p className="text-emerald-400 font-semibold">{lastScanResult.holder.detail}</p>}
                    {lastScanResult.holder.role && (
                      <p className="text-cyan-300 font-semibold">
                        {lastScanResult.holder.role} · {lastScanResult.holder.company}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 bg-slate-900 border border-slate-800 rounded-3xl p-6 space-y-5">
          <h3 className="font-black text-base flex items-center gap-2">
            <Users className="w-5 h-5 text-indigo-400" /> Aforo y Control en Tiempo Real
          </h3>

          {liveStats ? (
            <>
              <div className="grid grid-cols-2 gap-4">
                <div className="bg-slate-950 border border-slate-800 p-4 rounded-2xl">
                  <span className="text-xs text-slate-400">Público Ingresado</span>
                  <p className="text-2xl font-black text-emerald-400 mt-1">
                    {liveStats.ticketStats?.total_entered || 0}{' '}
                    <span className="text-xs text-slate-500 font-normal">
                      / {liveStats.ticketStats?.total_sold || 0} vendidas
                    </span>
                  </p>
                </div>

                <div className="bg-slate-950 border border-slate-800 p-4 rounded-2xl">
                  <span className="text-xs text-slate-400 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" /> Staff / Artistas Dentro
                  </span>
                  <p className="text-2xl font-black text-cyan-400 mt-1">
                    {liveStats.staffStats?.staff_inside || 0}{' '}
                    <span className="text-xs text-slate-500 font-normal">
                      / {liveStats.staffStats?.total_accredited || 0} acreditados
                    </span>
                  </p>
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <p className="font-bold text-slate-400 uppercase">Ocupación por Localidad:</p>
                {(liveStats.zoneBreakdown || []).map((z: any, idx: number) => (
                  <div key={idx} className="bg-slate-950 border border-slate-800 px-3.5 py-2.5 rounded-xl flex justify-between">
                    <span className="font-bold">{z.name}</span>
                    <span className="text-emerald-400 font-mono">
                      {z.entered} / {z.sold} ingresados
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-400">Selecciona un evento para visualizar métricas en vivo.</p>
          )}
        </div>
      </div>
    </div>
  );
};
