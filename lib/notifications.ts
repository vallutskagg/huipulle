import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { AndroidImportance } from 'expo-notifications/build/NotificationChannelManager.types';
import { getPermissionsAsync, requestPermissionsAsync } from 'expo-notifications/build/NotificationPermissions';
import {
  IosAuthorizationStatus,
  type NotificationPermissionsStatus,
} from 'expo-notifications/build/NotificationPermissions.types';
import { setNotificationHandler } from 'expo-notifications/build/NotificationsHandler';
import {
  SchedulableTriggerInputTypes,
  type NotificationResponse,
  type NotificationTriggerInput,
  type SchedulableNotificationTriggerInput,
} from 'expo-notifications/build/Notifications.types';
import {
  addNotificationResponseReceivedListener,
  clearLastNotificationResponse,
  getLastNotificationResponse,
} from 'expo-notifications/build/NotificationsEmitter';
import cancelAllScheduledNotificationsAsync from 'expo-notifications/build/cancelAllScheduledNotificationsAsync';
import cancelScheduledNotificationAsync from 'expo-notifications/build/cancelScheduledNotificationAsync';
import scheduleNotificationAsync from 'expo-notifications/build/scheduleNotificationAsync';
import setNotificationCategoryAsync from 'expo-notifications/build/setNotificationCategoryAsync';
import setNotificationChannelAsync from 'expo-notifications/build/setNotificationChannelAsync';
import { Platform } from 'react-native';

import { isFirebaseConfigured } from '@/lib/firebase';
import { upsertCheckin } from '@/lib/firestore';
import type { Checkin, Goal } from '@/lib/goal-model';
import { upsertLocalCheckin } from '@/lib/local-store';
import { getDailyMotivationQuote } from '@/lib/motivation-quotes';
import {
  buildReminderPlan,
  createReminderGroupKey,
  createReminderSignature,
  type ReminderPlan,
} from '@/lib/reminder-planner';
import {
  buildPushSummaryText,
  computeGoalPerformance,
  getMonthRange,
  getWeekRange,
  getYearRange,
} from '@/lib/reports';

const REMINDER_CHANNEL_ID = 'goal-reminders';
const GOAL_REMINDER_CATEGORY_ID = 'goal-reminder-actions';
const GOAL_REMINDER_DONE_ACTION_ID = 'goal_reminder_mark_done';
const GOAL_REMINDER_SKIP_ACTION_ID = 'goal_reminder_mark_missed';
const REGISTRY_KEY_PREFIX = 'goal_tracker_reminder_registry_v1';
const SUMMARY_REGISTRY_KEY_PREFIX = 'goal_tracker_summary_registry_v1';
const COUNTDOWN_REGISTRY_KEY_PREFIX = 'goal_tracker_countdown_registry_v1';
const DEADLINE_REGISTRY_KEY_PREFIX = 'goal_tracker_deadline_registry_v1';
const NOTIFICATION_MIGRATION_KEY = 'goal_tracker_notification_migration_version';
const NOTIFICATION_MIGRATION_VERSION = '2';
const MOTIVATION_EMOJIS = [
  '\u{1F525}', // fire
  '\u{1F4AA}', // flexed biceps
  '\u{1F680}', // rocket
  '\u{1F3AF}', // direct hit
  '\u{2728}', // sparkles
  '\u{1F31F}', // glowing star
  '\u{1F3C6}', // trophy
  '\u{1F4C8}', // chart increasing
  '\u{1F331}', // seedling
  '\u{2705}', // check mark button
] as const;

type ReminderRegistryEntry = {
  notificationId: string;
  signature: string;
  goalIds?: string[];
};

type ReminderRegistry = Record<string, ReminderRegistryEntry>;

type SummaryRegistry = {
  weekly?: ReminderRegistryEntry;
  monthly?: ReminderRegistryEntry;
  yearly?: ReminderRegistryEntry;
};

type CountdownRegistry = ReminderRegistry;
type DeadlineRegistry = ReminderRegistry;

let setupPromise: Promise<void> | null = null;
let expoGoCleanupPromise: Promise<void> | null = null;
const notificationSyncLocks = new Map<string, Promise<void>>();
const processedQuickActionResponseKeys = new Set<string>();

export async function initializeNotifications(): Promise<boolean> {
  if (Platform.OS === 'web') return false;

  if (isExpoGoExecutionEnvironment()) {
    await cleanupForExpoGoSession();
    return false;
  }

  if (!setupPromise) {
    setupPromise = setupNotificationsInternal();
  }
  await setupPromise;

  const permission = await getPermissionsAsync();
  if (isPermissionGranted(permission)) return true;

  const requested = await requestPermissionsAsync();
  return isPermissionGranted(requested);
}

