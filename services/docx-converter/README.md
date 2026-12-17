# Verve DOCX conversion worker

This service converts an unchanged Word document to PDF and prepends the
generated Verve cover PDF. The browser uploads both files directly to this
worker; the Next.js API only issues short-lived, single-use signed tickets.
Uploads are stored in a per-request temporary directory and removed when the
request finishes.

## Requirements

- Node.js 22
- Docker for the containerized LibreOffice and Poppler runtime
- An HTTPS URL reachable by the Verve browser app

## Local checks

```powershell
npm ci
npm test
```

Build and run the complete container:

```powershell
docker build -t verve-docx-converter .
docker run --rm -p 8080:8080 `
  -e DOCX_CONVERTER_SHARED_SECRET="<same-long-random-secret-as-the-app>" `
  -e VERVE_ALLOWED_ORIGINS="http://localhost:3000" `
  verve-docx-converter
```

The health endpoint is `http://localhost:8080/healthz`. It does not accept or
return document content.

## Deployment

Deploy this directory as a container to a provider controlled by Verve. For
example, the Firebase project can also host this service on Google Cloud Run;
Firebase Auth and Firestore stay unchanged, and Vercel continues to host the
web app. Use HTTPS, store
`DOCX_CONVERTER_SHARED_SECRET` in the provider's secret manager, set
`VERVE_ALLOWED_ORIGINS` to the exact production origin(s), and configure:

- One maximum instance while the worker keeps ticket replay and rate-limit
  state in memory.
- One request at a time until conversion load has been measured.
- A request timeout that allows large DOCX files to convert.
- A non-root container user and no persistent volume for uploaded documents.
- No outbound network access from the conversion container; conversion does
  not need to fetch remote resources.
- A memory limit suitable for LibreOffice processing untrusted documents.

For the current production site, set
`VERVE_ALLOWED_ORIGINS=https://getverve.vercel.app`. Add a preview origin only
if you intend to use combined PDF exports from that preview deployment.

The endpoint must be publicly reachable by browsers because uploads are sent
directly from the browser. CORS is restricted to the configured origins, and
the signed ticket is required for conversion; CORS is not an authorization
mechanism.

Set these server-only variables in the Next.js deployment:

- `DOCX_CONVERTER_URL`: the worker's HTTPS base URL, without a trailing slash.
- `DOCX_CONVERTER_SHARED_SECRET`: the exact same secret configured on the
  worker.

During initial testing, the app issues conversion tickets only to the account
whose Firebase UID matches the server-side `ADMIN_UID`. This is enforced by
the app API as well as the UI; the worker never receives uploads from
unauthorized app users.

After deployment, set both variables in Vercel's **Production** environment
and redeploy the app. Until they are configured, combined PDF export reports
that conversion is unavailable and does not upload the DOCX.

The secret should be generated randomly (at least 32 bytes), stored in the
hosting platform's secret manager, and never prefixed with `NEXT_PUBLIC_`.
Restart/redeploy both services after rotating it. Do not configure production
with a wildcard origin.

## Limits and privacy

The worker accepts one DOCX (up to 25 MB) and one cover PDF (up to 8 MB), with
a 32 MB combined request limit. Tickets expire after two minutes, are
single-use per running instance, and are rate-limited per subject. Conversion
uses LibreOffice and `pdfunite`; each request gets an isolated temporary
directory that is removed on success or error. Do not enable request-body
logging or mount persistent storage for the temporary directory.

Temporary conversion is not a guarantee of identical Microsoft Word
pagination on every system. Verify the deployed worker using representative
documents and fonts before relying on its output.
