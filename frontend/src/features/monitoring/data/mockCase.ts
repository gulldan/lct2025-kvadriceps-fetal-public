import type {
  Association,
  AssociationId,
  DeviceId,
  DeviceInfo,
  Encounter,
  EncounterId,
  Patient,
  PatientId,
} from "../api/contracts";
import type { MonitorMode } from "../model";

const patientId = "pat-neo-001" as PatientId;
const encounterId = "enc-neo-001" as EncounterId;
const deviceId = "neo-device-2215" as DeviceId;
const associationId = "assoc-neo-001" as AssociationId;

export const mockPatient: Patient = {
  id: patientId,
  display: "Светлана Иванова",
  gaWeeks: 38,
  gravida: 2,
  para: 1,
  ageYears: 28,
};

export const mockEncounter: Encounter = {
  id: encounterId,
  bed: "LDR 3",
  attending: "Др. Петров",
  startedAt: Date.now() - 45 * 60 * 1000,
};

export const mockDevice: DeviceInfo = {
  deviceId,
  make: "NeoTrace",
  model: "X2",
  fw: "2.4.1",
};

export const mockAssociation: Association = {
  associationId,
  deviceId,
  patientId,
  encounterId,
  startedAt: Date.now() - 50 * 60 * 1000,
};

export const mockMonitorMode: MonitorMode = "Single";
