interface DataPointProps {
  label: string;
  value: string | number;
}

export function DataPoint({ label, value }: DataPointProps) {
  return (
    <div className="flex items-center">
      <span className="whitespace-nowrap">
        {label}: <strong className="text-high-contrast">{value}</strong>
      </span>
    </div>
  );
}

interface AxisLabelsProps {
  values: readonly number[];
}

export function AxisLabels({ values }: AxisLabelsProps) {
  return (
    <div className="absolute left-0 top-0 flex h-full flex-col justify-between px-1 py-1 text-xs font-medium text-[var(--color-text-secondary)]">
      {values.map((value) => (
        <div key={value}>{value}</div>
      ))}
    </div>
  );
}

interface ActionButtonProps {
  label: string;
  active: boolean;
  activeClass: string;
  onClick: () => void;
  disabled?: boolean;
  prefix?: string;
}

export function ActionButton({ label, active, activeClass, onClick, disabled, prefix }: ActionButtonProps) {
  return (
    <button
      className={`mr-2 rounded-md border border-[var(--color-border)] px-2 py-1 text-xs ${
        active ? activeClass : "bg-[var(--color-bg-tertiary)] text-[var(--color-text-primary)]"
      }`}
      onClick={onClick}
      disabled={disabled}
    >
      {prefix}
      {label}
    </button>
  );
}
