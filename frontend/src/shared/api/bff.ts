import type {
  Association,
  AssociationId,
  DeviceId,
  DeviceInfo,
  Encounter,
  EncounterId,
  Patient,
  PatientId,
} from "../../features/monitoring/api/contracts";
import type { MonitoringDataset } from "../../features/monitoring/model";

const DEFAULT_API_BASE_PATH = "/api";
const CONFIGURED_API_BASE_URL = readEnv("BFF_API_BASE_URL");
let memoizedApiBaseUrl: string | null = null;

interface PatientResponse {
  ID: string;
  Name: string;
  Age?: number;
  GestationalAge?: number;
  Pregnancies?: number;
  Births?: number;
}

interface AdmissionResponse {
  ID: number;
  PatientID: string;
  Location?: string;
  Doctor?: string;
  StartedAt?: string;
}

interface MonitorPoint {
  Timestamp: number;
  BPM?: number;
  Uterus?: number;
}

interface MonitorResponse {
  heart_rate?: MonitorPoint | null;
  uterus?: MonitorPoint | null;
  is_active?: boolean;
  status?: string;
}

interface CtgMetadataResponse {
  patient_id?: string;
  case_id?: string;
  device?: string;
  location?: string;
  doctor?: string;
  started_at?: string;
}

interface CtgChartResponse {
  patient_id?: string;
  case_id?: string;
  bpm_graph?: MonitorPoint[];
  uterus_graph?: MonitorPoint[];
}

interface ArchiveSearchResponse {
  patient_id?: string;
  from?: string;
  to?: string;
  records?: AdmissionResponse[];
}

export interface ArchiveRecord {
  id: string;
  patientId: PatientId | string;
  location?: string;
  doctor?: string;
  startedAt?: number;
}

export interface MonitorSnapshot {
  timestamp: number;
  heartRate: number | null;
  uterus: number | null;
  active: boolean;
  status?: string;
}

export interface MonitoringBootstrap {
  patient: Patient | null;
  encounter: Encounter | null;
  device: DeviceInfo | null;
  association: Association | null;
  caseId: string | null;
  dataset: MonitoringDataset | null;
  datasetStartedAt: number | null;
}

interface BootstrapOptions {
  patientId: string;
  caseId?: string;
  windowMinutes?: number;
}

export async function loadMonitoringBootstrap({
  patientId,
  caseId = "latest",
  windowMinutes = 60,
}: BootstrapOptions): Promise<MonitoringBootstrap> {
  const [patient, admission] = await Promise.all([
    fetchPatientProfile(patientId),
    fetchLatestAdmission(patientId),
  ]);

  const metadata = await fetchCtgMetadata(patientId, caseId);
  const resolvedCaseId = metadata?.caseId ?? caseId;

  const to = Date.now();
  const from = to - windowMinutes * 60 * 1000;

  const chart = await fetchCtgChart(patientId, resolvedCaseId, from, to);
  const encounter = mergeEncounter(admission, metadata, resolvedCaseId);
  const device = buildDeviceInfo(metadata?.device);
  const association = buildAssociation(
    patient,
    encounter,
    device,
    chart?.startedAt ?? encounter?.startedAt ?? metadata?.startedAt ?? null,
  );

  return {
    patient,
    encounter,
    device,
    association,
    caseId: resolvedCaseId,
    dataset: chart?.dataset ?? null,
    datasetStartedAt: chart?.startedAt ?? null,
  };
}

export async function fetchPatientProfile(patientId: string): Promise<Patient | null> {
  try {
    const response = await requestJson<PatientResponse>(`/patient/${patientId}`);
    return mapPatient(response);
  } catch (error) {
    console.error("Failed to fetch patient profile", error);
    throw error;
  }
}

export async function fetchLatestAdmission(patientId: string): Promise<Encounter | null> {
  try {
    const response = await requestJson<AdmissionResponse>(`/patient/${patientId}/admission`);
    return mapAdmission(response);
  } catch (error) {
    if (isNotFound(error)) {
      return null;
    }
    console.error("Failed to fetch latest admission", error);
    throw error;
  }
}

export async function fetchMonitorSnapshot(patientId: string): Promise<MonitorSnapshot | null> {
  try {
    const response = await requestJson<MonitorResponse>(`/patient/${patientId}/monitor`);
    const timestamp = normalizeTimestamp(response.heart_rate?.Timestamp ?? response.uterus?.Timestamp ?? Date.now());
    return {
      timestamp,
      heartRate: response.heart_rate?.BPM ?? null,
      uterus: response.uterus?.Uterus ?? null,
      active: response.is_active ?? false,
      status: response.status ?? undefined,
    };
  } catch (error) {
    console.error("Failed to fetch monitor snapshot", error);
    return null;
  }
}

