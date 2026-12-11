import { getDatabase, ref, increment } from '@react-native-firebase/database';

// Single modular-database construction point for all firebase*Db files.
// Attaches the legacy instance .ref(path) convenience over the modular
// standalone ref(db, path); reference once/on/off/set/update/push/remove/
// child/transaction come from the modular DatabaseReference itself.
export const firebaseIncrement = increment;

// Structural shape of the object returned by createFirebaseDb, covering
// only the RTDB reference methods the firebase*Db callers actually use
// (once/set/update/push/child/remove/transaction/on/off, plus the pushed
// ref's key). This is the one home for that shape; callers import it
// instead of declaring a local copy each.
export interface FirebaseDbSnapshot {
  val(): unknown;
  exists(): boolean;
}

export interface FirebaseDbRef {
  once(eventType: 'value'): Promise<FirebaseDbSnapshot>;
  set(value: unknown): Promise<void>;
  update(value: unknown): Promise<void>;
  push(): FirebaseDbPushedRef;
  child(path: string): FirebaseDbRef;
  remove(): Promise<void>;
  transaction(update: (current: unknown) => unknown): Promise<unknown>;
  on(eventType: 'value', callback: (snapshot: FirebaseDbSnapshot) => void): unknown;
  off(eventType: 'value'): void;
}

export interface FirebaseDbPushedRef extends FirebaseDbRef {
  key: string | null;
}

export interface FirebaseDbInstance {
  ref(path: string): FirebaseDbRef;
}

export function createFirebaseDb(url: string): FirebaseDbInstance {
  const db = getDatabase(undefined, url);
  // NOTE: never attach .ref onto db itself — modular ref(db, path)
  // delegates to db.ref(path) internally, so attaching recurses forever.
  // Return a wrapper exposing only the legacy .ref(path) convenience;
  // once/on/off/set/update/push/remove/child/transaction live on the
  // modular DatabaseReference itself.
  // The SDK's exported DatabaseReference type does not declare the legacy
  // once/on/off/set/update/push/remove/child/transaction methods, even
  // though the runtime reference implements them; adapt once, here at the
  // seam, to the structural FirebaseDbRef the callers are typed against.
  return { ref: (path: string) => ref(db, path) as unknown as FirebaseDbRef };
}
