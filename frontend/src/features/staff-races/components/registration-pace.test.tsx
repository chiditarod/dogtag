import { act, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { user } from '@/test/fixtures';
import { renderApp } from '@/test/render-app';
import { server } from '@/test/server';
import type { RaceProgress } from '../api/types';
import { TIME_ZONES, raceProgress, staffRace } from '../test-fixtures';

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
  renderApp('/staff/races/7');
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
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('3 pm');
    await userEvent.click(within(card).getByRole('button', { name: 'Hide table' }));
    expect(within(card).queryByRole('table', { name: 'Last day' })).not.toBeInTheDocument();
  });

  it('shows a tooltip when a bucket is focused', async () => {
    const card = await open();
    const chart = await within(card).findByRole('img');
    const bucket = chart.querySelectorAll('[data-bucket]')[1] as SVGElement;
    act(() => bucket.focus());
    expect(await within(card).findByRole('tooltip')).toHaveTextContent(/: 1 created, 0 finalized/);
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