export async function fetchCtgMetadata(patientId: string, caseId: string): Promise<{
  caseId: string;
  location?: string;
  doctor?: string;
  startedAt?: number;
  device?: string;
} | null> {
  try {
    const response = await requestJson<CtgMetadataResponse>(`/patient/${patientId}/ctg/${caseId}`);
    return {
      caseId: response.case_id ?? caseId,
      location: response.location,
      doctor: response.doctor,
      startedAt: response.started_at ? normalizeTimestamp(Date.parse(response.started_at)) : undefined,
      device: response.device,
    };
  } catch (error) {
    if (isNotFound(error)) {
      return null;
    }
    console.error("Failed to fetch CTG metadata", error);
    throw error;
  }
}

export async function fetchCtgChart(
  patientId: string,
  caseId: string,
  from: number,
  to: number,
): Promise<{ dataset: MonitoringDataset; startedAt: number | null } | null> {
  try {
    const url = new URL(resolveApiUrl(`/patient/${patientId}/ctg/${caseId}`));
    url.searchParams.set("start", String(from));
    url.searchParams.set("end", String(to));
    const response = await requestJson<CtgChartResponse>(url.toString());
    const fetalSeries = buildSeries(response.bpm_graph, "BPM");
    const uterineSeries = buildSeries(response.uterus_graph, "Uterus");
    const startedAt = fetalSeries.startedAt ?? uterineSeries.startedAt ?? null;
    return {
      dataset: {
        fetalHeartRate: fetalSeries.series,
        uterineContraction: uterineSeries.series,
      },
      startedAt,
    };
  } catch (error) {
    if (isNotFound(error)) {
      return null;
    }
    console.error("Failed to fetch CTG chart", error);
    throw error;
  }
}

export async function searchArchiveRecords(params: {
  patientId?: string;
  from?: string;
  to?: string;
}): Promise<ArchiveRecord[]> {
  try {
    const url = new URL(resolveApiUrl("/archives"));
    if (params.patientId) {
      url.searchParams.set("patient_id", params.patientId);
    }
    if (params.from) {
      url.searchParams.set("from", params.from);
    }
    if (params.to) {
      url.searchParams.set("to", params.to);
    }
    const response = await requestJson<ArchiveSearchResponse>(url.toString());
    return (response.records ?? []).map((record) => ({
      id: String(record.ID),
      patientId: (record.PatientID ?? params.patientId ?? "") as PatientId,
      location: record.Location,
      doctor: record.Doctor,
      startedAt: record.StartedAt ? normalizeTimestamp(Date.parse(record.StartedAt)) : undefined,
    }));
  } catch (error) {
    console.error("Failed to search archives", error);
    return [];
  }
}

function mapPatient(payload: PatientResponse): Patient {
  return {
    id: (payload.ID ?? "") as PatientId,
    display: payload.Name ?? payload.ID ?? "",
    gaWeeks: payload.GestationalAge ?? undefined,
    gravida: payload.Pregnancies ?? undefined,
    para: payload.Births ?? undefined,
    ageYears: payload.Age ?? undefined,
  };
}

function mapAdmission(payload: AdmissionResponse): Encounter {
  return {
    id: String(payload.ID) as EncounterId,
    bed: payload.Location ?? undefined,
    attending: payload.Doctor ?? undefined,
    startedAt: payload.StartedAt ? normalizeTimestamp(Date.parse(payload.StartedAt)) : undefined,
  };
}

function mergeEncounter(
  admission: Encounter | null,
  metadata: { location?: string; doctor?: string; startedAt?: number } | null,
  caseId: string,
): Encounter | null {
  if (!admission && !metadata) {
    return null;
  }
  const base = admission ?? {
    id: (`enc-${caseId || Date.now()}`) as EncounterId,
  };
  return {
    ...base,
    bed: metadata?.location ?? base.bed,
    attending: metadata?.doctor ?? base.attending,
    startedAt: metadata?.startedAt ?? base.startedAt,
  };
}

function buildAssociation(
  patient: Patient | null,
  encounter: Encounter | null,
  device: DeviceInfo | null,
  startedAt?: number | null,
): Association | null {
  if (!patient || !encounter || !device) {
    return null;
  }
  return {
    associationId: (`assoc-${encounter.id}`) as AssociationId,
    patientId: patient.id,
    encounterId: encounter.id,
    deviceId: device.deviceId,
    startedAt: startedAt ?? encounter.startedAt ?? Date.now(),
  };
}

function buildDeviceInfo(label?: string | null): DeviceInfo | null {
  if (!label) {
    return null;
  }
  const [makeModelRaw, fwRaw] = label.split("-").map((part) => part.trim());
  const makeModel = makeModelRaw ?? label;
  const parts = makeModel.split(/\s+/);
  const make = parts.shift() ?? makeModel;
  const model = parts.join(" ") || makeModel.replace(make, "").trim();
  const firmware = fwRaw ?? "";
  const sanitized = `${make}-${model || "device"}`.toLowerCase().replace(/[^a-z0-9-]/g, "-");
  const deviceId = (firmware ? `${sanitized}-${firmware.replace(/[^a-zA-Z0-9]/g, "")}` : sanitized) as DeviceId;
  return {
    deviceId,
    make: make || label,
    model: model || makeModel,
    fw: firmware || "—",
  };
}

