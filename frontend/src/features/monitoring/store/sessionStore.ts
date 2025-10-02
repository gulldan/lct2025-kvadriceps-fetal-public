import type {
  AccelEv,
  AlarmEv,
  Association,
  AssociationId,
  BaselineEv,
  DecelEv,
  DeviceInfo,
  Encounter,
  EventMarkEv,
  Patient,
  SampleEv,
  StatusEv,
  StreamEvent,
  UcContrEv,
  VariabEv,
} from "../api/contracts";
import type { TimelineAnalysis } from "../lib/timeline";
import { analyzeMonitoringData, analyzeTimeline, deriveAlarmStatus } from "../lib";
import {
  DEFAULT_PAPER_SPEED,
  SAMPLES_PER_SECOND,
  type AlarmStatus,
  type MonitorMode,
  type MonitoringDataset,
  type MonitoringEvent,
  type MonitoringEventSeverity,
  type MonitoringSessionSnapshot,
  type MonitoringSummary,
  type MonitoringVariability,
  type PaperSpeed,
} from "../model";
import { SampleRingBuffer } from "./ringBuffer";

interface StreamInterval {
  start: number;
  end: number;
}

interface StreamAcceleration extends StreamInterval {
  amplitude: number;
}

interface StreamDeceleration extends StreamInterval {
  amplitude: number;
  type: DecelEv["type"];
}

interface StreamVariability extends StreamInterval {
  label: MonitoringVariability;
  amplitude: number;
}

interface StreamContraction extends StreamInterval {
  peak: number;
}

interface InternalEvent {
  id: string;
  timestampMs: number;
  type: MonitoringEvent["type"];
  label: string;
  severity: MonitoringEventSeverity;
  acknowledged?: boolean;
  metadata?: Record<string, unknown>;
}

interface SessionOptions {
  windowMinutes?: number;
  sampleRate?: number;
}

const SQI_MIN = 0;
const SQI_MAX = 1;

const SEVERITY_MAP: Record<AlarmEv["sev"], MonitoringEventSeverity> = {
  HIGH: "critical",
  MED: "warning",
  LOW: "info",
};

const VARIABILITY_MAP: Record<string, MonitoringVariability> = {
  L: "minimal",
  N: "moderate",
  H: "marked",
};

export interface MonitoringSessionState extends MonitoringSessionSnapshot {
  associationId: AssociationId | null;
  patient: Patient | null;
  encounter: Encounter | null;
  device: DeviceInfo | null;
  monitorMode: MonitorMode;
}

export class MonitoringSessionStore {
  private readonly sampleRate: number;
  private readonly capacity: number;
  private readonly windowDurationMs: number;
  private readonly dataset: MonitoringDataset;
  private readonly fetalBuffer: SampleRingBuffer;
  private readonly uterineBuffer: SampleRingBuffer;

  private paperSpeed: PaperSpeed = DEFAULT_PAPER_SPEED;
  private alarmStatus: AlarmStatus = "normal";
  private remoteAlarmStatus: AlarmStatus | null = null;
  private manualAlarmStatus: AlarmStatus | null = null;
  private summary: MonitoringSummary;
  private analysis: TimelineAnalysis;
  private sqi = 1;
  private hrNow: number | null = null;
  private baselineOverride: number | null = null;
  private variabilityOverride: MonitoringVariability | null = null;
  private associationId: AssociationId | null = null;
  private monitorMode: MonitorMode = "Single";
  private patient: Patient | null = null;
  private encounter: Encounter | null = null;
  private device: DeviceInfo | null = null;

  private accelerationWindows: StreamAcceleration[] = [];
  private decelerationWindows: StreamDeceleration[] = [];
  private variabilityWindows: StreamVariability[] = [];
  private contractionWindows: StreamContraction[] = [];
  private internalEvents = new Map<string, InternalEvent>();

  private listeners = new Set<(state: MonitoringSessionState) => void>();
  private nowMs: number | null = null;

  constructor(options: SessionOptions = {}) {
    this.sampleRate = options.sampleRate ?? SAMPLES_PER_SECOND;
    const windowMinutes = options.windowMinutes ?? 60;
    this.capacity = Math.max(1, Math.round(windowMinutes * 60 * this.sampleRate));
    this.windowDurationMs = windowMinutes * 60 * 1000;
    this.dataset = {
      fetalHeartRate: new Float32Array(this.capacity),
      uterineContraction: new Float32Array(this.capacity),
    };
    this.fetalBuffer = new SampleRingBuffer(this.capacity);
    this.uterineBuffer = new SampleRingBuffer(this.capacity);

    this.summary = {
      baseline: 0,
      variability: "absent",
      hasAccelerations: false,
      decelerationType: "none",
    };
    this.analysis = analyzeTimeline(this.dataset, this.summary);
  }

