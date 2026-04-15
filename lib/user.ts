import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { onAuthStateChanged, signInAnonymously, type Unsubscribe } from 'firebase/auth';

import { getFirebaseAuth, isFirebaseConfigured } from '@/lib/firebase';

const LOCAL_USER_ID = 'local-user';
const USER_NAME_STORAGE_KEY_PREFIX = 'goal_tracker_user_name_v2';

export type UserSession = {
  userId: string;
  isReady: boolean;
  isAuthenticated: boolean;
  source: 'firebase' | 'local';
};

let currentSession: UserSession = {
  userId: LOCAL_USER_ID,
  isReady: !isFirebaseConfigured,
  isAuthenticated: false,
  source: isFirebaseConfigured ? 'firebase' : 'local',
};

let authStateUnsubscribe: Unsubscribe | null = null;
let initializePromise: Promise<void> | null = null;

const listeners = new Set<() => void>();

function emitSessionChange() {
  listeners.forEach((listener) => listener());
}

function setCurrentSession(next: UserSession) {
  if (
    currentSession.userId === next.userId &&
    currentSession.isReady === next.isReady &&
    currentSession.isAuthenticated === next.isAuthenticated &&
    currentSession.source === next.source
  ) {
    return;
  }
  currentSession = next;
  emitSessionChange();
}

function ensureAuthStateListener() {
  if (!isFirebaseConfigured || authStateUnsubscribe) return;

  const auth = getFirebaseAuth();
  authStateUnsubscribe = onAuthStateChanged(auth, (user) => {
    if (user) {
      setCurrentSession({
        userId: user.uid,
        isReady: true,
        isAuthenticated: true,
        source: 'firebase',
      });
      return;
    }

    setCurrentSession({
      userId: LOCAL_USER_ID,
      isReady: true,
      isAuthenticated: false,
      source: 'firebase',
    });
  });
}

function getUserSessionSnapshot() {
  return currentSession;
}

export function subscribeUserSession(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useUserSession() {
  return useSyncExternalStore(
    subscribeUserSession,
    getUserSessionSnapshot,
    getUserSessionSnapshot
  );
}

export function getUserId() {
  return currentSession.userId;
}

export async function initializeUserSession() {
  if (!isFirebaseConfigured) {
    setCurrentSession({
      userId: LOCAL_USER_ID,
      isReady: true,
      isAuthenticated: false,
      source: 'local',
    });
    return;
  }

  ensureAuthStateListener();
  if (initializePromise) return initializePromise;

  initializePromise = (async () => {
    const auth = getFirebaseAuth();
    if (auth.currentUser) {
      setCurrentSession({
        userId: auth.currentUser.uid,
        isReady: true,
        isAuthenticated: true,
        source: 'firebase',
      });
      return;
    }

    try {
      const credentials = await signInAnonymously(auth);
      setCurrentSession({
        userId: credentials.user.uid,
        isReady: true,
        isAuthenticated: true,
        source: 'firebase',
      });
    } catch (error) {
      console.warn('Failed to initialize Firebase auth session, falling back to local user.', error);
      setCurrentSession({
        userId: LOCAL_USER_ID,
        isReady: true,
        isAuthenticated: false,
        source: 'local',
      });
    }
  })().finally(() => {
    initializePromise = null;
  });

  return initializePromise;
}

function userNameStorageKey(userId: string) {
  return `${USER_NAME_STORAGE_KEY_PREFIX}:${userId}`;
}

export async function getStoredUserName(userId: string = getUserId()) {
  try {
    const value = await AsyncStorage.getItem(userNameStorageKey(userId));
    const trimmed = value?.trim() ?? '';
    return trimmed.length > 0 ? trimmed : null;
  } catch (error) {
    console.warn('Failed to load user name from storage.', error);
    return null;
  }
}

export async function setStoredUserName(name: string, userId: string = getUserId()) {
  const value = name.trim();
  if (!value) {
    await AsyncStorage.removeItem(userNameStorageKey(userId));
    return;
  }
  await AsyncStorage.setItem(userNameStorageKey(userId), value);
}