export function registerQuickCheckinNotificationResponses(currentUserId: string) {
  if (Platform.OS === 'web' || isExpoGoExecutionEnvironment()) {
    return () => {};
  }

  const handleResponse = async (response: NotificationResponse) => {
    const actionId = response.actionIdentifier;
    if (
      actionId !== GOAL_REMINDER_DONE_ACTION_ID &&
      actionId !== GOAL_REMINDER_SKIP_ACTION_ID
    ) {
      return;
    }

    const rawResponseDate = response.notification.date;
    const responseDate =
      rawResponseDate == null
        ? ''
        : typeof rawResponseDate === 'string'
          ? rawResponseDate
          : new Date(rawResponseDate).toISOString();
    const responseKey = `${response.notification.request.identifier}:${actionId}:${responseDate}`;
    if (processedQuickActionResponseKeys.has(responseKey)) return;
    processedQuickActionResponseKeys.add(responseKey);
    if (processedQuickActionResponseKeys.size > 256) {
      const oldestKey = processedQuickActionResponseKeys.values().next().value;
      if (oldestKey) {
        processedQuickActionResponseKeys.delete(oldestKey);
      }
    }

    const data = response.notification.request.content.data as Record<string, unknown> | undefined;
    if (!data || data.type !== 'goal_reminder') return;

    const rawGoalIds = data.goalIds;
    const goalIds =
      Array.isArray(rawGoalIds)
        ? rawGoalIds.filter((value): value is string => typeof value === 'string' && value.length > 0)
        : [];
    if (goalIds.length === 0) return;

    const targetUserId =
      typeof data.userId === 'string' && data.userId.trim().length > 0
        ? data.userId.trim()
        : currentUserId;
    const todayISO = toISODate(new Date());
    const status: Checkin['status'] =
      actionId === GOAL_REMINDER_DONE_ACTION_ID ? 'done' : 'missed';

    try {
      if (isFirebaseConfigured) {
        await Promise.all(
          goalIds.map((goalId) => upsertCheckin(targetUserId, goalId, todayISO, status))
        );
      } else {
        await Promise.all(
          goalIds.map((goalId) => upsertLocalCheckin(targetUserId, goalId, todayISO, status))
        );
      }
      clearLastNotificationResponse();
    } catch (error) {
      console.warn('Failed to process quick check-in notification action.', error);
    }
  };

  const lastResponse = getLastNotificationResponse();
  if (lastResponse) {
    void handleResponse(lastResponse);
  }

  const subscription = addNotificationResponseReceivedListener((response) => {
    void handleResponse(response);
  });

  return () => {
    subscription.remove();
  };
}

export async function syncGoalReminderNotifications(userId: string, goals: Goal[]) {
  if (Platform.OS === 'web') return;
  const releaseLock = await acquireNotificationSyncLock(`reminder:${userId}`);
  try {
    const notificationsEnabled = await initializeNotifications();
    const todayISO = toISODate(new Date());
    const registry = await loadRegistry(userId);
    const nextRegistry: ReminderRegistry = {};
    const groupedReminders = new Map<string, { plan: ReminderPlan; goals: Goal[] }>();

    for (const goal of goals) {
      const plan = buildReminderPlan(goal);
      if (!plan || !notificationsEnabled) continue;

      const groupKey = createReminderGroupKey(plan);
      const existingGroup = groupedReminders.get(groupKey);
      if (existingGroup) {
        existingGroup.goals.push(goal);
        continue;
      }

      groupedReminders.set(groupKey, { plan, goals: [goal] });
    }

    for (const [groupKey, group] of groupedReminders.entries()) {
      const existing = registry[groupKey];
      const content = buildGroupedReminderContent(group.goals, group.plan, userId, todayISO);
      const signature = [
        createReminderSignature(group.plan, group.goals),
        content.title,
        content.body,
      ].join('|');
      const goalIds = group.goals.map((goal) => goal.id);

      if (existing && existing.signature === signature) {
        nextRegistry[groupKey] = existing;
        continue;
      }

      if (existing) {
        await cancelScheduledNotification(existing.notificationId);
      }

      const scheduledId = await scheduleGoalReminder(userId, group.goals, group.plan, content);
      if (!scheduledId) continue;

      nextRegistry[groupKey] = {
        notificationId: scheduledId,
        signature,
        goalIds,
      };
    }

    for (const [registryKey, entry] of Object.entries(registry)) {
      if (nextRegistry[registryKey]) continue;
      await cancelScheduledNotification(entry.notificationId);
    }

    await persistRegistry(userId, nextRegistry);
  } finally {
    releaseLock();
  }
}

