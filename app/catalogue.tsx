// The OpenPrintTag material database as filament types. On a server this
// starts the server's import (POST /filament-types/sync-openprinttag); in
// standalone mode the phone downloads and reads it itself. Either way the
// screen polls the same status route.
import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { Button, Card, HelperText, ProgressBar, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAuth } from '@/auth/AuthContext';
import apiClient, { type ApiError } from '@/lib/apiClient';
import { queryClient } from '@/lib/queryClient';
import { queryKeys } from '@/api/queryKeys';
import { useAppTheme } from '@/theme';

interface ImportStatus {
  state: 'idle' | 'running' | 'done' | 'failed';
  phase?: string | null;
  progress?: number | null;
  started_at: string | null;
  finished_at: string | null;
  imported: number;
  updated: number;
  skipped: number;
  error: string | null;
}

const PHASES: Record<string, string> = {
  downloading: 'Downloading the database…',
  reading: 'Reading the materials…',
  writing: 'Saving the filament types…',
};

export default function CatalogueScreen() {
  const theme = useAppTheme();
  const standalone = useAuth().mode === 'standalone';
  const [status, setStatus] = useState<ImportStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const running = status?.state === 'running';

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const { data } = await apiClient.get<ImportStatus>('/filament-types/sync-openprinttag');
        if (!active) return;
        setStatus(data);
        if (data.state === 'running') timer = setTimeout(poll, 1000);
        else if (data.state === 'done') queryClient.invalidateQueries({ queryKey: queryKeys.filamentTypes() });
      } catch (e) {
        if (active) setError((e as ApiError).message);
      }
    };
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [running]);

  const start = async () => {
    setError(null);
    try {
      const { data } = await apiClient.post<ImportStatus>('/filament-types/sync-openprinttag');
      setStatus(data);
    } catch (e) {
      const err = e as ApiError;
      setError(err.status === 403 ? 'You are not allowed to import filament types.' : err.message);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text variant="bodyMedium">
          The OpenPrintTag database lists thousands of filaments by brand, with their colour,
          density and spool weights. Importing it fills the filament picker when you add a spool.
          {standalone
            ? ' In standalone mode this phone downloads it from GitHub; nothing about your inventory is sent.'
            : ' The server downloads and imports it.'}
        </Text>

        <Card mode="outlined">
          <Card.Content style={{ gap: 8 }}>
            {!status ? (
              <Text>Checking…</Text>
            ) : running ? (
              <>
                <Text variant="titleMedium">Importing</Text>
                <Text>{PHASES[status.phase ?? ''] ?? 'Working…'}</Text>
                <ProgressBar
                  progress={status.progress ?? 0}
                  indeterminate={status.progress == null}
                  color={theme.colors.primary}
                />
                {standalone ? (
                  <HelperText type="info" visible>
                    This takes a minute or so. You can leave this screen; it carries on.
                  </HelperText>
                ) : null}
              </>
            ) : status.state === 'done' ? (
              <>
                <Text variant="titleMedium">Imported</Text>
                <Text>
                  {status.imported} new, {status.updated} updated
                  {status.skipped ? `, ${status.skipped} skipped` : ''}.
                </Text>
                {status.finished_at ? (
                  <Text variant="bodySmall">{new Date(status.finished_at).toLocaleString()}</Text>
                ) : null}
              </>
            ) : status.state === 'failed' ? (
              <>
                <Text variant="titleMedium">The import failed</Text>
                <HelperText type="error" visible>
                  {status.error}
                </HelperText>
              </>
            ) : (
              <Text>Not imported since the app started.</Text>
            )}
          </Card.Content>
        </Card>

        {error ? (
          <HelperText type="error" visible>
            {error}
          </HelperText>
        ) : null}

        <Button mode="contained" icon="download" disabled={running} loading={running} onPress={start}>
          {status?.state === 'done' ? 'Import again' : 'Import catalogue'}
        </Button>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 16 },
});
