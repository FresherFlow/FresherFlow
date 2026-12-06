import type { FirebaseAuthTypes } from '@/config/firebase';
import { getFirebaseDatabaseUrl } from '@/config/firebase';

export interface FirebaseOnboardingRecord {
  username?: string | null;
  fullName?: string | null;
  skipUsernameSetup?: boolean;
  profileCompleted?: boolean;
  updatedAt?: number;
}

let databaseInstance: any;

function getDb() {
  if (databaseInstance !== undefined) return databaseInstance;
  try {
    const { getDatabase, ref: databaseRef, get: databaseGet, onValue: databaseOnValue } = require('@react-native-firebase/database');
    databaseInstance = getDatabase(undefined, getFirebaseDatabaseUrl());
    databaseInstance.ref = (path: string) => {
        const r = databaseRef(databaseInstance, path);
        r.once = () => databaseGet(r);
        let unsubscribe: (() => void) | null = null;
        r.on = (_event: string, callback: any) => { unsubscribe = databaseOnValue(r, callback); return callback; };
        r.off = () => { if (unsubscribe) { unsubscribe(); unsubscribe = null; } };
        return r;
    };
  } catch (error) {
    console.warn('[firebaseOnboardingDb] Firebase Database unavailable:', error);
    databaseInstance = null;
  }
  return databaseInstance;
}

function onboardingRef(userId: string) {
  return getDb()?.ref(`/users/${userId}/onboarding`);
}

export async function readFirebaseOnboardingRecord(
  firebaseUser: FirebaseAuthTypes.User | null | undefined
): Promise<FirebaseOnboardingRecord | null> {
  if (!firebaseUser || firebaseUser.isAnonymous) return null;

  try {
    const snapshotPromise = onboardingRef(firebaseUser.uid)?.once('value');
    if (!snapshotPromise) return null;

    const timeoutPromise = new Promise<{ val: () => FirebaseOnboardingRecord | null }>((_, reject) => {
      setTimeout(() => reject(new Error('RTDB timeout')), 5000);
    });

    const snapshot = await Promise.race([snapshotPromise, timeoutPromise]);
    return snapshot?.val() || null;
  } catch (error) {
    console.warn('[firebaseOnboardingDb] Failed to read onboarding record:', error);
    return null;
  }
}

export async function writeFirebaseOnboardingRecord(
  firebaseUser: FirebaseAuthTypes.User | null | undefined,
  payload: FirebaseOnboardingRecord
): Promise<void> {
  if (!firebaseUser || firebaseUser.isAnonymous) return;

  try {
    const ref = onboardingRef(firebaseUser.uid);
    if (!ref) return;

    // Read existing record to check if already counted
    const snapshot = await ref.once('value');
    const existing = snapshot?.val();
    const isNewUser = !existing || !existing.counted;

    const writePromise = ref.update({
      ...payload,
      counted: true,
      updatedAt: Date.now(),
    });

    // Fire-and-forget global counter increment entirely inside Firebase
    if (isNewUser) {
      try {
        const { getDatabase, ref: databaseRef, increment } = require('@react-native-firebase/database');
        const db = getDatabase(undefined, getFirebaseDatabaseUrl());
        void databaseRef(db, '/stats/global/downloads').set(increment(1));
      } catch (fbErr) {
        console.warn('[firebaseOnboardingDb] Failed to increment global counter:', fbErr);
      }
    }

    // Silent timeout for onboarding write — don't block the caller
    const timeoutPromise = new Promise<void>((_, reject) =>
      setTimeout(() => reject(new Error('RTDB write timeout')), 5000)
    );

    await Promise.race([writePromise, timeoutPromise]);
  } catch (error) {
    console.warn('[firebaseOnboardingDb] Failed to write onboarding record:', error);
  }
}
