import { useRef, useState } from 'react';
import { NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { ChicagoStar } from '@/components/ui/chicago-star';
import { NotFound } from '@/components/ui/not-found';
import { t } from '@/locales/en';
import { CartographerDashboard } from '../components/cartographer-dashboard';
import { CartographerHelpPage } from '../components/cartographer-help-page';
import { LocationDetailPage } from '../components/location-detail-page';
import { LocationEditPage } from '../components/location-edit-page';
import { LocationNewPage } from '../components/location-new-page';
import { LocationsPage } from '../components/locations-page';
import { RouteDetailPage } from '../components/route-detail-page';
import { RoutePlanDetailPage } from '../components/route-plan-detail-page';
import { RoutePlanEditPage } from '../components/route-plan-edit-page';
import { RoutePlanNewPage } from '../components/route-plan-new-page';
import { RoutePlansPage } from '../components/route-plans-page';
import { TeamAssignmentsPage } from '../components/team-assignments-page';

const subNavLink =
  'rounded px-2.5 py-1.5 text-sm font-semibold text-link hover:underline aria-[current=page]:bg-flag/40 aria-[current=page]:text-navy';

const DASHBOARD = '/staff/cartographer';

export function CartographerShellRoute() {
  const location = useLocation();
  const navigate = useNavigate();
  const replayButtonRef = useRef<HTMLButtonElement>(null);
  const [tourReplayRequested, setTourReplayRequested] = useState(false);
  const [seenPath, setSeenPath] = useState(location.pathname);

  // A replay request belongs to the Dashboard visit it asked for: leaving the Dashboard (Back, a nav link)
  // before the tour ended must not make the next visit start it again.
  if (seenPath !== location.pathname) {
    setSeenPath(location.pathname);
    if (location.pathname.replace(/\/+$/, '') !== DASHBOARD) setTourReplayRequested(false);
  }

  // The tour's stops are on the Dashboard, so a replay from elsewhere goes there first.
  function takeTour() {
    setTourReplayRequested(true);
    if (location.pathname.replace(/\/+$/, '') !== DASHBOARD) navigate(DASHBOARD);
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="font-display text-2xl font-semibold text-navy">{t('staff.cartographer.heading')}</h1>
          <button
            ref={replayButtonRef}
            type="button"
            onClick={takeTour}
            className="inline-flex min-h-11 items-center gap-1.5 rounded px-1 text-sm font-semibold text-link hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-link"
          >
            <ChicagoStar filled className="h-4 w-4" />
            {t('staff.cartographer.takeTour')}
          </button>
        </div>
        <nav aria-label={t('staff.cartographer.nav')} className="flex flex-wrap gap-1">
          <NavLink end to="/staff/cartographer" className={subNavLink}>
            {t('staff.cartographer.nav.dashboard')}
          </NavLink>
          <NavLink to="/staff/cartographer/plans" className={subNavLink}>
            {t('staff.cartographer.nav.plans')}
          </NavLink>
          <NavLink to="/staff/cartographer/locations" className={subNavLink}>
            {t('staff.cartographer.nav.locations')}
          </NavLink>
          <NavLink to="/staff/cartographer/help" className={subNavLink}>
            {t('staff.cartographer.nav.help')}
          </NavLink>
        </nav>
      </div>

      <Routes>
        <Route
          index
          element={
            <CartographerDashboard
              replayRequested={tourReplayRequested}
              onTourClose={() => setTourReplayRequested(false)}
              replayButtonRef={replayButtonRef}
            />
          }
        />
        <Route path="plans" element={<RoutePlansPage />} />
        <Route path="plans/new" element={<RoutePlanNewPage />} />
        <Route path="plans/:planId" element={<RoutePlanDetailPage />} />
        <Route path="plans/:planId/edit" element={<RoutePlanEditPage />} />
        <Route path="plans/:planId/teams" element={<TeamAssignmentsPage />} />
        <Route path="plans/:planId/routes/:routeId" element={<RouteDetailPage />} />
        <Route path="locations" element={<LocationsPage />} />
        <Route path="locations/new" element={<LocationNewPage />} />
        <Route path="locations/:locationId" element={<LocationDetailPage />} />
        <Route path="locations/:locationId/edit" element={<LocationEditPage />} />
        <Route path="help" element={<CartographerHelpPage onTakeTour={takeTour} />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </div>
  );
}

export default CartographerShellRoute;
