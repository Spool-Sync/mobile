import {
  DarkTheme as NavDarkTheme,
  DefaultTheme as NavLightTheme,
  ThemeProvider,
} from '@react-navigation/native';
import { QueryClientProvider } from '@tanstack/react-query';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { ActivityIndicator } from 'react-native-paper';
import { PaperProvider } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { View } from 'react-native';

import { AuthProvider, useAuth } from '@/auth/AuthContext';
import { BleScalesBridge } from '@/components/BleScalesBridge';
import { queryClient } from '@/lib/queryClient';
import { getTheme } from '@/theme';
import { ThemeModeProvider, useThemeMode } from '@/theme-mode';

/**
 * Route guard: redirect to onboarding (no host), login (no token), or into the
 * app (authenticated) based on auth state. Runs after bootstrap completes.
 */
function AuthGate({ children }: { children: React.ReactNode }) {
  const { host, token, isLoading, mode } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;

    const inAuthGroup = segments[0] === '(auth)';

    if (mode === 'standalone') {
      // No server, no sign-in: straight into the app.
      if (inAuthGroup) router.replace('/(tabs)');
    } else if (!host) {
      // No host configured → onboarding.
      router.replace('/(auth)/onboarding');
    } else if (!token) {
      if (!inAuthGroup) router.replace('/(auth)/login');
    } else if (inAuthGroup) {
      // Authenticated but stuck on an auth screen → into the app (Home).
      router.replace('/(tabs)');
    }
  }, [host, token, isLoading, mode, segments, router]);

  if (isLoading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  // Link the user's BLE scales from launch, once holders can be listed.
  const signedIn = mode === 'standalone' || (!!host && !!token);
  return (
    <>
      {signedIn && <BleScalesBridge />}
      {children}
    </>
  );
}

export default function RootLayout() {
  return (
    <ThemeModeProvider>
      <ThemedRoot />
    </ThemeModeProvider>
  );
}

function ThemedRoot() {
  const { resolvedScheme: scheme } = useThemeMode();
  const theme = getTheme(scheme);

  // Give React Navigation a theme derived from ours so EVERY navigator's scene
  // background (Stack + Tabs) matches — otherwise tab screens paint the RN
  // default background (white) over our themed root.
  const navBase = scheme === 'dark' ? NavDarkTheme : NavLightTheme;
  const navTheme = {
    ...navBase,
    colors: {
      ...navBase.colors,
      background: theme.colors.background,
      card: theme.colors.surface,
      text: theme.colors.onSurface,
      border: theme.colors.outlineVariant,
      primary: theme.colors.primary,
      notification: theme.colors.error,
    },
  };

  return (
    // Apply the theme background at the root so screens (which use transparent
    // SafeAreaViews) don't fall back to a bare white window — otherwise dark-mode
    // light text renders on an unthemed white background and is unreadable.
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <PaperProvider
            theme={theme}
            settings={{
              // Paper v5 doesn't auto-detect @expo/vector-icons; wire MDI in
              // explicitly so component icons (magnify, close, sort, …) render.
              icon: (props) => <MaterialCommunityIcons {...props} />,
            }}
          >
            <AuthProvider>
              <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
              <ThemeProvider value={navTheme}>
                <AuthGate>
                  <Stack
                    screenOptions={{
                    headerStyle: { backgroundColor: theme.colors.surface },
                    headerTintColor: theme.colors.onSurface,
                    headerTitleStyle: { color: theme.colors.onSurface },
                    contentStyle: { backgroundColor: theme.colors.background },
                    // iOS back button: chevron only, no "Back"/previous-title text.
                    headerBackButtonDisplayMode: 'minimal',
                  }}
                >
                  {/* Groups manage their own chrome (tabs / auth stack). */}
                  <Stack.Screen name="index" options={{ headerShown: false }} />
                  <Stack.Screen name="(auth)" options={{ headerShown: false }} />
                  <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                  {/* Root-level detail routes get a header + back button. */}
                  <Stack.Screen name="spool/[spoolId]" options={{ title: 'Spool' }} />
                  <Stack.Screen name="ingest" options={{ title: 'Add spool' }} />
                  <Stack.Screen name="settings" options={{ title: 'Settings' }} />
                  <Stack.Screen name="orders" options={{ title: 'Orders' }} />
                  <Stack.Screen name="printer/[printerId]" options={{ title: 'Printer' }} />
                  <Stack.Screen
                    name="storage/[storageLocationId]"
                    options={{ title: 'Storage location' }}
                  />
                  <Stack.Screen name="esp32/index" options={{ title: 'ESP32 Devices' }} />
                  <Stack.Screen name="esp32/[deviceId]" options={{ title: 'ESP32 Device' }} />
                  <Stack.Screen name="spool-holders/index" options={{ title: 'Spool Holders' }} />
                  <Stack.Screen
                    name="spool-holders/[spoolHolderId]"
                    options={{ title: 'Spool Holder' }}
                  />
                  <Stack.Screen name="weigh" options={{ title: 'Weigh' }} />
                  <Stack.Screen name="opt-inspect" options={{ title: 'Read OpenPrintTag' }} />
                  <Stack.Screen name="catalogue" options={{ title: 'Filament catalogue' }} />
                  <Stack.Screen name="move-to-server" options={{ title: 'Move to server' }} />
                  <Stack.Screen name="files" options={{ title: 'Files' }} />
                  <Stack.Screen name="users" options={{ title: 'Users' }} />
                  <Stack.Screen name="roles" options={{ title: 'Roles' }} />
                  <Stack.Screen
                    name="settings-advanced"
                    options={{ title: 'Advanced settings' }}
                  />
                </Stack>
                </AuthGate>
              </ThemeProvider>
            </AuthProvider>
          </PaperProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
