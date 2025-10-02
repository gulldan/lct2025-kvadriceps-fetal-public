import {
  BASELINE_COLOR,
  CANVAS_BACKGROUND,
  FHR_GRID_LINES,
  MAJOR_GRID_COLOR,
  MINOR_GRID_COLOR,
  SAMPLES_PER_SECOND,
  SQI_FILL_COLOR,
  SQI_THRESHOLD,
  UC_GRID_LINES,
} from "../constants";
import type { ChartPoint, InteractionPoint } from "../types";

export interface ChartTheme {
  fhrLine: string;
  ucLine: string;
  textPrimary: string;
  textSecondary: string;
}

interface CanvasDimensions {
  width: number;
  height: number;
}

type CanvasDrawingCallback<T> = (ctx: CanvasRenderingContext2D, helpers: ChartDrawingHelpers<T>) => void;

interface ChartDrawingHelpers<T> {
  width: number;
  height: number;
  xScale: (value: number) => number;
  yScale: (value: number) => number;
  data: T[];
  xDomain: [number, number];
  yDomain: [number, number];
}

interface CanvasLineChartConfig<T> {
  canvas: HTMLCanvasElement;
  dimensions: CanvasDimensions;
  data: T[];
  xAccessor: (datum: T) => number | null | undefined;
  yAccessor: (datum: T) => number | null | undefined;
  xDomain: [number, number];
  yDomain: [number, number];
  lineColor: string;
  backgroundColor?: string;
  lineWidth?: number;
  beforeDraw?: CanvasDrawingCallback<T>;
  afterDraw?: CanvasDrawingCallback<T>;
}

export function drawFhrChart({
  canvas,
  dimensions,
  data,
  xDomain,
  visibleMinutes,
  timeMarkers,
  showBaseline,
  baseline,
  showSqi,
  theme,
  highlightLine,
  interaction,
  eventMarkers,
}: {
  canvas: HTMLCanvasElement;
  dimensions: CanvasDimensions;
  data: ChartPoint[];
  xDomain: [number, number];
  visibleMinutes: number;
  timeMarkers: number[];
  showBaseline: boolean;
  baseline: number;
  showSqi: boolean;
  theme: ChartTheme;
  highlightLine: boolean;
  interaction: InteractionPoint | null;
  eventMarkers: readonly number[];
}) {
  drawCanvasLineChart<ChartPoint>({
    canvas,
    dimensions,
    data,
    xAccessor: (point) => point.time,
    yAccessor: (point) => point.fetalHeartRate,
    xDomain,
    yDomain: [30, 240],
    lineColor: theme.fhrLine,
    lineWidth: highlightLine ? 2 : 1.5,
    backgroundColor: CANVAS_BACKGROUND,
    beforeDraw: (ctx, helpers) => {
      drawHorizontalGridLines(ctx, helpers, FHR_GRID_LINES, (value) =>
        value % 30 === 0 ? MAJOR_GRID_COLOR : MINOR_GRID_COLOR,
      );
      drawTimeMarkers(ctx, helpers, timeMarkers, {
        visibleMinutes,
        highlightEvery: 5,
      });
      if (showSqi) {
        drawSqiRegions(ctx, helpers, SQI_THRESHOLD);
      }
    },
    afterDraw: (ctx, helpers) => {
      if (showBaseline) {
        drawBaselineLine(ctx, helpers, baseline);
      }
      drawVariabilityMarkers(ctx, helpers, theme.textPrimary);
      drawEventMarkers(ctx, helpers, eventMarkers, theme.textSecondary);
      if (interaction) {
        drawInteractionCursor(ctx, helpers, interaction, {
          lineColor: theme.textSecondary,
          pointColor: theme.fhrLine,
        });
      }
    },
  });
}

