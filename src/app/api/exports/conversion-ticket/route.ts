import { createHash, createHmac, randomUUID } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  isConfiguredAdminUid,
  verifyFirebaseSession,
} from '@/lib/firebase/admin';
import { SESSION_COOKIE } from '@/lib/firebase/session';

export const runtime = 'nodejs';

const ticketRequestSchema = z.object({
  reservationId: z.string().uuid().optional(),
}).strict();
const TICKET_LIFETIME_SECONDS = 120;

function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  return Boolean(origin && origin === new URL(request.url).origin);
}

function signTicket(payload: {
  version: 1;
  subject: string;
  id: string;
  expiresAt: number;
}, secret: string): string {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: 'Invalid request origin.' }, { status: 403 });
  }

  const sessionToken = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!sessionToken) {
    return NextResponse.json(
      { error: 'Sign in with the administrator account to test PDF conversion.' },
      { status: 401 },
    );
  }

  let user;
  try {
    user = await verifyFirebaseSession(sessionToken);
  } catch (error) {
    console.error('Could not verify session for document conversion', error);
    return NextResponse.json(
      { error: 'Could not verify your sign-in session right now.' },
      { status: 503 },
    );
  }
  if (!user?.uid) {
    return NextResponse.json(
      { error: 'Your sign-in session has expired. Sign in again.' },
      { status: 401 },
    );
  }
  if (!isConfiguredAdminUid(user.uid)) {
    return NextResponse.json(
      { error: 'Combined PDF conversion is available only to the administrator during testing.' },
      { status: 403 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: 'Send a valid conversion request.' }, { status: 400 });
  }
  const parsed = ticketRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? 'Invalid conversion request.' },
      { status: 400 },
    );
  }

  const subject = `user:${user.uid}`;
  const converterUrl = process.env.DOCX_CONVERTER_URL?.trim();
  const sharedSecret = process.env.DOCX_CONVERTER_SHARED_SECRET?.trim();
  if (!converterUrl || !sharedSecret || sharedSecret.length < 32) {
    return NextResponse.json(
      { error: 'The combined PDF conversion service is not configured yet.' },
      { status: 503 },
    );
  }

  let conversionUrl: URL;
  try {
    conversionUrl = new URL('/convert', converterUrl);
    if (
      conversionUrl.protocol !== 'https:' &&
      !['localhost', '127.0.0.1'].includes(conversionUrl.hostname)
    ) {
      throw new Error('The converter must use HTTPS.');
    }
  } catch {
    return NextResponse.json(
      { error: 'The combined PDF conversion service is misconfigured.' },
      { status: 503 },
    );
  }

  const token = signTicket({
    version: 1,
    subject: createHash('sha256').update(subject).digest('hex'),
    id: randomUUID(),
    expiresAt: Math.floor(Date.now() / 1000) + TICKET_LIFETIME_SECONDS,
  }, sharedSecret);
  return NextResponse.json(
    { token, converterUrl: conversionUrl.toString() },
    { headers: { 'Cache-Control': 'no-store, private' } },
  );
}
