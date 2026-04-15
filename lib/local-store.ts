import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Checkin, DateRange, Goal } from '@/lib/goal-model';
import { canCheckinGoalOnDate } from '@/lib/goal-math';

type LocalState = {
  goals: Goal[];
  checkins: Checkin[];
};

const LOCAL_STATE_STORAGE_KEY_PREFIX = 'goal_tracker_local_state_v1';
const storeByUser = new Map<string, LocalState>();
const loadPromiseByUser = new Map<string, Promise<LocalState>>();
const mutationQueueByUser = new Map<string, Promise<void>>();

function localStateStorageKey(userId: string) {
  return `${LOCAL_STATE_STORAGE_KEY_PREFIX}:${userId}`;
}

function emptyState(): LocalState {
  return { goals: [], checkins: [] };
}

function cloneGoal(goal: Goal): Goal {
  return { ...goal };
}

function cloneCheckin(checkin: Checkin): Checkin {
  return { ...checkin };
}

function normalizeState(raw: unknown): LocalState {
  if (!raw || typeof raw !== 'object') return emptyState();
  const payload = raw as Partial<LocalState>;
  const goals = Array.isArray(payload.goals) ? payload.goals.filter(isObject).map(cloneGoal) : [];
  const checkins = Array.isArray(payload.checkins)
    ? payload.checkins.filter(isObject).map(cloneCheckin)
    : [];
  return { goals, checkins };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

async function loadState(userId: string): Promise<LocalState> {
  const cached = storeByUser.get(userId);
  if (cached) return cached;

  const loading = loadPromiseByUser.get(userId);
  if (loading) return loading;

  const promise = (async () => {
    try {
      const raw = await AsyncStorage.getItem(localStateStorageKey(userId));
      if (!raw) {
        const next = emptyState();
        storeByUser.set(userId, next);
        return next;
      }
      const parsed = JSON.parse(raw) as unknown;
      const normalized = normalizeState(parsed);
      storeByUser.set(userId, normalized);
      return normalized;
    } catch (error) {
      console.warn('Failed to load local goals/checkins from storage.', error);
      const next = emptyState();
      storeByUser.set(userId, next);
      return next;
    } finally {
      loadPromiseByUser.delete(userId);
    }
  })();

  loadPromiseByUser.set(userId, promise);
  return promise;
}

async function persistState(userId: string, state: LocalState) {
  try {
    await AsyncStorage.setItem(localStateStorageKey(userId), JSON.stringify(state));
  } catch (error) {
    console.warn('Failed to persist local goals/checkins.', error);
  }
}

function queueMutation<T>(userId: string, mutation: () => Promise<T>): Promise<T> {
  const previous = mutationQueueByUser.get(userId) ?? Promise.resolve();
  const run = previous.then(mutation, mutation);
  mutationQueueByUser.set(userId, run.then(() => undefined, () => undefined));
  return run;
}

export async function listLocalGoals(userId: string): Promise<Goal[]> {
  const state = await loadState(userId);
  return state.goals.map(cloneGoal);
}

export async function listLocalCheckins(userId: string, range?: DateRange): Promise<Checkin[]> {
  const state = await loadState(userId);
  const filtered = range
    ? state.checkins.filter((item) => item.date >= range.start && item.date <= range.end)
    : state.checkins;
  return filtered.slice().sort((a, b) => a.date.localeCompare(b.date)).map(cloneCheckin);
}

export async function addLocalGoal(userId: string, goal: Omit<Goal, 'id'>): Promise<Goal> {
  return queueMutation(userId, async () => {
    const state = await loadState(userId);
    const created: Goal = {
      id: `local_goal_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      ...goal,
      status: goal.status ?? 'active',
    };
    state.goals = [created, ...state.goals];
    await persistState(userId, state);
    return cloneGoal(created);
  });
}

export async function updateLocalGoal(
  userId: string,
  goalId: string,
  patch: Partial<Omit<Goal, 'id'>>
): Promise<void> {
  await queueMutation(userId, async () => {
    const state = await loadState(userId);
    state.goals = state.goals.map((item) => (item.id === goalId ? { ...item, ...patch } : item));
    await persistState(userId, state);
  });
}

export async function deleteLocalGoal(userId: string, goalId: string): Promise<void> {
  await queueMutation(userId, async () => {
    const state = await loadState(userId);
    state.goals = state.goals.filter((item) => item.id !== goalId);
    state.checkins = state.checkins.filter((item) => item.goalId !== goalId);
    await persistState(userId, state);
  });
}

export async function upsertLocalCheckin(
  userId: string,
  goalId: string,
  date: string,
  status: Checkin['status']
): Promise<void> {
  await queueMutation(userId, async () => {
    const state = await loadState(userId);
    const goal = state.goals.find((item) => item.id === goalId);
    if (!goal) return;
    if (!canCheckinGoalOnDate(goal, date)) return;

    const id = `${goalId}_${date}`;
    const existing = state.checkins.find((item) => item.id === id);
    if (existing) {
      state.checkins = state.checkins.map((item) => (item.id === id ? { ...item, status } : item));
      await persistState(userId, state);
      return;
    }
    state.checkins = [...state.checkins, { id, goalId, date, status }];
    await persistState(userId, state);
  });
}
