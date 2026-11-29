// Advanced settings: self-service registration, OIDC single sign-on, printer
// integrations, and API tokens. Registration, OIDC + Integrations are
// super-admin only; API tokens are available to everyone.
// Mirrors the web's advanced-settings feature using Paper Cards and list rows.
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Platform, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  Dialog,
  Divider,
  HelperText,
  IconButton,
  List,
  Portal,
  Snackbar,
  Switch,
  Text,
  TextInput,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ScrollView } from 'react-native-gesture-handler';

import {
  useApiTokens,
  useCreateApiToken,
  useIntegrationStatus,
  useIntegrationTypes,
  useMe,
  useOidcConfig,
  useRegistrationSettings,
  useRevokeApiToken,
  useUpdateOidcConfig,
  useUpdateRegistrationSettings,
  useUploadIntegrationConfig,
} from '@/api/hooks';
import { useAuth } from '@/auth/AuthContext';
import { ErrorState } from '@/components/spools/StateViews';
import { useAppTheme } from '@/theme';
import type {
  ApiToken,
  ApiTokenWithRaw,
  IntegrationType,
  OidcConfig,
} from '@/types';

const MASKED_SECRET = '••••••';

export default function SettingsAdvancedScreen() {
  const { token } = useAuth();
  const { data: me } = useMe(!!token);
  const isAdmin = !!me?.isSuperAdmin;

  const [snack, setSnack] = useState<string | null>(null);

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        {isAdmin ? (
          <>
            <RegistrationSection onNotify={setSnack} />
            <Divider />
            <OidcSection onNotify={setSnack} />
            <Divider />
            <IntegrationsSection onNotify={setSnack} />
            <Divider />
          </>
        ) : null}

        <ApiTokensSection onNotify={setSnack} />

        {!isAdmin ? (
          <Text variant="bodySmall" style={styles.adminNote}>
            Registration, single sign-on and printer integrations are managed
            by an administrator.
          </Text>
        ) : null}
      </ScrollView>

      <Portal>
        <Snackbar
          visible={!!snack}
          onDismiss={() => setSnack(null)}
          duration={2500}
        >
          {snack ?? ''}
        </Snackbar>
      </Portal>
    </SafeAreaView>
  );
}

/* ------------------------------------------------------------------ */
/* Registration                                                        */
/* ------------------------------------------------------------------ */

function RegistrationSection({ onNotify }: { onNotify: (m: string) => void }) {
  const { data, isLoading, error, refetch } = useRegistrationSettings();
  const update = useUpdateRegistrationSettings();
  const enabled = !!data?.registrationEnabled;

  const onToggle = (value: boolean) => {
    update.mutate(
      { registrationEnabled: value },
      {
        onSuccess: (res) => onNotify(res.registrationEnabled ? 'Registration opened' : 'Registration closed'),
        onError: (e) => Alert.alert('Save failed', e.message ?? 'Unable to save the registration setting.'),
      },
    );
  };

  return (
    <List.Section>
      <List.Subheader>Registration</List.Subheader>

      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <View style={styles.sectionLoading}>
          <ActivityIndicator />
        </View>
      ) : (
        <Card mode="elevated" style={styles.card}>
          <Card.Content>
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text variant="titleSmall">Allow anyone to create an account</Text>
                <Text variant="bodySmall" style={styles.muted}>
                  When off, only an administrator can add users.
                </Text>
              </View>
              <Switch value={enabled} disabled={update.isPending} onValueChange={onToggle} />
            </View>
          </Card.Content>
        </Card>
      )}
    </List.Section>
  );
}

/* ------------------------------------------------------------------ */
/* OIDC                                                                */
/* ------------------------------------------------------------------ */

