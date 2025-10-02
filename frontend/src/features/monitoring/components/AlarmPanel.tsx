import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  BellIcon,
  BellOffIcon,
  CheckCircleIcon,
  EyeIcon,
  HistoryIcon,
  InfoIcon,
  Volume2Icon,
  VolumeIcon,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { AlarmStatus } from "../model";

export interface AlarmEvent {
  id: string;
  time: string;
  timestamp: number;
  type: "high" | "medium" | "low";
  messageKey: string;
  descriptionKey: string;
  acknowledged: boolean;
  code: string;
  technicalCode: string;
}

export interface AlarmPanelCommand {
  id: number;
  type: "acknowledgeAll" | "toggleMute" | "showLog" | "hideLog";
}

export const DEFAULT_ACTIVE_ALARMS: AlarmEvent[] = [
  {
    id: "alarm1",
    time: "10:42:15",
    timestamp: 42 * 60 + 15,
    type: "high",
    messageKey: "alarms.messages.bradycardia",
    descriptionKey: "alarms.descriptions.bradycardia",
    acknowledged: false,
    code: "FHR-L1",
    technicalCode: "IEC-H-01",
  },
  {
    id: "alarm2",
    time: "10:38:22",
    timestamp: 38 * 60 + 22,
    type: "medium",
    messageKey: "alarms.messages.reducedVariability",
    descriptionKey: "alarms.descriptions.reducedVariability",
    acknowledged: false,
    code: "VAR-L1",
    technicalCode: "IEC-M-03",
  },
  {
    id: "alarm3",
    time: "10:35:47",
    timestamp: 35 * 60 + 47,
    type: "low",
    messageKey: "alarms.messages.signalQuality",
    descriptionKey: "alarms.descriptions.signalQuality",
    acknowledged: false,
    code: "SQI-L1",
    technicalCode: "IEC-L-02",
  },
];

export const DEFAULT_ALARM_HISTORY: AlarmEvent[] = [
  ...DEFAULT_ACTIVE_ALARMS,
  {
    id: "alarm4",
    time: "10:28:05",
    timestamp: 28 * 60 + 5,
    type: "medium",
    messageKey: "alarms.messages.variableDeceleration",
    descriptionKey: "alarms.descriptions.variableDeceleration",
    acknowledged: true,
    code: "DEC-V1",
    technicalCode: "IEC-M-07",
  },
  {
    id: "alarm5",
    time: "10:22:31",
    timestamp: 22 * 60 + 31,
    type: "low",
    messageKey: "alarms.messages.maternalHR",
    descriptionKey: "alarms.descriptions.maternalHR",
    acknowledged: true,
    code: "MHR-C1",
    technicalCode: "IEC-L-04",
  },
];

interface AlarmPanelProps {
  status: AlarmStatus;
  onStatusChange: (status: AlarmStatus) => void;
  activeAlarms: AlarmEvent[];
  history: AlarmEvent[];
  onAcknowledgeAlarm: (id: string) => void;
  command?: AlarmPanelCommand | null;
  onCommandHandled?: (command: AlarmPanelCommand) => void;
}

const SILENCE_SECONDS = 180;

