export function roundPercentage(value: number): number {
  return Math.round(value * 10) / 10;
}

export function formatPercentage(value: number): string {
  return `${roundPercentage(value)}%`;
}
