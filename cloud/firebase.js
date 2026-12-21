// Google sign-in and the database. The build bundles this into vendor/cloud.js.
import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore/lite';
import config from './config.js';
import { createRemote } from './remote.js';

/** emulators is only set by the automated test: {auth: url, firestore: [host, port]}. */
export function connect(emulators) {
  const app = initializeApp(config);
  const auth = getAuth(app);
  const db = getFirestore(app);
  if (emulators) {
    connectAuthEmulator(auth, emulators.auth, { disableWarnings: true });
    connectFirestoreEmulator(db, ...emulators.firestore);
  }
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return {
    onUser: fn => onAuthStateChanged(auth, u => fn(u ? { uid: u.uid, email: u.email } : null)),
    signIn: () => signInWithPopup(auth, provider),
    signOut: () => signOut(auth),
    remote: uid => createRemote(db, uid),
  };
}