export function AlarmPanel({
  status,
  onStatusChange,
  activeAlarms,
  history,
  onAcknowledgeAlarm,
  command,
  onCommandHandled,
}: AlarmPanelProps) {
  const { t } = useTranslation();
  const [alarmsMuted, setAlarmsMuted] = useState(false);
  const [silenceRemaining, setSilenceRemaining] = useState<number | null>(null);
  const [showAlarmInfo, setShowAlarmInfo] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [alarmVolume, setAlarmVolume] = useState(70);

  const toggleMute = useCallback(() => {
    setAlarmsMuted((value) => !value);
  }, []);

  const visibleAlarms = useMemo(
    () => (showHistory ? history : activeAlarms),
    [showHistory, history, activeAlarms],
  );

  useEffect(() => {
    if (!command) {
      return;
    }

    switch (command.type) {
      case "acknowledgeAll": {
        activeAlarms.forEach((alarm) => {
          if (!alarm.acknowledged) {
            onAcknowledgeAlarm(alarm.id);
          }
        });
        break;
      }
      case "toggleMute": {
        toggleMute();
        break;
      }
      case "showLog": {
        setShowHistory(true);
        break;
      }
      case "hideLog": {
        setShowHistory(false);
        break;
      }
      default:
        break;
    }

    onCommandHandled?.(command);
  }, [activeAlarms, command, onAcknowledgeAlarm, onCommandHandled, toggleMute]);

  useEffect(() => {
    if (!alarmsMuted) {
      setSilenceRemaining(null);
      return;
    }

    setSilenceRemaining((current) => current ?? SILENCE_SECONDS);
    const interval = window.setInterval(() => {
      setSilenceRemaining((current) => {
        if (current === null) {
          return null;
        }
        if (current <= 1) {
          setAlarmsMuted(false);
          return null;
        }
        return current - 1;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [alarmsMuted]);

  const formattedSilence = silenceRemaining !== null ? formatTimer(silenceRemaining) : null;

  return (
    <div className="flex h-full max-h-[480px] flex-col">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-lg font-bold text-[var(--color-text-primary)]">{t("alarms.title")}</h3>
        <div className="flex items-center gap-2">
          <button
            className={`flex items-center rounded-md p-1.5 ${
              alarmsMuted ? "bg-[var(--color-bg-tertiary)]" : "hover:bg-[var(--color-bg-tertiary)]"
            }`}
            onClick={toggleMute}
            aria-label={alarmsMuted ? t("alarms.enable") : t("alarms.mute")}
            title={alarmsMuted ? t("alarms.enable") : t("alarms.mute")}
          >
            {alarmsMuted ? (
              <BellOffIcon className="h-5 w-5 text-[var(--color-text-secondary)]" />
            ) : (
              <BellIcon className="h-5 w-5 text-[var(--color-text-secondary)]" />
            )}
          </button>
          <button
            className={`flex items-center rounded-md p-1.5 ${
              showAlarmInfo ? "bg-[var(--color-bg-tertiary)]" : "hover:bg-[var(--color-bg-tertiary)]"
            }`}
            onClick={() => setShowAlarmInfo((value) => !value)}
            aria-label={t("alarms.aria.alarmInfo")}
            title={t("alarms.aria.alarmInfo")}
          >
            <InfoIcon className="h-5 w-5 text-[var(--color-text-secondary)]" />
          </button>
          <button
            className={`flex items-center rounded-md p-1.5 ${
              showHistory ? "bg-[var(--color-bg-tertiary)]" : "hover:bg-[var(--color-bg-tertiary)]"
            }`}
            onClick={() => setShowHistory((value) => !value)}
            aria-label={t("alarms.log")}
            title={showHistory ? t("alarms.showCurrentAlarms") : t("alarms.showAlarmHistory")}
          >
            <HistoryIcon className="h-5 w-5 text-[var(--color-text-secondary)]" />
          </button>
        </div>
      </div>

      {formattedSilence && (
        <div className="mb-3 rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] p-2 text-xs text-[var(--color-text-secondary)]">
          {t("alarms.silenced")}: {formattedSilence}
        </div>
      )}

      {showAlarmInfo && (
        <div className="mb-3 rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] p-3 text-xs">
          <h4 className="mb-2 font-semibold text-[var(--color-text-primary)]">
            {t("alarms.info.title")}
          </h4>
          <PriorityInfo icon={<AlertCircleIcon className="h-4 w-4 text-[var(--color-critical)]" />}>
            {t("alarms.info.highPriority")}
          </PriorityInfo>
          <PriorityInfo icon={<AlertTriangleIcon className="h-4 w-4 text-[var(--color-warning)]" />}>
            {t("alarms.info.mediumPriority")}
          </PriorityInfo>
          <PriorityInfo icon={<CheckCircleIcon className="h-4 w-4 text-blue-500" />}>
            {t("alarms.info.lowPriority")}
          </PriorityInfo>
          <div className="mt-2 flex items-center gap-2 border-t border-[var(--color-border)] pt-2">
            <VolumeIcon className="h-4 w-4 text-[var(--color-text-secondary)]" />
            <input
              type="range"
              min="0"
              max="100"
              value={alarmVolume}
              onChange={(event) => setAlarmVolume(Number.parseInt(event.target.value, 10))}
              className="w-full accent-[var(--color-text-secondary)]"
              aria-label={t("alarms.info.volume")}
            />
            <Volume2Icon className="h-4 w-4 text-[var(--color-text-secondary)]" />
          </div>
          <div className="mt-1 text-center text-[var(--color-text-secondary)]">
            {t("alarms.info.volume")}: {alarmVolume}%
          </div>
        </div>
      )}

      <div className="flex-1 space-y-3 overflow-y-auto">
        {alarmsMuted && (
          <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] p-2 text-center text-xs text-[var(--color-text-secondary)]">
            {t("alarms.muted")}
          </div>
        )}

        {visibleAlarms.length === 0 ? (
          <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] p-4 text-center text-xs text-[var(--color-text-secondary)]">
            {showHistory ? t("alarms.emptyHistory") : t("alarms.noActive")}
          </div>
        ) : (
          visibleAlarms.map((alarm) => (
            <AlarmCard
              key={alarm.id}
              alarm={alarm}
              showHistory={showHistory}
              onAcknowledge={() => onAcknowledgeAlarm(alarm.id)}
            />
          ))
        )}
      </div>

      <div className="mt-4 border-t border-[var(--color-border)] pt-3">
        <div className="mb-2 text-sm font-medium text-[var(--color-text-primary)]">
          {t("alarms.demoControls")}:
        </div>
        <div className="flex flex-wrap gap-1">
          <StatusButton
            active={status === "normal"}
            colorClass="bg-[var(--color-normal)] text-white"
            onClick={() => onStatusChange("normal")}
          >
            {t("status.normal")}
          </StatusButton>
          <StatusButton
            active={status === "suspicious"}
            colorClass="bg-[var(--color-warning)] text-white"
            onClick={() => onStatusChange("suspicious")}
          >
            {t("status.suspicious")}
          </StatusButton>
          <StatusButton
            active={status === "pathological"}
            colorClass="bg-[var(--color-critical)] text-white"
            onClick={() => onStatusChange("pathological")}
          >
            {t("status.pathological")}
          </StatusButton>
        </div>
      </div>
    </div>
  );
}

function formatTimer(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const seconds = Math.floor(totalSeconds % 60)
    .toString()
    .padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function PriorityInfo({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div className="mt-1 flex items-center gap-2 text-[var(--color-text-secondary)]">
      <span className="flex h-5 w-5 items-center justify-center">{icon}</span>
      <span>{children}</span>
    </div>
  );
}

function AlarmCard({
  alarm,
  onAcknowledge,
  showHistory,
}: {
  alarm: AlarmEvent;
  onAcknowledge: () => void;
  showHistory: boolean;
}) {
  const { t } = useTranslation();
  const priorityIcon =
    alarm.type === "high" ? (
      <AlertCircleIcon className="h-5 w-5 text-[var(--color-critical)]" />
    ) : alarm.type === "medium" ? (
      <AlertTriangleIcon className="h-5 w-5 text-[var(--color-warning)]" />
    ) : (
      <CheckCircleIcon className="h-5 w-5 text-blue-500" />
    );

  const borderClass =
    alarm.type === "high"
      ? "border-[var(--color-critical)]"
      : alarm.type === "medium"
        ? "border-[var(--color-warning)]"
        : "border-blue-500";

  return (
    <div
      className={`relative rounded-lg border bg-[var(--color-bg-secondary)] p-3 text-sm ${
        alarm.acknowledged ? "opacity-70" : ""
      } ${borderClass}`}
    >
      <div className="flex items-start gap-2 pr-10">
        <span className="mt-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--color-bg-tertiary)]">
          {priorityIcon}
        </span>
        <div className="flex-1">
          <div className="flex items-center gap-2 font-medium text-[var(--color-text-primary)]">
            <span>{t(alarm.messageKey)}</span>
            <span className="rounded bg-[var(--color-bg-tertiary)] px-1 text-[10px] uppercase text-[var(--color-text-secondary)]">
              {alarm.code}
            </span>
          </div>
          <div className="text-xs text-[var(--color-text-tertiary)]">{alarm.time}</div>
          <div className="mt-1 text-xs text-[var(--color-text-secondary)]">
            {t(alarm.descriptionKey)}
          </div>
          <div className="mt-1 text-[10px] uppercase tracking-wide text-[var(--color-text-tertiary)]">
            {alarm.technicalCode}
          </div>
        </div>
        {!alarm.acknowledged && !showHistory && (
          <button
            className="absolute right-0 top-0 flex h-full w-10 items-center justify-center rounded-r-lg border-l border-[var(--color-border)] bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)] transition-colors hover:bg-[var(--color-bg-secondary)]"
            onClick={onAcknowledge}
            aria-label={t("alarms.aria.acknowledgeAlarm")}
          >
            <EyeIcon className="h-5 w-5" />
          </button>
        )}
      </div>
      {showHistory && (
        <div className="mt-2 rounded bg-[var(--color-bg-tertiary)] px-2 py-1 text-[10px] text-[var(--color-text-secondary)]">
          {alarm.acknowledged ? t("alarms.acknowledgedAt", { time: alarm.time }) : t("alarms.pending")}
        </div>
      )}
    </div>
  );
}

function StatusButton({
  active,
  colorClass,
  children,
  onClick,
}: {
  active: boolean;
  colorClass: string;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      className={`flex-1 rounded px-2 py-1.5 text-xs font-medium ${
        active
          ? colorClass
          : "bg-[var(--color-bg-tertiary)] text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-tertiary)] hover:bg-opacity-70"
      }`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