export async function cancelGoalReminderNotification(userId: string, goalId: string) {
  if (Platform.OS === 'web') return;
  const releaseLock = await acquireNotificationSyncLock(`reminder:${userId}`);
  try {
    const registry = await loadRegistry(userId);
    let changed = false;

    for (const [registryKey, entry] of Object.entries(registry)) {
      const entryGoalIds = entry.goalIds ?? (registryKey === goalId ? [goalId] : []);
      if (!entryGoalIds.includes(goalId)) continue;
      await cancelScheduledNotification(entry.notificationId);
      delete registry[registryKey];
      changed = true;
    }

    if (changed) {
      await persistRegistry(userId, registry);
    }
  } finally {
    releaseLock();
  }
}

export async function syncCountdownCompletionNotifications(userId: string, goals: Goal[]) {
  if (Platform.OS === 'web') return;
  const releaseLock = await acquireNotificationSyncLock(`countdown:${userId}`);
  try {
    const notificationsEnabled = await initializeNotifications();
    const registry = await loadCountdownRegistry(userId);
    const nextRegistry: CountdownRegistry = {};
    const countdownGoalIds = new Set<string>();

    for (const goal of goals) {
      if (!isCountdownGoal(goal)) continue;
      countdownGoalIds.add(goal.id);

      const existing = registry[goal.id];
      const plan = buildCountdownCompletionPlan(goal);

      if (!plan || !notificationsEnabled) {
        if (existing) {
          await cancelScheduledNotification(existing.notificationId);
        }
        continue;
      }

      if (existing && existing.signature === plan.signature) {
        nextRegistry[goal.id] = existing;
        continue;
      }

      if (existing) {
        await cancelScheduledNotification(existing.notificationId);
      }

      const scheduledId = await scheduleCountdownCompletionNotification(goal, plan.trigger);
      if (!scheduledId) continue;

      nextRegistry[goal.id] = {
        notificationId: scheduledId,
        signature: plan.signature,
      };
    }

    for (const [goalId, entry] of Object.entries(registry)) {
      if (countdownGoalIds.has(goalId)) continue;
      await cancelScheduledNotification(entry.notificationId);
    }

    await persistCountdownRegistry(userId, nextRegistry);
  } finally {
    releaseLock();
  }
}

export async function cancelCountdownCompletionNotification(userId: string, goalId: string) {
  if (Platform.OS === 'web') return;
  const releaseLock = await acquireNotificationSyncLock(`countdown:${userId}`);
  try {
    const registry = await loadCountdownRegistry(userId);
    const entry = registry[goalId];
    if (!entry) return;

    await cancelScheduledNotification(entry.notificationId);
    delete registry[goalId];
    await persistCountdownRegistry(userId, registry);
  } finally {
    releaseLock();
  }
}

export async function syncDeadlineNotifications(userId: string, goals: Goal[]) {
  if (Platform.OS === 'web') return;
  const releaseLock = await acquireNotificationSyncLock(`deadline:${userId}`);
  try {
    const notificationsEnabled = await initializeNotifications();
    const registry = await loadDeadlineRegistry(userId);
    const nextRegistry: DeadlineRegistry = {};
    const now = new Date();

    for (const goal of goals) {
      if (!isDeadlineProgressGoal(goal)) continue;
      const plans = notificationsEnabled ? buildDeadlineNotificationPlans(goal, now) : [];

      for (const plan of plans) {
        const existing = registry[plan.registryKey];
        if (existing && existing.signature === plan.signature) {
          nextRegistry[plan.registryKey] = existing;
          continue;
        }

        if (existing) {
          await cancelScheduledNotification(existing.notificationId);
        }

        const scheduledId = await scheduleDeadlineNotification(plan);
        if (!scheduledId) continue;

        nextRegistry[plan.registryKey] = {
          notificationId: scheduledId,
          signature: plan.signature,
          goalIds: [goal.id],
        };
      }
    }

    for (const [registryKey, entry] of Object.entries(registry)) {
      if (nextRegistry[registryKey]) continue;
      await cancelScheduledNotification(entry.notificationId);
    }

    await persistDeadlineRegistry(userId, nextRegistry);
  } finally {
    releaseLock();
  }
}

