import type {
  AlarmAckRequest,
  AlarmSilenceRequest,
  AssociateRequest,
  AssociateResponse,
  AssociationId,
  DisassociateRequest,
  EventMarkRequest,
  ExportParams,
  PatientLookupResponse,
  PdfParams,
} from "./contracts";

interface RequestOptions {
  baseUrl?: string;
  signal?: AbortSignal;
  headers?: HeadersInit;
}

function resolveUrl(path: string, baseUrl?: string) {
  if (!baseUrl) {
    return path;
  }
  if (baseUrl.endsWith("/")) {
    return `${baseUrl.slice(0, -1)}${path}`;
  }
  return `${baseUrl}${path}`;
}

function resolveOrigin() {
  if (typeof window !== "undefined" && window.location) {
    return window.location.origin;
  }
  return "http://localhost";
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, init);
  if (!response.ok) {
    const message = await safeReadError(response);
    throw new Error(message || `Request failed with status ${response.status}`);
  }
  if (response.status === 204) {
    return {} as T;
  }
  return (await response.json()) as T;
}

async function safeReadError(response: Response): Promise<string | null> {
  try {
    const data = await response.json();
    if (typeof data === "object" && data && "message" in data) {
      return String(data.message);
    }
  } catch (error) {
    // ignore json parse errors
  }
  return null;
}

function withJson(body: unknown, options?: RequestOptions): RequestInit {
  return {
    method: "POST",
    body: JSON.stringify(body ?? {}),
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers ?? {}),
    },
    signal: options?.signal,
  };
}

export async function patientLookup(query: string, options?: RequestOptions): Promise<PatientLookupResponse> {
  const url = new URL(resolveUrl("/mis/patient-lookup", options?.baseUrl), resolveOrigin());
  url.searchParams.set("q", query);
  return requestJson<PatientLookupResponse>(url.toString(), {
    method: "GET",
    signal: options?.signal,
    headers: options?.headers,
  });
}

export async function associateDevice(
  payload: AssociateRequest,
  options?: RequestOptions,
): Promise<AssociateResponse> {
  const url = resolveUrl("/device/associate", options?.baseUrl);
  return requestJson<AssociateResponse>(url, withJson(payload, options));
}

export async function disassociateDevice(
  payload: DisassociateRequest,
  options?: RequestOptions,
): Promise<{ ok: true; endedAt: number }> {
  const url = resolveUrl("/device/disassociate", options?.baseUrl);
  return requestJson<{ ok: true; endedAt: number }>(url, withJson(payload, options));
}

export async function acknowledgeAlarm(
  payload: AlarmAckRequest,
  options?: RequestOptions,
): Promise<{ ok: true }> {
  const url = resolveUrl("/alarm/ack", options?.baseUrl);
  return requestJson<{ ok: true }>(url, withJson(payload, options));
}

export async function silenceAlarm(
  payload: AlarmSilenceRequest,
  options?: RequestOptions,
): Promise<{ ok: true; until: number }> {
  const url = resolveUrl("/alarm/silence", options?.baseUrl);
  return requestJson<{ ok: true; until: number }>(url, withJson(payload, options));
}

export async function submitEventMark(
  payload: EventMarkRequest,
  options?: RequestOptions,
): Promise<{ ok: true }> {
  const url = resolveUrl("/event/mark", options?.baseUrl);
  return requestJson<{ ok: true }>(url, withJson(payload, options));
}

export async function requestPdf(
  params: PdfParams,
  options?: RequestOptions,
): Promise<Response> {
  const url = new URL(resolveUrl("/pdf", options?.baseUrl), resolveOrigin());
  applyExportParams(url, params);
  return fetch(url.toString(), {
    method: "GET",
    signal: options?.signal,
    headers: options?.headers,
  });
}

export async function requestExport(
  params: ExportParams,
  options?: RequestOptions,
): Promise<Response> {
  const url = new URL(resolveUrl("/export", options?.baseUrl), resolveOrigin());
  applyExportParams(url, params);
  return fetch(url.toString(), {
    method: "GET",
    signal: options?.signal,
    headers: options?.headers,
  });
}

function applyExportParams(url: URL, params: ExportParams | PdfParams) {
  url.searchParams.set("associationId", params.associationId);
  url.searchParams.set("from", String(params.from));
  url.searchParams.set("to", String(params.to));
  if ("speed" in params) {
    url.searchParams.set("speed", String(params.speed));
  }
}

export function buildStreamUrl(associationId: AssociationId, baseUrl?: string): string {
  const path = `/stream?associationId=${associationId}`;
  return resolveUrl(path, baseUrl);
}
