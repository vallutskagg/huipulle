import { useFocusEffect } from '@react-navigation/native';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Image,
  ImageBackground,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import {
  PanGestureHandler,
  State,
  type PanGestureHandlerStateChangeEvent,
} from 'react-native-gesture-handler';
import Svg, { Circle } from 'react-native-svg';

import { useAppTheme } from '@/components/app-theme-provider';
import ParallaxScrollView from '@/components/parallax-scroll-view';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { isFirebaseConfigured } from '@/lib/firebase';
import {
  automatedGoalStatus,
  deleteGoal,
  goalStatus,
  listenCheckins,
  listenGoals,
  syncGoalStatuses,
  updateGoal,
  upsertCheckin,
} from '@/lib/firestore';
import { currentDailyStreak, doneCountForGoal, expectedOccurrencesForGoal } from '@/lib/goal-math';
import type { Checkin, Goal } from '@/lib/goal-model';
import {
  deleteLocalGoal,
  listLocalCheckins,
  listLocalGoals,
  updateLocalGoal,
  upsertLocalCheckin as upsertStoredCheckin,
} from '@/lib/local-store';
import { getDailyMotivationQuote } from '@/lib/motivation-quotes';
import {
  cancelCountdownCompletionNotification,
  cancelDeadlineNotifications,
  cancelGoalReminderNotification,
  syncCountdownCompletionNotifications,
  syncDeadlineNotifications,
  syncGoalReminderNotifications,
  syncSummaryNotifications,
} from '@/lib/notifications';
import { getStoredUserName, setStoredUserName, useUserSession } from '@/lib/user';

type GoalStatus = 'done' | 'missed' | 'pending';
type GoalListView = 'active' | 'archive';
type TodaySectionMode = 'today' | 'week' | 'month' | 'year';
type ManageScope = 'today' | 'deadline' | 'countdown';
type DailyScheduleKind = 'daily_everyday' | 'daily_weekday';
type GoalListItem = {
  id: string;
  title: string;
  type: Exclude<Goal['type'], 'deadline'>;
  status: GoalStatus;
  canCheckinToday?: boolean;
  scheduleLabel?: string;
  scheduleKind?: DailyScheduleKind;
  weekdays?: number[];
};
type ManageGoalItem = {
  id: string;
  title: string;
  scheduleLabel?: string;
  scheduleKind?: DailyScheduleKind;
  weekdays?: number[];
};
type DailyGroupAccent = {
  line: string;
  text: string;
};
type SwipeGoalRowProps = {
  title: string;
  status: GoalStatus;
  isCompleted: boolean;
  dotOpacity: Animated.Value;
  showDivider: boolean;
  onSwipeYes: () => void;
  onSwipeNo: () => void;
  isDark: boolean;
};
type GroupedDailyItems<T> = {
  key: string;
  title: string;
  day: number | 'everyday';
  items: T[];
};

const HERO_RING_SIZE = 194;
const HERO_RING_STROKE_WIDTH = 14;
const HERO_RING_CENTER = HERO_RING_SIZE / 2;
const HERO_RING_RADIUS = (HERO_RING_SIZE - HERO_RING_STROKE_WIDTH) / 2;
const HERO_RING_CIRCUMFERENCE = 2 * Math.PI * HERO_RING_RADIUS;
const GOAL_TITLE_MAX_LENGTH = 64;

const flowerStagesDark = [
  require('../../assets/images/kukka1tumma.png'),
  require('../../assets/images/kukka2tumma.png'),
  require('../../assets/images/kukka3tumma.png'),
  require('../../assets/images/kukka4tumma.png'),
  require('../../assets/images/kukka5tumma.png'),
  require('../../assets/images/kukka6tumma.png'),
  require('../../assets/images/kukka7tumma.png'),
] as const;

const flowerStagesLight = [
  require('../../assets/images/kukka1vaalea.png'),
  require('../../assets/images/kukka2vaalea.png'),
  require('../../assets/images/kukka3vaalea.png'),
  require('../../assets/images/kukka4vaalea.png'),
  require('../../assets/images/kukka5vaalea.png'),
  require('../../assets/images/kukka6vaalea.png'),
  require('../../assets/images/kukka7vaalea.png'),
] as const;

