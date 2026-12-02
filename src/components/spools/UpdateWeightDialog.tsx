// "Update weight" dialog for the spool detail screen.
//
// When an ESP32 scale is online (load-cell holder whose board reported within
// SCALE_ONLINE_WINDOW_MS) the dialog opens on a scale picker showing each
// scale's live reading; the user can still switch to manual entry. With no
// scale online it is the plain hand-entry field.

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Dialog,
  HelperText,
  RadioButton,
  SegmentedButtons,
  Text,
  TextInput,
} from 'react-native-paper';

import { useOnlineScales } from '@/api/hooks';
import { subscribeHolderWeights } from '@/lib/socket';
import { useBleHolderWeights } from '@/lib/bleScale';
import { useAppTheme } from '@/theme';
import type { Spool, SpoolHolder } from '@/types';
import { formatGrams } from './spoolHelpers';

type Mode = 'scale' | 'manual';

interface Props {
  visible: boolean;
  spool: Spool;
  loading: boolean;
  onDismiss: () => void;
  /** Gross weight in grams. */
  onSubmit: (weight_g: number) => void;
  /** Validation message for a bad manual entry. */
  onInvalid: (message: string) => void;
}

function scaleLabel(h: SpoolHolder): string {
  const device = h.esp32Device?.name;
  const name = h.name ?? h.spoolHolderId.slice(0, 8);
  return device ? `${device} — ${name}` : name;
}

/** Prefer the scale this spool already sits on, then an ingest point, then the first. */
function defaultScale(scales: SpoolHolder[], spoolId: string): string | undefined {
  return (
    scales.find((h) => h.associatedSpoolId === spoolId)?.spoolHolderId ??
    scales.find((h) => h.assignmentType === 'INGEST_POINT')?.spoolHolderId ??
    scales[0]?.spoolHolderId
  );
}

export function UpdateWeightDialog({
  visible,
  spool,
  loading,
  onDismiss,
  onSubmit,
  onInvalid,
}: Props): React.ReactElement {
  const theme = useAppTheme();
  const scales = useOnlineScales(visible);
  const online = scales.data ?? [];

  const [mode, setMode] = useState<Mode>('manual');
  const [manual, setManual] = useState('');
  const [holderId, setHolderId] = useState<string | undefined>(undefined);
  const [live, setLive] = useState<Record<string, number>>({});
  // The user picked a mode themselves this session — stop auto-defaulting.
  const userChoseMode = useRef(false);

  // Reset each time the dialog opens.
  useEffect(() => {
    if (!visible) return;
    userChoseMode.current = false;
    setManual(String(Math.round(spool.currentWeight_g)));
    setLive({});
    setHolderId(undefined);
    setMode('manual');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Default to the scale picker once online scales are known.
  useEffect(() => {
    if (!visible || online.length === 0) return;
    setHolderId((cur) =>
      cur && online.some((h) => h.spoolHolderId === cur) ? cur : defaultScale(online, spool.spoolId),
    );
    if (!userChoseMode.current) setMode('scale');
  }, [visible, online, spool.spoolId]);

  // Live readings over the socket while open.
  useEffect(() => {
    if (!visible) return;
    return subscribeHolderWeights((u) =>
      setLive((prev) => ({ ...prev, [u.spoolHolderId]: u.currentWeight_g })),
    );
  }, [visible]);

  // Bluetooth first (fresher, linked from launch), then the socket, then the last report.
  const bleWeights = useBleHolderWeights();
  const readingFor = (h: SpoolHolder): number | null =>
    bleWeights[h.spoolHolderId]?.weight_g ??
    live[h.spoolHolderId] ??
    (typeof h.currentWeight_g === 'number' ? h.currentWeight_g : null);

  const selected = online.find((h) => h.spoolHolderId === holderId);
  const scaleWeight = selected ? readingFor(selected) : null;

  const core = spool.coreWeight_g ?? spool.filamentType?.spoolWeight_g ?? 0;
  const net = useMemo(
    () => (scaleWeight != null ? Math.max(0, scaleWeight - core) : null),
    [scaleWeight, core],
  );

  const showScale = mode === 'scale' && online.length > 0;

  const submit = () => {
    if (showScale) {
      if (scaleWeight == null) return;
      onSubmit(Math.round(scaleWeight * 10) / 10);
      return;
    }
    const value = Number(manual);
    if (manual.trim() === '' || !Number.isFinite(value) || value < 0) {
      onInvalid('Enter a valid weight in grams.');
      return;
    }
    onSubmit(value);
  };

  return (
    <Dialog visible={visible} onDismiss={onDismiss}>
      <Dialog.Title>Update weight</Dialog.Title>
      <Dialog.Content>
        {online.length > 0 ? (
          <SegmentedButtons
            value={mode}
            onValueChange={(v) => {
              userChoseMode.current = true;
              setMode(v as Mode);
            }}
            density="small"
            buttons={[
              { value: 'scale', label: 'Scale', icon: 'scale' },
              { value: 'manual', label: 'Manual', icon: 'pencil' },
            ]}
            style={styles.segment}
          />
        ) : scales.isLoading ? (
          <ActivityIndicator size="small" style={styles.loader} />
        ) : null}

        {showScale ? (
          <>
            <RadioButton.Group value={holderId ?? ''} onValueChange={setHolderId}>
              {online.map((h) => {
                const w = readingFor(h);
                return (
                  <RadioButton.Item
                    key={h.spoolHolderId}
                    value={h.spoolHolderId}
                    label={`${scaleLabel(h)}\n${w != null ? formatGrams(w) : 'No reading yet'}`}
                    labelVariant="bodyMedium"
                    style={styles.radio}
                  />
                );
              })}
            </RadioButton.Group>
            {scaleWeight != null ? (
              <View style={styles.preview}>
                <Text variant="headlineMedium" style={styles.bigWeight}>
                  {formatGrams(scaleWeight)}
                </Text>
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                  Net filament {formatGrams(net ?? 0)} (minus {formatGrams(core)} spool)
                </Text>
              </View>
            ) : (
              <HelperText type="info">Place the spool on the scale — waiting for a reading.</HelperText>
            )}
          </>
        ) : scales.isLoading ? null : (
          <>
            <TextInput
              label="Weight (g)"
              mode="outlined"
              keyboardType="numeric"
              value={manual}
              onChangeText={(t) => setManual(t.replace(/[^0-9.]/g, ''))}
              autoFocus={!userChoseMode.current}
            />
            <HelperText type="info">Total current weight of the spool in grams.</HelperText>
          </>
        )}
      </Dialog.Content>
      <Dialog.Actions>
        <Button onPress={onDismiss}>Cancel</Button>
        <Button
          loading={loading}
          disabled={loading || (showScale && scaleWeight == null)}
          onPress={submit}
        >
          Save
        </Button>
      </Dialog.Actions>
    </Dialog>
  );
}

const styles = StyleSheet.create({
  segment: { marginBottom: 8 },
  loader: { marginBottom: 8 },
  radio: { paddingHorizontal: 0 },
  preview: { alignItems: 'center', paddingTop: 8, gap: 2 },
  bigWeight: { fontWeight: '800' },
});
