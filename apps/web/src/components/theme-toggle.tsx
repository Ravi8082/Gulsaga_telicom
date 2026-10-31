// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { publicCopy } from '@/lib/public-copy';
import type { Locale } from '@vaani/shared';

type Theme = 'light' | 'dark';

export function ThemeToggle({ locale }: { locale: Locale }) {
  const [theme, setTheme] = useState<Theme>('light');
  const [ready, setReady] = useState(false);
  const copy = publicCopy(locale);

  useEffect(() => {
    const current = document.documentElement.dataset.theme;
    setTheme(current === 'dark' ? 'dark' : 'light');
    setReady(true);
  }, []);

  function toggle(): void {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem('vaani-theme', next);
    } catch {
      // Private-mode storage failures should not block the toggle.
    }
    setTheme(next);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={`${copy.theme}: ${theme === 'dark' ? copy.light : copy.dark}`}
      className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line text-muted transition hover:border-ink/30 hover:text-ink"
    >
      {ready && theme === 'dark' ? (
        <Sun className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4" aria-hidden="true" />
      )}
    </button>
  );
}
