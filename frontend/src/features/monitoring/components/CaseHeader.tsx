import { BadgeInfoIcon, CalendarIcon, MapPinIcon, StethoscopeIcon, UserIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { AssociationId, DeviceInfo, Encounter, Patient } from "../api/contracts";
import type { MonitorMode } from "../model";

interface CaseHeaderProps {
  patient: Patient | null;
  encounter: Encounter | null;
  device: DeviceInfo | null;
  monitorMode: MonitorMode;
  associationId?: AssociationId | null;
}

export function CaseHeader({ patient, encounter, device, monitorMode, associationId }: CaseHeaderProps) {
  const { t } = useTranslation();

  const patientLine = [
    patient?.id ? t("clinician.caseHeader.patientId", { id: patient.id }) : null,
    patient?.ageYears != null ? t("clinician.caseHeader.age", { age: patient.ageYears }) : null,
    associationId ? t("clinician.caseHeader.association", { id: associationId }) : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const modeLabel = monitorMode === "Twin" ? t("clinician.caseHeader.modeTwin") : t("clinician.caseHeader.modeSingle");
  const startedLabel = encounter?.startedAt
    ? t("clinician.caseHeader.started", { time: formatTime(encounter.startedAt) })
    : undefined;

  return (
    <header className="panel rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-sm">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--color-bg-tertiary)]">
            <UserIcon className="h-5 w-5 text-[var(--color-text-secondary)]" />
          </span>
          <div>
            <div className="text-lg font-semibold text-[var(--color-text-primary)]">
              {patient?.display ?? t("clinician.caseHeader.unknownPatient")}
            </div>
            {patientLine && (
              <div className="text-sm text-[var(--color-text-secondary)]">{patientLine}</div>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs uppercase tracking-wide text-[var(--color-text-secondary)]">
          <span className="rounded-full bg-[var(--color-bg-tertiary)] px-2 py-1 font-medium">{modeLabel}</span>
          {startedLabel && (
            <span className="rounded-full bg-[var(--color-bg-tertiary)] px-2 py-1 font-medium">{startedLabel}</span>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-3 text-sm text-[var(--color-text-secondary)] sm:grid-cols-2 lg:grid-cols-4">
        <InfoItem
          icon={<CalendarIcon className="h-4 w-4" />}
          label={t("clinician.caseHeader.gestationalAge")}
          value={buildPregnancySummary(patient, t)}
        />
        <InfoItem
          icon={<BadgeInfoIcon className="h-4 w-4" />}
          label={t("clinician.caseHeader.encounter")}
          value={encounter?.id ?? "—"}
        />
        <InfoItem
          icon={<MapPinIcon className="h-4 w-4" />}
          label={t("clinician.caseHeader.location")}
          value={encounter?.bed ?? "—"}
        />
        <InfoItem
          icon={<StethoscopeIcon className="h-4 w-4" />}
          label={t("clinician.caseHeader.clinician")}
          value={encounter?.attending ?? "—"}
        />
        <InfoItem
          icon={<BadgeInfoIcon className="h-4 w-4" />}
          label={t("clinician.caseHeader.device")}
          value={device ? `${device.make} ${device.model} · ${device.fw}` : "—"}
        />
      </div>
    </header>
  );
}

function InfoItem({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-start gap-2">
      <span className="mt-0.5 text-[var(--color-text-secondary)]">{icon}</span>
      <div>
        <div className="text-xs uppercase tracking-wide text-[var(--color-text-tertiary)]">{label}</div>
        <div className="font-medium text-[var(--color-text-primary)]">{value}</div>
      </div>
    </div>
  );
}

function buildPregnancySummary(
  patient: Patient | null,
  t: (key: string, options?: Record<string, unknown>) => string,
): string {
  if (!patient) {
    return "—";
  }
  const parts: string[] = [];
  if (patient.gaWeeks != null) {
    parts.push(t("clinician.caseHeader.gestationalWeeks", { weeks: patient.gaWeeks }));
  }
  if (patient.gravida != null || patient.para != null) {
    parts.push(
      t("clinician.caseHeader.gravidaPara", {
        gravida: patient.gravida ?? 0,
        para: patient.para ?? 0,
      }),
    );
  }
  return parts.length > 0 ? parts.join(" · ") : "—";
}

function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
