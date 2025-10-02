import {
  type ContractionInterval,
  type MonitoringDataset,
  type MonitoringEvent,
  type MonitoringSummary,
  type MonitoringVariability,
  type TachysystoleWindow,
  type TimelineInterval,
  type VariabilitySegment,
  SAMPLES_PER_SECOND,
} from "../model";

interface VariationInterval extends TimelineInterval {
  amplitude: number;
}

export interface TimelineAnalysis {
  durationSeconds: number;
  accelerationIntervals: VariationInterval[];
  decelerationIntervals: VariationInterval[];
  contractionIntervals: ContractionInterval[];
  variabilitySegments: VariabilitySegment[];
  tachysystoleWindows: TachysystoleWindow[];
  events: MonitoringEvent[];
  signalQuality: number;
}

const ACCELERATION_THRESHOLD = 15;
const DECELERATION_THRESHOLD = 15;
const MIN_VARIATION_DURATION_SECONDS = 10;
const ACCELERATION_RELEASE = 5;
const DECELERATION_RELEASE = 5;
const CONTRACTION_THRESHOLD = 35;
const CONTRACTION_RELEASE = 15;
const CONTRACTION_MIN_DURATION_SECONDS = 20;
const VARIABILITY_WINDOW_MINUTES = 5;
const TACHYSYSTOLE_WINDOW_MINUTES = 10;
const TACHYSYSTOLE_LIMIT = 5;

export function analyzeTimeline(
  dataset: MonitoringDataset,
  summary: MonitoringSummary,
): TimelineAnalysis {
  const totalSamples = dataset.fetalHeartRate.length;
  const durationSeconds = totalSamples / SAMPLES_PER_SECOND;

  const accelerationIntervals = detectAccelerations(dataset.fetalHeartRate, summary.baseline);
  const decelerationIntervals = detectDecelerations(dataset.fetalHeartRate, summary.baseline);
  const contractionIntervals = detectContractions(dataset.uterineContraction);
  const variabilitySegments = buildVariabilitySegments(dataset.fetalHeartRate);
  const tachysystoleWindows = detectTachysystole(contractionIntervals);
  const signalQuality = estimateSignalQuality(dataset.fetalHeartRate);

  const events: MonitoringEvent[] = [
    ...accelerationIntervals.map((interval, index) => ({
      id: `acc-${index}`,
      type: "acceleration" as const,
      timestamp: interval.start + (interval.end - interval.start) / 2,
      label: `Acceleration +${Math.round(interval.amplitude)} bpm`,
      severity: "info" as const,
      metadata: { amplitude: interval.amplitude },
    })),
    ...decelerationIntervals.map((interval, index) => ({
      id: `dec-${index}`,
      type: "deceleration" as const,
      timestamp: interval.start + (interval.end - interval.start) / 2,
      label: `Deceleration -${Math.round(interval.amplitude)} bpm`,
      severity: interval.amplitude > 25 ? "critical" : "warning",
      metadata: { amplitude: interval.amplitude },
    })),
    ...contractionIntervals.map((interval, index) => ({
      id: `con-${index}`,
      type: "contraction" as const,
      timestamp: interval.start + (interval.end - interval.start) / 2,
      label: `Contraction ${Math.round(interval.peak)} mmHg`,
      severity: "info" as const,
      metadata: { peak: interval.peak },
    })),
    ...tachysystoleWindows.map((window, index) => ({
      id: `tachy-${index}`,
      type: "alarm" as const,
      timestamp: window.start,
      label: `Tachysystole ${window.frequency.toFixed(1)}/10min`,
      severity: "critical" as const,
      metadata: { frequency: window.frequency },
    })),
  ].sort((left, right) => left.timestamp - right.timestamp);

  return {
    durationSeconds,
    accelerationIntervals,
    decelerationIntervals,
    contractionIntervals,
    variabilitySegments,
    tachysystoleWindows,
    events,
    signalQuality,
  };
}

function detectAccelerations(data: readonly number[], baseline: number): VariationInterval[] {
  const intervals: VariationInterval[] = [];
  const minSamples = MIN_VARIATION_DURATION_SECONDS * SAMPLES_PER_SECOND;
  const startThreshold = baseline + ACCELERATION_THRESHOLD;
  const releaseThreshold = baseline + ACCELERATION_RELEASE;

  let index = 0;
  while (index < data.length) {
    if (data[index] >= startThreshold) {
      const startIndex = index;
      let maxValue = data[index];
      while (index < data.length && data[index] >= releaseThreshold) {
        maxValue = Math.max(maxValue, data[index]);
        index += 1;
      }
      const endIndex = index;
      if (endIndex - startIndex >= minSamples) {
        intervals.push({
          start: startIndex / SAMPLES_PER_SECOND,
          end: endIndex / SAMPLES_PER_SECOND,
          amplitude: Math.max(0, maxValue - baseline),
        });
      }
    }
    index += 1;
  }
  return intervals;
}