export async function cancelDeadlineNotifications(userId: string, goalId: string) {
  if (Platform.OS === 'web') return;
  const releaseLock = await acquireNotificationSyncLock(`deadline:${userId}`);
  try {
    const registry = await loadDeadlineRegistry(userId);
    let changed = false;

    for (const [registryKey, entry] of Object.entries(registry)) {
      const fallbackGoalId = registryKey.split('|')[0];
      const entryGoalIds = entry.goalIds ?? (fallbackGoalId ? [fallbackGoalId] : []);
      if (!entryGoalIds.includes(goalId)) continue;

      await cancelScheduledNotification(entry.notificationId);
      delete registry[registryKey];
      changed = true;
    }

    if (changed) {
      await persistDeadlineRegistry(userId, registry);
    }
  } finally {
    releaseLock();
  }
}

export async function syncSummaryNotifications(
  userId: string,
  goals: Goal[],
  checkins: Checkin[],
  todayISO: string
) {
  if (Platform.OS === 'web') return;
  const releaseLock = await acquireNotificationSyncLock(`summary:${userId}`);
  try {
    const notificationsEnabled = await initializeNotifications();
    const registry = await loadSummaryRegistry(userId);

    if (!notificationsEnabled) {
      await cancelSummaryRegistryEntries(registry);
      await persistSummaryRegistry(userId, {});
      return;
    }

    const reportNotificationsEnabled = hasAnyReminderEnabled(goals);
    if (!reportNotificationsEnabled) {
      await cancelSummaryRegistryEntries(registry);
      await persistSummaryRegistry(userId, {});
      return;
    }

    const weekRange = getWeekRange(todayISO);
    const monthRange = getMonthRange(todayISO);
    const yearRange = getYearRange(todayISO);

    const weeklyPerformance = computeGoalPerformance(goals, checkins, weekRange);
    const monthlyPerformance = computeGoalPerformance(goals, checkins, monthRange);
    const yearlyPerformance = computeGoalPerformance(goals, checkins, yearRange);
    const weeklyWorst = weeklyPerformance[weeklyPerformance.length - 1];
    const monthlyWorst = monthlyPerformance[monthlyPerformance.length - 1];
    const yearlyWorst = yearlyPerformance[yearlyPerformance.length - 1];
    const weeklyAveragePercent =
      weeklyPerformance.length > 0
        ? Math.round(
            weeklyPerformance.reduce((sum, item) => sum + item.percent, 0) / weeklyPerformance.length
          )
        : null;
    const monthlyAveragePercent =
      monthlyPerformance.length > 0
        ? Math.round(
            monthlyPerformance.reduce((sum, item) => sum + item.percent, 0) /
              monthlyPerformance.length
          )
        : null;
    const yearlyAveragePercent =
      yearlyPerformance.length > 0
        ? Math.round(
            yearlyPerformance.reduce((sum, item) => sum + item.percent, 0) / yearlyPerformance.length
          )
        : null;

    const weeklySummary = buildPushSummaryText('week', weeklyWorst, weeklyAveragePercent);
    const monthlySummary = buildPushSummaryText('month', monthlyWorst, monthlyAveragePercent);
    const yearlySummary = buildPushSummaryText('year', yearlyWorst, yearlyAveragePercent);

    const channelConfig = Platform.OS === 'android' ? { channelId: REMINDER_CHANNEL_ID } : {};
    const weeklyEntry = await syncSummaryEntry(
      registry.weekly,
      weeklySummary.signature,
      weeklySummary.title,
      weeklySummary.body,
      {
        type: SchedulableTriggerInputTypes.WEEKLY,
        weekday: 2,
        hour: 20,
        minute: 0,
        ...channelConfig,
      },
      'weekly'
    );

    const monthlyEntry = await syncSummaryEntry(
      registry.monthly,
      monthlySummary.signature,
      monthlySummary.title,
      monthlySummary.body,
      {
        type: SchedulableTriggerInputTypes.MONTHLY,
        day: 1,
        hour: 20,
        minute: 0,
        ...channelConfig,
      },
      'monthly'
    );

    const yearlyEntry = await syncSummaryEntry(
      registry.yearly,
      yearlySummary.signature,
      yearlySummary.title,
      yearlySummary.body,
      {
        type: SchedulableTriggerInputTypes.YEARLY,
        month: 0,
        day: 1,
        hour: 20,
        minute: 0,
        ...channelConfig,
      },
      'yearly'
    );

    const nextRegistry: SummaryRegistry = {};
    if (weeklyEntry) nextRegistry.weekly = weeklyEntry;
    if (monthlyEntry) nextRegistry.monthly = monthlyEntry;
    if (yearlyEntry) nextRegistry.yearly = yearlyEntry;

    await persistSummaryRegistry(userId, nextRegistry);
  } finally {
    releaseLock();
  }
}

