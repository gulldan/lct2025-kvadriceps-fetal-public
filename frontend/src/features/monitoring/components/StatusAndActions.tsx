import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowRightIcon,
  CheckCircleIcon,
  InfoIcon,
} from "lucide-react";
import {
  STATUS_ACTION_LIST_KEY,
  STATUS_PRESENTATION,
} from "../lib";
import type { AlarmStatus, MonitoringSummary } from "../model";

interface StatusAndActionsProps {
  status: AlarmStatus;
  summary: MonitoringSummary;
}

export function StatusAndActions({ status, summary }: StatusAndActionsProps) {
  const { t } = useTranslation();
  const [showCriteria, setShowCriteria] = useState(false);
  const [actionsCompleted, setActionsCompleted] = useState<string[]>([]);

  const presentation = STATUS_PRESENTATION[status];
  const actions = useMemo(
    () =>
      (t(STATUS_ACTION_LIST_KEY[status], { returnObjects: true }) as string[]) ?? [],
    [status, t],
  );

  useEffect(() => {
    setActionsCompleted([]);
  }, [status]);

  const statusBackground =
    status === "normal"
      ? "bg-opacity-50 border-green-500"
      : status === "suspicious"
        ? "bg-opacity-50 border-amber-500"
        : "bg-opacity-50 border-red-500";

  const statusBadgeColor = presentation.badgeColor;

  const toggleActionComplete = (action: string) => {
    setActionsCompleted((current) =>
      current.includes(action)
        ? current.filter((item) => item !== action)
        : [...current, action],
    );
  };

  return (
    <div className="flex h-full flex-col overflow-auto">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-lg font-bold text-[var(--color-text-primary)]">
          {t("status.title")}&nbsp;&amp;&nbsp;{t("actions.title")}
        </h3>
        <button
          onClick={() => setShowCriteria((value) => !value)}
          className="flex items-center rounded-md bg-[var(--color-bg-tertiary)] px-2 py-1 text-xs text-[var(--color-text-secondary)] transition-colors hover:bg-opacity-70"
        >
          <InfoIcon className="mr-1 h-3 w-3" />
          {t("status.criteria")}
        </button>
      </div>

      <div
        className={`flex items-center rounded-lg border ${presentation.borderClass} ${statusBackground} p-3`}
      >
        <presentation.icon className="h-8 w-8 text-[var(--color-text-primary)]" />
        <div className="ml-3">
          <div className="flex items-center">
            <span className="text-lg font-bold text-[var(--color-text-primary)]">
              {t(presentation.labelKey)}
            </span>
            <span
              className="ml-2 rounded-full px-2 py-0.5 text-xs font-semibold text-white"
              style={{ backgroundColor: statusBadgeColor }}
            >
              {t("fhrMonitor.acogCategory")} {presentation.acogCategory}
            </span>
          </div>
          <p className="text-sm">{t(presentation.reasonKey)}</p>
        </div>
      </div>

      {showCriteria && (
        <div className="mt-3 w-full rounded-md border border-[var(--color-border)] bg-[var(--color-bg-tertiary)] p-3 text-sm">
          <h4 className="mb-2 font-medium">{t("status.classification.title")}</h4>
          <ClassificationDetail label={t("status.classification.figo")} text={t(presentation.figoKey)} />
          <ClassificationDetail label={t("status.classification.nice")} text={t(presentation.niceKey)} />
          <ClassificationDetail
            label={t("status.summary.baseline")}
            text={`${summary.baseline} bpm`}
          />
          <ClassificationDetail
            label={t("status.summary.variability")}
            text={t(`fhrMonitor.variabilityValues.${summary.variability}`)}
          />
          <ClassificationDetail
            label={t("status.summary.accelerations")}
            text={summary.hasAccelerations ? t("fhrMonitor.present") : t("fhrMonitor.absent")}
          />
          <ClassificationDetail
            label={t("status.summary.decelerations")}
            text={summary.decelerationType}
          />
        </div>
      )}

      <div className="mt-3 flex-1 space-y-3 overflow-y-auto">
        <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-3">
          <h4 className="mb-2 font-semibold text-[var(--color-text-primary)]">{t("actions.nextSteps")}</h4>
          <ul className="space-y-2">
            {actions.map((action) => {
              const completed = actionsCompleted.includes(action);
              return (
                <li
                  key={action}
                  className="flex cursor-pointer items-start rounded p-1 transition-colors hover:bg-[var(--color-bg-tertiary)]"
                  onClick={() => toggleActionComplete(action)}
                >
                  {completed ? (
                    <CheckCircleIcon className="mr-2 mt-0.5 h-4 w-4 flex-shrink-0 text-green-500" />
                  ) : (
                    <ArrowRightIcon className="mr-2 mt-0.5 h-4 w-4 flex-shrink-0 text-[var(--color-text-secondary)]" />
                  )}
                  <span
                    className={`text-sm ${
                      completed
                        ? "line-through text-[var(--color-text-tertiary)]"
                        : "font-medium text-[var(--color-text-primary)]"
                    }`}
                  >
                    {action}
                  </span>
                </li>
              );
            })}
          </ul>
          {actionsCompleted.length > 0 && (
            <div className="mt-2 rounded-md border border-green-500 bg-green-100 p-2 text-xs text-green-800">
              {t("actions.actionsCompleted", {
                completed: actionsCompleted.length,
                total: actions.length,
              })}
            </div>
          )}
        </div>
        <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-bg-secondary)] p-3 text-xs text-[var(--color-text-tertiary)]">
          <div>
            <strong>{t("actions.source")}:</strong> NICE Intrapartum Care Guideline CG190
          </div>
          <div className="mt-1">
            <strong>{t("actions.reference")}:</strong>
            {" "}
            {status === "normal"
              ? "Section 1.10.7"
              : status === "suspicious"
                ? "Section 1.10.9"
                : "Section 1.10.10"}
          </div>
        </div>
      </div>
    </div>
  );
}

function ClassificationDetail({ label, text }: { label: string; text: string }) {
  return (
    <div className="mb-1">
      <span className="font-semibold">{label}:</span> {text}
    </div>
  );
}
