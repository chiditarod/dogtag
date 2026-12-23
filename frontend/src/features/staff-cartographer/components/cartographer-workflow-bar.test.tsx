import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { makeRace, makeStats } from '../test-fixtures';
import { workflowCollapsedKey } from '../utils/cartographer-tour';
import { CartographerWorkflowBar } from './cartographer-workflow-bar';

function renderBar(props: Partial<Parameters<typeof CartographerWorkflowBar>[0]> = {}) {
  return render(
    <MemoryRouter>
      <CartographerWorkflowBar
        stats={makeStats({ locations: 4, ungeocoded_locations: 0 })}
        race={makeRace({ active_plan_selected_routes: 3, active_plan_assigned_teams: 10 })}
        userId={7}
        {...props}
      />
    </MemoryRouter>,
  );
}

describe('CartographerWorkflowBar', () => {
  afterEach(() => vi.restoreAllMocks());

  it('renders four Chicago stars between two flag stripes, linking each stage to its workspace', () => {
    const { container } = renderBar();
    const bar = screen.getByRole('region', { name: 'Cartographer workflow' });
    expect(bar).toHaveAttribute('data-tour', 'cartographer-workflow');
    expect(container.querySelectorAll('.bg-flag')).toHaveLength(2);
    expect(container.querySelectorAll('svg[data-filled]')).toHaveLength(4);
    expect(container.querySelector('ol')).toHaveClass('grid-cols-4');
    expect(screen.getByText('Workflow for CHIditarod XXII')).toBeInTheDocument();

    const links = within(bar).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/staff/cartographer/locations',
      '/staff/cartographer/plans/10?tab=routes',
      '/staff/cartographer/plans/10/teams',
      '/staff/cartographer/plans/10?tab=exports',
    ]);
    expect(screen.getByRole('link', { name: '1. Venues (ready)' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '2. Routes (ready)' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '3. Teams & Bibs (to do)' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '4. Print Packets (to do)' })).toBeInTheDocument();
    expect(
      [...container.querySelectorAll('svg[data-filled]')].map((svg) => svg.getAttribute('data-filled')),
    ).toEqual(['true', 'true', 'false', 'false']);
    // Long labels wrap instead of pushing the page sideways at 320px.
    expect(screen.getByText('3. Teams & Bibs')).toHaveClass('[overflow-wrap:anywhere]');
  });

  it('falls back to the plans list without an active plan', () => {
    renderBar({ race: makeRace({ active_route_plan_id: null }) });
    expect(screen.getByRole('link', { name: /2\. Routes/ })).toHaveAttribute('href', '/staff/cartographer/plans');
    expect(screen.getByRole('link', { name: /4\. Print Packets/ })).toHaveAttribute('href', '/staff/cartographer/plans');
  });

  it('collapses to a one-line summary and remembers it per user', async () => {
    const view = renderBar();
    const toggle = screen.getByRole('button', { name: 'Hide workflow' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const body = document.getElementById(toggle.getAttribute('aria-controls')!);
    expect(body).toBeVisible();

    await userEvent.click(toggle);
    const expand = screen.getByRole('button', { name: 'Show workflow' });
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    expect(body).not.toBeVisible();
    expect(screen.getAllByText('Workflow: 2 of 4 stars ready')[0]).toBeVisible();
    expect(localStorage.getItem(workflowCollapsedKey(7))).toBe('1');

    view.unmount();
    renderBar();
    expect(screen.getByRole('button', { name: 'Show workflow' })).toBeInTheDocument();
    renderBar({ userId: 8 });
    expect(screen.getByRole('button', { name: 'Hide workflow' })).toBeInTheDocument();

    await userEvent.click(screen.getAllByRole('button', { name: 'Show workflow' })[0]);
    expect(localStorage.getItem(workflowCollapsedKey(7))).toBeNull();
  });

  it('still toggles when storage is blocked', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    renderBar();
    await userEvent.click(screen.getByRole('button', { name: 'Hide workflow' }));
    expect(screen.getByRole('button', { name: 'Show workflow' })).toHaveAttribute('aria-expanded', 'false');
  });

  it('reads the stored choice when the user arrives after the first render', () => {
    localStorage.setItem(workflowCollapsedKey(7), '1');
    const { rerender } = render(
      <MemoryRouter>
        <CartographerWorkflowBar stats={makeStats()} race={null} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Hide workflow' })).toBeInTheDocument();
    expect(screen.getByText('Cartographer workflow')).toBeInTheDocument();
    rerender(
      <MemoryRouter>
        <CartographerWorkflowBar stats={makeStats()} race={null} userId={7} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('button', { name: 'Show workflow' })).toBeInTheDocument();
  });
});
