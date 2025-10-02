import { XIcon } from "lucide-react";
import { forwardRef } from "react";
import type { NotificationItem } from "../../types";

interface NotificationsPanelProps {
  id: string;
  title: string;
  summary: string;
  emptyLabel: string;
  closeLabel: string;
  open: boolean;
  notifications: NotificationItem[];
  onClose: () => void;
  severityLabels: Record<NotificationItem["severity"], string>;
}

const severityColors: Record<NotificationItem["severity"], string> = {
  critical: "bg-[var(--color-critical)]",
  warning: "bg-[var(--color-warning)]",
  info: "bg-[var(--color-interactive-primary)]",
};

export const NotificationsPanel = forwardRef<HTMLDivElement, NotificationsPanelProps>(
  ({
    id,
    title,
    summary,
    emptyLabel,
    closeLabel,
    open,
    notifications,
    onClose,
    severityLabels,
  },
  ref,
  ) => {
    if (!open) {
      return null;
    }

    const headingId = `${id}-heading`;
    const summaryId = `${id}-summary`;

    return (
      <div
        ref={ref}
        id={id}
        role="dialog"
        aria-modal="false"
        aria-labelledby={headingId}
        aria-describedby={summaryId}
        className="absolute right-0 top-full z-50 mt-3 w-[min(24rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)] shadow-xl focus:outline-none"
        tabIndex={-1}
      >
        <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
          <div className="flex flex-col gap-1">
            <p
              id={headingId}
              className="text-sm font-semibold uppercase tracking-wide text-[var(--color-text-secondary)]"
            >
              {title}
            </p>
            <p id={summaryId} className="text-xs text-[var(--color-text-tertiary)]">
              {summary}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-bg-tertiary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)]"
            aria-label={closeLabel}
          >
            <XIcon className="h-4 w-4" aria-hidden />
          </button>
        </div>
        {notifications.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-[var(--color-text-secondary)]">{emptyLabel}</div>
        ) : (
          <ul className="max-h-96 overflow-y-auto bg-[var(--color-bg-secondary)]">
            {notifications.map((notification) => (
              <li
                key={notification.id}
                className="border-b border-[var(--color-border)] last:border-b-0"
              >
                <article
                  tabIndex={0}
                  className="flex flex-col gap-2 rounded-xl px-4 py-4 text-left transition-colors focus-visible:bg-[var(--color-bg-tertiary)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)]"
                >
                  <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-[var(--color-text-tertiary)]">
                    <span className="inline-flex items-center gap-2 text-[var(--color-text-secondary)]">
                      <span
                        className={`h-2.5 w-2.5 rounded-full ${severityColors[notification.severity]}`}
                        aria-hidden
                      />
                      {severityLabels[notification.severity]}
                    </span>
                    <span aria-hidden>•</span>
                    <span>{notification.timestamp}</span>
                  </div>
                  <h3 className="text-sm font-semibold text-[var(--color-text-primary)]">
                    {notification.title}
                  </h3>
                  <p className="text-sm text-[var(--color-text-secondary)]">
                    {notification.description}
                  </p>
                </article>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  },
);

NotificationsPanel.displayName = "NotificationsPanel";
