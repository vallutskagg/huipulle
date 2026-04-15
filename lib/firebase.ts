import { initializeApp, getApp, getApps } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  type Auth,
} from 'firebase/auth';
import { Platform } from 'react-native';

const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? '',
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN ?? '',
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ?? '',
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET ?? '',
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ?? '',
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID ?? '',
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId
);

let firebaseAuth: Auth | null = null;

export function getFirebaseApp() {
  if (!isFirebaseConfigured) {
    console.warn('Firebase config missing. Set EXPO_PUBLIC_FIREBASE_* env vars.');
  }
  if (getApps().length === 0) {
    return initializeApp(firebaseConfig);
  }
  return getApp();
}

export function getFirebaseAuth() {
  if (!isFirebaseConfigured) {
    throw new Error('Firebase auth requires EXPO_PUBLIC_FIREBASE_* env vars.');
  }
  if (firebaseAuth) return firebaseAuth;

  const app = getFirebaseApp();

  if (Platform.OS === 'web') {
    firebaseAuth = getAuth(app);
    return firebaseAuth;
  }

  try {
    // Firebase JS SDK v12 no longer exports getReactNativePersistence from firebase/auth.
    // initializeAuth still ensures an auth instance exists in native environments.
    firebaseAuth = initializeAuth(app);
  } catch {
    // initializeAuth can throw if auth already exists for this app.
    firebaseAuth = getAuth(app);
  }

  return firebaseAuth;
}
