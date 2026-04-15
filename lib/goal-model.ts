export type GoalType = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'deadline';
export type ReminderFrequency = 'daily' | 'weekly' | 'monthly' | 'yearly';

export type GoalStatus = 'active' | 'archived' | 'completed';

export type Goal = {
  id: string;
  title: string;
  type: GoalType;
  status?: GoalStatus;

  // Reminder time, "HH:mm"
  reminderTime?: string;
  reminderFrequency?: ReminderFrequency;

  // Active window (inclusive), ISO date "YYYY-MM-DD"
  activeFrom?: string;
  activeTo?: string;

  // Recurrence rules
  weekdays?: number[]; // 0-6, Sunday = 0
  monthDay?: number; // 1-31
  month?: number; // 1-12

  // Deadline goal fields
  targetValue?: number;
  currentValue?: number;
  unit?: string;
  deadline?: string; // ISO date
  deadlineMode?: 'progress' | 'countdown';
  countdownStartDate?: string; // ISO date
};

export type CheckinStatus = 'done' | 'missed';

export type Checkin = {
  id: string;
  goalId: string;
  date: string; // ISO date "YYYY-MM-DD"
  status: CheckinStatus;
  value?: number; // optional for numeric progress
};

export type DateRange = {
  start: string; // ISO date
  end: string; // ISO date
};
