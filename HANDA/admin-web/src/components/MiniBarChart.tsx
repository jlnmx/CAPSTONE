type MiniBarChartProps = {
  data: Array<{ label: string; value: number }>;
  label: string;
};

export function MiniBarChart({ data, label }: MiniBarChartProps) {
  const maxValue = Math.max(1, ...data.map((item) => item.value));
  const barHeight = (value: number) => value
    ? Math.max(12, value / maxValue * 94)
    : 4;

  return <svg
    className="mini-bar-chart"
    viewBox={`0 0 ${data.length * 100} 150`}
    preserveAspectRatio="none"
    role="img"
    aria-label={label}
  >
    {data.map((item, index) => {
      const height = barHeight(item.value);
      const x = index * 100 + 32;
      const center = index * 100 + 50;
      const y = 124 - height;
      return <g key={item.label}>
        <text className="mini-bar-count" x={center} y={Math.max(14, y - 7)} textAnchor="middle">{item.value}</text>
        <rect className={`mini-bar mini-bar-${index % 3}`} x={x} y={y} width="36" height={height} rx="4" />
        <text className="mini-bar-label" x={center} y="145" textAnchor="middle">{item.label}</text>
      </g>;
    })}
  </svg>;
}
