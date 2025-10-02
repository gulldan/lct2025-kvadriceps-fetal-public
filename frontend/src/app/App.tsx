import { useCallback, useEffect, useMemo, useState } from "react";
import { ArchiveIcon, HelpCircleIcon, HomeIcon, MonitorIcon, SettingsIcon, UserCircleIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ClinicalDashboard } from "../features/monitoring/components/ClinicalDashboard";
import type { AssociationId, EncounterId, PatientId } from "../features/monitoring/api/contracts";
import { useMonitoringSession, type StreamSource } from "../features/monitoring/hooks";
import { SettingsPage } from "../features/settings/components/SettingsPage";
import { PatientView } from "../features/patient/components/PatientView";
import { PatientCard } from "../features/patient/components/PatientCard";
import { ArchiveBrowser } from "../features/archives/components/ArchiveBrowser";
import { HelpPage } from "../features/help/components/HelpPage";
import { useSettings } from "../shared/providers/settings";
import type { NotificationItem } from "../shared/types";
import { useInterfaceMode } from "./hooks/useInterfaceMode";
import { ApplicationLayout } from "./layout/ApplicationLayout";
import type { AppNavigationItem, AppView, DrawerProfile } from "./types/navigation";
import { APP_COMMIT_HASH, APP_VERSION } from "../shared/config/appMetadata";
import { fetchMonitorSnapshot, loadMonitoringBootstrap, type MonitoringBootstrap } from "../shared/api/bff";

const DEFAULT_PATIENT_ID = "pat-neo-001" as PatientId;
const MONITOR_REFRESH_INTERVAL_MS = 5000;

