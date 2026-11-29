import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyTheme, readStoredTheme } from './theme';
import { ThemeToggle } from './ThemeToggle';

beforeEach(() => {
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: false, media: query }) as MediaQueryList),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('thème clair/sombre', () => {
  it('bascule et mémorise la préférence', async () => {
    render(<ThemeToggle />);
    await userEvent.click(screen.getByRole('button', { name: 'Passer au thème sombre' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(readStoredTheme()).toBe('dark');

    await userEvent.click(screen.getByRole('button', { name: 'Passer au thème clair' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    expect(readStoredTheme()).toBe('light');
  });

  it('suit le système quand aucune préférence n’est enregistrée', () => {
    applyTheme(readStoredTheme());
    expect(document.documentElement.dataset.theme).toBeUndefined();
  });
});

describe('thème système sombre', () => {
  it('propose le thème clair quand le système est sombre', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({ matches: true, media: query }) as MediaQueryList),
    );
    render(<ThemeToggle />);
    expect(screen.getByRole('button', { name: 'Passer au thème clair' })).toBeInTheDocument();
  });
});