async function setupNotificationsInternal(): Promise<void> {
  await runNotificationMigrationOnce();

  await setNotificationCategoryAsync(
    GOAL_REMINDER_CATEGORY_ID,
    [
      {
        identifier: GOAL_REMINDER_DONE_ACTION_ID,
        buttonTitle: 'Tehty',
        options: {
          opensAppToForeground: true,
        },
      },
      {
        identifier: GOAL_REMINDER_SKIP_ACTION_ID,
        buttonTitle: 'Ohita',
        options: {
          opensAppToForeground: true,
        },
      },
    ],
    {
      showTitle: true,
    }
  );

  // Avoid importing the top-level expo-notifications entry in Expo Go (SDK 53+ Android warning).
  setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });

  if (Platform.OS === 'android') {
    await setNotificationChannelAsync(REMINDER_CHANNEL_ID, {
      name: 'Goal reminders',
      importance: AndroidImportance.DEFAULT,
      vibrationPattern: [0, 200, 120, 200],
      lightColor: '#82BEEB',
    });
  }
}

function isExpoGoExecutionEnvironment() {
  const appOwnership =
    (Constants as unknown as { appOwnership?: string }).appOwnership?.toLowerCase() ?? null;
  return (
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient ||
    appOwnership === 'expo'
  );
}

async function cleanupForExpoGoSession() {
  if (!expoGoCleanupPromise) {
    expoGoCleanupPromise = (async () => {
      try {
        await cancelAllScheduledNotificationsAsync();
        await clearAllNotificationRegistries();
      } catch (error) {
        console.warn('Failed to clean notification state in Expo Go.', error);
      }
    })();
  }
  await expoGoCleanupPromise;
}

async function runNotificationMigrationOnce() {
  try {
    const migratedVersion = await AsyncStorage.getItem(NOTIFICATION_MIGRATION_KEY);
    if (migratedVersion === NOTIFICATION_MIGRATION_VERSION) return;

    await cancelAllScheduledNotificationsAsync();
    await clearAllNotificationRegistries();
    await AsyncStorage.setItem(NOTIFICATION_MIGRATION_KEY, NOTIFICATION_MIGRATION_VERSION);
  } catch (error) {
    console.warn('Failed to run notification migration.', error);
  }
}

async function clearAllNotificationRegistries() {
  const keys = await AsyncStorage.getAllKeys();
  const registryKeys = keys.filter((key) =>
    key.startsWith(`${REGISTRY_KEY_PREFIX}:`) ||
    key.startsWith(`${SUMMARY_REGISTRY_KEY_PREFIX}:`) ||
    key.startsWith(`${COUNTDOWN_REGISTRY_KEY_PREFIX}:`) ||
    key.startsWith(`${DEADLINE_REGISTRY_KEY_PREFIX}:`)
  );

  if (registryKeys.length > 0) {
    await AsyncStorage.multiRemove(registryKeys);
  }
}

async function acquireNotificationSyncLock(lockKey: string) {
  while (notificationSyncLocks.has(lockKey)) {
    const existingLock = notificationSyncLocks.get(lockKey);
    if (!existingLock) break;
    try {
      await existingLock;
    } catch {
      // Ignore lock failures; the next loop acquires a fresh lock.
    }
  }

  let resolveLock: (() => void) | undefined;
  const currentLock = new Promise<void>((resolve) => {
    resolveLock = resolve;
  });
  notificationSyncLocks.set(lockKey, currentLock);

  return () => {
    if (notificationSyncLocks.get(lockKey) === currentLock) {
      notificationSyncLocks.delete(lockKey);
    }
    resolveLock?.();
  };
}

function isPermissionGranted(permission: NotificationPermissionsStatus) {
  if (permission.granted) return true;
  return permission.ios?.status === IosAuthorizationStatus.PROVISIONAL;
}

function hasAnyReminderEnabled(goals: Goal[]) {
  return goals.some((goal) => buildReminderPlan(goal) != null);
}

function isCountdownGoal(goal: Goal) {
  return goal.type === 'deadline' && goal.deadlineMode === 'countdown';
}

function isDeadlineProgressGoal(goal: Goal) {
  return goal.type === 'deadline' && goal.deadlineMode !== 'countdown';
}

