import { describe, expect, it } from "bun:test";
import { fireEvent } from "@testing-library/react";
import { PatientCard } from "../PatientCard";
import type {
  DeviceId,
  DeviceInfo,
  Encounter,
  EncounterId,
  Patient,
  PatientId,
} from "../../../monitoring/api/contracts";
import { renderWithI18n } from "../../../../test/utils";

describe("PatientCard", () => {
  it("shows patient demographics and encounter information", () => {
    const patient: Patient = {
      id: "pat-neo-001" as PatientId,
      display: "Светлана Иванова",
      gaWeeks: 38,
      gravida: 2,
      para: 1,
      ageYears: 28,
    };
    const encounter: Encounter = {
      id: "enc-01" as EncounterId,
      bed: "LDR 3",
      attending: "Др. Петров",
      startedAt: new Date("2024-05-01T08:30:00Z").getTime(),
    };
    const device: DeviceInfo = {
      deviceId: "neo-01" as DeviceId,
      make: "NeoTrace",
      model: "X2",
      fw: "2.4.1",
    };
    let syncCount = 0;

    const { getByText, getByRole } = renderWithI18n(
      <PatientCard
        patient={patient}
        encounter={encounter}
        device={device}
        onSync={() => {
          syncCount += 1;
        }}
      />,
    );

    expect(getByText("Светлана Иванова")).toBeInTheDocument();
    expect(getByText("28 лет")).toBeInTheDocument();
    expect(getByText("Гестационный срок")).toBeInTheDocument();
    expect(getByText("38 нед.")).toBeInTheDocument();
    expect(getByText("Беременность 2")).toBeInTheDocument();
    expect(getByText("Роды 1")).toBeInTheDocument();
    expect(getByText("LDR 3")).toBeInTheDocument();
    expect(getByText("Др. Петров")).toBeInTheDocument();
    expect(getByText("NeoTrace")).toBeInTheDocument();
    expect(getByText("X2")).toBeInTheDocument();
    expect(getByText("2.4.1")).toBeInTheDocument();

    fireEvent.click(getByRole("button", { name: "Синхронизировать с МИС" }));
    expect(syncCount).toBe(1);
  });
});
