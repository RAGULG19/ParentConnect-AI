import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ParentDashboard } from './ParentDashboard';

const base = { students: [], attendance: [], marks: [], announcements: [], exams: [], loading: false, error: null };

describe('parent dashboard states', () => {
  afterEach(cleanup);

  it('shows loading placeholders', () => {
    const { container } = render(<ParentDashboard {...base} loading />);
    expect(container.querySelector('.skeleton-card')).toBeInTheDocument();
  });

  it('shows the empty linked-student state', () => {
    render(<ParentDashboard {...base} />);
    expect(screen.getByText('No linked student profile')).toBeInTheDocument();
  });

  it('shows an error in attendance view', () => {
    render(<ParentDashboard {...base} error="Could not load attendance updates." view="attendance" />);
    expect(screen.getByText('Could not load attendance updates.')).toBeInTheDocument();
  });
});
