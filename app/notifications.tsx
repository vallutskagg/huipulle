import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { useAppTheme } from '@/components/app-theme-provider';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { isFirebaseConfigured } from '@/lib/firebase';
import { automatedGoalStatus, listenGoals, updateGoal } from '@/lib/firestore';
import type { Goal, GoalType, ReminderFrequency } from '@/lib/goal-model';
import { listLocalGoals, updateLocalGoal } from '@/lib/local-store';
import { initializeNotifications, syncGoalReminderNotifications } from '@/lib/notifications';
import { useUserSession } from '@/lib/user';

type ManagedGoalType = GoalType;

type TypeEditorState = {
  goalType: ManagedGoalType;
  frequency: ReminderFrequency;
  time: string;
};

type TypeGroup = {
  goalType: ManagedGoalType;
  previewFrequency: ReminderFrequency;
  previewTime: string;
  hasAnyReminder: boolean;
  hasMixedSettings: boolean;
};

const managedTypes: ManagedGoalType[] = ['daily', 'weekly', 'monthly', 'yearly', 'deadline'];
const reminderFrequencyOptions: ReminderFrequency[] = ['daily', 'weekly', 'monthly', 'yearly'];

export default function NotificationsScreen() {
  const { resolved } = useAppTheme();
  const isDark = resolved === 'dark';
  const { userId, isReady: isUserSessionReady } = useUserSession();

  const [goals, setGoals] = useState<Goal[]>([]);
  const [editor, setEditor] = useState<TypeEditorState | null>(null);
  const [savingType, setSavingType] = useState<ManagedGoalType | null>(null);
  const [editorError, setEditorError] = useState<string | null>(null);
  const loadLocalGoals = useCallback(async () => {
    const nextGoals = await listLocalGoals(userId);
    setGoals(nextGoals);
  }, [userId]);

  const palette = useMemo(
    () => ({
      screenBg: isDark ? '#0B1220' : '#F8F9FA',
      cardBg: isDark ? 'rgba(11, 20, 40, 0.86)' : 'rgba(217, 237, 247, 0.96)',
      cardBorder: isDark ? 'rgba(160, 200, 255, 0.24)' : 'rgba(130, 190, 235, 0.62)',
      textPrimary: isDark ? '#FFFFFF' : '#2D4632',
      textMuted: isDark ? 'rgba(210, 230, 255, 0.72)' : 'rgba(45, 70, 50, 0.74)',
      inputBg: isDark ? 'rgba(2, 4, 10, 0.72)' : '#FFFFFF',
      inputBorder: isDark ? 'rgba(160, 200, 255, 0.3)' : 'rgba(130, 190, 235, 0.55)',
      inputText: isDark ? '#FFFFFF' : '#2D4632',
      inputPlaceholder: isDark ? 'rgba(210, 230, 255, 0.55)' : 'rgba(45, 70, 50, 0.5)',
      buttonBg: isDark ? '#46648C' : '#82BEEB',
      buttonText: isDark ? '#FFFFFF' : '#1E3250',
      secondaryText: isDark ? '#D2E6FF' : '#2D4632',
      successBorder: isDark ? '#7CCB7F' : '#2F7D32',
      successText: isDark ? '#9BE49E' : '#2F7D32',
      dangerBorder: isDark ? '#E27676' : '#D64545',
      dangerText: isDark ? '#F2A8A8' : '#B23A3A',
      warningText: isDark ? '#F2A8A8' : '#B23A3A',
      errorText: isDark ? '#F2A8A8' : '#B23A3A',
    }),
    [isDark]
  );

  const todayISO = toISODate(new Date());

  useEffect(() => {
    if (!isUserSessionReady) return;

    if (!isFirebaseConfigured) {
      let active = true;
      const load = async () => {
        const nextGoals = await listLocalGoals(userId);
        if (!active) return;
        setGoals(nextGoals);
      };
      void load();
      return () => {
        active = false;
      };
    }

    const unsubGoals = listenGoals(userId, setGoals);
    return () => {
      unsubGoals();
    };
  }, [isUserSessionReady, userId]);

  useFocusEffect(
    useCallback(() => {
      if (!isUserSessionReady || isFirebaseConfigured) return;
      void loadLocalGoals();
    }, [isUserSessionReady, loadLocalGoals])
  );

  const trackableGoals = useMemo(
    () =>
      goals
        .map((goal) => ({ ...goal, status: automatedGoalStatus(goal, todayISO) }))
        .slice()
        .sort((a, b) => a.title.localeCompare(b.title)),
    [goals, todayISO]
  );

  const syncRemindersNow = useCallback(
    async (sourceGoals: Goal[]) => {
      const goalsWithStatus = sourceGoals.map((goal) => ({
        ...goal,
        status: automatedGoalStatus(goal, todayISO),
      }));
      await syncGoalReminderNotifications(userId, goalsWithStatus);
    },
    [todayISO, userId]
  );

  const groups = useMemo<TypeGroup[]>(
    () =>
      managedTypes.map((goalType) => {
        const goalsByType = trackableGoals.filter((goal) => goal.type === goalType);
        const normalized = normalizeTypeSettings(goalsByType, goalType);

        return {
          goalType,
          previewFrequency: normalized.previewFrequency,
          previewTime: normalized.previewTime,
          hasAnyReminder: normalized.hasAnyReminder,
          hasMixedSettings: normalized.hasMixedSettings,
        };
      }),
    [trackableGoals]
  );

  const openEditor = useCallback((group: TypeGroup) => {
    setEditor({
      goalType: group.goalType,
      frequency: group.previewFrequency,
      time: group.previewTime,
    });
    setEditorError(null);
  }, []);

  const closeEditor = useCallback(() => {
    setEditor(null);
    setEditorError(null);
  }, []);

  const patchTypeReminders = useCallback(
    async (
      goalType: ManagedGoalType,
      patch: Partial<Omit<Goal, 'id'>>
    ) => {
      const targets = goals.filter((goal) => goal.type === goalType);
      if (targets.length === 0) {
        Alert.alert('Ei tavoitteita', 'Tästä tyypistä ei löytynyt tavoitteita päivitettäväksi.');
        return null;
      }

      if (!isFirebaseConfigured) {
        await Promise.all(targets.map((goal) => updateLocalGoal(userId, goal.id, patch)));
        const nextGoals = await listLocalGoals(userId);
        setGoals(nextGoals);
        return nextGoals;
      }

      await Promise.all(targets.map((goal) => updateGoal(userId, goal.id, patch)));
      const nextGoals = goals.map((goal) => (goal.type === goalType ? { ...goal, ...patch } : goal));
      setGoals(nextGoals);
      return nextGoals;
    },
    [goals, userId]
  );

  const saveEditor = useCallback(async () => {
    if (!editor) return;

    const time = editor.time.trim();
    if (!isHHmm(time)) {
      setEditorError('Anna aika muodossa HH:mm.');
      return;
    }
    const frequency =
      editor.goalType === 'deadline'
        ? editor.frequency
        : minimumReminderFrequency(editor.goalType);
    if (!frequency) return;

    setSavingType(editor.goalType);
    setEditorError(null);
    try {
      const notificationsEnabled = await initializeNotifications();
      const nextGoals = await patchTypeReminders(editor.goalType, {
        reminderTime: time,
        reminderFrequency: frequency,
      });
      if (nextGoals) {
        await syncRemindersNow(nextGoals);
        if (!notificationsEnabled) {
          Alert.alert(
            'Ilmoitukset eivät ole käytössä',
            'Salli sovellukselle ilmoitukset puhelimen asetuksissa, jotta muistutukset voidaan toimittaa.'
          );
        }
        closeEditor();
      }
    } catch (error) {
      console.warn('Failed to update type reminder settings.', error);
      Alert.alert('Virhe', 'Ilmoitusasetusten päivitys ei onnistunut.');
    } finally {
      setSavingType(null);
    }
  }, [closeEditor, editor, patchTypeReminders, syncRemindersNow]);

  const clearTypeReminders = useCallback(
    async (goalType: ManagedGoalType) => {
      const fallbackFrequency = minimumReminderFrequency(goalType) ?? 'daily';
      setSavingType(goalType);
      try {
        const nextGoals = await patchTypeReminders(goalType, {
          reminderTime: '',
          reminderFrequency: fallbackFrequency,
        });
        if (nextGoals) {
          await syncRemindersNow(nextGoals);
        }
        if (nextGoals && editor?.goalType === goalType) {
          closeEditor();
        }
      } catch (error) {
        console.warn('Failed to clear type reminder settings.', error);
        Alert.alert('Virhe', 'Ilmoitusten poisto ei onnistunut.');
      } finally {
        setSavingType(null);
      }
    },
    [closeEditor, editor?.goalType, patchTypeReminders, syncRemindersNow]
  );

  if (!isUserSessionReady) {
    return (
      <ThemedView style={[styles.screen, { backgroundColor: palette.screenBg }]}>
        <View style={styles.loadingWrap}>
          <ThemedText style={{ color: palette.textMuted }}>Valmistellaan ilmoituksia...</ThemedText>
        </View>
      </ThemedView>
    );
  }

  return (
    <ThemedView style={[styles.screen, { backgroundColor: palette.screenBg }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.titleWrap}>
          <ThemedText type="title" style={{ color: palette.textPrimary }}>Ilmoitukset</ThemedText>
          <ThemedText style={{ color: palette.textMuted }}>
            Muokkaa ilmoituksia tyypeittäin. Tallennus päivittää kaikki saman tyypin tavoitteet.
          </ThemedText>
        </View>

        {groups.map((group) => {
          const isEditing = editor?.goalType === group.goalType;
          const isSaving = savingType === group.goalType;

          return (
            <View
              key={group.goalType}
              style={[styles.card, { backgroundColor: palette.cardBg, borderColor: palette.cardBorder }]}>
              <ThemedText type="defaultSemiBold" style={{ color: palette.textPrimary }}>{typeLabel(group.goalType)}</ThemedText>
              <ThemedText style={{ color: palette.textMuted }}>
                {group.hasAnyReminder ? 'Ilmoitukset päällä' : 'Ilmoitukset ei päällä'}
              </ThemedText>
              {group.goalType === 'deadline' && group.hasAnyReminder ? (
                <ThemedText style={{ color: palette.textMuted }}>
                  Toistuvuus: {frequencyLabel(group.previewFrequency)} klo {group.previewTime}
                </ThemedText>
              ) : null}
              {group.hasMixedSettings ? (
                <ThemedText style={[styles.warningText, { color: palette.warningText }]}>
                  Tyypin tavoitteissa on eri asetuksia. Tallennus yhtenäistää ne.
                </ThemedText>
              ) : null}

              <View style={styles.actionRow}>
                <Pressable
                  style={[styles.button, styles.secondaryButton, { borderColor: palette.inputBorder }]}
                  onPress={() => openEditor(group)}
                  disabled={isSaving}>
                  <ThemedText style={[styles.buttonText, { color: palette.secondaryText }]}>
                    Muokkaa tyyppiä
                  </ThemedText>
                </Pressable>
                <Pressable
                  style={[styles.button, styles.secondaryButton, { borderColor: palette.dangerBorder }]}
                  onPress={() => {
                    void clearTypeReminders(group.goalType);
                  }}
                  disabled={isSaving}>
                  <ThemedText style={[styles.secondaryButtonText, { color: palette.dangerText }]}>Poista ilmoitukset</ThemedText>
                </Pressable>
              </View>

              {isEditing ? (
                <View style={styles.editorWrap}>
                  {editor.goalType === 'deadline' ? (
                    <View style={styles.frequencyEditorWrap}>
                      <ThemedText style={[styles.editorLabel, { color: palette.textMuted }]}>Toistuvuus</ThemedText>
                      <View style={styles.frequencyRow}>
                        {reminderFrequencyOptions.map((frequency) => {
                          const isSelected = editor.frequency === frequency;
                          return (
                            <Pressable
                              key={frequency}
                              style={[
                                styles.frequencyOption,
                                {
                                  borderColor: isSelected ? palette.successBorder : palette.inputBorder,
                                  backgroundColor: isSelected ? 'rgba(127, 203, 127, 0.18)' : 'transparent',
                                },
                              ]}
                              onPress={() =>
                                setEditor((current) =>
                                  current ? { ...current, frequency } : current
                                )
                              }>
                              <ThemedText
                                style={[
                                  styles.frequencyOptionText,
                                  { color: isSelected ? palette.successText : palette.secondaryText },
                                ]}>
                                {frequencyLabel(frequency)}
                              </ThemedText>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  ) : null}
                  <ThemedText style={[styles.editorLabel, { color: palette.textMuted }]}>Muistutusaika (HH:mm)</ThemedText>
                  <TextInput
                    style={[
                      styles.input,
                      {
                        backgroundColor: palette.inputBg,
                        borderColor: palette.inputBorder,
                        color: palette.inputText,
                      },
                    ]}
                    value={editor.time}
                    onChangeText={(value) =>
                      setEditor((current) => (current ? { ...current, time: value } : current))
                    }
                    placeholder="19:00"
                    placeholderTextColor={palette.inputPlaceholder}
                    autoCapitalize="none"
                  />

                  {editorError ? <ThemedText style={[styles.errorText, { color: palette.errorText }]}>{editorError}</ThemedText> : null}

                  <View style={styles.actionRow}>
                    <Pressable
                      style={[styles.button, styles.secondaryButton, { borderColor: palette.successBorder }]}
                      onPress={() => {
                        void saveEditor();
                      }}
                      disabled={isSaving}>
                      <ThemedText style={[styles.buttonText, { color: palette.successText }]}>
                        Tallenna kaikille
                      </ThemedText>
                    </Pressable>
                    <Pressable
                      style={[styles.button, styles.secondaryButton, { borderColor: palette.inputBorder }]}
                      onPress={closeEditor}
                      disabled={isSaving}>
                      <ThemedText style={[styles.secondaryButtonText, { color: palette.secondaryText }]}>Peruuta</ThemedText>
                    </Pressable>
                  </View>
                </View>
              ) : null}
            </View>
          );
        })}
      </ScrollView>
    </ThemedView>
  );
}

function normalizeTypeSettings(goals: Goal[], goalType: ManagedGoalType) {
  const minimum = minimumReminderFrequency(goalType) ?? 'daily';

  if (goals.length === 0) {
    return {
      previewFrequency: minimum,
      previewTime: '19:00',
      hasAnyReminder: false,
      hasMixedSettings: false,
    };
  }

  const normalized = goals.map((goal) => ({
    time: goal.reminderTime?.trim() ?? '',
    frequency: goal.reminderFrequency ?? minimum,
  }));

  const sample = normalized.find((item) => item.time.length > 0) ?? normalized[0];
  const sampleSignature = `${sample.time}|${sample.frequency}`;

  return {
    previewFrequency: sample.frequency,
    previewTime: sample.time || '19:00',
    hasAnyReminder: normalized.some((item) => item.time.length > 0),
    hasMixedSettings: normalized.some((item) => `${item.time}|${item.frequency}` !== sampleSignature),
  };
}

function toISODate(date: Date) {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, '0');
  const d = `${date.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function isHHmm(value: string) {
  return /^([01]\d|2[0-3]):([0-5]\d)$/.test(value);
}

function typeLabel(type: ManagedGoalType) {
  if (type === 'daily') return 'Päivittäinen';
  if (type === 'weekly') return 'Viikoittainen';
  if (type === 'monthly') return 'Kuukausittainen';
  if (type === 'deadline') return 'Deadline';
  return 'Vuosittainen';
}

function minimumReminderFrequency(type: GoalType): ReminderFrequency | null {
  if (type === 'daily') return 'daily';
  if (type === 'weekly') return 'weekly';
  if (type === 'monthly') return 'monthly';
  if (type === 'yearly') return 'yearly';
  if (type === 'deadline') return 'daily';
  return 'daily';
}

function frequencyLabel(value: ReminderFrequency) {
  if (value === 'daily') return 'Päivittäin';
  if (value === 'weekly') return 'Viikoittain';
  if (value === 'monthly') return 'Kuukausittain';
  return 'Vuosittain';
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  loadingWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    padding: 20,
    gap: 12,
    paddingBottom: 28,
  },
  titleWrap: {
    gap: 4,
    marginBottom: 2,
  },
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    gap: 10,
  },
  warningText: {
    fontSize: 12,
    color: '#D96C6C',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
    flexWrap: 'wrap',
  },
  button: {
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    fontSize: 12,
    fontWeight: '700',
  },
  secondaryButton: {
    borderWidth: 1,
    backgroundColor: 'transparent',
  },
  secondaryButtonText: {
    fontSize: 12,
    fontWeight: '700',
  },
  editorWrap: {
    gap: 8,
    paddingTop: 4,
  },
  frequencyEditorWrap: {
    gap: 6,
  },
  frequencyRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  frequencyOption: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  frequencyOptionText: {
    fontSize: 12,
    fontWeight: '700',
  },
  editorLabel: {
    fontSize: 12,
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  errorText: {
    color: '#D96C6C',
    fontSize: 12,
  },
});