function detectDecelerations(data: readonly number[], baseline: number): VariationInterval[] {
  const intervals: VariationInterval[] = [];
  const minSamples = MIN_VARIATION_DURATION_SECONDS * SAMPLES_PER_SECOND;
  const startThreshold = baseline - DECELERATION_THRESHOLD;
  const releaseThreshold = baseline - DECELERATION_RELEASE;

  let index = 0;
  while (index < data.length) {
    if (data[index] <= startThreshold) {
      const startIndex = index;
      let minValue = data[index];
      while (index < data.length && data[index] <= releaseThreshold) {
        minValue = Math.min(minValue, data[index]);
        index += 1;
      }
      const endIndex = index;
      if (endIndex - startIndex >= minSamples) {
        intervals.push({
          start: startIndex / SAMPLES_PER_SECOND,
          end: endIndex / SAMPLES_PER_SECOND,
          amplitude: Math.max(0, baseline - minValue),
        });
      }
    }
    index += 1;
  }
  return intervals;
}

function detectContractions(data: readonly number[]): ContractionInterval[] {
  const intervals: ContractionInterval[] = [];
  const minSamples = CONTRACTION_MIN_DURATION_SECONDS * SAMPLES_PER_SECOND;

  let index = 0;
  while (index < data.length) {
    if (data[index] >= CONTRACTION_THRESHOLD) {
      const startIndex = index;
      let peak = data[index];
      while (index < data.length && data[index] >= CONTRACTION_RELEASE) {
        peak = Math.max(peak, data[index]);
        index += 1;
      }
      const endIndex = index;
      if (endIndex - startIndex >= minSamples) {
        intervals.push({
          start: startIndex / SAMPLES_PER_SECOND,
          end: endIndex / SAMPLES_PER_SECOND,
          peak,
        });
      }
    }
    index += 1;
  }

  return intervals;
}

function buildVariabilitySegments(data: readonly number[]): VariabilitySegment[] {
  const samplesPerWindow = VARIABILITY_WINDOW_MINUTES * 60 * SAMPLES_PER_SECOND;
  if (samplesPerWindow <= 0) {
    return [];
  }

  const segments: VariabilitySegment[] = [];
  for (let startIndex = 0; startIndex < data.length; startIndex += samplesPerWindow) {
    const endIndex = Math.min(data.length, startIndex + samplesPerWindow);
    const segmentData = data.slice(startIndex, endIndex);
    const variability = classifyVariability(calculateStandardDeviation(segmentData));
    segments.push({
      start: startIndex / SAMPLES_PER_SECOND,
      end: endIndex / SAMPLES_PER_SECOND,
      classification: variability,
    });
  }
  return segments;
}

function detectTachysystole(intervals: readonly ContractionInterval[]): TachysystoleWindow[] {
  if (intervals.length === 0) {
    return [];
  }

  const sorted = [...intervals].sort((left, right) => left.start - right.start);
  const windowSeconds = TACHYSYSTOLE_WINDOW_MINUTES * 60;
  const windows: TachysystoleWindow[] = [];

  let left = 0;
  for (let right = 0; right < sorted.length; right += 1) {
    const rightStart = sorted[right].start;
    while (sorted[left].start < rightStart - windowSeconds) {
      left += 1;
      if (left > right) {
        break;
      }
    }
    const count = right - left + 1;
    if (count > TACHYSYSTOLE_LIMIT) {
      const windowStart = Math.max(sorted[left].start, rightStart - windowSeconds);
      const windowEnd = sorted[right].end;
      const frequencyPerTenMinutes = count / TACHYSYSTOLE_WINDOW_MINUTES;
      const lastWindow = windows.at(-1);
      if (!lastWindow || windowStart > lastWindow.end + 60) {
        windows.push({
          start: windowStart,
          end: windowEnd,
          frequency: Number.parseFloat(frequencyPerTenMinutes.toFixed(2)),
        });
      }
    }
  }

  return windows;
}

function estimateSignalQuality(data: readonly number[]): number {
  if (data.length <= 1) {
    return 1;
  }
  let abruptChanges = 0;
  for (let index = 1; index < data.length; index += 1) {
    const delta = Math.abs(data[index] - data[index - 1]);
    if (delta > 35) {
      abruptChanges += 1;
    }
  }
  const quality = 1 - abruptChanges / (data.length - 1);
  return Math.max(0.7, Math.min(1, quality));
}

function calculateStandardDeviation(values: readonly number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const mean = values.reduce((accumulator, value) => accumulator + value, 0) / values.length;
  const variance =
    values.reduce((accumulator, value) => accumulator + (value - mean) ** 2, 0) / values.length;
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
