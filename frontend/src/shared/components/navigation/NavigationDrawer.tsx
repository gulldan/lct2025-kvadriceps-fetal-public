import { XIcon, UserRoundIcon } from "lucide-react";
import { Fragment, useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { AppNavigationItem, AppView, DrawerProfile } from "../../../app/types/navigation";

interface NavigationDrawerProps {
  open: boolean;
  items: AppNavigationItem[];
  activeItem: AppView;
  onSelect: (view: AppView) => void;
  onClose: () => void;
  profile: DrawerProfile;
}

export function NavigationDrawer({
  open,
  items,
  activeItem,
  onSelect,
  onClose,
  profile,
}: NavigationDrawerProps) {
  const firstItemRef = useRef<HTMLButtonElement | null>(null);
  const { t } = useTranslation();

  useEffect(() => {
    if (!open) {
      return;
    }
    const timeout = window.setTimeout(() => {
      firstItemRef.current?.focus();
    }, 50);
    return () => window.clearTimeout(timeout);
  }, [open]);

  return (
    <Fragment>
      <div
        className={`fixed inset-0 z-30 bg-black/40 transition-opacity ${open ? "opacity-100" : "pointer-events-none opacity-0"}`}
        aria-hidden={!open}
        onClick={onClose}
      />
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[min(90vw,20rem)] max-w-full transform bg-[var(--color-bg-secondary)] shadow-xl transition-transform duration-200 ease-out ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
        role="dialog"
        aria-modal="true"
        aria-label={t("navigation.menu")}
      >
        <div className="flex h-full flex-col">
          <div className="flex items-center justify-between border-b border-[var(--color-border)] px-4 py-3">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--color-bg-tertiary)]">
                <UserRoundIcon className="h-7 w-7 text-[var(--color-text-secondary)]" aria-hidden />
              </div>
              <div>
                <p className="text-base font-semibold text-[var(--color-text-primary)]">{profile.name}</p>
                {profile.details ? (
                  <p className="text-sm text-[var(--color-text-secondary)]">{profile.details}</p>
                ) : null}
                {profile.identifier ? (
                  <p className="text-xs text-[var(--color-text-tertiary)]">{profile.identifier}</p>
                ) : null}
                {profile.location ? (
                  <p className="text-xs text-[var(--color-text-tertiary)]">{profile.location}</p>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full text-[var(--color-text-secondary)] transition-colors hover:bg-[var(--color-bg-tertiary)]"
              aria-label={t("navigation.close")}
            >
              <XIcon className="h-5 w-5" aria-hidden />
            </button>
          </div>

          <nav className="flex-1 overflow-y-auto px-2 py-4" aria-label={t("navigation.menu")}>
            <ul className="space-y-2">
              {items.map((item, index) => {
                const isActive = item.id === activeItem;
                return (
                  <li key={item.id}>
                    <button
                      ref={index === 0 ? firstItemRef : null}
                      type="button"
                      onClick={() => {
                        onSelect(item.id);
                        onClose();
                      }}
                      className={`flex w-full items-center gap-3 rounded-lg border px-3 py-3 text-left text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)] ${
                        isActive
                          ? "border-[var(--color-interactive-primary)] bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)]"
                          : "border-transparent text-[var(--color-text-secondary)] hover:border-[var(--color-border)] hover:bg-[var(--color-bg-tertiary)]"
                      }`}
                      aria-current={isActive ? "page" : undefined}
                    >
                      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--color-bg-tertiary)] text-[var(--color-text-secondary)]">
                        {item.icon}
                      </span>
                      <span className="flex flex-col">
                        <span className="text-base">{item.label}</span>
                        {item.description ? (
                          <span className="text-xs font-normal text-[var(--color-text-tertiary)]">{item.description}</span>
                        ) : null}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
      </aside>
    </Fragment>
  );
}
