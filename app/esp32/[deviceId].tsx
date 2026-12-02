import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  Dialog,
  HelperText,
  Icon,
  IconButton,
  Portal,
  Snackbar,
  Text,
  TextInput,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { isEsp32DeviceOnline, useEsp32Device, useRegenerateEsp32DeviceToken, useUpdateEsp32Device } from '@/api/hooks';
import type { ApiError } from '@/lib/apiClient';
import type { DetectedChannel } from '@/types';
import { useAppTheme, type AppTheme } from '@/theme';
import { ErrorState } from '@/components/spools/StateViews';

function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '—';
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '—';
  const diff = Date.now() - t;
  if (diff < 0) return 'just now';
  const min = Math.floor(diff / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleString();
}

/** Capability → semantic colors / icon / label mapping (mirrors the web). */
function capabilityStyle(capability: string, colors: AppTheme['colors']) {
  switch (capability) {
    case 'LOAD_CELL':
      return {
        bg: colors.infoContainer,
        fg: colors.onInfoContainer,
        accent: colors.info,
        icon: 'weight',
        label: 'Load Cell',
      };
    case 'NFC':
      return {
        bg: colors.primaryContainer,
        fg: colors.onPrimaryContainer,
        accent: colors.primary,
        icon: 'nfc',
        label: 'NFC',
      };
    case 'MUX':
      return {
        bg: colors.warningContainer,
        fg: colors.onWarningContainer,
        accent: colors.warning,
        icon: 'call-split',
        label: 'Multiplexer',
      };
    default:
      return {
        bg: colors.warningContainer,
        fg: colors.onWarningContainer,
        accent: colors.warning,
        icon: 'help-circle-outline',
        label: 'Unknown',
      };
  }
}

function formatI2c(addr: number | null): string {
  if (addr == null) return 'GPIO';
  return `0x${addr.toString(16).toUpperCase().padStart(2, '0')}`;
}

