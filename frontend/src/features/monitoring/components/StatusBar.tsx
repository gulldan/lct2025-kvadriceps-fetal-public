import { useTranslation } from "react-i18next";
import { useSettings } from "../../../shared/providers/settings";
import type { DeviceInfo } from "../api/contracts";
import type { AlarmStatus, MonitoringSummary, PaperSpeed } from "../model";

interface StatusBarProps {
  status: AlarmStatus;
  summary: MonitoringSummary;
  signalQuality: number;
  currentFhr: number;
  device: DeviceInfo | null;
  paperSpeed: PaperSpeed;
  isPaused: boolean;
}

const STATUS_CONFIG: Record<AlarmStatus, { acolabel: string; className: string }> = {
  normal: { acolabel: "I", className: "bg-[var(--color-normal)]" },
  suspicious: { acolabel: "II", className: "bg-[var(--color-warning)]" },
  pathological: { acolabel: "III", className: "bg-[var(--color-critical)]" },
};

export function StatusBar({
  status,
  summary,
  signalQuality,
  currentFhr,
  device,
  paperSpeed,
  isPaused,
}: StatusBarProps) {
  const { t } = useTranslation();
  const {
    settings: { overlays },
  } = useSettings();
  const sqiPercent = Math.round(signalQuality * 100);
  const statusPresentation = STATUS_CONFIG[status];
  const showSqi = overlays.sqi;

  return (
    <div className="panel rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <div
          className={`flex items-center gap-3 rounded px-3 py-1 text-sm font-semibold text-white ${statusPresentation.className}`}
        >
          <span>
            {t("clinician.statusBar.acog")}
            {" "}
            {statusPresentation.acolabel}
          </span>
          <span className="rounded bg-white/20 px-2 py-0.5 text-xs">
            {t(`status.${status}`)}
          </span>
        </div>
        {isPaused && (
          <span className="rounded bg-[var(--color-bg-tertiary)] px-2 py-1 text-xs font-semibold text-[var(--color-text-secondary)]">
            {t("clinician.statusBar.paused")}
          </span>
        )}
      </div>
      <div className="mt-3 grid gap-3 text-sm text-[var(--color-text-secondary)] sm:grid-cols-2 lg:grid-cols-6">
        <InfoField label={t("clinician.statusBar.baseline")} value={`${summary.baseline} bpm`} />
        <InfoField
          label={t("clinician.statusBar.variability")}
          value={t(`fhrMonitor.variabilityValues.${summary.variability}`)}
        />
        <InfoField label={t("clinician.statusBar.hrNow")} value={`${Math.round(currentFhr)} bpm`} />
        {showSqi && <InfoField label={t("clinician.statusBar.sqi")} value={`${sqiPercent}%`} />}
        <InfoField label={t("clinician.statusBar.paperSpeed")} value={`${paperSpeed} cm/min`} />
        <InfoField
          label={t("clinician.statusBar.device")}
          value={formatDevice(device)}
        />
      </div>
    </div>
  );
}

function InfoField({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs uppercase tracking-wide text-[var(--color-text-tertiary)]">{label}</div>
      <div className="font-semibold text-[var(--color-text-primary)]">{value}</div>
    </div>
  );
}

function formatDevice(device: DeviceInfo | null): string {
  if (!device) {
    return "—";
  }
  const segments = [device.make, device.model, device.fw].filter(Boolean);
  return segments.join(" · ");
}
