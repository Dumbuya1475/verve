import type { Metadata } from 'next';
import Link from 'next/link';
import { Icon } from '@/components/Icon';

export const metadata: Metadata = {
  title: 'Terms of service',
  description: 'Terms for using Verve, including accounts, exported files, and optional email updates.',
  alternates: {
    canonical: '/terms',
  },
};

export default function TermsPage() {
  return (
    <main className="mx-auto w-full max-w-3xl px-5 py-10 sm:px-8 sm:py-16">
      <Link
        href="/"
        className="mb-8 inline-flex items-center gap-2 rounded-control text-sm font-medium text-secondary hover:text-foreground focus-ring"
      >
        <Icon name="arrow_back" className="text-[18px]" />
        Back to Verve
      </Link>
      <p className="text-sm font-semibold uppercase tracking-wide text-primary">Terms</p>
      <h1 className="mt-2 text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
        Verve terms of service
      </h1>
      <p className="mt-3 text-sm text-secondary">Last updated: December 25, 2026</p>

      <div className="mt-8 space-y-8 text-base leading-relaxed text-secondary">
        <section>
          <h2 className="text-xl font-semibold text-foreground">Using Verve</h2>
          <p className="mt-2">
            Verve is an academic workspace built to help university students prepare assignment
            cover pages, edit documents, and export files for submission. By accessing Verve or
            creating an account, you agree to these terms and our{' '}
            <Link className="font-medium text-primary hover:underline" href="/privacy">
              privacy policy
            </Link>
            .
          </p>
        </section>

        <section>
          <h2 className="text-xl font-semibold text-foreground">Accounts and responsibility</h2>
          <p className="mt-2">
            You may make one guest export without signing in. Creating an account lets you sync
            drafts across devices and track your exports. Keep your sign-in details secure and
            make sure the information you enter on your account and cover pages is accurate.
          </p>
        </section>

        <section>
          <h2 className="text-xl font-semibold text-foreground">Your content</h2>
          <p className="mt-2">
            You keep ownership of your assignments, cover-page details, and uploaded documents.
            Verve only processes your content to display previews, sync drafts to your account,
            and produce the exports you request.
          </p>
        </section>

        <section>
          <h2 className="text-xl font-semibold text-foreground">Acceptable use</h2>
          <p className="mt-2">
            Please use Verve responsibly. Do not attempt to disrupt the service, bypass export
            limits or security controls, upload unlawful or malicious files, or use Verve in a
            way that harms other students or the platform.
          </p>
        </section>

        <section>
          <h2 className="text-xl font-semibold text-foreground">Optional email updates</h2>
          <p className="mt-2">
            Product announcements and seasonal greetings are optional. During sign-up you can
            choose whether to receive these emails, and you can opt out at any time by sending a
            note through the{' '}
            <Link className="font-medium text-primary hover:underline" href="/feedback">
              feedback page
            </Link>{' '}
            or replying to an email you receive from us. Account-related emails (such as password
            resets) are still sent when you request them.
          </p>
        </section>

        <section>
          <h2 className="text-xl font-semibold text-foreground">Availability and disclaimers</h2>
          <p className="mt-2">
            Verve is provided &ldquo;as is&rdquo; without warranties of uninterrupted availability
            or error-free formatting. Always review your exported PDF or Word file—including names,
            course details, student IDs, and layout—before submitting it to your lecturer or
            university.
          </p>
        </section>

        <section>
          <h2 className="text-xl font-semibold text-foreground">Updates and contact</h2>
          <p className="mt-2">
            These terms may be updated as Verve grows. The latest version will always be published
            at this page. If you have questions about these terms, reach out via the{' '}
            <Link className="font-medium text-primary hover:underline" href="/feedback">
              feedback page
            </Link>
            .
          </p>
        </section>
      </div>
    </main>
  );
}
