export function formatIncidentMapLocation(value: string | null | undefined): string {
  const location = String(value ?? '')
    .replace(/\s*(?:[·,]\s*)?(?:GPS\s*)?(?:coordinates?\s*[·:]?\s*)?-?\d{1,2}\.\d+\s*,\s*-?\d{1,3}\.\d+\s*$/i, '')
    .replace(/^(?:GPS\s*)?coordinates?\s*[·:]?\s*/i, '')
    .replace(/\s*[·,]\s*$/, '')
    .trim();

  return location || 'Location shown by map pin';
}
