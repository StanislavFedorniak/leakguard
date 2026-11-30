import type { ReactNode } from 'react';
import { LINK_CLASSES } from './link-classes';

type ExternalLinkProps = {
  href: string;
  /** When the text alone does not tell where the link leads. */
  label?: string;
  children: ReactNode;
};

/** Link to another site. The site gets no reference to this window. */
export function ExternalLink({ href, label, children }: ExternalLinkProps) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      className={LINK_CLASSES}
    >
      {children}
    </a>
  );
}
