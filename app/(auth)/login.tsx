// Email/password sign-in via auth.signIn() (which wraps useLogin). Surfaces
// bad-credential / network / wrong-host errors and links back to onboarding to
// change the configured host.
import { makeRedirectUri } from 'expo-auth-session';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { Button, Divider, HelperText, Text, TextInput } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useOidcStatus } from '@/api/hooks';
import { useAuth } from '@/auth/AuthContext';
import { loginErrorMessage } from '@/components/auth/errorMessage';
import { API_PATH } from '@/lib/config';

// Required so the web browser auth session can complete and hand control back.
WebBrowser.maybeCompleteAuthSession();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SSO_FAILED = 'SSO sign-in failed. Please try again or use your password.';

export default function LoginScreen() {
  const { signIn, signInWithToken, host, isLoading } = useAuth();
  const router = useRouter();

  // Surface the "Sign in with SSO" button only when the server has OIDC enabled.
  const { data: oidc } = useOidcStatus(host);
  const ssoEnabled = !!oidc?.enabled;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [ssoBusy, setSsoBusy] = useState(false);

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

  // Open the server's OIDC flow in a web browser. The backend redirects back to
  // our app scheme with `?token=…` (see backend auth.js mobile_redirect support).
  const onSso = async () => {
    setError(null);
    setSsoBusy(true);
    try {
      const redirectUri = makeRedirectUri({ scheme: 'spoolsync', path: 'auth/callback' });
      const authUrl = `${host}${API_PATH}/auth/oidc?mobile_redirect=${encodeURIComponent(
        redirectUri,
      )}`;
      const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUri);

      if (result.type === 'success' && result.url) {
        const token = Linking.parse(result.url).queryParams?.token;
        if (typeof token === 'string' && token) {
          await signInWithToken(token);
          // AuthGate redirects into the app on success.
        } else {
          setError(SSO_FAILED);
        }
      } else if (result.type !== 'cancel' && result.type !== 'dismiss') {
        setError(SSO_FAILED);
      }
    } catch (e) {
      setError(loginErrorMessage(e));
    } finally {
      setSsoBusy(false);
    }
  };

  const busy = submitting || isLoading || ssoBusy;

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

          <Button
            mode="contained"
            loading={submitting || isLoading}
            disabled={busy}
            onPress={onSubmit}
          >
            Sign in
          </Button>

          {ssoEnabled ? (
            <>
              <Divider style={{ marginVertical: 4 }} />
              <Button
                mode="contained-tonal"
                icon="shield-account"
                loading={ssoBusy}
                disabled={busy}
                onPress={onSso}
              >
                Sign in with SSO
              </Button>
            </>
          ) : null}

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