export default function Esp32DeviceDetailScreen() {
  const { deviceId } = useLocalSearchParams<{ deviceId: string }>();
  const router = useRouter();
  const { colors } = useAppTheme();

  const { data: device, isLoading, error, refetch } = useEsp32Device(deviceId);
  const updateDevice = useUpdateEsp32Device();
  const regenerateToken = useRegenerateEsp32DeviceToken();

  const [renameOpen, setRenameOpen] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [snack, setSnack] = useState<string | null>(null);
  const [tokenOpen, setTokenOpen] = useState(false);
  const [newToken, setNewToken] = useState('');

  if (error) {
    return (
      <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ title: 'Device' }} />
        <ErrorState error={error} onRetry={() => refetch()} />
      </SafeAreaView>
    );
  }

  if (isLoading || !device) {
    return (
      <SafeAreaView style={styles.loading} edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ title: 'Device' }} />
        <ActivityIndicator />
      </SafeAreaView>
    );
  }

  const id = deviceId ?? '';
  const openRename = () => {
    setNameInput(device.name);
    setRenameOpen(true);
  };

  const closeToken = () => {
    setTokenOpen(false);
    setNewToken('');
  };

  const issueToken = () => {
    regenerateToken.mutate(id, {
      onSuccess: (token) => setNewToken(token),
      onError: (e: ApiError) => {
        setSnack(
          e.status === 403
            ? "You don't have permission to issue a device token."
            : e.message || 'Failed to issue a device token.',
        );
      },
    });
  };

  const submitRename = () => {
    const name = nameInput.trim();
    if (!name) {
      setSnack('Enter a device name.');
      return;
    }
    updateDevice.mutate(
      { deviceId: id, body: { name } },
      {
        onSuccess: () => {
          setRenameOpen(false);
          setSnack('Device renamed.');
        },
        onError: (e: ApiError) => {
          setSnack(
            e.status === 403
              ? "You don't have permission to rename this device."
              : e.message || 'Failed to rename device.',
          );
        },
      },
    );
  };

  const channels = device.detectedChannels;
  const holders = device.spoolHolders ?? [];

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
      <Stack.Screen
        options={{
          title: device.name,
          headerRight: () => (
            <IconButton
              icon="pencil"
              accessibilityLabel="Rename device"
              onPress={openRename}
            />
          ),
        }}
      />
      <ScrollView contentContainerStyle={styles.content}>
        {/* Device info */}
        <Card mode="elevated">
          <Card.Title
            title={device.name}
            titleVariant="titleLarge"
            left={(props) => <Icon {...props} source="chip" color={colors.primary} />}
            right={(props) => (
              <IconButton {...props} icon="pencil" onPress={openRename} accessibilityLabel="Rename device" />
            )}
          />
          <Card.Content>
            <FieldRow label="Unique ID" value={device.uniqueDeviceId} mono />
            <FieldRow label="IP address" value={device.ipAddress || '—'} mono />
            <FieldRow label="Status" value={isEsp32DeviceOnline(device) ? 'Online' : 'Offline'} />
            <FieldRow label="Last seen" value={timeAgo(device.lastSeen)} />
            <FieldRow label="Report token" value={device.hasDeviceToken ? 'Issued' : 'None — reports refused'} />
          </Card.Content>
          <Card.Actions>
            <Button icon="key-variant" onPress={() => setTokenOpen(true)}>
              {device.hasDeviceToken ? 'New token' : 'Issue token'}
            </Button>
          </Card.Actions>
        </Card>

        {/* Detected hardware */}
        <Card mode="elevated">
          <Card.Title
            title="Detected Hardware"
            subtitle="Auto-detected via I²C"
          />
          <Card.Content style={{ gap: 10 }}>
            {channels === null ? (
              <InfoBox
                icon="information-outline"
                tone="info"
                text="No I²C scan data yet. The device will report its hardware on the next report cycle."
              />
            ) : channels.length === 0 ? (
              <InfoBox
                icon="alert-outline"
                tone="warning"
                text="I²C scan completed but no devices were found. Check that SDA/SCL are connected (default GPIO 21/22) and that pull-up resistors are in place. The next report cycle will re-scan."
              />
            ) : (
              channels.map((ch, idx) => <ChannelCard key={idx} channel={ch} />)
            )}
          </Card.Content>
        </Card>

        {/* Configured channels */}
        <Card mode="elevated">
          <Card.Title title="Configured Channels" />
          <Card.Content style={{ gap: 8 }}>
            {holders.length === 0 ? (
              <Text variant="bodyMedium" style={{ color: colors.onSurfaceVariant }}>
                No channels configured yet.
              </Text>
            ) : (
              holders.map((h) => (
                <Pressable
                  key={h.spoolHolderId}
                  style={styles.holderRow}
                  onPress={() => router.push(`/spool-holders/${h.spoolHolderId}`)}
                  accessibilityRole="button"
                >
                  <Chip
                    compact
                    style={{ backgroundColor: colors.secondaryContainer }}
                    textStyle={{ color: colors.onSecondaryContainer }}
                  >
                    {h.channel != null ? `ch ${h.channel}` : '—'}
                  </Chip>
                  <Text variant="bodyMedium" style={{ flex: 1 }} numberOfLines={1}>
                    {h.name}
                  </Text>
                  <Icon source="chevron-right" size={20} color={colors.onSurfaceVariant} />
                </Pressable>
              ))
            )}
          </Card.Content>
        </Card>
      </ScrollView>

      <Portal>
        <Dialog visible={renameOpen} onDismiss={() => setRenameOpen(false)}>
          <Dialog.Title>Rename device</Dialog.Title>
          <Dialog.Content>
            <TextInput
              label="Device name"
              mode="outlined"
              value={nameInput}
              onChangeText={setNameInput}
              autoFocus
            />
            <HelperText type="info">A friendly name to identify this ESP32.</HelperText>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setRenameOpen(false)}>Cancel</Button>
            <Button loading={updateDevice.isPending} onPress={submitRename}>
              Save
            </Button>
          </Dialog.Actions>
        </Dialog>

        <Dialog visible={tokenOpen} onDismiss={closeToken}>
          <Dialog.Title>Device report token</Dialog.Title>
          <Dialog.Content>
            {newToken ? (
              <>
                <Text variant="bodyMedium">Copy this token now. It is not shown again.</Text>
                <Text selectable variant="bodyMedium" style={{ fontFamily: 'monospace', marginTop: 8 }}>
                  {newToken}
                </Text>
              </>
            ) : (
              <Text variant="bodyMedium">
                Issue a new token for this device. Any previous token stops working, and the
                device must be re-provisioned with the new one.
              </Text>
            )}
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={closeToken}>{newToken ? 'Done' : 'Cancel'}</Button>
            {!newToken && (
              <Button loading={regenerateToken.isPending} onPress={issueToken}>
                Issue token
              </Button>
            )}
          </Dialog.Actions>
        </Dialog>

        <Snackbar
          visible={snack !== null}
          onDismiss={() => setSnack(null)}
          duration={3000}
          action={{ label: 'OK', onPress: () => setSnack(null) }}
        >
          {snack ?? ''}
        </Snackbar>
      </Portal>
    </SafeAreaView>
  );
}

