import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  Association,
  AssociationId,
  DeviceInfo,
  Encounter,
  Patient,
  StreamEvent,
} from "../api/contracts";
import type { MonitorMode, MonitoringDataset, MonitoringSessionController } from "../model";
import type { MonitoringSessionState } from "../store/sessionStore";
import { MonitoringSessionStore } from "../store/sessionStore";
import type { AlarmStatus, PaperSpeed } from "../model";

export interface StreamSource {
  start: (onEvent: (event: StreamEvent) => void) => () => void;
}

export interface UseMonitoringSessionOptions {
  association?: Association | null;
  associationId?: AssociationId | null;
  patient?: Patient | null;
  encounter?: Encounter | null;
  device?: DeviceInfo | null;
  monitorMode?: MonitorMode;
  windowMinutes?: number;
  sampleRate?: number;
  initialDataset?: MonitoringDataset;
  streamSource?: StreamSource | null;
}

export function useMonitoringSession(
  options: UseMonitoringSessionOptions = {},
): MonitoringSessionController {
  const storeRef = useRef<MonitoringSessionStore>();
  if (!storeRef.current) {
    storeRef.current = new MonitoringSessionStore({
      windowMinutes: options.windowMinutes,
      sampleRate: options.sampleRate,
    });
  }
  const store = storeRef.current;

  const [state, setState] = useState<MonitoringSessionState>(store.getState());

  useEffect(() => store.subscribe(setState), [store]);

  useEffect(() => {
    store.setAssociation(options.association ?? null);
  }, [store, options.association]);

  useEffect(() => {
    store.setAssociationId(options.associationId ?? null);
  }, [store, options.associationId]);

  useEffect(() => {
    store.setPatient(options.patient ?? null);
  }, [store, options.patient]);

  useEffect(() => {
    store.setEncounter(options.encounter ?? null);
  }, [store, options.encounter]);

  useEffect(() => {
    store.setDevice(options.device ?? null);
  }, [store, options.device]);

  useEffect(() => {
    if (options.monitorMode) {
      store.setMonitorMode(options.monitorMode);
    }
  }, [store, options.monitorMode]);

  useEffect(() => {
    if (options.initialDataset) {
      store.loadDataset(options.initialDataset, options.association?.startedAt);
    }
  }, [store, options.initialDataset, options.association?.startedAt]);

  useEffect(() => {
    if (!options.streamSource) {
      return;
    }
    const stop = options.streamSource.start((event) => store.ingest(event));
    return () => stop();
  }, [store, options.streamSource]);

  const setPaperSpeed = useCallback(
    (speed: PaperSpeed) => {
      store.setPaperSpeed(speed);
    },
    [store],
  );

  const setAlarmStatus = useCallback(
    (status: AlarmStatus) => {
      store.setAlarmStatus(status);
    },
    [store],
  );

  return useMemo(
    () => ({
      ...state,
      setPaperSpeed,
      setAlarmStatus,
    }),
    [state, setPaperSpeed, setAlarmStatus],
  );
}
