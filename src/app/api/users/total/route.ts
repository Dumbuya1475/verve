import { NextResponse } from 'next/server';
import { getFirebaseAdminAuth } from '@/lib/firebase/admin';

export const runtime = 'nodejs';
export const revalidate = 3600;

export async function GET() {
  try {
    const auth = await getFirebaseAdminAuth();
    let pageToken: string | undefined;
    let totalUsers = 0;

    do {
      const page = await auth.listUsers(1000, pageToken);
      totalUsers += page.users.length;
      pageToken = page.pageToken;
    } while (pageToken);

    return NextResponse.json(
      { totalUsers },
      {
        headers: {
          'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=86400',
        },
      },
    );
  } catch (error) {
    console.error('Could not read public registered-user total', error);
    return NextResponse.json(
      { error: 'Could not read the registered-user total right now.' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
