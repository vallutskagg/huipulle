import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import * as SplashScreen from 'expo-splash-screen';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Image, Text, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import 'react-native-reanimated';

import { AppThemeProvider, useAppTheme } from '@/components/app-theme-provider';
import { Colors } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import {
  initializeNotifications,
  registerQuickCheckinNotificationResponses,
} from '@/lib/notifications';
import { initializeUserSession, useUserSession } from '@/lib/user';

export const unstable_settings = {
  anchor: '(tabs)',
};

void SplashScreen.preventAutoHideAsync().catch(() => {
  // Ignore if splash screen is already handled by the runtime.
});

export default function RootLayout() {
  return (
    <AppThemeProvider>
      <RootNavigator />
    </AppThemeProvider>
  );
}

function RootNavigator() {
  const colorScheme = useColorScheme();
  const { isReady: isThemeReady } = useAppTheme();
  const { isReady: isUserSessionReady, userId } = useUserSession();
  const screenBg = Colors[colorScheme].background;
  const goalScreenBg = colorScheme === 'dark' ? '#0B1428' : '#D2E6FF';
  const topBarBg = colorScheme === 'dark' ? '#0B1428' : '#B8D5EE';
  const goalScreenText = colorScheme === 'dark' ? '#D2E6FF' : '#1E3250';
  const appReady = isUserSessionReady && isThemeReady;

  useEffect(() => {
    void initializeUserSession();
    void initializeNotifications();
  }, []);

  useEffect(() => {
    if (!isUserSessionReady) return;
    const unsubscribe = registerQuickCheckinNotificationResponses(userId);
    return () => {
      unsubscribe();
    };
  }, [isUserSessionReady, userId]);

  useEffect(() => {
    if (!appReady) return;
    void SplashScreen.hideAsync().catch(() => {
      // No-op if already hidden.
    });
  }, [appReady]);

  if (!appReady) {
    return (
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: screenBg }}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 }}>
          <Text style={{ opacity: 0.75, textAlign: 'center' }}>
            Valmistellaan kayttajatilia...
          </Text>
          <StatusBar style="auto" />
        </View>
      </GestureHandlerRootView>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: screenBg }}>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <Stack screenOptions={{ contentStyle: { backgroundColor: screenBg } }}>
          <Stack.Screen
            name="(tabs)"
            options={{ headerShown: false, contentStyle: { backgroundColor: screenBg } }}
          />
          <Stack.Screen name="modal" options={{ presentation: 'modal', title: 'Modal' }} />
          <Stack.Screen
            name="reports"
            options={{
              title: 'Raportit',
              presentation: 'card',
              animation: 'slide_from_right',
              headerStyle: { backgroundColor: topBarBg },
              headerTintColor: goalScreenText,
              headerShadowVisible: false,
              contentStyle: { backgroundColor: goalScreenBg },
            }}
          />
          <Stack.Screen
            name="notifications"
            options={{
              title: 'Ilmoitukset',
              presentation: 'card',
              animation: 'slide_from_right',
              headerStyle: { backgroundColor: topBarBg },
              headerTintColor: goalScreenText,
              headerShadowVisible: false,
              contentStyle: { backgroundColor: goalScreenBg },
            }}
          />
          <Stack.Screen
            name="new-goal"
            options={({ route }) => {
              const params = (route.params ?? {}) as { mode?: string | string[] };
              const modeParam = params.mode;
              const mode = Array.isArray(modeParam) ? modeParam[0] : modeParam;
              return {
                presentation: 'card',
                animation: 'slide_from_right',
                contentStyle: { backgroundColor: goalScreenBg },
                headerStyle: { backgroundColor: goalScreenBg },
                headerTintColor: goalScreenText,
                headerShadowVisible: false,
                headerRight: () => (
                  <Image
                    source={require('../assets/images/vuori3.png')}
                    resizeMode="contain"
                    style={{ width: 36, height: 36, marginRight: 10 }}
                  />
                ),
                title: mode === 'deadline' ? 'Lisää deadline' : 'Uusi tavoite',
              };
            }}
          />
        </Stack>
        <StatusBar style="auto" />
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
