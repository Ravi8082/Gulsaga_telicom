// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import Link from 'next/link';
import { LegalSection, LegalShell } from '@/components/marketing/legal-shell';
import { CONTACT_EMAIL, PRIVACY_EMAIL } from '@/lib/site';

export const metadata = { title: 'Privacy policy' };

export default function PrivacyPage() {
  return (
    <LegalShell eyebrow="Legal" title="Privacy policy" updated="30 October 2026">
      <LegalSection title="1. What this covers">
        <p>
          This notice explains what Vaani CRM collects when you read this website, when you create
          an account, and when your team uses the product to manage leads. It also says what we
          deliberately do not collect.
        </p>
        <p>
          Two roles matter. For the website and your account, we decide the purposes — we act like a
          data controller. For the lead, call and follow-up data your team records about your own
          customers, your organization decides the purposes and we process on your instructions.
        </p>
      </LegalSection>

      <LegalSection title="2. What we collect">
        <h3>You, as a person using the product</h3>
        <ul>
          <li>
            Name, work email, and optionally a phone number for account recovery and invitations.
          </li>
          <li>Your role and active organization, so permissions can be enforced per request.</li>
          <li>Preferences: interface language, theme, and time zone.</li>
          <li>
            Session records: token hashes, device-independent metadata, sign-in timestamps and IP
            address in hashed form.
          </li>
        </ul>
        <h3>Your organization’s records</h3>
        <ul>
          <li>
            Organization name, address or state, business type, team size, working hours and
            pipeline stages.
          </li>
          <li>
            Lead records your team imports or creates: name, phone number, source, stage, owner,
            notes, follow-up commitments.
          </li>
          <li>
            Once those modules ship: call outcomes, wrap-up notes, emails sent and received, and
            call recordings or transcripts if you enable them.
          </li>
        </ul>
        <h3>Website enquiries</h3>
        <ul>
          <li>
            Whatever you type into the demo or contact forms, plus the time of submission. We do not
            enrich these from third-party databases.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="3. What we do not do">
        <ul>
          <li>We do not sell your data or your customers’ data, to anyone, for any reason.</li>
          <li>We do not run advertising or marketing pixels on this website.</li>
          <li>
            We do not build keystroke logging, ambient screen capture, or always-on microphone
            features — see the security page for why.
          </li>
          <li>We do not use your customers’ phone numbers to market our own product.</li>
          <li>
            We do not log request bodies, passwords, tokens, or full phone numbers in application
            logs.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="4. Why we process it">
        <p>
          To provide the product (contract), to keep it secure and diagnose faults (legitimate
          interest, narrowly), and to contact you about an enquiry you started (contract). Anything
          beyond that — product emails, case studies, research — needs an explicit opt-in from you,
          and you can ask us to stop at any time.
        </p>
      </LegalSection>

      <LegalSection title="5. Where it is stored">
        <p>
          Application data lives in a PostgreSQL database we operate, with row-level security that
          scopes every tenant table to one organization. Call recordings go to local disk or S3
          storage in the configured region, depending on the deployment. During the pilot the
          infrastructure is ours; a documented India-region deployment and contractual residency
          terms come with the billing and procurement phase.
        </p>
      </LegalSection>

      <LegalSection title="6. Who else sees it">
        <p>
          Only staff who need the data to operate the product or answer support, under
          confidentiality obligations. Service providers we use are limited to hosting,
          transactional email delivery, and — once billing ships — payment processing. A current
          sub-processor list is available on request and is attached to the{' '}
          <Link href="/legal/dpa" className="link-quiet">
            data processing addendum
          </Link>
          .
        </p>
      </LegalSection>

      <LegalSection title="7. Retention">
        <ul>
          <li>
            Account and session data: while the account is active, then deleted on request or after
            account closure, subject to audit records kept for the organization’s lifetime.
          </li>
          <li>Website enquiries: two years, so we can answer a follow-up six months later.</li>
          <li>
            Lead, call, email and recording data: governed by your organization’s retention
            settings, which are configurable per data type and audited when changed.
          </li>
          <li>
            Backups: retained on a rolling schedule; restoring stale data from a backup is treated
            as a new processing event and re-applies deletion.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="8. Your rights">
        <p>
          You can request access, correction, erasure, or a copy of the data we hold about you, and
          you can object to a processing purpose. For organizations, the same rights belong to the
          people your team records data about; your workspace is the tool you use to honour them.
          Under the Digital Personal Data Protection Act, 2023 you may also nominate an individual
          to exercise rights on your behalf, and we maintain a grievance contact — the address at
          the top of this page — who responds within the statutory window.
        </p>
        <p>
          We may decline a request that would reveal another organization’s data or break an audit
          record, and we will say which part we could not do and why.
        </p>
      </LegalSection>

      <LegalSection title="9. Security">
        <p>
          Password hashing, session handling, tenant isolation, CSRF protection, throttling and
          audit logging are described on the{' '}
          <Link href="/security" className="link-quiet">
            security page
          </Link>
          , including the controls that are planned but not yet enforced. No system is impenetrable;
          if a breach affects your data we will notify you without undue delay and tell you what we
          know, what we do not know yet, and what we are doing.
        </p>
      </LegalSection>

      <LegalSection title="10. Children and sensitive data">
        <p>
          The product is for business use by adults. It is not directed at children, and we do not
          design features to collect their data. Some floors legitimately record health, financial
          or property information about customers; that is your organization’s lawful-basis problem
          to solve, and our retention and access controls exist to limit the exposure while you do.
        </p>
      </LegalSection>

      <LegalSection title="11. Changes">
        <p>
          If this notice changes in a way that affects how we process your data, we will tell
          account owners before it takes effect rather than quietly editing the page.
        </p>
      </LegalSection>

      <LegalSection title="12. Contact">
        <p>
          Privacy and data requests: <a href={`mailto:${PRIVACY_EMAIL}`}>{PRIVACY_EMAIL}</a>.
          Anything else: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. Or use the{' '}
          <Link href="/contact" className="link-quiet">
            contact form
          </Link>
          .
        </p>
      </LegalSection>
    </LegalShell>
  );
}
