import type { ReactNode } from "react";
interface ToggleSwitchOption<T> {
  value: T;
  icon?: ReactNode;
  label: string;
  ariaLabel?: string;
  title?: string;
}
interface ToggleSwitchProps<T> {
  options: ToggleSwitchOption<T>[];
  value: T;
  onChange: (value: T) => void;
  className?: string;
  buttonClassName?: (active: boolean) => string;
  compact?: boolean;
}
export function ToggleSwitch<T>({
  options,
  value,
  onChange,
  className = "flex items-center border-2 rounded-full p-1 bg-[var(--color-bg-tertiary)] bg-opacity-30 shadow-md border-[var(--color-border)]",
  buttonClassName,
  compact = false,
}: ToggleSwitchProps<T>) {
  const getDefaultButtonClassName = (active: boolean) => {
    return `p-2 rounded-full transition-colors flex items-center ${active ? "bg-[var(--color-bg-secondary)] text-[var(--color-text-primary)] font-medium shadow-sm" : "text-[var(--color-text-secondary)] hover:bg-[var(--color-bg-secondary)] hover:bg-opacity-20"}`;
  };
  const getButtonClass = buttonClassName || getDefaultButtonClassName;
  return (
    <div className={className}>
      <div className="flex items-center">
        {options.map((option) => (
          <button
            key={String(option.value)}
            className={getButtonClass(value === option.value)}
            onClick={() => onChange(option.value)}
            aria-label={option.ariaLabel || option.label}
            title={option.title || option.label}
          >
            {option.icon && (
              <span className={`${compact ? "w-4 h-4" : "w-4 h-4 mr-1.5"}`}>{option.icon}</span>
            )}
            {(!compact || !option.icon) && (
              <span className="font-medium text-sm">{option.label}</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}
