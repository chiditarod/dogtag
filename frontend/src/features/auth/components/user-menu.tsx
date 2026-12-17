import { Link, useNavigate } from 'react-router-dom';
import { HoverTip } from '@/components/ui/hover-tip';
import { Icon } from '@/components/ui/icon';
import { useLogout } from '@/features/auth/api/use-login';
import { useMe } from '@/features/auth/api/use-me';
import { staffLandingPath } from '@/features/staff/nav';
import { isStaff } from '@/features/staff/utils';
import { t } from '@/locales/en';

interface UserMenuProps {
  /** Show the Staff link to staff. The staff layout turns it off: its own nav covers it. */
  staffLink?: boolean;
}

/** Same look as the theme button beside it. */
const ICON_CLASS =
  'flex h-10 w-10 items-center justify-center rounded-md text-navy/80 hover:bg-flag/30 hover:text-navy focus:outline-none focus-visible:ring-2 focus-visible:ring-link disabled:opacity-60';

/**
 * Icon row for the header, in the theme button's style. Each icon carries its
 * name as `aria-label` and shows it as text after a one-second hover (or at once
 * on keyboard focus). The first name stays in the row from `sm` up; below that it
 * is read out only, so five icons fit beside the logo at 320px (the row wraps
 * rather than widening the header).
 */
export function UserMenu({ staffLink = true }: UserMenuProps) {
  const { data: user } = useMe();
  const logout = useLogout();
  const navigate = useNavigate();

  if (!user) {
    return (
      <HoverTip label={t('layout.login')}>
        <Link to="/login" aria-label={t('layout.login')} className={ICON_CLASS}>
          <Icon>
            <path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14M10 8l4 4-4 4M14 12H4" />
          </Icon>
        </Link>
      </HoverTip>
    );
  }

  return (
    <>
      <span className="sr-only max-w-[8rem] truncate px-1 text-sm font-semibold sm:not-sr-only">
        {user.first_name}
      </span>
      <HoverTip label={t('layout.myTeams')}>
        <Link to="/teams" aria-label={t('layout.myTeams')} className={ICON_CLASS}>
          <Icon>
            <circle cx="9" cy="8" r="3" />
            <path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" />
            <path d="M16 5.3a3 3 0 0 1 0 5.4M18 14c1.8.7 3 2.4 3 5" />
          </Icon>
        </Link>
      </HoverTip>
      <HoverTip label={t('layout.account')}>
        <Link to="/account" aria-label={t('layout.account')} className={ICON_CLASS}>
          <Icon>
            <circle cx="12" cy="12" r="9" />
            <circle cx="12" cy="10" r="3" />
            <path d="M6.2 18.2c1.2-2 3.3-3.2 5.8-3.2s4.6 1.2 5.8 3.2" />
          </Icon>
        </Link>
      </HoverTip>
      {staffLink && isStaff(user) && (
        <HoverTip label={t('layout.staff')}>
          <Link to={staffLandingPath(user.roles ?? [])} aria-label={t('layout.staff')} className={ICON_CLASS}>
            <Icon>
              <path d="M12 3 4.5 6v5.5c0 4.4 3.1 7.9 7.5 9.5 4.4-1.6 7.5-5.1 7.5-9.5V6L12 3Z" />
              <path d="m9 12 2.2 2.2L15.2 10" />
            </Icon>
          </Link>
        </HoverTip>
      )}
      <HoverTip label={t('layout.logout')}>
        <button
          type="button"
          aria-label={t('layout.logout')}
          disabled={logout.isPending}
          onClick={() => logout.mutate(undefined, { onSuccess: () => navigate('/') })}
          className={ICON_CLASS}
        >
          <Icon>
            <path d="M10 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H10M16 8l4 4-4 4M20 12H9" />
          </Icon>
        </button>
      </HoverTip>
    </>
  );
}
