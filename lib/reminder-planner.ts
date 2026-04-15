import type { Goal, GoalType, ReminderFrequency } from '@/lib/goal-model';

export type ReminderPlan = {
  frequency: ReminderFrequency;
  hour: number;
  minute: number;
  weekday?: number;
  day?: number;
  month?: number;
};

export function buildReminderPlan(goal: Goal): ReminderPlan | null {
  if ((goal.status ?? 'active') !== 'active') return null;

  const time = parseReminderTime(goal.reminderTime);
  if (!time) return null;

  const frequency = resolveReminderFrequency(goal);
  if (!frequency) return null;

  const plan: ReminderPlan = {
    frequency,
    hour: time.hour,
    minute: time.minute,
  };

  if (frequency === 'weekly') {
    plan.weekday = resolveWeeklyWeekday(goal);
  } else if (frequency === 'monthly') {
    plan.day = resolveMonthlyDay(goal);
  } else if (frequency === 'yearly') {
    const month = resolveYearlyMonth(goal);
    plan.month = month;
    plan.day = resolveYearlyDay(goal, month);
  }

  return plan;
}

export function createReminderGroupKey(plan: ReminderPlan) {
  if (plan.frequency === 'weekly') {
    return `weekly|${plan.weekday}|${plan.hour}:${plan.minute}`;
  }
  if (plan.frequency === 'monthly') {
    return `monthly|${plan.day}|${plan.hour}:${plan.minute}`;
  }
  if (plan.frequency === 'yearly') {
    return `yearly|${plan.month}|${plan.day}|${plan.hour}:${plan.minute}`;
  }
  return `daily|${plan.hour}:${plan.minute}`;
}

export function createReminderSignature(plan: ReminderPlan, goals: Goal[]) {
  const normalizedGoals = [...goals]
    .map((goal) => ({ id: goal.id, title: goal.title.trim() }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return JSON.stringify({
    key: createReminderGroupKey(plan),
    goals: normalizedGoals,
  });
}

function resolveReminderFrequency(goal: Goal): ReminderFrequency | null {
  if (goal.type === 'daily') return 'daily';
  if (goal.type === 'weekly') return 'weekly';
  if (goal.type === 'monthly') return 'monthly';
  if (goal.type === 'yearly') return 'yearly';
  return goal.reminderFrequency ?? defaultReminderFrequency(goal.type);
}

function defaultReminderFrequency(type: GoalType): ReminderFrequency | null {
  if (type === 'weekly') return 'weekly';
  if (type === 'monthly') return 'monthly';
  if (type === 'yearly') return 'yearly';
  if (type === 'daily' || type === 'deadline') return 'daily';
  return null;
}

function parseReminderTime(value: string | undefined) {
  if (!value) return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) return null;
  return {
    hour: Number(match[1]),
    minute: Number(match[2]),
  };
}

function resolveWeeklyWeekday(goal: Goal) {
  if (goal.weekdays && goal.weekdays.length > 0) {
    return jsWeekdayToExpoWeekday(goal.weekdays[0]);
  }

  const activeFromDate = parseISODate(goal.activeFrom);
  if (activeFromDate) {
    return jsWeekdayToExpoWeekday(activeFromDate.getDay());
  }

  // Keep fallback deterministic for legacy goals without weekday metadata.
  return jsWeekdayToExpoWeekday(1);
}

function resolveMonthlyDay(goal: Goal) {
  const preferred = goal.monthDay ?? parseISODate(goal.activeFrom)?.getDate() ?? 1;
  return clamp(preferred, 1, 28);
}

function resolveYearlyMonth(goal: Goal) {
  if (goal.month != null) {
    return clamp(goal.month - 1, 0, 11);
  }

  const activeFromDate = parseISODate(goal.activeFrom);
  if (activeFromDate) return activeFromDate.getMonth();

  // Keep fallback deterministic for legacy goals without month metadata.
  return 0;
}

function resolveYearlyDay(goal: Goal, monthIndex: number) {
  const preferred = goal.monthDay ?? parseISODate(goal.activeFrom)?.getDate() ?? 1;
  return clamp(preferred, 1, daysInMonth(monthIndex));
}

function jsWeekdayToExpoWeekday(day: number) {
  const normalized = clamp(day, 0, 6);
  return normalized === 0 ? 1 : normalized + 1;
}

function daysInMonth(monthIndex: number) {
  return new Date(2000, monthIndex + 1, 0).getDate();
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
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