function buildCountdownCompletionPlan(goal: Goal) {
  const deadlineDate = parseISODate(goal.deadline);
  if (!deadlineDate) return null;

  const now = new Date();
  const nowMs = now.getTime();
  const todayISO = toISODate(now);
  const deadlineISO = goal.deadline ?? '';
  const status = goal.status ?? 'active';
  if (status !== 'active' && !(status === 'completed' && deadlineISO === todayISO)) {
    return null;
  }
  const trigger = createDateTriggerOrImmediate(deadlineDate, deadlineISO, nowMs, todayISO);
  if (trigger === undefined) return null;

  const signature = [
    goal.id,
    goal.title,
    goal.status ?? 'active',
    goal.deadline ?? '',
    `countdown_complete:${trigger == null ? 'immediate' : 'scheduled'}`,
  ].join('|');

  return {
    signature,
    trigger,
  };
}

type DeadlineNotificationPlan = {
  registryKey: string;
  signature: string;
  trigger: NotificationTriggerInput;
  title: string;
  body: string;
  data: Record<string, string>;
  goalId: string;
};

function buildDeadlineNotificationPlans(goal: Goal, now: Date): DeadlineNotificationPlan[] {
  if ((goal.status ?? 'active') !== 'active') return [];

  const deadlineDate = parseISODate(goal.deadline);
  if (!deadlineDate) return [];

  const nowMs = now.getTime();
  const todayISO = toISODate(now);
  const plans: DeadlineNotificationPlan[] = [];
  const goalTitle = goal.title.trim() || 'Deadline-tavoite';
  const deadlineISO = goal.deadline ?? '';

  const dayBeforeDate = new Date(
    deadlineDate.getFullYear(),
    deadlineDate.getMonth(),
    deadlineDate.getDate() - 1,
    9,
    0,
    0,
    0
  );
  const dayBeforeISO = toISODate(dayBeforeDate);
  const dayBeforeTrigger = createDateTriggerOrImmediate(dayBeforeDate, dayBeforeISO, nowMs, todayISO);
  if (dayBeforeTrigger !== undefined) {
    plans.push({
      registryKey: `${goal.id}|day_before`,
      signature: [
        goal.id,
        goal.title,
        deadlineISO,
        'day_before',
        dayBeforeTrigger == null ? 'immediate' : dayBeforeISO,
      ].join('|'),
      trigger: dayBeforeTrigger,
      title: `Deadline huomenna: ${goalTitle}`,
      body: `Huomenna on deadline (${deadlineISO}).`,
      data: {
        type: 'deadline_alert',
        goalId: goal.id,
        phase: 'day_before',
      },
      goalId: goal.id,
    });
  }

  const dayOfDate = new Date(
    deadlineDate.getFullYear(),
    deadlineDate.getMonth(),
    deadlineDate.getDate(),
    9,
    0,
    0,
    0
  );
  const dayOfISO = toISODate(dayOfDate);
  const dayOfTrigger = createDateTriggerOrImmediate(dayOfDate, dayOfISO, nowMs, todayISO);
  if (dayOfTrigger !== undefined) {
    plans.push({
      registryKey: `${goal.id}|day_of`,
      signature: [
        goal.id,
        goal.title,
        deadlineISO,
        'day_of',
        dayOfTrigger == null ? 'immediate' : dayOfISO,
      ].join('|'),
      trigger: dayOfTrigger,
      title: `Deadline tänään: ${goalTitle}`,
      body: `Deadline on tänään (${deadlineISO}).`,
      data: {
        type: 'deadline_alert',
        goalId: goal.id,
        phase: 'day_of',
      },
      goalId: goal.id,
    });
  }

  return plans;
}

function buildGroupedReminderContent(
  goals: Goal[],
  plan: ReminderPlan,
  userId: string,
  todayISO: string
) {
  const count = goals.length;
  const titleEmoji = pickMotivationEmoji(`${todayISO}|${userId}|${plan.frequency}|title`);
  const bodyEmoji = pickMotivationEmoji(`${todayISO}|${userId}|${plan.frequency}|body`);
  const titlePrefix = reminderFrequencyTitlePrefix(plan.frequency);
  const title = `${titleEmoji} ${titlePrefix} ${getDailyMotivationQuote(todayISO, `${userId}:reminder:${plan.frequency}`)}`;
  const baseBody = reminderFrequencyBody(plan.frequency, count);

  return {
    title,
    body: `${bodyEmoji} ${baseBody}`,
  };
}

