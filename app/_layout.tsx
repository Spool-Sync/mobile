import { QueryClientProvider } from '@tanstack/react-query';
import { Slot, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect } from 'react';
import { useColorScheme } from 'react-native';
import { ActivityIndicator } from 'react-native-paper';
import { PaperProvider } from 'react-native-paper';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { View } from 'react-native';

import { AuthProvider, useAuth } from '@/auth/AuthContext';
import { queryClient } from '@/lib/queryClient';
import { getTheme } from '@/theme';

/**
 * Route guard: redirect to onboarding (no host), login (no token), or into the
 * app (authenticated) based on auth state. Runs after bootstrap completes.
 */
function AuthGate({ children }: { children: React.ReactNode }) {
  const { host, token, isLoading } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;

    const inAuthGroup = segments[0] === '(auth)';

    if (!host) {
      // No host configured → onboarding.
      router.replace('/(auth)/onboarding');
    } else if (!token) {
      if (!inAuthGroup) router.replace('/(auth)/login');
    } else if (inAuthGroup) {
      // Authenticated but stuck on an auth screen → into the app.
      router.replace('/(tabs)/spools');
    }
  }, [host, token, isLoading, segments, router]);

  if (isLoading) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return <>{children}</>;
}

export default function RootLayout() {
  const scheme = useColorScheme();
  const theme = getTheme(scheme);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <PaperProvider theme={theme}>
            <AuthProvider>
              <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
              <AuthGate>
                <Slot />
              </AuthGate>
            </AuthProvider>
          </PaperProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
