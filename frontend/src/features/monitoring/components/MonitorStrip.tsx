import { useEffect, useMemo, useRef, type CSSProperties, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import {
  type MonitoringDataset,
  type MonitoringEvent,
  type MonitoringSummary,
  type TachysystoleWindow,
} from "../model";
import type { TimelineAnalysis } from "../lib";
import { useSettings } from "../../../shared/providers/settings";

interface MonitorStripProps {
  dataset: MonitoringDataset;
  summary: MonitoringSummary;
  analysis: TimelineAnalysis;
  selectedEvent?: MonitoringEvent | null;
  manualMarks?: MonitoringEvent[];
}

const FHR_MIN = 30;
const FHR_MAX = 240;
const UC_MIN = 0;
const UC_MAX = 100;
const DEFAULT_MIN_LABEL_WIDTH_PERCENT = 1.5;
const EDGE_LABEL_CLAMP_PERCENT = 5;
const EDGE_LABEL_PADDING_PX = 4;
const GRID_FONT = "12px 'Inter', 'Segoe UI', Roboto, sans-serif";
const GRID_TEXT_COLOR = "#8c7531";
const GRID_AXIS_PADDING = 6;

export function MonitorStrip({ dataset, summary, analysis, selectedEvent, manualMarks = [] }: MonitorStripProps) {
  const { t } = useTranslation();
  const {
    settings: { overlays },
  } = useSettings();
  const fhrGridRef = useRef<HTMLCanvasElement>(null);
  const fhrTraceRef = useRef<HTMLCanvasElement>(null);
  const ucGridRef = useRef<HTMLCanvasElement>(null);
  const ucTraceRef = useRef<HTMLCanvasElement>(null);
  const fhrContainerRef = useRef<HTMLDivElement>(null);
  const ucContainerRef = useRef<HTMLDivElement>(null);

  const durationSeconds = analysis.durationSeconds;
  const baselinePercent = valueToPercent(summary.baseline, FHR_MIN, FHR_MAX);
  const selectedTimestamp = selectedEvent?.timestamp ?? null;
  const tachysystoleWindow: TachysystoleWindow | null = analysis.tachysystoleWindows.at(-1) ?? null;

  const overlayLabels = useMemo(
    () => ({
      acceleration: {
        short: t("clinician.overlays.accelerationShort"),
        full: t("clinician.overlays.acceleration"),
      },
      deceleration: {
        short: t("clinician.overlays.decelerationShort"),
        full: t("clinician.overlays.deceleration"),
      },
      contraction: {
        short: t("clinician.overlays.contractionShort"),
        full: t("clinician.overlays.contraction"),
      },
      tachysystole: {
        short: t("clinician.overlays.tachysystoleShort"),
        full: t("clinician.overlays.tachysystole"),
      },
    }),
    [t],
  );

  useCanvasDrawing({
    containerRef: fhrContainerRef,
    gridRef: fhrGridRef,
    traceRef: fhrTraceRef,
    drawGrid: (ctx, width, height) => drawFhrGrid(ctx, width, height, durationSeconds),
    drawTrace: (ctx, width, height) =>
      drawTrace(ctx, width, height, dataset.fetalHeartRate, FHR_MIN, FHR_MAX, durationSeconds, getCssVariable("--color-fhr-line", "#d81b60")),
  });

  useCanvasDrawing({
    containerRef: ucContainerRef,
    gridRef: ucGridRef,
    traceRef: ucTraceRef,
    drawGrid: (ctx, width, height) => drawUcGrid(ctx, width, height, durationSeconds),
    drawTrace: (ctx, width, height) =>
      drawTrace(ctx, width, height, dataset.uterineContraction, UC_MIN, UC_MAX, durationSeconds, getCssVariable("--color-uc-line", "#2f7dd9"), true),
  });

  const manualMarkers = useMemo(
    () => manualMarks.filter((event) => event.type === "mark"),
    [manualMarks],
  );

  const showAccelerations = overlays.accelerations;
  const showDecelerations = overlays.decelerations;
  const showBaseline = overlays.baseline;
  const showEvents = overlays.events;

  return (
    <div className="flex flex-col" style={{ gap: "var(--section-gap)" }}>
      <section
        ref={fhrContainerRef}
        className="relative h-[360px] overflow-hidden rounded-lg border border-[var(--color-border)] bg-[#fffdf5]"
      >
        <canvas ref={fhrGridRef} className="absolute inset-0 h-full w-full" />
        <canvas ref={fhrTraceRef} className="absolute inset-0 h-full w-full" />
        <div className="pointer-events-none absolute inset-0">
          {showAccelerations &&
            analysis.accelerationIntervals.map((interval) => (
              <IntervalHighlight
                key={`acc-${interval.start}-${interval.end}`}
                interval={interval}
                durationSeconds={durationSeconds}
                className="bg-green-400/20"
                label={overlayLabels.acceleration.short}
                fullLabel={overlayLabels.acceleration.full}
                position="top"
              />
            ))}
          {showDecelerations &&
            analysis.decelerationIntervals.map((interval) => (
              <IntervalHighlight
                key={`dec-${interval.start}-${interval.end}`}
                interval={interval}
                durationSeconds={durationSeconds}
                className="bg-red-500/20"
                label={overlayLabels.deceleration.short}
                fullLabel={overlayLabels.deceleration.full}
                position="bottom"
              />
            ))}
          {showBaseline && <BaselineIndicator baselinePercent={baselinePercent} value={summary.baseline} />}
          <VariabilityOverlay
            segments={analysis.variabilitySegments}
            durationSeconds={durationSeconds}
          />
          {showEvents && selectedTimestamp !== null && (
            <SelectionMarker
              timestamp={selectedTimestamp}
              durationSeconds={durationSeconds}
              label={selectedEvent?.label}
            />
          )}
          {showEvents &&
            manualMarkers.map((event) => (
              <ManualMarker key={event.id} event={event} durationSeconds={durationSeconds} />
            ))}
        </div>
        <div className="absolute right-3 top-3 rounded bg-white/80 px-2 py-1 text-xs font-semibold text-[var(--color-fhr-line)]">
          {t("clinician.labels.fhr")}
        </div>
      </section>

      <section
        ref={ucContainerRef}
        className="relative h-[180px] overflow-hidden rounded-lg border border-[var(--color-border)] bg-[#fffdf5]"
      >
        <canvas ref={ucGridRef} className="absolute inset-0 h-full w-full" />
        <canvas ref={ucTraceRef} className="absolute inset-0 h-full w-full" />
        <div className="pointer-events-none absolute inset-0">
          {analysis.contractionIntervals.map((interval) => (
            <IntervalHighlight
              key={`con-${interval.start}-${interval.end}`}
              interval={interval}
              durationSeconds={durationSeconds}
              className="bg-purple-400/20"
              label={overlayLabels.contraction.short}
              fullLabel={overlayLabels.contraction.full}
              position="bottom"
            />
          ))}
          {tachysystoleWindow && (
            <IntervalHighlight
              interval={tachysystoleWindow}
              durationSeconds={durationSeconds}
              className="bg-red-500/10"
              label={overlayLabels.tachysystole.short}
              fullLabel={overlayLabels.tachysystole.full}
              position="top"
              minLabelWidthPercent={4}
            />
          )}
          {showEvents && selectedTimestamp !== null && (
            <SelectionMarker
              timestamp={selectedTimestamp}
              durationSeconds={durationSeconds}
            />
          )}
        </div>
        {tachysystoleWindow && (
          <div className="absolute right-3 top-3 flex items-center gap-2 rounded bg-red-500/80 px-3 py-1 text-xs font-semibold text-white shadow">
            <span>{t("clinician.tachysystoleBadge.title")}</span>
            <span className="rounded bg-white/20 px-2 py-0.5">
              {t("clinician.tachysystoleBadge.rate", {
                rate: tachysystoleWindow.frequency.toFixed(1),
              })}
            </span>
          </div>
        )}
        <div className="absolute right-3 top-3 rounded bg-white/80 px-2 py-1 text-xs font-semibold text-[var(--color-uc-line)]">
          {t("clinician.labels.uc")}
        </div>
      </section>
    </div>
  );
}

function useCanvasDrawing({
  containerRef,
  gridRef,
  traceRef,
  drawGrid,
  drawTrace,
}: {
  containerRef: RefObject<HTMLDivElement>;
  gridRef: RefObject<HTMLCanvasElement>;
  traceRef: RefObject<HTMLCanvasElement>;
  drawGrid: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
  drawTrace: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
}) {
  useEffect(() => {
    const container = containerRef.current;
    const gridCanvas = gridRef.current;
    const traceCanvas = traceRef.current;
    if (!container || !gridCanvas || !traceCanvas) {
      return;
    }

    const gridContext = gridCanvas.getContext("2d");
    const traceContext = traceCanvas.getContext("2d");
    if (!gridContext || !traceContext) {
      return;
    }

    const render = () => {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width === 0 || height === 0) {
        return;
      }

      resizeCanvas(gridCanvas, gridContext, width, height);
      resizeCanvas(traceCanvas, traceContext, width, height);

      drawGrid(gridContext, width, height);
      drawTrace(traceContext, width, height);
    };

    render();
    const observer = new ResizeObserver(render);
    observer.observe(container);
    return () => observer.disconnect();
  }, [containerRef, drawGrid, drawTrace, gridRef, traceRef]);
}