function reminderFrequencyTitlePrefix(frequency: ReminderPlan['frequency']) {
  if (frequency === 'weekly') return 'Viikkotavoitteet:';
  if (frequency === 'monthly') return 'Kuukausitavoitteet:';
  if (frequency === 'yearly') return 'Vuositavoitteet:';
  return 'Päivittäiset tavoitteet:';
}

function reminderFrequencyBody(frequency: ReminderPlan['frequency'], count: number) {
  const countText = count <= 1 ? '1 tavoite' : `${count} tavoitetta`;
  if (frequency === 'weekly') {
    return `Viikkokatsaus: ${countText} odottaa kuittausta tällä viikolla.`;
  }
  if (frequency === 'monthly') {
    return `Kuukausikatsaus: ${countText} odottaa kuittausta tässä kuussa.`;
  }
  if (frequency === 'yearly') {
    return `Vuosikatsaus: ${countText} odottaa kuittausta tänä vuonna.`;
  }
  if (count <= 1) {
    return 'Pieni askel nyt, iso tulos myöhemmin. Käy kuittaamassa edistyminen tänään.';
  }
  return `Päivän rytmi käyntiin: ${countText} on valmiina kuitattavaksi tänään.`;
}

async function scheduleGoalReminder(
  userId: string,
  goals: Goal[],
  plan: ReminderPlan,
  content: { title: string; body: string }
) {
  try {
    const trigger = createTrigger(plan);
    return await scheduleNotificationAsync({
      content: {
        title: content.title,
        body: content.body,
        sound: true,
        categoryIdentifier: GOAL_REMINDER_CATEGORY_ID,
        data: {
          type: 'goal_reminder',
          userId,
          goalIds: goals.map((goal) => goal.id),
          reminderFrequency: plan.frequency,
        },
      },
      trigger,
    });
  } catch (error) {
    console.warn('Failed to schedule grouped goal reminder notification.', error);
    return null;
  }
}

async function scheduleCountdownCompletionNotification(
  goal: Goal,
  trigger: NotificationTriggerInput
) {
  try {
    return await scheduleNotificationAsync({
      content: {
        title: `Countdown valmis: ${goal.title}`,
        body: 'Countdown on valmis.',
        sound: true,
        data: {
          type: 'countdown_complete',
          goalId: goal.id,
        },
      },
      trigger,
    });
  } catch (error) {
    console.warn(`Failed to schedule countdown completion for goal "${goal.id}".`, error);
    return null;
  }
}

async function scheduleDeadlineNotification(plan: DeadlineNotificationPlan) {
  try {
    return await scheduleNotificationAsync({
      content: {
        title: plan.title,
        body: plan.body,
        sound: true,
        data: plan.data,
      },
      trigger: plan.trigger,
    });
  } catch (error) {
    console.warn(`Failed to schedule deadline notification for goal "${plan.goalId}".`, error);
    return null;
  }
}

function createTrigger(plan: ReminderPlan): SchedulableNotificationTriggerInput {
  const channelConfig = Platform.OS === 'android' ? { channelId: REMINDER_CHANNEL_ID } : {};
  const { hour, minute } = plan;

  if (plan.frequency === 'daily') {
    return {
      type: SchedulableTriggerInputTypes.DAILY,
      hour,
      minute,
      ...channelConfig,
    };
  }

  if (plan.frequency === 'weekly') {
    return {
      type: SchedulableTriggerInputTypes.WEEKLY,
      weekday: plan.weekday ?? 1,
      hour,
      minute,
      ...channelConfig,
    };
  }

  if (plan.frequency === 'monthly') {
    return {
      type: SchedulableTriggerInputTypes.MONTHLY,
      day: plan.day ?? 1,
      hour,
      minute,
      ...channelConfig,
    };
  }

  return {
    type: SchedulableTriggerInputTypes.YEARLY,
    month: plan.month ?? 0,
    day: plan.day ?? 1,
    hour,
    minute,
    ...channelConfig,
  };
}

function createDateTriggerOrImmediate(
  targetDate: Date,
  targetISO: string,
  nowMs: number,
  todayISO: string
): NotificationTriggerInput | undefined {
  const channelConfig = Platform.OS === 'android' ? { channelId: REMINDER_CHANNEL_ID } : {};
  const targetMs = targetDate.getTime();

  if (targetMs > nowMs) {
    return {
      type: SchedulableTriggerInputTypes.DATE,
      date: targetDate,
      ...channelConfig,
    };
  }

  if (targetISO === todayISO) {
    return null;
  }

  return undefined;
}

