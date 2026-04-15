import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { useAppTheme } from '@/components/app-theme-provider';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { isFirebaseConfigured } from '@/lib/firebase';
import { addGoal } from '@/lib/firestore';
import type { Goal, GoalType } from '@/lib/goal-model';
import { addLocalGoal } from '@/lib/local-store';
import { useUserSession } from '@/lib/user';

const goalTypes: { key: GoalType; label: string }[] = [
  { key: 'daily', label: 'Päivittäinen' },
  { key: 'weekly', label: 'Viikottainen' },
  { key: 'monthly', label: 'Kuukausittainen' },
  { key: 'yearly', label: 'Vuosittainen' },
];

type CalendarField = 'deadline';
type NonDeadlineGoalType = Exclude<GoalType, 'deadline'>;
type CalendarViewMode = 'day' | 'week' | 'month' | 'year';

const monthNames = [
  'Tammikuu',
  'Helmikuu',
  'Maaliskuu',
  'Huhtikuu',
  'Toukokuu',
  'Kesäkuu',
  'Heinäkuu',
  'Elokuu',
  'Syyskuu',
  'Lokakuu',
  'Marraskuu',
  'Joulukuu',
];

const weekDayNames = ['Ma', 'Ti', 'Ke', 'To', 'Pe', 'La', 'Su'];
const dailyWeekdayOptions = [
  { label: 'Ma', day: 1 },
  { label: 'Ti', day: 2 },
  { label: 'Ke', day: 3 },
  { label: 'To', day: 4 },
  { label: 'Pe', day: 5 },
  { label: 'La', day: 6 },
  { label: 'Su', day: 0 },
] as const;
const weekdaySortIndex: Record<number, number> = {
  1: 0,
  2: 1,
  3: 2,
  4: 3,
  5: 4,
  6: 5,
  0: 6,
};
const GOAL_TITLE_MAX_LENGTH = 64;

