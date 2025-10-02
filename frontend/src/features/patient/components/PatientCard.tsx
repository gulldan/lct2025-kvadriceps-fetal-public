import { ClipboardListIcon, HeartPulseIcon, RefreshCcwIcon, StethoscopeIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { DeviceInfo, Encounter, Patient } from "../../monitoring/api/contracts";

interface PatientCardProps {
  patient: Patient | null;
  encounter: Encounter | null;
  device: DeviceInfo | null;
  onSync?: () => void;
}

export function PatientCard({ patient, encounter, device, onSync }: PatientCardProps) {
  const { t } = useTranslation();

  const age = patient?.ageYears ? t("patientCard.age", { count: patient.ageYears }) : t("patientCard.ageUnknown");
  const gestation = patient?.gaWeeks
    ? t("patientCard.gestation", { count: patient.gaWeeks })
    : t("patientCard.gestationUnknown");
  const gravida =
    typeof patient?.gravida === "number"
      ? t("patientCard.gravida", { count: patient.gravida })
      : t("patientCard.gravidaUnknown");
  const para =
    typeof patient?.para === "number"
      ? t("patientCard.para", { count: patient.para })
      : t("patientCard.paraUnknown");

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col" style={{ gap: "var(--section-gap)" }}>
      <header className="panel rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-md">
        <div className="flex flex-wrap items-start justify-between" style={{ gap: "var(--control-gap)" }}>
          <div>
            <h1 className="text-2xl font-semibold text-[var(--color-text-primary)]">{patient?.display ?? t("patientCard.unknown")}</h1>
            <p className="mt-1 text-sm text-[var(--color-text-secondary)]">{t("patientCard.summary")}</p>
          </div>
          <button
            type="button"
            onClick={() => onSync?.()}
            className="inline-flex min-h-[var(--touch-target-min)] items-center gap-2 rounded-lg bg-[var(--color-interactive-primary)] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[var(--color-interactive-hover)]"
          >
            <RefreshCcwIcon className="h-4 w-4" aria-hidden />
            {t("patientCard.sync")}
          </button>
        </div>
      </header>

      <section className="panel rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-sm" aria-labelledby="patient-overview">
        <div className="flex items-center" style={{ gap: "var(--control-gap)" }}>
          <HeartPulseIcon className="h-6 w-6 text-[var(--color-text-tertiary)]" aria-hidden />
          <div>
            <h2 id="patient-overview" className="text-lg font-semibold text-[var(--color-text-primary)]">
              {t("patientCard.demographics")}
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)]">{t("patientCard.demographicsHint")}</p>
          </div>
        </div>
        <dl className="mt-4 grid gap-4 md:grid-cols-2">
          <InfoRow label={t("patientCard.ageLabel")} value={age} />
          <InfoRow label={t("patientCard.gestationLabel")} value={gestation} />
          <InfoRow label={t("patientCard.gravidaLabel")} value={gravida} />
          <InfoRow label={t("patientCard.paraLabel")} value={para} />
        </dl>
      </section>

      <section className="panel rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-sm" aria-labelledby="encounter-details">
        <div className="flex items-center" style={{ gap: "var(--control-gap)" }}>
          <StethoscopeIcon className="h-6 w-6 text-[var(--color-text-tertiary)]" aria-hidden />
          <div>
            <h2 id="encounter-details" className="text-lg font-semibold text-[var(--color-text-primary)]">
              {t("patientCard.encounter")}
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)]">{t("patientCard.encounterHint")}</p>
          </div>
        </div>
        <dl className="mt-4 grid gap-4 md:grid-cols-2">
          <InfoRow label={t("patientCard.locationLabel")} value={encounter?.bed ?? t("patientCard.locationUnknown")} />
          <InfoRow label={t("patientCard.attendingLabel")} value={encounter?.attending ?? t("patientCard.attendingUnknown")} />
          <InfoRow
            label={t("patientCard.startedLabel")}
            value={encounter?.startedAt ? formatStartedAt(encounter.startedAt, t("patientCard.startedFormat")) : t("patientCard.startedUnknown")}
          />
        </dl>
      </section>

      <section className="panel rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] shadow-sm" aria-labelledby="device-details">
        <div className="flex items-center" style={{ gap: "var(--control-gap)" }}>
          <ClipboardListIcon className="h-6 w-6 text-[var(--color-text-tertiary)]" aria-hidden />
          <div>
            <h2 id="device-details" className="text-lg font-semibold text-[var(--color-text-primary)]">
              {t("patientCard.device")}
            </h2>
            <p className="text-sm text-[var(--color-text-secondary)]">{t("patientCard.deviceHint")}</p>
          </div>
        </div>
        <dl className="mt-4 grid gap-4 md:grid-cols-3">
          <InfoRow label={t("patientCard.deviceMake")} value={device?.make ?? t("patientCard.deviceUnknown")} />
          <InfoRow label={t("patientCard.deviceModel")} value={device?.model ?? t("patientCard.deviceUnknown")} />
          <InfoRow label={t("patientCard.deviceFirmware")} value={device?.fw ?? t("patientCard.deviceUnknown")} />
        </dl>
      </section>
    </div>
  );
}

interface InfoRowProps {
  label: string;
  value: string;
}

function InfoRow({ label, value }: InfoRowProps) {
  return (
    <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-tertiary)]/40 p-4">
      <dt className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-tertiary)]">{label}</dt>
      <dd className="mt-1 text-sm font-medium text-[var(--color-text-primary)]">{value}</dd>
    </div>
  );
}

function formatStartedAt(timestamp: number, format: string): string {
  const date = new Date(timestamp);
  const formattedDate = date.toLocaleDateString();
  const formattedTime = date.toLocaleTimeString();
  return format.replace("{{date}}", formattedDate).replace("{{time}}", formattedTime);
}
