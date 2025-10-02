import type { LucideIcon } from "lucide-react";
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  CheckCircleIcon,
} from "lucide-react";
import type { AlarmStatus } from "../model";

interface StatusPresentationConfig {
  icon: LucideIcon;
  labelKey: string;
  reasonKey: string;
  figoKey: string;
  niceKey: string;
  badgeColor: string;
  borderClass: string;
  backgroundClass: string;
  acogCategory: "I" | "II" | "III";
}

export const STATUS_PRESENTATION: Record<AlarmStatus, StatusPresentationConfig> = {
  normal: {
    icon: CheckCircleIcon,
    labelKey: "status.normal",
    reasonKey: "statusReasons.normal",
    figoKey: "figoClassifications.normal",
    niceKey: "niceGuidelines.normal",
    badgeColor: "var(--color-normal)",
    borderClass: "border-[var(--color-normal)]",
    backgroundClass: "bg-[var(--color-bg-secondary)]",
    acogCategory: "I",
  },
  suspicious: {
    icon: AlertTriangleIcon,
    labelKey: "status.suspicious",
    reasonKey: "statusReasons.suspicious",
    figoKey: "figoClassifications.suspicious",
    niceKey: "niceGuidelines.suspicious",
    badgeColor: "var(--color-warning)",
    borderClass: "border-[var(--color-warning)]",
    backgroundClass: "bg-[var(--color-bg-secondary)]",
    acogCategory: "II",
  },
  pathological: {
    icon: AlertCircleIcon,
    labelKey: "status.pathological",
    reasonKey: "statusReasons.pathological",
    figoKey: "figoClassifications.pathological",
    niceKey: "niceGuidelines.pathological",
    badgeColor: "var(--color-critical)",
    borderClass: "border-[var(--color-critical)]",
    backgroundClass: "bg-[var(--color-bg-secondary)]",
    acogCategory: "III",
  },
};

export const STATUS_ACTION_LIST_KEY: Record<AlarmStatus, string> = {
  normal: "actionsList.normal",
  suspicious: "actionsList.suspicious",
  pathological: "actionsList.pathological",
};
