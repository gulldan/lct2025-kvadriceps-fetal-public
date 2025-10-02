import { useEffect, useState, type ReactNode } from "react";
import { Header } from "../../shared/components/header/Header";
import { NavigationDrawer } from "../../shared/components/navigation/NavigationDrawer";
import type { AppNavigationItem, AppView, DrawerProfile } from "../types/navigation";
import type { InterfaceMode, NotificationItem } from "../../shared/types";

interface ApplicationLayoutProps {
  mode: InterfaceMode;
  title: string;
  subtitle?: string;
  navigationItems: AppNavigationItem[];
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  profile: DrawerProfile;
  notifications: NotificationItem[];
  children: ReactNode;
}

export function ApplicationLayout({
  mode,
  title,
  subtitle,
  navigationItems,
  activeView,
  onNavigate,
  profile,
  notifications,
  children,
}: ApplicationLayoutProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen || typeof window === "undefined") {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [menuOpen]);

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }
    const { body } = document;
    if (!menuOpen) {
      body.style.removeProperty("overflow");
      return;
    }
    const previousOverflow = body.style.overflow;
    body.style.overflow = "hidden";
    return () => {
      body.style.overflow = previousOverflow;
    };
  }, [menuOpen]);

  const handleToggleMenu = () => {
    setMenuOpen((open) => !open);
  };

  return (
    <div className="flex min-h-screen w-full flex-col overflow-hidden bg-[var(--color-bg-primary)] text-[var(--color-text-primary)] transition-colors duration-200">
      <Header
        mode={mode}
        title={title}
        subtitle={subtitle}
        onToggleMenu={handleToggleMenu}
        menuOpen={menuOpen}
        notifications={notifications}
      />
      <main className="flex-1 overflow-auto p-4">
        <div className="h-full">{children}</div>
      </main>
      <NavigationDrawer
        open={menuOpen}
        items={navigationItems}
        activeItem={activeView}
        onSelect={onNavigate}
        onClose={() => setMenuOpen(false)}
        profile={profile}
      />
    </div>
  );
}
