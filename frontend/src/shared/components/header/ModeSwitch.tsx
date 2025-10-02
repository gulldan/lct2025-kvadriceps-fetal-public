import { StethoscopeIcon, UserIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { InterfaceMode } from "../../types";
import { ToggleSwitch } from "../ui/ToggleSwitch";

interface ModeSwitchProps {
  mode: InterfaceMode;
  onChange: (mode: InterfaceMode) => void;
}

export function ModeSwitch({ mode, onChange }: ModeSwitchProps) {
  const { t } = useTranslation();
  const options = [
    {
      value: "clinical" as const,
      icon: <StethoscopeIcon className="h-full w-full" />,
      label: t("modeSwitch.clinical"),
      ariaLabel: t("modeSwitch.clinical"),
      title: t("modeSwitch.clinical"),
    },
    {
      value: "patient" as const,
      icon: <UserIcon className="h-full w-full" />,
      label: t("modeSwitch.patient"),
      ariaLabel: t("modeSwitch.patient"),
      title: t("modeSwitch.patient"),
    },
  ];

  const buttonClassName = (active: boolean) =>
    `flex items-center rounded-full px-3 py-1.5 transition-all ${
      active
        ? mode === "clinical"
          ? "bg-blue-900 text-white"
          : "bg-blue-100 text-blue-900"
        : "text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-tertiary)]"
    }`;

  return <ToggleSwitch options={options} value={mode} onChange={onChange} buttonClassName={buttonClassName} />;
}
