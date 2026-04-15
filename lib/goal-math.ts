import type { Checkin, DateRange, Goal } from '@/lib/goal-model';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function fromISODate(value: string) {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function toISODate(date: Date) {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, '0');
  const d = `${date.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, amount: number) {
  return new Date(date.getTime() + amount * MS_PER_DAY);
}

function isWithinRange(dateISO: string, range: DateRange) {
  return dateISO >= range.start && dateISO <= range.end;
}

function normalizeRange(range: DateRange): DateRange {
  if (range.start <= range.end) return range;
  return { start: range.end, end: range.start };
}

function goalActiveRange(goal: Goal): DateRange | null {
  if (!goal.activeFrom && !goal.activeTo) return null;
  return {
    start: goal.activeFrom ?? '0001-01-01',
    end: goal.activeTo ?? '9999-12-31',
  };
}

function dateInGoalWindow(dateISO: string, goal: Goal) {
  const active = goalActiveRange(goal);
  if (!active) return true;
  return isWithinRange(dateISO, active);
}

function enumerateDates(range: DateRange) {
  const { start, end } = normalizeRange(range);
  const dates: string[] = [];
  let cursor = startOfDay(fromISODate(start));
  const endDate = startOfDay(fromISODate(end));

  while (cursor <= endDate) {
    dates.push(toISODate(cursor));
    cursor = addDays(cursor, 1);
  }

  return dates;
}

function isExpectedOnDate(goal: Goal, dateISO: string) {
  if (!dateInGoalWindow(dateISO, goal)) return false;
  if (goal.type === 'deadline') return false;

  const date = fromISODate(dateISO);
  const dayOfWeek = date.getDay();

  if (goal.type === 'daily') {
    if (goal.weekdays && goal.weekdays.length > 0) {
      return goal.weekdays.includes(dayOfWeek);
    }
    return true;
  }

  if (goal.type === 'weekly') {
    return true;
  }

  if (goal.type === 'monthly') {
    if (!goal.monthDay) return false;
    return date.getDate() === goal.monthDay;
  }

  if (goal.type === 'yearly') {
    if (!goal.month || !goal.monthDay) return false;
    return date.getMonth() + 1 === goal.month && date.getDate() === goal.monthDay;
  }

  return false;
}

export function canCheckinGoalOnDate(goal: Goal, dateISO: string) {
  if (goal.type === 'deadline') return false;
  return isExpectedOnDate(goal, dateISO);
}

export function expectedOccurrencesForGoal(goal: Goal, range: DateRange) {
  if (goal.type === 'deadline') return 0;

  const dates = enumerateDates(range);
  if (goal.type === 'weekly') {
    const weeks = new Set<string>();

    dates.forEach((dateISO) => {
      if (!dateInGoalWindow(dateISO, goal)) return;
      const date = fromISODate(dateISO);
      const weekKey = getWeekKey(date);
      weeks.add(weekKey);
    });

    return weeks.size;
  }

  return dates.filter((dateISO) => isExpectedOnDate(goal, dateISO)).length;
}

export function doneCountForGoal(goal: Goal, checkins: Checkin[], range: DateRange) {
  return checkins.filter(
    (checkin) =>
      checkin.goalId === goal.id &&
      checkin.status === 'done' &&
      isWithinRange(checkin.date, range)
  ).length;
}

export function successPercent(goal: Goal, checkins: Checkin[], range: DateRange) {
  const expected = expectedOccurrencesForGoal(goal, range);
  if (expected <= 0) return 0;
  const done = doneCountForGoal(goal, checkins, range);
  return Math.round((done / expected) * 100);
}

export function weakestGoals(goals: Goal[], checkins: Checkin[], range: DateRange) {
  return goals
    .filter((goal) => goal.type !== 'deadline')
    .map((goal) => ({
      goal,
      percent: successPercent(goal, checkins, range),
    }))
    .sort((a, b) => a.percent - b.percent);
}

function getWeekKey(date: Date) {
  const monday = startOfWeek(date);
  return `${monday.getFullYear()}-${monday.getMonth() + 1}-${monday.getDate()}`;
}

function startOfWeek(date: Date) {
  const day = date.getDay();
  const diff = (day + 6) % 7;
  return startOfDay(addDays(date, -diff));
}

export function currentDailyStreak(goal: Goal, checkins: Checkin[], todayISO: string) {
  if (goal.type !== 'daily') return 0;
  let streak = 0;
  let cursor = todayISO;
  const activeFrom = goal.activeFrom && /^\d{4}-\d{2}-\d{2}$/.test(goal.activeFrom) ? goal.activeFrom : null;
  let lookedBackDays = 0;
  const maxLookbackDays = 36525;

  if (goal.activeTo && /^\d{4}-\d{2}-\d{2}$/.test(goal.activeTo) && cursor > goal.activeTo) {
    cursor = goal.activeTo;
  }

  while (true) {
    if (lookedBackDays > maxLookbackDays) break;
    if (activeFrom && cursor < activeFrom) break;

    if (!isExpectedOnDate(goal, cursor)) {
      cursor = toISODate(addDays(fromISODate(cursor), -1));
      lookedBackDays += 1;
      continue;
    }

    const done = checkins.some(
      (checkin) => checkin.goalId === goal.id && checkin.date === cursor && checkin.status === 'done'
    );

    if (!done) break;
    streak += 1;
    cursor = toISODate(addDays(fromISODate(cursor), -1));
    lookedBackDays += 1;
  }

  return streak;
}

export function bestDailyStreak(goal: Goal, checkins: Checkin[], range: DateRange) {
  if (goal.type !== 'daily') return 0;
  const dates = enumerateDates(range).filter((dateISO) => isExpectedOnDate(goal, dateISO));
  let best = 0;
  let current = 0;

  dates.forEach((dateISO) => {
    const done = checkins.some(
      (checkin) => checkin.goalId === goal.id && checkin.date === dateISO && checkin.status === 'done'
    );
    if (done) {
      current += 1;
      best = Math.max(best, current);
    } else {
      current = 0;
    }
  });

  return best;
}

export function currentWeeklyStreak(goal: Goal, checkins: Checkin[], todayISO: string) {
  if (goal.type !== 'weekly') return 0;
  let streak = 0;
  let cursor = startOfWeek(fromISODate(todayISO));

  while (true) {
    const weekStart = toISODate(cursor);
    const weekEnd = toISODate(addDays(cursor, 6));
    const weeklyDone = checkins.filter(
      (checkin) =>
        checkin.goalId === goal.id &&
        checkin.status === 'done' &&
        isWithinRange(checkin.date, { start: weekStart, end: weekEnd })
    ).length;

    if (weeklyDone < 1) break;
    streak += 1;
    cursor = addDays(cursor, -7);
  }

  return streak;
}

export function bestWeeklyStreak(goal: Goal, checkins: Checkin[], range: DateRange) {
  if (goal.type !== 'weekly') return 0;
  const { start, end } = normalizeRange(range);
  let cursor = startOfWeek(fromISODate(start));
  const endDate = startOfWeek(fromISODate(end));

  let best = 0;
  let current = 0;

  while (cursor <= endDate) {
    const weekStart = toISODate(cursor);
    const weekEnd = toISODate(addDays(cursor, 6));
    const weeklyDone = checkins.filter(
      (checkin) =>
        checkin.goalId === goal.id &&
        checkin.status === 'done' &&
        isWithinRange(checkin.date, { start: weekStart, end: weekEnd })
    ).length;

    if (weeklyDone >= 1) {
      current += 1;
      best = Math.max(best, current);
    } else {
      current = 0;
    }

    cursor = addDays(cursor, 7);
  }

  return best;
}
