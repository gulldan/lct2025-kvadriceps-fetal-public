import type { ChartPoint } from "./types";

export function clamp(value: number, min: number, max: number): number {
  let lower = min;
  let upper = max;
  if (lower > upper) {
    [lower, upper] = [upper, lower];
  }
  return Math.min(Math.max(value, lower), upper);
}

export function formatSecondsToClock(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds)) {
    return "--:--";
  }
  const roundedSeconds = Math.max(0, Math.round(totalSeconds));
  const minutes = Math.floor(roundedSeconds / 60);
  const seconds = roundedSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function findNearestDataPoint(data: ChartPoint[], targetTime: number): ChartPoint | null {
  if (data.length === 0) {
    return null;
  }
  let low = 0;
  let high = data.length - 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const midTime = data[mid].time;
    if (midTime === targetTime) {
      return data[mid];
    }
    if (midTime < targetTime) {
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  const lowerIndex = clamp(high, 0, data.length - 1);
  const upperIndex = clamp(low, 0, data.length - 1);
  const lowerPoint = data[lowerIndex];
  const upperPoint = data[upperIndex];
  if (!lowerPoint) {
    return upperPoint ?? null;
  }
  if (!upperPoint) {
    return lowerPoint;
  }
  return Math.abs(lowerPoint.time - targetTime) <= Math.abs(upperPoint.time - targetTime)
    ? lowerPoint
    : upperPoint;
}
