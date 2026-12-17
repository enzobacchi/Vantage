import type { Metadata } from "next"
import Link from "next/link"

export const metadata: Metadata = {
  title: "Privacy Policy - Vantage",
  description: "Vantage Privacy Policy",
}

export default function PrivacyPage() {
  return (
    <div className="min-h-svh bg-background">
      <div className="mx-auto max-w-3xl px-6 py-16">
        <Link
          href="/dashboard"
          className="mb-8 inline-flex items-center text-sm text-muted-foreground hover:text-foreground"
        >
          &larr; Back to Dashboard
        </Link>

        <h1 className="mb-2 text-3xl font-bold tracking-tight text-foreground">
          Privacy Policy
        </h1>
        <p className="mb-10 text-sm text-muted-foreground">
          Last updated: December 16, 2026
        </p>

        <div className="prose prose-zinc dark:prose-invert max-w-none space-y-8 text-foreground/90">
          <section>
            <h2 className="text-xl font-semibold text-foreground">1. Introduction</h2>
            <p>
              Vantage is a product of Bacchio Labs, LLC (&quot;we,&quot; &quot;us,&quot; or &quot;our&quot;). We are committed to protecting your privacy. This Privacy Policy explains how we collect, use, disclose, and safeguard your information when you use the Vantage platform (&quot;the Service&quot;).
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground">2. Information We Collect</h2>

            <h3 className="mt-4 text-lg font-medium text-foreground">2a. Account Information</h3>
            <p>
              When you create an account, we collect your name, email address, and password, plus a phone number if you choose to give one. If you join an organization, we also store your membership role and association.
            </p>

            <h3 className="mt-4 text-lg font-medium text-foreground">2b. Donor Data (Your Data)</h3>
            <p>
              You and your organization upload and manage donor information within the Service, including names, contact details, addresses, donation history, notes, interactions, and tags. This data belongs to your organization &mdash; we process it solely to provide the Service.
            </p>

            <h3 className="mt-4 text-lg font-medium text-foreground">2c. Usage Data</h3>
            <p>
              We automatically collect usage information such as pages visited, features used, browser type, device information, and IP address. This data is used to improve the Service and diagnose issues.
            </p>

            <h3 className="mt-4 text-lg font-medium text-foreground">2d. Integration Data</h3>
            <p>
              When you connect third-party services (e.g., QuickBooks), we store OAuth tokens and sync metadata necessary to maintain the integration. We do not store your third-party passwords.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground">3. How We Use Your Information</h2>
            <p>We use the information we collect to:</p>
            <ul className="ml-4 list-disc space-y-1">
              <li>Provide, maintain, and improve the Service</li>
              <li>Authenticate users and manage organization access</li>
              <li>Sync data with connected third-party services</li>
              <li>Generate AI-powered donor insights and chat responses</li>
              <li>Send transactional emails (e.g., year-end giving statements) on your behalf</li>
              <li>Provide customer support</li>
              <li>Detect and prevent fraud, abuse, or security incidents</li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground">4. AI Processing and PII Safeguards</h2>
            <p>
              The Service uses AI providers (OpenAI and Anthropic) to generate donor insights, power the chat assistant, and transcribe voice entries. When donor data is sent to an AI provider:
            </p>
            <ul className="ml-4 list-disc space-y-1">
              <li>Donor names, email addresses, phone numbers, and street addresses are replaced with anonymous placeholders; in the chat assistant, custom field values and campaign, fund, and category names are replaced as well</li>
              <li>City and state may be retained so the assistant can answer geographic questions, and gift amounts and dates are retained for analysis</li>
              <li>AI providers do not have direct access to your database; they receive only the redacted fields needed for each request</li>
              <li>AI-generated responses are un-redacted on our servers before being displayed to you</li>
              <li>Voice recordings you choose to submit are sent to OpenAI for transcription, since audio cannot be redacted before it is transcribed; the resulting text has known donor names, emails, and phone numbers replaced before any further AI processing</li>
            </ul>
            <p>
              AI providers process data according to their own privacy policies. We do not permit AI providers to use your data for training their models.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground">5. Data Sharing and Disclosure</h2>
            <p>We do not sell your personal information or donor data. We may share information with:</p>
            <ul className="ml-4 list-disc space-y-1">
              <li>
                <strong>Service providers</strong> &mdash; Third-party services that help us operate the platform (hosting, email delivery, analytics, AI processing). These providers are bound by contractual obligations to protect your data.
              </li>
              <li>
                <strong>Connected integrations</strong> &mdash; When you explicitly authorize a third-party integration (e.g., QuickBooks), data flows as necessary to maintain the sync.
              </li>
              <li>
                <strong>Legal requirements</strong> &mdash; We may disclose information if required by law, regulation, legal process, or governmental request.
              </li>
            </ul>
            <h3 className="mt-4 text-lg font-medium text-foreground">5a. Sub-processors</h3>
            <p>We currently use the following service providers to operate the Service:</p>
            <ul className="ml-4 list-disc space-y-1">
              <li>
                <strong>Supabase</strong> &mdash; Database hosting and authentication (account, organization, and donor data)
              </li>
              <li>
                <strong>Vercel</strong> &mdash; Application hosting and basic usage analytics
              </li>
              <li>
                <strong>OpenAI and Anthropic</strong> &mdash; AI donor insights, the chat assistant, and voice transcription (see Section 4 for what is redacted)
              </li>
              <li>
                <strong>Stripe</strong> &mdash; Subscription billing and payment processing (billing contact details; card details are entered on Stripe and never stored by Vantage)
              </li>
              <li>
                <strong>Resend</strong> &mdash; Email delivery, such as year-end giving statements, team invitations and emails your organization sends to a group of its donors (recipient email addresses, first names and message content)
              </li>
              <li>
                <strong>Mapbox</strong> &mdash; Maps and address geocoding (donor mailing addresses are sent to Mapbox to place donors on the map and plan visit routes)
              </li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground">6. Data Storage and Security</h2>
            <p>
              Your data is stored in Supabase-managed PostgreSQL databases with encryption at rest and in transit. We use industry-standard security measures including:
            </p>
            <ul className="ml-4 list-disc space-y-1">
              <li>TLS/HTTPS encryption for all data in transit</li>
              <li>Row-level security policies at the database level</li>
              <li>Organization-scoped data isolation &mdash; each organization can only access its own data</li>
              <li>Secure OAuth 2.0 token storage for third-party integrations</li>
              <li>Security headers (HSTS, X-Frame-Options, CSP) on all responses</li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground">7. Data Retention</h2>
            <p>
              We retain your data for as long as your account is active or as needed to provide the Service. If you delete your organization, all associated data (donors, donations, interactions, reports, and settings) is permanently deleted within 30 days.
            </p>
            <p>
              Usage and analytics data may be retained in anonymized form for up to 24 months for product improvement purposes.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground">8. Your Rights</h2>
            <p>Depending on your jurisdiction, you may have the right to:</p>
            <ul className="ml-4 list-disc space-y-1">
              <li><strong>Access</strong> &mdash; Request a copy of your personal data and donor data</li>
              <li><strong>Export</strong> &mdash; Download your organization&apos;s data in CSV format via the Settings page</li>
              <li><strong>Correction</strong> &mdash; Update inaccurate personal information</li>
              <li><strong>Deletion</strong> &mdash; Request deletion of your account and associated data</li>
              <li><strong>Portability</strong> &mdash; Receive your data in a structured, machine-readable format</li>
              <li><strong>Objection</strong> &mdash; Object to certain processing activities</li>
            </ul>
            <p>
              To exercise any of these rights, contact us at{" "}
              <a href="mailto:privacy@vantagedonorai.com" className="text-foreground underline hover:opacity-80">
                privacy@vantagedonorai.com
              </a>
              .
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground">9. Cookies</h2>
            <p>
              The Service uses essential cookies for authentication and session management. We use Vercel Analytics for basic usage metrics, which does not use cookies for tracking. We do not use advertising cookies or third-party tracking scripts.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground">10. Children&apos;s Privacy</h2>
            <p>
              The Service is not directed to individuals under 18 years of age. We do not knowingly collect personal information from children. If we become aware that we have collected data from a child, we will delete it promptly.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground">11. Changes to This Policy</h2>
            <p>
              We may update this Privacy Policy from time to time. We will notify you of material changes by email or through the Service at least 30 days before they take effect. The &quot;Last updated&quot; date at the top of this page indicates when the policy was last revised.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-foreground">12. Contact Us</h2>
            <p>
              If you have questions or concerns about this Privacy Policy or our data practices, please contact us at:
            </p>
            <p>
              Bacchio Labs, LLC
              <br />
              <a href="mailto:privacy@vantagedonorai.com" className="text-foreground underline hover:opacity-80">
                privacy@vantagedonorai.com
              </a>
            </p>
          </section>
        </div>

        <div className="mt-16 border-t border-border pt-6">
          <p className="text-xs text-muted-foreground">
            &copy; {new Date().getFullYear()} Bacchio Labs, LLC. All rights reserved. &middot;{" "}
            <Link href="/terms" className="underline hover:text-foreground">
              Terms of Service
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