  getState(): MonitoringSessionState {
    return {
      dataset: this.dataset,
      summary: this.summary,
      analysis: this.analysis,
      paperSpeed: this.paperSpeed,
      alarmStatus: this.alarmStatus,
      sqi: this.sqi,
      hrNow: this.hrNow,
      associationId: this.associationId,
      patient: this.patient,
      encounter: this.encounter,
      device: this.device,
      monitorMode: this.monitorMode,
    };
  }

  subscribe(listener: (state: MonitoringSessionState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  setPaperSpeed(speed: PaperSpeed) {
    if (this.paperSpeed !== speed) {
      this.paperSpeed = speed;
      this.emit();
    }
  }

  setAlarmStatus(status: AlarmStatus) {
    this.manualAlarmStatus = status;
    if (this.alarmStatus !== status) {
      this.alarmStatus = status;
      this.emit();
    }
  }

  setAssociation(details: Association | null) {
    const nextId = details?.associationId ?? null;
    if (this.associationId !== nextId) {
      this.associationId = nextId;
      this.emit();
    }
  }

  setAssociationId(associationId: AssociationId | null) {
    if (this.associationId !== associationId) {
      this.associationId = associationId;
      this.emit();
    }
  }

  setPatient(patient: Patient | null) {
    if (this.patient !== patient) {
      this.patient = patient;
      this.emit();
    }
  }

  setEncounter(encounter: Encounter | null) {
    if (this.encounter !== encounter) {
      this.encounter = encounter;
      this.emit();
    }
  }

  setDevice(device: DeviceInfo | null) {
    if (this.device !== device) {
      this.device = device;
      this.emit();
    }
  }

  setMonitorMode(mode: MonitorMode) {
    if (this.monitorMode !== mode) {
      this.monitorMode = mode;
      this.emit();
    }
  }

  loadDataset(dataset: MonitoringDataset, startedAt?: number) {
    const origin = startedAt ?? Date.now() - this.windowDurationMs;
    this.fetalBuffer.ingestSeries(dataset.fetalHeartRate, origin, this.sampleRate);
    this.uterineBuffer.ingestSeries(dataset.uterineContraction, origin, this.sampleRate);
    this.syncSeries();
    this.recalculate();
    this.emit();
  }

  ingest(event: StreamEvent) {
    switch (event.kind) {
      case "sample":
        this.handleSample(event);
        break;
      case "baseline":
        this.handleBaseline(event);
        break;
      case "accel":
        this.handleAcceleration(event);
        break;
      case "decel":
        this.handleDeceleration(event);
        break;
      case "variability":
        this.handleVariability(event);
        break;
      case "uc_contraction":
        this.handleContraction(event);
        break;
      case "event":
        this.handleEventMark(event);
        break;
      case "alarm":
        this.handleAlarm(event);
        break;
      case "status":
        this.handleStatus(event);
        break;
      default:
        break;
    }
    if ("associationId" in event) {
      this.associationId = event.associationId;
    }
    this.emit();
  }

  private handleSample(event: SampleEv) {
    this.nowMs = event.ts;
    if (event.fhr != null) {
      this.hrNow = event.fhr;
      this.fetalBuffer.setFallback(event.fhr);
    }
    if (event.uc != null) {
      this.uterineBuffer.setFallback(event.uc);
    }
    if (event.sqi != null) {
      this.sqi = clamp(event.sqi > 1 ? event.sqi / 100 : event.sqi, SQI_MIN, SQI_MAX);
    }
    this.fetalBuffer.push(event.ts, event.fhr);
    this.uterineBuffer.push(event.ts, event.uc);
    this.syncSeries();
    this.prune();
    this.recalculate();
  }

  private handleBaseline(event: BaselineEv) {
    this.baselineOverride = event.value;
    this.fetalBuffer.setFallback(event.value);
    this.recalculate();
  }

  private handleAcceleration(event: AccelEv) {
    this.nowMs = Math.max(this.nowMs ?? event.t1, event.t1);
    this.accelerationWindows.push({
      start: event.t0,
      end: event.t1,
      amplitude: event.height,
    });
    this.prune();
    this.recalculate();
  }

  private handleDeceleration(event: DecelEv) {
    this.nowMs = Math.max(this.nowMs ?? event.t1, event.t1);
    this.decelerationWindows.push({
      start: event.t0,
      end: event.t1,
      amplitude: event.depth,
      type: event.type,
    });
    this.prune();
    this.recalculate();
  }

  private handleVariability(event: VariabEv) {
    this.nowMs = Math.max(this.nowMs ?? event.t1, event.t1);
    const label = VARIABILITY_MAP[event.label] ?? this.summary.variability;
    this.variabilityOverride = label;
    this.variabilityWindows.push({
      start: event.t0,
      end: event.t1,
      label,
      amplitude: event.amp,
    });
    this.prune();
    this.recalculate();
  }

  private handleContraction(event: UcContrEv) {
    this.nowMs = Math.max(this.nowMs ?? event.t1, event.t1);
    this.contractionWindows.push({
      start: event.t0,
      end: event.t1,
      peak: event.peak,
    });
    this.prune();
    this.recalculate();
  }

  private handleEventMark(event: EventMarkEv) {
    const id = `mark-${event.ts}`;
    this.internalEvents.set(id, {
      id,
      timestampMs: event.ts,
      type: "mark",
      label: event.type,
      severity: "info",
      metadata: {
        kind: event.type,
        duration: event.dur_s,
      },
    });
    this.prune();
    this.recalculate();
  }

  private handleAlarm(event: AlarmEv) {
    const id = `alarm-${event.code}`;
    const existing = this.internalEvents.get(id);
    this.internalEvents.set(id, {
      id,
      timestampMs: event.ts,
      type: "alarm",
      label: event.text,
      severity: SEVERITY_MAP[event.sev],
      acknowledged: event.state !== "active",
      metadata: {
        code: event.code,
        state: event.state,
      },
      ...existing,
    });
    this.prune();
    this.recalculate();
  }

  private handleStatus(event: StatusEv) {
    this.nowMs = event.ts;
    if (event.baseline != null) {
      this.baselineOverride = event.baseline;
      this.fetalBuffer.setFallback(event.baseline);
    }
    if (event.varLabel) {
      this.variabilityOverride = VARIABILITY_MAP[event.varLabel] ?? null;
    }
    if (event.hrNow != null) {
      this.hrNow = event.hrNow;
    }
    if (event.sqi != null) {
      this.sqi = clamp(event.sqi > 1 ? event.sqi / 100 : event.sqi, SQI_MIN, SQI_MAX);
    }
    this.remoteAlarmStatus = mapAcogToAlarm(event.acog);
    this.alarmStatus = this.manualAlarmStatus ?? this.remoteAlarmStatus ?? this.alarmStatus;
    this.recalculate();
  }

  private recalculate() {
    this.summary = analyzeMonitoringData(this.dataset);
    if (this.baselineOverride != null) {
      this.summary = {
        ...this.summary,
        baseline: this.baselineOverride,
      };
    }
    if (this.variabilityOverride) {
      this.summary = {
        ...this.summary,
        variability: this.variabilityOverride,
      };
    }
    const derivedStatus = deriveAlarmStatus(this.summary);
    this.alarmStatus = this.manualAlarmStatus ?? this.remoteAlarmStatus ?? derivedStatus;
    const baseAnalysis = analyzeTimeline(this.dataset, this.summary);
    this.analysis = {
      ...baseAnalysis,
      accelerationIntervals: this.projectAccelerations(
        baseAnalysis.accelerationIntervals,
        baseAnalysis.durationSeconds,
      ),
      decelerationIntervals: this.projectDecelerations(
        baseAnalysis.decelerationIntervals,
        baseAnalysis.durationSeconds,
      ),
      variabilitySegments: this.projectVariability(
        baseAnalysis.variabilitySegments,
        baseAnalysis.durationSeconds,
      ),
      contractionIntervals: this.projectContractions(
        baseAnalysis.contractionIntervals,
        baseAnalysis.durationSeconds,
      ),
      events: this.projectEvents(baseAnalysis.events, baseAnalysis.durationSeconds),
      signalQuality: this.sqi,
    };
  }

  private projectAccelerations(
    fallback: TimelineAnalysis["accelerationIntervals"],
    durationSeconds: number,
  ) {
    const origin = this.windowOrigin();
    const segments = this.accelerationWindows
      .map((interval) => projectVariationInterval(interval, origin))
      .filter((segment): segment is NonNullable<typeof segment> => Boolean(segment));
    return segments.length > 0 ? segments : fallback;
  }

  private projectDecelerations(
    fallback: TimelineAnalysis["decelerationIntervals"],
    durationSeconds: number,
  ) {
    const origin = this.windowOrigin();
    const segments = this.decelerationWindows
      .map((interval) => projectVariationInterval(interval, origin))
      .filter((segment): segment is NonNullable<typeof segment> => Boolean(segment));
    return segments.length > 0 ? segments : fallback;
  }

  private projectVariability(
    fallback: TimelineAnalysis["variabilitySegments"],
    durationSeconds: number,
  ) {
    const origin = this.windowOrigin();
    const segments = this.variabilityWindows
      .map((interval) => projectVariabilityInterval(interval, origin))
      .filter((segment): segment is NonNullable<typeof segment> => Boolean(segment));
    return segments.length > 0 ? segments : fallback;
  }

  private projectContractions(
    fallback: TimelineAnalysis["contractionIntervals"],
    durationSeconds: number,
  ) {
    const origin = this.windowOrigin();
    const segments = this.contractionWindows
      .map((interval) => projectContractionInterval(interval, origin))
      .filter((segment): segment is NonNullable<typeof segment> => Boolean(segment));
    return segments.length > 0 ? segments : fallback;
  }

  private projectEvents(
    baseEvents: TimelineAnalysis["events"],
    durationSeconds: number,
  ) {
    const origin = this.windowOrigin();
    const events: MonitoringEvent[] = [...baseEvents];
    for (const event of this.internalEvents.values()) {
      if (event.timestampMs < origin) {
        continue;
      }
      const relative = (event.timestampMs - origin) / 1000;
      if (relative < 0 || relative > durationSeconds) {
        continue;
      }
      events.push({
        id: event.id,
        type: event.type,
        timestamp: relative,
        label: event.label,
        severity: event.severity,
        acknowledged: event.acknowledged,
        metadata: event.metadata,
      });
    }
    events.sort((left, right) => left.timestamp - right.timestamp);
    return deduplicateEvents(events);
  }

  private syncSeries() {
    const fallbackBaseline = this.baselineOverride ?? this.summary?.baseline ?? 0;
    this.fetalBuffer.fill(this.dataset.fetalHeartRate, fallbackBaseline);
    this.uterineBuffer.fill(this.dataset.uterineContraction, 0);
  }

  private prune() {
    const origin = this.windowOrigin();
    this.accelerationWindows = this.accelerationWindows.filter((interval) => interval.end >= origin);
    this.decelerationWindows = this.decelerationWindows.filter((interval) => interval.end >= origin);
    this.variabilityWindows = this.variabilityWindows.filter((interval) => interval.end >= origin);
    this.contractionWindows = this.contractionWindows.filter((interval) => interval.end >= origin);
    for (const [id, event] of this.internalEvents) {
      if (event.timestampMs < origin) {
        this.internalEvents.delete(id);
      }
    }
  }

  private windowOrigin(): number {
    const latest = this.fetalBuffer.latestTimestamp() ?? this.nowMs ?? Date.now();
    const earliest = this.fetalBuffer.oldestTimestamp();
    const candidate = latest - this.windowDurationMs;
    if (earliest != null && earliest > candidate) {
      return earliest;
    }
    return candidate;
  }

  private emit() {
    const snapshot = this.getState();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}

function projectVariationInterval(
  interval: StreamAcceleration | StreamDeceleration,
  origin: number,
) {
  const start = Math.max(interval.start, origin);
  const end = Math.max(interval.end, start);
  if (end <= origin) {
    return null;
  }
  return {
    start: (start - origin) / 1000,
    end: (end - origin) / 1000,
    amplitude: interval.amplitude,
  };
}

function projectVariabilityInterval(interval: StreamVariability, origin: number) {
  const start = Math.max(interval.start, origin);
  const end = Math.max(interval.end, start);
  if (end <= origin) {
    return null;
  }
  return {
    start: (start - origin) / 1000,
    end: (end - origin) / 1000,
    classification: interval.label,
  };
}

function projectContractionInterval(interval: StreamContraction, origin: number) {
  const start = Math.max(interval.start, origin);
  const end = Math.max(interval.end, start);
  if (end <= origin) {
    return null;
  }
  return {
    start: (start - origin) / 1000,
    end: (end - origin) / 1000,
    peak: interval.peak,
  };
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function deduplicateEvents(events: MonitoringEvent[]) {
  const merged = new Map<string, MonitoringEvent>();
  for (const event of events) {
    merged.set(event.id, event);
  }
  return Array.from(merged.values()).sort((left, right) => left.timestamp - right.timestamp);
}

function mapAcogToAlarm(acog: StatusEv["acog"]): AlarmStatus {
  switch (acog) {
    case "I":
      return "normal";
    case "II":
      return "suspicious";
    case "III":
      return "pathological";
    default:
      return "normal";
  }
}
