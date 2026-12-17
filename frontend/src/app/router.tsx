import { lazy, Suspense } from 'react';
import {
  createBrowserRouter,
  Outlet,
  type RouteObject,
} from 'react-router-dom';
import { NotFound } from '@/components/ui/not-found';
import { QueryLoading } from '@/components/ui/query-state';
import { StaffLayout } from '@/components/layouts/staff-layout';
import { RegisterLayout } from '@/components/layouts/register-layout';
import { AccountRoute } from '@/app/routes/account';
import { ForgotPasswordRoute } from '@/app/routes/forgot-password';
import { ResetPasswordRoute } from '@/app/routes/reset-password';
import { NewTeamRoute } from '@/app/routes/new-team';
import { RaceRegistrationsRoute } from '@/app/routes/race-registrations';
import { RacesRoute } from '@/app/routes/races';
import { LoginRoute } from '@/app/routes/login';
import { StaffPaymentsRoute } from '@/app/routes/staff-payments';
import { StaffEmailsRoute } from '@/features/staff-emails/routes/staff-emails-route';
import { StaffFeeNewRoute } from '@/features/staff-fees/routes/staff-fee-new-route';
import { StaffFeeRoute } from '@/features/staff-fees/routes/staff-fee-route';
import { StaffRaceEditRoute } from '@/features/staff-races/routes/staff-race-edit-route';
import { StaffRaceNewRoute } from '@/features/staff-races/routes/staff-race-new-route';
import { StaffRaceRoute } from '@/features/staff-races/routes/staff-race-route';
import { StaffRacesRoute } from '@/features/staff-races/routes/staff-races-route';
import { StaffUserRoute } from '@/features/staff-users/routes/staff-user-route';
import { StaffUsersRoute } from '@/features/staff-users/routes/staff-users-route';
import { SignupRoute } from '@/app/routes/signup';
import { TeamRoute } from '@/app/routes/team';
import { TeamsRoute } from '@/app/routes/teams';
import { RequireAuth } from '@/features/auth/components/require-auth';
import { RequireStaff } from '@/features/staff/components/require-staff';
import { rolesFor } from '@/features/staff/nav';
import { StaffIndexRedirect } from '@/features/staff/components/staff-index-redirect';

const CartographerShellRoute = lazy(() => import('@/features/staff-cartographer/routes/cartographer-shell-route'));

export const BASENAME = '/register';

export const routes: RouteObject[] = [
  {
    element: <RegisterLayout />,
    children: [
      { path: '/', element: <RacesRoute />, handle: { wide: 'lg' } },
      { path: '/login', element: <LoginRoute /> },
      { path: '/signup', element: <SignupRoute /> },
      { path: '/forgot-password', element: <ForgotPasswordRoute /> },
      { path: '/reset-password/:token', element: <ResetPasswordRoute /> },
      {
        element: (
          <RequireAuth>
            <Outlet />
          </RequireAuth>
        ),
        children: [
          {
            path: '/races/:raceId/teams/new',
            element: <NewTeamRoute />,
          },
          {
            path: '/races/:raceId/registrations',
            element: <RaceRegistrationsRoute />,
            handle: { wide: true },
          },
          {
            path: '/account',
            element: <AccountRoute />,
          },
          {
            path: '/teams',
            element: <TeamsRoute />,
          },
          {
            path: '/teams/:teamId',
            element: <TeamRoute />,
            handle: { wide: true },
          },
        ],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
  {
    path: '/staff',
    element: <StaffLayout />,
    children: [
      {
        element: (
          <RequireAuth>
            <RequireStaff>
              <Outlet />
            </RequireStaff>
          </RequireAuth>
        ),
        children: [
          { index: true, element: <StaffIndexRedirect /> },
          {
            element: (
              <RequireStaff roles={rolesFor('/staff/races')}>
                <Outlet />
              </RequireStaff>
            ),
            children: [
              { path: 'races', element: <StaffRacesRoute /> },
              { path: 'races/new', element: <StaffRaceNewRoute /> },
              { path: 'races/:raceId', element: <StaffRaceRoute /> },
              { path: 'races/:raceId/edit', element: <StaffRaceEditRoute /> },
              { path: 'races/:raceId/requirements/new', element: <StaffFeeNewRoute /> },
              { path: 'races/:raceId/requirements/:requirementId', element: <StaffFeeRoute /> },
            ],
          },
          {
            element: (
              <RequireStaff roles={rolesFor('/staff/users')}>
                <Outlet />
              </RequireStaff>
            ),
            children: [
              { path: 'users', element: <StaffUsersRoute /> },
              { path: 'users/:userId', element: <StaffUserRoute /> },
            ],
          },
          {
            element: (
              <RequireStaff roles={rolesFor('/staff/emails')}>
                <Outlet />
              </RequireStaff>
            ),
            children: [{ path: 'emails', element: <StaffEmailsRoute /> }],
          },
          {
            element: (
              <RequireStaff roles={rolesFor('/staff/payments')}>
                <Outlet />
              </RequireStaff>
            ),
            children: [{ path: 'payments', element: <StaffPaymentsRoute /> }],
          },
          {
            element: (
              <RequireStaff roles={rolesFor('/staff/cartographer')}>
                <Outlet />
              </RequireStaff>
            ),
            children: [
              {
                path: 'cartographer',
                element: (
                  <Suspense fallback={<QueryLoading />}>
                    <CartographerShellRoute />
                  </Suspense>
                ),
              },
              {
                path: 'cartographer/*',
                element: (
                  <Suspense fallback={<QueryLoading />}>
                    <CartographerShellRoute />
                  </Suspense>
                ),
              },
            ],
          },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
];

export const router = createBrowserRouter(routes, { basename: BASENAME });