function buildSeries(points: MonitorPoint[] | undefined, key: "BPM" | "Uterus"): {
  series: Float32Array;
  startedAt: number | null;
} {
  if (!points || points.length === 0) {
    return { series: new Float32Array(0), startedAt: null };
  }
  const sorted = [...points].sort((left, right) => left.Timestamp - right.Timestamp);
  const values = new Float32Array(sorted.length);
  for (let index = 0; index < sorted.length; index += 1) {
    const value = sorted[index][key];
    values[index] = typeof value === "number" ? value : Number.NaN;
  }
  const firstTimestamp = sorted[0]?.Timestamp ?? Date.now();
  return { series: values, startedAt: normalizeTimestamp(firstTimestamp) };
}

async function requestJson<T>(input: string, init: RequestInit = {}): Promise<T> {
  const url = resolveApiUrl(input);
  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
    },
    ...init,
  });

  const body = await response.text();

  if (!response.ok) {
    const snippet = summarizeBody(body);
    const details = snippet ? ` response body: ${snippet}` : "";
    const error = new Error(
      `Request failed with status ${response.status}${details}`,
    );
    (error as Error & { status?: number }).status = response.status;
    throw error;
  }

  if (response.status === 204 || body.length === 0) {
    return {} as T;
  }

  try {
    return JSON.parse(body) as T;
  } catch (parseError) {
    const snippet = summarizeBody(body);
    const contentType = response.headers.get("content-type");
    const reason = parseError instanceof Error ? parseError.message : String(parseError);
    const hintParts = [
      `Failed to parse JSON response from ${url}`,
      `reason: ${reason}`,
      contentType ? `content-type: ${contentType}` : null,
      snippet ? `body: ${snippet}` : null,
    ].filter(Boolean);
    const error = new Error(hintParts.join(" | "));
    (error as Error & { status?: number }).status = response.status;
    throw error;
  }
}

function summarizeBody(body: string): string {
  if (!body) {
    return "";
  }
  const condensed = body.replace(/\s+/g, " ").trim();
  if (!condensed) {
    return "";
  }
  return condensed.length > 200 ? `${condensed.slice(0, 200)}…` : condensed;
}

function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }

  const base = getApiBaseUrl();
  const normalizedBase = base.endsWith("/") ? base.slice(0, -1) : base;
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${normalizedBase}${normalizedPath}`;
}

function getApiBaseUrl(): string {
  if (memoizedApiBaseUrl) {
    return memoizedApiBaseUrl;
  }

  if (CONFIGURED_API_BASE_URL) {
    const normalized = normalizeBaseUrl(CONFIGURED_API_BASE_URL);
    if (normalized) {
      memoizedApiBaseUrl = normalized;
      return memoizedApiBaseUrl;
    }
  }

  const origin = detectDefaultOrigin().replace(/\/+$/, "");
  const path = DEFAULT_API_BASE_PATH.replace(/^\/+/, "");
  memoizedApiBaseUrl = `${origin}/${path}`;
  return memoizedApiBaseUrl;
}

function detectDefaultOrigin(): string {
  if (typeof window !== "undefined" && window.location) {
    return window.location.origin;
  }
  return "http://localhost";
}

function normalizeBaseUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }

  const candidate = coerceUrl(trimmed);

  try {
    const url = new URL(candidate);
    const serialized = url.toString();
    return serialized.endsWith("/") ? serialized.slice(0, -1) : serialized;
  } catch (error) {
    console.warn(`Invalid API base URL provided: ${value}`, error);
    return null;
  }
}

function coerceUrl(value: string): string {
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value)) {
    return value;
  }
  if (value.startsWith("//")) {
    return `http:${value}`;
  }
  return `http://${value}`;
}

function readEnv(key: string): string | undefined {
  if (typeof process !== "undefined" && process?.env && typeof process.env[key] === "string") {
    return process.env[key];
  }
  const bunGlobal = (globalThis as { Bun?: { env?: Record<string, string> } }).Bun;
  if (bunGlobal?.env && typeof bunGlobal.env[key] === "string") {
    return bunGlobal.env[key];
  }
  return undefined;
}

function normalizeTimestamp(value: number): number {
  if (!Number.isFinite(value)) {
    return Date.now();
  }
  return value > 1_000_000_000_000 ? value : value * 1000;
}

function isNotFound(error: unknown): boolean {
  return typeof error === "object" && error != null && "status" in error && (error as { status?: number }).status === 404;
}
