// Settings: account (from useMe), server host + change action, theme mode
// (read-only — see note below), an About/NFC info section, and sign out.
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Alert, useColorScheme, View } from 'react-native';
import {
  ActivityIndicator,
  Badge,
  Button,
  Divider,
  HelperText,
  List,
  Switch,
  Text,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ScrollView } from 'react-native-gesture-handler';

import { useMe } from '@/api/hooks';
import { useAuth } from '@/auth/AuthContext';
import { authErrorMessage } from '@/components/auth/errorMessage';

export default function SettingsScreen() {
  const { user: authUser, host, token, signOut } = useAuth();
  const router = useRouter();
  const scheme = useColorScheme();

  // Only fetch /users/me when we actually have a session.
  const { data: me, isLoading, isError, error, refetch } = useMe(!!token);

  const [signingOut, setSigningOut] = useState(false);

  // Prefer freshly-fetched user, fall back to the bootstrap user from auth.
  const user = me ?? authUser;
  const isDark = scheme === 'dark';

  const onSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
      // AuthGate redirects to login once the token is cleared.
    } catch (e) {
      Alert.alert('Sign out failed', authErrorMessage(e));
    } finally {
      setSigningOut(false);
    }
  };

  const appVersion =
    Constants.expoConfig?.version ?? Constants.nativeAppVersion ?? 'dev';

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={{ paddingVertical: 8 }}>
        {/* ---- Account ---- */}
        <List.Section>
          <List.Subheader>Account</List.Subheader>

          {isLoading && !user ? (
            <View style={{ paddingVertical: 24, alignItems: 'center' }}>
              <ActivityIndicator />
            </View>
          ) : isError && !user ? (
            <View style={{ paddingHorizontal: 16, paddingBottom: 8, gap: 8 }}>
              <HelperText type="error" visible>
                {authErrorMessage(error)}
              </HelperText>
              <Button mode="outlined" onPress={() => refetch()}>
                Retry
              </Button>
            </View>
          ) : user ? (
            <>
              <List.Item
                title={user.username || 'Unknown user'}
                description={user.email || '—'}
                left={(props) => <List.Icon {...props} icon="account-circle" />}
                right={
                  user.isSuperAdmin
                    ? (props) => (
                        <View {...props} style={{ justifyContent: 'center' }}>
                          <Badge style={{ alignSelf: 'center' }}>Super admin</Badge>
                        </View>
                      )
                    : undefined
                }
              />
            </>
          ) : (
            <List.Item
              title="Not signed in"
              description="No account information available."
              left={(props) => <List.Icon {...props} icon="account-off" />}
            />
          )}
        </List.Section>

        <Divider />

        {/* ---- Server ---- */}
        <List.Section>
          <List.Subheader>Server</List.Subheader>
          <List.Item
            title="Host"
            description={host || 'Not configured'}
            left={(props) => <List.Icon {...props} icon="server-network" />}
          />
          <List.Item
            title="Change host"
            description="Connect to a different SpoolSync server"
            left={(props) => <List.Icon {...props} icon="swap-horizontal" />}
            onPress={() => router.replace('/(auth)/onboarding')}
          />
        </List.Section>

        <Divider />

        {/* ---- Appearance ---- */}
        <List.Section>
          <List.Subheader>Appearance</List.Subheader>
          <List.Item
            title="Dark mode"
            description={isDark ? 'On' : 'Off'}
            left={(props) => (
              <List.Icon {...props} icon={isDark ? 'weather-night' : 'white-balance-sunny'} />
            )}
            right={() => <Switch value={isDark} disabled />}
          />
          <HelperText type="info" visible style={{ paddingHorizontal: 16 }}>
            The app follows your device&apos;s system theme.
          </HelperText>
        </List.Section>

        <Divider />

        {/* ---- About / NFC ---- */}
        <List.Section>
          <List.Subheader>About</List.Subheader>
          <List.Item
            title="SpoolSync"
            description={`Version ${appVersion}`}
            left={(props) => <List.Icon {...props} icon="information-outline" />}
          />
          <List.Item
            title="NFC scanning"
            description="Tap a spool's NFC tag from the Scan tab to look it up. Tags use lowercase, colon-separated hex UIDs (e.g. 04:a3:2f:8b)."
            descriptionNumberOfLines={4}
            left={(props) => <List.Icon {...props} icon="nfc" />}
          />
        </List.Section>

        <Divider />

        {/* ---- Sign out ---- */}
        <View style={{ padding: 16 }}>
          <Button
            mode="contained-tonal"
            icon="logout"
            loading={signingOut}
            disabled={signingOut || !token}
            onPress={onSignOut}
          >
            Sign out
          </Button>
        </View>

        <Text variant="bodySmall" style={{ textAlign: 'center', opacity: 0.5, paddingBottom: 16 }}>
          Self-hosted filament inventory.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}
