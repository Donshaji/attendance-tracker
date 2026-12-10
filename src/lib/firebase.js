/**
 * Optional Firebase connection.
 *
 * The app works without Firebase. This module only initialises the SDK when all
 * required VITE_FIREBASE_* variables are present, and loads Firebase lazily so it
 * never weighs down the initial bundle.
 *
 * Setup:
 *   1. Copy `.env.example` to `.env.local`
 *   2. Paste the config from Firebase console -> Project settings -> Your apps
 *   3. Restart `npm run dev`
 *
 * Usage:
 *   import { isFirebaseConfigured, getFirebase, testFirebaseConnection } from './lib/firebase'
 *
 *   if (isFirebaseConfigured) {
 *     const { auth, db, storage } = await getFirebase()
 *   }
 */

const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

const useEmulators = import.meta.env.VITE_FIREBASE_USE_EMULATORS === 'true';

const REQUIRED_KEYS = ['apiKey', 'projectId', 'appId'];

/** True when the minimum Firebase config is present. */
export const isFirebaseConfigured = REQUIRED_KEYS.every(
  (key) => typeof config[key] === 'string' && config[key].trim() !== '',
);

/** @type {Promise<{ app: any, auth: any, db: any, storage: any }> | null} */
let firebasePromise = null;

/**
 * Initialise (once) and return the Firebase services.
 * @returns {Promise<{ app: any, auth: any, db: any, storage: any }>}
 * @throws {Error} when Firebase is not configured or the SDK fails to load.
 */
export function getFirebase() {
  if (!isFirebaseConfigured) {
    return Promise.reject(
      new Error(
        'Firebase is not configured. Add VITE_FIREBASE_API_KEY, VITE_FIREBASE_PROJECT_ID ' +
          'and VITE_FIREBASE_APP_ID to .env.local, then restart the dev server.',
      ),
    );
  }

  if (!firebasePromise) {
    firebasePromise = (async () => {
      const [{ initializeApp, getApps, getApp }, { getAuth, connectAuthEmulator }, { getFirestore, connectFirestoreEmulator }, { getStorage, connectStorageEmulator }] =
        await Promise.all([
          import('firebase/app'),
          import('firebase/auth'),
          import('firebase/firestore'),
          import('firebase/storage'),
        ]);

      const app = getApps().length > 0 ? getApp() : initializeApp(config);
      const auth = getAuth(app);
      const db = getFirestore(app);
      const storage = getStorage(app);

      if (useEmulators) {
        const host = import.meta.env.VITE_FIREBASE_EMULATOR_HOST || '127.0.0.1';
        connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
        connectFirestoreEmulator(db, host, 8080);
        connectStorageEmulator(storage, host, 9199);
      }

      return { app, auth, db, storage };
    })().catch((error) => {
      // Allow a later retry instead of caching a rejected promise forever.
      firebasePromise = null;
      throw error;
    });
  }

  return firebasePromise;
}

/**
 * Round-trip check used by setup/diagnostic screens.
 * Any answer from Firestore (even `permission-denied`) proves the project is
 * reachable; network and configuration errors are reported as failures.
 *
 * @returns {Promise<{ ok: true, projectId: string, reachable: boolean, message: string }>}
 */
export async function testFirebaseConnection() {
  const { db } = await getFirebase();
  const { doc, getDoc } = await import('firebase/firestore');

  try {
    await getDoc(doc(db, 'health', 'ping'));
    return {
      ok: true,
      projectId: config.projectId,
      reachable: true,
      message: 'Connected to Firestore.',
    };
  } catch (error) {
    const code = /** @type {{ code?: string }} */ (error)?.code ?? '';
    if (code === 'permission-denied' || code === 'unauthenticated') {
      return {
        ok: true,
        projectId: config.projectId,
        reachable: true,
        message: `Project is reachable; the read was blocked by Firestore rules (${code}).`,
      };
    }
    return {
      ok: false,
      projectId: config.projectId,
      reachable: false,
      message: /** @type {Error} */ (error)?.message ?? 'Unknown Firebase error.',
    };
  }
}

/** Non-secret summary suitable for a diagnostics panel or log line. */
export function getFirebaseInfo() {
  return {
    configured: isFirebaseConfigured,
    projectId: config.projectId || null,
    authDomain: config.authDomain || null,
    useEmulators,
    missingKeys: REQUIRED_KEYS.filter((key) => !config[key]),
  };
}
