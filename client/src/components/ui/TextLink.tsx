import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { LINK_CLASSES } from './link-classes';

type TextLinkProps = {
  to: string;
  /** When the text alone does not tell where the link leads. */
  label?: string;
  children: ReactNode;
};

/** Link to another page of the app. */
export function TextLink({ to, label, children }: TextLinkProps) {
  return (
    <Link to={to} aria-label={label} className={LINK_CLASSES}>
      {children}
    </Link>
  );
}
