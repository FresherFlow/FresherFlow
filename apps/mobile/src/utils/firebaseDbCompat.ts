import { getDatabase, ref, increment } from '@react-native-firebase/database';

// Single modular-database construction point for all firebase*Db files.
// Attaches the legacy instance .ref(path) convenience over the modular
// standalone ref(db, path); reference once/on/off/set/update/push/remove/
// child/transaction come from the modular DatabaseReference itself.
export const firebaseIncrement = increment;

export function createFirebaseDb(url: string): any {
  const db = getDatabase(undefined, url);
  // NOTE: never attach .ref onto db itself — modular ref(db, path)
  // delegates to db.ref(path) internally, so attaching recurses forever.
  // Return a wrapper exposing only the legacy .ref(path) convenience;
  // once/on/off/set/update/push/remove/child/transaction live on the
  // modular DatabaseReference itself.
  return { ref: (path: string) => ref(db, path) };
}
