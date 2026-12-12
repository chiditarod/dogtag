import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { ButtonLink } from './button-link';

describe('ButtonLink', () => {
  it('renders a router link for `to` and a plain anchor for `href`, both with the focus ring', () => {
    render(
      <MemoryRouter basename="/register" initialEntries={["/register"]}>
        <ButtonLink to="/staff/races/new">Inside</ButtonLink>
        <ButtonLink href="/api/v1/staff/races/1/export.csv" variant="secondary">
          Download
        </ButtonLink>
      </MemoryRouter>,
    );
    const inside = screen.getByRole('link', { name: 'Inside' });
    const download = screen.getByRole('link', { name: 'Download' });
    expect(inside).toHaveAttribute('href', '/register/staff/races/new');
    expect(download).toHaveAttribute('href', '/api/v1/staff/races/1/export.csv');
    for (const link of [inside, download]) {
      expect(link.className).toContain('focus-visible:ring-2');
      expect(link.className).toContain('focus-visible:ring-link');
    }
  });
});