function OidcSection({ onNotify }: { onNotify: (m: string) => void }) {
  const { host } = useAuth();
  const { data, isLoading, error, refetch } = useOidcConfig();
  const update = useUpdateOidcConfig();

  const [enabled, setEnabled] = useState(false);
  const [issuer, setIssuer] = useState('');
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState(MASKED_SECRET);
  const [secretHidden, setSecretHidden] = useState(true);
  const [hydrated, setHydrated] = useState(false);

  // Populate the form once the config arrives.
  useEffect(() => {
    if (data && !hydrated) {
      setEnabled(!!data.enabled);
      setIssuer(data.issuer ?? '');
      setClientId(data.clientId ?? '');
      setClientSecret(data.clientSecret || MASKED_SECRET);
      setHydrated(true);
    }
    // data === null means "no config yet"; leave defaults but mark hydrated.
    if (data === null && !hydrated) setHydrated(true);
  }, [data, hydrated]);

  const redirectUri = useMemo(() => {
    const origin = (host || '').replace(/\/+$/, '');
    return `${origin}/api/v1/auth/oidc/callback`;
  }, [host]);

  const invalid = enabled && (!issuer.trim() || !clientId.trim() || !clientSecret.trim());

  const onSave = () => {
    const body: OidcConfig = {
      enabled,
      issuer: issuer.trim(),
      clientId: clientId.trim(),
      // Send masked value untouched so the server preserves the stored secret.
      clientSecret,
    };
    update.mutate(body, {
      onSuccess: () => onNotify('SSO settings saved'),
      onError: (e) => Alert.alert('Save failed', e.message ?? 'Unable to save SSO settings.'),
    });
  };

  return (
    <List.Section>
      <List.Subheader>Single sign-on (OIDC)</List.Subheader>

      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading && !hydrated ? (
        <View style={styles.sectionLoading}>
          <ActivityIndicator />
        </View>
      ) : (
        <Card mode="elevated" style={styles.card}>
          <Card.Content style={{ gap: 12 }}>
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text variant="titleSmall">Enable OIDC login</Text>
                <Text variant="bodySmall" style={styles.muted}>
                  Allow users to sign in through your identity provider.
                </Text>
              </View>
              <Switch value={enabled} onValueChange={setEnabled} />
            </View>

            <TextInput
              mode="outlined"
              label="Issuer URL"
              value={issuer}
              onChangeText={setIssuer}
              placeholder="https://auth.example.com"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="url"
            />
            <TextInput
              mode="outlined"
              label="Client ID"
              value={clientId}
              onChangeText={setClientId}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TextInput
              mode="outlined"
              label="Client secret"
              value={clientSecret}
              onChangeText={setClientSecret}
              autoCapitalize="none"
              autoCorrect={false}
              secureTextEntry={secretHidden}
              right={
                <TextInput.Icon
                  icon={secretHidden ? 'eye' : 'eye-off'}
                  onPress={() => setSecretHidden((v) => !v)}
                />
              }
            />
            <HelperText type="info" visible style={styles.helperFlush}>
              Leave the secret as “{MASKED_SECRET}” to keep the current value.
            </HelperText>

            <Divider style={{ marginVertical: 4 }} />

            <Text variant="labelLarge">Redirect URI</Text>
            <Text variant="bodySmall" style={styles.muted}>
              Add this to your provider’s allowed callbacks.
            </Text>
            <Text selectable variant="bodyMedium" style={styles.code}>
              {redirectUri}
            </Text>
            <HelperText type="info" visible style={styles.helperFlush}>
              Long-press to copy.
            </HelperText>

            <Button
              mode="contained"
              onPress={onSave}
              loading={update.isPending}
              disabled={update.isPending || invalid}
            >
              Save SSO settings
            </Button>
            {invalid ? (
              <HelperText type="error" visible style={styles.helperFlush}>
                Issuer, client ID, and client secret are required when OIDC is
                enabled.
              </HelperText>
            ) : null}
          </Card.Content>
        </Card>
      )}
    </List.Section>
  );
}

/* ------------------------------------------------------------------ */
/* Integrations                                                        */
/* ------------------------------------------------------------------ */

function IntegrationsSection({ onNotify }: { onNotify: (m: string) => void }) {
  const { data, isLoading, error, refetch } = useIntegrationTypes();
  const upload = useUploadIntegrationConfig();
  const items = data ?? [];

  const [dialogOpen, setDialogOpen] = useState(false);
  const [json, setJson] = useState('');

  const onUpload = () => {
    const text = json.trim();
    if (!text) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      Alert.alert('Invalid JSON', 'The integration config is not valid JSON.');
      return;
    }
    const form = new FormData();
    // Backend expects a multipart file field named "config".
    form.append('config', {
      uri: `data:application/json;base64,${base64(text)}`,
      name: `${(parsed as { id?: string })?.id ?? 'integration'}.json`,
      type: 'application/json',
    } as unknown as Blob);

    upload.mutate(form, {
      onSuccess: (res) => {
        onNotify(`Installed ${res.name}`);
        setDialogOpen(false);
        setJson('');
      },
      onError: (e) =>
        Alert.alert('Upload failed', e.message ?? 'Unable to install integration.'),
    });
  };

  return (
    <List.Section>
      <List.Subheader>Printer integrations</List.Subheader>

      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <View style={styles.sectionLoading}>
          <ActivityIndicator />
        </View>
      ) : items.length === 0 ? (
        <Card mode="elevated" style={styles.card}>
          <Card.Content style={styles.emptyInline}>
            <List.Icon icon="puzzle-outline" />
            <Text variant="bodyMedium" style={styles.muted}>
              No printer integrations installed.
            </Text>
          </Card.Content>
        </Card>
      ) : (
        items.map((it) => <IntegrationRow key={it.id} integration={it} />)
      )}

      <View style={styles.sectionAction}>
        <Button
          mode="contained-tonal"
          icon="upload"
          onPress={() => setDialogOpen(true)}
        >
          Upload integration
        </Button>
      </View>

      <Portal>
        <Dialog visible={dialogOpen} onDismiss={() => setDialogOpen(false)}>
          <Dialog.Title>Upload integration</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodySmall" style={[styles.muted, { marginBottom: 8 }]}>
              Paste the integration’s JSON config below.
            </Text>
            <TextInput
              mode="outlined"
              label="Integration JSON"
              value={json}
              onChangeText={setJson}
              multiline
              numberOfLines={8}
              autoCapitalize="none"
              autoCorrect={false}
              style={{ minHeight: 160 }}
            />
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setDialogOpen(false)} disabled={upload.isPending}>
              Cancel
            </Button>
            <Button
              onPress={onUpload}
              loading={upload.isPending}
              disabled={upload.isPending || !json.trim()}
            >
              Install
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </List.Section>
  );
}

