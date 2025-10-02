import { BellIcon, ClockIcon, MenuIcon } from "lucide-react";
import { Fragment, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { InterfaceMode, NotificationItem } from "../../types";
import { NotificationsPanel } from "./NotificationsPanel";

interface HeaderProps {
  mode: InterfaceMode;
  title: string;
  subtitle?: string;
  onToggleMenu: () => void;
  menuOpen: boolean;
  notifications: NotificationItem[];
}

interface Timestamp {
  time: string;
  date: string;
}

export function Header({ mode, title, subtitle, onToggleMenu, menuOpen, notifications }: HeaderProps) {
  const { t } = useTranslation();
  const [timestamp, setTimestamp] = useState<Timestamp>(() => currentDateTime());
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const notificationsContainerRef = useRef<HTMLDivElement | null>(null);
  const notificationsPanelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const interval = window.setInterval(() => setTimestamp(currentDateTime()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  useEffect(() => {
    if (typeof document === "undefined" || !notificationsOpen) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (notificationsContainerRef.current?.contains(event.target as Node)) {
        return;
      }
      setNotificationsOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [notificationsOpen]);

  useEffect(() => {
    if (typeof window === "undefined" || !notificationsOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setNotificationsOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [notificationsOpen]);

  useEffect(() => {
    if (typeof window === "undefined" || !notificationsOpen) {
      return;
    }
    const timeout = window.setTimeout(() => {
      notificationsPanelRef.current?.focus();
    }, 50);
    return () => window.clearTimeout(timeout);
  }, [notificationsOpen]);

  useEffect(() => {
    if (menuOpen) {
      setNotificationsOpen(false);
    }
  }, [menuOpen]);

  useEffect(() => {
    setNotificationsOpen(false);
  }, [subtitle]);

  const { time, date } = timestamp;
  const isClinical = mode === "clinical";
  const headerClassName = isClinical
    ? "bg-[var(--color-clinical-header)] text-[var(--color-clinical-text)]"
    : "bg-[var(--color-patient-header)] text-[var(--color-patient-text)]";
  const headerControlTextClass = isClinical
    ? "text-[var(--color-clinical-text)]"
    : "text-[var(--color-patient-text)]";
  const headerControlHoverClass = isClinical ? "hover:bg-white/15" : "hover:bg-white/40";
  const headerControlActiveClass = isClinical ? "bg-white/20" : "bg-white/60";

  const unreadCount = notifications.length;
  const hasNotifications = unreadCount > 0;
  const notificationsSummary = t("header.notificationsSummary", { count: unreadCount });
  const severityLabels = {
    critical: t("header.notificationSeverity.critical"),
    warning: t("header.notificationSeverity.warning"),
    info: t("header.notificationSeverity.info"),
  } satisfies Record<NotificationItem["severity"], string>;
  const notificationPanelId = "app-notifications-panel";

  const handleToggleNotifications = () => {
    setNotificationsOpen((open) => !open);
  };

  const handleCloseNotifications = () => {
    setNotificationsOpen(false);
  };

  const bellActiveClass = notificationsOpen ? headerControlActiveClass : "bg-transparent";

  return (
    <Fragment>
      <header className={`flex items-center justify-between border-b border-[var(--color-border)] p-4 ${headerClassName}`}>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onToggleMenu}
            className={`inline-flex h-12 w-12 items-center justify-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)] ${headerControlTextClass} ${headerControlHoverClass} ${
              menuOpen ? headerControlActiveClass : "bg-transparent"
            }`}
            aria-label={menuOpen ? t("header.closeMenu") : t("header.openMenu")}
            aria-expanded={menuOpen}
          >
            <MenuIcon className="h-6 w-6" aria-hidden />
          </button>
          <div>
            <p className="text-xl font-semibold leading-tight">{title}</p>
            {subtitle ? <p className="text-sm opacity-80">{subtitle}</p> : null}
          </div>
        </div>

        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2 text-base">
            <ClockIcon className="h-5 w-5" aria-hidden />
            <span className="font-semibold">{time}</span>
            <span className="text-sm opacity-80">{date}</span>
          </div>
          <div className="relative" ref={notificationsContainerRef}>
            <button
              type="button"
              onClick={handleToggleNotifications}
              className={`relative inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)] ${headerControlTextClass} ${headerControlHoverClass} ${bellActiveClass}`}
              aria-label={t("header.notifications")}
              aria-expanded={notificationsOpen}
              aria-controls={notificationPanelId}
            >
              <BellIcon className="h-6 w-6" aria-hidden />
              {hasNotifications ? (
                <span className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--color-critical)] text-xs font-semibold text-white">
                  {unreadCount}
                  <span className="sr-only">{notificationsSummary}</span>
                </span>
              ) : null}
            </button>
            <NotificationsPanel
              ref={notificationsPanelRef}
              id={notificationPanelId}
              open={notificationsOpen}
              notifications={notifications}
              onClose={handleCloseNotifications}
              title={t("header.notificationsTitle")}
              summary={notificationsSummary}
              emptyLabel={t("header.notificationsEmpty")}
              closeLabel={t("header.notificationsClose")}
              severityLabels={severityLabels}
            />
          </div>
        </div>
      </header>
      {notificationsOpen ? (
        <div
          className="fixed inset-0 z-40 bg-black/20"
          aria-hidden="true"
          onClick={handleCloseNotifications}
        />
      ) : null}
    </Fragment>
  );
}

function currentDateTime(): Timestamp {
  const now = new Date();
  return {
    time: now.toLocaleTimeString(),
    date: now.toLocaleDateString(),
  };
}
