import { useFocusEffect } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { useAppTheme } from '@/components/app-theme-provider';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { isFirebaseConfigured } from '@/lib/firebase';
import { automatedGoalStatus, listenCheckins, listenGoals } from '@/lib/firestore';
import { bestDailyStreak, currentDailyStreak } from '@/lib/goal-math';
import type { Checkin, Goal } from '@/lib/goal-model';
import { listLocalCheckins, listLocalGoals } from '@/lib/local-store';
import {
  buildMonthlyTrend,
  buildTrendInsight,
  buildWeeklyTrend,
  buildYearlyTrend,
  computeCompletionStats,
  computeGoalPerformance,
  getMonthRange,
  getPreviousRange,
  getWeekRange,
  getYearRange,
  splitBestAndWorstGoals,
  type GoalPerformance,
  type ReportGoalTypeFilter,
  type TrendInsight,
  type TrendPoint,
} from '@/lib/reports';
import { useUserSession } from '@/lib/user';

type ReportPeriod = 'week' | 'month' | 'year';
type HeatLevel = 'good' | 'mid' | 'bad' | 'empty' | 'future';

type MonthlyCalendarDay = {
  iso: string;
  dayOfMonth: number;
  inCurrentMonth: boolean;
  isToday: boolean;
  level: HeatLevel;
  percent: number | null;
  expected: number;
};

type StreakGoal = {
  goal: Goal;
  current: number;
  best: number;
};

type Achievement = {
  id: string;
  label: string;
  description: string;
  current: number;
  target: number;
};