export function drawUcChart({
  canvas,
  dimensions,
  data,
  xDomain,
  visibleMinutes,
  timeMarkers,
  startTime,
  theme,
  highlightLine,
  interaction,
  eventMarkers,
}: {
  canvas: HTMLCanvasElement;
  dimensions: CanvasDimensions;
  data: ChartPoint[];
  xDomain: [number, number];
  visibleMinutes: number;
  timeMarkers: number[];
  startTime: number;
  theme: ChartTheme;
  highlightLine: boolean;
  interaction: InteractionPoint | null;
  eventMarkers: readonly number[];
}) {
  drawCanvasLineChart<ChartPoint>({
    canvas,
    dimensions,
    data,
    xAccessor: (point) => point.time,
    yAccessor: (point) => point.uterineContraction,
    xDomain,
    yDomain: [0, 100],
    lineColor: theme.ucLine,
    lineWidth: highlightLine ? 2 : 1.5,
    backgroundColor: CANVAS_BACKGROUND,
    beforeDraw: (ctx, helpers) => {
      drawHorizontalGridLines(ctx, helpers, UC_GRID_LINES, (value) =>
        value % 50 === 0 ? MAJOR_GRID_COLOR : MINOR_GRID_COLOR,
      );
      drawTimeMarkers(ctx, helpers, timeMarkers, {
        visibleMinutes,
        highlightEvery: 5,
        labelEvery: 5,
        labelFormatter: (minute) => `${Math.round(startTime + minute * 60)}`,
        labelBaseline: "bottom",
        textColor: theme.textSecondary,
      });
    },
    afterDraw: (ctx, helpers) => {
      drawEventMarkers(ctx, helpers, eventMarkers, theme.textSecondary);
      if (interaction) {
        drawInteractionCursor(ctx, helpers, interaction, {
          lineColor: theme.textSecondary,
          pointColor: theme.ucLine,
        });
      }
    },
  });
}

export function getCanvasTheme(): ChartTheme {
  return {
    fhrLine: getCssValue("--color-fhr-line", "#1d4ed8"),
    ucLine: getCssValue("--color-uc-line", "#f97316"),
    textPrimary: getCssValue("--color-text-primary", "#111827"),
    textSecondary: getCssValue("--color-text-secondary", "#4b5563"),
  };
}

function drawCanvasLineChart<T>({
  canvas,
  dimensions,
  data,
  xAccessor,
  yAccessor,
  xDomain,
  yDomain,
  lineColor,
  backgroundColor = "transparent",
  lineWidth = 1.5,
  beforeDraw,
  afterDraw,
}: CanvasLineChartConfig<T>) {
  const { width, height } = dimensions;
  if (width <= 0 || height <= 0) {
    return;
  }

  const pixelRatio = typeof window !== "undefined" ? window.devicePixelRatio ?? 1 : 1;
  const scaledWidth = Math.max(Math.floor(width * pixelRatio), 1);
  const scaledHeight = Math.max(Math.floor(height * pixelRatio), 1);

  if (canvas.width !== scaledWidth) {
    canvas.width = scaledWidth;
  }
  if (canvas.height !== scaledHeight) {
    canvas.height = scaledHeight;
  }
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.scale(pixelRatio, pixelRatio);
  ctx.clearRect(0, 0, width, height);

  if (backgroundColor !== "transparent") {
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, width, height);
  }

  const xScale = createLinearScale(xDomain, [0, width]);
  const yScale = createLinearScale(yDomain, [height, 0]);

  const helpers: ChartDrawingHelpers<T> = {
    width,
    height,
    xScale,
    yScale,
    data,
    xDomain,
    yDomain,
  };

  beforeDraw?.(ctx, helpers);

  ctx.save();
  ctx.lineWidth = lineWidth;
  ctx.strokeStyle = lineColor.trim() || "#000";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  let hasActivePoint = false;

  data.forEach((datum) => {
    const xValue = xAccessor(datum);
    const yValue = yAccessor(datum);
    if (xValue == null || yValue == null) {
      hasActivePoint = false;
      return;
    }
    const x = xScale(xValue);
    const y = yScale(yValue);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      hasActivePoint = false;
      return;
    }
    if (!hasActivePoint) {
      ctx.moveTo(x, y);
      hasActivePoint = true;
    } else {
      ctx.lineTo(x, y);
    }
  });

  if (hasActivePoint) {
    ctx.stroke();
  }
  ctx.restore();

  afterDraw?.(ctx, helpers);
}

