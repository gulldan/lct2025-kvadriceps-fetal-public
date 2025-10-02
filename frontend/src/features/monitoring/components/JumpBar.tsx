import { useTranslation } from "react-i18next";
import type { MonitoringEvent, MonitoringEventType } from "../model";

interface JumpBarProps {
  lastAlarm?: MonitoringEvent | null;
  lastDeceleration?: MonitoringEvent | null;
  lastContraction?: MonitoringEvent | null;
  onJump: (event: MonitoringEvent) => void;
  activeType: MonitoringEventType | null;
  onCycle?: () => void;
}

export function JumpBar({
  lastAlarm,
  lastDeceleration,
  lastContraction,
  onJump,
  activeType,
  onCycle,
}: JumpBarProps) {
  const { t } = useTranslation();

  const entries: { type: MonitoringEventType; label: string; event: MonitoringEvent | null }[] = [
    { type: "alarm", label: t("clinician.jumpBar.alarm"), event: lastAlarm ?? null },
    { type: "deceleration", label: t("clinician.jumpBar.deceleration"), event: lastDeceleration ?? null },
    { type: "contraction", label: t("clinician.jumpBar.contraction"), event: lastContraction ?? null },
  ];

  return (
    <div className="panel rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-sm">
      <div className="mb-2 flex items-center justify-between text-sm font-semibold text-[var(--color-text-primary)]">
        <span>{t("clinician.jumpBar.title")}</span>
        {onCycle && (
          <button
            type="button"
            onClick={onCycle}
            className="rounded bg-[var(--color-bg-tertiary)] px-2 py-1 text-xs font-semibold text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-tertiary)]/70"
            aria-label={t("clinician.jumpBar.cycle")}
          >
            J
          </button>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {entries.map(({ type, label, event }) => {
          const isActive = activeType === type;
          return (
            <button
              key={type}
              type="button"
              disabled={!event}
              onClick={() => event && onJump(event)}
              className={`flex items-center gap-2 rounded border px-3 py-1 text-xs transition-colors ${
                event
                  ? isActive
                    ? "border-[var(--color-interactive-primary)] bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)]"
                    : "border-[var(--color-border)] text-[var(--color-text-secondary)] hover:border-[var(--color-interactive-primary)]"
                  : "cursor-not-allowed border-dashed border-[var(--color-border)] text-[var(--color-text-tertiary)]"
              }`}
            >
              <span>{label}</span>
              <span className="font-semibold">
                {event ? formatTime(event.timestamp) : t("clinician.jumpBar.none")}
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-2 text-xs text-[var(--color-text-tertiary)]">
        {t("clinician.jumpBar.hotkeys")}
      </div>
    </div>
  );
}

function formatTime(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const seconds = Math.floor(totalSeconds % 60)
    .toString()
    .padStart(2, "0");
  return `${minutes}:${seconds}`;
}
