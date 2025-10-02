import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { MonitoringEvent, MonitoringEventType } from "../model";

interface EventLaneProps {
  events: MonitoringEvent[];
  durationSeconds: number;
  selectedEventId?: string | null;
  onSelect?: (event: MonitoringEvent) => void;
}

const EVENT_COLORS: Record<MonitoringEventType, string> = {
  alarm: "bg-red-500",
  deceleration: "bg-amber-500",
  contraction: "bg-purple-500",
  acceleration: "bg-green-500",
  mark: "bg-blue-500",
};

export function EventLane({ events, durationSeconds, selectedEventId, onSelect }: EventLaneProps) {
  const { t } = useTranslation();
  const sortedEvents = useMemo(
    () => [...events].sort((left, right) => left.timestamp - right.timestamp),
    [events],
  );

  const tickCount = Math.max(1, Math.ceil(durationSeconds / 600));

  return (
    <div className="panel rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-sm">
      <div className="mb-2 flex items-center justify-between text-xs text-[var(--color-text-secondary)]">
        <span>{formatTime(0)}</span>
        <span>{formatTime(durationSeconds)}</span>
      </div>
      <div className="relative h-12 rounded bg-[var(--color-bg-tertiary)]">
        <div className="absolute inset-y-3 left-2 right-2 rounded border border-dashed border-[var(--color-border)]" />
        {Array.from({ length: tickCount + 1 }).map((_, index) => {
          const leftPercent = (index / tickCount) * 100;
          return (
            <div
              key={`tick-${index}`}
              className="absolute inset-y-2 border-l border-[var(--color-border)]"
              style={{ left: `${leftPercent}%` }}
            />
          );
        })}
        {sortedEvents.map((event) => {
          const leftPercent = (event.timestamp / durationSeconds) * 100;
          const color = EVENT_COLORS[event.type];
          const isSelected = event.id === selectedEventId;
          return (
            <button
              key={event.id}
              type="button"
              className={`group absolute top-1/2 -translate-y-1/2 translate-x-[-50%] rounded-full focus:outline-none ${
                isSelected ? "scale-110" : ""
              }`}
              style={{ left: `${leftPercent}%` }}
              onClick={() => onSelect?.(event)}
              aria-label={event.label}
            >
              <span
                className={`block h-3 w-3 rounded-full border border-white shadow ${color}`}
                aria-hidden
              />
              <span className="absolute left-1/2 top-5 hidden -translate-x-1/2 whitespace-nowrap rounded bg-[var(--color-bg-secondary)] px-2 py-1 text-[10px] text-[var(--color-text-secondary)] shadow group-hover:block">
                {event.label}
              </span>
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap gap-3 text-xs text-[var(--color-text-secondary)]">
        {(
          ["alarm", "deceleration", "contraction", "acceleration", "mark"] as MonitoringEventType[]
        ).map((type) => (
          <span key={type} className="flex items-center gap-2">
            <span className={`h-2 w-8 rounded ${EVENT_COLORS[type]}`} aria-hidden />
            <span>{t(`clinician.eventLane.${type}`)}</span>
          </span>
        ))}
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
