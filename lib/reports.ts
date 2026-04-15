import { doneCountForGoal, expectedOccurrencesForGoal } from '@/lib/goal-math';
import type { Checkin, DateRange, Goal, GoalType } from '@/lib/goal-model';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export type CompletionStats = {
  done: number;
  expected: number;
  percent: number;
};

export type GoalPerformance = {
  goal: Goal;
  done: number;
  expected: number;
  percent: number;
};

export type TrendPoint = {
  label: string;
  start: string;
  end: string;
  done: number;
  expected: number;
  percent: number;
};

export type TrendInsight = {
  direction: 'up' | 'down' | 'flat';
  icon: '↑' | '↓' | '→';
  text: string;
  delta: number;
};

export type ReportGoalTypeFilter = 'all' | GoalType;

function toISODate(date: Date) {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, '0');
  const d = `${date.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function fromISODate(value: string) {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, amount: number) {
  return new Date(date.getTime() + amount * MS_PER_DAY);
}

function addMonths(date: Date, amount: number) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function addYears(date: Date, amount: number) {
  return new Date(date.getFullYear() + amount, date.getMonth(), date.getDate());
}

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function endOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

function startOfYear(date: Date) {
  return new Date(date.getFullYear(), 0, 1);
}

function endOfYear(date: Date) {
  return new Date(date.getFullYear(), 11, 31);
}

function startOfWeek(date: Date) {
  const day = date.getDay();
  const diff = (day + 6) % 7;
  return startOfDay(addDays(date, -diff));
}

function isDeadlineCompleted(goal: Goal) {
  if (goal.type !== 'deadline') return false;
  if (goal.status === 'completed') return true;
  const target = goal.targetValue ?? 0;
  const current = goal.currentValue ?? 0;
  return target > 0 && current >= target;
}

function isDeadlineInRange(goal: Goal, range: DateRange) {
  if (goal.type !== 'deadline') return false;
  if (!goal.deadline || !/^\d{4}-\d{2}-\d{2}$/.test(goal.deadline)) return false;
  return goal.deadline >= range.start && goal.deadline <= range.end;
}

function activeTrackableGoals(goals: Goal[], goalTypeFilter: ReportGoalTypeFilter = 'all') {
  return goals.filter((goal) => {
    if ((goal.status ?? 'active') !== 'active') return false;
    if (goal.type === 'deadline') return false;
    if (goalTypeFilter === 'all') return true;
    return goal.type === goalTypeFilter;
  });
}

function activeOrCompletedDeadlineGoals(goals: Goal[], goalTypeFilter: ReportGoalTypeFilter = 'all') {
  if (goalTypeFilter !== 'all' && goalTypeFilter !== 'deadline') return [];
  return goals.filter((goal) => {
    if (goal.type !== 'deadline') return false;
    const status = goal.status ?? 'active';
    return status === 'active' || status === 'completed';
  });
}

function makeCompletionStats(done: number, expected: number): CompletionStats {
  if (expected <= 0) {
    return { done, expected, percent: 0 };
  }
  return {
    done,
    expected,
    percent: Math.round((done / expected) * 100),
  };
}

function clampPercent(value: number) {
  return Math.max(0, Math.min(100, value));
}

function daysInRange(range: DateRange) {
  const start = fromISODate(range.start).getTime();
  const end = fromISODate(range.end).getTime();
  return Math.max(1, Math.round((end - start) / MS_PER_DAY) + 1);
}

function isoWeekNumber(date: Date) {
  const utcDate = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
  return Math.ceil((((utcDate.getTime() - yearStart.getTime()) / MS_PER_DAY) + 1) / 7);
}

export function getWeekRange(todayISO: string): DateRange {
  const date = fromISODate(todayISO);
  const monday = startOfWeek(date);
  return {
    start: toISODate(monday),
    end: toISODate(addDays(monday, 6)),
  };
}

export function getMonthRange(todayISO: string): DateRange {
  const date = fromISODate(todayISO);
  const start = startOfMonth(date);
  const end = endOfMonth(date);
  return {
    start: toISODate(start),
    end: toISODate(end),
  };
}

export function getYearRange(todayISO: string): DateRange {
  const date = fromISODate(todayISO);
  const start = startOfYear(date);
  const end = endOfYear(date);
  return {
    start: toISODate(start),
    end: toISODate(end),
  };
}

export function getPreviousRange(range: DateRange): DateRange {
  const totalDays = daysInRange(range);
  const previousEnd = addDays(fromISODate(range.start), -1);
  const previousStart = addDays(previousEnd, -(totalDays - 1));
  return {
    start: toISODate(previousStart),
    end: toISODate(previousEnd),
  };
}

export function computeCompletionStats(
  goals: Goal[],
  checkins: Checkin[],
  range: DateRange,
  goalTypeFilter: ReportGoalTypeFilter = 'all'
): CompletionStats {
  const recurringGoals = activeTrackableGoals(goals, goalTypeFilter);
  const recurringExpected = recurringGoals.reduce(
    (sum, goal) => sum + expectedOccurrencesForGoal(goal, range),
    0
  );
  const recurringDone = recurringGoals.reduce(
    (sum, goal) => sum + doneCountForGoal(goal, checkins, range),
    0
  );

  const deadlineGoalsInRange = activeOrCompletedDeadlineGoals(goals, goalTypeFilter).filter((goal) =>
    isDeadlineInRange(goal, range)
  );
  const deadlineExpected = deadlineGoalsInRange.length;
  const deadlineDone = deadlineGoalsInRange.reduce(
    (sum, goal) => sum + (isDeadlineCompleted(goal) ? 1 : 0),
    0
  );

  return makeCompletionStats(recurringDone + deadlineDone, recurringExpected + deadlineExpected);
}

export function computeGoalPerformance(
  goals: Goal[],
  checkins: Checkin[],
  range: DateRange,
  goalTypeFilter: ReportGoalTypeFilter = 'all'
): GoalPerformance[] {
  const recurringPerformance = activeTrackableGoals(goals, goalTypeFilter)
    .map((goal) => {
      const expected = expectedOccurrencesForGoal(goal, range);
      const done = doneCountForGoal(goal, checkins, range);
      return {
        goal,
        done,
        expected,
        percent: expected > 0 ? Math.round((done / expected) * 100) : 0,
      };
    })
    .filter((item) => item.expected > 0);

  const deadlinePerformance = activeOrCompletedDeadlineGoals(goals, goalTypeFilter)
    .filter((goal) => isDeadlineInRange(goal, range))
    .map((goal) => {
      const done = isDeadlineCompleted(goal) ? 1 : 0;
      return {
        goal,
        done,
        expected: 1,
        percent: done * 100,
      };
    });

  return [...recurringPerformance, ...deadlinePerformance].sort((a, b) => b.percent - a.percent);
}

export function splitBestAndWorstGoals(performance: GoalPerformance[], limit = 3) {
  const best = performance.slice(0, limit);
  const worst = performance
    .slice(-limit)
    .sort((a, b) => a.percent - b.percent || a.goal.title.localeCompare(b.goal.title));
  return { best, worst };
}

export function buildWeeklyTrend(
  goals: Goal[],
  checkins: Checkin[],
  todayISO: string,
  weeks = 8,
  goalTypeFilter: ReportGoalTypeFilter = 'all'
): TrendPoint[] {
  const thisWeekStart = fromISODate(getWeekRange(todayISO).start);
  const points: TrendPoint[] = [];

  for (let offset = weeks - 1; offset >= 0; offset -= 1) {
    const startDate = addDays(thisWeekStart, -7 * offset);
    const endDate = addDays(startDate, 6);
    const range = { start: toISODate(startDate), end: toISODate(endDate) };
    const stats = computeCompletionStats(goals, checkins, range, goalTypeFilter);
    points.push({
      label: `VKO ${isoWeekNumber(startDate)}`,
      start: range.start,
      end: range.end,
      done: stats.done,
      expected: stats.expected,
      percent: clampPercent(stats.percent),
    });
  }

  return points;
}

export function buildMonthlyTrend(
  goals: Goal[],
  checkins: Checkin[],
  todayISO: string,
  months = 6,
  goalTypeFilter: ReportGoalTypeFilter = 'all'
): TrendPoint[] {
  const thisMonthStart = startOfMonth(fromISODate(todayISO));
  const points: TrendPoint[] = [];

  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const startDate = addMonths(thisMonthStart, -offset);
    const endDate = endOfMonth(startDate);
    const range = { start: toISODate(startDate), end: toISODate(endDate) };
    const stats = computeCompletionStats(goals, checkins, range, goalTypeFilter);
    points.push({
      label: `${startDate.getMonth() + 1}/${String(startDate.getFullYear()).slice(-2)}`,
      start: range.start,
      end: range.end,
      done: stats.done,
      expected: stats.expected,
      percent: clampPercent(stats.percent),
    });
  }

  return points;
}

export function buildYearlyTrend(
  goals: Goal[],
  checkins: Checkin[],
  todayISO: string,
  years = 5,
  goalTypeFilter: ReportGoalTypeFilter = 'all'
): TrendPoint[] {
  const thisYearStart = startOfYear(fromISODate(todayISO));
  const points: TrendPoint[] = [];

  for (let offset = years - 1; offset >= 0; offset -= 1) {
    const startDate = addYears(thisYearStart, -offset);
    const endDate = endOfYear(startDate);
    const range = { start: toISODate(startDate), end: toISODate(endDate) };
    const stats = computeCompletionStats(goals, checkins, range, goalTypeFilter);
    points.push({
      label: String(startDate.getFullYear()),
      start: range.start,
      end: range.end,
      done: stats.done,
      expected: stats.expected,
      percent: clampPercent(stats.percent),
    });
  }

  return points;
}

export function buildTrendInsight(
  current: CompletionStats,
  previous: CompletionStats,
  periodLabel: string
): TrendInsight {
  const delta = current.percent - previous.percent;
  const roundedDelta = Math.round(delta);
  let direction: TrendInsight['direction'] = 'flat';
  let icon: TrendInsight['icon'] = '→';

  if (roundedDelta > 2) {
    direction = 'up';
    icon = '↑';
  } else if (roundedDelta < -2) {
    direction = 'down';
    icon = '↓';
  }

  if (current.expected === 0 && previous.expected === 0) {
    return {
      direction: 'flat',
      icon: '→',
      delta: 0,
      text: `${periodLabel}: ei tarpeeksi tehtäviä trendin arviointiin.`,
    };
  }

  if (direction === 'up') {
    return {
      direction,
      icon,
      delta: roundedDelta,
      text: `${periodLabel}: toteuma nousi ${Math.abs(roundedDelta)} %-yksikköä edelliseen jaksoon.`,
    };
  }

  if (direction === 'down') {
    return {
      direction,
      icon,
      delta: roundedDelta,
      text: `${periodLabel}: toteuma laski ${Math.abs(roundedDelta)} %-yksikköä edelliseen jaksoon.`,
    };
  }

  return {
    direction,
    icon,
    delta: roundedDelta,
    text: `${periodLabel}: toteuma pysyi samalla tasolla kuin edellisessä jaksossa.`,
  };
}

export function buildPushSummaryText(
  period: 'week' | 'month' | 'year',
  worstGoal?: GoalPerformance,
  averageGoalPercent?: number | null
) {
  const title =
    period === 'week'
      ? 'Viikkoyhteenveto'
      : period === 'month'
        ? 'Kuukausiyhteenveto'
        : 'Vuosiyhteenveto';
  const periodGenitive = period === 'week' ? 'Viikon' : period === 'month' ? 'Kuukauden' : 'Vuoden';
  const periodPartitive = period === 'week' ? 'viikon' : period === 'month' ? 'kuukauden' : 'vuoden';

  const parts = [
    averageGoalPercent == null
      ? `${periodGenitive} tavoitteiden keskimääräinen onnistumisprosentti: ei vielä dataa.`
      : `${periodGenitive} tavoitteiden keskimääräinen onnistumisprosentti: ${averageGoalPercent}%.`,
  ];

  if (worstGoal) {
    parts.push(`${periodGenitive} heikoin tavoite: ${worstGoal.goal.title} (${worstGoal.percent}%).`);
  } else {
    parts.push(`${periodPartitive} heikointa tavoitetta ei voitu määrittää.`);
  }

  const body = parts.join(' ');
  const signature = [
    period,
    averageGoalPercent ?? '',
    worstGoal?.goal.id ?? '',
    worstGoal?.percent ?? '',
  ].join('|');

  return { title, body, signature };
}