export default function HomeScreen() {
  const { resolved, toggle } = useAppTheme();
  const isDark = resolved === 'dark';
  const lightSkyBlue = '#82BEEB';
  const lightCloudBlue = '#D9EDF7';
  const lightCloudWhite = '#F8F9FA';
  const lightRock = '#B4A596';
  const lightForestDeep = '#2D4632';
  const lightForestMid = '#6E9646';
  const lightForestBright = '#A5C35A';
  const mountainMist = '#46648C';
  const mountainFlag = '#A0C8FF';
  const mountainIce = '#D2E6FF';
  const heroBackgroundImage = isDark
    ? require('../../assets/images/vuori5.png')
    : require('../../assets/images/vuori6.png');
  const accentColor = isDark ? mountainFlag : lightForestDeep;
  const primaryButtonColor = isDark ? mountainMist : lightSkyBlue;
  const streakColor = isDark ? mountainIce : lightForestBright;
  const screenBackground = isDark ? '#0B1220' : lightCloudWhite;
  const cardBackground = isDark ? 'rgba(11, 20, 40, 0.88)' : 'rgba(248, 249, 250, 0.96)';
  const softCardBackground = isDark ? 'rgba(30, 50, 80, 0.66)' : 'rgba(217, 237, 247, 0.88)';
  const overlayBorder = isDark ? 'rgba(160, 200, 255, 0.34)' : 'rgba(130, 190, 235, 0.46)';
  const listCardBackground = isDark ? cardBackground : 'rgba(217, 237, 247, 0.96)';
  const listCardBorder = isDark ? 'transparent' : 'rgba(130, 190, 235, 0.62)';
  const todaySectionBorder = isDark ? 'rgba(128, 208, 255, 0.52)' : 'rgba(77, 134, 98, 0.42)';
  const deadlineSectionBorder = isDark ? 'rgba(255, 198, 114, 0.56)' : 'rgba(180, 126, 72, 0.46)';
  const countdownSectionBorder = isDark ? 'rgba(126, 236, 216, 0.54)' : 'rgba(74, 136, 147, 0.46)';
  const countdownValueBoxBg = isDark ? 'rgba(160, 200, 255, 0.96)' : '#6E9646';
  const countdownValueText = isDark ? '#122543' : '#F8F9FA';
  const countdownUnitText = isDark ? 'rgba(210, 230, 255, 0.84)' : 'rgba(45, 70, 50, 0.78)';
  const countdownMetaText = isDark ? 'rgba(210, 230, 255, 0.7)' : 'rgba(45, 70, 50, 0.64)';
  const countdownFlowerRingBorder = isDark ? 'rgba(126, 236, 216, 0.56)' : 'rgba(74, 136, 147, 0.46)';
  const countdownFlowerRingBg = isDark ? 'rgba(2, 10, 18, 0.28)' : 'rgba(255, 255, 255, 0.58)';
  const heroScrim = isDark ? 'rgba(2, 4, 10, 0.56)' : 'rgba(248, 249, 250, 0.16)';
  const heroInnerBackground = isDark ? 'rgba(11, 20, 40, 0.6)' : 'rgba(248, 249, 250, 0.8)';
  const heroInnerBorder = isDark ? 'rgba(160, 200, 255, 0.42)' : 'rgba(130, 190, 235, 0.64)';
  const deadlineInputBg = isDark ? 'rgba(2, 4, 10, 0.72)' : '#FFFFFF';
  const deadlineInputBorder = isDark ? 'rgba(160, 200, 255, 0.3)' : 'rgba(130, 190, 235, 0.45)';
  const deadlineInputText = isDark ? mountainIce : lightForestDeep;
  const deadlinePlaceholderText = isDark ? 'rgba(210, 230, 255, 0.6)' : 'rgba(45, 70, 50, 0.42)';
  const modalCardBackground = isDark ? cardBackground : 'rgba(217, 237, 247, 0.96)';
  const modalCardBorder = isDark ? 'rgba(160, 200, 255, 0.22)' : 'rgba(130, 190, 235, 0.62)';
  const modalTitleText = isDark ? '#FFFFFF' : lightForestDeep;
  const modalBodyText = isDark ? 'rgba(210, 230, 255, 0.82)' : 'rgba(45, 70, 50, 0.82)';
  const modalErrorText = isDark ? '#D2E6FF' : '#B23A3A';
  const modalPrimaryButtonText = isDark ? '#FFFFFF' : '#1E3250';
  const manageGoalItemBorder = isDark ? 'rgba(160, 200, 255, 0.34)' : 'rgba(130, 190, 235, 0.56)';
  const manageGoalItemBg = isDark ? 'rgba(11, 20, 40, 0.34)' : 'rgba(232, 244, 252, 0.9)';
  const manageGoalDeleteBorder = isDark ? '#E27676' : '#D64545';
  const dailyGroupAccentByDay: Record<number | 'everyday', DailyGroupAccent> = useMemo(
    () => ({
      everyday: {
        line: isDark ? '#66D6C2' : '#2F6F79',
        text: isDark ? '#A7F2E3' : '#2F6F79',
      },
      1: { line: isDark ? '#7CC7FF' : '#2D6FD2', text: isDark ? '#BFE5FF' : '#2D6FD2' }, // Ma
      2: { line: isDark ? '#67B9E8' : '#1C7A8B', text: isDark ? '#AADFFA' : '#1C7A8B' }, // Ti
      3: { line: isDark ? '#78D98A' : '#2F7D32', text: isDark ? '#B5F2BF' : '#2F7D32' }, // Ke
      4: { line: isDark ? '#F4CE72' : '#8A6A1E', text: isDark ? '#FFE6A6' : '#8A6A1E' }, // To
      5: { line: isDark ? '#F39D7A' : '#B45C2A', text: isDark ? '#FFC9B2' : '#B45C2A' }, // Pe
      6: { line: isDark ? '#C0A8F9' : '#6C4CC6', text: isDark ? '#DDD0FF' : '#6C4CC6' }, // La
      0: { line: isDark ? '#F0A6D2' : '#A84073', text: isDark ? '#FFCBE8' : '#A84073' }, // Su
    }),
    [isDark]
  );

  const todayISO = toISODate(new Date());
  const todayWeekday = fromISODate(todayISO).getDay();
  const weekRange = getWeekRange(todayISO);
  const monthRange = getMonthRange(todayISO);
  const yearRange = getYearRange(todayISO);
  const historyRange = useMemo(
    () => ({
      start: offsetDateISO(-370),
      end: todayISO,
    }),
    [todayISO]
  );

  const { userId, isReady: isUserSessionReady } = useUserSession();
  const [goals, setGoals] = useState<Goal[]>([]);
  const [checkins, setCheckins] = useState<Checkin[]>([]);
  const [deleteCandidate, setDeleteCandidate] = useState<{ id: string; title: string } | null>(null);
  const [isManageGoalsModalVisible, setIsManageGoalsModalVisible] = useState(false);
  const [manageScope, setManageScope] = useState<ManageScope>('today');
  const [editCandidate, setEditCandidate] = useState<{ id: string; title: string } | null>(null);
  const [editTitleValue, setEditTitleValue] = useState('');
  const [editTitleError, setEditTitleError] = useState('');
  const [fabOpen, setFabOpen] = useState(false);
  const [showOverdueDetails, setShowOverdueDetails] = useState(false);
  const [deadlineSheetGoalId, setDeadlineSheetGoalId] = useState<string | null>(null);
  const [deadlineUpdateValue, setDeadlineUpdateValue] = useState('');
  const [deadlineUpdateError, setDeadlineUpdateError] = useState('');
  const [goalListView, setGoalListView] = useState<GoalListView>('active');
  const [statusSyncBusy, setStatusSyncBusy] = useState(false);
  const [todaySectionMode, setTodaySectionMode] = useState<TodaySectionMode>('today');
  const [userName, setUserName] = useState<string | null>(null);
  const [userNameInput, setUserNameInput] = useState('');
  const [userNameError, setUserNameError] = useState('');
  const [isNameModalVisible, setIsNameModalVisible] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [lastCelebrationDay, setLastCelebrationDay] = useState<string | null>(null);
  const [showPerfectDayCelebration, setShowPerfectDayCelebration] = useState(false);
  const [celebrationAnim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    return () => {
      clearInterval(timer);
    };
  }, []);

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

  useEffect(() => {
    if (goalListView === 'active') return;
    setIsManageGoalsModalVisible(false);
    setManageScope('today');
    setEditCandidate(null);
    setEditTitleValue('');
    setEditTitleError('');
  }, [goalListView]);

  useEffect(() => {
    if (!isUserSessionReady) return;
    let isMounted = true;

    const loadUserName = async () => {
      const storedName = await getStoredUserName(userId);
      if (!isMounted) return;

      if (storedName) {
        setUserName(storedName);
        setUserNameInput(storedName);
        setIsNameModalVisible(false);
        return;
      }

      setIsNameModalVisible(true);
    };

    void loadUserName();
    return () => {
      isMounted = false;
    };
  }, [isUserSessionReady, userId]);

  useEffect(() => {
    if (!isUserSessionReady || statusSyncBusy || goals.length === 0) return;

    const goalsToUpdate = goals.filter((goal) => automatedGoalStatus(goal, todayISO) !== goalStatus(goal));
    if (goalsToUpdate.length === 0) return;

    const syncStatuses = async () => {
      setStatusSyncBusy(true);
      try {
        if (!isFirebaseConfigured) {
          await Promise.all(
            goalsToUpdate.map((goal) =>
              updateLocalGoal(userId, goal.id, { status: automatedGoalStatus(goal, todayISO) })
            )
          );
          setGoals(await listLocalGoals(userId));
          return;
        }

        await syncGoalStatuses(userId, goals, todayISO);
        setGoals((currentGoals) =>
          currentGoals.map((goal) => {
            const nextStatus = automatedGoalStatus(goal, todayISO);
            if (nextStatus === goalStatus(goal)) return goal;
            return { ...goal, status: nextStatus };
          })
        );
      } finally {
        setStatusSyncBusy(false);
      }
    };

    void syncStatuses();
  }, [goals, isUserSessionReady, statusSyncBusy, todayISO, userId]);

  const goalsWithStatus = useMemo(
    () => goals.map((goal) => ({ ...goal, status: automatedGoalStatus(goal, todayISO) })),
    [goals, todayISO]
  );

  useEffect(() => {
    if (!isUserSessionReady) return;
    const syncReminders = async () => {
      try {
        await syncGoalReminderNotifications(userId, goalsWithStatus);
        await syncSummaryNotifications(userId, goalsWithStatus, checkins, todayISO);
        await syncCountdownCompletionNotifications(userId, goalsWithStatus);
        await syncDeadlineNotifications(userId, goalsWithStatus);
      } catch (error) {
        console.warn('Failed to sync reminder notifications.', error);
      }
    };

    void syncReminders();
  }, [checkins, goalsWithStatus, isUserSessionReady, todayISO, userId]);

  const activeGoals = useMemo(
    () => goalsWithStatus.filter((goal) => (goal.status ?? 'active') === 'active'),
    [goalsWithStatus]
  );

  const archiveGoals = useMemo(
    () =>
      goalsWithStatus
        .filter((goal) => (goal.status ?? 'active') !== 'active')
        .slice()
        .sort((a, b) => a.title.localeCompare(b.title)),
    [goalsWithStatus]
  );

  const todayGoals = useMemo<GoalListItem[]>(
    () =>
      activeGoals
        .filter((goal) => goal.type !== 'deadline' && isCheckinExpected(goal, todayISO))
        .map((goal) => {
          const schedule = dailyScheduleMeta(goal);
          return {
            id: goal.id,
            title: goal.title,
            type: goal.type as GoalListItem['type'],
            status: statusForDate(goal, checkins, todayISO),
            scheduleLabel: schedule?.label,
            scheduleKind: schedule?.kind,
            weekdays: goal.type === 'daily' ? normalizeGoalWeekdays(goal.weekdays) : undefined,
          };
        }),
    [activeGoals, checkins, todayISO]
  );
  const todayMarkableGoals = useMemo(
    () => todayGoals.filter((goal) => goal.status === 'pending'),
    [todayGoals]
  );
  const areTodayGoalsFullyChecked = todayGoals.length > 0 && todayMarkableGoals.length === 0;
  const weekGoals = useMemo<GoalListItem[]>(
    () =>
      activeGoals
        .filter((goal) => goal.type === 'weekly' && isGoalActiveInRange(goal, weekRange))
        .map((goal) => ({
          id: goal.id,
          title: goal.title,
          type: 'weekly',
          status: statusForRange(goal, checkins, weekRange),
          canCheckinToday: isCheckinExpected(goal, todayISO),
        })),
    [activeGoals, checkins, todayISO, weekRange]
  );
  const weekPendingGoals = useMemo(
    () => weekGoals.filter((goal) => goal.status === 'pending'),
    [weekGoals]
  );
  const weekMarkableGoals = useMemo(
    () => weekPendingGoals.filter((goal) => goal.canCheckinToday),
    [weekPendingGoals]
  );
  const areWeekGoalsFullyChecked = weekGoals.length > 0 && weekPendingGoals.length === 0;
  const monthGoals = useMemo<GoalListItem[]>(
    () =>
      activeGoals.filter(
        (goal) => goal.type === 'monthly' && isGoalActiveInRange(goal, monthRange)
      )
      .map((goal) => ({
        id: goal.id,
        title: goal.title,
        type: 'monthly',
        status: statusForRange(goal, checkins, monthRange),
        canCheckinToday: isCheckinExpected(goal, todayISO),
      })),
    [activeGoals, checkins, monthRange, todayISO]
  );
  const monthPendingGoals = useMemo(
    () => monthGoals.filter((goal) => goal.status === 'pending'),
    [monthGoals]
  );
  const monthMarkableGoals = useMemo(
    () => monthPendingGoals.filter((goal) => goal.canCheckinToday),
    [monthPendingGoals]
  );
  const areMonthGoalsFullyChecked = monthGoals.length > 0 && monthPendingGoals.length === 0;
  const yearGoals = useMemo<GoalListItem[]>(
    () =>
      activeGoals
        .filter(
          (goal) => goal.type === 'yearly' && isGoalActiveInRange(goal, yearRange)
        )
        .map((goal) => ({
          id: goal.id,
          title: goal.title,
          type: 'yearly',
          status: statusForRange(goal, checkins, yearRange),
          canCheckinToday: isCheckinExpected(goal, todayISO),
        })),
    [activeGoals, checkins, todayISO, yearRange]
  );
  const yearPendingGoals = useMemo(
    () => yearGoals.filter((goal) => goal.status === 'pending'),
    [yearGoals]
  );
  const yearMarkableGoals = useMemo(
    () => yearPendingGoals.filter((goal) => goal.canCheckinToday),
    [yearPendingGoals]
  );
  const areYearGoalsFullyChecked = yearGoals.length > 0 && yearPendingGoals.length === 0;
  const sectionGoals = useMemo<GoalListItem[]>(() => {
    if (todaySectionMode === 'today') return todayMarkableGoals;
    if (todaySectionMode === 'week') return weekMarkableGoals;
    if (todaySectionMode === 'month') return monthMarkableGoals;
    return yearMarkableGoals;
  }, [monthMarkableGoals, todayMarkableGoals, todaySectionMode, weekMarkableGoals, yearMarkableGoals]);
  const todayDailyGroups = useMemo<GroupedDailyItems<GoalListItem>[]>(() => {
    if (todaySectionMode !== 'today') return [];
    const groups: GroupedDailyItems<GoalListItem>[] = [];
    const everydayItems = todayMarkableGoals.filter((goal) => goal.scheduleKind === 'daily_everyday');
    if (everydayItems.length > 0) {
      groups.push({
        key: 'everyday',
        title: 'Joka päivä',
        day: 'everyday',
        items: everydayItems,
      });
    }

    const weekdayItems = todayMarkableGoals.filter((goal) => goal.scheduleKind === 'daily_weekday');
    if (weekdayItems.length > 0) {
      groups.push({
        key: `weekday-${todayWeekday}`,
        title: weekdayLabelShort(todayWeekday),
        day: todayWeekday,
        items: weekdayItems,
      });
    }

    return groups;
  }, [todayMarkableGoals, todaySectionMode, todayWeekday]);
  const sectionGoalListMaxHeight = useMemo(() => {
    if (sectionGoals.length <= 5) return 0;
    const rowHeight = 74;
    const base = rowHeight * 5;
    if (todaySectionMode !== 'today') return base;
    const groupHeaderHeight = todayDailyGroups.length * 24;
    const groupDividerHeight = Math.max(todayDailyGroups.length - 1, 0) * 6;
    return base + groupHeaderHeight + groupDividerHeight;
  }, [sectionGoals.length, todayDailyGroups.length, todaySectionMode]);
  const sectionManageGoals = useMemo<GoalListItem[]>(() => {
    if (todaySectionMode === 'today') return todayGoals;
    if (todaySectionMode === 'week') return weekGoals;
    if (todaySectionMode === 'month') return monthGoals;
    return yearGoals;
  }, [monthGoals, todayGoals, todaySectionMode, weekGoals, yearGoals]);
  const sectionTitle = useMemo(() => {
    if (todaySectionMode === 'today') return 'TÄNÄÄN';
    if (todaySectionMode === 'week') return 'VIIKKO';
    if (todaySectionMode === 'month') return 'KUUKAUSI';
    return 'VUOSI';
  }, [todaySectionMode]);
  const sectionEmptyText = useMemo(() => {
    if (todaySectionMode === 'today') {
      if (areTodayGoalsFullyChecked) return 'Ei päivittäisiä tavoitteita merkattavana';
      return 'Tänään ei vielä tavoitteita';
    }
    if (todaySectionMode === 'week') {
      if (weekGoals.length === 0) return 'Viikkotavoitteita ei vielä ole';
      return 'Ei viikoittaisia tavoitteita merkattavana';
    }
    if (todaySectionMode === 'month') {
      if (monthGoals.length === 0) return 'Kuukausitavoitteita ei vielä ole';
      return 'Ei kuukausittaisia tavoitteita merkattavana';
    }
    if (yearGoals.length === 0) return 'Vuositavoitteita ei vielä ole';
    return 'Ei vuosittaisia tavoitteita merkattavana';
  }, [
    monthGoals.length,
    areTodayGoalsFullyChecked,
    weekGoals.length,
    yearGoals.length,
    todaySectionMode,
  ]);
  const sectionCompletionNotice = useMemo(() => {
    if (todaySectionMode === 'today' && areTodayGoalsFullyChecked) {
      return 'Päivittäiset tavoitteet merkitty.';
    }
    if (todaySectionMode === 'week' && areWeekGoalsFullyChecked) {
      return 'Viikoittaiset tavoitteet merkitty.';
    }
    if (todaySectionMode === 'month' && areMonthGoalsFullyChecked) {
      return 'Kuukausittaiset tavoitteet merkitty.';
    }
    if (todaySectionMode === 'year' && areYearGoalsFullyChecked) {
      return 'Vuosittaiset tavoitteet merkitty.';
    }
    return null;
  }, [
    areMonthGoalsFullyChecked,
    areTodayGoalsFullyChecked,
    areWeekGoalsFullyChecked,
    areYearGoalsFullyChecked,
    todaySectionMode,
  ]);
  const sectionGoalType = useMemo<Goal['type']>(() => {
    if (todaySectionMode === 'today') return 'daily';
    if (todaySectionMode === 'week') return 'weekly';
    if (todaySectionMode === 'month') return 'monthly';
    return 'yearly';
  }, [todaySectionMode]);
  const cycleTodaySectionMode = useCallback(() => {
    setTodaySectionMode((current) => {
      if (current === 'today') return 'week';
      if (current === 'week') return 'month';
      if (current === 'month') return 'year';
      return 'today';
    });
  }, []);
  const handleOpenManageGoals = useCallback((scope: ManageScope = 'today') => {
    setManageScope(scope);
    setIsManageGoalsModalVisible(true);
  }, []);
  const handleCloseManageGoals = useCallback(() => {
    setIsManageGoalsModalVisible(false);
    setManageScope('today');
  }, []);
  const handleCloseEditGoal = useCallback(() => {
    setEditCandidate(null);
    setEditTitleValue('');
    setEditTitleError('');
  }, []);

  const deadlineGoals = useMemo(
    () =>
      activeGoals
        .filter((goal) => goal.type === 'deadline' && !isCountdownGoal(goal))
        .slice()
        .sort((a, b) => (a.deadline ?? '9999-12-31').localeCompare(b.deadline ?? '9999-12-31')),
    [activeGoals]
  );
  const countdownGoals = useMemo(
    () =>
      activeGoals
        .filter((goal) => goal.type === 'deadline' && isCountdownGoal(goal))
        .slice()
        .sort((a, b) => (a.deadline ?? '9999-12-31').localeCompare(b.deadline ?? '9999-12-31')),
    [activeGoals]
  );
  const countdownCards = useMemo(
    () =>
      countdownGoals.map((goal) => ({
        goal,
        state: countdownState(goal, nowMs),
      })),
    [countdownGoals, nowMs]
  );
  const manageGoals = useMemo<ManageGoalItem[]>(() => {
    if (manageScope === 'deadline') {
      return deadlineGoals.map((goal) => ({ id: goal.id, title: goal.title }));
    }
    if (manageScope === 'countdown') {
      return countdownGoals.map((goal) => ({ id: goal.id, title: goal.title }));
    }
    if (todaySectionMode === 'today') {
      return activeGoals
        .filter((goal) => goal.type === 'daily')
        .map((goal) => {
          const weekdays = normalizeGoalWeekdays(goal.weekdays);
          const schedule = dailyScheduleMeta(goal);
          return {
            id: goal.id,
            title: goal.title,
            scheduleLabel: schedule?.label,
            scheduleKind: schedule?.kind,
            weekdays,
          };
        });
    }
    return sectionManageGoals.map((goal) => ({
      id: goal.id,
      title: goal.title,
      scheduleLabel: goal.scheduleLabel,
      scheduleKind: goal.scheduleKind,
      weekdays: goal.weekdays,
    }));
  }, [activeGoals, countdownGoals, deadlineGoals, manageScope, sectionManageGoals, todaySectionMode]);
  const shouldGroupManageDailyGoals = manageScope === 'today' && todaySectionMode === 'today';
  const manageDailyGroups = useMemo<GroupedDailyItems<ManageGoalItem>[]>(() => {
    if (!shouldGroupManageDailyGoals) return [];

    const groups: GroupedDailyItems<ManageGoalItem>[] = [];
    const everydayItems = manageGoals.filter((goal) => !goal.weekdays || goal.weekdays.length === 0);
    if (everydayItems.length > 0) {
      groups.push({
        key: 'everyday',
        title: 'Joka päivä',
        day: 'everyday',
        items: everydayItems,
      });
    }

    const byWeekdaySignature = new Map<string, ManageGoalItem[]>();
    manageGoals.forEach((goal) => {
      const weekdays = goal.weekdays ?? [];
      if (weekdays.length === 0) return;
      const key = weekdays.join(',');
      const existing = byWeekdaySignature.get(key);
      if (existing) {
        existing.push(goal);
      } else {
        byWeekdaySignature.set(key, [goal]);
      }
    });

    const scheduleGroups = Array.from(byWeekdaySignature.entries())
      .map(([key, items]) => {
        const weekdays = key
          .split(',')
          .map((value) => Number(value))
          .filter((value) => Number.isInteger(value) && value >= 0 && value <= 6);
        const normalized = normalizeGoalWeekdays(weekdays);
        const day = normalized[0] ?? 1;
        return {
          key: `weekday-${key}`,
          title: weekdaysShortLabel(normalized),
          day,
          items,
        } satisfies GroupedDailyItems<ManageGoalItem>;
      })
      .sort((a, b) => weekdaySortOrder(a.day) - weekdaySortOrder(b.day) || a.title.localeCompare(b.title));

    groups.push(...scheduleGroups);
    return groups;
  }, [manageGoals, shouldGroupManageDailyGoals]);
  const manageModalTitle = useMemo(() => {
    if (manageScope === 'deadline') return 'Muokkaa deadlineja';
    if (manageScope === 'countdown') return 'Muokkaa countdownia';
    return `Muokkaa tavoitteita (${sectionTitle})`;
  }, [manageScope, sectionTitle]);
  const manageEmptyText = useMemo(() => {
    if (manageScope === 'deadline') return 'Ei deadline-tavoitteita vielä.';
    if (manageScope === 'countdown') return 'Ei countdown-tavoitteita vielä.';
    if (todaySectionMode === 'today') return 'Päivittäisiä tavoitteita ei vielä ole.';
    return sectionEmptyText;
  }, [manageScope, sectionEmptyText, todaySectionMode]);
  const handleOpenEditGoal = useCallback((goalId: string) => {
    const goal = manageGoals.find((item) => item.id === goalId);
    if (!goal) return;
    setEditCandidate({ id: goal.id, title: goal.title });
    setEditTitleValue(goal.title);
    setEditTitleError('');
  }, [manageGoals]);

  const todayStats = useMemo(
    () => completionStats(activeGoals, checkins, { start: todayISO, end: todayISO }),
    [activeGoals, checkins, todayISO]
  );
  const weeklyStats = useMemo(
    () => completionStats(activeGoals.filter((goal) => goal.type === 'weekly'), checkins, weekRange),
    [activeGoals, checkins, weekRange]
  );
  const monthlyStats = useMemo(
    () => completionStats(activeGoals.filter((goal) => goal.type === 'monthly'), checkins, monthRange),
    [activeGoals, checkins, monthRange]
  );
  const heroRingTrackColor = isDark ? 'rgba(210, 230, 255, 0.28)' : lightRock;
  const heroRingProgressColor = isDark ? mountainFlag : lightForestMid;
  const safeTodayPercent = Number.isFinite(todayStats.percent) ? Math.max(0, Math.min(todayStats.percent, 100)) : 0;
  const heroProgressOffset = HERO_RING_CIRCUMFERENCE * (1 - safeTodayPercent / 100);
  const celebrationBg = isDark ? 'rgba(59, 180, 122, 0.34)' : 'rgba(110, 150, 70, 0.24)';
  const celebrationBorder = isDark ? 'rgba(141, 255, 194, 0.72)' : 'rgba(77, 134, 98, 0.54)';
  const celebrationScale = celebrationAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.94, 1],
  });
  const celebrationTranslateY = celebrationAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-6, 0],
  });
  const bestStreak = useMemo(
    () =>
      Math.max(
        0,
        ...activeGoals
          .filter((goal) => goal.type === 'daily')
          .map((goal) => currentDailyStreak(goal, checkins, todayISO))
      ),
    [activeGoals, checkins, todayISO]
  );
  const greetingNameText = userName ? `Hei! ${userName}` : 'Hei!';
  const greetingTitleScale = useMemo(() => {
    const nameLength = userName?.length ?? 0;
    if (nameLength >= 14) return { fontSize: 20, lineHeight: 24 };
    if (nameLength >= 10) return { fontSize: 24, lineHeight: 30 };
    if (nameLength >= 7) return { fontSize: 27, lineHeight: 33 };
    return null;
  }, [userName]);
  const dailyMotivation = useMemo(() => {
    if (!userName) return 'Anna nimesi, niin saat päivän motivaation.';
    return getDailyMotivationQuote(todayISO, `${userId}:${userName}`);
  }, [todayISO, userId, userName]);

  useEffect(() => {
    if (safeTodayPercent < 100) {
      setShowPerfectDayCelebration(false);
      return;
    }
    if (lastCelebrationDay === todayISO) return;

    setLastCelebrationDay(todayISO);
    setShowPerfectDayCelebration(true);
    celebrationAnim.stopAnimation();
    celebrationAnim.setValue(0);

    Animated.sequence([
      Animated.timing(celebrationAnim, {
        toValue: 1,
        duration: 260,
        useNativeDriver: true,
      }),
      Animated.delay(2200),
      Animated.timing(celebrationAnim, {
        toValue: 0,
        duration: 460,
        useNativeDriver: true,
      }),
    ]).start(({ finished }) => {
      if (finished) {
        setShowPerfectDayCelebration(false);
      }
    });
  }, [celebrationAnim, lastCelebrationDay, safeTodayPercent, todayISO]);

  const overdueDeadlines = useMemo(
    () => deadlineGoals.filter((goal) => deadlineState(goal, todayISO).isOverdue),
    [deadlineGoals, todayISO]
  );

  const selectedDeadlineGoal = useMemo(
    () =>
      deadlineSheetGoalId
        ? deadlineGoals.find((goal) => goal.id === deadlineSheetGoalId) ?? null
        : null,
    [deadlineGoals, deadlineSheetGoalId]
  );

  const handleCheckin = useCallback(
    async (goalId: string, status: Checkin['status']) => {
      if (!isFirebaseConfigured) {
        await upsertStoredCheckin(userId, goalId, todayISO, status);
        setCheckins(await listLocalCheckins(userId, historyRange));
        return;
      }
      await upsertCheckin(userId, goalId, todayISO, status);
    },
    [historyRange, todayISO, userId]
  );
  const goalDotOpacityRef = useRef<Record<string, Animated.Value>>({});
  const [goalDotPreviewStatus, setGoalDotPreviewStatus] = useState<Partial<Record<string, Checkin['status']>>>({});

  const getGoalDotOpacity = useCallback((goalId: string) => {
    if (!goalDotOpacityRef.current[goalId]) {
      goalDotOpacityRef.current[goalId] = new Animated.Value(1);
    }
    return goalDotOpacityRef.current[goalId];
  }, []);

  useEffect(() => {
    const activeGoalIds = new Set(sectionGoals.map((goal) => goal.id));
    setGoalDotPreviewStatus((prev) => {
      let changed = false;
      const next = { ...prev };
      Object.keys(next).forEach((goalId) => {
        if (!activeGoalIds.has(goalId)) {
          delete next[goalId];
          changed = true;
        }
      });
      return changed ? next : prev;
    });
    Object.keys(goalDotOpacityRef.current).forEach((goalId) => {
      if (!activeGoalIds.has(goalId)) {
        delete goalDotOpacityRef.current[goalId];
      }
    });
  }, [sectionGoals]);

  const handleDonePress = useCallback(
    (goalId: string) => {
      setGoalDotPreviewStatus((prev) => ({ ...prev, [goalId]: 'done' }));
      void handleCheckin(goalId, 'done');
      const opacity = getGoalDotOpacity(goalId);
      opacity.stopAnimation();
      opacity.setValue(1);
      Animated.timing(opacity, {
        toValue: 0,
        duration: 180,
        useNativeDriver: true,
      }).start();
    },
    [getGoalDotOpacity, handleCheckin]
  );

  const handleMissedPress = useCallback(
    (goalId: string) => {
      setGoalDotPreviewStatus((prev) => ({ ...prev, [goalId]: 'missed' }));
      void handleCheckin(goalId, 'missed');
      const opacity = getGoalDotOpacity(goalId);
      opacity.stopAnimation();
      opacity.setValue(1);
      Animated.timing(opacity, {
        toValue: 0,
        duration: 120,
        useNativeDriver: true,
      }).start();
    },
    [getGoalDotOpacity, handleCheckin]
  );

  const goalDotStatusFor = useCallback(
    (goal: GoalListItem) => goalDotPreviewStatus[goal.id] ?? goal.status,
    [goalDotPreviewStatus]
  );

  const handleDeleteGoal = (goalId: string, title: string) => {
    setDeleteCandidate({ id: goalId, title });
  };

  const handleConfirmDeleteGoal = async () => {
    if (!deleteCandidate) return;
    const goalId = deleteCandidate.id;
    setDeleteCandidate(null);
    if (editCandidate?.id === goalId) {
      setEditCandidate(null);
      setEditTitleValue('');
      setEditTitleError('');
    }
    await cancelGoalReminderNotification(userId, goalId);
    await cancelCountdownCompletionNotification(userId, goalId);
    await cancelDeadlineNotifications(userId, goalId);

    if (!isFirebaseConfigured) {
      await deleteLocalGoal(userId, goalId);
      await loadLocalData();
      if (deadlineSheetGoalId === goalId) {
        setDeadlineSheetGoalId(null);
        setDeadlineUpdateValue('');
        setDeadlineUpdateError('');
      }
      return;
    }

    await deleteGoal(userId, goalId);
  };

  const handleOpenDeadlineModal = (goalId: string) => {
    setDeadlineSheetGoalId(goalId);
    setDeadlineUpdateValue('');
    setDeadlineUpdateError('');
  };

  const handleCloseDeadlineModal = () => {
    setDeadlineSheetGoalId(null);
    setDeadlineUpdateValue('');
    setDeadlineUpdateError('');
  };

  const handleUpdateDeadlineProgress = async () => {
    if (!selectedDeadlineGoal || selectedDeadlineGoal.type !== 'deadline') return;

    const raw = deadlineUpdateValue.replace(',', '.').trim();
    const parsed = Number(raw);
    if (raw.length === 0 || Number.isNaN(parsed) || parsed <= 0) {
      setDeadlineUpdateError('Anna kelvollinen positiivinen arvo.');
      return;
    }

    const current = selectedDeadlineGoal.currentValue ?? 0;
    const nextValue = current + parsed;
    const target = selectedDeadlineGoal.targetValue ?? 0;
    const nextStatus = target > 0 && nextValue >= target ? 'completed' : 'active';

    const patch: Partial<Omit<Goal, 'id'>> = {
      currentValue: nextValue,
      status: nextStatus,
    };

    if (!isFirebaseConfigured) {
      await updateLocalGoal(userId, selectedDeadlineGoal.id, patch);
      setGoals(await listLocalGoals(userId));
      handleCloseDeadlineModal();
      return;
    }

    await updateGoal(userId, selectedDeadlineGoal.id, patch);
    handleCloseDeadlineModal();
  };

  const handleExtendDeadline = async () => {
    if (!selectedDeadlineGoal || selectedDeadlineGoal.type !== 'deadline') return;

    const baseDate =
      selectedDeadlineGoal.deadline && selectedDeadlineGoal.deadline > todayISO
        ? selectedDeadlineGoal.deadline
        : todayISO;
    const newDeadline = toISODate(addDays(fromISODate(baseDate), 30));

    const patch: Partial<Omit<Goal, 'id'>> = {
      deadline: newDeadline,
      status: 'active',
    };

    if (!isFirebaseConfigured) {
      await updateLocalGoal(userId, selectedDeadlineGoal.id, patch);
      setGoals(await listLocalGoals(userId));
      handleCloseDeadlineModal();
      return;
    }

    await updateGoal(userId, selectedDeadlineGoal.id, patch);
    handleCloseDeadlineModal();
  };

  const handleSaveEditedGoal = async () => {
    if (!editCandidate) return;
    const trimmedTitle = editTitleValue.trim();
    if (!trimmedTitle) {
      setEditTitleError('Anna tavoitteelle nimi.');
      return;
    }

    const patch: Partial<Omit<Goal, 'id'>> = { title: trimmedTitle };
    if (!isFirebaseConfigured) {
      await updateLocalGoal(userId, editCandidate.id, patch);
      setGoals(await listLocalGoals(userId));
      handleCloseEditGoal();
      return;
    }

    await updateGoal(userId, editCandidate.id, patch);
    handleCloseEditGoal();
  };

  const handleFabAction = (action: 'reports' | 'notifications') => {
    setFabOpen(false);
    if (action === 'reports') {
      router.push('/reports');
      return;
    }
    if (action === 'notifications') {
      router.push('/notifications');
      return;
    }
  };

  const handleSaveUserName = async () => {
    const trimmed = userNameInput.trim();
    if (!trimmed) {
      setUserNameError('Anna nimi jatkaaksesi.');
      return;
    }

    setUserNameError('');
    await setStoredUserName(trimmed, userId);
    setUserName(trimmed);
    setIsNameModalVisible(false);
  };

  const renderSectionGoalRow = (goal: GoalListItem, index: number, total: number) => {
    const displayStatus = goalDotStatusFor(goal);

    return (
      <SwipeGoalRow
        key={goal.id}
        title={goal.title}
        status={displayStatus}
        isCompleted={goal.status !== 'pending'}
        dotOpacity={getGoalDotOpacity(goal.id)}
        showDivider={index < total - 1}
        onSwipeYes={() => handleDonePress(goal.id)}
        onSwipeNo={() => handleMissedPress(goal.id)}
        isDark={isDark}
      />
    );
  };

  const renderManageGoalRow = (goal: ManageGoalItem) => (
    <View
      key={goal.id}
      style={styles.manageGoalRow}>
      <Pressable
        style={[
          styles.manageGoalTitlePressable,
          { borderColor: manageGoalItemBorder, backgroundColor: manageGoalItemBg },
        ]}
        onPress={() => handleOpenEditGoal(goal.id)}>
        <ThemedText type="defaultSemiBold" style={{ color: modalTitleText }}>{goal.title}</ThemedText>
      </Pressable>
      <Pressable
        style={[styles.manageGoalDeleteIconButton, { borderColor: manageGoalDeleteBorder }]}
        onPress={() => handleDeleteGoal(goal.id, goal.title)}>
        <ThemedText style={styles.manageGoalDeleteIconText}>x</ThemedText>
      </Pressable>
    </View>
  );

  if (!isUserSessionReady) {
    return (
      <View style={[styles.screen, { backgroundColor: screenBackground, justifyContent: 'center', alignItems: 'center' }]}>
        <ThemedText style={styles.mutedText}>Valmistellaan käyttäjätiliä...</ThemedText>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: screenBackground }]}>
      <ParallaxScrollView
        headerHeight={530}
        headerBackgroundColor={{ light: lightCloudBlue, dark: '#0B1428' }}
        contentBackgroundColor={{ light: lightCloudWhite, dark: '#0B1220' }}
        headerImage={
          <ImageBackground
            source={heroBackgroundImage}
            style={styles.heroBackground}
            imageStyle={styles.heroBackgroundImage}>
            <View style={[styles.heroScrim, { backgroundColor: heroScrim }]} />
            <View style={styles.heroShell}>
              <View style={styles.heroTopRow}>
                <View style={styles.heroTopTextWrap}>
                  <View style={styles.heroGreetingRow}>
                    <ThemedText
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      style={[styles.heroGreeting, greetingTitleScale]}>
                      {greetingNameText}
                    </ThemedText>
                    <ThemedText style={styles.heroGreetingEmoji}>{'\u{1F44B}'}</ThemedText>
                  </View>
                  <ThemedText style={styles.heroDate}>{formatFinnishDate(todayISO)}</ThemedText>
                </View>
                <Pressable
                  style={[
                    styles.themeToggle,
                    {
                      borderColor: overlayBorder,
                      backgroundColor: isDark ? 'rgba(11, 20, 40, 0.5)' : 'rgba(248, 249, 250, 0.8)',
                    },
                  ]}
                  onPress={toggle}>
                  <ThemedText style={[styles.themeToggleText, { color: isDark ? '#FFFFFF' : lightForestDeep }]}>
                    {isDark ? 'Vaalea teema' : 'Tumma teema'}
                  </ThemedText>
                </Pressable>
              </View>
              {showPerfectDayCelebration ? (
                <Animated.View
                  style={[
                    styles.heroCelebrationBanner,
                    {
                      backgroundColor: celebrationBg,
                      borderColor: celebrationBorder,
                      opacity: celebrationAnim,
                      transform: [{ scale: celebrationScale }, { translateY: celebrationTranslateY }],
                    },
                  ]}>
                  <ThemedText style={[styles.heroCelebrationText, { color: isDark ? '#E6FFF2' : lightForestDeep }]}>
                    {'\u{1F389}'} Täydellinen päivä! 100 %
                  </ThemedText>
                </Animated.View>
              ) : null}

              <View style={styles.heroRingWrap}>
                <View style={[styles.heroRingOuter, { borderColor: heroRingTrackColor }]}>
                  <View pointerEvents="none" style={styles.heroRingSvgWrap}>
                    <Svg width={HERO_RING_SIZE} height={HERO_RING_SIZE}>
                      <Circle
                        cx={HERO_RING_CENTER}
                        cy={HERO_RING_CENTER}
                        r={HERO_RING_RADIUS}
                        stroke={heroRingTrackColor}
                        strokeWidth={HERO_RING_STROKE_WIDTH}
                        fill="none"
                      />
                      <Circle
                        cx={HERO_RING_CENTER}
                        cy={HERO_RING_CENTER}
                        r={HERO_RING_RADIUS}
                        stroke={heroRingProgressColor}
                        strokeWidth={HERO_RING_STROKE_WIDTH}
                        strokeLinecap="round"
                        strokeDasharray={[HERO_RING_CIRCUMFERENCE, HERO_RING_CIRCUMFERENCE]}
                        strokeDashoffset={heroProgressOffset}
                        rotation={-90}
                        originX={HERO_RING_CENTER}
                        originY={HERO_RING_CENTER}
                        fill="none"
                      />
                    </Svg>
                  </View>
                  <View
                    style={[
                      styles.heroRingInner,
                      {
                        backgroundColor: heroInnerBackground,
                        borderColor: heroInnerBorder,
                      },
                  ]}>
                    <ThemedText style={[styles.heroPercent, { color: accentColor }]}>
                      {safeTodayPercent}%
                    </ThemedText>
                  </View>
                </View>
              </View>

              <View style={styles.heroStatsRow}>
                <View
                  style={[
                    styles.heroStatCard,
                    { backgroundColor: softCardBackground, borderColor: overlayBorder },
                  ]}>
                  <ThemedText style={[styles.heroStatValue, { color: streakColor }]}>
                    {'\u{1F525}'} {bestStreak} päivää
                  </ThemedText>
                  <ThemedText style={styles.heroStatLabel}>Putki</ThemedText>
                </View>
                <View
                  style={[
                    styles.heroStatCard,
                    { backgroundColor: softCardBackground, borderColor: overlayBorder },
                  ]}>
                  <ThemedText style={styles.heroStatValue}>
                    {'\u{1F4C5}'} {weeklyStats.done}/{weeklyStats.expected}
                  </ThemedText>
                  <ThemedText style={styles.heroStatLabel}>Viikko</ThemedText>
                </View>
                <View
                  style={[
                    styles.heroStatCard,
                    { backgroundColor: softCardBackground, borderColor: overlayBorder },
                  ]}>
                  <ThemedText style={styles.heroStatValue}>
                    {'\u{1F5D3}'} {monthlyStats.done}/{monthlyStats.expected}
                  </ThemedText>
                  <ThemedText style={styles.heroStatLabel}>Kuukausi</ThemedText>
                </View>
              </View>
              <View style={[styles.motivationCard, { backgroundColor: softCardBackground, borderColor: overlayBorder }]}>
                <ThemedText style={styles.motivationLabel}>Päivän motivaatio</ThemedText>
                <ThemedText style={styles.motivationText}>{dailyMotivation}</ThemedText>
              </View>
            </View>
          </ImageBackground>
        }>
        <View style={styles.goalTabRow}>
          <Pressable
            style={[
              styles.goalTabButton,
              { backgroundColor: isDark ? 'rgba(11, 20, 40, 0.34)' : 'rgba(248, 249, 250, 0.82)', borderColor: overlayBorder },
              goalListView === 'active' && { backgroundColor: primaryButtonColor },
            ]}
            onPress={() => setGoalListView('active')}>
            <ThemedText
              style={[
                styles.goalTabText,
                { color: isDark ? '#A0C8FF' : lightForestDeep },
                goalListView === 'active' && styles.goalTabTextActive,
                goalListView === 'active' && { color: isDark ? '#FFFFFF' : lightForestDeep },
              ]}>
              Aktiiviset
            </ThemedText>
          </Pressable>
          <Pressable
            style={[
              styles.goalTabButton,
              { backgroundColor: isDark ? 'rgba(11, 20, 40, 0.34)' : 'rgba(248, 249, 250, 0.82)', borderColor: overlayBorder },
              goalListView === 'archive' && { backgroundColor: primaryButtonColor },
            ]}
            onPress={() => setGoalListView('archive')}>
            <ThemedText
              style={[
                styles.goalTabText,
                { color: isDark ? '#A0C8FF' : lightForestDeep },
                goalListView === 'archive' && styles.goalTabTextActive,
                goalListView === 'archive' && { color: isDark ? '#FFFFFF' : lightForestDeep },
              ]}>
              Arkisto
            </ThemedText>
          </Pressable>
        </View>
        {goalListView === 'active' ? (
          <>
        <View style={styles.sectionBlock}>
          <SectionTitle
            title={sectionTitle}
            onPress={cycleTodaySectionMode}
          />
          <ThemedView
            style={[
              styles.todayCard,
              styles.sectionPanel,
              {
                backgroundColor: listCardBackground,
                borderColor: todaySectionBorder,
              },
            ]}>
            {sectionGoals.length > 0 ? (
              <>
                <ScrollView
                  style={[
                    styles.sectionGoalsScroll,
                    sectionGoals.length > 5 && sectionGoalListMaxHeight > 0
                      ? { maxHeight: sectionGoalListMaxHeight }
                      : null,
                  ]}
                  contentContainerStyle={styles.sectionGoalsScrollContent}
                  nestedScrollEnabled
                  scrollEnabled={sectionGoals.length > 5}
                  showsVerticalScrollIndicator={sectionGoals.length > 5}>
                  {todaySectionMode === 'today' ? (
                    <View style={styles.todayGoalGroups}>
                      {todayDailyGroups.map((group, groupIndex) => {
                        const accent = dailyGroupAccentByDay[group.day] ?? dailyGroupAccentByDay.everyday;
                        return (
                          <View key={group.key}>
                            <View style={[styles.todayGoalGroup, { borderLeftColor: accent.line }]}>
                              <View style={styles.todayGoalGroupHeader}>
                                <View style={[styles.todayGoalGroupDot, { backgroundColor: accent.line }]} />
                                <ThemedText style={[styles.todayGoalGroupTitle, { color: accent.text }]}>
                                  {group.title}
                                </ThemedText>
                              </View>
                              {group.items.map((goal, index) =>
                                renderSectionGoalRow(goal, index, group.items.length)
                              )}
                            </View>
                            {groupIndex < todayDailyGroups.length - 1 ? (
                              <View style={[styles.todayGoalGroupDividerLine, { borderColor: overlayBorder }]} />
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  ) : (
                    sectionGoals.map((goal, index) => renderSectionGoalRow(goal, index, sectionGoals.length))
                  )}
                </ScrollView>
                <View style={styles.sectionActionRow}>
                  <Pressable
                    style={[styles.addGoalInlineButton, { borderColor: overlayBorder }]}
                    onPress={() =>
                      router.push({
                        pathname: '/new-goal',
                        params: { type: sectionGoalType },
                      })
                    }>
                    <ThemedText style={[styles.addGoalInlineText, { color: isDark ? '#D2E6FF' : lightForestDeep }]}>+ Lisää tavoite</ThemedText>
                  </Pressable>
                  <Pressable
                    style={[styles.addGoalInlineButton, { borderColor: overlayBorder }]}
                    onPress={() => handleOpenManageGoals()}>
                    <ThemedText style={[styles.addGoalInlineText, { color: isDark ? '#D2E6FF' : lightForestDeep }]}>Muokkaa</ThemedText>
                  </Pressable>
                </View>
              </>
            ) : (
              <View style={styles.emptyTodayState}>
                {sectionCompletionNotice ? (
                  <ThemedText
                    type="defaultSemiBold"
                    style={[styles.sectionCompletionNotice, { color: isDark ? '#8DFFC2' : lightForestDeep }]}>
                    {sectionCompletionNotice}
                  </ThemedText>
                ) : null}
                <ThemedText type="defaultSemiBold">{sectionEmptyText}</ThemedText>
                <View style={styles.sectionActionRow}>
                  <Pressable
                    style={[styles.addGoalInlineButton, { borderColor: overlayBorder }]}
                    onPress={() =>
                      router.push({
                        pathname: '/new-goal',
                        params: { type: sectionGoalType },
                      })
                    }>
                    <ThemedText style={[styles.addGoalInlineText, { color: isDark ? '#D2E6FF' : lightForestDeep }]}>+ Lisää tavoite</ThemedText>
                  </Pressable>
                  <Pressable
                    style={[styles.addGoalInlineButton, { borderColor: overlayBorder }]}
                    onPress={() => handleOpenManageGoals()}>
                    <ThemedText style={[styles.addGoalInlineText, { color: isDark ? '#D2E6FF' : lightForestDeep }]}>Muokkaa</ThemedText>
                  </Pressable>
                </View>
              </View>
            )}
          </ThemedView>
        </View>

        {overdueDeadlines.length > 0 ? (
          <View style={styles.sectionBlock}>
            <ThemedView style={[styles.alertCard, { backgroundColor: isDark ? 'rgba(30, 50, 80, 0.84)' : 'rgba(210, 230, 255, 0.9)' }]}>
              <View style={styles.alertTopRow}>
                <ThemedText style={styles.alertText}>Varoitus: {overdueDeadlines.length} tavoitetta myöhässä</ThemedText>
                <Pressable style={styles.alertAction} onPress={() => setShowOverdueDetails((prev) => !prev)}>
                  <ThemedText style={styles.alertActionText}>{showOverdueDetails ? 'Piilota' : 'Näytä'}</ThemedText>
                </Pressable>
              </View>
              {showOverdueDetails ? (
                <View style={styles.alertDetails}>
                  {overdueDeadlines.map((goal) => (
                    <ThemedText key={goal.id} style={styles.alertDetailText}>
                      - {goal.title}
                    </ThemedText>
                  ))}
                </View>
              ) : null}
            </ThemedView>
          </View>
        ) : null}

        <View style={styles.sectionBlock}>
          <SectionTitle title="DEADLINET" pill />
          <ThemedView
            style={[
              styles.timelineCard,
              styles.sectionPanel,
              {
                backgroundColor: listCardBackground,
                borderColor: deadlineSectionBorder,
              },
            ]}>
            {deadlineGoals.length > 0 ? (
              deadlineGoals.map((goal, index) => {
                const state = deadlineState(goal, todayISO);
                return (
                  <Pressable
                    key={goal.id}
                    style={[styles.timelineRow, index < deadlineGoals.length - 1 && styles.timelineRowDivider]}
                    onPress={() => handleOpenDeadlineModal(goal.id)}>
                    <View style={styles.timelineMarkerColumn}>
                      <View
                        style={[
                          styles.timelineDot,
                          state.isOverdue && styles.timelineDotOverdue,
                          state.isCompleted && styles.timelineDotDone,
                        ]}
                      />
                      {index < deadlineGoals.length - 1 ? <View style={styles.timelineLine} /> : null}
                    </View>
                    <View style={styles.timelineContent}>
                      <ThemedText style={styles.timelineWhen}>{deadlineTimelineLabel(goal, todayISO)}</ThemedText>
                      <ThemedText type="defaultSemiBold">{goal.title}</ThemedText>
                      <ThemedText style={styles.mutedText}>{formatProgress(goal)}</ThemedText>
                      <ThemedText
                        style={[
                          styles.timelineState,
                          state.isOverdue && styles.timelineStateOverdue,
                          state.isCompleted && styles.timelineStateDone,
                        ]}>
                        {state.stateLabel}
                      </ThemedText>
                    </View>
                  </Pressable>
                );
              })
            ) : (
              <ThemedText style={styles.mutedText}>Ei deadline-tavoitteita vielä.</ThemedText>
            )}
            <View style={styles.sectionActionRow}>
              <Pressable
                style={[styles.addGoalInlineButton, { borderColor: overlayBorder }]}
                onPress={() => router.push('/new-goal?mode=deadline')}>
                <ThemedText style={[styles.addGoalInlineText, { color: isDark ? '#D2E6FF' : lightForestDeep }]}>
                  + Lisää deadline
                </ThemedText>
              </Pressable>
              <Pressable
                style={[styles.addGoalInlineButton, { borderColor: overlayBorder }]}
                onPress={() => handleOpenManageGoals('deadline')}>
                <ThemedText style={[styles.addGoalInlineText, { color: isDark ? '#D2E6FF' : lightForestDeep }]}>
                  Muokkaa
                </ThemedText>
              </Pressable>
            </View>
          </ThemedView>
        </View>

        <View style={styles.sectionBlock}>
          <SectionTitle title="COUNTDOWNIT" pill />
          <ThemedView
            style={[
              styles.countdownCard,
              styles.sectionPanel,
              {
                backgroundColor: listCardBackground,
                borderColor: countdownSectionBorder,
              },
            ]}>
            {countdownCards.length > 0 ? (
              countdownCards.map((item, index) => {
                const flowerImage = getCountdownFlowerImage(isDark, item.state.flowerStage);
                return (
                  <View
                    key={item.goal.id}
                    style={[
                      styles.countdownRow,
                      index < countdownCards.length - 1 && styles.timelineRowDivider,
                    ]}>
                    <View
                      style={[
                        styles.countdownFlowerFrame,
                        { borderColor: countdownFlowerRingBorder, backgroundColor: countdownFlowerRingBg },
                      ]}>
                      <Image source={flowerImage} style={styles.countdownFlower} resizeMode="contain" />
                    </View>
                    <View style={styles.countdownContent}>
                      <ThemedText type="defaultSemiBold">{item.goal.title}</ThemedText>
                      <View style={styles.countdownUnitRow}>
                        <View style={styles.countdownUnit}>
                          <View style={[styles.countdownValueBox, { backgroundColor: countdownValueBoxBg }]}>
                            <ThemedText
                              numberOfLines={1}
                              adjustsFontSizeToFit
                              minimumFontScale={0.75}
                              style={[styles.countdownValueText, { color: countdownValueText }]}>
                              {item.state.days}
                            </ThemedText>
                          </View>
                          <ThemedText style={[styles.countdownUnitLabel, { color: countdownUnitText }]}>Päivät</ThemedText>
                        </View>
                        <View style={styles.countdownUnit}>
                          <View style={[styles.countdownValueBox, { backgroundColor: countdownValueBoxBg }]}>
                            <ThemedText
                              numberOfLines={1}
                              adjustsFontSizeToFit
                              minimumFontScale={0.75}
                              style={[styles.countdownValueText, { color: countdownValueText }]}>
                              {item.state.hours}
                            </ThemedText>
                          </View>
                          <ThemedText style={[styles.countdownUnitLabel, { color: countdownUnitText }]}>Tunnit</ThemedText>
                        </View>
                        <View style={styles.countdownUnit}>
                          <View style={[styles.countdownValueBox, { backgroundColor: countdownValueBoxBg }]}>
                            <ThemedText
                              numberOfLines={1}
                              adjustsFontSizeToFit
                              minimumFontScale={0.75}
                              style={[styles.countdownValueText, { color: countdownValueText }]}>
                              {item.state.minutes}
                            </ThemedText>
                          </View>
                          <ThemedText style={[styles.countdownUnitLabel, { color: countdownUnitText }]}>Min</ThemedText>
                        </View>
                        <View style={styles.countdownUnit}>
                          <View style={[styles.countdownValueBox, { backgroundColor: countdownValueBoxBg }]}>
                            <ThemedText
                              numberOfLines={1}
                              adjustsFontSizeToFit
                              minimumFontScale={0.75}
                              style={[styles.countdownValueText, { color: countdownValueText }]}>
                              {item.state.seconds}
                            </ThemedText>
                          </View>
                          <ThemedText style={[styles.countdownUnitLabel, { color: countdownUnitText }]}>Sek</ThemedText>
                        </View>
                      </View>
                      {item.state.remainingLabel ? (
                        <ThemedText style={[styles.countdownMeta, { color: countdownMetaText }]}>
                          {item.state.remainingLabel}
                        </ThemedText>
                      ) : null}
                    </View>
                  </View>
                );
              })
            ) : (
              <ThemedText style={styles.mutedText}>Ei countdown-tavoitteita vielä.</ThemedText>
            )}
            <View style={styles.sectionActionRow}>
              <Pressable
                style={[styles.addGoalInlineButton, styles.countdownAddActionButton, { borderColor: overlayBorder }]}
                onPress={() => router.push('/new-goal?mode=countdown')}>
                <ThemedText numberOfLines={1} style={[styles.addGoalInlineText, { color: isDark ? '#D2E6FF' : lightForestDeep }]}>
                  + Lisää countdown
                </ThemedText>
              </Pressable>
              <Pressable
                style={[styles.addGoalInlineButton, styles.countdownManageActionButton, { borderColor: overlayBorder }]}
                onPress={() => handleOpenManageGoals('countdown')}>
                <ThemedText style={[styles.addGoalInlineText, { color: isDark ? '#D2E6FF' : lightForestDeep }]}>
                  Muokkaa
                </ThemedText>
              </Pressable>
            </View>
          </ThemedView>
        </View>
          </>
        ) : (
          <View style={styles.sectionBlock}>
            <SectionTitle title="ARKISTO" />
            <ThemedView
              style={[
                styles.todayCard,
                {
                  backgroundColor: listCardBackground,
                  borderColor: listCardBorder,
                  borderWidth: isDark ? 0 : 1,
                },
              ]}>
              {archiveGoals.length > 0 ? (
                archiveGoals.map((goal, index) => (
                  <View key={goal.id} style={[styles.archiveRow, index < archiveGoals.length - 1 && styles.todayGoalDivider]}>
                    <View style={styles.todayGoalTextBlock}>
                      <ThemedText type="defaultSemiBold">{goal.title}</ThemedText>
                    </View>
                    <View style={styles.archiveStatusPill}>
                      <ThemedText style={styles.archiveStatusText}>{archiveStatusLabel(goal.status)}</ThemedText>
                    </View>
                  </View>
                ))
              ) : (
                <ThemedText style={styles.mutedText}>Arkisto on tyhjä.</ThemedText>
              )}
            </ThemedView>
          </View>
        )}

        <Modal
          transparent
          animationType="fade"
          visible={isManageGoalsModalVisible}
          onRequestClose={handleCloseManageGoals}>
          <View style={styles.manageGoalsModalBackdrop}>
            <ThemedView style={[styles.manageGoalsModalCard, { backgroundColor: modalCardBackground, borderColor: modalCardBorder }]}>
              <ThemedText type="subtitle" style={{ color: modalTitleText }}>{manageModalTitle}</ThemedText>
              {manageGoals.length > 0 ? (
                <ScrollView style={styles.manageGoalScroll} contentContainerStyle={styles.manageGoalList}>
                  {shouldGroupManageDailyGoals ? (
                    <View style={styles.manageGoalGroups}>
                      {manageDailyGroups.map((group, groupIndex) => {
                        const accent = dailyGroupAccentByDay[group.day] ?? dailyGroupAccentByDay.everyday;
                        return (
                          <View key={group.key}>
                            <View style={[styles.manageGoalGroup, { borderLeftColor: accent.line }]}>
                              <View style={styles.manageGoalGroupHeader}>
                                <View style={[styles.manageGoalGroupDot, { backgroundColor: accent.line }]} />
                                <ThemedText style={[styles.manageGoalGroupTitle, { color: accent.text }]}>
                                  {group.title}
                                </ThemedText>
                              </View>
                              {group.items.map((goal) => renderManageGoalRow(goal))}
                            </View>
                            {groupIndex < manageDailyGroups.length - 1 ? (
                              <View style={[styles.manageGoalGroupDividerLine, { borderColor: overlayBorder }]} />
                            ) : null}
                          </View>
                        );
                      })}
                    </View>
                  ) : (
                    manageGoals.map((goal) => renderManageGoalRow(goal))
                  )}
                </ScrollView>
              ) : (
                <ThemedText style={[styles.mutedText, { color: modalBodyText }]}>{manageEmptyText}</ThemedText>
              )}
              <View style={styles.deleteModalActions}>
                <Pressable style={[styles.deleteModalCancel, { borderColor: deadlineInputBorder }]} onPress={handleCloseManageGoals}>
                  <ThemedText type="defaultSemiBold" style={{ color: modalTitleText }}>Sulje</ThemedText>
                </Pressable>
              </View>
            </ThemedView>
          </View>
        </Modal>

        <Modal
          transparent
          animationType="fade"
          visible={editCandidate != null}
          onRequestClose={handleCloseEditGoal}>
          <View style={styles.manageGoalsModalBackdrop}>
            <ThemedView style={[styles.manageGoalsModalCard, { backgroundColor: modalCardBackground, borderColor: modalCardBorder }]}>
              <ThemedText type="subtitle" style={{ color: modalTitleText }}>Muokkaa tavoitetta</ThemedText>
              <TextInput
                style={[
                  styles.nameInput,
                  {
                    backgroundColor: deadlineInputBg,
                    borderColor: deadlineInputBorder,
                    color: deadlineInputText,
                  },
                ]}
                value={editTitleValue}
                onChangeText={(value) => {
                  setEditTitleValue(value);
                  if (editTitleError) setEditTitleError('');
                }}
                maxLength={GOAL_TITLE_MAX_LENGTH}
                autoCapitalize="sentences"
                placeholder="Tavoitteen nimi"
                placeholderTextColor={deadlinePlaceholderText}
              />
              {editTitleError ? <ThemedText style={[styles.errorText, { color: modalErrorText }]}>{editTitleError}</ThemedText> : null}
              <View style={styles.deadlineModalActions}>
                <Pressable style={[styles.deadlineModalCancel, { borderColor: deadlineInputBorder }]} onPress={handleCloseEditGoal}>
                  <ThemedText type="defaultSemiBold" style={{ color: modalTitleText }}>Peruuta</ThemedText>
                </Pressable>
                <Pressable
                  style={[styles.deadlineModalSave, { backgroundColor: primaryButtonColor }]}
                  onPress={() => {
                    void handleSaveEditedGoal();
                  }}>
                  <ThemedText style={[styles.deadlineModalSaveText, { color: modalPrimaryButtonText }]}>Tallenna</ThemedText>
                </Pressable>
              </View>
            </ThemedView>
          </View>
        </Modal>

        <Modal
          transparent
          animationType="fade"
          visible={deleteCandidate != null}
          onRequestClose={() => setDeleteCandidate(null)}>
          <View style={styles.deleteModalBackdrop}>
            <ThemedView style={[styles.deleteModalCard, { backgroundColor: cardBackground }]}> 
              <ThemedText type="subtitle">Oletko varma?</ThemedText>
              <ThemedText style={styles.mutedText}>
                {`Haluatko varmasti poistaa tavoitteen "${deleteCandidate?.title ?? ""}"? Tätä ei voi perua.`}
              </ThemedText>
              <View style={styles.deleteModalActions}>
                <Pressable style={styles.deleteModalCancel} onPress={() => setDeleteCandidate(null)}>
                  <ThemedText type="defaultSemiBold">Peruuta</ThemedText>
                </Pressable>
                <Pressable style={styles.deleteModalDelete} onPress={handleConfirmDeleteGoal}>
                  <ThemedText style={styles.deleteModalDeleteText}>Poista</ThemedText>
                </Pressable>
              </View>
            </ThemedView>
          </View>
        </Modal>

        <Modal
          transparent
          animationType="fade"
          visible={selectedDeadlineGoal != null}
          onRequestClose={handleCloseDeadlineModal}>
          <View style={styles.deadlineModalBackdrop}>
            <ThemedView style={[styles.deadlineModalCard, { backgroundColor: cardBackground }]}> 
              <ThemedText type="subtitle">Päivitä deadline</ThemedText>
              {selectedDeadlineGoal ? (
                <>
                  <ThemedText type="defaultSemiBold">{selectedDeadlineGoal.title}</ThemedText>
                  <ThemedText style={styles.mutedText}>{formatProgress(selectedDeadlineGoal)}</ThemedText>
                  <TextInput
                    style={[
                      styles.deadlineInput,
                      {
                        backgroundColor: deadlineInputBg,
                        borderColor: deadlineInputBorder,
                        color: deadlineInputText,
                      },
                    ]}
                    value={deadlineUpdateValue}
                    onChangeText={setDeadlineUpdateValue}
                    keyboardType="numeric"
                    placeholder="Lisää määrä"
                    placeholderTextColor={deadlinePlaceholderText}
                  />
                  {deadlineUpdateError ? <ThemedText style={styles.errorText}>{deadlineUpdateError}</ThemedText> : null}
                  <View style={styles.deadlineModalActions}>
                    <Pressable style={styles.deadlineModalCancel} onPress={handleCloseDeadlineModal}>
                      <ThemedText type="defaultSemiBold">Peruuta</ThemedText>
                    </Pressable>
                    <Pressable
                      style={[styles.deadlineModalSave, { backgroundColor: primaryButtonColor }]}
                      onPress={handleUpdateDeadlineProgress}>
                      <ThemedText style={styles.deadlineModalSaveText}>Päivitä</ThemedText>
                    </Pressable>
                  </View>
                  {deadlineState(selectedDeadlineGoal, todayISO).isOverdue ? (
                    <Pressable style={styles.deadlineContinueButton} onPress={handleExtendDeadline}>
                      <ThemedText style={styles.deadlineContinueText}>Jatka +30 päivää</ThemedText>
                    </Pressable>
                  ) : null}
                </>
              ) : null}
            </ThemedView>
          </View>
        </Modal>
      </ParallaxScrollView>

      <Modal
        transparent
        animationType="fade"
        visible={isNameModalVisible}
        onRequestClose={() => {}}>
        <View style={styles.nameModalBackdrop}>
          <ThemedView style={[styles.nameModalCard, { backgroundColor: cardBackground }]}>
            <ThemedText type="subtitle">Tervetuloa!</ThemedText>
            <ThemedText style={styles.mutedText}>Mikä on nimesi?</ThemedText>
            <TextInput
              style={[
                styles.nameInput,
                {
                  backgroundColor: deadlineInputBg,
                  borderColor: deadlineInputBorder,
                  color: deadlineInputText,
                },
              ]}
              value={userNameInput}
              onChangeText={(value) => {
                setUserNameInput(value);
                if (userNameError) setUserNameError('');
              }}
              autoFocus
              autoCapitalize="words"
              placeholder="Kirjoita nimesi"
              placeholderTextColor={deadlinePlaceholderText}
              returnKeyType="done"
              onSubmitEditing={() => {
                void handleSaveUserName();
              }}
            />
            {userNameError ? <ThemedText style={styles.errorText}>{userNameError}</ThemedText> : null}
            <View style={styles.nameModalActions}>
              <Pressable
                style={[styles.nameModalSave, { backgroundColor: primaryButtonColor }]}
                onPress={() => {
                  void handleSaveUserName();
                }}>
                <ThemedText style={styles.nameModalSaveText}>Aloita</ThemedText>
              </Pressable>
            </View>
          </ThemedView>
        </View>
      </Modal>

      {fabOpen ? <Pressable style={styles.fabBackdrop} onPress={() => setFabOpen(false)} /> : null}

      {fabOpen ? (
        <View style={[styles.fabMenu, { backgroundColor: cardBackground, borderColor: overlayBorder }]}> 
          <Pressable style={styles.fabMenuItem} onPress={() => handleFabAction('reports')}>
            <ThemedText style={styles.fabMenuText}>Avaa raportit</ThemedText>
          </Pressable>
          <Pressable style={styles.fabMenuItem} onPress={() => handleFabAction('notifications')}>
            <ThemedText style={styles.fabMenuText}>Ilmoitukset</ThemedText>
          </Pressable>
        </View>
      ) : null}

      <Pressable
        style={[styles.fabButton, { backgroundColor: primaryButtonColor }]}
        onPress={() => setFabOpen((prev) => !prev)}>
        <ThemedText style={styles.fabButtonText}>{fabOpen ? '-' : '+'}</ThemedText>
      </Pressable>
    </View>
  );
}

function SectionTitle({
  title,
  onPress,
  hint,
  pill,
}: {
  title: string;
  onPress?: () => void;
  hint?: string;
  pill?: boolean;
}) {
  if (pill && !onPress) {
    return (
      <View style={styles.sectionTitleButton}>
        <ThemedText style={styles.sectionTitle}>{title}</ThemedText>
      </View>
    );
  }

  if (!onPress) {
    return <ThemedText style={styles.sectionTitle}>{title}</ThemedText>;
  }

  return (
    <Pressable style={styles.sectionTitleButton} onPress={onPress}>
      <ThemedText style={styles.sectionTitle}>{title}</ThemedText>
      {hint ? <ThemedText style={styles.sectionTitleHint}>{hint}</ThemedText> : null}
    </Pressable>
  );
}

function SwipeGoalRow({
  title,
  status,
  isCompleted,
  dotOpacity,
  showDivider,
  onSwipeYes,
  onSwipeNo,
  isDark,
}: SwipeGoalRowProps) {
  const translateX = useRef(new Animated.Value(0)).current;
  const foregroundOpacity = useRef(new Animated.Value(1)).current;
  const [rowWidth, setRowWidth] = useState(0);
  const [isCommitting, setIsCommitting] = useState(false);
  const [isSettledHidden, setIsSettledHidden] = useState(false);
  const [previewDirection, setPreviewDirection] = useState<-1 | 0 | 1>(0);
  const previewDirectionRef = useRef<-1 | 0 | 1>(0);

  const updatePreviewDirection = useCallback((nextDirection: -1 | 0 | 1) => {
    if (previewDirectionRef.current === nextDirection) return;
    previewDirectionRef.current = nextDirection;
    setPreviewDirection(nextDirection);
  }, []);

  useEffect(
    () => () => {
      translateX.stopAnimation();
      foregroundOpacity.stopAnimation();
    },
    [foregroundOpacity, translateX]
  );

  useEffect(() => {
    if (status !== 'pending' || !isSettledHidden) return;
    setIsSettledHidden(false);
    foregroundOpacity.setValue(1);
    translateX.setValue(0);
    updatePreviewDirection(0);
  }, [foregroundOpacity, isSettledHidden, status, translateX, updatePreviewDirection]);

  const maxTravel = useMemo(() => Math.max(124, rowWidth * 0.58), [rowWidth]);
  const yesCommitThreshold = useMemo(() => Math.max(96, rowWidth * 0.44), [rowWidth]);
  const noCommitThreshold = useMemo(() => Math.max(44, rowWidth * 0.16), [rowWidth]);
  const previewStatusThreshold = useMemo(() => Math.max(14, maxTravel * 0.1), [maxTravel]);
  const contentHideThreshold = useMemo(() => Math.max(70, rowWidth * 0.18), [rowWidth]);
  const contentFadeDistance = 10;
  const clampedTranslateX = useMemo(
    () =>
      translateX.interpolate({
        inputRange: [-maxTravel, maxTravel],
        outputRange: [-maxTravel, maxTravel],
        extrapolate: 'clamp',
      }),
    [maxTravel, translateX]
  );

  const yesOpacity = clampedTranslateX.interpolate({
    inputRange: [0, contentHideThreshold, maxTravel],
    outputRange: [0, 1, 1],
    extrapolate: 'clamp',
  });
  const noOpacity = clampedTranslateX.interpolate({
    inputRange: [-maxTravel, -contentHideThreshold, 0],
    outputRange: [1, 1, 0],
    extrapolate: 'clamp',
  });
  const foregroundContentOpacity = clampedTranslateX.interpolate({
    inputRange: [
      -maxTravel,
      -(contentHideThreshold + contentFadeDistance),
      -contentHideThreshold,
      0,
      contentHideThreshold,
      contentHideThreshold + contentFadeDistance,
      maxTravel,
    ],
    outputRange: [0, 0, 1, 1, 1, 0, 0],
    extrapolate: 'clamp',
  });
  const pendingDotOpacity = clampedTranslateX.interpolate({
    inputRange: [-previewStatusThreshold, 0, previewStatusThreshold],
    outputRange: [0, 1, 0],
    extrapolate: 'clamp',
  });
  const doneDotPreviewOpacity = clampedTranslateX.interpolate({
    inputRange: [0, previewStatusThreshold, maxTravel],
    outputRange: [0, 1, 1],
    extrapolate: 'clamp',
  });
  const isStatusMissed = status === 'missed';
  const isStatusPending = status === 'pending';
  const isNoPreview = previewDirection === -1;
  const isNoSideActive = isStatusMissed || isNoPreview;

  const commitSwipe = useCallback(
    (nextStatus: 'done' | 'missed') => {
      if (isCommitting) return;
      const isYes = nextStatus === 'done';
      const target = isYes ? maxTravel : -maxTravel;
      setIsCommitting(true);
      setIsSettledHidden(false);
      updatePreviewDirection(isYes ? 1 : -1);
      foregroundOpacity.stopAnimation();
      foregroundOpacity.setValue(1);
      Animated.timing(translateX, {
        toValue: target,
        duration: 60,
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (!finished) {
          setIsCommitting(false);
          return;
        }
        if (isYes) {
          onSwipeYes();
        } else {
          onSwipeNo();
        }
        Animated.timing(foregroundOpacity, {
          toValue: 0,
          duration: 60,
          useNativeDriver: true,
        }).start(() => {
          updatePreviewDirection(0);
          setIsSettledHidden(true);
          setIsCommitting(false);
        });
      });
    },
    [foregroundOpacity, isCommitting, maxTravel, onSwipeNo, onSwipeYes, translateX, updatePreviewDirection]
  );

  const handleGestureEvent = useMemo(
    () =>
      Animated.event(
        [{ nativeEvent: { translationX: translateX } }],
        {
          useNativeDriver: true,
          listener: (event: { nativeEvent: { translationX: number } }) => {
            if (isCommitting) return;
            const translationX = event.nativeEvent.translationX ?? 0;
            const clamped = Math.max(-maxTravel, Math.min(maxTravel, translationX));
            if (clamped < 0) {
              updatePreviewDirection(-1);
              return;
            }
            if (clamped > 0) {
              updatePreviewDirection(1);
              return;
            }
            updatePreviewDirection(0);
          },
        } as const
      ),
    [isCommitting, maxTravel, translateX, updatePreviewDirection]
  );

  const handleGestureStateChange = useCallback(
    (event: PanGestureHandlerStateChangeEvent) => {
      const { state, oldState, translationX } = event.nativeEvent;
      if (isCommitting) return;

      if (state === State.BEGAN) {
        translateX.stopAnimation();
        updatePreviewDirection(0);
        return;
      }

      if (oldState !== State.ACTIVE) return;

      const clamped = Math.max(-maxTravel, Math.min(maxTravel, translationX));
      translateX.setValue(clamped);

      if (clamped <= -noCommitThreshold) {
        commitSwipe('missed');
        return;
      }
      if (clamped >= yesCommitThreshold) {
        commitSwipe('done');
        return;
      }

      Animated.spring(translateX, {
        toValue: 0,
        bounciness: 7,
        speed: 17,
        useNativeDriver: true,
      }).start(() => {
        updatePreviewDirection(0);
      });
    },
    [commitSwipe, isCommitting, maxTravel, noCommitThreshold, translateX, updatePreviewDirection, yesCommitThreshold]
  );

  const handleRowLayout = useCallback((event: LayoutChangeEvent) => {
    const { width } = event.nativeEvent.layout;
    if (width > 0) {
      setRowWidth((prev) => (Math.abs(prev - width) > 0.5 ? width : prev));
    }
  }, []);

  const yesBackground = isDark ? '#2EA043' : '#34C759';
  const noBackground = isDark ? '#C93E4A' : '#FF4D4F';
  const revealTextColor = isDark ? '#F2F6FF' : '#111111';
  const foregroundBackground = isDark ? '#162744' : '#E6F4FE';
  const foregroundBorderColor = isDark ? 'rgba(160, 200, 255, 0.34)' : 'rgba(160, 200, 255, 0.28)';

  return (
    <View style={[styles.todayGoalRow, showDivider && styles.todayGoalDivider]}>
      <View style={styles.swipeRowShell} onLayout={handleRowLayout}>
        <PanGestureHandler
          enabled={!isCommitting && !isSettledHidden}
          activeOffsetX={[-6, 6]}
          failOffsetY={[-14, 14]}
          onGestureEvent={handleGestureEvent}
          onHandlerStateChange={handleGestureStateChange}>
          <Animated.View
            collapsable={false}
            style={[
              styles.swipeRowForeground,
              {
                backgroundColor: foregroundBackground,
                borderColor: foregroundBorderColor,
                borderWidth: 1,
                opacity: isSettledHidden ? 0 : foregroundOpacity,
                transform: [{ translateX: clampedTranslateX }],
              },
            ]}>
            <Animated.View style={[styles.swipeRowForegroundContent, { opacity: foregroundContentOpacity }]}>
              <View style={styles.todayGoalPressable}>
                <View style={styles.todayGoalTextBlock}>
                  <View style={[styles.todayGoalTitleRow, isNoSideActive && styles.todayGoalTitleRowMissed]}>
                    <View style={styles.goalStatusDotSlot}>
                      {isNoSideActive ? null : (
                        <Animated.View style={{ opacity: dotOpacity }}>
                          {isStatusPending ? (
                            <View style={styles.goalStatusDotLayer}>
                              <Animated.View
                                style={[
                                  styles.goalStatusDot,
                                  styles.goalStatusDotPending,
                                  { opacity: pendingDotOpacity },
                                ]}
                              />
                              <Animated.View
                                style={[
                                  styles.goalStatusDot,
                                  styles.goalStatusDotDone,
                                  styles.goalStatusDotOverlay,
                                  { opacity: doneDotPreviewOpacity },
                                ]}
                              />
                            </View>
                          ) : (
                            <View style={[styles.goalStatusDot, styles.goalStatusDotDone]} />
                          )}
                        </Animated.View>
                      )}
                    </View>

                    <ThemedText
                      type="defaultSemiBold"
                      numberOfLines={1}
                      ellipsizeMode="tail"
                      style={[
                        styles.todayGoalTitle,
                        isNoSideActive && styles.todayGoalTitleMissed,
                        isCompleted && styles.todayGoalTitleDone,
                      ]}>
                      {title}
                    </ThemedText>

                    <View style={styles.goalStatusDotSlot}>
                      {isNoSideActive ? (
                        <Animated.View style={{ opacity: dotOpacity }}>
                          <View style={[styles.goalStatusDot, styles.goalStatusDotMissed]} />
                        </Animated.View>
                      ) : null}
                    </View>
                  </View>
                </View>
              </View>
            </Animated.View>
          </Animated.View>
        </PanGestureHandler>
        <View pointerEvents="none" style={styles.swipeRowReveal}>
          <Animated.View
            style={[
              styles.swipeRowRevealSide,
              styles.swipeRowRevealNo,
              { backgroundColor: noBackground, opacity: noOpacity },
            ]}>
            <ThemedText style={[styles.swipeRowRevealText, { color: revealTextColor }]}>Ei</ThemedText>
          </Animated.View>
          <Animated.View
            style={[
              styles.swipeRowRevealSide,
              styles.swipeRowRevealYes,
              { backgroundColor: yesBackground, opacity: yesOpacity },
            ]}>
            <ThemedText style={[styles.swipeRowRevealText, { color: revealTextColor }]}>Kyllä</ThemedText>
          </Animated.View>
        </View>
      </View>
    </View>
  );
}
function dailyScheduleMeta(goal: Goal): { label: string; kind: DailyScheduleKind } | null {
  if (goal.type !== 'daily') return null;
  const weekdays = normalizeGoalWeekdays(goal.weekdays);
  if (weekdays.length === 0) {
    return { label: 'Joka päivä', kind: 'daily_everyday' };
  }
  if (weekdays.length === 1) {
    return { label: `Joka ${weekdayLabelShort(weekdays[0])}`, kind: 'daily_weekday' };
  }
  return {
    label: `Päivät: ${weekdays.map((day) => weekdayLabelShort(day)).join(', ')}`,
    kind: 'daily_weekday',
  };
}

function normalizeGoalWeekdays(weekdays: number[] | undefined) {
  if (!Array.isArray(weekdays)) return [];
  const unique = Array.from(
    new Set(weekdays.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))
  );
  return unique.sort((a, b) => weekdaySortOrder(a) - weekdaySortOrder(b));
}

function weekdaySortOrder(day: number) {
  if (day === 0) return 6;
  return day - 1;
}

function weekdayLabelShort(day: number) {
  if (day === 1) return 'Ma';
  if (day === 2) return 'Ti';
  if (day === 3) return 'Ke';
  if (day === 4) return 'To';
  if (day === 5) return 'Pe';
  if (day === 6) return 'La';
  return 'Su';
}

function weekdaysShortLabel(weekdays: number[]) {
  if (weekdays.length === 0) return 'Joka päivä';
  return weekdays.map((day) => weekdayLabelShort(day)).join(', ');
}

function archiveStatusLabel(status?: Goal['status']) {
  if (status === 'completed') return 'Valmis';
  return 'Arkistoitu';
}

function isCheckinExpected(goal: Goal, dateISO: string) {
  if (goal.type === 'deadline') return false;
  return expectedOccurrencesForGoal(goal, { start: dateISO, end: dateISO }) > 0;
}

function isGoalActiveInRange(goal: Goal, range: { start: string; end: string }) {
  const activeFrom = goal.activeFrom ?? '0001-01-01';
  const activeTo = goal.activeTo ?? '9999-12-31';
  return activeFrom <= range.end && activeTo >= range.start;
}

function statusForDate(goal: Goal, items: Checkin[], dateISO: string): GoalStatus {
  if (goal.type === 'deadline') return 'pending';
  const expected = isCheckinExpected(goal, dateISO);
  if (!expected) return 'pending';

  const hit = items.find((checkin) => checkin.goalId === goal.id && checkin.date === dateISO);
  if (!hit) return 'pending';
  return hit.status;
}

function statusForRange(
  goal: Goal,
  items: Checkin[],
  range: { start: string; end: string }
): GoalStatus {
  if (goal.type === 'deadline') return 'pending';
  if (expectedOccurrencesForGoal(goal, range) <= 0) return 'pending';

  const done = items.some(
    (checkin) =>
      checkin.goalId === goal.id &&
      checkin.status === 'done' &&
      checkin.date >= range.start &&
      checkin.date <= range.end
  );
  return done ? 'done' : 'pending';
}

function completionStats(goalsList: Goal[], items: Checkin[], range: { start: string; end: string }) {
  const active = goalsList.filter((goal) => goal.type !== 'deadline');
  const expected = active.reduce((sum, goal) => sum + expectedOccurrencesForGoal(goal, range), 0);
  const done = active.reduce((sum, goal) => {
    const goalExpected = expectedOccurrencesForGoal(goal, range);
    if (goalExpected <= 0) return sum;
    const goalDone = doneCountForGoal(goal, items, range);
    return sum + Math.min(goalDone, goalExpected);
  }, 0);
  const percent = expected > 0 ? Math.round((done / expected) * 100) : 0;
  return { done, expected, percent };
}

function formatFinnishDate(dateISO: string) {
  const date = fromISODate(dateISO);
  const weekdays = [
    'Sunnuntai',
    'Maanantai',
    'Tiistai',
    'Keskiviikko',
    'Torstai',
    'Perjantai',
    'Lauantai',
  ];
  const weekday = weekdays[date.getDay()] ?? "";
  return `${weekday} ${date.getDate()}.${date.getMonth() + 1}.`;
}

function toISODate(date: Date) {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, '0');
  const d = `${date.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function offsetDateISO(days: number) {
  const now = new Date();
  now.setDate(now.getDate() + days);
  return toISODate(now);
}

function addDays(date: Date, amount: number) {
  return new Date(date.getTime() + amount * 24 * 60 * 60 * 1000);
}

function daysUntilSigned(targetISO: string, fromISO: string) {
  const target = fromISODate(targetISO).getTime();
  const from = fromISODate(fromISO).getTime();
  return Math.ceil((target - from) / (24 * 60 * 60 * 1000));
}

function deadlineState(goal: Goal, todayISO: string) {
  const targetValue = goal.targetValue ?? 0;
  const currentValue = goal.currentValue ?? 0;
  const reachedTarget = targetValue > 0 && currentValue >= targetValue;
  const isCompleted = goal.status === 'completed' || reachedTarget;

  if (!goal.deadline) {
    return {
      isCompleted,
      isWarning: false,
      isOverdue: false,
      stateLabel: 'Ei deadlinea',
      daysText: 'Deadline puuttuu',
    };
  }

  const days = daysUntilSigned(goal.deadline, todayISO);
  const isOverdue = !isCompleted && days < 0;
  const isWarning = !isCompleted && days >= 0 && days < 7;

  if (isCompleted) {
    return {
      isCompleted: true,
      isWarning: false,
      isOverdue: false,
      stateLabel: 'Valmis',
      daysText: `Deadline ${goal.deadline}`,
    };
  }

  if (isOverdue) {
    return {
      isCompleted: false,
      isWarning: false,
      isOverdue: true,
      stateLabel: 'Deadline meni ohi',
      daysText: `${Math.abs(days)} päivää myöhässä`,
    };
  }

  if (isWarning) {
    return {
      isCompleted: false,
      isWarning: true,
      isOverdue: false,
      stateLabel: 'Lähestyy',
      daysText: `${days} päivää jäljellä`,
    };
  }

  return {
    isCompleted: false,
    isWarning: false,
    isOverdue: false,
    stateLabel: 'Aktiivinen',
      daysText: `${days} päivää jäljellä`,
  };
}

function deadlineTimelineLabel(goal: Goal, todayISO: string) {
  if (!goal.deadline) return 'Ei deadlinea';

  const days = daysUntilSigned(goal.deadline, todayISO);
  if (days === 0) return 'Tänään';
  if (days === 1) return 'Huomenna';
  if (days > 1) return `${days} päivän päästä`;
  if (days === -1) return 'Eilen';
  return `${Math.abs(days)} päivää myöhässä`;
}

function isCountdownGoal(goal: Goal) {
  return goal.type === 'deadline' && goal.deadlineMode === 'countdown';
}

function getCountdownFlowerImage(isDark: boolean, flowerStage: number) {
  const stageIndex = Math.max(0, Math.min(6, flowerStage - 1));
  return (isDark ? flowerStagesDark : flowerStagesLight)[stageIndex];
}

function countdownState(goal: Goal, nowMs: number) {
  if (!goal.deadline) {
    return {
      flowerStage: 1,
      remainingLabel: 'Countdown-päivä puuttuu',
      days: '--',
      hours: '--',
      minutes: '--',
      seconds: '--',
    };
  }

  const now = new Date(nowMs);
  const todayISO = toISODate(now);
  const deadlineMs = fromISODate(goal.deadline).getTime();
  const startISO =
    goal.countdownStartDate && isISODateValue(goal.countdownStartDate)
      ? goal.countdownStartDate
      : todayISO;
  const startMs = fromISODate(startISO).getTime();
  const totalMs = Math.max(1000, deadlineMs - startMs);
  const elapsedMs = Math.max(0, nowMs - startMs);
  const progress = deadlineMs <= nowMs ? 1 : Math.max(0, Math.min(1, elapsedMs / totalMs));
  const flowerStage = Math.max(1, Math.min(7, 1 + Math.floor(progress * 6)));
  const remainingMs = Math.max(0, deadlineMs - nowMs);
  const totalSeconds = Math.floor(remainingMs / 1000);
  const days = Math.floor(totalSeconds / (24 * 60 * 60));
  const hours = Math.floor((totalSeconds % (24 * 60 * 60)) / (60 * 60));
  const minutes = Math.floor((totalSeconds % (60 * 60)) / 60);
  const seconds = totalSeconds % 60;

  return {
    flowerStage,
    remainingLabel: totalSeconds <= 0 ? 'Countdown valmis' : '',
    days: formatCountdownValue(days),
    hours: formatCountdownValue(hours),
    minutes: formatCountdownValue(minutes),
    seconds: formatCountdownValue(seconds),
  };
}

function formatCountdownValue(value: number) {
  const whole = Math.max(0, Math.floor(value));
  if (whole >= 100) return String(whole);
  return String(whole).padStart(2, '0');
}

function isISODateValue(value: string | undefined) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function fromISODate(value: string) {
  const [y, m, d] = value.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function getWeekRange(todayISO: string) {
  const date = fromISODate(todayISO);
  const day = date.getDay();
  const diff = (day + 6) % 7;
  const monday = new Date(date);
  monday.setDate(date.getDate() - diff);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return { start: toISODate(monday), end: toISODate(sunday) };
}

function getMonthRange(todayISO: string) {
  const date = fromISODate(todayISO);
  const monthStart = new Date(date.getFullYear(), date.getMonth(), 1);
  const monthEnd = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  return { start: toISODate(monthStart), end: toISODate(monthEnd) };
}

function getYearRange(todayISO: string) {
  const date = fromISODate(todayISO);
  const yearStart = new Date(date.getFullYear(), 0, 1);
  const yearEnd = new Date(date.getFullYear(), 11, 31);
  return { start: toISODate(yearStart), end: toISODate(yearEnd) };
}

function formatProgress(goal: Goal) {
  if (goal.type !== 'deadline') return '';
  if (goal.targetValue == null || goal.currentValue == null) return 'Aloita seuranta';
  const unit = goal.unit ? ` ${goal.unit}` : '';
  return `${goal.currentValue} / ${goal.targetValue}${unit}`;
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  heroBackground: {
    flex: 1,
  },
  heroBackgroundImage: {
    width: '100%',
    height: '108%',
    transform: [{ translateY: -12 }],
  },
  heroScrim: {
    ...StyleSheet.absoluteFillObject,
  },
  heroShell: {
    flex: 1,
    paddingHorizontal: 24,
    paddingTop: 56,
    paddingBottom: 24,
    justifyContent: 'flex-start',
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 16,
  },
  heroTopTextWrap: {
    flex: 1,
    paddingRight: 8,
  },
  heroGreetingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  heroGreeting: {
    flexShrink: 1,
    fontSize: 30,
    lineHeight: 36,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  heroGreetingEmoji: {
    fontSize: 30,
    lineHeight: 36,
  },
  heroDate: {
    fontSize: 14,
    opacity: 0.75,
    color: '#D2E6FF',
  },
  themeToggle: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: 'rgba(11, 20, 40, 0.5)',
  },
  themeToggleText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  heroRingWrap: {
    alignItems: 'center',
    marginTop: 12,
    transform: [{ translateY: -10 }],
  },
  heroCelebrationBanner: {
    marginTop: 10,
    alignSelf: 'flex-start',
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  heroCelebrationText: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  heroRingOuter: {
    width: HERO_RING_SIZE,
    height: HERO_RING_SIZE,
    borderRadius: 999,
    borderWidth: 0,
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
    shadowColor: '#A0C8FF',
    shadowOpacity: 0.45,
    shadowOffset: { width: 0, height: 0 },
    shadowRadius: 18,
  },
  heroRingSvgWrap: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroRingInner: {
    width: 156,
    height: 156,
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 8,
  },
  heroPercent: {
    fontSize: 40,
    lineHeight: 42,
    fontWeight: '800',
  },
  heroStatsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
    marginTop: 20,
  },
  heroStatCard: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 12,
    gap: 4,
    overflow: 'hidden',
  },
  heroStatValue: {
    fontSize: 13,
    fontWeight: '700',
  },
  heroStatLabel: {
    fontSize: 11,
    opacity: 0.65,
  },
  motivationCard: {
    marginTop: 12,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 4,
  },
  motivationLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    opacity: 0.75,
  },
  motivationText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
  },
  goalTabRow: {
    marginTop: 18,
    flexDirection: 'row',
    gap: 8,
  },
  goalTabButton: {
    flex: 1,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(160, 200, 255, 0.34)',
    paddingVertical: 10,
    alignItems: 'center',
    backgroundColor: 'rgba(11, 20, 40, 0.34)',
  },
  goalTabText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#A0C8FF',
  },
  goalTabTextActive: {
    color: '#FFFFFF',
  },
  sectionBlock: {
    marginTop: 32,
  },
  sectionPanel: {
    borderWidth: 1.4,
    shadowColor: '#000000',
    shadowOpacity: 0.1,
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 16,
    elevation: 2,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 1,
  },
  sectionTitleButton: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(160, 200, 255, 0.45)',
    backgroundColor: 'rgba(160, 200, 255, 0.12)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: 12,
  },
  sectionTitleHint: {
    fontSize: 11,
    opacity: 0.75,
    marginTop: 2,
  },
  todayCard: {
    borderRadius: 24,
    paddingHorizontal: 20,
    paddingVertical: 20,
    gap: 12,
  },
  todayGoalGroups: {
    gap: 4,
  },
  sectionGoalsScroll: {
    width: '100%',
  },
  sectionGoalsScrollContent: {
    paddingRight: 2,
  },
  todayGoalGroup: {
    gap: 8,
    borderLeftWidth: 2,
    paddingLeft: 10,
  },
  todayGoalGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 2,
  },
  todayGoalGroupDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
  },
  todayGoalGroupTitle: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.35,
  },
  todayGoalGroupDividerLine: {
    borderTopWidth: 1,
    marginVertical: 2,
  },
  todayGoalRow: {
    paddingVertical: 4,
  },
  todayGoalDivider: {
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(160, 200, 255, 0.18)',
    marginBottom: 8,
    paddingBottom: 12,
  },
  todayGoalPressable: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    width: '100%',
  },
  swipeRowShell: {
    position: 'relative',
    overflow: 'hidden',
    borderRadius: 14,
    width: '100%',
  },
  swipeRowReveal: {
    ...StyleSheet.absoluteFillObject,
    flexDirection: 'row',
    zIndex: 3,
    elevation: 3,
  },
  swipeRowRevealSide: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  swipeRowRevealYes: {
    alignItems: 'flex-start',
  },
  swipeRowRevealNo: {
    alignItems: 'flex-end',
  },
  swipeRowRevealText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  swipeRowForeground: {
    position: 'relative',
    borderRadius: 14,
    borderWidth: 0,
    overflow: 'hidden',
    zIndex: 1,
    elevation: 1,
    width: '100%',
  },
  swipeRowForegroundContent: {
    width: '100%',
  },
  todayGoalTextBlock: {
    flex: 1,
    gap: 2,
  },
  todayGoalTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 20,
  },
  todayGoalTitleRowMissed: {
    justifyContent: 'flex-end',
  },
  todayGoalTitle: {
    flex: 1,
    minWidth: 0,
  },
  todayGoalTitleMissed: {
    flex: 1,
    minWidth: 0,
    marginLeft: 0,
    maxWidth: '100%',
    textAlign: 'right',
  },
  todayGoalTitleDone: {
    textDecorationLine: 'line-through',
  },
  goalStatusDotSlot: {
    width: 12,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  goalScheduleBadge: {
    alignSelf: 'flex-start',
    marginTop: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  goalScheduleBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  goalStatusDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
  },
  goalStatusDotLayer: {
    width: 8,
    height: 8,
  },
  goalStatusDotOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  goalStatusDotPending: {
    backgroundColor: '#F5C542',
  },
  goalStatusDotMissed: {
    backgroundColor: '#FF4D4F',
  },
  goalStatusDotDone: {
    backgroundColor: '#34C759',
  },
  archiveRow: {
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  archiveStatusPill: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(160, 200, 255, 0.45)',
    backgroundColor: 'rgba(160, 200, 255, 0.14)',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  archiveStatusText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#D2E6FF',
  },
  emptyTodayState: {
    gap: 16,
    alignItems: 'flex-start',
  },
  sectionCompletionNotice: {
    fontSize: 14,
  },
  emptyTodayButton: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 14,
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTodayButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  addGoalInlineButton: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  addGoalInlineText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#A0C8FF',
  },
  sectionActionRow: {
    marginTop: 8,
    width: '100%',
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
    gap: 8,
  },
  countdownAddActionButton: {
    flex: 1.35,
  },
  countdownManageActionButton: {
    flex: 0.65,
  },
  manageGoalInlineButton: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(160, 200, 255, 0.12)',
  },
  manageGoalInlineText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#D2E6FF',
  },
  mutedText: {
    fontSize: 12,
    opacity: 0.65,
  },
  alertCard: {
    borderRadius: 18,
    paddingHorizontal: 16,
    paddingVertical: 14,
    gap: 8,
  },
  alertTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  alertText: {
    fontSize: 14,
    fontWeight: '700',
  },
  alertAction: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    backgroundColor: 'rgba(11, 20, 40, 0.34)',
  },
  alertActionText: {
    fontSize: 12,
    fontWeight: '700',
  },
  alertDetails: {
    gap: 6,
  },
  alertDetailText: {
    fontSize: 12,
    opacity: 0.78,
  },
  timelineCard: {
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 10,
  },
  timelineRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 10,
    paddingVertical: 8,
  },
  timelineRowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(160, 200, 255, 0.18)',
    marginBottom: 6,
    paddingBottom: 14,
  },
  timelineMarkerColumn: {
    width: 16,
    alignItems: 'center',
    gap: 4,
  },
  timelineDot: {
    width: 10,
    height: 10,
    borderRadius: 999,
    backgroundColor: '#A0C8FF',
    marginTop: 4,
  },
  timelineDotOverdue: {
    backgroundColor: '#D2E6FF',
  },
  timelineDotDone: {
    backgroundColor: '#FFFFFF',
  },
  timelineLine: {
    width: 2,
    flex: 1,
    minHeight: 26,
    borderRadius: 999,
    backgroundColor: 'rgba(160, 200, 255, 0.4)',
  },
  timelineContent: {
    flex: 1,
    gap: 2,
  },
  timelineWhen: {
    fontSize: 12,
    fontWeight: '700',
    color: '#A0C8FF',
  },
  timelineState: {
    marginTop: 2,
    fontSize: 11,
    fontWeight: '700',
    color: '#A0C8FF',
  },
  timelineStateOverdue: {
    color: '#D2E6FF',
  },
  timelineStateDone: {
    color: '#FFFFFF',
  },
  countdownCard: {
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 10,
  },
  countdownRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 8,
  },
  countdownFlowerFrame: {
    width: 72,
    height: 72,
    borderRadius: 999,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 28,
    flexShrink: 0,
  },
  countdownFlower: {
    width: 54,
    height: 54,
  },
  countdownContent: {
    flex: 1,
    gap: 8,
  },
  countdownUnitRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    flexWrap: 'nowrap',
    gap: 8,
  },
  countdownUnit: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    gap: 6,
  },
  countdownValueBox: {
    width: '100%',
    borderRadius: 10,
    minHeight: 52,
    paddingVertical: 8,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countdownValueText: {
    width: '100%',
    fontSize: 24,
    lineHeight: 26,
    fontWeight: '800',
    letterSpacing: 0,
    textAlign: 'center',
    includeFontPadding: false,
  },
  countdownUnitLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  countdownMeta: {
    fontSize: 12,
    fontWeight: '600',
  },
  manageGoalsModalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    padding: 24,
  },
  manageGoalsModalCard: {
    borderRadius: 20,
    padding: 18,
    gap: 12,
    borderWidth: 1,
    borderColor: 'rgba(160, 200, 255, 0.22)',
    maxHeight: '82%',
  },
  manageGoalList: {
    gap: 10,
  },
  manageGoalScroll: {
    maxHeight: 360,
  },
  manageGoalGroups: {
    gap: 6,
  },
  manageGoalGroup: {
    gap: 8,
    borderLeftWidth: 2,
    paddingLeft: 10,
  },
  manageGoalGroupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 2,
  },
  manageGoalGroupDot: {
    width: 8,
    height: 8,
    borderRadius: 999,
  },
  manageGoalGroupTitle: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.35,
  },
  manageGoalGroupDividerLine: {
    borderTopWidth: 1,
    marginVertical: 2,
  },
  manageGoalRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  manageGoalTitlePressable: {
    flex: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderWidth: 1,
    borderRadius: 10,
  },
  manageGoalMetaText: {
    marginTop: 4,
    fontSize: 11,
    fontWeight: '700',
  },
  manageGoalDeleteIconButton: {
    width: 28,
    height: 28,
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  manageGoalDeleteIconText: {
    color: '#D64545',
    fontSize: 22,
    lineHeight: 22,
    fontWeight: '700',
  },
  nameModalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    padding: 24,
  },
  nameModalCard: {
    borderRadius: 20,
    paddingHorizontal: 18,
    paddingVertical: 18,
    gap: 10,
    borderWidth: 1,
    borderColor: 'rgba(160, 200, 255, 0.22)',
  },
  nameInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  nameModalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 4,
  },
  nameModalSave: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  nameModalSaveText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  deleteModalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    justifyContent: 'center',
    padding: 24,
  },
  deleteModalCard: {
    borderRadius: 20,
    padding: 18,
    gap: 12,
    borderWidth: 1,
    borderColor: 'rgba(160, 200, 255, 0.22)',
  },
  deleteModalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  deleteModalCancel: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(160, 200, 255, 0.34)',
  },
  deleteModalDelete: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#D64545',
  },
  deleteModalDeleteText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
  deadlineModalBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  deadlineModalCard: {
    borderRadius: 20,
    paddingHorizontal: 18,
    paddingVertical: 18,
    gap: 10,
    borderWidth: 1,
    borderColor: 'rgba(160, 200, 255, 0.22)',
  },
  deadlineInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  deadlineModalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
    marginTop: 4,
  },
  deadlineModalCancel: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(160, 200, 255, 0.34)',
  },
  deadlineModalSave: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
  },
  deadlineModalSaveText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  deadlineContinueButton: {
    alignSelf: 'flex-start',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: 'rgba(160, 200, 255, 0.55)',
    backgroundColor: 'rgba(160, 200, 255, 0.14)',
  },
  deadlineContinueText: {
    color: '#D2E6FF',
    fontSize: 12,
    fontWeight: '700',
  },
  errorText: {
    color: '#D2E6FF',
    fontSize: 12,
  },
  fabBackdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'transparent',
  },
  fabMenu: {
    position: 'absolute',
    right: 24,
    bottom: 92,
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 6,
    minWidth: 186,
    shadowColor: '#000000',
    shadowOpacity: 0.2,
    shadowOffset: { width: 0, height: 10 },
    shadowRadius: 18,
    elevation: 8,
  },
  fabMenuItem: {
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  fabMenuText: {
    fontSize: 13,
    fontWeight: '600',
  },
  fabButton: {
    position: 'absolute',
    right: 24,
    bottom: 24,
    width: 60,
    height: 60,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.26,
    shadowOffset: { width: 0, height: 8 },
    shadowRadius: 14,
    elevation: 8,
  },
  fabButtonText: {
    color: '#FFFFFF',
    fontSize: 34,
    lineHeight: 36,
    fontWeight: '500',
    marginTop: -2,
  },
});