export function App() {
  const { t } = useTranslation();
  const { mode, setMode } = useInterfaceMode();
  const [view, setView] = useState<AppView>("dashboard");
  const [bootstrap, setBootstrap] = useState<MonitoringBootstrap | null>(null);
  const [loadingBootstrap, setLoadingBootstrap] = useState(false);
  const [bootstrapError, setBootstrapError] = useState<string | null>(null);

  const loadBootstrap = useCallback(async () => {
    setLoadingBootstrap(true);
    setBootstrapError(null);
    try {
      const data = await loadMonitoringBootstrap({ patientId: DEFAULT_PATIENT_ID });
      setBootstrap(data);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setBootstrapError(message);
    } finally {
      setLoadingBootstrap(false);
    }
  }, []);

  useEffect(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  const streamSource = useMemo<StreamSource | null>(() => {
    if (!bootstrap?.association || !bootstrap.patient || !bootstrap.encounter) {
      return null;
    }
    return createMonitorStream({
      patientId: bootstrap.patient.id,
      encounterId: bootstrap.encounter.id,
      associationId: bootstrap.association.associationId,
    });
  }, [bootstrap]);

  const session = useMonitoringSession({
    association: bootstrap?.association ?? undefined,
    associationId: bootstrap?.association?.associationId ?? null,
    patient: bootstrap?.patient ?? null,
    encounter: bootstrap?.encounter ?? null,
    device: bootstrap?.device ?? null,
    monitorMode: "Single",
    initialDataset: bootstrap?.dataset ?? undefined,
    streamSource,
  });
  const {
    settings: { paperSpeed },
  } = useSettings();

  const { setPaperSpeed, paperSpeed: activePaperSpeed } = session;

  useEffect(() => {
    if (paperSpeed !== activePaperSpeed) {
      setPaperSpeed(paperSpeed);
    }
  }, [paperSpeed, activePaperSpeed, setPaperSpeed]);

  const navigationItems = useMemo<AppNavigationItem[]>(
    () => [
      {
        id: "dashboard",
        label: t("navigation.dashboard.label"),
        description: t("navigation.dashboard.description"),
        icon: <HomeIcon className="h-5 w-5" aria-hidden />,
        mode: "clinical",
      },
      {
        id: "patientCard",
        label: t("navigation.patientCard.label"),
        description: t("navigation.patientCard.description"),
        icon: <UserCircleIcon className="h-5 w-5" aria-hidden />,
        mode: "clinical",
      },
      {
        id: "patientScreen",
        label: t("navigation.patientScreen.label"),
        description: t("navigation.patientScreen.description"),
        icon: <MonitorIcon className="h-5 w-5" aria-hidden />,
        mode: "patient",
      },
      {
        id: "archives",
        label: t("navigation.archives.label"),
        description: t("navigation.archives.description"),
        icon: <ArchiveIcon className="h-5 w-5" aria-hidden />,
        mode: "clinical",
      },
      {
        id: "settings",
        label: t("navigation.settings.label"),
        description: t("navigation.settings.description"),
        icon: <SettingsIcon className="h-5 w-5" aria-hidden />,
        mode: "clinical",
      },
      {
        id: "help",
        label: t("navigation.help.label"),
        description: t("navigation.help.description"),
        icon: <HelpCircleIcon className="h-5 w-5" aria-hidden />,
        mode: "clinical",
      },
    ],
    [t],
  );

  const notifications = useMemo<NotificationItem[]>(
    () => [
      {
        id: "alert-loss-contact",
        severity: "critical",
        title: t("notifications.lossContact.title"),
        description: t("notifications.lossContact.description"),
        timestamp: t("notifications.timestamp.minutesAgo", { count: 2 }),
      },
      {
        id: "alert-sqi-drop",
        severity: "warning",
        title: t("notifications.sqiDrop.title"),
        description: t("notifications.sqiDrop.description"),
        timestamp: t("notifications.timestamp.minutesAgo", { count: 5 }),
      },
      {
        id: "alert-paper-low",
        severity: "info",
        title: t("notifications.paperLow.title"),
        description: t("notifications.paperLow.description"),
        timestamp: t("notifications.timestamp.justNow"),
      },
    ],
    [t],
  );

  useEffect(() => {
    const targetMode = navigationItems.find((item) => item.id === view)?.mode ?? "clinical";
    if (mode !== targetMode) {
      setMode(targetMode);
    }
  }, [mode, navigationItems, setMode, view]);

  const handleSyncMis = useCallback(() => {
    void loadBootstrap();
  }, [loadBootstrap]);

  const patient = session.patient;
  const encounter = session.encounter;
  const device = session.device;

  const profile: DrawerProfile = {
    name: patient?.display ?? t("patientCard.unknown"),
    identifier: patient ? t("navigation.identifier", { id: patient.id }) : undefined,
    details: patient?.gaWeeks ? t("navigation.gaWeeks", { count: patient.gaWeeks }) : undefined,
    location: encounter?.bed ? t("navigation.location", { bed: encounter.bed }) : undefined,
  };

  const activeItem = navigationItems.find((item) => item.id === view);

  const content = (() => {
    if (bootstrapError) {
      return (
        <div className="panel rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-6 text-center">
          <h2 className="text-lg font-semibold text-[var(--color-text-primary)]">{t("app.bootstrapError")}</h2>
          <p className="mt-2 text-sm text-[var(--color-text-secondary)]">{bootstrapError}</p>
        </div>
      );
    }
    if (loadingBootstrap && !patient) {
      return (
        <div className="panel rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-6 text-center">
          <h2 className="text-lg font-semibold text-[var(--color-text-primary)]">{t("app.loadingData")}</h2>
          <p className="mt-2 text-sm text-[var(--color-text-secondary)]">{t("app.loadingDataHint")}</p>
        </div>
      );
    }
    switch (view) {
      case "dashboard":
        return <ClinicalDashboard session={session} />;
      case "patientCard":
        return <PatientCard patient={patient} encounter={encounter} device={device} onSync={handleSyncMis} />;
      case "patientScreen":
        return <PatientView session={session} />;
      case "archives":
        return <ArchiveBrowser defaultPatientId={patient?.id ?? ""} loading={loadingBootstrap} />;
      case "settings":
        return <SettingsPage />;
      case "help":
        return <HelpPage version={APP_VERSION} commitHash={APP_COMMIT_HASH} />;
      default:
        return <ClinicalDashboard session={session} />;
    }
  })();

  return (
    <ApplicationLayout
      mode={mode}
      title={t("appName")}
      subtitle={activeItem?.label}
      navigationItems={navigationItems}
      activeView={view}
      onNavigate={setView}
      profile={profile}
      notifications={notifications}
    >
      {content}
    </ApplicationLayout>
  );
}

function createMonitorStream({
  patientId,
  encounterId,
  associationId,
}: {
  patientId: PatientId;
  encounterId: EncounterId;
  associationId: AssociationId;
}): StreamSource {
  return {
    start(onEvent) {
      let stopped = false;
      let timeout: ReturnType<typeof setTimeout> | undefined;

      const poll = async () => {
        if (stopped) {
          return;
        }
        try {
          const snapshot = await fetchMonitorSnapshot(patientId);
          if (snapshot) {
            onEvent({
              kind: "sample",
              ts: snapshot.timestamp,
              associationId,
              patientId,
              encounterId,
              fhr: snapshot.heartRate ?? undefined,
              uc: snapshot.uterus ?? undefined,
              sqi: snapshot.active ? 1 : 0,
            });
          }
        } catch (error) {
          console.error("Failed to poll monitor snapshot", error);
        } finally {
          if (!stopped) {
            timeout = setTimeout(poll, MONITOR_REFRESH_INTERVAL_MS);
          }
        }
      };

      void poll();

      return () => {
        stopped = true;
        if (timeout) {
          clearTimeout(timeout);
        }
      };
    },
  };
}