function drawFhrGrid(ctx: CanvasRenderingContext2D, width: number, height: number, durationSeconds: number) {
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#fffdf5";
  ctx.fillRect(0, 0, width, height);

  const safeDuration = durationSeconds > 0 ? durationSeconds : 1;

  ctx.globalAlpha = 0.3;
  for (let value = FHR_MIN; value <= FHR_MAX; value += 10) {
    const y = valueToCoordinate(value, FHR_MIN, FHR_MAX, height);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.strokeStyle = value % 30 === 0 ? "#E6B317" : "#F0D88B";
    ctx.lineWidth = value % 30 === 0 ? 1 : 0.5;
    ctx.stroke();
  }

  ctx.globalAlpha = 0.25;
  const totalMinutes = Math.ceil(safeDuration / 60);
  for (let minute = 0; minute <= totalMinutes; minute += 1) {
    const seconds = Math.min(minute * 60, safeDuration);
    const x = (seconds / safeDuration) * width;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.strokeStyle = minute % 5 === 0 ? "#E6B317" : "#F0D88B";
    ctx.lineWidth = minute % 5 === 0 ? 1 : 0.5;
    ctx.stroke();
  }

  drawVerticalAxisLabels(ctx, height, FHR_MIN, FHR_MAX, 30, (value) => `${value}`);
  drawTimeAxisLabels(ctx, width, height, safeDuration);
  ctx.restore();
}

