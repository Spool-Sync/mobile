// First-run host setup: collect the self-hosted SpoolSync server URL, validate
// and normalize it, persist via auth.setHost(), then route to login.
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { Button, HelperText, Text, TextInput } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/auth/AuthContext';
import { authErrorMessage } from '@/components/auth/errorMessage';
import { validateHost } from '@/components/auth/validateHost';

export default function OnboardingScreen() {
  const { setHost, host, enterStandalone } = useAuth();
  const router = useRouter();

  // Pre-fill with the previously saved host (e.g. when arriving here via
  // "Change server host"); the host is persisted across launches in SecureStore.
  const [value, setValue] = useState(host);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const onStandalone = async () => {
    setSubmitting(true);
    try {
      await enterStandalone();
      router.replace('/(tabs)');
    } finally {
      setSubmitting(false);
    }
  };

  const onSubmit = async () => {
    const { value: normalized, error: validationError } = validateHost(value);
    if (validationError) {
      setError(validationError);
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      // No connectivity-check hook exists in the shared API layer, so we persist
      // the host here; login will surface an unreachable/wrong-host error.
      await setHost(normalized);
      router.replace('/(auth)/login');
    } catch (e) {
      setError(authErrorMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 16 }}
          keyboardShouldPersistTaps="handled"
        >
          <Text variant="headlineMedium">Connect to SpoolSync</Text>
          <Text variant="bodyMedium">
            SpoolSync is self-hosted. Enter the address of your own server — for
            example <Text style={{ fontWeight: '600' }}>https://my.spoolsync.example</Text>.
          </Text>

          <View>
            <TextInput
              label="Server URL"
              mode="outlined"
              placeholder="https://my.spoolsync.example"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="url"
              keyboardType="url"
              returnKeyType="go"
              value={value}
              error={!!error}
              disabled={submitting}
              onChangeText={(text) => {
                setValue(text);
                if (error) setError(null);
              }}
              onSubmitEditing={onSubmit}
            />
            <HelperText type={error ? 'error' : 'info'} visible>
              {error ?? 'Include http:// or https://. We assume https:// if omitted.'}
            </HelperText>
          </View>

          <Button
            mode="contained"
            loading={submitting}
            disabled={submitting || !value.trim()}
            onPress={onSubmit}
          >
            Continue
          </Button>

          <View style={{ marginTop: 24, gap: 8 }}>
            <Text variant="titleMedium">No server?</Text>
            <Text variant="bodyMedium">
              Keep your spools on this phone instead. You can scan and write tags, weigh with a
              Bluetooth scale and organise storage. Printers, other users and the web app need a
              server; you can move the inventory to one later.
            </Text>
            <Button mode="outlined" icon="cellphone" disabled={submitting} onPress={onStandalone}>
              Use without a server
            </Button>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
