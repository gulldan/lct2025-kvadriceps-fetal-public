import { useEffect, useMemo, useState } from "react";
import { HeartPulseIcon, PhoneIcon, Volume2Icon, VolumeIcon, VolumeXIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { MonitoringSessionController } from "../../monitoring/model";
import { useHeartbeat, useHeartbeatAvailability } from "../hooks/useHeartbeat";
import { NameRandomizer } from "./NameRandomizer";
import { PixelBaby } from "./PixelBaby";
import { SimpleStatus } from "./SimpleStatus";

interface PatientViewProps {
  session: MonitoringSessionController;
}

export function PatientView({ session }: PatientViewProps) {
  const { dataset, summary } = session;
  const { t } = useTranslation();
  const heartbeatSupported = useHeartbeatAvailability();
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [soundVolume, setSoundVolume] = useState(50);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [callRequested, setCallRequested] = useState(false);
  const [isRandomizerOpen, setRandomizerOpen] = useState(false);

  const currentFhr = dataset.fetalHeartRate.at(-1) ?? summary.baseline;
  const displayFhr = Math.round(currentFhr);
  const babyStatus = currentFhr > 110 && currentFhr < 160 ? "active" : "resting";

  const normalizedVolume = useMemo(() => soundVolume / 100, [soundVolume]);

  useHeartbeat({
    bpm: currentFhr,
    enabled: soundEnabled && heartbeatSupported && !audioError,
    volume: normalizedVolume,
    onError: () => {
      setAudioError(t("patientView.soundError"));
      setSoundEnabled(false);
    },
  });

  useEffect(() => {
    if (soundEnabled && !heartbeatSupported) {
      setSoundEnabled(false);
    }
  }, [heartbeatSupported, soundEnabled]);

  const handleCallAssistance = () => {
    setCallRequested(true);
    setTimeout(() => setCallRequested(false), 3000);
  };

  return (
    <div className="flex h-full min-h-[500px] flex-col items-center justify-center rounded-xl bg-[var(--color-bg-tertiary)] p-4 sm:p-6">
      <div className="medical-panel w-full max-w-2xl overflow-hidden rounded-2xl bg-[var(--color-bg-secondary)] shadow-lg">
        <div className="p-4 text-center sm:p-6">
          <h2 className="mb-2 text-xl font-bold text-[var(--color-text-primary)] sm:text-2xl">
            {t("patientView.title")}
          </h2>
          <p className="mb-4 text-[var(--color-text-secondary)] sm:mb-6">
            {t("patientView.subtitle")}
          </p>
          <div className="mb-6 flex flex-col items-center gap-3 sm:mb-8">
            <button
              type="button"
              onClick={() => setRandomizerOpen(true)}
              className="rounded-full transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[var(--color-interactive-primary)]/50"
              aria-label={t("patientView.nameRandomizer.open")}
            >
              <PixelBaby heartRate={currentFhr} status={babyStatus} />
            </button>
            <p className="max-w-xs text-center text-xs text-[var(--color-text-tertiary)]">
              {t("patientView.nameRandomizer.cta")}
            </p>
          </div>
          <div className="mb-6 flex flex-col items-center justify-center gap-4 sm:mb-8 sm:flex-row sm:gap-8">
            <div className="flex flex-col items-center">
              <div className="flex items-center text-3xl font-bold text-[var(--color-text-primary)] sm:text-4xl">
                {displayFhr}
                <HeartPulseIcon className="ml-2 h-6 w-6 text-[var(--color-uc-line)] sm:h-8 sm:w-8" />
              </div>
              <div className="text-sm text-[var(--color-text-secondary)]">{t("patientView.heartRate")}</div>
            </div>
            <SimpleStatus status={babyStatus} />
          </div>

          <div className="mb-4 rounded-xl bg-[var(--color-bg-tertiary)] p-3 sm:mb-6 sm:p-4">
            <div className="mb-2 flex items-center justify-between">
              <div className="font-medium text-[var(--color-text-primary)]">{t("patientView.heartbeatSound")}</div>
              <button
                type="button"
                onClick={() => {
                  if (!heartbeatSupported) return;
                  setAudioError(null);
                  setSoundEnabled((value) => !value);
                }}
                className={`flex min-h-[var(--touch-target-min)] min-w-[var(--touch-target-min)] items-center justify-center rounded-full p-2 transition-colors ${
                  heartbeatSupported ? "hover:bg-[var(--color-bg-primary)]" : "opacity-50"
                }`}
                aria-label={
                  heartbeatSupported
                    ? soundEnabled
                      ? t("patientView.disableSound")
                      : t("patientView.enableSound")
                    : t("patientView.soundUnavailable")
                }
                disabled={!heartbeatSupported}
              >
                {soundEnabled ? (
                  <Volume2Icon className="h-5 w-5 text-[var(--color-interactive-primary)]" />
                ) : (
                  <VolumeXIcon className="h-5 w-5 text-[var(--color-interactive-primary)]" />
                )}
              </button>
            </div>
            {soundEnabled && heartbeatSupported && !audioError && (
              <div className="flex items-center gap-2">
                <VolumeIcon className="h-4 w-4 flex-shrink-0 text-[var(--color-interactive-primary)]" />
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={soundVolume}
                  onChange={(event) => setSoundVolume(Number.parseInt(event.target.value, 10))}
                  className="w-full"
                  style={{ accentColor: "var(--color-interactive-primary)" }}
                  aria-label={t("patientView.volumeControl")}
                />
                <Volume2Icon className="h-4 w-4 flex-shrink-0 text-[var(--color-interactive-primary)]" />
              </div>
            )}
            {audioError && (
              <p className="mt-3 text-sm text-[var(--color-status-warning)]">{audioError}</p>
            )}
          </div>

          <p className="whitespace-pre-line text-sm text-[var(--color-text-tertiary)]">
            {t("patientView.disclaimer")}
          </p>
        </div>
        <div className="bg-[var(--color-interactive-primary)] py-3 px-6 text-center text-white">
          <button
            type="button"
            className={`flex w-full items-center justify-center font-medium min-h-[var(--touch-target-min)] ${callRequested ? "animate-pulse" : ""}`}
            onClick={handleCallAssistance}
            aria-label={t("patientView.callAria")}
          >
            <PhoneIcon className="mr-2 h-4 w-4" />
            {callRequested ? t("patientView.callRequested") : t("patientView.callAssistance")}
          </button>
        </div>
      </div>
      <NameRandomizer open={isRandomizerOpen} onClose={() => setRandomizerOpen(false)} />
    </div>
  );
}
