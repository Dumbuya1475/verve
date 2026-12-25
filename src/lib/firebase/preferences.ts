'use client';

import { doc, setDoc } from 'firebase/firestore';
import { getFirebaseFirestore } from './firestore';

export const CURRENT_TERMS_VERSION = '2026-12-25';

export type SaveUserPreferencesInput = {
  emailUpdatesOptIn: boolean;
  termsAcceptedVersion?: string;
};

export async function saveUserPreferences(
  userId: string,
  input: SaveUserPreferencesInput,
): Promise<void> {
  const db = getFirebaseFirestore();
  if (!db) return;

  const now = Date.now();
  await setDoc(doc(db, 'userPreferences', userId), {
    emailUpdatesOptIn: input.emailUpdatesOptIn,
    termsAcceptedVersion: input.termsAcceptedVersion ?? CURRENT_TERMS_VERSION,
    termsAcceptedAt: now,
    updatedAt: now,
  });
}
