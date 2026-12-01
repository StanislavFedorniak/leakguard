import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { LINK_CLASSES } from './link-classes';

type TextLinkProps = {
  to: string;
  children: ReactNode;
};

/** Link to another page of the app. */
export function TextLink({ to, children }: TextLinkProps) {
  return (
    <Link to={to} className={LINK_CLASSES}>
      {children}
    </Link>
  );
}
