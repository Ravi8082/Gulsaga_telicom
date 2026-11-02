// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

import Link from 'next/link';
import { LegalSection, LegalShell } from '@/components/marketing/legal-shell';
import { CONTACT_EMAIL } from '@/lib/site';

export const metadata = { title: 'Terms of service' };

export default function TermsPage() {
  return (
    <LegalShell eyebrow="Legal" title="Terms of service" updated="30 October 2026">
      <LegalSection title="1. The state of this product">
        <p>
          Vaani CRM is offered as a pilot while it is being built. It currently provides
          authentication, organizations, roles, invitations, onboarding, an audit log, retention
          settings, leads and pipeline, CSV import, the Android call queue and wrap-up, dashboards,
          follow-up email, campaign distribution, QA scorecards and this website. Modules described
          on the features page with a future phase number are commitments of intent, not contracted
          deliverables, and dates may move. If we cancel one, we will say so rather than let it age
          quietly on a roadmap.
        </p>
      </LegalSection>

      <LegalSection title="2. Accounts and seats">
        <ul>
          <li>
            One login per person. Shared credentials make the audit log meaningless, so they are a
            breach of these terms.
          </li>
          <li>
            A seat is a person who can own leads or make calls. Report-only viewers are not counted.
          </li>
          <li>
            You are responsible for keeping your credentials safe and for activity under your
            organization’s accounts.
          </li>
          <li>
            We may suspend an account that is being used to attack the service or to harm other
            tenants.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="3. Your data, our processing">
        <p>
          You own the data your team records. You grant us a limited licence to host, copy and
          process it only to operate the service, keep it secure, and comply with the law. We do not
          train general-purpose models on your customers’ records, and we do not sell the data. The
          mechanics live in the{' '}
          <Link href="/legal/dpa" className="link-quiet">
            data processing addendum
          </Link>
          , which these terms incorporate.
        </p>
      </LegalSection>

      <LegalSection title="4. Lawful calling is your job">
        <p>
          You are responsible for having a lawful basis to contact the numbers in your database:
          consent where consent is required, and respect for Do-Not-Disturb registries,
          trading-hours rules, and sector regulations that apply to you. Features such as working
          hours, quiet periods and manual approval on email campaigns exist to make compliance
          easier to operate — they do not transfer responsibility to us.
        </p>
      </LegalSection>

      <LegalSection title="5. Prohibited use">
        <ul>
          <li>
            Bulk unsolicited calling or messaging, or using the product to launder spam as “leads”.
          </li>
          <li>
            Attempting to read another organization’s data, or probing the API beyond your own
            tenant.
          </li>
          <li>
            Automating access in ways that degrade service for others, including scraping this
            website.
          </li>
          <li>Recording calls where disclosure is required and has not been given.</li>
          <li>
            Reverse engineering the service to build a competing product; asking us about a
            partnership works better.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="6. Trials, plans and payment">
        <p>
          Trials last fourteen days and need no card during the pilot. Published prices exclude GST.
          Self-serve checkout, invoicing and proration arrive with the billing phase; until then a
          plan is provisioned manually under a written agreement, and nothing is charged through
          this website.
        </p>
      </LegalSection>

      <LegalSection title="7. Availability and support">
        <p>
          There is no uptime service level yet. During the pilot we answer mail within one working
          day and treat data loss as the emergency it is. Contractual uptime, response times and a
          named contact are part of the higher plans once they exist.
        </p>
      </LegalSection>

      <LegalSection title="8. AI output">
        <p>
          When AI analysis is enabled, transcripts, summaries and suggestions are machine-generated
          aids; it is disabled until a provider is configured for the deployment. A human remains
          accountable for what is said to a customer, what is scored in QA, and how an incentive is
          paid. Do not treat a model’s draft as a commitment your company has made.
        </p>
      </LegalSection>

      <LegalSection title="9. Ending the agreement">
        <p>
          You may stop at any time. Before you do, export your data; lead CSV export is available
          today, and for a full tenant export ask us and we will give you your records in a
          machine-readable form. On termination we delete tenant data within the window stated in
          the addendum, except what we must keep to meet a legal obligation.
        </p>
      </LegalSection>

      <LegalSection title="10. Liability">
        <p>
          The service is provided “as is” during the pilot. To the extent the law allows, our total
          liability is limited to the fees you paid in the twelve months before the claim, or to the
          amount a signed agreement states. Neither of us excludes liability that cannot be
          excluded, including for death or personal injury caused by negligence and for fraud.
        </p>
      </LegalSection>

      <LegalSection title="11. Indemnity">
        <p>
          You are responsible for claims arising from your team’s use of the product and from the
          lawfulness of your outreach. We are responsible for claims that the service itself, as we
          built it, infringes someone’s intellectual property.
        </p>
      </LegalSection>

      <LegalSection title="12. Changes to these terms">
        <p>
          We will give paying organizations thirty days’ notice before a material change. Continuing
          to use the product after that date accepts the new terms; if you disagree, the exit is
          termination plus a data export, not silence.
        </p>
      </LegalSection>

      <LegalSection title="13. Law and venue">
        <p>
          These terms are governed by the laws of India. The parties will first attempt resolution
          through a written discussion between nominated representatives; failing that, the courts
          at the principal place of business of the defendant have jurisdiction.
        </p>
      </LegalSection>

      <LegalSection title="14. Contact">
        <p>
          Questions about these terms: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.
        </p>
      </LegalSection>
    </LegalShell>
  );
}
