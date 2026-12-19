import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, onAuthStateChanged, signInAnonymously, type User } from "firebase/auth";
import { connectDatabaseEmulator, getDatabase } from "firebase/database";

const env = import.meta.env;

// The web config is public by design; access is controlled by database.rules.json.
// Override any value with VITE_FIREBASE_* variables (see .env.example).
const config = {
  apiKey: env.VITE_FIREBASE_API_KEY ?? "AIzaSyDTcd2gX30ZsTd-qfDXqhkcFdMa16QcE3A",
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN ?? "safe-house-app.firebaseapp.com",
  databaseURL: env.VITE_FIREBASE_DATABASE_URL ?? "https://safe-house-app-default-rtdb.firebaseio.com",
  projectId: env.VITE_FIREBASE_PROJECT_ID ?? "safe-house-app",
  appId: env.VITE_FIREBASE_APP_ID ?? "1:867085496092:web:45da51578eec093ca714d9",
};

const useEmulator = env.VITE_USE_EMULATOR === "true";
if (useEmulator) {
  config.databaseURL = `http://127.0.0.1:9000?ns=${config.projectId}`;
}

export const app = initializeApp(config);
export const auth = getAuth(app);
export const db = getDatabase(app);

if (useEmulator) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectDatabaseEmulator(db, "127.0.0.1", 9000);
}

/** Signs in anonymously (once per browser) and resolves with the user. */
export function signIn(): Promise<User> {
  return new Promise((resolve, reject) => {
    const stop = onAuthStateChanged(auth, (user) => {
      if (user) {
        stop();
        resolve(user);
      }
    });
    signInAnonymously(auth).catch(reject);
  });
}
