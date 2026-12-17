export function formatInr(amount: number): string {
  return '₹' + Math.round(amount).toLocaleString('en-IN');
}

export function daysInMonth(month: string): number {
  const [year, m] = month.split('-').map(Number);
  return new Date(year, m, 0).getDate();
}

export function dateKey(month: string, day: number): string {
  return `${month}-${String(day).padStart(2, '0')}`;
}

export function dayOfWeek(dateStr: string): number {
  return new Date(`${dateStr}T00:00:00`).getDay();
}

export function formatMonthLabel(month: string): string {
  return new Date(`${month}-01T00:00:00`).toLocaleString('en-IN', {
    month: 'long',
    year: 'numeric',
  });
}

export function formatHoursMinutes(decimalHours: number): string {
  const h = Math.floor(decimalHours);
  const m = Math.round((decimalHours - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}
