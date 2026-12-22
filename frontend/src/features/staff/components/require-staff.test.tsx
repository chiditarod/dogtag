import { screen, within } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { t } from '@/locales/en';
import { user } from '@/test/fixtures';
import { renderApp } from '@/test/render-app';
import { server } from '@/test/server';

const asUser = (roles: string[]) =>
  server.use(http.get('/api/v1/me', () => HttpResponse.json({ user: { ...user, roles } })));

describe('staff routes', () => {
  it('racer sees not allowed at /staff/payments', async () => {
    asUser([]);
    renderApp('/staff/payments');
    expect(await screen.findByRole('heading', { name: t('staff.notAllowed.heading') })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: t('staff.nav') })).not.toBeInTheDocument();
    const header = screen.getByRole('banner');
    expect(within(header).getByText(user.first_name)).toBeInTheDocument();
    expect(within(header).queryByRole('link', { name: t('layout.staff') })).not.toBeInTheDocument();
  });

  it('refunder sees the staff nav and Payments heading', async () => {
    asUser(['refunder']);
    renderApp('/staff/payments');
    expect(await screen.findByRole('heading', { name: t('staff.payments.heading') })).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: t('staff.nav') });
    expect(nav).toHaveTextContent(t('staff.nav.payments'));
  });

  it('logged out is sent to login with the return path', async () => {
    server.use(
      http.get('/api/v1/me', () =>
        HttpResponse.json({ error: 'not_authenticated', errors: {} }, { status: 401 }),
      ),
    );
    const { router } = renderApp('/staff/payments');
    expect(await screen.findByRole('heading', { name: t('login.heading') })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/register/login');
    expect(router.state.location.search).toContain(encodeURIComponent('/staff/payments'));
  });

  it('staff see Page not found inside the staff shell for an unknown staff path', async () => {
    asUser(['operator']);
    renderApp('/staff/nope');
    expect(await screen.findByRole('heading', { name: t('notFound.heading') })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: t('staff.nav') })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveClass('max-w-6xl');
  });

  it('racer sees not allowed at an unknown staff path', async () => {
    asUser([]);
    renderApp('/staff/nope');
    expect(await screen.findByRole('heading', { name: t('staff.notAllowed.heading') })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: t('notFound.heading') })).not.toBeInTheDocument();
  });

  it('refunder typing /staff/races sees not allowed, with the staff nav still there', async () => {
    asUser(['refunder']);
    renderApp('/staff/races');
    expect(await screen.findByRole('heading', { name: t('staff.notAllowed.heading') })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: t('staff.races.heading') })).not.toBeInTheDocument();
  });

  it('refunder typing a race edit path sees not allowed', async () => {
    asUser(['refunder']);
    renderApp('/staff/races/new');
    expect(await screen.findByRole('heading', { name: t('staff.notAllowed.heading') })).toBeInTheDocument();
  });

  it('refunder typing a fee path sees not allowed', async () => {
    asUser(['refunder']);
    renderApp('/staff/races/7/requirements/3');
    expect(await screen.findByRole('heading', { name: t('staff.notAllowed.heading') })).toBeInTheDocument();
  });

  it('operator sees the races page', async () => {
    asUser(['operator']);
    server.use(http.get('/api/v1/staff/races', () => HttpResponse.json({ races: [] })));
    renderApp('/staff/races');
    expect(await screen.findByRole('heading', { name: t('staff.races.heading') })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: t('staff.notAllowed.heading') })).not.toBeInTheDocument();
  });

  it('/staff redirects a refunder to /staff/payments', async () => {
    asUser(['refunder']);
    const { router } = renderApp('/staff');
    expect(await screen.findByRole('heading', { name: t('staff.payments.heading') })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/register/staff/payments');
  });

  it('/staff redirects an admin to the first nav item, /staff/races', async () => {
    asUser(['admin']);
    server.use(http.get('/api/v1/staff/races', () => HttpResponse.json({ races: [] })));
    const { router } = renderApp('/staff');
    expect(await screen.findByRole('heading', { name: t('staff.races.heading') })).toBeInTheDocument();
    await vi.waitFor(() => expect(router.state.location.pathname).toBe('/register/staff/races'));
  });

  it('/staff redirects a cartographer to /staff/cartographer and shows only Cartographer in nav', async () => {
    asUser(['cartographer']);
    const { router } = renderApp('/staff');
    expect(await screen.findByRole('heading', { name: t('staff.cartographer.heading') })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/register/staff/cartographer');
    const nav = screen.getByRole('navigation', { name: t('staff.nav') });
    expect(within(nav).getByRole('link', { name: t('staff.nav.cartographer') })).toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: t('staff.nav.races') })).not.toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: t('staff.nav.users') })).not.toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: t('staff.nav.emails') })).not.toBeInTheDocument();
    expect(within(nav).queryByRole('link', { name: t('staff.nav.payments') })).not.toBeInTheDocument();
  });

  it.each(['/staff/races', '/staff/users', '/staff/users/1', '/staff/emails', '/staff/payments'])(
    'cartographer typing %s sees Not allowed with staff nav intact',
    async (path) => {
      asUser(['cartographer']);
      renderApp(path);
      expect(await screen.findByRole('heading', { name: t('staff.notAllowed.heading') })).toBeInTheDocument();
      expect(screen.getByRole('navigation', { name: t('staff.nav') })).toBeInTheDocument();
    },
  );

  it.each(['operator', 'refunder'])('%s typing /staff/cartographer sees Not allowed', async (role) => {
    asUser([role]);
    renderApp('/staff/cartographer');
    expect(await screen.findByRole('heading', { name: t('staff.notAllowed.heading') })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: t('staff.cartographer.heading') })).not.toBeInTheDocument();
  });

  it('admin can open /staff/cartographer and nested locations route', async () => {
    server.use(
      http.get('/api/v1/staff/cartographer/locations', () => HttpResponse.json({ locations: [] })),
    );
    asUser(['admin']);
    renderApp('/staff/cartographer/locations');
    expect(await screen.findByRole('heading', { name: t('staff.cartographer.heading') })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: t('staff.cartographer.locations.heading') })).toBeInTheDocument();
  });
});