function drawUcGrid(ctx: CanvasRenderingContext2D, width: number, height: number, durationSeconds: number) {
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#fffdf5";
  ctx.fillRect(0, 0, width, height);

  const safeDuration = durationSeconds > 0 ? durationSeconds : 1;

  ctx.globalAlpha = 0.3;
  for (let value = UC_MIN; value <= UC_MAX; value += 5) {
    const y = valueToCoordinate(value, UC_MIN, UC_MAX, height);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.strokeStyle = value % 25 === 0 ? "#E6B317" : "#F0D88B";
    ctx.lineWidth = value % 25 === 0 ? 1 : 0.5;
    ctx.stroke();
  }

  ctx.globalAlpha = 0.25;
  const totalMinutes = Math.ceil(safeDuration / 60);
  for (let minute = 0; minute <= totalMinutes; minute += 1) {
    const seconds = Math.min(minute * 60, safeDuration);
    const x = (seconds / safeDuration) * width;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.strokeStyle = minute % 5 === 0 ? "#E6B317" : "#F0D88B";
    ctx.lineWidth = minute % 5 === 0 ? 1 : 0.5;
    ctx.stroke();
  }

  drawVerticalAxisLabels(ctx, height, UC_MIN, UC_MAX, 25, (value) => `${value}`);
  drawTimeAxisLabels(ctx, width, height, safeDuration);
  ctx.restore();
}

