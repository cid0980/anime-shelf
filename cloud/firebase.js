// Google sign-in and the database. The build bundles this into vendor/cloud.js.
import { initializeApp } from 'firebase/app';
import { initializeAuth, browserLocalPersistence, indexedDBLocalPersistence, browserPopupRedirectResolver, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signOut, connectAuthEmulator } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore/lite';
import config from './config.js';
import { createRemote } from './remote.js';

/** emulators is only set by the automated test: {auth: url, firestore: [host, port]}. */
export function connect(emulators) {
  const app = initializeApp(config);
  // Kept where the spare copy of the list is: the phone has cleared databases, and with them the sign-in.
  const auth = initializeAuth(app, { persistence: [browserLocalPersistence, indexedDBLocalPersistence], popupRedirectResolver: browserPopupRedirectResolver });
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
