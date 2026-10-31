// Copyright (c) 2026 Vaani CRM
// SPDX-License-Identifier: UNLICENSED

import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
