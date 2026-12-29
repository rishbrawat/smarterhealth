function parseUtcDate(iso: string): Date {
  const trimmed = iso.trim();
  const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  return new Date(hasOffset ? trimmed : `${trimmed}Z`);
}

export function formatTimestamp(iso: string): string {
  const date = parseUtcDate(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