function drawVerticalAxisLabels(
  ctx: CanvasRenderingContext2D,
  height: number,
  minValue: number,
  maxValue: number,
  majorStep: number,
  format: (value: number) => string,
) {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.font = GRID_FONT;
  ctx.fillStyle = GRID_TEXT_COLOR;
  ctx.textAlign = "left";

  for (let value = minValue; value <= maxValue; value += majorStep) {
    const y = valueToCoordinate(value, minValue, maxValue, height);
    const isTop = value === maxValue;
    const isBottom = value === minValue;
    ctx.textBaseline = isTop ? "top" : isBottom ? "bottom" : "middle";
    const offset = isTop ? GRID_AXIS_PADDING : isBottom ? -GRID_AXIS_PADDING : 0;
    ctx.fillText(format(value), GRID_AXIS_PADDING, y + offset);
  }

  ctx.restore();
}

function drawTimeAxisLabels(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  durationSeconds: number,
) {
  const safeDuration = durationSeconds > 0 ? durationSeconds : 1;
  const totalMinutes = Math.ceil(safeDuration / 60);
  if (totalMinutes === 0) {
    return;
  }

  const step = totalMinutes > 120 ? 15 : totalMinutes > 60 ? 10 : totalMinutes > 30 ? 5 : 1;

  ctx.save();
  ctx.globalAlpha = 1;
  ctx.font = GRID_FONT;
  ctx.fillStyle = GRID_TEXT_COLOR;
  ctx.textBaseline = "bottom";

  for (let minute = 0; minute <= totalMinutes; minute += step) {
    const seconds = Math.min(minute * 60, safeDuration);
    const x = (seconds / safeDuration) * width;
    const label = minute.toString().padStart(2, "0");
    const isFirst = minute === 0;
    const isLast = seconds === safeDuration;
    ctx.textAlign = isFirst ? "left" : isLast ? "right" : "center";
    ctx.fillText(label, x, height - GRID_AXIS_PADDING);
  }

  ctx.restore();
}

