import type { MonitoringDataset } from "../model";

const SAMPLES_PER_SECOND = 4;
const MINUTES_OF_DATA = 60;
const TOTAL_SAMPLES = MINUTES_OF_DATA * 60 * SAMPLES_PER_SECOND;

export const mockMonitoringDataset: MonitoringDataset = {
  fetalHeartRate: generateFhrData(),
  uterineContraction: generateUcData(),
};

export function generateFhrData(): Float32Array {
  const baseline = 140;
  const data = new Float32Array(TOTAL_SAMPLES);

  for (let index = 0; index < TOTAL_SAMPLES; index += 1) {
    const shortTerm = Math.random() * 4 - 2;
    const mediumTerm = 5 * Math.sin(index / 20);
    const longTerm = 10 * Math.sin(index / 240);

    let acceleration = 0;
    if (index > TOTAL_SAMPLES / 6 && index < TOTAL_SAMPLES / 6 + 40) {
      acceleration = 15 * Math.sin((Math.PI * (index - TOTAL_SAMPLES / 6)) / 40);
    }
    if (index > TOTAL_SAMPLES / 2 && index < TOTAL_SAMPLES / 2 + 40) {
      acceleration = 15 * Math.sin((Math.PI * (index - TOTAL_SAMPLES / 2)) / 40);
    }

    let deceleration = 0;
    if (index > (2 * TOTAL_SAMPLES) / 3 && index < (2 * TOTAL_SAMPLES) / 3 + 60) {
      deceleration = -20 * Math.sin((Math.PI * (index - (2 * TOTAL_SAMPLES) / 3)) / 60);
    }
    if (index > (5 * TOTAL_SAMPLES) / 6 && index < (5 * TOTAL_SAMPLES) / 6 + 60) {
      deceleration = -20 * Math.sin((Math.PI * (index - (5 * TOTAL_SAMPLES) / 6)) / 60);
    }

    const fhr = Math.round(baseline + shortTerm + mediumTerm + longTerm + acceleration + deceleration);
    data[index] = fhr;
  }

  return data;
}

export function generateUcData(): Float32Array {
  const data = new Float32Array(TOTAL_SAMPLES);

  for (let index = 0; index < TOTAL_SAMPLES; index += 1) {
    let value = 10;
    const contractionDuration = 60;

    for (let minute = 5; minute < MINUTES_OF_DATA; minute += 5) {
      const startSample = minute * 60 * SAMPLES_PER_SECOND;
      if (index > startSample && index < startSample + contractionDuration) {
        value += 60 * Math.sin((Math.PI * (index - startSample)) / contractionDuration);
      }
    }

    value += Math.random() * 5;
    value = Math.max(5, Math.min(100, value));
    data[index] = Math.round(value);
  }

  return data;
}
