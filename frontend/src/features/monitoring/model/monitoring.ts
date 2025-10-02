import type { AssociationId, DeviceInfo, Encounter, Patient } from "../api/contracts";
import type { TimelineAnalysis } from "../lib/timeline";

export type PaperSpeed = 1 | 2 | 3;

export const PAPER_SPEED_OPTIONS: readonly PaperSpeed[] = [1, 2, 3];
export const DEFAULT_PAPER_SPEED: PaperSpeed = 1;

export type AlarmStatus = "normal" | "suspicious" | "pathological";

export const ALARM_STATUSES: readonly AlarmStatus[] = ["normal", "suspicious", "pathological"];

export const SAMPLES_PER_SECOND = 4;

export interface MonitoringDataset {
  fetalHeartRate: Float32Array;
  uterineContraction: Float32Array;
}

export type MonitoringVariability = "absent" | "minimal" | "moderate" | "marked";
export type DecelerationType = "none" | "early" | "variable" | "late";

export interface MonitoringSummary {
  baseline: number;
  variability: MonitoringVariability;
  hasAccelerations: boolean;
  decelerationType: DecelerationType;
}

export type MonitorMode = "Single" | "Twin";

export interface MonitoringSessionSnapshot {
  dataset: MonitoringDataset;
  summary: MonitoringSummary;
  analysis: TimelineAnalysis;
  paperSpeed: PaperSpeed;
  alarmStatus: AlarmStatus;
  sqi: number;
  hrNow: number | null;
}

export interface MonitoringSessionController extends MonitoringSessionSnapshot {
  associationId: AssociationId | null;
  patient: Patient | null;
  encounter: Encounter | null;
  device: DeviceInfo | null;
  monitorMode: MonitorMode;
  setPaperSpeed: (speed: PaperSpeed) => void;
  setAlarmStatus: (status: AlarmStatus) => void;
}

export type MonitoringEventType = "alarm" | "acceleration" | "deceleration" | "contraction" | "mark";

export type MonitoringEventSeverity = "info" | "warning" | "critical";

export interface TimelineInterval {
  start: number;
  end: number;
}

export interface MonitoringEvent {
  id: string;
  type: MonitoringEventType;
  timestamp: number;
  label: string;
  severity: MonitoringEventSeverity;
  acknowledged?: boolean;
  metadata?: Record<string, unknown>;
}

export interface VariabilitySegment extends TimelineInterval {
  classification: MonitoringVariability;
}

export interface ContractionInterval extends TimelineInterval {
  peak: number;
}

export interface TachysystoleWindow extends TimelineInterval {
  frequency: number;
}
