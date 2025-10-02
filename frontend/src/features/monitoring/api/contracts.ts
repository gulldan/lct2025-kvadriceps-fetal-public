export type Brand<K, T> = K & { __brand: T };

export type DeviceId = Brand<string, "DeviceId">;
export type PatientId = Brand<string, "PatientId">;
export type EncounterId = Brand<string, "EncounterId">;
export type AssociationId = Brand<string, "AssociationId">;
export type LocalTempId = Brand<string, "LocalTempId">;

export interface Patient {
  id: PatientId;
  display: string;
  gaWeeks?: number;
  gravida?: number;
  para?: number;
  ageYears?: number;
}

export interface Encounter {
  id: EncounterId;
  bed?: string;
  attending?: string;
  startedAt?: number;
}

export interface DeviceInfo {
  deviceId: DeviceId;
  make: string;
  model: string;
  fw: string;
}

export interface Association {
  associationId: AssociationId;
  deviceId: DeviceId;
  patientId: PatientId;
  encounterId: EncounterId;
  startedAt: number;
  endedAt?: number;
}

export type AssocState = "UNBOUND" | "BINDING" | "BOUND" | "ERROR";

export type Sev = "HIGH" | "MED" | "LOW";
export type DecelType = "early" | "late" | "variable";
export type VarLabel = "L" | "N" | "H";

export interface SampleEv {
  kind: "sample";
  ts: number;
  associationId: AssociationId;
  patientId: PatientId;
  encounterId: EncounterId;
  fhr?: number;
  uc?: number;
  sqi?: number;
}

export interface BaselineEv {
  kind: "baseline";
  ts: number;
  associationId: AssociationId;
  patientId: PatientId;
  encounterId: EncounterId;
  value: number;
}

export interface AccelEv {
  kind: "accel";
  t0: number;
  t1: number;
  height: number;
  associationId: AssociationId;
}

export interface DecelEv {
  kind: "decel";
  t0: number;
  t1: number;
  depth: number;
  type: DecelType;
  associationId: AssociationId;
}

export interface VariabEv {
  kind: "variability";
  t0: number;
  t1: number;
  label: VarLabel;
  amp: number;
  associationId: AssociationId;
}

export interface UcContrEv {
  kind: "uc_contraction";
  t0: number;
  peak: number;
  t1: number;
  associationId: AssociationId;
}

export interface EventMarkEv {
  kind: "event";
  ts: number;
  associationId: AssociationId;
  type: "move" | "drug" | "pos" | "manual";
  dur_s?: number;
}

export interface AlarmEv {
  kind: "alarm";
  ts: number;
  associationId: AssociationId;
  sev: Sev;
  code: string;
  text: string;
  state: "active" | "acked" | "silenced";
}

export interface StatusEv {
  kind: "status";
  ts: number;
  associationId: AssociationId;
  acog: "I" | "II" | "III";
  baseline?: number;
  varLabel?: VarLabel;
  hrNow?: number;
  sqi?: number;
  device: string;
  model: string;
  thresholds: string;
}

export type StreamEvent =
  | SampleEv
  | BaselineEv
  | AccelEv
  | DecelEv
  | VariabEv
  | UcContrEv
  | EventMarkEv
  | AlarmEv
  | StatusEv;

export interface PatientLookupResponse {
  patients: Patient[];
  encounters: Encounter[];
}

export interface AssociateRequest {
  deviceId: DeviceId;
  patientId: PatientId;
  encounterId: EncounterId;
}

export interface AssociateResponse {
  association: Association;
  device: DeviceInfo;
}

export interface DisassociateRequest {
  associationId: AssociationId;
}

export interface AlarmAckRequest {
  associationId: AssociationId;
  alarmCode: string;
  ts: number;
}

export interface AlarmSilenceRequest {
  associationId: AssociationId;
  minutes: number;
}

export interface EventMarkRequest {
  associationId: AssociationId;
  ts: number;
  type: EventMarkEv["type"];
  dur_s?: number;
}

export interface ExportParams {
  associationId: AssociationId;
  from: number;
  to: number;
}

export interface PdfParams extends ExportParams {
  speed: 1 | 2 | 3;
}
