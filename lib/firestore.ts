import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getFirestore,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';

import type { Checkin, DateRange, Goal } from '@/lib/goal-model';
import { getFirebaseApp } from '@/lib/firebase';
import { canCheckinGoalOnDate } from '@/lib/goal-math';

function goalsCollection(userId: string) {
  return collection(getFirestore(getFirebaseApp()), 'users', userId, 'goals');
}

function checkinsCollection(userId: string) {
  return collection(getFirestore(getFirebaseApp()), 'users', userId, 'checkins');
}

export function listenGoals(userId: string, onChange: (goals: Goal[]) => void) {
  const goalsQuery = query(goalsCollection(userId), orderBy('createdAt', 'desc'));
  return onSnapshot(goalsQuery, (snapshot) => {
    const data = snapshot.docs.map((docSnap) => ({
      id: docSnap.id,
      ...(docSnap.data() as Omit<Goal, 'id'>),
    }));
    onChange(data);
  });
}

export function listenCheckins(
  userId: string,
  range: DateRange,
  onChange: (checkins: Checkin[]) => void
) {
  const checkinsQuery = query(
    checkinsCollection(userId),
    where('date', '>=', range.start),
    where('date', '<=', range.end),
    orderBy('date', 'asc')
  );
  return onSnapshot(checkinsQuery, (snapshot) => {
    const data = snapshot.docs.map((docSnap) => ({
      id: docSnap.id,
      ...(docSnap.data() as Omit<Checkin, 'id'>),
    }));
    onChange(data);
  });
}

export async function addGoal(userId: string, goal: Omit<Goal, 'id'>) {
  const payload = {
    ...goal,
    status: goal.status ?? 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  await addDoc(goalsCollection(userId), payload);
}

export async function updateGoal(
  userId: string,
  goalId: string,
  patch: Partial<Omit<Goal, 'id'>>
) {
  const ref = doc(goalsCollection(userId), goalId);
  await setDoc(
    ref,
    {
      ...patch,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function deleteGoal(userId: string, goalId: string) {
  const db = getFirestore(getFirebaseApp());
  const goalRef = doc(goalsCollection(userId), goalId);
  const checkinsQuery = query(checkinsCollection(userId), where('goalId', '==', goalId));
  const checkinsSnapshot = await getDocs(checkinsQuery);

  const batch = writeBatch(db);
  batch.delete(goalRef);
  checkinsSnapshot.docs.forEach((checkinDoc) => {
    batch.delete(checkinDoc.ref);
  });

  await batch.commit();
}

export async function upsertCheckin(
  userId: string,
  goalId: string,
  date: string,
  status: Checkin['status']
) {
  const goalRef = doc(goalsCollection(userId), goalId);
  const goalSnapshot = await getDoc(goalRef);
  if (!goalSnapshot.exists()) return;

  const goal = {
    id: goalSnapshot.id,
    ...(goalSnapshot.data() as Omit<Goal, 'id'>),
  } as Goal;

  if (!canCheckinGoalOnDate(goal, date)) return;

  const id = `${goalId}_${date}`;
  const ref = doc(checkinsCollection(userId), id);
  await setDoc(
    ref,
    {
      goalId,
      date,
      status,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

function isISODate(value: string | undefined) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

export function goalStatus(goal: Goal): 'active' | 'archived' | 'completed' {
  return goal.status ?? 'active';
}

export function automatedGoalStatus(goal: Goal, todayISO: string): 'active' | 'archived' | 'completed' {
  const currentStatus = goalStatus(goal);
  if (currentStatus !== 'active') return currentStatus;

  if (goal.type === 'deadline') {
    const deadline = goal.deadline;
    if (
      goal.deadlineMode === 'countdown' &&
      typeof deadline === 'string' &&
      isISODate(deadline) &&
      deadline <= todayISO
    ) {
      return 'completed';
    }

    const target = goal.targetValue ?? 0;
    const current = goal.currentValue ?? 0;
    if (target > 0 && current >= target) {
      return 'completed';
    }
  }

  const activeTo = goal.activeTo;
  if (typeof activeTo === 'string' && isISODate(activeTo) && activeTo < todayISO) {
    return 'archived';
  }

  return currentStatus;
}

export async function syncGoalStatuses(userId: string, goals: Goal[], todayISO: string) {
  const patches = goals
    .map((goal) => ({
      id: goal.id,
      nextStatus: automatedGoalStatus(goal, todayISO),
      currentStatus: goalStatus(goal),
    }))
    .filter((item) => item.nextStatus !== item.currentStatus);

  if (patches.length === 0) return 0;

  const db = getFirestore(getFirebaseApp());
  const batch = writeBatch(db);

  patches.forEach((patch) => {
    const ref = doc(goalsCollection(userId), patch.id);
    batch.set(
      ref,
      {
        status: patch.nextStatus,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  });

  await batch.commit();
  return patches.length;
}
