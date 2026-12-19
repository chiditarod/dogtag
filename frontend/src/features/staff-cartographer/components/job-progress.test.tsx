import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { makeJob } from '../test-fixtures';
import { JobProgress } from './job-progress';

describe('JobProgress', () => {
  it('keeps an empty polite status live region mounted when idle', () => {
    render(<JobProgress job={null} />);
    const live = screen.getByRole('status');
    expect(live).toBeEmptyDOMElement();
    expect(live).toHaveAttribute('aria-live', 'polite');
  });

  it('renders starting state before first poll completes', () => {
    render(<JobProgress job={null} isStarting />);
    expect(screen.getByRole('status')).toHaveTextContent('Starting job...');
  });

  it('renders running progress bar and message', () => {
    render(<JobProgress job={makeJob({ status: 'running', progress: 3, total: 4, percent_complete: 75, message: 'Halfway' })} />);
    expect(screen.getByText('Running')).toBeInTheDocument();
    expect(screen.getByText('3 of 4')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '75');
    expect(screen.getByText('Halfway')).toBeInTheDocument();
  });

  it('renders failed fallback message when message is null', () => {
    render(<JobProgress job={makeJob({ status: 'failed', total: 0, message: null })} />);
    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getByText('Job failed.')).toBeInTheDocument();
  });
});