function pickMotivationEmoji(seed: string) {
  const index = hashText(seed) % MOTIVATION_EMOJIS.length;
  return MOTIVATION_EMOJIS[index] ?? MOTIVATION_EMOJIS[0];
}

function hashText(value: string) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function toISODate(date: Date) {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseISODate(value: string | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() + 1 !== month ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

async function cancelScheduledNotification(notificationId: string) {
  try {
    await cancelScheduledNotificationAsync(notificationId);
  } catch (error) {
    console.warn(`Failed to cancel reminder notification "${notificationId}".`, error);
  }
}

async function syncSummaryEntry(
  existing: ReminderRegistryEntry | undefined,
  signature: string,
  title: string,
  body: string,
  trigger: SchedulableNotificationTriggerInput,
  period: 'weekly' | 'monthly' | 'yearly'
) {
  if (existing && existing.signature === signature) {
    return existing;
  }

  if (existing) {
    await cancelScheduledNotification(existing.notificationId);
  }

  try {
    const notificationId = await scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: true,
        data: {
          type: 'summary',
          period,
        },
      },
      trigger,
    });

    return { notificationId, signature };
  } catch (error) {
    console.warn(`Failed to schedule ${period} summary notification.`, error);
    return undefined;
  }
}

function registryStorageKey(userId: string) {
  return `${REGISTRY_KEY_PREFIX}:${userId}`;
}

async function loadRegistry(userId: string): Promise<ReminderRegistry> {
  try {
    const raw = await AsyncStorage.getItem(registryStorageKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as ReminderRegistry;
  } catch (error) {
    console.warn('Failed to load reminder notification registry.', error);
    return {};
  }
}

async function persistRegistry(userId: string, registry: ReminderRegistry) {
  try {
    await AsyncStorage.setItem(registryStorageKey(userId), JSON.stringify(registry));
  } catch (error) {
    console.warn('Failed to persist reminder notification registry.', error);
  }
}

function summaryRegistryStorageKey(userId: string) {
  return `${SUMMARY_REGISTRY_KEY_PREFIX}:${userId}`;
}

function countdownRegistryStorageKey(userId: string) {
  return `${COUNTDOWN_REGISTRY_KEY_PREFIX}:${userId}`;
}

function deadlineRegistryStorageKey(userId: string) {
  return `${DEADLINE_REGISTRY_KEY_PREFIX}:${userId}`;
}

async function loadSummaryRegistry(userId: string): Promise<SummaryRegistry> {
  try {
    const raw = await AsyncStorage.getItem(summaryRegistryStorageKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as SummaryRegistry;
  } catch (error) {
    console.warn('Failed to load summary notification registry.', error);
    return {};
  }
}

async function persistSummaryRegistry(userId: string, registry: SummaryRegistry) {
  try {
    await AsyncStorage.setItem(summaryRegistryStorageKey(userId), JSON.stringify(registry));
  } catch (error) {
    console.warn('Failed to persist summary notification registry.', error);
  }
}

async function loadCountdownRegistry(userId: string): Promise<CountdownRegistry> {
  try {
    const raw = await AsyncStorage.getItem(countdownRegistryStorageKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as CountdownRegistry;
  } catch (error) {
    console.warn('Failed to load countdown notification registry.', error);
    return {};
  }
}

async function persistCountdownRegistry(userId: string, registry: CountdownRegistry) {
  try {
    await AsyncStorage.setItem(countdownRegistryStorageKey(userId), JSON.stringify(registry));
  } catch (error) {
    console.warn('Failed to persist countdown notification registry.', error);
  }
}

async function loadDeadlineRegistry(userId: string): Promise<DeadlineRegistry> {
  try {
    const raw = await AsyncStorage.getItem(deadlineRegistryStorageKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as DeadlineRegistry;
  } catch (error) {
    console.warn('Failed to load deadline notification registry.', error);
    return {};
  }
}

async function persistDeadlineRegistry(userId: string, registry: DeadlineRegistry) {
  try {
    await AsyncStorage.setItem(deadlineRegistryStorageKey(userId), JSON.stringify(registry));
  } catch (error) {
    console.warn('Failed to persist deadline notification registry.', error);
  }
}

async function cancelSummaryRegistryEntries(registry: SummaryRegistry) {
  if (registry.weekly) {
    await cancelScheduledNotification(registry.weekly.notificationId);
  }
  if (registry.monthly) {
    await cancelScheduledNotification(registry.monthly.notificationId);
  }
  if (registry.yearly) {
    await cancelScheduledNotification(registry.yearly.notificationId);
  }
}
