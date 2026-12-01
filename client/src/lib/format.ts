export function formatDateTime(iso: string, language: string): string {
  return new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );
}

export function formatNumber(value: number, language: string): string {
  return new Intl.NumberFormat(language).format(value);
}

/** The risk index on a scale of 100. Not a percentage: the index is not a probability. */
export function formatRisk(risk: number, language: string): string {
  return new Intl.NumberFormat(language, { maximumFractionDigits: 0 }).format(risk * 100);
}

function formatUnit(
  value: number,
  unit: 'minute' | 'second',
  fractionDigits: number,
  language: string,
): string {
  return new Intl.NumberFormat(language, {
    style: 'unit',
    unit,
    unitDisplay: 'short',
    maximumFractionDigits: fractionDigits,
  }).format(value);
}

/** Tenths of a second below ten seconds, whole seconds above, minutes from one minute on. */
export function formatDuration(ms: number, language: string): string {
  const safe = Math.max(0, ms);
  if (safe < 10_000) {
    return formatUnit(safe / 1000, 'second', 1, language);
  }
  // Rounded first, so that 59.9 s becomes 1 min and not 60 s.
  const seconds = Math.round(safe / 1000);
  if (seconds < 60) {
    return formatUnit(seconds, 'second', 0, language);
  }
  const minutes = formatUnit(Math.floor(seconds / 60), 'minute', 0, language);
  const rest = seconds % 60;
  return rest === 0 ? minutes : `${minutes} ${formatUnit(rest, 'second', 0, language)}`;
}