function drawTrace(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  data: readonly number[],
  minValue: number,
  maxValue: number,
  durationSeconds: number,
  strokeStyle: string,
  fill = false,
) {
  ctx.save();
  ctx.clearRect(0, 0, width, height);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = strokeStyle;

  const totalSamples = data.length;
  const step = Math.max(1, Math.floor(totalSamples / (width * 1.5)));

  ctx.beginPath();
  for (let index = 0; index < totalSamples; index += step) {
    const time = (index / totalSamples) * durationSeconds;
    const x = (time / durationSeconds) * width;
    const value = data[index];
    const y = valueToCoordinate(value, minValue, maxValue, height);
    if (index === 0) {
      ctx.moveTo(x, y);
    } else {
      ctx.lineTo(x, y);
    }
  }
  ctx.stroke();

  if (fill) {
    ctx.lineTo(width, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = strokeStyle;
    ctx.fill();
  }

  ctx.restore();
}

function resizeCanvas(canvas: HTMLCanvasElement, ctx: CanvasRenderingContext2D, width: number, height: number) {
  const ratio = window.devicePixelRatio || 1;
  canvas.width = Math.floor(width * ratio);
  canvas.height = Math.floor(height * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function valueToCoordinate(value: number, min: number, max: number, height: number): number {
  const clamped = Math.max(min, Math.min(max, value));
  const percent = (clamped - min) / (max - min);
  return height - percent * height;
}

function valueToPercent(value: number, min: number, max: number): number {
  return ((Math.max(min, Math.min(max, value)) - min) / (max - min)) * 100;
}

function getCssVariable(variableName: string, fallback: string): string {
  if (typeof window === "undefined") {
    return fallback;
  }
  const value = getComputedStyle(document.documentElement).getPropertyValue(variableName);
  return value.trim() || fallback;
}

function IntervalHighlight({
  interval,
  durationSeconds,
  className,
  label,
  fullLabel,
  position,
  minLabelWidthPercent = DEFAULT_MIN_LABEL_WIDTH_PERCENT,
}: {
  interval: { start: number; end: number };
  durationSeconds: number;
  className: string;
  label: string;
  fullLabel?: string;
  position: "top" | "bottom";
  minLabelWidthPercent?: number;
}) {
  const safeDuration = durationSeconds > 0 ? durationSeconds : 1;
  const widthPercent = Math.max(0, ((interval.end - interval.start) / safeDuration) * 100);
  const leftPercent = Math.max(0, (interval.start / safeDuration) * 100);
  const centerPercent = leftPercent + widthPercent / 2;
  const showLabel = Boolean(label) && widthPercent >= minLabelWidthPercent;
  const labelPositionStyle = computeLabelPosition(centerPercent);

  return (
    <div
      className={`pointer-events-none absolute inset-y-0 min-w-[2px] ${className}`}
      style={{ left: `${leftPercent}%`, width: `${widthPercent}%` }}
    >
      {showLabel ? (
        <span
          title={fullLabel ?? label}
          className={`pointer-events-none absolute ${
            position === "top" ? "top-1" : "bottom-1"
          } whitespace-nowrap rounded bg-white/90 px-1.5 py-0.5 text-[9px] font-semibold leading-none text-[var(--color-text-secondary)] shadow-sm`}
          style={labelPositionStyle}
        >
          {label}
        </span>
      ) : null}
    </div>
  );
}

function BaselineIndicator({ baselinePercent, value }: { baselinePercent: number; value: number }) {
  const offsetPercent = 100 - baselinePercent;
  const labelClass = offsetPercent <= 8 ? "top-1" : "-top-3";
  return (
    <div
      className="absolute left-0 right-0 border-t-2 border-dashed border-[var(--color-fhr-line)]"
      style={{ top: `${100 - baselinePercent}%` }}
    >
      <span
        className={`absolute right-2 ${labelClass} whitespace-nowrap rounded bg-white/85 px-2 py-0.5 text-[10px] font-semibold text-[var(--color-fhr-line)] shadow-sm`}
      >
        {value} bpm
      </span>
    </div>
  );
}

function VariabilityOverlay({
  segments,
  durationSeconds,
}: {
  segments: TimelineAnalysis["variabilitySegments"];
  durationSeconds: number;
}) {
  const { t } = useTranslation();
  const safeDuration = durationSeconds > 0 ? durationSeconds : 1;
  return (
    <>
      {segments.map((segment) => {
        const leftPercent = Math.max(0, (segment.start / safeDuration) * 100);
        const widthPercent = Math.max(0, ((segment.end - segment.start) / safeDuration) * 100);
        const centerPercent = leftPercent + widthPercent / 2;
        const tone = variabilityTone(segment.classification);
        const shortLabel = t(`fhrMonitor.variabilityShort.${segment.classification}`);
        const fullLabel = t(`fhrMonitor.variabilityValues.${segment.classification}`);
        if (!shortLabel || widthPercent < 1) {
          return null;
        }

        return (
          <div
            key={`var-${segment.start}-${segment.end}`}
            className="pointer-events-none absolute top-2"
            style={{ left: `${leftPercent}%`, width: `${widthPercent}%` }}
          >
            <span
              title={fullLabel}
              className={`pointer-events-none absolute top-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-semibold leading-none shadow-sm ${tone}`}
              style={computeLabelPosition(centerPercent)}
            >
              {shortLabel}
            </span>
          </div>
        );
      })}
    </>
  );
}

function computeLabelPosition(centerPercent: number): CSSProperties {
  if (!Number.isFinite(centerPercent)) {
    return { left: "50%", transform: "translateX(-50%)" };
  }
  if (centerPercent <= EDGE_LABEL_CLAMP_PERCENT) {
    return { left: `${EDGE_LABEL_PADDING_PX}px` };
  }
  if (centerPercent >= 100 - EDGE_LABEL_CLAMP_PERCENT) {
    return { right: `${EDGE_LABEL_PADDING_PX}px` };
  }
  return { left: "50%", transform: "translateX(-50%)" };
}

function variabilityTone(classification: string): string {
  switch (classification) {
    case "absent":
      return "border border-rose-400 bg-white text-rose-700";
    case "minimal":
      return "border border-amber-400 bg-white text-amber-700";
    case "marked":
      return "border border-sky-400 bg-white text-sky-700";
    default:
      return "border border-emerald-400 bg-white text-emerald-700";
  }
}

function SelectionMarker({
  timestamp,
  durationSeconds,
  label,
}: {
  timestamp: number;
  durationSeconds: number;
  label?: string;
}) {
  const markerPercent = clampPercent((timestamp / (durationSeconds > 0 ? durationSeconds : 1)) * 100);
  return (
    <div className="pointer-events-none absolute inset-0">
      <div className="absolute inset-y-0" style={{ left: `${markerPercent}%` }}>
        <div className="absolute inset-y-0 border-l-2 border-[var(--color-interactive-primary)]" />
      </div>
      {label ? (
        <div
          className="absolute top-2 z-30 whitespace-nowrap rounded bg-[var(--color-interactive-primary)] px-2 py-0.5 text-[10px] font-semibold text-white shadow"
          style={computeAbsoluteLabelPosition(markerPercent)}
        >
          {label}
        </div>
      ) : null}
    </div>
  );
}

function ManualMarker({ event, durationSeconds }: { event: MonitoringEvent; durationSeconds: number }) {
  const markerPercent = clampPercent((event.timestamp / (durationSeconds > 0 ? durationSeconds : 1)) * 100);
  const labelStyle = computeAbsoluteLabelPosition(markerPercent);
  return (
    <div className="pointer-events-none absolute inset-0">
      <div className="absolute inset-y-0" style={{ left: `${markerPercent}%` }}>
        <div className="absolute top-8 left-0 h-0 w-0 -translate-x-1/2 border-l-[6px] border-r-[6px] border-b-[8px] border-l-transparent border-r-transparent border-b-[var(--color-interactive-primary)]" />
      </div>
      <span
        className="absolute top-2 z-20 whitespace-nowrap rounded bg-[var(--color-interactive-primary)] px-2 py-0.5 text-[10px] font-semibold text-white shadow"
        style={labelStyle}
      >
        {event.label}
      </span>
    </div>
  );
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(100, value));
}

function computeAbsoluteLabelPosition(centerPercent: number): CSSProperties {
  if (!Number.isFinite(centerPercent)) {
    return { left: "50%", transform: "translateX(-50%)" };
  }
  if (centerPercent <= EDGE_LABEL_CLAMP_PERCENT) {
    return { left: `${EDGE_LABEL_PADDING_PX}px` };
  }
  if (centerPercent >= 100 - EDGE_LABEL_CLAMP_PERCENT) {
    return { right: `${EDGE_LABEL_PADDING_PX}px` };
  }
  return { left: `${centerPercent}%`, transform: "translateX(-50%)" };
}
