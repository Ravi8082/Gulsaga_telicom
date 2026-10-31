// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

/** Sensitive inputs carry no `name`, so a native submit before hydration cannot serialise a
 *  password or phone number into a URL, history entry or server access log. Read values by id. */
type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

function control(form: HTMLFormElement, id: string): Field | null {
  for (const entry of Array.from(form.elements)) {
    if (entry instanceof HTMLElement && entry.id === id) {
      if (
        entry instanceof HTMLInputElement ||
        entry instanceof HTMLTextAreaElement ||
        entry instanceof HTMLSelectElement
      ) {
        return entry;
      }
      return null;
    }
  }
  return null;
}

export function readField(form: HTMLFormElement, id: string): string {
  return control(form, id)?.value ?? '';
}

export function readCheckbox(form: HTMLFormElement, id: string): boolean {
  const node = control(form, id);
  return node instanceof HTMLInputElement ? node.checked : false;
}
