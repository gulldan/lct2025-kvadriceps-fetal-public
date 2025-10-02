import { MoonIcon, SunIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useTheme } from "../../providers/theme/ThemeProvider";
import { ToggleSwitch } from "../ui/ToggleSwitch";

interface ThemeSwitcherProps {
  showLabel?: boolean;
}

export function ThemeSwitcher({ showLabel = false }: ThemeSwitcherProps) {
  const { theme, toggleTheme } = useTheme();
  const { t } = useTranslation();
  const options = [
    {
      value: "light" as const,
      icon: <SunIcon className="h-full w-full" />,
      label: t("header.dayMode"),
      ariaLabel: t("header.dayMode"),
      title: t("header.dayMode"),
    },
    {
      value: "dark" as const,
      icon: <MoonIcon className="h-full w-full" />,
      label: t("header.nightMode"),
      ariaLabel: t("header.nightMode"),
      title: t("header.nightMode"),
    },
  ];

  const buttonClassName = (active: boolean) =>
    `flex items-center rounded-full p-2 transition-colors ${
      active
        ? theme === "light"
          ? "bg-white text-[var(--color-text-primary)] font-medium shadow-sm"
          : "bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)] font-medium shadow-sm"
        : "text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-tertiary)] hover:bg-opacity-50"
    }`;

  const handleThemeChange = (mode: "light" | "dark") => {
    if (mode !== theme) {
      toggleTheme();
    }
  };

  return (
    <div className="flex items-center space-x-2">
      <div className="flex items-center rounded-full border-2 border-[var(--color-border)] bg-[var(--color-bg-tertiary)] bg-opacity-30 p-1 shadow-md">
        <ToggleSwitch
          options={options}
          value={theme}
          onChange={handleThemeChange}
          buttonClassName={buttonClassName}
          compact={!showLabel}
        />
      </div>
    </div>
  );
}
