import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { user } from '@/test/fixtures';
import { renderApp } from '@/test/render-app';
import { server } from '@/test/server';
import type { QueryClient } from '@tanstack/react-query';
import type { RaceProgress } from '../api/types';
import { TIME_ZONES, raceProgress, staffRace } from '../test-fixtures';

let client: QueryClient;
let navigate: (path: string) => Promise<void>;

async function open(progress: RaceProgress | 'error' = raceProgress()) {
  const race = staffRace({ id: 7 });
  server.use(
    http.get('/api/v1/me', () => HttpResponse.json({ user: { ...user, roles: ['operator'] } })),
    http.get('/api/v1/staff/races/7', () => HttpResponse.json({ race, time_zones: TIME_ZONES })),
    http.get('/api/v1/staff/races/7/progress', () =>
      progress === 'error'
        ? HttpResponse.json({ error: 'Boom', errors: {} }, { status: 500 })
        : HttpResponse.json({ progress }),
    ),
  );
  const app = renderApp('/staff/races/7');
  client = app.queryClient;
  navigate = (path) => app.router.navigate(path);
  await screen.findByRole('heading', { name: race.name, level: 1 });
  return await screen.findByRole('region', { name: 'Registration pace' });
}

describe('registration pace card', () => {
  it('shows created and finalized for each period', async () => {
    const card = await open();
    const table = await within(card).findByRole('table');
    const created = within(table).getByRole('row', { name: /Created/ });
    expect(within(created).getAllByRole('cell').map((c) => c.textContent)).toEqual(['', '1', '3', '49', '101']);
    const finalized = within(table).getByRole('row', { name: /Finalized/ });
    expect(within(finalized).getAllByRole('cell').map((c) => c.textContent)).toEqual(['', '0', '2', '44', '48of 150']);
    expect(within(finalized).getByText('of 150')).toBeInTheDocument();
  });

  it('defaults to Last day and switches period', async () => {
    const card = await open();
    expect(within(card).getByRole('radio', { name: 'Last day' })).toHaveAttribute('aria-checked', 'true');
    expect(await within(card).findByRole('img')).toHaveAccessibleName('Last day: 3 created, 2 finalized.');

    await userEvent.click(within(card).getByRole('radio', { name: 'Since opening' }));
    expect(within(card).getByRole('radio', { name: 'Since opening' })).toHaveAttribute('aria-checked', 'true');
    expect(within(card).getByRole('radio', { name: 'Last day' })).toHaveAttribute('aria-checked', 'false');
    expect(await within(card).findByRole('img')).toHaveAccessibleName(
      'Since opening: 101 teams created, 48 finalized. Team limit 150.',
    );
  });

  it('says what the chart draws: bars per slot of the window, a line for the running total', async () => {
    const card = await open();
    expect(within(card).getByText('Each bar counts the teams created or finalized in one hour.')).toBeInTheDocument();
    await userEvent.click(within(card).getByRole('radio', { name: 'Last hour' }));
    expect(
      within(card).getByText('Each bar counts the teams created or finalized in one 5-minute slot.'),
    ).toBeInTheDocument();
    await userEvent.click(within(card).getByRole('radio', { name: 'Last week' }));
    expect(within(card).getByText('Each bar counts the teams created or finalized in one day.')).toBeInTheDocument();
    await userEvent.click(within(card).getByRole('radio', { name: 'Since opening' }));
    expect(within(card).getByText('Lines show the running total each day.')).toBeInTheDocument();
  });

  it('opens a closed race on the full run, with the registration close marked', async () => {
    const card = await open(raceProgress({ closed: true, closes_on: '2026-12-12' }));
    expect(within(card).queryByRole('radio', { name: 'Since opening' })).not.toBeInTheDocument();
    expect(within(card).getByRole('radio', { name: 'Full run' })).toHaveAttribute('aria-checked', 'true');
    expect(within(card).getByRole('radio', { name: 'Last day' })).toHaveAttribute('aria-checked', 'false');
    expect(await within(card).findByRole('img')).toHaveAccessibleName(
      'Full run, Dec 7 to Dec 14: 101 teams created, 48 finalized. Team limit 150.',
    );
    expect(within(card).getByText('Registration closed')).toBeInTheDocument();

    await userEvent.click(within(card).getByRole('radio', { name: 'Last week' }));
    expect(within(card).queryByText('Registration closed')).not.toBeInTheDocument();
  });

  // A card left open while registration closes: the next refetch reads closed.
  function closeOnRefetch() {
    server.use(
      http.get('/api/v1/staff/races/7/progress', () =>
        HttpResponse.json({ progress: raceProgress({ closed: true, closes_on: '2026-12-12' }) }),
      ),
    );
    return act(() => client.invalidateQueries({ queryKey: ['staff', 'races'] }));
  }

  it('moves to the full run when a refetch finds registration closed', async () => {
    const card = await open();
    expect(within(card).getByRole('radio', { name: 'Last day' })).toHaveAttribute('aria-checked', 'true');
    await closeOnRefetch();
    expect(await within(card).findByRole('radio', { name: 'Full run' })).toHaveAttribute('aria-checked', 'true');
  });

  it('keeps a picked period when a refetch finds registration closed', async () => {
    const card = await open();
    await userEvent.click(within(card).getByRole('radio', { name: 'Last week' }));
    await closeOnRefetch();
    await within(card).findByRole('radio', { name: 'Full run' });
    expect(within(card).getByRole('radio', { name: 'Last week' })).toHaveAttribute('aria-checked', 'true');
  });

  // With the other race already cached its page renders at once, so only the card's key resets the period.
  it('starts another race on its own default period, even from the cache', async () => {
    const other = staffRace({ id: 8, name: 'Other Race' });
    server.use(
      http.get('/api/v1/staff/races/8', () => HttpResponse.json({ race: other, time_zones: TIME_ZONES })),
      http.get('/api/v1/staff/races/8/progress', () => HttpResponse.json({ progress: raceProgress() })),
    );
    await open();
    const visit = async (path: string, name: string) => {
      await act(() => navigate(path));
      await screen.findByRole('heading', { name, level: 1 });
      const card = await screen.findByRole('region', { name: 'Registration pace' });
      await within(card).findByRole('radio', { name: 'Last day' });
      return card;
    };
    await visit('/staff/races/8', 'Other Race');
    const first = await visit('/staff/races/7', staffRace({ id: 7 }).name);
    await userEvent.click(within(first).getByRole('radio', { name: 'Last week' }));
    const next = await visit('/staff/races/8', 'Other Race');
    expect(within(next).getByRole('radio', { name: 'Last day' })).toHaveAttribute('aria-checked', 'true');
  });

  it('marks a close on the first day of the line', async () => {
    const card = await open(raceProgress({ closed: true, closes_on: '2026-12-07' }));
    expect(await within(card).findByText('Registration closed')).toBeInTheDocument();
  });

  it('marks no close on an open race whose registration closes today', async () => {
    const card = await open(raceProgress({ closed: false, closes_on: '2026-12-14' }));
    await userEvent.click(within(card).getByRole('radio', { name: 'Since opening' }));
    const chart = await within(card).findByRole('img');
    expect(chart).toHaveTextContent('Team limit 150');
    expect(within(card).queryByText('Registration closed')).not.toBeInTheDocument();
  });

  // A limit at the top of the scale puts its label at the top left.
  it('moves an early close label under the team limit label', async () => {
    const card = await open(raceProgress({ closed: true, closes_on: '2026-12-08', max_teams: 200 }));
    const label = await within(card).findByText('Registration closed');
    expect(Number(label.getAttribute('y'))).toBeGreaterThan(9);
  });

  it('keeps a late close label at the top, clear of the team limit label', async () => {
    const card = await open(raceProgress({ closed: true, closes_on: '2026-12-13', max_teams: 200 }));
    expect(await within(card).findByText('Registration closed')).toHaveAttribute('y', '9');
  });

  it('moves the selection with the arrow keys', async () => {
    const card = await open();
    within(card).getByRole('radio', { name: 'Last day' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    const week = within(card).getByRole('radio', { name: 'Last week' });
    expect(week).toHaveAttribute('aria-checked', 'true');
    expect(week).toHaveFocus();
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(within(card).getByRole('radio', { name: 'Last hour' })).toHaveFocus();
  });

  it('shows the selected period as a table', async () => {
    const card = await open();
    await within(card).findByRole('img');
    await userEvent.click(within(card).getByRole('button', { name: 'Show as a table' }));
    const table = within(card).getByRole('table', { name: 'Last day' });
    expect(within(table).getAllByRole('row')).toHaveLength(25);
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('3:05 PM\u20134:05 PM');
    await userEvent.click(within(card).getByRole('button', { name: 'Hide table' }));
    expect(within(card).queryByRole('table', { name: 'Last day' })).not.toBeInTheDocument();
  });

  it('is one tab stop; arrow keys move through the buckets and announce each one', async () => {
    const card = await open();
    await within(card).findByRole('img');
    const chart = within(card).getByRole('group', { name: /arrow keys/ });
    expect(card.querySelectorAll('[tabindex="0"]')).toHaveLength(2); // the checked radio and the chart
    act(() => chart.focus());
    expect(await within(card).findByRole('tooltip', { hidden: true })).toHaveTextContent('2:05 PM\u20133:05 PM: 1 created, 0 finalized');
    await userEvent.keyboard('{ArrowLeft}');
    expect(within(card).getByRole('tooltip', { hidden: true })).toHaveTextContent('1:05 PM\u20132:05 PM: 0 created, 0 finalized');
    await userEvent.keyboard('{Home}');
    expect(within(card).getByRole('tooltip', { hidden: true })).toHaveTextContent(/^3:05 PM\u20134:05 PM: 0 created, 0 finalized$/);
    expect(card.querySelector('[aria-live=polite]')).toHaveTextContent('3:05 PM\u20134:05 PM: 0 created, 0 finalized');
    await userEvent.keyboard('{ArrowLeft}');
    expect(card.querySelector('[data-active]')).toHaveAttribute('data-active', '0');
    await userEvent.keyboard('{End}{ArrowRight}');
    expect(card.querySelector('[data-active]')).toHaveAttribute('data-active', '23');
    act(() => chart.blur());
    expect(within(card).queryByRole('tooltip', { hidden: true })).not.toBeInTheDocument();
  });

  it('shows a tooltip while the pointer is over a bucket', async () => {
    const card = await open();
    const chart = await within(card).findByRole('img');
    // 600px wide fallback, 30px left margin, 24 bands of (600 - 30 - 14) / 24.
    const band = 556 / 24;
    await userEvent.pointer({ target: chart, coords: { clientX: 30 + band * 1.5 } });
    expect(await within(card).findByRole('tooltip', { hidden: true })).toHaveTextContent('4:05 PM\u20135:05 PM: 1 created, 0 finalized');
    expect(card.querySelector('[aria-live=polite]')).toBeEmptyDOMElement(); // hover is not announced
    await userEvent.unhover(chart);
    expect(within(card).queryByRole('tooltip', { hidden: true })).not.toBeInTheDocument();
  });

  it('keeps the tooltip inside the chart at the first and last bucket', async () => {
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get: () => 200 });
    try {
      const card = await open();
      const chart = await within(card).findByRole('group', { name: /arrow keys/ });
      act(() => chart.focus());
      await userEvent.keyboard('{End}');
      expect(within(card).getByRole('tooltip', { hidden: true })).toHaveStyle({ left: '400px' });
      await userEvent.keyboard('{Home}');
      expect(within(card).getByRole('tooltip', { hidden: true })).toHaveStyle({ left: '0px' });
    } finally {
      if (original) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', original);
      else delete (HTMLElement.prototype as unknown as Record<string, unknown>).offsetWidth;
    }
  });

  it('draws y ticks at 0, half and the nice maximum', async () => {
    const card = await open();
    const chart = await within(card).findByRole('img');
    const labels = [...chart.querySelectorAll('text')].map((n) => n.textContent);
    expect(labels).toEqual(expect.arrayContaining(['0', '2', '4']));
    await userEvent.click(within(card).getByRole('radio', { name: 'Since opening' }));
    const since = [...(await within(card).findByRole('img')).querySelectorAll('text')].map((n) => n.textContent);
    expect(since).toEqual(expect.arrayContaining(['0', '100', '200']));
  });

  it('draws the team limit on Since opening only when the race has one', async () => {
    const card = await open();
    await userEvent.click(within(card).getByRole('radio', { name: 'Since opening' }));
    const chart = await within(card).findByRole('img');
    expect(chart).toHaveTextContent('Team limit 150');
    expect(chart.querySelector('line[data-limit]')).toBeInTheDocument();
  });

  it('leaves the team limit out when there is none', async () => {
    const card = await open(raceProgress({ max_teams: null }));
    await userEvent.click(within(card).getByRole('radio', { name: 'Since opening' }));
    const chart = await within(card).findByRole('img');
    expect(chart).not.toHaveTextContent('Team limit');
    expect(chart.querySelector('line[data-limit]')).not.toBeInTheDocument();
  });

  it('lays out one block per measure for narrow screens', async () => {
    const card = await open();
    const blocks = [...card.querySelectorAll('dl')];
    expect(blocks).toHaveLength(2);
    const terms = [...blocks[1].querySelectorAll('dt')].map((n) => n.textContent);
    expect(terms).toEqual(['Hour', 'Day', 'Week', 'Total']);
    expect([...blocks[1].querySelectorAll('dd')].map((n) => n.textContent)).toEqual(['0', '2', '44', '48of 150']);
    expect(blocks[0].querySelectorAll('dd')[1].parentElement).toHaveClass('bg-navy/5');
  });

  it('says so when there are no teams yet', async () => {
    const card = await open(
      raceProgress({
        totals: { created: 0, finalized: 0 },
        series: { ...raceProgress().series, since_opening: [] },
      }),
    );
    expect(
      within(card).getByText('No teams yet. Pace shows here once the first team is created.'),
    ).toBeInTheDocument();
    expect(within(card).queryByRole('img')).not.toBeInTheDocument();
  });

  it('keeps an error inside the card', async () => {
    const card = await open('error');
    expect(await within(card).findByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Teams' })).toBeInTheDocument();
  });
});
