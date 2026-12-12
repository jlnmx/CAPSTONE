type ProgressBarProps = {
  value: number;
  className?: string;
  tone?: 'red' | 'good' | 'warning' | 'danger';
  label: string;
};

export function ProgressBar({ value, className = '', tone = 'good', label }: ProgressBarProps) {
  const boundedValue = Number.isFinite(value) ? Math.min(100, Math.max(0, value)) : 0;
  return <svg
    className={`progress-bar ${className}`.trim()}
    viewBox="0 0 100 8"
    preserveAspectRatio="none"
    role="progressbar"
    aria-label={label}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={Math.round(boundedValue)}
  >
    <rect className="progress-bar-track" width="100" height="8" rx="4" />
    <rect className={`progress-bar-fill progress-bar-fill-${tone}`} width={boundedValue} height="8" rx="4" />
  </svg>;
}
