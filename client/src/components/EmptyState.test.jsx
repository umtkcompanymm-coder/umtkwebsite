// Unit tests — shared EmptyState / ErrorState components (Track A5)
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EmptyState, ErrorState } from './EmptyState.jsx';

describe('EmptyState', () => {
  it('renders icon, title, hint and action', () => {
    render(
      <EmptyState
        icon="🔍"
        title="မတွေ့ပါ"
        hint="စစ်ထုတ်မှု ပြောင်းပါ"
        action={<button type="button">ပြန်ရှာမည်</button>}
      />
    );
    expect(screen.getByText('🔍')).toBeTruthy();
    expect(screen.getByText('မတွေ့ပါ')).toBeTruthy();
    expect(screen.getByText('စစ်ထုတ်မှု ပြောင်းပါ')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'ပြန်ရှာမည်' })).toBeTruthy();
  });

  it('renders only title when hint/action are omitted', () => {
    render(<EmptyState title="စာရင်း မရှိသေးပါ" />);
    expect(screen.getByText('စာရင်း မရှိသေးပါ')).toBeTruthy();
  });

  it('applies compact class', () => {
    const { container } = render(<EmptyState compact icon="🏠" title="T" />);
    expect(container.querySelector('.empty-state--compact')).toBeTruthy();
  });
});

describe('ErrorState', () => {
  it('renders message and retry button that fires onRetry', async () => {
    const onRetry = vi.fn();
    const user = userEvent.setup();
    render(<ErrorState message="Network error" onRetry={onRetry} retryLabel="ပြန်ကြိုးစားရန်" />);
    expect(screen.getByText('Network error')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: '↻ ပြန်ကြိုးစားရန်' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('renders children actions', () => {
    render(<ErrorState message="Err"><a href="/">Home</a></ErrorState>);
    expect(screen.getByText('Err')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Home' })).toBeTruthy();
  });
});
