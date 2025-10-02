export type NotificationSeverity = "critical" | "warning" | "info";

export interface NotificationItem {
  id: string;
  title: string;
  description: string;
  timestamp: string;
  severity: NotificationSeverity;
}
