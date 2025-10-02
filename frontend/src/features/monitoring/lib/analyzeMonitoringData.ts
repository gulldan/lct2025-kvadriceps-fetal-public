import type {
  AlarmStatus,
  DecelerationType,
  MonitoringDataset,
  MonitoringSummary,
  MonitoringVariability,
} from "../model";

const SAMPLES_PER_SECOND = 4;
const WINDOW_MINUTES = 15;

export function analyzeMonitoringData(dataset: MonitoringDataset): MonitoringSummary {
  const fetalSegment = selectRecentSegment(dataset.fetalHeartRate);

  const baseline = Math.round(mean(fetalSegment));
  const variabilityValue = calculateStandardDeviation(fetalSegment);
  const variability = classifyVariability(variabilityValue);
  const hasAccelerations = detectAccelerations(fetalSegment, baseline);
  const decelerationType = detectDecelerationType(fetalSegment, baseline);

  return {
    baseline,
    variability,
    hasAccelerations,
    decelerationType,
  };
}

export function deriveAlarmStatus(summary: MonitoringSummary): AlarmStatus {
  const baselineOutOfRange = summary.baseline < 110 || summary.baseline > 160;
  const variabilityConcerning = summary.variability === "absent" || summary.variability === "minimal";
  const significantDecelerations = summary.decelerationType !== "none";
  const noAccelerations = !summary.hasAccelerations;

  if (baselineOutOfRange || significantDecelerations) {
    return "pathological";
  }

  if (variabilityConcerning || noAccelerations) {
    return "suspicious";
  }

  return "normal";
}

function selectRecentSegment(data: readonly number[]): number[] {
  const samplesPerWindow = WINDOW_MINUTES * 60 * SAMPLES_PER_SECOND;
  if (data.length <= samplesPerWindow) {
    return [...data];
  }
  return data.slice(data.length - samplesPerWindow);
}

function mean(data: readonly number[]): number {
  if (data.length === 0) {
    return 0;
  }
  const total = data.reduce((sum, value) => sum + value, 0);
  return total / data.length;
}

function calculateStandardDeviation(data: readonly number[]): number {
  if (data.length === 0) {
    return 0;
  }
  const average = mean(data);
  const variance = data.reduce((sum, value) => sum + (value - average) ** 2, 0) / data.length;
  return Math.sqrt(variance);
}

function classifyVariability(value: number): MonitoringVariability {
  if (value < 1.5) {
    return "absent";
  }
  if (value < 3) {
    return "minimal";
  }
  if (value < 6) {
    return "moderate";
  }
  return "marked";
}

function detectAccelerations(data: readonly number[], baseline: number): boolean {
  const ACCELERATION_THRESHOLD = 15;
  for (const point of data) {
    if (point - baseline >= ACCELERATION_THRESHOLD) {
      return true;
    }
  }
  return false;
}

function detectDecelerationType(data: readonly number[], baseline: number): DecelerationType {
  const DECELERATION_THRESHOLD = 15;
  const EXTREME_DECELERATION = 25;
  let hasDeceleration = false;
  let hasExtremeDeceleration = false;

  for (let index = 0; index < data.length; index += 1) {
    const deviation = baseline - data[index];
    if (deviation >= EXTREME_DECELERATION) {
      hasExtremeDeceleration = true;
      break;
    }
    if (deviation >= DECELERATION_THRESHOLD) {
      hasDeceleration = true;
    }
  }

  if (hasExtremeDeceleration) {
    return "late";
  }
  if (hasDeceleration) {
    return "variable";
  }
  return "none";
}
