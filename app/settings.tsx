// Settings: account (from useMe), server host + change action, theme mode
// (read-only — see note below), an About/NFC info section, and sign out.
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import {
  ActivityIndicator,
  Badge,
  Button,
  Divider,
  HelperText,
  List,
  SegmentedButtons,
  Text,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ScrollView } from 'react-native-gesture-handler';

import { useMe } from '@/api/hooks';
import { useAuth } from '@/auth/AuthContext';
import { authErrorMessage } from '@/components/auth/errorMessage';
import { useThemeMode } from '@/theme-mode';
import { getLocalDb } from '@/local/expoDb';
import { localInventorySize } from '@/local/push';
import type { ThemeMode } from '@/lib/config';

export default function SettingsScreen() {
  const { user: authUser, host, token, signOut, mode: appMode, enterStandalone, leaveStandalone } = useAuth();
  const standalone = appMode === 'standalone';
  // Spools kept on this phone from standalone mode, offered to the server.
  const [phoneSpools, setPhoneSpools] = useState(0);
  useEffect(() => {
    if (standalone) return;
    getLocalDb()
      .then(localInventorySize)
      .then((s) => setPhoneSpools(s.spools + s.storageLocations + s.customFilamentTypes))
      .catch(() => setPhoneSpools(0));
  }, [standalone]);

  const onUseStandalone = () =>
    Alert.alert(
      'Use without a server?',
      'The app switches to the inventory kept on this phone. You stay signed in to the server and can switch back from Settings.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Switch', onPress: () => void enterStandalone() },
      ],
    );

  const onConnectServer = async () => {
    await leaveStandalone();
    // The route guard takes it from here: onboarding without a host, else login.
    router.replace(host ? '/(auth)/login' : '/(auth)/onboarding');
  };
  const router = useRouter();
  const { mode, setMode } = useThemeMode();

  // Only fetch /users/me when we actually have a session.
  const { data: me, isLoading, isError, error, refetch } = useMe(!!token);

  const [signingOut, setSigningOut] = useState(false);

  // Prefer freshly-fetched user, fall back to the bootstrap user from auth.
  const user = me ?? authUser;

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
                  user.isSuperAdmin && !standalone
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

        {/* ---- Server / standalone ---- */}
        {standalone ? (
          <List.Section>
            <List.Subheader>Standalone mode</List.Subheader>
            <List.Item
              title="Inventory on this phone"
              description="No server is used. Printers, other users and the web app need one."
              descriptionNumberOfLines={3}
              left={(props) => <List.Icon {...props} icon="cellphone" />}
            />
            <List.Item
              title="Filament catalogue"
              description="Import or refresh the OpenPrintTag database"
              left={(props) => <List.Icon {...props} icon="book-open-variant" />}
              onPress={() => router.push('/catalogue')}
            />
            <List.Item
              title="Connect to a server"
              description="Sign in to a SpoolSync server. This phone's inventory is kept, and you can move it to the server from Settings."
              descriptionNumberOfLines={4}
              left={(props) => <List.Icon {...props} icon="server-network" />}
              onPress={onConnectServer}
            />
          </List.Section>
        ) : (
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
            {phoneSpools > 0 ? (
              <List.Item
                title="Move phone inventory to this server"
                description="Spools and storage kept on this phone in standalone mode"
                left={(props) => <List.Icon {...props} icon="cloud-upload" />}
                onPress={() => router.push('/move-to-server')}
              />
            ) : null}
            <List.Item
              title="Use without a server"
              description="Switch to an inventory kept on this phone"
              left={(props) => <List.Icon {...props} icon="cellphone" />}
              onPress={onUseStandalone}
            />
          </List.Section>
        )}

        <Divider />

        {/* ---- Appearance ---- */}
        <List.Section>
          <List.Subheader>Appearance</List.Subheader>
          <View style={{ paddingHorizontal: 16, paddingTop: 4 }}>
            <SegmentedButtons
              value={mode}
              onValueChange={(v) => setMode(v as ThemeMode)}
              buttons={[
                { value: 'system', label: 'System', icon: 'cellphone' },
                { value: 'light', label: 'Light', icon: 'white-balance-sunny' },
                { value: 'dark', label: 'Dark', icon: 'weather-night' },
              ]}
            />
          </View>
          <HelperText type="info" visible style={{ paddingHorizontal: 16 }}>
            {mode === 'system'
              ? "Following your device's system theme."
              : `Always ${mode}.`}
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
            description="Tap the scan button in the Spools search bar to read a spool's NFC tag. Tags use lowercase, colon-separated hex UIDs (e.g. 04:a3:2f:8b)."
            descriptionNumberOfLines={4}
            left={(props) => <List.Icon {...props} icon="nfc" />}
          />
        </List.Section>

        <Divider />

        {/* ---- Sign out ---- */}
        {standalone ? null : (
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
        )}

        <Text variant="bodySmall" style={{ textAlign: 'center', opacity: 0.5, paddingBottom: 16 }}>
          Self-hosted filament inventory.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}