export default function NewGoalScreen() {
  const { mode, type: typeParam } = useLocalSearchParams<{ mode?: string; type?: string }>();
  const modeValue = Array.isArray(mode) ? mode[0] : mode;
  const typeValue = Array.isArray(typeParam) ? typeParam[0] : typeParam;
  const isDeadlineOnly = modeValue === 'deadline';
  const isCountdownOnly = modeValue === 'countdown';
  const requestedGoalType = resolveGoalTypeParam(typeValue);
  const { resolved } = useAppTheme();
  const isDark = resolved === 'dark';
  const mountainNight = '#0B1220';
  const mountainMist = '#46648C';
  const mountainSnow = '#FFFFFF';
  const mountainFlag = '#A0C8FF';
  const lightCloudWhite = '#F8F9FA';
  const lightForestDeep = '#2D4632';
  const actionButtonBg = isDark ? mountainMist : '#82BEEB';
  const actionButtonText = isDark ? mountainSnow : '#1E3250';
  const screenBackground = isDark ? mountainNight : lightCloudWhite;
  const textColor = isDark ? mountainSnow : lightForestDeep;
  const subtitleColor = isDark ? 'rgba(210, 230, 255, 0.82)' : 'rgba(45, 70, 50, 0.82)';
  const labelColor = isDark ? 'rgba(210, 230, 255, 0.8)' : 'rgba(45, 70, 50, 0.78)';
  const inputBg = isDark ? 'rgba(30, 50, 80, 0.48)' : '#FFFFFF';
  const borderColor = isDark ? 'rgba(160, 200, 255, 0.3)' : 'rgba(130, 190, 235, 0.55)';
  const calendarBackdropColor = isDark ? 'rgba(2, 4, 10, 0.68)' : 'rgba(11, 20, 40, 0.24)';
  const placeholderColor = isDark ? 'rgba(210, 230, 255, 0.6)' : 'rgba(45, 70, 50, 0.56)';
  const errorColor = isDark ? '#D2E6FF' : '#B23A3A';
  const todayAccentColor = isDark ? mountainFlag : lightForestDeep;
  const saveAccentColor = isDark ? '#9BE49E' : '#2F7D32';
  const [title, setTitle] = useState('');
  const [type, setType] = useState<GoalType>(
    isDeadlineOnly || isCountdownOnly ? 'deadline' : requestedGoalType ?? 'daily'
  );
  const [deadline, setDeadline] = useState(() => toISODate(addDays(new Date(), 30)));
  const [targetValue, setTargetValue] = useState('100');
  const [unit, setUnit] = useState('kpl');
  const [dailyWeekdays, setDailyWeekdays] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [calendarField, setCalendarField] = useState<CalendarField | null>(null);
  const [calendarCursor, setCalendarCursor] = useState(() => startOfMonth(new Date()));

  const { userId, isReady: isUserSessionReady } = useUserSession();
  const todayISO = toISODate(new Date());

  const selectedCalendarISO = useMemo(() => {
    if (calendarField === 'deadline') return deadline;
    return '';
  }, [calendarField, deadline]);
  const selectedCalendarDate = useMemo(
    () => (isISODate(selectedCalendarISO) ? fromISODate(selectedCalendarISO) : null),
    [selectedCalendarISO]
  );

  const calendarViewMode = useMemo<CalendarViewMode>(
    () => resolveCalendarViewMode(type, calendarField),
    [calendarField, type]
  );

  const calendarTitle = useMemo(
    () => buildCalendarTitle(calendarViewMode, calendarCursor),
    [calendarCursor, calendarViewMode]
  );

  const calendarCells = useMemo(
    () => (calendarViewMode === 'day' ? buildCalendarCells(calendarCursor) : []),
    [calendarCursor, calendarViewMode]
  );
  const monthOptions = useMemo(
    () => (calendarViewMode === 'month' ? buildMonthOptions(calendarCursor) : []),
    [calendarCursor, calendarViewMode]
  );
  const yearOptions = useMemo(
    () => (calendarViewMode === 'year' ? buildYearOptions(calendarCursor, 12) : []),
    [calendarCursor, calendarViewMode]
  );
  const weekOptions = useMemo(
    () => (calendarViewMode === 'week' ? buildWeekOptionsForMonth(calendarCursor) : []),
    [calendarCursor, calendarViewMode]
  );

  useEffect(() => {
    if ((isDeadlineOnly || isCountdownOnly) && type !== 'deadline') {
      setType('deadline');
    }
  }, [isCountdownOnly, isDeadlineOnly, type]);

  const setFieldDateValue = (value: string) => {
    setDeadline(value);
  };

  const openCalendar = () => {
    const value = deadline;
    const baseDate = isISODate(value) ? fromISODate(value) : new Date();
    setCalendarCursor(startOfMonth(baseDate));
    setCalendarField('deadline');
  };

  const closeCalendar = () => {
    setCalendarField(null);
  };

  const handleSelectDate = (iso: string) => {
    if (!calendarField) return;
    setFieldDateValue(iso);
    setCalendarField(null);
  };

  const moveCalendarCursor = (direction: -1 | 1) => {
    if (calendarViewMode === 'day') {
      setCalendarCursor((prev) => addMonths(prev, direction));
      return;
    }
    if (calendarViewMode === 'month') {
      setCalendarCursor((prev) => addYears(prev, direction));
      return;
    }
    if (calendarViewMode === 'week') {
      setCalendarCursor((prev) => addMonths(prev, direction));
      return;
    }
    setCalendarCursor((prev) => addYears(prev, direction * 12));
  };

  const handleSelectMonth = (monthIndex: number) => {
    const nextDate = new Date(calendarCursor.getFullYear(), monthIndex, 1);
    handleSelectDate(toISODate(nextDate));
  };

  const handleSelectYear = (year: number) => {
    handleSelectDate(toISODate(new Date(year, 0, 1)));
  };

  const handleSelectWeek = (weekStartISO: string) => {
    handleSelectDate(weekStartISO);
  };

  const toggleDailyWeekday = (day: number) => {
    setDailyWeekdays((current) => {
      if (current.includes(day)) {
        return current.filter((value) => value !== day);
      }
      return normalizeDailyWeekdays([...current, day]);
    });
  };

  const handleSave = async () => {
    const trimmedTitle = title.trim();

    if (!trimmedTitle) {
      setError('Anna tavoitteelle nimi.');
      return;
    }
    setError(null);

    const base: Omit<Goal, 'id'> = {
      title: trimmedTitle,
      type,
      ...(type !== 'deadline' ? { activeFrom: firstCheckinEligibleDate(type, todayISO) } : {}),
    };

    let payload: Omit<Goal, 'id'> = base;

    if (type === 'daily') {
      const normalizedWeekdays = normalizeDailyWeekdays(dailyWeekdays);
      payload = {
        ...base,
        ...(normalizedWeekdays.length > 0 ? { weekdays: normalizedWeekdays } : {}),
      };
    }

    if (type === 'monthly') {
      const referenceDate = fromISODate(todayISO);
      payload = {
        ...base,
        monthDay: referenceDate.getDate(),
      };
    }

    if (type === 'yearly') {
      const referenceDate = fromISODate(todayISO);
      payload = {
        ...base,
        month: referenceDate.getMonth() + 1,
        monthDay: referenceDate.getDate(),
      };
    }

    if (type === 'deadline') {
      const deadlineValue = deadline.trim();
      if (!deadlineValue) {
        setError('Deadline-tavoitteelle deadline on pakollinen.');
        return;
      }
      if (!isISODate(deadlineValue)) {
        setError('Deadline: käytä muotoa YYYY-MM-DD.');
        return;
      }
      if (isCountdownOnly) {
        if (deadlineValue < todayISO) {
          setError('Countdown-päivän tulee olla tänään tai tulevaisuudessa.');
          return;
        }

        payload = {
          ...base,
          deadlineMode: 'countdown',
          countdownStartDate: todayISO,
          deadline: deadlineValue,
        };
      } else {
        payload = {
          ...base,
          deadlineMode: 'progress',
          targetValue: toNumber(targetValue),
          currentValue: 0,
          unit: unit.trim() || undefined,
          deadline: deadlineValue,
        };
      }
    }

    if (!isFirebaseConfigured) {
      await addLocalGoal(userId, payload);
      router.back();
      return;
    }

    await addGoal(userId, payload);
    router.back();
  };

  if (!isUserSessionReady) {
    return (
      <ThemedView style={styles.container} lightColor={screenBackground} darkColor={screenBackground}>
        <ThemedText style={{ color: textColor, opacity: 0.75 }}>Valmistellaan käyttäjätiliä...</ThemedText>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={styles.container} lightColor={screenBackground} darkColor={screenBackground}>
      <ThemedText type="title" style={{ color: textColor }}>
        {isCountdownOnly ? 'Lisää countdown' : isDeadlineOnly ? 'Lisää deadline' : 'Uusi tavoite'}
      </ThemedText>
      <ThemedText style={[styles.subtitle, { color: subtitleColor }]}>
        {isCountdownOnly
          ? 'Määritä countdownin päivä.'
          : isDeadlineOnly
            ? 'Määritä deadline.'
            : 'Määritä tavoite. Ilmoitukset asetat erikseen Ilmoitukset-näkymässä.'}
      </ThemedText>

      <View style={styles.field}>
        <ThemedText style={[styles.label, { color: labelColor }]}>Nimi</ThemedText>
        <TextInput
          style={[styles.input, { color: textColor, backgroundColor: inputBg, borderColor }]}
          value={title}
          onChangeText={setTitle}
          maxLength={GOAL_TITLE_MAX_LENGTH}
          multiline={false}
        />
        <ThemedText style={[styles.inputCounter, { color: subtitleColor }]}>
          {title.length}/{GOAL_TITLE_MAX_LENGTH}
        </ThemedText>
      </View>

      {!isDeadlineOnly && !isCountdownOnly ? (
        <View style={styles.field}>
          <ThemedText style={[styles.label, { color: labelColor }]}>Tyyppi</ThemedText>
          <View style={styles.typeRow}>
            {goalTypes.map((item) => (
              <Pressable
                key={item.key}
                style={[
                  styles.typeChip,
                  { borderColor },
                  type === item.key && styles.typeChipActive,
                  type === item.key && { backgroundColor: actionButtonBg },
                ]}
                onPress={() => setType(item.key)}>
                <ThemedText
                  style={[
                    styles.typeChipText,
                    { color: textColor },
                    type === item.key && styles.typeChipTextActive,
                    type === item.key && { color: actionButtonText },
                  ]}>
                  {item.label}
                </ThemedText>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      {type === 'daily' ? (
        <View style={styles.field}>
          <ThemedText style={[styles.label, { color: labelColor }]}>Toistuvuus</ThemedText>
          <View style={styles.typeRow}>
            <Pressable
              style={[
                styles.weekdayChip,
                { borderColor },
                dailyWeekdays.length === 0 && styles.weekdayChipActive,
                dailyWeekdays.length === 0 && { backgroundColor: actionButtonBg },
              ]}
              onPress={() => setDailyWeekdays([])}>
              <ThemedText
                style={[
                  styles.weekdayChipText,
                  { color: textColor },
                  dailyWeekdays.length === 0 && styles.weekdayChipTextActive,
                  dailyWeekdays.length === 0 && { color: actionButtonText },
                ]}>
                {'Joka päivä'}
              </ThemedText>
            </Pressable>
            {dailyWeekdayOptions.map((item) => {
              const selected = dailyWeekdays.includes(item.day);
              return (
                <Pressable
                  key={item.day}
                  style={[
                    styles.weekdayChip,
                    { borderColor },
                    selected && styles.weekdayChipActive,
                    selected && { backgroundColor: actionButtonBg },
                  ]}
                  onPress={() => toggleDailyWeekday(item.day)}>
                  <ThemedText
                    style={[
                      styles.weekdayChipText,
                      { color: textColor },
                      selected && styles.weekdayChipTextActive,
                      selected && { color: actionButtonText },
                    ]}>
                    {item.label}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
          <ThemedText style={[styles.weekdayHelperText, { color: subtitleColor }]}>
            {'Jos päiviä ei valita, tavoite on voimassa joka päivä.'}
          </ThemedText>
        </View>
      ) : null}

      {type === 'deadline' && (
        <>
          {!isCountdownOnly ? (
            <View style={styles.fieldRow}>
            <View style={styles.fieldCompact}>
              <ThemedText style={[styles.label, { color: labelColor }]}>Tavoitearvo</ThemedText>
              <TextInput
                style={[styles.input, { color: textColor, backgroundColor: inputBg, borderColor }]}
                value={targetValue}
                keyboardType="numeric"
                onChangeText={setTargetValue}
              />
            </View>
            <View style={styles.fieldCompact}>
              <ThemedText style={[styles.label, { color: labelColor }]}>Yksikkö</ThemedText>
              <TextInput
                style={[styles.input, { color: textColor, backgroundColor: inputBg, borderColor }]}
                value={unit}
                onChangeText={setUnit}
              />
            </View>
          </View>
          ) : null}
          <View style={styles.field}>
            <ThemedText style={[styles.label, { color: labelColor }]}>Deadline</ThemedText>
            <Pressable
              style={[styles.inputButton, { backgroundColor: inputBg, borderColor }]}
              onPress={openCalendar}>
              <ThemedText style={[styles.inputButtonText, { color: deadline ? textColor : placeholderColor }]}>
                {deadline || 'Valitse päivä'}
              </ThemedText>
            </Pressable>
          </View>
        </>
      )}

      <Modal transparent animationType="fade" visible={calendarField != null} onRequestClose={closeCalendar}>
        <View style={[styles.calendarBackdrop, { backgroundColor: calendarBackdropColor }]}>
          <ThemedView style={[styles.calendarCard, { backgroundColor: inputBg, borderColor }]}>
            <View style={styles.calendarHeader}>
              <Pressable style={[styles.calendarNavButton, { borderColor }]} onPress={() => moveCalendarCursor(-1)}>
                <ThemedText style={[styles.calendarNavText, { color: todayAccentColor }]}>{'<'}</ThemedText>
              </Pressable>
              <ThemedText type="defaultSemiBold" style={{ color: textColor }}>{calendarTitle}</ThemedText>
              <Pressable style={[styles.calendarNavButton, { borderColor }]} onPress={() => moveCalendarCursor(1)}>
                <ThemedText style={[styles.calendarNavText, { color: todayAccentColor }]}>{'>'}</ThemedText>
              </Pressable>
            </View>

            {calendarViewMode === 'day' ? (
              <>
                <View style={styles.calendarWeekRow}>
                  {weekDayNames.map((label) => (
                    <ThemedText key={label} style={[styles.calendarWeekName, { color: labelColor }]}>
                      {label}
                    </ThemedText>
                  ))}
                </View>
                <View style={styles.calendarGrid}>
                  {calendarCells.map((cell) => {
                    const iso = toISODate(cell);
                    const isCurrentMonth = cell.getMonth() === calendarCursor.getMonth();
                    const isSelected = selectedCalendarISO === iso;
                    const isToday = todayISO === iso;
                    return (
                      <Pressable
                        key={iso}
                        style={[
                          styles.calendarDay,
                          !isCurrentMonth && styles.calendarDayOutsideMonth,
                          isSelected && styles.calendarDaySelected,
                        ]}
                        onPress={() => handleSelectDate(iso)}>
                        <ThemedText
                          style={[
                            styles.calendarDayText,
                            !isCurrentMonth && styles.calendarDayTextOutsideMonth,
                            isToday && styles.calendarDayTextToday,
                            isToday && { color: todayAccentColor },
                            isSelected && styles.calendarDayTextSelected,
                          ]}>
                          {cell.getDate()}
                        </ThemedText>
                      </Pressable>
                    );
                  })}
                </View>
              </>
            ) : null}

            {calendarViewMode === 'month' ? (
              <View style={styles.optionGrid}>
                {monthOptions.map((item) => {
                  const selected =
                    selectedCalendarDate != null &&
                    selectedCalendarDate.getFullYear() === calendarCursor.getFullYear() &&
                    selectedCalendarDate.getMonth() === item.monthIndex;
                  return (
                    <Pressable
                      key={item.monthIndex}
                      style={[styles.optionCell, selected && styles.calendarDaySelected]}
                      onPress={() => handleSelectMonth(item.monthIndex)}>
                      <ThemedText style={[styles.optionText, selected && styles.calendarDayTextSelected]}>
                        {item.label}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {calendarViewMode === 'year' ? (
              <View style={styles.optionGrid}>
                {yearOptions.map((year) => {
                  const selected =
                    selectedCalendarDate != null &&
                    selectedCalendarDate.getFullYear() === year;
                  return (
                    <Pressable
                      key={year}
                      style={[styles.optionCell, selected && styles.calendarDaySelected]}
                      onPress={() => handleSelectYear(year)}>
                      <ThemedText style={[styles.optionText, selected && styles.calendarDayTextSelected]}>
                        {year}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            {calendarViewMode === 'week' ? (
              <ScrollView style={styles.optionScroll} contentContainerStyle={styles.optionGrid}>
                {weekOptions.map((weekItem) => {
                  const selected =
                    selectedCalendarDate != null &&
                    getISOWeekKey(selectedCalendarDate) === weekItem.key;
                  return (
                    <Pressable
                      key={weekItem.key}
                      style={[styles.optionCell, selected && styles.calendarDaySelected]}
                      onPress={() => handleSelectWeek(weekItem.startISO)}>
                      <ThemedText style={[styles.optionText, selected && styles.calendarDayTextSelected]}>
                        {weekItem.label}
                      </ThemedText>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}

            <View style={styles.calendarActions}>
              <Pressable style={[styles.calendarActionButton, { borderColor }]} onPress={closeCalendar}>
                <ThemedText type="defaultSemiBold">Peruuta</ThemedText>
              </Pressable>
            </View>
          </ThemedView>
        </View>
      </Modal>

      {error ? <ThemedText style={[styles.errorText, { color: errorColor }]}>{error}</ThemedText> : null}

      <Pressable style={[styles.saveButton, { borderColor: saveAccentColor }]} onPress={handleSave}>
        <ThemedText type="defaultSemiBold" style={[styles.saveText, { color: saveAccentColor }]}>
          Tallenna
        </ThemedText>
      </Pressable>
    </ThemedView>
  );
}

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

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function addDays(date: Date, amount: number) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + amount);
}

function addMonths(date: Date, amount: number) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function addYears(date: Date, amount: number) {
  return new Date(date.getFullYear() + amount, date.getMonth(), date.getDate());
}

function firstCheckinEligibleDate(type: GoalType, todayISO: string) {
  if (type === 'deadline') return todayISO;
  return todayISO;
}

function buildCalendarCells(monthDate: Date) {
  const monthStart = startOfMonth(monthDate);
  const weekdayIndex = (monthStart.getDay() + 6) % 7;
  const gridStart = addDays(monthStart, -weekdayIndex);
  return Array.from({ length: 42 }, (_, index) => addDays(gridStart, index));
}

function resolveCalendarViewMode(type: GoalType, field: CalendarField | null): CalendarViewMode {
  if (field === 'deadline') return 'day';
  if (!field) return 'day';
  if (type === 'yearly') return 'year';
  if (type === 'monthly') return 'month';
  if (type === 'weekly') return 'week';
  return 'day';
}

function yearPageStart(year: number, pageSize = 12) {
  return Math.floor(year / pageSize) * pageSize;
}

function buildCalendarTitle(mode: CalendarViewMode, cursor: Date) {
  if (mode === 'day') {
    return `${monthNames[cursor.getMonth()] ?? ''} ${cursor.getFullYear()}`;
  }
  if (mode === 'month') {
    return `Kuukaudet ${cursor.getFullYear()}`;
  }
  if (mode === 'week') {
    return `Viikot ${monthNames[cursor.getMonth()] ?? ''} ${cursor.getFullYear()}`;
  }
  const start = yearPageStart(cursor.getFullYear(), 12);
  const end = start + 11;
  return `${start}-${end}`;
}

function buildMonthOptions(cursor: Date) {
  return Array.from({ length: 12 }, (_, monthIndex) => ({
    monthIndex,
    label: monthNames[monthIndex]?.slice(0, 3) ?? `${monthIndex + 1}`,
  }));
}

function buildYearOptions(cursor: Date, pageSize = 12) {
  const start = yearPageStart(cursor.getFullYear(), pageSize);
  return Array.from({ length: pageSize }, (_, offset) => start + offset);
}

function getISOWeekInfo(date: Date) {
  const utcDate = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = utcDate.getUTCDay() || 7;
  utcDate.setUTCDate(utcDate.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(utcDate.getUTCFullYear(), 0, 1));
  const week = Math.ceil((((utcDate.getTime() - yearStart.getTime()) / (24 * 60 * 60 * 1000)) + 1) / 7);
  return {
    year: utcDate.getUTCFullYear(),
    week,
  };
}

function startOfISOWeek(date: Date) {
  const day = (date.getDay() + 6) % 7;
  return addDays(date, -day);
}

function getISOWeekKey(date: Date) {
  const info = getISOWeekInfo(date);
  return `${info.year}-W${String(info.week).padStart(2, '0')}`;
}

function formatShortDate(date: Date) {
  return `${date.getDate()}.${date.getMonth() + 1}.`;
}

function buildWeekOptionsForMonth(cursor: Date) {
  const monthStart = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const monthEnd = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
  const firstWeekStart = startOfISOWeek(monthStart);
  const options: { week: number; key: string; label: string; startISO: string }[] = [];

  for (let weekStart = firstWeekStart; weekStart <= monthEnd; weekStart = addDays(weekStart, 7)) {
    const weekEnd = addDays(weekStart, 6);
    const info = getISOWeekInfo(weekStart);
    options.push({
      week: info.week,
      key: getISOWeekKey(weekStart),
      startISO: toISODate(weekStart),
      label: `Vko ${info.week} (${formatShortDate(weekStart)}-${formatShortDate(weekEnd)})`,
    });
  }

  return options;
}

function normalizeDailyWeekdays(values: number[]) {
  const unique = Array.from(new Set(values.filter((value) => value >= 0 && value <= 6)));
  unique.sort((a, b) => (weekdaySortIndex[a] ?? 99) - (weekdaySortIndex[b] ?? 99));
  if (unique.length === 7) return [];
  return unique;
}

function toNumber(value: string) {
  const parsed = Number(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function resolveGoalTypeParam(value?: string): NonDeadlineGoalType | null {
  if (!value) return null;
  if (value === 'daily') return value;
  if (value === 'weekly') return value;
  if (value === 'monthly') return value;
  if (value === 'yearly') return value;
  return null;
}

function isISODate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return (
    date.getFullYear() === year &&
    date.getMonth() + 1 === month &&
    date.getDate() === day
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 24,
    gap: 16,
  },
  subtitle: {
    opacity: 0.7,
  },
  field: {
    gap: 6,
  },
  fieldRow: {
    flexDirection: 'row',
    gap: 12,
  },
  fieldCompact: {
    flex: 1,
    gap: 6,
  },
  label: {
    fontSize: 12,
    opacity: 0.7,
  },
  input: {
    borderWidth: 1,
    borderColor: 'rgba(30, 50, 80, 0.24)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  inputCounter: {
    alignSelf: 'flex-end',
    fontSize: 11,
    opacity: 0.72,
  },
  inputButton: {
    borderWidth: 1,
    borderColor: 'rgba(30, 50, 80, 0.24)',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  inputButtonText: {
    fontSize: 14,
  },
  calendarBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(2, 4, 10, 0.68)',
    justifyContent: 'center',
    padding: 20,
  },
  calendarCard: {
    borderWidth: 1,
    borderColor: 'rgba(160, 200, 255, 0.3)',
    borderRadius: 16,
    padding: 14,
    gap: 10,
  },
  calendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  calendarNavButton: {
    width: 34,
    height: 34,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(160, 200, 255, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  calendarNavText: {
    fontSize: 16,
    fontWeight: '700',
  },
  calendarWeekRow: {
    flexDirection: 'row',
  },
  calendarWeekName: {
    width: '14.285%',
    textAlign: 'center',
    fontSize: 12,
    opacity: 0.6,
  },
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  optionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  optionScroll: {
    maxHeight: 260,
  },
  optionCell: {
    width: '31%',
    minHeight: 42,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(160, 200, 255, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 6,
    paddingVertical: 8,
  },
  optionText: {
    fontSize: 12,
    textAlign: 'center',
  },
  calendarDay: {
    width: '14.285%',
    aspectRatio: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
  },
  calendarDayOutsideMonth: {
    opacity: 0.35,
  },
  calendarDaySelected: {
    backgroundColor: '#46648C',
  },
  calendarDayText: {
    fontSize: 14,
  },
  calendarDayTextOutsideMonth: {
    opacity: 0.45,
  },
  calendarDayTextToday: {
    fontWeight: '700',
  },
  calendarDayTextSelected: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  calendarActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 2,
  },
  calendarActionButton: {
    borderWidth: 1,
    borderColor: 'rgba(160, 200, 255, 0.4)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  typeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  typeChip: {
    borderWidth: 1,
    borderColor: 'rgba(160, 200, 255, 0.32)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  typeChipActive: {
    backgroundColor: '#46648C',
  },
  typeChipText: {
    fontSize: 12,
  },
  typeChipTextActive: {
    color: '#FFFFFF',
  },
  weekdayChip: {
    borderWidth: 1,
    borderColor: 'rgba(160, 200, 255, 0.32)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  weekdayChipActive: {
    backgroundColor: '#46648C',
  },
  weekdayChipText: {
    fontSize: 12,
  },
  weekdayChipTextActive: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  weekdayHelperText: {
    fontSize: 12,
    opacity: 0.8,
  },
  saveButton: {
    marginTop: 12,
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 14,
    alignItems: 'center',
  },
  saveText: {
    color: '#FFFFFF',
  },
  errorText: {
    fontSize: 12,
  },
});
