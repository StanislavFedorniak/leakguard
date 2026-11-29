type PaginationProps = {
  page: number;
  pageCount: number;
  labels: { navigation: string; previous: string; next: string; position: string };
  onChange: (page: number) => void;
};

const BUTTON =
  'rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none disabled:opacity-50 dark:border-slate-700';

/** Previous and next page. Renders nothing when there is a single page. */
export function Pagination({ page, pageCount, labels, onChange }: PaginationProps) {
  if (pageCount <= 1 && page <= pageCount) {
    return null;
  }
  return (
    <nav aria-label={labels.navigation} className="flex items-center justify-between gap-3">
      <button
        type="button"
        className={BUTTON}
        disabled={page <= 1}
        onClick={() => onChange(page - 1)}
      >
        {labels.previous}
      </button>
      <span className="text-sm text-slate-600 dark:text-slate-300">{labels.position}</span>
      <button
        type="button"
        className={BUTTON}
        disabled={page >= pageCount}
        onClick={() => onChange(page + 1)}
      >
        {labels.next}
      </button>
    </nav>
  );
}
