// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import Link from 'next/link';
import { LegalSection, LegalShell } from '@/components/marketing/legal-shell';
import { CONTACT_EMAIL, PRIVACY_EMAIL } from '@/lib/site';

export const metadata = { title: 'Data processing addendum' };

export default function DpaPage() {
  return (
    <LegalShell eyebrow="Legal" title="Data processing addendum" updated="30 October 2026">
      <LegalSection title="1. Parties and roles">
        <p>
          This addendum is between the organization using Vaani CRM (the “customer”, acting as
          controller of the personal data its team records) and Vaani CRM (the “processor”). For
          account, session and website-enquiry data about individuals who deal with us directly, we
          act as controller and the customer is not involved.
        </p>
      </LegalSection>

      <LegalSection title="2. Subject matter, nature and purpose">
        <p>
          Processing exists to operate a call-led sales CRM: storing leads and their contact
          details, assigning owners, scheduling follow-ups, sending transactional notifications,
          recording call outcomes, sending follow-up email, and storing call recordings uploaded
          with consent. Transcripts are processed only when the deployment has an AI provider
          configured. The nature of the processing is hosting, storage, retrieval, display to
          authorized role-holders, controlled export, and deletion at the end of a retention window.
        </p>
      </LegalSection>

      <LegalSection title="3. Categories of data subjects and data">
        <ul>
          <li>
            Employees and agents of the customer: name, work email, role, activity on the platform.
          </li>
          <li>
            Prospects and customers contacted by the customer: name, phone number, email, address or
            locality, source, enquiry content, call outcomes, notes, follow-up commitments.
          </li>
          <li>
            Potentially special-category data depending on the customer’s sector: health, financial
            or property details. The customer decides the lawful basis for recording it.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="4. Duration and return or deletion">
        <p>
          Processing lasts for the term of the agreement. On termination we delete tenant data
          within thirty days, except backup copies, which fall out of the rolling backup schedule,
          and audit records we must retain to keep the integrity of the log. A machine-readable
          export is provided to the customer before deletion.
        </p>
      </LegalSection>

      <LegalSection title="5. Sub-processing">
        <p>
          We use a small, named set of sub-processors: cloud hosting for the database and
          application, a transactional email delivery provider, and — from the billing phase — a
          payment processor. The current list is attached to any signed agreement and available by
          writing to <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. Adding a sub-processor
          that touches customer personal data requires thirty days’ prior notice, and the customer
          may object on reasonable data-protection grounds.
        </p>
      </LegalSection>

      <LegalSection title="6. Technical and organizational measures">
        <ul>
          <li>
            Tenant isolation enforced by PostgreSQL row-level security, with a distinct database
            identity for tenant versus account data and no application role holding bypass
            privileges.
          </li>
          <li>
            argon2id password hashing; rotating refresh tokens held only as SHA-256 hashes; httpOnly
            session cookies; double-submit CSRF token plus origin checks.
          </li>
          <li>
            Role-based authorization evaluated server-side on every request, and an audit log of
            privileged actions with actor, target and request id.
          </li>
          <li>
            Structured logging that hashes client IPs and omits request bodies and phone numbers.
          </li>
          <li>
            Per-organization retention windows for recordings, transcripts and messages; scheduled
            deletion jobs run against all three, and an expired transcript removes its derived
            summary with it.
          </li>
          <li>
            Least-privilege staff access, secrets kept outside the repository, and a dependency
            licence and vulnerability gate in the build pipeline.
          </li>
          <li>
            Backup and restore procedures with tested recovery; encryption at rest and in transit as
            provided by the deployment infrastructure.
          </li>
        </ul>
        <p>
          Measures marked as planned on the{' '}
          <Link href="/security" className="link-quiet">
            security page
          </Link>{' '}
          are not yet in force. A customer whose regulator needs them today should say so before
          signing; that requirement decides our build order.
        </p>
      </LegalSection>

      <LegalSection title="7. Assistance and instructions">
        <p>
          We help the customer answer access, correction, deletion and objection requests by
          exposing the underlying records and the settings that control them. We process customer
          data only on documented instructions — the configuration of the product counts as such an
          instruction — and we tell the customer if we believe an instruction breaks the law.
        </p>
      </LegalSection>

      <LegalSection title="8. Personal data breaches">
        <p>
          We notify the affected organization without undue delay after becoming aware, and provide
          at least: the nature of the incident, the categories and approximate volume of records
          affected, likely consequences, and the containment and remediation taken or proposed.
          Where facts are still unknown we say so and follow up rather than wait for a complete
          picture.
        </p>
      </LegalSection>

      <LegalSection title="9. Audits">
        <p>
          Customers may audit compliance by questionnaire, by a written report we provide, or — for
          regulated industries on a paid plan — by an on-site or remote review with reasonable
          notice and confidentiality terms. We will not disclose the customer’s audit findings to
          another customer.
        </p>
      </LegalSection>

      <LegalSection title="10. Transfers and residency">
        <p>
          During the pilot, processing happens on infrastructure we operate. Contractual commitments
          to a specific Indian region, along with any transfer safeguards needed for the customer’s
          use case, are procurement items scheduled with the billing and enterprise phase. If your
          policy forbids that gap, raise it now and we will tell you honestly whether we can sign
          today.
        </p>
      </LegalSection>

      <LegalSection title="11. India-specific notes">
        <p>
          Under the Digital Personal Data Protection Act, 2023, the customer is the Data Fiduciary
          for the personal data it records through Vaani CRM and we act as its Data Processor. We
          support the customer’s obligations through consent-record fields on imported leads,
          retention and deletion controls, an auditable access trail, and a grievance contact route.
          The customer is responsible for the notice and consent it obtains from data principals.
        </p>
      </LegalSection>

      <LegalSection title="12. Contact">
        <p>
          Data-protection queries and requests:{' '}
          <a href={`mailto:${PRIVACY_EMAIL}`}>{PRIVACY_EMAIL}</a>. Contractual copies of this
          addendum: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </LegalSection>
    </LegalShell>
  );
}
