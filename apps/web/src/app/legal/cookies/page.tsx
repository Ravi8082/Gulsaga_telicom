// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import { LegalSection, LegalShell } from '@/components/marketing/legal-shell';

const COOKIE_TABLE = [
  {
    name: 'vaani_locale',
    where: 'This website',
    purpose: 'Remembers whether you are reading in English or हिंदी.',
    lasts: 'One year',
    kind: 'Essential',
  },
  {
    name: 'vaani_at',
    where: 'The app, after sign-in',
    purpose:
      'Short-lived access token. httpOnly and SameSite=Lax, so page scripts cannot read it and cross-site posts do not carry it.',
    lasts: 'Minutes; renewed silently',
    kind: 'Essential',
  },
  {
    name: 'vaani_rt',
    where: 'The app, sent only to auth endpoints',
    purpose:
      'Opaque session identifier used to sign you back in. httpOnly, scoped to the auth path; the server stores only its SHA-256 hash and rotates it on use.',
    lasts: 'Days, until logout or reuse detection',
    kind: 'Essential',
  },
  {
    name: 'vaani_csrf',
    where: 'The app',
    purpose:
      'Double-submit value the browser reads and echoes in a header on every state-changing request. Readable by design — its safety comes from the header check, not from httpOnly.',
    lasts: 'Matches the session lifetime',
    kind: 'Essential',
  },
];

export const metadata = { title: 'Cookie notice' };

export default function CookiesPage() {
  return (
    <LegalShell eyebrow="Legal" title="Cookie notice" updated="30 October 2026">
      <LegalSection title="1. Short version">
        <p>
          This website sets one cookie: your language choice. There are no advertising cookies, no
          marketing pixels, and no third-party analytics scripts on the marketing pages. The
          signed-in application adds three more cookies, all of which exist to keep your session
          working and your requests safe.
        </p>
      </LegalSection>

      <LegalSection title="2. What is stored">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <caption className="sr-only">Cookies set by Vaani CRM</caption>
            <thead>
              <tr className="border-b border-line text-xs uppercase tracking-[0.14em]">
                <th scope="col" className="py-2 pr-4">
                  Name
                </th>
                <th scope="col" className="px-4 py-2">
                  Where
                </th>
                <th scope="col" className="px-4 py-2">
                  Purpose
                </th>
                <th scope="col" className="px-4 py-2">
                  Lifetime
                </th>
                <th scope="col" className="px-4 py-2">
                  Type
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {COOKIE_TABLE.map((row) => (
                <tr key={row.name}>
                  <th scope="row" className="py-3 pr-4 font-mono text-xs font-normal text-ink">
                    {row.name}
                  </th>
                  <td className="px-4 py-3 text-muted">{row.where}</td>
                  <td className="px-4 py-3 text-muted">{row.purpose}</td>
                  <td className="px-4 py-3 text-muted">{row.lasts}</td>
                  <td className="px-4 py-3 text-muted">{row.kind}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </LegalSection>

      <LegalSection title="3. Local storage">
        <p>
          Your theme preference (light, dark, or system) is saved in browser local storage under{' '}
          <code className="rounded bg-ink/5 px-1.5 py-0.5 font-mono text-xs">vaani-theme</code> so
          the page does not flash the wrong colours on the next visit. It never leaves your browser.
        </p>
      </LegalSection>

      <LegalSection title="4. Server-side logs">
        <p>
          Requests to the API are logged as structured JSON with a hashed client IP, a request id
          and an event name. Names, phone numbers, message bodies and credentials are not written to
          those logs. Logs are separate from customer data and are not used for advertising.
        </p>
      </LegalSection>

      <LegalSection title="5. Controlling cookies">
        <p>
          Your browser can block or delete any cookie here. Blocking the language cookie means the
          site returns to English each visit; blocking the session cookies means sign-in will not
          work, because there is no non-cookie way for the API to know who you are.
        </p>
      </LegalSection>

      <LegalSection title="6. Consent banner, and why there is not one">
        <p>
          Under Indian and EU rules, strictly necessary technical cookies do not need a consent
          banner, and this site sets nothing else on visitors. So there is no banner. If we ever add
          analytics or a marketing tool that needs consent, this page and a banner will appear
          together.
        </p>
      </LegalSection>
    </LegalShell>
  );
}
