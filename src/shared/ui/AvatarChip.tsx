const PALETTE = [
  'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25',
  'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
  'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/25',
  'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/25',
  'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/25',
  'bg-teal-500/15 text-teal-700 dark:text-teal-300 border-teal-500/25',
  'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/25',
];

function hashName(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function AvatarChip({
  name,
  size = 'sm',
  className = '',
}: {
  name: string;
  size?: 'xs' | 'sm';
  className?: string;
}) {
  const tone = PALETTE[hashName(name || 'User') % PALETTE.length];
  const dims = size === 'xs' ? 'w-6 h-6 text-[10px]' : 'w-7 h-7 text-[11px]';

  return (
    <span
      aria-hidden="true"
      className={`inline-flex items-center justify-center rounded-full border font-semibold tracking-tight shrink-0 select-none ${dims} ${tone} ${className}`}
    >
      {getInitials(name)}
    </span>
  );
}
