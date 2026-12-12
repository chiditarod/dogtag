import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { UserMenu } from '@/features/auth/components/user-menu';
import { ThemeMenu } from '@/features/theme/components/theme-menu';
import { useIsDark } from '@/features/theme/use-theme-choice';
import { t } from '@/locales/en';

interface SiteHeaderProps {
  /** Tailwind max-width class shared with the page's main column, e.g. `max-w-xl`. */
  width: string;
  /** Passed to UserMenu: false leaves out its Staff link. */
  staffLink?: boolean;
  /** Extra rows under the logo and user menu (e.g. the staff nav), below a flag-blue rule the logo stands on. */
  children?: ReactNode;
}

/**
 * Logo plus user menu, shared by the racer and staff layouts. The logo keeps its
 * size and the menu shrinks and wraps beside it, so a long first name cannot
 * squeeze the logo away or widen the page at 320px. The logo is cropped just
 * under its banner and sits on the header's bottom border (no bottom padding),
 * so the tower and the racer stand on the flag-blue line. Dark mode swaps in
 * logo-dark.png (light outlines, same banner and stars). The icon row (user
 * links, then the theme button) sits in the top-right corner, in one line
 * that wraps at 320px.
 */
export function SiteHeader({ width, staffLink, children }: SiteHeaderProps) {
  const dark = useIsDark();
  return (
    <header className="border-b-4 border-flag bg-card">
      <div className={`mx-auto flex ${width} items-center justify-between gap-2 px-4 pt-3`}>
        <Link to="/" className="shrink-0 self-end">
          <img
            src={`${import.meta.env.BASE_URL}${dark ? 'logo-dark.png' : 'logo.png'}`}
            alt={t('layout.logoAlt')}
            width={941}
            height={496}
            className="block h-16 w-auto max-w-full object-contain object-left min-[400px]:h-20 sm:h-24"
          />
        </Link>
        <nav
          aria-label={t('layout.userMenu')}
          className="-mr-2 flex min-w-0 flex-wrap items-center justify-end gap-x-1 self-start"
        >
          <UserMenu staffLink={staffLink} />
          <ThemeMenu />
        </nav>
      </div>
      {children ? <div className="border-t-4 border-flag pt-2">{children}</div> : null}
    </header>
  );
}
