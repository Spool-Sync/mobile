// Email/password sign-in via auth.signIn() (which wraps useLogin). Surfaces
// bad-credential / network / wrong-host errors and links back to onboarding to
// change the configured host.
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { Button, HelperText, Text, TextInput } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/auth/AuthContext';
import { loginErrorMessage } from '@/components/auth/errorMessage';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function LoginScreen() {
  const { signIn, host, isLoading } = useAuth();
  const router = useRouter();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const validate = (): string | null => {
    if (!email.trim()) return 'Enter your email address.';
    if (!EMAIL_RE.test(email.trim())) return 'Enter a valid email address.';
    if (!password) return 'Enter your password.';
    return null;
  };

  const onSubmit = async () => {
    const validationError = validate();
    if (validationError) {
      setError(validationError);
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      await signIn(email.trim(), password);
      // On success the AuthGate redirects into the app; nothing to do here.
    } catch (e) {
      setError(loginErrorMessage(e));
    } finally {
      setSubmitting(false);
    }
  };

  const busy = submitting || isLoading;

  return (
    <SafeAreaView style={{ flex: 1 }}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 12 }}
          keyboardShouldPersistTaps="handled"
        >
          <Text variant="headlineMedium">Sign in</Text>
          {host ? (
            <Text variant="bodySmall" style={{ opacity: 0.7 }}>
              {host}
            </Text>
          ) : null}

          <TextInput
            label="Email"
            mode="outlined"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            returnKeyType="next"
            value={email}
            error={!!error}
            disabled={busy}
            onChangeText={(text) => {
              setEmail(text);
              if (error) setError(null);
            }}
          />

          <TextInput
            label="Password"
            mode="outlined"
            autoCapitalize="none"
            autoComplete="password"
            textContentType="password"
            secureTextEntry={!showPassword}
            returnKeyType="go"
            value={password}
            error={!!error}
            disabled={busy}
            right={
              <TextInput.Icon
                icon={showPassword ? 'eye-off' : 'eye'}
                onPress={() => setShowPassword((v) => !v)}
                forceTextInputFocus={false}
              />
            }
            onChangeText={(text) => {
              setPassword(text);
              if (error) setError(null);
            }}
            onSubmitEditing={onSubmit}
          />

          <HelperText type="error" visible={!!error}>
            {error ?? ' '}
          </HelperText>

          <Button mode="contained" loading={busy} disabled={busy} onPress={onSubmit}>
            Sign in
          </Button>

          <Button
            mode="text"
            disabled={busy}
            onPress={() => router.replace('/(auth)/onboarding')}
          >
            Change server host
          </Button>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
