import { InfoIcon } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import { useSettings } from "../../../shared/providers/settings";
import type {
  MonitoringDataset,
  MonitoringSummary,
  PaperSpeed,
} from "../model";
import { useElementSize } from "../../hooks/useElementSize";
import {
  CANVAS_BACKGROUND,
  DEFAULT_VISIBLE_MINUTES,
  FHR_GRID_LINES,
  SAMPLES_PER_SECOND,
  UC_GRID_LINES,
} from "./fhr-monitor/constants";
import {
  buildChartData,
  classifyFigo,
  createTimeMarkers,
} from "./fhr-monitor/chartData";
import {
  drawFhrChart,
  drawUcChart,
  getCanvasTheme,
} from "./fhr-monitor/canvas";
import { useMonitorInteraction } from "./fhr-monitor/hooks/useMonitorInteraction";
import type { InteractionPoint } from "./fhr-monitor/types";
import { clamp, formatSecondsToClock } from "./fhr-monitor/utils";
import { ActionButton, AxisLabels, DataPoint } from "./fhr-monitor/ui";

interface FHRMonitorProps {
  dataset: MonitoringDataset;
  paperSpeed: PaperSpeed;
  summary: MonitoringSummary;
}

export function FHRMonitor({ dataset, paperSpeed, summary }: FHRMonitorProps) {
  const { t } = useTranslation();
  const {
    settings: { overlays },
  } = useSettings();
  const [showFigoInfo, setShowFigoInfo] = useState(false);
  const [pdfExported, setPdfExported] = useState(false);
  const [isReplaying, setIsReplaying] = useState(false);

  const fhrCanvasRef = useRef<HTMLCanvasElement>(null);
  const ucCanvasRef = useRef<HTMLCanvasElement>(null);
  const [fhrContainerRef, fhrSize] = useElementSize<HTMLDivElement>();
  const [ucContainerRef, ucSize] = useElementSize<HTMLDivElement>();

  const baseVisibleMinutes = useMemo(() => Math.max(5, DEFAULT_VISIBLE_MINUTES / paperSpeed), [paperSpeed]);
  const baseVisibleDuration = baseVisibleMinutes * 60;
  const chartData = useMemo(() => buildChartData(dataset), [dataset]);
  const totalDuration = chartData.length > 0 ? chartData[chartData.length - 1].time : 0;
  const maxViewDuration = useMemo(
    () => Math.max(baseVisibleDuration * 4, totalDuration || baseVisibleDuration),
    [baseVisibleDuration, totalDuration],
  );
  const minViewDuration = useMemo(() => Math.min(60, maxViewDuration), [maxViewDuration]);

  const [viewport, setViewport] = useState(() => {
    const initialDuration = clamp(baseVisibleDuration, minViewDuration, maxViewDuration);
    const initialStart = Math.max(totalDuration - initialDuration, 0);
    return { start: initialStart, duration: initialDuration };
  });
  const [userAdjustedViewport, setUserAdjustedViewport] = useState(false);

  useEffect(() => {
    setViewport((previous) => {
      const clampedDuration = clamp(previous.duration, minViewDuration, maxViewDuration);
      const maxStart = Math.max(totalDuration - clampedDuration, 0);
      const clampedStart = clamp(previous.start, 0, maxStart);
      if (clampedDuration === previous.duration && clampedStart === previous.start) {
        return previous;
      }
      return { start: clampedStart, duration: clampedDuration };
    });
  }, [maxViewDuration, minViewDuration, totalDuration]);

  useEffect(() => {
    if (userAdjustedViewport) {
      return;
    }
    const defaultDuration = clamp(baseVisibleDuration, minViewDuration, maxViewDuration);
    const defaultStart = Math.max(totalDuration - defaultDuration, 0);
    setViewport((previous) => {
      if (previous.duration === defaultDuration && previous.start === defaultStart) {
        return previous;
      }
      return { start: defaultStart, duration: defaultDuration };
    });
  }, [baseVisibleDuration, maxViewDuration, minViewDuration, totalDuration, userAdjustedViewport]);

  useEffect(() => {
    setUserAdjustedViewport(false);
  }, [paperSpeed]);

  const viewEnd = viewport.start + viewport.duration;
  const visibleData = useMemo(() => {
    if (chartData.length === 0) {
      return [];
    }
    const startIndex = Math.max(0, Math.floor(viewport.start * SAMPLES_PER_SECOND) - 1);
    const endIndex = Math.min(chartData.length, Math.ceil(viewEnd * SAMPLES_PER_SECOND) + 1);
    return chartData.slice(startIndex, endIndex);
  }, [chartData, viewEnd, viewport.start]);

  const visibleMinutes = viewport.duration / 60;
  const xDomain = useMemo(() => [viewport.start, viewEnd] as const, [viewEnd, viewport.start]);
  const startTime = xDomain[0];
  const timeMarkers = useMemo(() => createTimeMarkers(visibleMinutes), [visibleMinutes]);
  const figo = useMemo(() => classifyFigo(summary, dataset), [summary, dataset]);

  const handlePanViewport = useCallback(
    (deltaSeconds: number) => {
      if (!Number.isFinite(deltaSeconds) || deltaSeconds === 0) {
        return;
      }
      setViewport((previous) => {
        const maxStart = Math.max(totalDuration - previous.duration, 0);
        const nextStart = clamp(previous.start + deltaSeconds, 0, maxStart);
        if (nextStart === previous.start) {
          return previous;
        }
        return { ...previous, start: nextStart };
      });
      setUserAdjustedViewport(true);
    },
    [totalDuration],
  );

  const handleZoomViewport = useCallback(
    (scaleFactor: number, anchorTime: number) => {
      if (!Number.isFinite(scaleFactor) || scaleFactor <= 0) {
        return;
      }
      if (Math.abs(scaleFactor - 1) < 0.001) {
        return;
      }
      setViewport((previous) => {
        const nextDuration = clamp(previous.duration * scaleFactor, minViewDuration, maxViewDuration);
        const boundedAnchor = Number.isFinite(anchorTime)
          ? clamp(anchorTime, 0, totalDuration)
          : clamp(previous.start + previous.duration / 2, 0, totalDuration);
        const anchorProgress = previous.duration === 0
          ? 0
          : clamp((boundedAnchor - previous.start) / previous.duration, 0, 1);
        const maxStart = Math.max(totalDuration - nextDuration, 0);
        const nextStart = clamp(boundedAnchor - anchorProgress * nextDuration, 0, maxStart);
        if (nextDuration === previous.duration && nextStart === previous.start) {
          return previous;
        }
        return { start: nextStart, duration: nextDuration };
      });
      setUserAdjustedViewport(true);
    },
    [maxViewDuration, minViewDuration, totalDuration],
  );

  const {
    interaction,
    eventMarkers,
    eventMarked,
    markEventAtTime,
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    handlePointerLeave,
    handleWheel,
  } = useMonitorInteraction({
    data: visibleData,
    xDomain,
    fhrCanvasRef,
    ucCanvasRef,
    onPan: handlePanViewport,
    onZoom: handleZoomViewport,
  });

  const fhrInteractionPoint = useMemo<InteractionPoint | null>(() => {
    if (!interaction) {
      return null;
    }
    return {
      time: interaction.time,
      value: interaction.fetalHeartRate,
    };
  }, [interaction]);

  const ucInteractionPoint = useMemo<InteractionPoint | null>(() => {
    if (!interaction) {
      return null;
    }
    return {
      time: interaction.time,
      value: interaction.uterineContraction,
    };
  }, [interaction]);

  const tooltipLeft = useMemo(() => {
    if (!interaction || fhrSize.width <= 0) {
      return 0;
    }
    const px = interaction.xProgress * fhrSize.width;
    const edgePadding = Math.min(120, fhrSize.width / 4);
    const min = edgePadding;
    const max = Math.max(fhrSize.width - edgePadding, edgePadding);
    return clamp(px, min, max);
  }, [interaction, fhrSize.width]);

  const handleMarkEvent = useCallback(() => {
    const lastPoint = visibleData[visibleData.length - 1];
    markEventAtTime(lastPoint?.time);
  }, [markEventAtTime, visibleData]);

  const handleExportPdf = useCallback(() => {
    setPdfExported(true);
    window.setTimeout(() => setPdfExported(false), 2000);
  }, []);

  const handleReplay = useCallback(() => {
    setIsReplaying(true);
    window.setTimeout(() => setIsReplaying(false), 5000);
  }, []);

  useEffect(() => {
    if (!fhrCanvasRef.current || fhrSize.width === 0 || fhrSize.height === 0) {
      return;
    }
    const theme = getCanvasTheme();
    drawFhrChart({
      canvas: fhrCanvasRef.current,
      dimensions: fhrSize,
      data: visibleData,
      xDomain,
      visibleMinutes,
      timeMarkers,
      showBaseline: overlays.baseline,
      baseline: summary.baseline,
      showSqi: overlays.sqi,
      theme,
      highlightLine: isReplaying,
      interaction: fhrInteractionPoint,
      eventMarkers,
    });
  }, [
    eventMarkers,
    fhrCanvasRef,
    fhrInteractionPoint,
    fhrSize,
    isReplaying,
    overlays.baseline,
    overlays.sqi,
    summary.baseline,
    timeMarkers,
    visibleData,
    visibleMinutes,
    xDomain,
  ]);

  useEffect(() => {
    if (!ucCanvasRef.current || ucSize.width === 0 || ucSize.height === 0) {
      return;
    }
    const theme = getCanvasTheme();
    drawUcChart({
      canvas: ucCanvasRef.current,
      dimensions: ucSize,
      data: visibleData,
      xDomain,
      visibleMinutes,
      timeMarkers,
      startTime,
      theme,
      highlightLine: isReplaying,
      interaction: ucInteractionPoint,
      eventMarkers,
    });
  }, [
    eventMarkers,
    isReplaying,
    startTime,
    timeMarkers,
    ucCanvasRef,
    ucInteractionPoint,
    ucSize,
    visibleData,
    visibleMinutes,
    xDomain,
  ]);

  return (
    <div className="flex h-full flex-col">
      <div className="mb-2 flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center">
          <h2 className="whitespace-nowrap text-lg font-bold text-high-contrast">{t("fhrMonitor.title")}</h2>
          <div
            className="ml-2 flex cursor-pointer items-center"
            onMouseEnter={() => setShowFigoInfo(true)}
            onMouseLeave={() => setShowFigoInfo(false)}
          >
            <InfoIcon className="h-4 w-4 text-[var(--color-text-secondary)]" />
            <div
              className="ml-1 rounded-full px-2 py-0.5 text-xs font-semibold"
              style={{
                backgroundColor: figo.color,
                color: "white",
              }}
            >
              {t("fhrMonitor.acogCategory")} {figo.category}
            </div>
            {showFigoInfo && (
              <div className="absolute z-10 mt-8 max-w-xs rounded-md border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-3 shadow-lg">
                <h4 className="mb-1 font-semibold">
                  {t("fhrMonitor.acogCategory")} {figo.category}
                </h4>
                <p className="text-xs">
                  {figo.category === "I"
                    ? t("fhrMonitor.normalDesc")
                    : figo.category === "II"
                      ? t("fhrMonitor.indeterminateDesc")
                      : t("fhrMonitor.abnormalDesc")}
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 text-sm">
          <DataPoint label={t("fhrMonitor.baseline")} value={summary.baseline} />
          <DataPoint
            label={t("fhrMonitor.variability")}
            value={t(`fhrMonitor.variabilityValues.${summary.variability}`)}
          />
          <DataPoint
            label={t("fhrMonitor.accelerations")}
            value={summary.hasAccelerations ? t("fhrMonitor.present") : t("fhrMonitor.absent")}
          />
          <DataPoint label={t("fhrMonitor.decelerations")} value={summary.decelerationType} />
        </div>
      </div>

      <div className="flex min-h-[600px] flex-1 flex-col rounded border border-[var(--color-border)] bg-[var(--color-bg-secondary)]">
        <div className="relative h-2/3 border-b border-[var(--color-border)]" style={{ backgroundColor: CANVAS_BACKGROUND }}>
          <AxisLabels values={FHR_GRID_LINES} />
          <div className="h-full pl-8">
            <div className="relative h-full w-full" ref={fhrContainerRef}>
              <canvas ref={fhrCanvasRef} className="block h-full w-full" />
              <div
                role="presentation"
                className="absolute inset-0 cursor-crosshair touch-pan-y"
                onPointerDown={(event) => handlePointerDown(event, "fhr")}
                onPointerMove={(event) => handlePointerMove(event, "fhr")}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
                onPointerLeave={handlePointerLeave}
                onWheel={(event) => handleWheel(event, "fhr")}
              />
              {interaction && (
                <div
                  className="pointer-events-none absolute top-2 z-10 max-w-[320px] -translate-x-1/2 transform whitespace-nowrap rounded-md border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-3 py-1 text-xs text-[var(--color-text-primary)] shadow-sm"
                  style={{ left: `${tooltipLeft}px` }}
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-semibold text-[var(--color-text-primary)]">
                      {formatSecondsToClock(interaction.time)}
                    </span>
                    <span className="font-semibold text-[var(--color-fhr-line)]">
                      {Math.round(interaction.fetalHeartRate)} bpm
                    </span>
                    <span className="font-semibold text-[var(--color-uc-line)]">
                      {Math.round(interaction.uterineContraction)} mmHg
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
          <div className="absolute right-2 top-2 rounded border border-[var(--color-fhr-line)] bg-[var(--color-bg-secondary)] px-2 py-1 text-xs font-bold text-[var(--color-fhr-line)]">
            FHR (bpm)
          </div>
          {overlays.sqi && (
            <div className="absolute bottom-2 left-10 flex items-center rounded border border-[var(--color-border)] bg-[var(--color-bg-secondary)] px-2 py-1 text-xs">
              <div className="mr-1 h-2 w-2 rounded-full bg-green-500" />
              <span className="font-medium">{t("fhrMonitor.sqi")}: 96%</span>
            </div>
          )}
        </div>

        <div className="relative h-1/3" style={{ backgroundColor: CANVAS_BACKGROUND }}>
          <AxisLabels values={UC_GRID_LINES} />
          <div className="h-full pl-8">
            <div className="relative h-full w-full" ref={ucContainerRef}>
              <canvas ref={ucCanvasRef} className="block h-full w-full" />
              <div
                role="presentation"
                className="absolute inset-0 cursor-crosshair touch-pan-y"
                onPointerDown={(event) => handlePointerDown(event, "uc")}
                onPointerMove={(event) => handlePointerMove(event, "uc")}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
                onPointerLeave={handlePointerLeave}
                onWheel={(event) => handleWheel(event, "uc")}
              />
            </div>
          </div>
          <div className="absolute right-2 top-2 rounded border border-[var(--color-uc-line)] bg-[var(--color-bg-secondary)] px-2 py-1 text-xs font-bold text-[var(--color-uc-line)]">
            UC (mmHg)
          </div>
        </div>
      </div>

      <div className="mt-2 flex items-center justify-between text-sm text-[var(--color-text-secondary)]">
        <div>
          {t("fhrMonitor.paperSpeed")}: <span className="font-semibold">{paperSpeed} cm/min</span>
          <span className="ml-2 text-xs">({t("fhrMonitor.figoStandard")})</span>
        </div>
        <div className="flex items-center">
          <ActionButton
            label={t("fhrMonitor.markEvent")}
            active={eventMarked}
            activeClass="bg-yellow-100 text-yellow-800 border-yellow-500"
            onClick={handleMarkEvent}
          />
          <ActionButton
            label={t("fhrMonitor.exportPDF")}
            active={pdfExported}
            activeClass="bg-green-100 text-green-800 border-green-500"
            onClick={handleExportPdf}
          />
          <ActionButton
            label={t("fhrMonitor.replay")}
            active={isReplaying}
            activeClass="bg-blue-100 text-blue-800 border-blue-500"
            onClick={handleReplay}
            disabled={isReplaying}
            prefix={isReplaying ? "⟳ " : ""}
          />
        </div>
        <div>Time (s)</div>
      </div>

      {pdfExported && (
        <div className="fixed bottom-4 right-4 z-50 animate-pulse rounded-md border border-green-500 bg-green-100 px-4 py-2 text-green-800 shadow-lg">
          {t("fhrMonitor.pdfExportStarted")}
        </div>
      )}
    </div>
  );
}
