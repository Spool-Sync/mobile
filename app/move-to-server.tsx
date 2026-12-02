// Move the inventory kept on this phone in standalone mode to the server the
// app is signed in to. The server merges it: what it already holds (the same
// spool by tag or id, the same type, the same location) is not copied again,
// and for each such record the more recently changed side wins.
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet } from 'react-native';
import { ActivityIndicator, Button, Card, HelperText, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/auth/AuthContext';
import apiClient, { type ApiError } from '@/lib/apiClient';
import { getLocalDb } from '@/local/expoDb';
import {
  buildImportPayload,
  clearLocalInventory,
  localInventorySize,
  type ImportCounts,
  type ImportResult,
  type LocalInventorySize,
} from '@/local/push';

function line(label: string, c: ImportCounts): string {
  const parts = [
    c.created && `${c.created} added`,
    c.updated && `${c.updated} updated (newer on the phone)`,
    c.kept && `${c.kept} already there (newer or same on the server)`,
  ].filter(Boolean);
  return `${label}: ${parts.length ? parts.join(', ') : 'none'}`;
}

export default function MoveToServerScreen() {
  const { host, mode } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const [size, setSize] = useState<LocalInventorySize | null>(null);
  const [pushing, setPushing] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshSize = useCallback(async () => {
    setSize(await localInventorySize(await getLocalDb()));
  }, []);

  useEffect(() => {
    void refreshSize();
  }, [refreshSize]);

  const push = async () => {
    setPushing(true);
    setError(null);
    try {
      const payload = await buildImportPayload(await getLocalDb());
      const { data } = await apiClient.post<ImportResult>('/inventory/import', payload, { timeout: 180_000 });
      setResult(data);
      qc.invalidateQueries();
    } catch (e) {
      const err = e as ApiError;
      setError(
        err.status === 403
          ? 'Your account may not create and edit spools, filament types and storage on this server.'
          : err.status === 404
            ? 'This server is too old to take an inventory. Update SpoolSync on the server first.'
            : err.message,
      );
    } finally {
      setPushing(false);
    }
  };

  const clear = () =>
    Alert.alert(
      'Remove from this phone?',
      'The spools, storage locations and custom filament types kept on this phone are deleted. The server keeps what was moved.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            await clearLocalInventory(await getLocalDb());
            await refreshSize();
            router.back();
          },
        },
      ],
    );

  if (mode === 'standalone') {
    return (
      <SafeAreaView style={styles.center}>
        <Text>Connect to a server first, then move the inventory to it.</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="bodyMedium">
          Sends the inventory kept on this phone to <Text style={{ fontWeight: '600' }}>{host}</Text>.
          Spools the server already has (same NFC tag), and filament types and storage locations
          it already has, are merged rather than added twice: whichever side was changed last is
          kept. Weight history is combined. Nothing is removed from the phone unless you choose
          to afterwards.
        </Text>

        <Card mode="outlined">
          <Card.Content style={{ gap: 4 }}>
            <Text variant="titleMedium">On this phone</Text>
            {size ? (
              <>
                <Text>{size.spools} spools</Text>
                <Text>{size.storageLocations} storage locations</Text>
                <Text>{size.customFilamentTypes} custom filament types</Text>
              </>
            ) : (
              <ActivityIndicator />
            )}
          </Card.Content>
        </Card>

        {result ? (
          <Card mode="outlined">
            <Card.Content style={{ gap: 4 }}>
              <Text variant="titleMedium">Moved</Text>
              <Text>{line('Spools', result.spools)}</Text>
              <Text>{line('Filament types', result.filamentTypes)}</Text>
              <Text>{line('Storage locations', result.storageLocations)}</Text>
              <Text>{line('Sections', result.zones)}</Text>
              <Text>{result.readingsAdded} weight readings added</Text>
              {result.warnings.map((w) => (
                <HelperText key={w} type="info" visible>
                  {w}
                </HelperText>
              ))}
            </Card.Content>
          </Card>
        ) : null}

        {error ? (
          <HelperText type="error" visible>
            {error}
          </HelperText>
        ) : null}

        <Button
          mode="contained"
          icon="cloud-upload"
          loading={pushing}
          disabled={pushing || !size || (size.spools === 0 && size.storageLocations === 0 && size.customFilamentTypes === 0)}
          onPress={push}
        >
          {result ? 'Move again' : 'Move to this server'}
        </Button>
        {result ? (
          <Button mode="outlined" icon="delete-outline" onPress={clear}>
            Remove from this phone
          </Button>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
});
