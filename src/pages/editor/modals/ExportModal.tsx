import { useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import QRCode from 'qrcode';
import { motion } from 'framer-motion';
import { getDevice } from '@/data/devices';
import { useEditor } from '@/store/editorStore';
import { PREVIEW_DATA } from '@/store/liveDataStore';
import { toast } from '@/store/toastStore';
import { downloadDataUrl, downloadJson, slugify } from '@/lib/download';
import { generateZeppProject } from '@/export/zepp/generator';
import { AOD_LIT_LIMIT, generateGarminProject } from '@/export/garmin/generator';
import { WatchfaceSVG } from '@/components/watchface/WatchfaceSVG';
import { Modal, Svg, UI_ICONS } from '@/components/common/Ui';
import './modals.scss';

export function ExportModal() {
  const open = useEditor((s) => s.exportOpen);
  const setOpen = useEditor((s) => s.setExportOpen);
  const project = useEditor((s) => s.project);
  const device = getDevice(project.deviceId);
  const isGarmin = device.brand === 'garmin';
  const normalRef = useRef<HTMLDivElement>(null);
  const aodRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const [zeppStep, setZeppStep] = useState<string | null>(null);
  // Real progress: generateZeppProject knows its exact render-step count up
  // front (see generator.tsx) and reports (current, total) as it goes. The
  // network upload + server compile that follows has no such signal, so it's
  // shown as an indeterminate (pulsing) tail on the same bar instead of
  // pretending to know how far along it is.
  const [installState, setInstallState] = useState<
    { phase: 'render'; current: number; total: number } | { phase: 'compile' } | null
  >(null);
  const [installQr, setInstallQr] = useState<{ qr: string; url: string } | null>(null);
  // Reuse the last successful build as long as the project hasn't changed
  // since — comparing the full serialized project catches any real edit
  // without needing to track dirty flags. Capped just under the build
  // server's own 1h artifact cleanup window (see server/index.js) so we
  // never hand out a QR pointing at a build that's already been deleted.
  const INSTALL_CACHE_TTL_MS = 50 * 60 * 1000;
  const [installCache, setInstallCache] = useState<{
    projectSnapshot: string;
    qr: string;
    url: string;
    warnings: string[];
    builtAt: number;
  } | null>(null);
  const SEGMENT_COUNT = 16;
  const RENDER_SEGMENTS = 12;
  const filledSegments = installQr
    ? SEGMENT_COUNT
    : installState?.phase === 'render'
      ? Math.round((installState.current / installState.total) * RENDER_SEGMENTS)
      : installState?.phase === 'compile'
        ? RENDER_SEGMENTS
        : 0;
  const installLabel =
    installState === null
      ? 'Install'
      : installState.phase === 'compile'
        ? 'Compiling…'
        : `Rendering… (${installState.current}/${installState.total})`;
  const [exportWarnings, setExportWarnings] = useState<string[]>([]);
  const buildServerUrl = (import.meta.env.VITE_BUILD_SERVER_URL as string | undefined)?.replace(
    /\/$/,
    '',
  );
  // Zepp-only flows (Install + QR); Garmin projects use buildGarmin below.
  const buildServer = isGarmin ? undefined : buildServerUrl;
  const [garminStep, setGarminStep] = useState<string | null>(null);
  const [aodLit, setAodLit] = useState<number | null>(null);

  const exportGarmin = async () => {
    setGarminStep('Preparing…');
    setExportWarnings([]);
    try {
      const { zip, filename, warnings, aodLit: lit } = await generateGarminProject(project, (label) =>
        setGarminStep(label),
      );
      setExportWarnings(warnings);
      setAodLit(lit);
      const url = URL.createObjectURL(
        new Blob([zip as unknown as BlobPart], { type: 'application/zip' }),
      );
      downloadDataUrl(url, filename);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast('Connect IQ project exported', 'success');
    } catch (err) {
      toast(`Export failed: ${err instanceof Error ? err.message : 'unknown'}`, 'error');
    } finally {
      setGarminStep(null);
    }
  };

  const [garminBuild, setGarminBuild] = useState<string | null>(null);
  const [garminError, setGarminError] = useState<string | null>(null);

  /** Compiles on the build server (Connect IQ SDK) and downloads the .prg. */
  const buildGarmin = async () => {
    if (!buildServerUrl || !device.ciqProduct) return;
    setGarminBuild('Rendering…');
    setGarminError(null);
    setExportWarnings([]);
    try {
      const { zip, warnings, aodLit: lit } = await generateGarminProject(project, (label) => setGarminBuild(label));
      setExportWarnings(warnings);
      setAodLit(lit);
      setGarminBuild('Compiling…');
      const res = await fetch(`${buildServerUrl}/api/build-garmin?device=${device.ciqProduct}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/zip' },
        body: zip as unknown as BodyInit,
      });
      if (!res.ok) {
        const detail = await res.json().catch(() => ({ error: res.statusText }));
        throw new Error(detail.error ?? res.statusText);
      }
      const { url } = (await res.json()) as { url: string };
      setGarminBuild('Downloading…');
      const prg = await fetch(url).then((r) => {
        if (!r.ok) throw new Error(`download failed (${r.status})`);
        return r.blob();
      });
      const blobUrl = URL.createObjectURL(prg);
      downloadDataUrl(blobUrl, `${slugify(project.name)}.prg`);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
      toast('Watch face built — copy the .prg to GARMIN/APPS on the watch', 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'unknown';
      setGarminError(msg);
      toast(`Garmin build failed: ${msg.split('\n')[0]}`, 'error');
    } finally {
      setGarminBuild(null);
    }
  };

  const installOnWatch = async () => {
    if (!buildServer) return;
    const projectSnapshot = JSON.stringify(project);
    if (
      installCache &&
      installCache.projectSnapshot === projectSnapshot &&
      Date.now() - installCache.builtAt < INSTALL_CACHE_TTL_MS
    ) {
      setInstallQr({ qr: installCache.qr, url: installCache.url });
      setExportWarnings(installCache.warnings);
      toast('No changes since the last install — reusing that build', 'info');
      return;
    }
    setInstallQr(null);
    setExportWarnings([]);
    try {
      setInstallState({ phase: 'render', current: 0, total: 1 });
      const { zip, warnings } = await generateZeppProject(project, (_label, current, total) =>
        setInstallState({ phase: 'render', current, total }),
      );
      setExportWarnings(warnings);
      setInstallState({ phase: 'compile' });
      const res = await fetch(
        `${buildServer}/api/build?mode=qr&res=${device.width}x${device.height}`,
        {
        method: 'POST',
        headers: { 'Content-Type': 'application/zip' },
        body: zip as unknown as BodyInit,
      });
      if (!res.ok) {
        const detail = await res.json().catch(() => ({ error: res.statusText }));
        throw new Error(detail.error ?? res.statusText);
      }
      const { url } = (await res.json()) as { url: string };
      const qr = await QRCode.toDataURL(url, {
        width: 232,
        margin: 1,
        color: { dark: '#04121f', light: '#eaf6ff' },
      });
      setInstallQr({ qr, url });
      setInstallCache({ projectSnapshot, qr, url, warnings, builtAt: Date.now() });
    } catch (err) {
      toast(`Install build failed: ${err instanceof Error ? err.message : 'unknown'}`, 'error');
    } finally {
      setInstallState(null);
    }
  };

  const exportZepp = async () => {
    setZeppStep('Preparing…');
    setExportWarnings([]);
    try {
      const { zip, filename, warnings } = await generateZeppProject(project, (label) =>
        setZeppStep(label),
      );
      setExportWarnings(warnings);
      const url = URL.createObjectURL(
        new Blob([zip as unknown as BlobPart], { type: 'application/zip' }),
      );
      downloadDataUrl(url, filename);
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast(
        warnings.length
          ? `Zepp OS project exported with ${warnings.length} warning(s) — see below`
          : 'Zepp OS project exported',
        warnings.length ? 'info' : 'success',
      );
    } catch (err) {
      toast(`Export failed: ${err instanceof Error ? err.message : 'unknown'}`, 'error');
    } finally {
      setZeppStep(null);
    }
  };

  const exportPng = async (aod: boolean) => {
    const node = (aod ? aodRef : normalRef).current;
    if (!node) return;
    setBusy(true);
    try {
      const dataUrl = await toPng(node, {
        width: device.width,
        height: device.height,
        pixelRatio: 1,
      });
      downloadDataUrl(dataUrl, `${slugify(project.name)}${aod ? '-aod' : ''}.png`);
      toast('PNG exported', 'success');
    } catch (err) {
      toast(`Export failed: ${err instanceof Error ? err.message : 'unknown'}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  const exportJson = () => {
    downloadJson(
      { format: 'sylar-watchface', version: 1, exportedAt: new Date().toISOString(), project },
      `${slugify(project.name)}.sylar.json`,
    );
    toast('Project JSON exported', 'success');
  };

  return (
    <Modal open={open} onClose={() => setOpen(false)} title="Export watchface" width={520}>
      <div className="export">
        <div className="export__row">
          <div>
            <h4>Project file (.json)</h4>
            <p>Full design data — layers, assets and both display modes. Re-importable later.</p>
          </div>
          <button className="btn btn--primary" onClick={exportJson}>
            <Svg d={UI_ICONS.export} size={13} />
            JSON
          </button>
        </div>
        <div className="export__row">
          <div>
            <h4>Watchface render (.png)</h4>
            <p>
              {device.width}×{device.height} raster of the active design.
            </p>
          </div>
          <button className="btn btn--outline" disabled={busy} onClick={() => exportPng(false)}>
            PNG
          </button>
        </div>
        <div className="export__row">
          <div>
            <h4>AOD render (.png)</h4>
            <p>Always-On Display variant{project.aod.length === 0 ? ' (currently empty)' : ''}.</p>
          </div>
          <button
            className="btn btn--outline"
            disabled={busy || project.aod.length === 0}
            onClick={() => exportPng(true)}
          >
            PNG
          </button>
        </div>
        {isGarmin ? (
        <>
        <div className="export__row export__row--primary">
          <div>
            <h4>Connect IQ project (.zip)</h4>
            <p>
              Monkey C watch face source for {device.name}. Build it with the Connect IQ SDK
              (<code>monkeyc</code>) and copy the <code>.prg</code> to <code>GARMIN/APPS</code> over
              USB — see the README inside.
            </p>
          </div>
          <button className="btn btn--primary" disabled={garminStep !== null} onClick={exportGarmin}>
            <Svg d={UI_ICONS.watch} size={13} />
            {garminStep ?? 'Connect IQ'}
          </button>
        </div>
        {buildServerUrl && (
          <div className="export__row export__row--primary">
            <div>
              <h4>Build for watch (.prg)</h4>
              <p>
                Compiles the watch face for {device.name}. Connect the watch by USB and copy the
                downloaded <code>.prg</code> into <code>GARMIN/APPS</code>, then unplug and pick the
                face on the watch.
              </p>
            </div>
            <button className="btn btn--primary" disabled={garminBuild !== null} onClick={buildGarmin}>
              <Svg d={UI_ICONS.export} size={13} />
              {garminBuild ?? 'Build'}
            </button>
          </div>
        )}
        {garminError && <pre className="export__note export__error">{garminError}</pre>}
        {aodLit !== null && (
          <p className={`export__aod ${aodLit > AOD_LIT_LIMIT ? 'is-bad' : 'is-ok'}`}>
            Always-On: {(aodLit * 100).toFixed(1)}% of the screen lit —{' '}
            {aodLit > AOD_LIT_LIMIT ? "over Garmin's 10% limit, the watch will blank it" : "within Garmin's 10% limit"}
          </p>
        )}
        </>
        ) : (
        <div className="export__row export__row--primary">
          <div>
            <h4>Zepp OS project (.zip)</h4>
            <p>
              Ready-to-build watchface source for {device.name}. Unzip, run{' '}
              <code>zeus preview</code>, scan the QR with the Zepp app (developer mode) — see the
              README inside.
            </p>
          </div>
          <button className="btn btn--primary" disabled={zeppStep !== null} onClick={exportZepp}>
            <Svg d={UI_ICONS.watch} size={13} />
            {zeppStep ?? 'Zepp OS'}
          </button>
        </div>
        )}
        {buildServer ? (
          <div className="export__row export__row--primary">
            <div>
              <h4>Install on watch</h4>
              <p>
                Compiles the watchface and shows a QR code — scan it with the Zepp app (developer
                mode) to install. No tools needed.
              </p>
            </div>
            <button
              className="btn btn--primary"
              disabled={installState !== null}
              onClick={installOnWatch}
            >
              <Svg d={UI_ICONS.export} size={13} />
              {installState === null ? 'Install' : installLabel}
            </button>
          </div>
        ) : null}
        {buildServer && (installState !== null || installQr) && (
          <div className="export__progress">
            <div className="export__segments">
              {Array.from({ length: SEGMENT_COUNT }, (_, i) => {
                const active = installState?.phase === 'compile' && i >= filledSegments;
                return (
                  <div
                    key={i}
                    className={
                      'export__segment' +
                      (i < filledSegments ? ' export__segment--done' : '') +
                      (active ? ' export__segment--active' : '')
                    }
                    style={active ? { animationDelay: `${(i - filledSegments) * 0.08}s` } : undefined}
                  />
                );
              })}
            </div>
            <span className="export__progress-label">
              {installQr ? 'Ready' : installLabel}
            </span>
          </div>
        )}
        {!buildServer && !isGarmin && (
          <p className="export__note">
            Tip: run the bundled build server (see <code>server/README.md</code>) and set{' '}
            <code>VITE_BUILD_SERVER_URL</code> to get a one-click “Install on watch” QR here.
          </p>
        )}
        {installQr && (
          <motion.div
            className="export__qr"
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
          >
            <img src={installQr.qr} alt="Install QR code" />
            <div>
              <h4>Scan with the Zepp app</h4>
              <ol>
                <li>Zepp app → Profile → enable Developer Mode (one-time)</li>
                <li>Open the scanner in Developer Mode</li>
                <li>Scan this code — the watchface installs over Bluetooth</li>
              </ol>
              <p className="export__note">Served by your Sylar build server · {installQr.url}</p>
            </div>
          </motion.div>
        )}
        {exportWarnings.length > 0 && (
          <motion.div
            className="export__warnings"
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
          >
            <h4>
              {exportWarnings.length} export warning{exportWarnings.length > 1 ? 's' : ''}
            </h4>
            <ul>
              {exportWarnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </motion.div>
        )}
        <p className="export__note">
          Live values (time, health, weather) are rendered by the watch; everything static is baked
          pixel-perfect at device resolution. Custom uploaded fonts ship with the project.
        </p>
      </div>

      {/* Off-screen render targets at native device resolution */}
      <div className="offscreen">
        <div ref={normalRef} style={{ width: device.width, height: device.height }}>
          <WatchfaceSVG
            device={device}
            elements={project.normal}
            background={project.backgroundColor}
            data={{ ...PREVIEW_DATA, language: project.language }}
            width={device.width}
          />
        </div>
        <div ref={aodRef} style={{ width: device.width, height: device.height }}>
          <WatchfaceSVG
            device={device}
            elements={project.aod}
            background={project.aodBackgroundColor}
            data={{ ...PREVIEW_DATA, language: project.language }}
            width={device.width}
          />
        </div>
      </div>
    </Modal>
  );
}