const MONTH_NAMES = [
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
const WEEKDAY_NAMES = ['Ma', 'Ti', 'Ke', 'To', 'Pe', 'La', 'Su'];

const REPORT_GOAL_FILTERS: { key: ReportGoalTypeFilter; label: string }[] = [
  { key: 'all', label: 'Kaikki' },
  { key: 'daily', label: 'Päivittäiset' },
  { key: 'weekly', label: 'Viikoittaiset' },
  { key: 'monthly', label: 'Kuukausittaiset' },
  { key: 'yearly', label: 'Vuosittaiset' },
  { key: 'deadline', label: 'Deadlinet' },
];

const PERIODS_BY_FILTER: Record<ReportGoalTypeFilter, ReportPeriod[]> = {
  all: ['week', 'month', 'year'],
  daily: ['week', 'month', 'year'],
  weekly: ['week', 'month', 'year'],
  monthly: ['month', 'year'],
  yearly: ['year'],
  deadline: ['week', 'month', 'year'],
};

const PERIOD_LABELS: Record<ReportPeriod, string> = {
  week: 'Viikko',
  month: 'Kuukausi',
  year: 'Vuosi',
};

const PERIOD_CARD_TITLES: Record<ReportPeriod, string> = {
  week: 'Tämä viikko',
  month: 'Tämä kuukausi',
  year: 'Tämä vuosi',
};

const STREAK_VISIBLE_ROWS = 3;
const STREAK_LIST_MAX_HEIGHT = 118;
const GOAL_LIST_VISIBLE_ROWS = 3;
const GOAL_LIST_MAX_HEIGHT = 136;
const REPORTS_FILTERS_STORAGE_VERSION = 'v1';

type StoredReportsFilters = {
  goalTypeFilter?: ReportGoalTypeFilter;
  period?: ReportPeriod;
};

export default function ReportsScreen() {
  const { resolved } = useAppTheme();
  const isDark = resolved === 'dark';
  const { userId, isReady: isUserSessionReady } = useUserSession();
  const [period, setPeriod] = useState<ReportPeriod>('week');
  const [goalTypeFilter, setGoalTypeFilter] = useState<ReportGoalTypeFilter>('all');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [checkins, setCheckins] = useState<Checkin[]>([]);
  const [calendarMonthCursor, setCalendarMonthCursor] = useState(() => startOfMonth(new Date()));
  const [hasLoadedStoredFilters, setHasLoadedStoredFilters] = useState(false);
  const availablePeriods = useMemo(() => PERIODS_BY_FILTER[goalTypeFilter], [goalTypeFilter]);
  const selectedGoalTypeLabel = useMemo(
    () => REPORT_GOAL_FILTERS.find((item) => item.key === goalTypeFilter)?.label ?? 'Kaikki',
    [goalTypeFilter]
  );

  const palette = useMemo(
    () => ({
      screenBg: isDark ? '#0B1220' : '#F8F9FA',
      cardBg: isDark ? 'rgba(11, 20, 40, 0.88)' : '#FFFFFF',
      cardBorder: isDark ? 'rgba(160, 200, 255, 0.24)' : 'rgba(70, 100, 140, 0.2)',
      accent: isDark ? '#A0C8FF' : '#46648C',
      good: isDark ? '#8FDE9D' : '#2D8B57',
      warning: isDark ? '#FFD289' : '#B06D00',
      mutedText: isDark ? 'rgba(210, 230, 255, 0.72)' : 'rgba(30, 50, 80, 0.72)',
      barTrack: isDark ? 'rgba(160, 200, 255, 0.18)' : 'rgba(70, 100, 140, 0.16)',
      trendUp: isDark ? '#8FDE9D' : '#237A46',
      trendDown: isDark ? '#FFB0A8' : '#B54437',
      trendFlat: isDark ? '#D2E6FF' : '#46648C',
      heatGood: isDark ? '#6CCB89' : '#2F9E5F',
      heatBad: isDark ? '#E97A7A' : '#D64545',
      heatMid: isDark ? '#E2C375' : '#C9912A',
      heatEmpty: isDark ? 'rgba(160, 200, 255, 0.16)' : 'rgba(70, 100, 140, 0.14)',
      heatFuture: isDark ? 'rgba(160, 200, 255, 0.08)' : 'rgba(70, 100, 140, 0.08)',
      heatCellBorder: isDark ? 'rgba(160, 200, 255, 0.22)' : 'rgba(70, 100, 140, 0.2)',
      heatCellTextStrong: '#FFFFFF',
      heatCellTextWarm: isDark ? '#1E2A3A' : '#1E3250',
      heatCellTextMuted: isDark ? 'rgba(210, 230, 255, 0.9)' : 'rgba(30, 50, 80, 0.64)',
      periodActiveBg: isDark ? '#46648C' : '#2D4632',
      periodInactiveBg: isDark ? 'rgba(30, 50, 80, 0.5)' : 'rgba(217, 237, 247, 0.92)',
      periodActiveText: '#FFFFFF',
      periodInactiveText: isDark ? '#D2E6FF' : '#1E3250',
    }),
    [isDark]
  );

  const todayISO = toISODate(new Date());
  const historyRange = useMemo(
    () => ({
      start: offsetDateISO(-(366 * 5)),
      end: todayISO,
    }),
    [todayISO]
  );
  const loadLocalData = useCallback(async () => {
    const [nextGoals, nextCheckins] = await Promise.all([
      listLocalGoals(userId),
      listLocalCheckins(userId, historyRange),
    ]);
    setGoals(nextGoals);
    setCheckins(nextCheckins);
  }, [historyRange, userId]);

  useEffect(() => {
    if (!isUserSessionReady) return;
    let active = true;

    const loadStoredFilters = async () => {
      try {
        const raw = await AsyncStorage.getItem(reportsFiltersStorageKey(userId));
        if (!raw) return;
        const parsed = JSON.parse(raw) as StoredReportsFilters;
        if (!active) return;

        if (isReportGoalTypeFilter(parsed.goalTypeFilter)) {
          setGoalTypeFilter(parsed.goalTypeFilter);
        }
        if (isReportPeriod(parsed.period)) {
          setPeriod(parsed.period);
        }
      } catch (error) {
        console.warn('Failed to load reports filter preferences.', error);
      } finally {
        if (active) setHasLoadedStoredFilters(true);
      }
    };

    void loadStoredFilters();
    return () => {
      active = false;
    };
  }, [isUserSessionReady, userId]);

  useEffect(() => {
    if (!isUserSessionReady || !hasLoadedStoredFilters) return;

    const payload: StoredReportsFilters = {
      goalTypeFilter,
      period,
    };
    void AsyncStorage.setItem(reportsFiltersStorageKey(userId), JSON.stringify(payload)).catch((error) => {
      console.warn('Failed to persist reports filter preferences.', error);
    });
  }, [goalTypeFilter, hasLoadedStoredFilters, isUserSessionReady, period, userId]);

  useEffect(() => {
    if (!isUserSessionReady) return;

    if (!isFirebaseConfigured) {
      let active = true;
      const load = async () => {
        const [nextGoals, nextCheckins] = await Promise.all([
          listLocalGoals(userId),
          listLocalCheckins(userId, historyRange),
        ]);
        if (!active) return;
        setGoals(nextGoals);
        setCheckins(nextCheckins);
      };
      void load();
      return () => {
        active = false;
      };
    }

    const unsubGoals = listenGoals(userId, setGoals);
    const unsubCheckins = listenCheckins(userId, historyRange, setCheckins);
    return () => {
      unsubGoals();
      unsubCheckins();
    };
  }, [historyRange, isUserSessionReady, userId]);

  useFocusEffect(
    useCallback(() => {
      if (!isUserSessionReady || isFirebaseConfigured) return;
      void loadLocalData();
    }, [isUserSessionReady, loadLocalData])
  );

  const goalsWithStatus = useMemo(
    () => goals.map((goal) => ({ ...goal, status: automatedGoalStatus(goal, todayISO) })),
    [goals, todayISO]
  );

  useEffect(() => {
    if (availablePeriods.includes(period)) return;
    setPeriod(availablePeriods[0]);
  }, [availablePeriods, period]);

  const weekRange = useMemo(() => getWeekRange(todayISO), [todayISO]);
  const monthRange = useMemo(() => getMonthRange(todayISO), [todayISO]);
  const yearRange = useMemo(() => getYearRange(todayISO), [todayISO]);
  const previousWeekRange = useMemo(() => getPreviousRange(weekRange), [weekRange]);
  const previousMonthRange = useMemo(() => getPreviousRange(monthRange), [monthRange]);
  const previousYearRange = useMemo(() => getPreviousRange(yearRange), [yearRange]);

  const weekStats = useMemo(
    () => computeCompletionStats(goalsWithStatus, checkins, weekRange, goalTypeFilter),
    [checkins, goalTypeFilter, goalsWithStatus, weekRange]
  );
  const monthStats = useMemo(
    () => computeCompletionStats(goalsWithStatus, checkins, monthRange, goalTypeFilter),
    [checkins, goalTypeFilter, goalsWithStatus, monthRange]
  );
  const yearStats = useMemo(
    () => computeCompletionStats(goalsWithStatus, checkins, yearRange, goalTypeFilter),
    [checkins, goalTypeFilter, goalsWithStatus, yearRange]
  );
  const previousWeekStats = useMemo(
    () => computeCompletionStats(goalsWithStatus, checkins, previousWeekRange, goalTypeFilter),
    [checkins, goalTypeFilter, goalsWithStatus, previousWeekRange]
  );
  const previousMonthStats = useMemo(
    () => computeCompletionStats(goalsWithStatus, checkins, previousMonthRange, goalTypeFilter),
    [checkins, goalTypeFilter, goalsWithStatus, previousMonthRange]
  );
  const previousYearStats = useMemo(
    () => computeCompletionStats(goalsWithStatus, checkins, previousYearRange, goalTypeFilter),
    [checkins, goalTypeFilter, goalsWithStatus, previousYearRange]
  );

  const weekInsight = useMemo(
    () => buildTrendInsight(weekStats, previousWeekStats, 'Viikko'),
    [previousWeekStats, weekStats]
  );
  const monthInsight = useMemo(
    () => buildTrendInsight(monthStats, previousMonthStats, 'Kuukausi'),
    [monthStats, previousMonthStats]
  );
  const yearInsight = useMemo(
    () => buildTrendInsight(yearStats, previousYearStats, 'Vuosi'),
    [previousYearStats, yearStats]
  );

  const weekPerformance = useMemo(
    () => computeGoalPerformance(goalsWithStatus, checkins, weekRange, goalTypeFilter),
    [checkins, goalTypeFilter, goalsWithStatus, weekRange]
  );
  const monthPerformance = useMemo(
    () => computeGoalPerformance(goalsWithStatus, checkins, monthRange, goalTypeFilter),
    [checkins, goalTypeFilter, goalsWithStatus, monthRange]
  );
  const yearPerformance = useMemo(
    () => computeGoalPerformance(goalsWithStatus, checkins, yearRange, goalTypeFilter),
    [checkins, goalTypeFilter, goalsWithStatus, yearRange]
  );

  const weekBestWorst = useMemo(() => splitBestAndWorstGoals(weekPerformance, 4), [weekPerformance]);
  const monthBestWorst = useMemo(() => splitBestAndWorstGoals(monthPerformance, 4), [monthPerformance]);
  const yearBestWorst = useMemo(() => splitBestAndWorstGoals(yearPerformance, 4), [yearPerformance]);

  const weeklyTrend = useMemo(
    () => buildWeeklyTrend(goalsWithStatus, checkins, todayISO, 8, goalTypeFilter),
    [checkins, goalTypeFilter, goalsWithStatus, todayISO]
  );
  const monthlyTrend = useMemo(
    () => buildMonthlyTrend(goalsWithStatus, checkins, todayISO, 6, goalTypeFilter),
    [checkins, goalTypeFilter, goalsWithStatus, todayISO]
  );
  const yearlyTrend = useMemo(
    () => buildYearlyTrend(goalsWithStatus, checkins, todayISO, 5, goalTypeFilter),
    [checkins, goalTypeFilter, goalsWithStatus, todayISO]
  );

  const statsByPeriod: Record<ReportPeriod, { done: number; expected: number; percent: number }> = {
    week: weekStats,
    month: monthStats,
    year: yearStats,
  };
  const insightsByPeriod: Record<ReportPeriod, TrendInsight> = {
    week: weekInsight,
    month: monthInsight,
    year: yearInsight,
  };
  const trendsByPeriod: Record<ReportPeriod, TrendPoint[]> = {
    week: weeklyTrend,
    month: monthlyTrend,
    year: yearlyTrend,
  };
  const bestByPeriod: Record<ReportPeriod, GoalPerformance[]> = {
    week: weekBestWorst.best,
    month: monthBestWorst.best,
    year: yearBestWorst.best,
  };
  const worstByPeriod: Record<ReportPeriod, GoalPerformance[]> = {
    week: weekBestWorst.worst,
    month: monthBestWorst.worst,
    year: yearBestWorst.worst,
  };
  const selectedTrend = trendsByPeriod[period];
  const selectedBest = bestByPeriod[period];
  const selectedWorst = worstByPeriod[period];
  const selectedPeriodLabel = PERIOD_LABELS[period];
  const showDailyCalendar = goalTypeFilter === 'daily';
  const currentMonthStart = useMemo(() => startOfMonth(fromISODate(todayISO)), [todayISO]);
  const canNavigateToNextMonth = monthKey(calendarMonthCursor) < monthKey(currentMonthStart);
  const calendarDays = useMemo(
    () => buildMonthlyCalendarDays(goalsWithStatus, checkins, calendarMonthCursor, todayISO, 'daily'),
    [calendarMonthCursor, checkins, goalsWithStatus, todayISO]
  );
  const calendarMonthLabel = useMemo(
    () => `${MONTH_NAMES[calendarMonthCursor.getMonth()]} ${calendarMonthCursor.getFullYear()}`,
    [calendarMonthCursor]
  );

  const dailyGoals = useMemo(
    () => goalsWithStatus.filter((goal) => (goal.status ?? 'active') === 'active' && goal.type === 'daily'),
    [goalsWithStatus]
  );

  const streakGoals = useMemo(
    () =>
      dailyGoals
        .map((goal) => ({
          goal,
          current: currentDailyStreak(goal, checkins, todayISO),
          best: bestDailyStreak(goal, checkins, historyRange),
        }))
        .sort((a, b) => b.current - a.current || b.best - a.best || a.goal.title.localeCompare(b.goal.title)),
    [checkins, dailyGoals, historyRange, todayISO]
  );
  const maxCurrentStreak = useMemo(
    () => streakGoals.reduce((max, item) => Math.max(max, item.current), 0),
    [streakGoals]
  );
  const maxBestStreak = useMemo(
    () => streakGoals.reduce((max, item) => Math.max(max, item.best), 0),
    [streakGoals]
  );

  const totalDoneCheckins = useMemo(
    () => checkins.filter((item) => item.status === 'done').length,
    [checkins]
  );

  const achievements = useMemo<Achievement[]>(
    () => [
      {
        id: 'streak_7',
        label: '7 päivän streak',
        description: 'Yksi tapa pysyy putkessa viikon.',
        current: maxCurrentStreak,
        target: 7,
      },
      {
        id: 'streak_30',
        label: '30 päivän streak',
        description: 'Yksi tapa pysyy putkessa kuukauden.',
        current: maxCurrentStreak,
        target: 30,
      },
      {
        id: 'done_100',
        label: '100 tavoitetta suoritettu',
        description: 'Kokonaisuudessaan 100 done-checkinia.',
        current: totalDoneCheckins,
        target: 100,
      },
    ],
    [maxCurrentStreak, totalDoneCheckins]
  );
  const handleCalendarPrevMonth = useCallback(() => {
    setCalendarMonthCursor((current) => addMonths(current, -1));
  }, []);
  const handleCalendarNextMonth = useCallback(() => {
    if (!canNavigateToNextMonth) return;
    setCalendarMonthCursor((current) => addMonths(current, 1));
  }, [canNavigateToNextMonth]);

  if (!isUserSessionReady) {
    return (
      <ThemedView style={[styles.screen, { backgroundColor: palette.screenBg }]}>
        <View style={styles.loadingWrap}>
          <ThemedText style={{ color: palette.mutedText }}>Valmistellaan raportteja...</ThemedText>
        </View>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={[styles.screen, { backgroundColor: palette.screenBg }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.titleRow}>
          <ThemedText type="title">Raportit</ThemedText>
          <ThemedText style={{ color: palette.mutedText }}>
            Seuraa toteumaa viikko-, kuukausi- ja vuositasolla
          </ThemedText>
        </View>

        <View style={[styles.filterBox, { backgroundColor: palette.cardBg, borderColor: palette.cardBorder }]}>
          <Pressable style={styles.filterBoxHeader} onPress={() => setFiltersOpen((current) => !current)}>
            <View style={styles.filterBoxHeaderTextWrap}>
              <ThemedText style={styles.filterBoxTitle}>Suodattimet</ThemedText>
              <ThemedText style={[styles.filterBoxSubtitle, { color: palette.mutedText }]}>
                {selectedGoalTypeLabel} · {availablePeriods.map((item) => PERIOD_LABELS[item]).join(', ')}
              </ThemedText>
            </View>
            <ThemedText style={[styles.filterToggleText, { color: palette.accent }]}>
              {filtersOpen ? 'Sulje' : 'Avaa'}
            </ThemedText>
          </Pressable>

          {filtersOpen ? (
            <View style={styles.filterBoxBody}>
              <ThemedText style={styles.filterSectionTitle}>Tavoitetyyppi</ThemedText>
              <View style={styles.goalTypeSwitch}>
                {REPORT_GOAL_FILTERS.map((item) => (
                  <GoalTypeButton
                    key={item.key}
                    label={item.label}
                    active={goalTypeFilter === item.key}
                    onPress={() => setGoalTypeFilter(item.key)}
                    activeBg={palette.periodActiveBg}
                    activeText={palette.periodActiveText}
                    inactiveBg={palette.periodInactiveBg}
                    inactiveText={palette.periodInactiveText}
                  />
                ))}
              </View>

              <ThemedText style={styles.filterSectionTitle}>Aikaväli</ThemedText>
              <View style={[styles.periodSwitch, { backgroundColor: palette.periodInactiveBg }]}>
                {availablePeriods.map((item) => (
                  <PeriodButton
                    key={item}
                    label={PERIOD_LABELS[item]}
                    active={period === item}
                    onPress={() => setPeriod(item)}
                    activeBg={palette.periodActiveBg}
                    activeText={palette.periodActiveText}
                    inactiveText={palette.periodInactiveText}
                  />
                ))}
              </View>
            </View>
          ) : null}
        </View>

        <View style={styles.statRow}>
          {availablePeriods.map((item) => (
            <StatCard
              key={item}
              title={PERIOD_CARD_TITLES[item]}
              stats={statsByPeriod[item]}
              color={item === 'week' ? palette.accent : item === 'month' ? palette.good : palette.warning}
              cardBg={palette.cardBg}
              borderColor={palette.cardBorder}
            />
          ))}
        </View>

        <View style={[styles.card, { backgroundColor: palette.cardBg, borderColor: palette.cardBorder }]}>
          <ThemedText style={styles.cardTitle}>
            {period === 'week'
              ? 'Viikkotrendi (8 vk)'
              : period === 'month'
                ? 'Kuukausitrendi (6 kk)'
                : 'Vuositrendi (5 v)'}
          </ThemedText>
          <TrendChart data={selectedTrend} barColor={palette.accent} barTrackColor={palette.barTrack} />
        </View>

        <View style={[styles.card, { backgroundColor: palette.cardBg, borderColor: palette.cardBorder }]}>
          <ThemedText style={styles.cardTitle}>Trendianalyysi</ThemedText>
          {availablePeriods.map((item) => (
            <TrendInsightRow key={item} insight={insightsByPeriod[item]} palette={palette} />
          ))}
        </View>

        <View style={[styles.card, { backgroundColor: palette.cardBg, borderColor: palette.cardBorder }]}>
          <ThemedText style={styles.cardTitle}>Päivänostot ({selectedPeriodLabel})</ThemedText>
          <PerformanceHighlight
            icon={'\u{1F3C6}'}
            title="Tämän jakson vahvin tapa"
            item={selectedBest[0]}
            color={palette.good}
          />
          <PerformanceHighlight
            icon={'\u26A0\uFE0F'}
            title="Kehitettävää"
            item={selectedWorst[0]}
            color={palette.warning}
          />
        </View>

        {showDailyCalendar ? (
          <View style={[styles.card, { backgroundColor: palette.cardBg, borderColor: palette.cardBorder }]}>
            <ThemedText style={styles.cardTitle}>Päiväkalenteri</ThemedText>
            <MonthlyCalendar
              days={calendarDays}
              monthLabel={calendarMonthLabel}
              canGoNext={canNavigateToNextMonth}
              onPrevMonth={handleCalendarPrevMonth}
              onNextMonth={handleCalendarNextMonth}
              palette={palette}
            />
          </View>
        ) : null}

        <View style={[styles.card, { backgroundColor: palette.cardBg, borderColor: palette.cardBorder }]}>
          <ThemedText style={styles.cardTitle}>Streakit</ThemedText>
          <View style={styles.streakStatsRow}>
            <View style={[styles.streakStatCard, { borderColor: palette.cardBorder }]}>
              <ThemedText style={styles.streakStatLabel}>Pisin nykyinen streak</ThemedText>
              <ThemedText style={[styles.streakStatValue, { color: palette.accent }]}>
                {maxCurrentStreak} päivää
              </ThemedText>
            </View>
            <View style={[styles.streakStatCard, { borderColor: palette.cardBorder }]}>
              <ThemedText style={styles.streakStatLabel}>Paras historiallinen streak</ThemedText>
              <ThemedText style={[styles.streakStatValue, { color: palette.good }]}>
                {maxBestStreak} päivää
              </ThemedText>
            </View>
          </View>
          <StreakList items={streakGoals} />
        </View>

        <View style={[styles.card, { backgroundColor: palette.cardBg, borderColor: palette.cardBorder }]}>
          <ThemedText style={styles.cardTitle}>Saavutukset</ThemedText>
          <AchievementList items={achievements} accent={palette.accent} good={palette.good} muted={palette.mutedText} />
        </View>

        <View style={[styles.card, { backgroundColor: palette.cardBg, borderColor: palette.cardBorder }]}>
          <ThemedText style={styles.cardTitle}>Eniten toteutuneet</ThemedText>
          <GoalPerformanceList
            items={selectedBest}
            barColor={palette.good}
            barTrackColor={palette.barTrack}
            emptyText="Ei tarpeeksi dataa vielä."
          />
        </View>

        <View style={[styles.card, { backgroundColor: palette.cardBg, borderColor: palette.cardBorder }]}>
          <ThemedText style={styles.cardTitle}>Vähiten toteutuneet</ThemedText>
          <GoalPerformanceList
            items={selectedWorst}
            barColor={palette.heatBad}
            barTrackColor={palette.barTrack}
            emptyText="Ei tarpeeksi dataa vielä."
          />
        </View>

      </ScrollView>
    </ThemedView>
  );
}

function PeriodButton({
  label,
  active,
  onPress,
  activeBg,
  activeText,
  inactiveText,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  activeBg: string;
  activeText: string;
  inactiveText: string;
}) {
  return (
    <Pressable
      style={[styles.periodButton, active && { backgroundColor: activeBg }]}
      onPress={onPress}>
      <ThemedText style={{ color: active ? activeText : inactiveText, fontWeight: '700' }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

function GoalTypeButton({
  label,
  active,
  onPress,
  activeBg,
  activeText,
  inactiveBg,
  inactiveText,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  activeBg: string;
  activeText: string;
  inactiveBg: string;
  inactiveText: string;
}) {
  return (
    <Pressable
      style={[styles.goalTypeButton, { backgroundColor: active ? activeBg : inactiveBg }]}
      onPress={onPress}>
      <ThemedText style={{ color: active ? activeText : inactiveText, fontWeight: '700', fontSize: 12 }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

function StatCard({
  title,
  stats,
  color,
  cardBg,
  borderColor,
}: {
  title: string;
  stats: { done: number; expected: number; percent: number };
  color: string;
  cardBg: string;
  borderColor: string;
}) {
  return (
    <View style={[styles.statCard, { backgroundColor: cardBg, borderColor }]}>
      <ThemedText style={styles.statTitle}>{title}</ThemedText>
      <ThemedText style={[styles.statPercent, { color }]}>{stats.percent}%</ThemedText>
    </View>
  );
}

function TrendChart({
  data,
  barColor,
  barTrackColor,
}: {
  data: TrendPoint[];
  barColor: string;
  barTrackColor: string;
}) {
  if (data.length === 0) {
    return <ThemedText style={styles.emptyText}>Ei trendidataa.</ThemedText>;
  }

  return (
    <View style={styles.trendChartWrap}>
      {data.map((point) => {
        const fillHeight = Math.max(6, Math.round((point.percent / 100) * 112));
        return (
          <View key={`${point.start}:${point.end}`} style={styles.trendColumn}>
            <ThemedText style={styles.trendPercent}>{point.percent}%</ThemedText>
            <View style={[styles.trendBarTrack, { backgroundColor: barTrackColor }]}>
              <View style={[styles.trendBarFill, { height: fillHeight, backgroundColor: barColor }]} />
            </View>
            <ThemedText style={styles.trendLabel} numberOfLines={1}>
              {point.label}
            </ThemedText>
          </View>
        );
      })}
    </View>
  );
}

function TrendInsightRow({
  insight,
  palette,
}: {
  insight: TrendInsight;
  palette: {
    trendUp: string;
    trendDown: string;
    trendFlat: string;
  };
}) {
  const color =
    insight.direction === 'up'
      ? palette.trendUp
      : insight.direction === 'down'
        ? palette.trendDown
        : palette.trendFlat;

  return (
    <View style={styles.insightRow}>
      <ThemedText style={[styles.insightIcon, { color }]}>{insight.icon}</ThemedText>
      <ThemedText style={styles.insightText}>{insight.text}</ThemedText>
    </View>
  );
}

function GoalPerformanceList({
  items,
  barColor,
  barTrackColor,
  emptyText,
}: {
  items: GoalPerformance[];
  barColor: string;
  barTrackColor: string;
  emptyText: string;
}) {
  if (items.length === 0) {
    return <ThemedText style={styles.emptyText}>{emptyText}</ThemedText>;
  }

  return (
    <ScrollView
      style={[styles.goalListScroll, items.length > GOAL_LIST_VISIBLE_ROWS ? { maxHeight: GOAL_LIST_MAX_HEIGHT } : null]}
      contentContainerStyle={styles.goalList}
      scrollEnabled={items.length > GOAL_LIST_VISIBLE_ROWS}
      nestedScrollEnabled
      showsVerticalScrollIndicator={items.length > GOAL_LIST_VISIBLE_ROWS}>
      {items.map((item) => {
        const widthPercent = item.percent <= 0 ? 0 : Math.max(4, item.percent);
        return (
          <View key={item.goal.id} style={styles.goalRow}>
            <View style={styles.goalRowHeader}>
              <ThemedText numberOfLines={1} style={styles.goalName}>
                {item.goal.title}
              </ThemedText>
              <ThemedText style={styles.goalPercent}>{item.percent}%</ThemedText>
            </View>
            <View style={[styles.goalBarTrack, { backgroundColor: barTrackColor }]}>
              <View style={[styles.goalBarFill, { width: `${widthPercent}%`, backgroundColor: barColor }]} />
            </View>
          </View>
        );
      })}
    </ScrollView>
  );
}

function PerformanceHighlight({
  icon,
  title,
  item,
  color,
}: {
  icon: string;
  title: string;
  item?: GoalPerformance;
  color: string;
}) {
  if (!item) {
    return (
      <View style={styles.highlightRow}>
        <ThemedText style={styles.highlightIcon}>{icon}</ThemedText>
        <View style={styles.highlightTextWrap}>
          <ThemedText style={styles.highlightTitle}>{title}</ThemedText>
          <ThemedText style={styles.emptyText}>Ei tarpeeksi dataa vielä.</ThemedText>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.highlightRow}>
      <ThemedText style={styles.highlightIcon}>{icon}</ThemedText>
      <View style={styles.highlightTextWrap}>
        <ThemedText style={styles.highlightTitle}>{title}</ThemedText>
        <ThemedText type="defaultSemiBold">{item.goal.title}</ThemedText>
        <ThemedText style={[styles.highlightPercent, { color }]}>
          {item.percent}% toteuma ({item.done}/{item.expected})
        </ThemedText>
      </View>
    </View>
  );
}

function MonthlyCalendar({
  days,
  monthLabel,
  canGoNext,
  onPrevMonth,
  onNextMonth,
  palette,
}: {
  days: MonthlyCalendarDay[];
  monthLabel: string;
  canGoNext: boolean;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  palette: {
    accent: string;
    heatGood: string;
    heatBad: string;
    heatMid: string;
    heatEmpty: string;
    heatFuture: string;
    heatCellBorder: string;
    heatCellTextStrong: string;
    heatCellTextWarm: string;
    heatCellTextMuted: string;
    mutedText: string;
  };
}) {
  const [expandedDayISO, setExpandedDayISO] = useState<string | null>(null);

  useEffect(() => {
    setExpandedDayISO(null);
  }, [monthLabel]);

  if (days.length === 0) {
    return <ThemedText style={styles.emptyText}>Ei päivädataa.</ThemedText>;
  }

  const rows = [] as MonthlyCalendarDay[][];
  for (let rowIndex = 0; rowIndex < days.length; rowIndex += 7) {
    rows.push(days.slice(rowIndex, rowIndex + 7));
  }

  return (
    <View style={styles.monthCalendarWrap}>
      <View style={styles.monthCalendarHeader}>
        <Pressable
          style={[styles.monthCalendarNavButton, { borderColor: palette.heatCellBorder }]}
          onPress={onPrevMonth}>
          <ThemedText style={[styles.monthCalendarNavText, { color: palette.accent }]}>{'<'}</ThemedText>
        </Pressable>
        <ThemedText type="defaultSemiBold" style={styles.monthCalendarTitle}>
          {monthLabel}
        </ThemedText>
        <Pressable
          style={[
            styles.monthCalendarNavButton,
            { borderColor: palette.heatCellBorder },
            !canGoNext && styles.monthCalendarNavButtonDisabled,
          ]}
          disabled={!canGoNext}
          onPress={onNextMonth}>
          <ThemedText
            style={[
              styles.monthCalendarNavText,
              { color: palette.accent },
              !canGoNext && styles.monthCalendarNavTextDisabled,
            ]}>
            {'>'}
          </ThemedText>
        </Pressable>
      </View>

      <View style={styles.monthCalendarWeekdayRow}>
        {WEEKDAY_NAMES.map((label) => (
          <ThemedText key={label} style={[styles.monthCalendarWeekdayText, { color: palette.mutedText }]}>
            {label}
          </ThemedText>
        ))}
      </View>

      <View style={styles.monthCalendarGrid}>
        {rows.map((row, rowIndex) => (
          <View key={`row-${rowIndex}`} style={styles.monthCalendarGridRow}>
            {row.map((day) => {
              const backgroundColor =
                day.level === 'good'
                  ? palette.heatGood
                  : day.level === 'mid'
                    ? palette.heatMid
                    : day.level === 'bad'
                      ? palette.heatBad
                      : day.level === 'future'
                        ? palette.heatFuture
                        : palette.heatEmpty;
              const hasPercent = day.inCurrentMonth && day.percent != null && day.percent > 0;
              const showPercent = hasPercent && expandedDayISO === day.iso;
              const dayTextColor =
                day.level === 'good' || day.level === 'bad'
                  ? palette.heatCellTextStrong
                  : day.level === 'mid'
                    ? palette.heatCellTextWarm
                    : palette.heatCellTextMuted;
              const percentTextColor =
                day.level === 'mid' ? palette.heatCellTextWarm : palette.heatCellTextStrong;
              const displayText = showPercent ? `${day.percent}%` : `${day.dayOfMonth}`;
              const displayTextColor = showPercent ? percentTextColor : day.inCurrentMonth ? dayTextColor : palette.mutedText;
              const handleCellPress = () => {
                if (!hasPercent) return;
                setExpandedDayISO((current) => (current === day.iso ? null : day.iso));
              };

              return (
                <Pressable
                  key={day.iso}
                  onPress={handleCellPress}
                  disabled={!hasPercent}
                  style={[
                    styles.monthCalendarCell,
                    {
                      backgroundColor,
                      borderColor: palette.heatCellBorder,
                    },
                    !day.inCurrentMonth && styles.monthCalendarCellOutsideMonth,
                  ]}>
                  <ThemedText
                    numberOfLines={1}
                    ellipsizeMode="clip"
                    adjustsFontSizeToFit={showPercent}
                    minimumFontScale={0.7}
                    style={[
                      styles.monthCalendarCellValue,
                      showPercent ? styles.monthCalendarPercent : styles.monthCalendarDayNumber,
                      { color: displayTextColor },
                      day.isToday && !showPercent && styles.monthCalendarTodayNumber,
                    ]}>
                    {displayText}
                  </ThemedText>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      <View style={styles.monthCalendarLegend}>
        <LegendDot color={palette.heatBad} label="1-50 %" />
        <LegendDot color={palette.heatMid} label="51-80 %" />
        <LegendDot color={palette.heatGood} label=">80 %" />
        <LegendDot color={palette.heatEmpty} label="Ei dataa" />
      </View>
    </View>
  );
}
function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.legendItem}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <ThemedText style={styles.legendLabel}>{label}</ThemedText>
    </View>
  );
}

function StreakList({ items }: { items: StreakGoal[] }) {
  if (items.length === 0) {
    return <ThemedText style={styles.emptyText}>Ei päivittäisiä tavoitteita streak-seurantaan.</ThemedText>;
  }

  return (
    <ScrollView
      style={[styles.streakListScroll, items.length > STREAK_VISIBLE_ROWS ? { maxHeight: STREAK_LIST_MAX_HEIGHT } : null]}
      contentContainerStyle={styles.streakList}
      scrollEnabled={items.length > STREAK_VISIBLE_ROWS}
      nestedScrollEnabled
      showsVerticalScrollIndicator={items.length > STREAK_VISIBLE_ROWS}>
      {items.map((item) => (
        <View key={item.goal.id} style={styles.streakRow}>
          <ThemedText style={styles.streakGoalName} numberOfLines={1}>
            {item.goal.title}
          </ThemedText>
          <ThemedText style={styles.streakValue}>
            {'\u{1F525}'} {item.current} päivää
          </ThemedText>
        </View>
      ))}
    </ScrollView>
  );
}

function AchievementList({
  items,
  accent,
  good,
  muted,
}: {
  items: Achievement[];
  accent: string;
  good: string;
  muted: string;
}) {
  return (
    <View style={styles.achievementList}>
      {items.map((item) => {
        const unlocked = item.current >= item.target;
        const shownCurrent = Math.min(item.current, item.target);
        return (
          <View key={item.id} style={styles.achievementRow}>
            <ThemedText style={[styles.achievementIcon, { color: unlocked ? good : accent }]}>
              {unlocked ? '\u{1F3C5}' : '\u{25CB}'}
            </ThemedText>
            <View style={styles.achievementTextWrap}>
              <ThemedText type="defaultSemiBold">{item.label}</ThemedText>
              <ThemedText style={[styles.achievementDescription, { color: muted }]}>
                {item.description}
              </ThemedText>
            </View>
            <ThemedText style={[styles.achievementProgress, { color: unlocked ? good : accent }]}>
              {shownCurrent}/{item.target}
            </ThemedText>
          </View>
        );
      })}
    </View>
  );
}

function buildMonthlyCalendarDays(
  goals: Goal[],
  checkins: Checkin[],
  monthCursor: Date,
  todayISO: string,
  goalTypeFilter: ReportGoalTypeFilter
) {
  const monthStart = startOfMonth(monthCursor);
  const gridStart = startOfWeek(monthStart);
  const days = [] as MonthlyCalendarDay[];

  for (let dayOffset = 0; dayOffset < 42; dayOffset += 1) {
    const dayDate = addDays(gridStart, dayOffset);
    const iso = toISODate(dayDate);
    const inCurrentMonth =
      dayDate.getFullYear() === monthStart.getFullYear() && dayDate.getMonth() === monthStart.getMonth();
    const isFuture = iso > todayISO;

    if (isFuture) {
      days.push({
        iso,
        dayOfMonth: dayDate.getDate(),
        inCurrentMonth,
        isToday: iso === todayISO,
        level: 'future',
        percent: null,
        expected: 0,
      });
      continue;
    }

    const stats = computeCompletionStats(goals, checkins, { start: iso, end: iso }, goalTypeFilter);
    let level: HeatLevel = 'empty';
    let percent: number | null = null;

    if (stats.expected > 0 && stats.percent > 0) {
      percent = stats.percent;
      if (stats.percent <= 50) {
        level = 'bad';
      } else if (stats.percent <= 80) {
        level = 'mid';
      } else {
        level = 'good';
      }
    }

    days.push({
      iso,
      dayOfMonth: dayDate.getDate(),
      inCurrentMonth,
      isToday: iso === todayISO,
      level,
      percent,
      expected: stats.expected,
    });
  }

  return days;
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

function addDays(date: Date, amount: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + amount);
  return next;
}

function addMonths(date: Date, amount: number) {
  const next = new Date(date.getFullYear(), date.getMonth() + amount, 1);
  return next;
}

function startOfMonth(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function startOfWeek(date: Date) {
  const cursor = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = cursor.getDay();
  const diff = (day + 6) % 7;
  cursor.setDate(cursor.getDate() - diff);
  return cursor;
}

function monthKey(date: Date) {
  return `${date.getFullYear()}-${date.getMonth() + 1}`;
}

function reportsFiltersStorageKey(userId: string) {
  return `goal-tracker:reports-filters:${REPORTS_FILTERS_STORAGE_VERSION}:${userId}`;
}

function isReportGoalTypeFilter(value: unknown): value is ReportGoalTypeFilter {
  if (typeof value !== 'string') return false;
  return REPORT_GOAL_FILTERS.some((item) => item.key === value);
}

function isReportPeriod(value: unknown): value is ReportPeriod {
  return value === 'week' || value === 'month' || value === 'year';
}

function offsetDateISO(days: number) {
  const now = new Date();
  now.setDate(now.getDate() + days);
  return toISODate(now);
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  content: {
    padding: 20,
    gap: 14,
    paddingBottom: 28,
  },
  loadingWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  titleRow: {
    gap: 4,
    marginBottom: 4,
  },
  filterBox: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  filterBoxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  filterBoxHeaderTextWrap: {
    flex: 1,
    gap: 2,
  },
  filterBoxTitle: {
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  filterBoxSubtitle: {
    fontSize: 12,
  },
  filterToggleText: {
    fontSize: 12,
    fontWeight: '700',
  },
  filterBoxBody: {
    gap: 8,
  },
  filterSectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    opacity: 0.78,
  },
  goalTypeSwitch: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  goalTypeButton: {
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  periodSwitch: {
    flexDirection: 'row',
    borderRadius: 14,
    padding: 4,
    gap: 6,
  },
  periodButton: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  statRow: {
    flexDirection: 'row',
    gap: 10,
  },
  statCard: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 12,
    gap: 4,
  },
  statTitle: {
    fontSize: 12,
    opacity: 0.72,
  },
  statPercent: {
    fontSize: 26,
    lineHeight: 30,
    fontWeight: '800',
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  cardTitle: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  highlightRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  highlightIcon: {
    width: 22,
    textAlign: 'center',
    fontSize: 16,
    lineHeight: 20,
  },
  highlightTextWrap: {
    flex: 1,
    gap: 2,
  },
  highlightTitle: {
    fontSize: 12,
    fontWeight: '700',
    opacity: 0.8,
  },
  highlightPercent: {
    fontSize: 12,
    fontWeight: '700',
  },
  monthCalendarWrap: {
    gap: 10,
    width: '100%',
  },
  monthCalendarHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  monthCalendarNavButton: {
    width: 34,
    height: 34,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthCalendarNavButtonDisabled: {
    opacity: 0.45,
  },
  monthCalendarNavText: {
    fontSize: 16,
    fontWeight: '700',
  },
  monthCalendarNavTextDisabled: {
    opacity: 0.6,
  },
  monthCalendarTitle: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  monthCalendarWeekdayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  monthCalendarWeekdayText: {
    flex: 1,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '700',
  },
  monthCalendarGrid: {
    gap: 4,
  },
  monthCalendarGridRow: {
    flexDirection: 'row',
    gap: 4,
  },
  monthCalendarCell: {
    flex: 1,
    minHeight: 40,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 6,
    justifyContent: 'center',
    alignItems: 'center',
  },
  monthCalendarCellOutsideMonth: {
    opacity: 0.52,
  },
  monthCalendarCellValue: {
    textAlign: 'center',
    width: '100%',
  },
  monthCalendarDayNumber: {
    fontSize: 11,
    fontWeight: '700',
  },
  monthCalendarTodayNumber: {
    textDecorationLine: 'underline',
  },
  monthCalendarPercent: {
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '800',
    includeFontPadding: false,
  },
  monthCalendarLegend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 3,
  },
  legendLabel: {
    fontSize: 11,
    opacity: 0.78,
  },
  streakStatsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  streakStatCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 10,
    gap: 4,
  },
  streakStatLabel: {
    fontSize: 11,
    opacity: 0.75,
  },
  streakStatValue: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '800',
  },
  streakList: {
    gap: 8,
  },
  streakListScroll: {
    width: '100%',
  },
  streakRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    minHeight: 34,
  },
  streakGoalName: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  streakValue: {
    fontSize: 13,
    fontWeight: '700',
  },
  achievementList: {
    gap: 10,
  },
  achievementRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  achievementIcon: {
    width: 20,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '800',
  },
  achievementTextWrap: {
    flex: 1,
    gap: 1,
  },
  achievementDescription: {
    fontSize: 11,
  },
  achievementProgress: {
    fontSize: 12,
    fontWeight: '800',
  },
  trendChartWrap: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 8,
    paddingBottom: 2,
  },
  trendColumn: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
  },
  trendPercent: {
    fontSize: 11,
    opacity: 0.72,
  },
  trendBarTrack: {
    width: '100%',
    maxWidth: 28,
    height: 112,
    borderRadius: 10,
    justifyContent: 'flex-end',
    overflow: 'hidden',
  },
  trendBarFill: {
    width: '100%',
    borderRadius: 10,
  },
  trendLabel: {
    fontSize: 10,
    opacity: 0.72,
  },
  insightRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
  },
  insightIcon: {
    fontSize: 17,
    lineHeight: 20,
    fontWeight: '800',
    width: 18,
    textAlign: 'center',
  },
  insightText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 19,
  },
  goalList: {
    gap: 10,
  },
  goalListScroll: {
    width: '100%',
  },
  goalRow: {
    gap: 6,
  },
  goalRowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  goalName: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
  },
  goalBarTrack: {
    height: 10,
    borderRadius: 999,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(120, 150, 185, 0.28)',
  },
  goalBarFill: {
    height: '100%',
    borderRadius: 999,
  },
  goalPercent: {
    fontSize: 12,
    fontWeight: '700',
    opacity: 0.82,
  },
  emptyText: {
    fontSize: 12,
    opacity: 0.7,
  },
});