function ChannelCard({ channel }: { channel: DetectedChannel }) {
  const { colors } = useAppTheme();
  const cap = capabilityStyle(channel.capability, colors);
  return (
    <View style={[styles.channelCard, { backgroundColor: cap.bg, borderLeftColor: cap.accent }]}>
      <Icon source={cap.icon} size={28} color={cap.accent} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text variant="titleSmall" style={{ color: cap.fg }}>
          {`${channel.deviceType} ${formatI2c(channel.i2cAddress)}`}
        </Text>
        <Text variant="bodySmall" style={{ color: cap.fg }}>
          {`Sub-channel ${channel.subChannel}`}
          {channel.suggestedChannel != null ? ` · Suggested ch ${channel.suggestedChannel}` : ''}
        </Text>
        <View style={styles.channelChips}>
          <Chip compact style={{ backgroundColor: colors.surface }} textStyle={{ color: cap.accent }}>
            {cap.label}
          </Chip>
        </View>
      </View>
    </View>
  );
}

function InfoBox({
  icon,
  tone,
  text,
}: {
  icon: string;
  tone: 'info' | 'warning';
  text: string;
}) {
  const { colors } = useAppTheme();
  const bg = tone === 'info' ? colors.infoContainer : colors.warningContainer;
  const fg = tone === 'info' ? colors.onInfoContainer : colors.onWarningContainer;
  const accent = tone === 'info' ? colors.info : colors.warning;
  return (
    <View style={[styles.infoBox, { backgroundColor: bg }]}>
      <Icon source={icon} size={22} color={accent} />
      <Text variant="bodySmall" style={{ flex: 1, color: fg }}>
        {text}
      </Text>
    </View>
  );
}

function FieldRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const { colors } = useAppTheme();
  return (
    <View style={styles.fieldRow}>
      <Text variant="bodyMedium" style={[styles.fieldLabel, { color: colors.onSurfaceVariant }]}>
        {label}
      </Text>
      <Text variant="bodyMedium" selectable style={[styles.fieldValue, mono ? styles.mono : null]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, gap: 12 },
  fieldRow: { flexDirection: 'row', paddingVertical: 4, gap: 12 },
  fieldLabel: { width: 100 },
  fieldValue: { flex: 1 },
  mono: { fontFamily: 'monospace' },
  channelCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 10,
    borderLeftWidth: 4,
  },
  channelChips: { flexDirection: 'row', gap: 6, marginTop: 4 },
  infoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    padding: 12,
    borderRadius: 10,
  },
  holderRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
