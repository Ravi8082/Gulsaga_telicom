// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import type { Locale } from '@vaani/shared';

export interface NavCopy {
  product: string;
  useCases: string;
  pricing: string;
  integrations: string;
  help: string;
  security: string;
  signIn: string;
  trial: string;
  menu: string;
  close: string;
  theme: string;
  light: string;
  dark: string;
  language: string;
}

const COPY: Record<Locale, NavCopy> = {
  en: {
    product: 'Product',
    useCases: 'Use cases',
    pricing: 'Pricing',
    integrations: 'Integrations',
    help: 'Help',
    security: 'Security',
    signIn: 'Sign in',
    trial: 'Start free trial',
    menu: 'Open menu',
    close: 'Close menu',
    theme: 'Toggle theme',
    light: 'Light',
    dark: 'Dark',
    language: 'Language',
  },
  hi: {
    product: 'उत्पाद',
    useCases: 'उपयोग',
    pricing: 'कीमत',
    integrations: 'इंटीग्रेशन',
    help: 'सहायता',
    security: 'सुरक्षा',
    signIn: 'साइन इन',
    trial: 'नि:शुल्क ट्रायल शुरू करें',
    menu: 'मेन्यू खोलें',
    close: 'मेन्यू बंद करें',
    theme: 'थीम बदलें',
    light: 'लाइट',
    dark: 'डार्क',
    language: 'भाषा',
  },
};

export function publicCopy(locale: Locale): NavCopy {
  return COPY[locale];
}