function createLinearScale(domain: [number, number], range: [number, number]) {
  const [domainStart, domainEnd] = domain;
  const [rangeStart, rangeEnd] = range;
  const domainSpan = domainEnd - domainStart;
  if (domainSpan === 0) {
    const midpoint = (rangeStart + rangeEnd) / 2;
    return () => midpoint;
  }
  const scaleFactor = (rangeEnd - rangeStart) / domainSpan;
  return (value: number) => {
    if (!Number.isFinite(value)) {
      return rangeStart;
    }
    return rangeStart + (value - domainStart) * scaleFactor;
  };
}

function drawHorizontalGridLines<T>(
  ctx: CanvasRenderingContext2D,
  helpers: ChartDrawingHelpers<T>,
  values: readonly number[],
  getColor: (value: number) => string,
) {
  ctx.save();
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.8;
  values.forEach((value) => {
    const y = helpers.yScale(value);
    if (!Number.isFinite(y)) {
      return;
    }
    ctx.strokeStyle = getColor(value);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(helpers.width, y);
    ctx.stroke();
  });
  ctx.restore();
}

function drawTimeMarkers<T>(
  ctx: CanvasRenderingContext2D,
  helpers: ChartDrawingHelpers<T>,
  markers: number[],
  {
    visibleMinutes,
    highlightEvery = 5,
    labelEvery,
    labelFormatter,
    labelBaseline = "top",
    textColor = "#000",
  }: {
    visibleMinutes: number;
    highlightEvery?: number;
    labelEvery?: number;
    labelFormatter?: (minute: number) => string;
    labelBaseline?: "top" | "bottom";
    textColor?: string;
  },
) {
  if (markers.length === 0) {
    return;
  }

  const safeVisibleMinutes = Math.max(visibleMinutes, 0.0001);
  ctx.save();
  ctx.lineWidth = 1;
  markers.forEach((minute) => {
    if (minute < 0) {
      return;
    }
    const progress = minute / safeVisibleMinutes;
    if (progress < 0 || progress > 1) {
      return;
    }
    const x = progress * helpers.width;
    const isHighlight = highlightEvery > 0 && minute % highlightEvery === 0;
    ctx.globalAlpha = 0.8;
    ctx.strokeStyle = isHighlight ? MAJOR_GRID_COLOR : MINOR_GRID_COLOR;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, helpers.height);
    ctx.stroke();
    ctx.globalAlpha = 1;

    if (labelEvery && labelFormatter && isHighlight && minute % labelEvery === 0) {
      const label = labelFormatter(minute);
      ctx.save();
      ctx.fillStyle = textColor;
      ctx.font = `600 10px ${getFontFamily()}`;
      ctx.textAlign = "center";
      ctx.textBaseline = labelBaseline === "top" ? "top" : "bottom";
      const y = labelBaseline === "top" ? 4 : helpers.height - 4;
      const clampedX = Math.min(Math.max(x, 0), helpers.width);
      ctx.fillText(label, clampedX, y);
      ctx.restore();
    }
  });
  ctx.restore();
}

function drawBaselineLine<T>(
  ctx: CanvasRenderingContext2D,
  helpers: ChartDrawingHelpers<T>,
  baseline: number,
) {
  const y = helpers.yScale(baseline);
  if (!Number.isFinite(y)) {
    return;
  }
  ctx.save();
  ctx.strokeStyle = BASELINE_COLOR;
  ctx.lineWidth = 2;
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.lineTo(helpers.width, y);
  ctx.stroke();
  ctx.restore();
}

