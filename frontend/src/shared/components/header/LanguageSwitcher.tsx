import { GlobeIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ToggleSwitch } from "../ui/ToggleSwitch";

export function LanguageSwitcher() {
  const { i18n } = useTranslation();
  const options = [
    {
      value: "ru",
      label: "RU",
      ariaLabel: "Switch to Russian",
      title: "Русский",
    },
    {
      value: "en",
      label: "EN",
      ariaLabel: "Switch to English",
      title: "English",
    },
  ];

  const buttonClassName = (active: boolean) =>
    `flex items-center rounded-full p-2 transition-colors ${
      active
        ? "bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)] font-medium shadow-sm"
        : "text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-secondary)] hover:bg-opacity-20"
    }`;

  return (
    <div className="flex items-center rounded-full border-2 border-[var(--color-border)] bg-[var(--color-bg-tertiary)] bg-opacity-30 p-1 shadow-md">
      <div className="mr-2 flex items-center">
        <GlobeIcon className="h-5 w-5 text-[var(--color-text-primary)]" />
      </div>
      <ToggleSwitch
        options={options}
        value={i18n.language}
        onChange={(lng) => i18n.changeLanguage(lng)}
        buttonClassName={buttonClassName}
      />
    </div>
  );
}
