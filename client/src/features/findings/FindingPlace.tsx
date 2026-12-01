import type { FindingKind, FindingLocation } from '@leakguard/shared';

type FindingPlaceProps = {
  kind: FindingKind;
  location: FindingLocation;
};

/** Path and lines. A problem of a whole file has no lines. */
export function FindingPlace({ kind, location }: FindingPlaceProps) {
  const { path, startLine, endLine } = location;
  const lines = endLine > startLine ? `${startLine}–${endLine}` : String(startLine);

  return <span className="break-all">{kind === 'secret' ? `${path}:${lines}` : path}</span>;
}