function IntegrationRow({ integration }: { integration: IntegrationType }) {
  const { colors } = useAppTheme();
  const { data: status } = useIntegrationStatus(integration.id);
  const valid = status?.valid;

  const chipColor =
    valid === undefined
      ? { bg: colors.surfaceVariant, fg: colors.onSurfaceVariant }
      : valid
        ? { bg: colors.successContainer, fg: colors.onSuccessContainer }
        : { bg: colors.errorContainer, fg: colors.onErrorContainer };

  const label = integration.displayName || integration.name;

  return (
    <Card mode="elevated" style={styles.card}>
      <Card.Content style={styles.cardRow}>
        <List.Icon icon="printer-3d" />
        <View style={{ flex: 1 }}>
          <View style={styles.titleRow}>
            <Text variant="titleMedium" numberOfLines={1} style={{ flexShrink: 1 }}>
              {label}
            </Text>
            {integration.version ? (
              <Text variant="bodySmall" style={styles.muted}>
                v{integration.version}
              </Text>
            ) : null}
          </View>
          {integration.description ? (
            <Text variant="bodySmall" style={styles.muted} numberOfLines={2}>
              {integration.description}
            </Text>
          ) : null}
        </View>
        <Chip
          compact
          style={{ backgroundColor: chipColor.bg }}
          textStyle={{ color: chipColor.fg }}
        >
          {valid === undefined ? 'Installed' : valid ? 'Active' : 'Error'}
        </Chip>
      </Card.Content>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* API tokens                                                          */
/* ------------------------------------------------------------------ */

function ApiTokensSection({ onNotify }: { onNotify: (m: string) => void }) {
  const { colors } = useAppTheme();
  const { data, isLoading, error, refetch } = useApiTokens();
  const create = useCreateApiToken();
  const revoke = useRevokeApiToken();
  const tokens = data ?? [];

  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [created, setCreated] = useState<ApiTokenWithRaw | null>(null);

  const onCreate = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    create.mutate(
      { name: trimmed },
      {
        onSuccess: (res) => {
          setCreated(res);
          setName('');
          setCreateOpen(false);
        },
        onError: (e) =>
          Alert.alert('Create failed', e.message ?? 'Unable to create token.'),
      },
    );
  };

  const onRevoke = (t: ApiToken) => {
    Alert.alert(
      'Revoke token',
      `Revoke “${t.name}”? Any integration using it will stop working.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Revoke',
          style: 'destructive',
          onPress: () =>
            revoke.mutate(t.tokenId, {
              onSuccess: () => onNotify('Token revoked'),
              onError: (e) =>
                Alert.alert('Revoke failed', e.message ?? 'Unable to revoke token.'),
            }),
        },
      ],
    );
  };

  return (
    <List.Section>
      <List.Subheader>API tokens</List.Subheader>
      <Text variant="bodySmall" style={[styles.muted, styles.sectionIntro]}>
        Long-lived tokens for external integrations. Each token is shown once on
        creation.
      </Text>

      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <View style={styles.sectionLoading}>
          <ActivityIndicator />
        </View>
      ) : tokens.length === 0 ? (
        <Card mode="elevated" style={styles.card}>
          <Card.Content style={styles.emptyInline}>
            <List.Icon icon="key-outline" />
            <Text variant="bodyMedium" style={styles.muted}>
              No API tokens yet.
            </Text>
          </Card.Content>
        </Card>
      ) : (
        tokens.map((t) => (
          <Card key={t.tokenId} mode="elevated" style={styles.card}>
            <Card.Content style={styles.cardRow}>
              <List.Icon icon="key-variant" />
              <View style={{ flex: 1 }}>
                <Text variant="titleMedium" numberOfLines={1}>
                  {t.name}
                </Text>
                <Text variant="bodySmall" style={[styles.muted, styles.mono]}>
                  {t.prefix}…
                </Text>
                <Text variant="bodySmall" style={styles.muted}>
                  Last used {formatDate(t.lastUsedAt)}
                </Text>
              </View>
              <IconButton
                icon="trash-can-outline"
                iconColor={colors.error}
                onPress={() => onRevoke(t)}
                disabled={revoke.isPending}
              />
            </Card.Content>
          </Card>
        ))
      )}

      <View style={styles.sectionAction}>
        <Button mode="contained-tonal" icon="plus" onPress={() => setCreateOpen(true)}>
          Create token
        </Button>
      </View>

      {/* Stage 1: name input */}
      <Portal>
        <Dialog visible={createOpen} onDismiss={() => setCreateOpen(false)}>
          <Dialog.Title>Create API token</Dialog.Title>
          <Dialog.Content>
            <TextInput
              mode="outlined"
              label="Token name"
              value={name}
              onChangeText={setName}
              autoFocus
              placeholder="e.g. Home Assistant"
              returnKeyType="done"
              onSubmitEditing={onCreate}
            />
            <HelperText type="info" visible style={styles.helperFlush}>
              A descriptive label helps you recognize where the token is used.
            </HelperText>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setCreateOpen(false)} disabled={create.isPending}>
              Cancel
            </Button>
            <Button
              onPress={onCreate}
              loading={create.isPending}
              disabled={create.isPending || !name.trim()}
            >
              Create
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      {/* Stage 2: show the raw token once */}
      <Portal>
        <Dialog visible={!!created} onDismiss={() => setCreated(null)} dismissable={false}>
          <Dialog.Title>Token created</Dialog.Title>
          <Dialog.Content>
            <HelperText type="error" visible style={styles.helperFlush}>
              Copy this token now — it will not be shown again.
            </HelperText>
            <TokenRevealBox value={created?.token ?? ''} />
            <HelperText type="info" visible style={styles.helperFlush}>
              Long-press the token to copy it.
            </HelperText>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setCreated(null)}>Done</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </List.Section>
  );
}

function TokenRevealBox({ value }: { value: string }) {
  const { colors } = useAppTheme();
  return (
    <View
      style={[
        styles.tokenBox,
        { backgroundColor: colors.surfaceVariant, borderColor: colors.outline },
      ]}
    >
      <Text selectable variant="bodyMedium" style={[styles.mono, { color: colors.onSurface }]}>
        {value}
      </Text>
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function formatDate(iso?: string | null): string {
  if (!iso) return 'never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'never';
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

// Minimal base64 encoder (UTF-8 safe) for building the data: URI without extra deps.
function base64(input: string): string {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const g = global as any;
  if (typeof g.btoa === 'function') {
    return g.btoa(unescape(encodeURIComponent(input)));
  }
  if (typeof g.Buffer !== 'undefined') {
    return g.Buffer.from(input, 'utf-8').toString('base64');
  }
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const bytes = unescape(encodeURIComponent(input));
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes.charCodeAt(i);
    const b = i + 1 < bytes.length ? bytes.charCodeAt(i + 1) : NaN;
    const c = i + 2 < bytes.length ? bytes.charCodeAt(i + 2) : NaN;
    out += chars[a >> 2];
    out += chars[((a & 3) << 4) | (Number.isNaN(b) ? 0 : b >> 4)];
    out += Number.isNaN(b) ? '=' : chars[((b & 15) << 2) | (Number.isNaN(c) ? 0 : c >> 6)];
    out += Number.isNaN(c) ? '=' : chars[c & 63];
  }
  return out;
}

const styles = StyleSheet.create({
  scroll: { paddingVertical: 8, paddingBottom: 32 },
  sectionLoading: { paddingVertical: 24, alignItems: 'center' },
  sectionIntro: { paddingHorizontal: 16, marginBottom: 4 },
  sectionAction: { paddingHorizontal: 16, paddingTop: 4 },
  card: { marginHorizontal: 16, marginVertical: 6 },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  titleRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  emptyInline: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  muted: { opacity: 0.7 },
  mono: { fontFamily: Platform.OS === 'ios' ? 'Courier New' : 'monospace' },
  code: {
    fontFamily: Platform.OS === 'ios' ? 'Courier New' : 'monospace',
    opacity: 0.85,
  },
  helperFlush: { paddingHorizontal: 0 },
  adminNote: {
    paddingHorizontal: 16,
    paddingTop: 16,
    textAlign: 'center',
    opacity: 0.6,
  },
  tokenBox: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 8,
    padding: 12,
    marginTop: 4,
  },
});
