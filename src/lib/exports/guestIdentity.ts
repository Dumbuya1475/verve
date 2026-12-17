import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getFirebaseAdminSigningKey } from '@/lib/firebase/admin';

const GUEST_COOKIE = 'verve-guest-export';
const GUEST_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export type GuestCookieIdentity = {
  id: string;
  value: string;
};

function signGuestId(id: string, signingKey: string): string {
  return createHmac('sha256', signingKey).update(id).digest('base64url');
}

export async function getGuestIdentity(
  createIfMissing: boolean,
): Promise<GuestCookieIdentity | null> {
  const signingKey = getFirebaseAdminSigningKey();
  const cookieStore = await cookies();
  const value = cookieStore.get(GUEST_COOKIE)?.value;
  const [id, signature] = value?.split('.') ?? [];
  if (id && signature && /^[0-9a-f-]{36}$/i.test(id)) {
    const expected = signGuestId(id, signingKey);
    const receivedBytes = Buffer.from(signature);
    const expectedBytes = Buffer.from(expected);
    if (
      receivedBytes.length === expectedBytes.length &&
      timingSafeEqual(receivedBytes, expectedBytes)
    ) {
      return { id, value: `${id}.${expected}` };
    }
  }

  if (!createIfMissing) return null;
  const newId = randomUUID();
  return { id: newId, value: `${newId}.${signGuestId(newId, signingKey)}` };
}

export function withGuestCookie(
  response: NextResponse,
  identity: GuestCookieIdentity | null,
): NextResponse {
  if (identity) {
    response.cookies.set(GUEST_COOKIE, identity.value, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/api/exports',
      maxAge: GUEST_COOKIE_MAX_AGE,
    });
  }
  return response;
}
