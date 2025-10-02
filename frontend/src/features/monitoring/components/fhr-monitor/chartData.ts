import type { MonitoringDataset, MonitoringSummary } from "../../model";
import { SAMPLES_PER_SECOND } from "./constants";
import type { ChartPoint, FigoClassification } from "./types";

export function buildChartData(dataset: MonitoringDataset): ChartPoint[] {
  const { fetalHeartRate, uterineContraction } = dataset;
  const points: ChartPoint[] = [];
  for (let index = 0; index < fetalHeartRate.length; index += 1) {
    const ucSample = uterineContraction[index] ?? uterineContraction[uterineContraction.length - 1] ?? 0;
    points.push({
      time: index / SAMPLES_PER_SECOND,
      fetalHeartRate: fetalHeartRate[index],
      uterineContraction: ucSample,
      sqi: Math.random() > 0.85 ? 0.5 : 1,
    });
  }
  return points;
}

export function createTimeMarkers(minutes: number): number[] {
  return Array.from({ length: Math.ceil(minutes) + 1 }, (_, index) => index);
}

export function classifyFigo(summary: MonitoringSummary, dataset: MonitoringDataset): FigoClassification {
  const recentSegment = dataset.fetalHeartRate.slice(-SAMPLES_PER_SECOND * 50);
  const segment = recentSegment.length > 0 ? recentSegment : dataset.fetalHeartRate;
  const variabilityRange = segment.length > 0 ? Math.max(...segment) - Math.min(...segment) : 0;
  const baselineNormal = summary.baseline >= 110 && summary.baseline <= 160;
  const hasDecelerations = summary.decelerationType !== "none";

  if (baselineNormal && variabilityRange >= 5 && variabilityRange <= 25 && summary.hasAccelerations && !hasDecelerations) {
    return { category: "I", color: "var(--color-normal)" };
  }
  if (!baselineNormal || variabilityRange < 5 || hasDecelerations) {
    return { category: "III", color: "var(--color-critical)" };
  }
  return { category: "II", color: "var(--color-warning)" };
}
