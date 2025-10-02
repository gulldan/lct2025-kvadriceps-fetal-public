import type { ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import { i18n } from "../../shared/config/i18n";
import { SettingsProvider } from "../../shared/providers/settings";
import { ThemeProvider } from "../../shared/providers/theme/ThemeProvider";

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <I18nextProvider i18n={i18n}>
      <ThemeProvider>
        <SettingsProvider>{children}</SettingsProvider>
      </ThemeProvider>
    </I18nextProvider>
  );
}
