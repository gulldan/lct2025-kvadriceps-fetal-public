import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlarmPanel, DEFAULT_ACTIVE_ALARMS, DEFAULT_ALARM_HISTORY, type AlarmEvent, type AlarmPanelCommand } from "./AlarmPanel";
import { CaseHeader } from "./CaseHeader";
import { EventLane } from "./EventLane";
import { JumpBar } from "./JumpBar";
import { MonitorStrip } from "./MonitorStrip";
import { StatusBar } from "./StatusBar";
import { useHotkeys } from "../hooks";
import type {
  MonitoringEvent,
  MonitoringEventSeverity,
  MonitoringEventType,
  MonitoringSessionController,
} from "../model";
import { useSettings } from "../../../shared/providers/settings";

const JUMP_SEQUENCE: MonitoringEventType[] = ["alarm", "deceleration", "contraction"];

export function ClinicalDashboard({ session }: { session: MonitoringSessionController }) {
  const { t } = useTranslation();
  const { dataset, summary, analysis, paperSpeed, alarmStatus, setAlarmStatus } = session;
  const {
    settings: { overlays, leftHanded },
  } = useSettings();

  const [manualMarks, setManualMarks] = useState<MonitoringEvent[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [activeAlarms, setActiveAlarms] = useState<AlarmEvent[]>(() =>
    DEFAULT_ACTIVE_ALARMS.map((alarm) => ({ ...alarm })),
  );
  const [alarmHistory, setAlarmHistory] = useState<AlarmEvent[]>(() =>
    DEFAULT_ALARM_HISTORY.map((alarm) => ({ ...alarm })),
  );
  const [alarmCommand, setAlarmCommand] = useState<AlarmPanelCommand | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [jumpIndex, setJumpIndex] = useState(0);

  const alarmEvents = useMemo(() => mapAlarmsToEvents(alarmHistory, t), [alarmHistory, t]);

  const timelineEvents = useMemo(() => {
    const merged = [...analysis.events, ...alarmEvents, ...manualMarks];
    merged.sort((left, right) => left.timestamp - right.timestamp);
    return merged;
  }, [alarmEvents, analysis.events, manualMarks]);

  const selectedEvent = useMemo(
    () => timelineEvents.find((event) => event.id === selectedEventId) ?? null,
    [timelineEvents, selectedEventId],
  );

  useEffect(() => {
    if (!selectedEventId && timelineEvents.length > 0) {
      setSelectedEventId(timelineEvents.at(-1)!.id);
    }
  }, [timelineEvents, selectedEventId]);

  const handleAcknowledgeAlarm = useCallback((id: string) => {
    setActiveAlarms((alarms) => alarms.map((alarm) => (alarm.id === id ? { ...alarm, acknowledged: true } : alarm)));
    setAlarmHistory((alarms) => alarms.map((alarm) => (alarm.id === id ? { ...alarm, acknowledged: true } : alarm)));
  }, []);

  const sendAlarmCommand = useCallback((type: AlarmPanelCommand["type"]) => {
    setAlarmCommand({ id: Date.now(), type });
  }, []);

  const markEvent = useCallback(() => {
    const timestamp = analysis.durationSeconds;
    const label = t("clinician.markEventLabel", { time: formatTime(timestamp) });
    const mark: MonitoringEvent = {
      id: `mark-${Date.now()}`,
      type: "mark",
      timestamp,
      label,
      severity: "info",
    };
    setManualMarks((events) => [...events, mark]);
    setSelectedEventId(mark.id);
  }, [analysis.durationSeconds, t]);

  const acknowledgeAll = useCallback(() => {
    if (activeAlarms.some((alarm) => !alarm.acknowledged)) {
      sendAlarmCommand("acknowledgeAll");
    }
  }, [activeAlarms, sendAlarmCommand]);

  const togglePause = useCallback(() => {
    setIsPaused((value) => !value);
  }, []);

  const cycleJump = useCallback(() => {
    setJumpIndex((index) => {
      const next = (index + 1) % JUMP_SEQUENCE.length;
      const targetType = JUMP_SEQUENCE[next];
      const target = findLastEventOfType(timelineEvents, targetType);
      if (target) {
        setSelectedEventId(target.id);
      }
      return next;
    });
  }, [timelineEvents]);

  const goToRelativeEvent = useCallback(
    (direction: -1 | 1) => {
      if (timelineEvents.length === 0) {
        return;
      }
      const currentIndex = selectedEventId
        ? timelineEvents.findIndex((event) => event.id === selectedEventId)
        : timelineEvents.length - 1;
      const fallbackIndex = direction > 0 ? timelineEvents.length - 1 : 0;
      const baseIndex = currentIndex === -1 ? fallbackIndex : currentIndex;
      const nextIndex = Math.min(
        timelineEvents.length - 1,
        Math.max(0, baseIndex + direction),
      );
      setSelectedEventId(timelineEvents[nextIndex].id);
    },
    [selectedEventId, timelineEvents],
  );

  useHotkeys(
    {
      m: markEvent,
      a: acknowledgeAll,
      p: togglePause,
      j: cycleJump,
      ArrowLeft: () => goToRelativeEvent(-1),
      ArrowRight: () => goToRelativeEvent(1),
    },
    [markEvent, acknowledgeAll, togglePause, cycleJump, goToRelativeEvent],
  );

  const currentFhr = dataset.fetalHeartRate.at(-1) ?? summary.baseline;
  const lastAlarm = findLastEventOfType(timelineEvents, "alarm");
  const lastDeceleration = findLastEventOfType(timelineEvents, "deceleration");
  const lastContraction = findLastEventOfType(timelineEvents, "contraction");
  const activeJumpType = JUMP_SEQUENCE.includes(selectedEvent?.type as MonitoringEventType)
    ? (selectedEvent?.type as MonitoringEventType)
    : JUMP_SEQUENCE[jumpIndex];

  const layoutDirection = leftHanded ? "xl:flex-row-reverse" : "xl:flex-row";
  const showEvents = overlays.events;

  return (
    <div className="flex h-full flex-col" style={{ gap: "var(--section-gap)" }}>
      <CaseHeader
        patient={session.patient}
        encounter={session.encounter}
        device={session.device}
        monitorMode={session.monitorMode}
        associationId={session.associationId}
      />
      <div className={`flex flex-1 flex-col ${layoutDirection}`} style={{ gap: "var(--section-gap)" }}>
        <div className="flex flex-1 flex-col" style={{ gap: "var(--section-gap)" }}>
          <MonitorStrip
            dataset={dataset}
            summary={summary}
            analysis={analysis}
            selectedEvent={selectedEvent}
            manualMarks={manualMarks}
          />
          {showEvents && (
            <EventLane
              events={timelineEvents}
              durationSeconds={analysis.durationSeconds}
              selectedEventId={selectedEventId}
              onSelect={(event) => setSelectedEventId(event.id)}
            />
          )}
          <StatusBar
            status={alarmStatus}
            summary={summary}
            signalQuality={analysis.signalQuality}
            currentFhr={currentFhr}
            device={session.device}
            paperSpeed={paperSpeed}
            isPaused={isPaused}
          />
          <JumpBar
            lastAlarm={lastAlarm}
            lastDeceleration={lastDeceleration}
            lastContraction={lastContraction}
            onJump={(event) => setSelectedEventId(event.id)}
            activeType={activeJumpType}
            onCycle={cycleJump}
          />
        </div>
        <div className="w-full xl:w-80">
          <AlarmPanel
            status={alarmStatus}
            onStatusChange={setAlarmStatus}
            activeAlarms={activeAlarms}
            history={alarmHistory}
            onAcknowledgeAlarm={handleAcknowledgeAlarm}
            command={alarmCommand}
            onCommandHandled={() => setAlarmCommand(null)}
          />
        </div>
      </div>
    </div>
  );
}

function formatTime(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const seconds = Math.floor(totalSeconds % 60)
    .toString()
    .padStart(2, "0");
  return `${minutes}:${seconds}`;
}

function mapAlarmsToEvents(
  alarms: readonly AlarmEvent[],
  t: (key: string, options?: Record<string, unknown>) => string,
): MonitoringEvent[] {
  return alarms.map((alarm) => ({
    id: `alarm-${alarm.id}`,
    type: "alarm",
    timestamp: alarm.timestamp,
    label: t(alarm.messageKey),
    severity: alarmSeverity(alarm.type),
    acknowledged: alarm.acknowledged,
    metadata: { alarmId: alarm.id },
  }));
}

function alarmSeverity(type: AlarmEvent["type"]): MonitoringEventSeverity {
  if (type === "high") {
    return "critical";
  }
  if (type === "medium") {
    return "warning";
  }
  return "info";
}

function findLastEventOfType(events: readonly MonitoringEvent[], type: MonitoringEventType) {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    if (events[index].type === type) {
      return events[index];
    }
  }
  return null;
}