function drawSqiRegions(
  ctx: CanvasRenderingContext2D,
  helpers: ChartDrawingHelpers<ChartPoint>,
  threshold: number,
) {
  if (helpers.data.length === 0) {
    return;
  }
  ctx.save();
  ctx.fillStyle = SQI_FILL_COLOR;
  const markerWidth = Math.max(helpers.width * 0.005, 2);
  helpers.data.forEach((point, index) => {
    if (point.sqi < threshold && index % 20 === 0) {
      const x = helpers.xScale(point.time);
      if (!Number.isFinite(x)) {
        return;
      }
      ctx.fillRect(x - markerWidth / 2, 0, markerWidth, helpers.height);
    }
  });
  ctx.restore();
}

function drawVariabilityMarkers(
  ctx: CanvasRenderingContext2D,
  helpers: ChartDrawingHelpers<ChartPoint>,
  textColor: string,
) {
  if (helpers.data.length === 0) {
    return;
  }
  ctx.save();
  ctx.fillStyle = textColor;
  ctx.font = `700 10px ${getFontFamily()}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  helpers.data.forEach((point, index) => {
    const marker = getVariabilityMarker(index);
    if (!marker) {
      return;
    }
    const x = helpers.xScale(point.time);
    if (!Number.isFinite(x)) {
      return;
    }
    ctx.fillText(marker, x, 4);
  });
  ctx.restore();
}

function drawEventMarkers(
  ctx: CanvasRenderingContext2D,
  helpers: ChartDrawingHelpers<ChartPoint>,
  markers: readonly number[],
  color: string,
) {
  if (!markers.length) {
    return;
  }
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 6]);
  markers.forEach((time) => {
    if (time < helpers.xDomain[0] || time > helpers.xDomain[1]) {
      return;
    }
    const x = helpers.xScale(time);
    if (!Number.isFinite(x)) {
      return;
    }
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, helpers.height);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(x, 2);
    ctx.lineTo(x - 4, 10);
    ctx.lineTo(x + 4, 10);
    ctx.closePath();
    ctx.fill();
  });
  ctx.restore();
}

function drawInteractionCursor(
  ctx: CanvasRenderingContext2D,
  helpers: ChartDrawingHelpers<ChartPoint>,
  point: InteractionPoint,
  colors: { lineColor: string; pointColor: string },
) {
  const x = helpers.xScale(point.time);
  const y = helpers.yScale(point.value);
  if (!Number.isFinite(x)) {
    return;
  }
  ctx.save();
  ctx.strokeStyle = colors.lineColor;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 6]);
  ctx.beginPath();
  ctx.moveTo(x, 0);
  ctx.lineTo(x, helpers.height);
  ctx.stroke();

  if (Number.isFinite(y)) {
    ctx.setLineDash([]);
    ctx.fillStyle = colors.pointColor;
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = CANVAS_BACKGROUND;
    ctx.stroke();
  }

  ctx.restore();
}

function getVariabilityMarker(index: number): string | null {
  const samplesPerMarker = 30 * SAMPLES_PER_SECOND;
  if (index % samplesPerMarker !== 0) {
    return null;
  }
  const markers = ["H", "H", "N", "H", "H", "H", "H", "H", "H", "H", "H", "H", "H"] as const;
  const markerIndex = Math.floor(index / samplesPerMarker) % markers.length;
  return markers[markerIndex];
}

function getCssValue(variableName: string, fallback: string): string {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return fallback;
  }
  const value = getComputedStyle(document.documentElement).getPropertyValue(variableName);
  return value.trim() || fallback;
}

function getFontFamily(): string {
  if (typeof window === "undefined" || typeof document === "undefined") {
    return "sans-serif";
  }
  const body = document.body;
  if (!body) {
    return "sans-serif";
  }
  const fontFamily = getComputedStyle(body).fontFamily;
  return fontFamily || "sans-serif";
}
