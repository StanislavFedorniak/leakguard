type SkeletonProps = {
  /** Announced by screen readers while the rows are only decoration. */
  label: string;
  rows?: number;
};

/** Placeholder of a list that is being loaded. */
export function Skeleton({ label, rows = 3 }: SkeletonProps) {
  return (
    <output className="flex flex-col gap-3">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <span
          key={index}
          aria-hidden="true"
          className="block h-16 animate-pulse rounded-xl bg-slate-200 motion-reduce:animate-none dark:bg-slate-800"
        />
      ))}
    </output>
  );
}
