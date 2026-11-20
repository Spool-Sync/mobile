import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Card, Icon, ProgressBar, Text } from 'react-native-paper';

import type { Printer } from '@/types';
import { useAuth } from '@/auth/AuthContext';
import { API_PATH } from '@/lib/config';
import { subscribePrinterCamera } from '@/lib/socket';
import { useAppTheme } from '@/theme';
import { safeColorHex } from '@/components/spools/spoolHelpers';

import { printerStatusLabel, printerStatusTone } from './printerStatus';

const POSTER_MAX_ATTEMPTS = 5;

/**
 * Instant camera "poster" (last cached frame), mirroring the web card. A cold
 * poster 404s while the backend captures one, so retry a few times with a
 * cache-busting `a` param before giving up.
 */
function usePrinterPoster(printerId: string, cameraUrl: string | undefined) {
  const { host, token } = useAuth();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setAttempt(0);
    setFailed(false);
  }, [printerId, cameraUrl]);

  const url =
    cameraUrl && host && token && !failed
      ? `${host}${API_PATH}/printers/${printerId}/camera/poster?token=${encodeURIComponent(token)}&a=${attempt}`
      : null;

  const onError = () => {
    if (attempt >= POSTER_MAX_ATTEMPTS) {
      setFailed(true);
      return;
    }
    setTimeout(() => setAttempt((a) => a + 1), 3000);
  };

  return { url, onError, failed };
}

/** Live camera frames over the socket (RN can't animate MJPEG, so use frames). */
function usePrinterCamera(printerId: string, cameraUrl?: string): string | null {
  const [frame, setFrame] = useState<string | null>(null);
  useEffect(() => {
    if (!cameraUrl) return undefined;
    setFrame(null);
    const unsub = subscribePrinterCamera(printerId, setFrame);
    return unsub;
  }, [printerId, cameraUrl]);
  return frame;
}

/** Format seconds as "Xh Ym" / "Ym". */
function formatDuration(seconds?: number): string | null {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

interface PrinterCardProps {
  printer: Printer;
  onPress?: () => void;
  /** Show a "firmware update available" badge (from the fleet firmware-updates feed). */
  updateAvailable?: boolean;
}

/** Shared printer card: camera hero + status, current job progress, loaded spools. */
function PrinterCardComponent({ printer, onPress, updateAvailable }: PrinterCardProps) {
  const theme = useAppTheme();
  const poster = usePrinterPoster(printer.printerId, printer.cameraUrl);
  const live = usePrinterCamera(printer.printerId, printer.cameraUrl);
  const tone = printerStatusTone(theme, printer.status);

  const isPrinting = (printer.status ?? '').toUpperCase() === 'PRINTING';
  const job = isPrinting ? printer.currentJobDetails : null;
  const progress = Math.max(0, Math.min(1, (job?.progress ?? 0) / 100));
  const eta = formatDuration(job?.timeRemaining);

  const loaded = (printer.spoolHolders ?? [])
    .filter((h) => h.associatedSpool)
    .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0));

  const hasImage = !!(poster.url || live);
  // No camera, or the poster gave up and no live frame arrived.
  const showOff = !printer.cameraUrl || (poster.failed && !live);

  return (
    <Card mode="elevated" style={styles.card} onPress={onPress}>
      {/* Inner clip rounds the camera hero without overflow:hidden on the Surface. */}
      <View style={styles.clip}>
      {/* Camera hero: instant poster, with the live frame layered on top. */}
      <View style={[styles.hero, { backgroundColor: theme.colors.surfaceVariant }]}>
        {poster.url ? (
          <Image
            source={{ uri: poster.url }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            onError={poster.onError}
          />
        ) : null}
        {live ? (
          <Image source={{ uri: live }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        ) : null}

        {!hasImage ? (
          <View style={styles.heroPlaceholder}>
            <Icon
              source={showOff ? 'cctv-off' : 'cctv'}
              size={34}
              color={theme.colors.onSurfaceVariant}
            />
          </View>
        ) : null}

        {/* Status chip overlay */}
        <View style={[styles.statusChip, { backgroundColor: tone.bg }]}>
          <View style={[styles.dot, { backgroundColor: tone.dot }]} />
          <Text variant="labelSmall" style={{ color: tone.fg }}>
            {printerStatusLabel(printer.status)}
          </Text>
        </View>

        {/* Job progress overlay */}
        {job ? (
          <View style={styles.jobOverlay}>
            <Text variant="labelSmall" numberOfLines={1} style={styles.jobName}>
              {job.fileName || 'Printing…'}
            </Text>
            <ProgressBar progress={progress} color={theme.colors.primary} style={styles.jobBar} />
            <View style={styles.jobMeta}>
              <Text variant="labelSmall" style={styles.jobMetaText}>
                {Math.round(job.progress ?? 0)}%
              </Text>
              {eta ? (
                <Text variant="labelSmall" style={styles.jobMetaText}>
                  {eta} left
                </Text>
              ) : null}
            </View>
          </View>
        ) : null}
      </View>

      {/* Footer */}
      <Card.Content style={styles.footer}>
        <View style={{ flex: 1 }}>
          <View style={styles.nameRow}>
            <Text variant="titleMedium" numberOfLines={1} style={{ flexShrink: 1 }}>
              {printer.name}
            </Text>
            {updateAvailable ? (
              <Icon source="cloud-download-outline" size={18} color={theme.colors.primary} />
            ) : null}
          </View>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} numberOfLines={1}>
            {printer.type || '—'}
          </Text>
        </View>

        {loaded.length > 0 ? (
          <View style={styles.spools}>
            {loaded.slice(0, 5).map((h) => (
              <View
                key={h.spoolHolderId}
                style={[
                  styles.spoolDot,
                  {
                    backgroundColor: safeColorHex(h.associatedSpool?.filamentType?.colorHex),
                    borderColor: theme.colors.outlineVariant,
                  },
                ]}
              />
            ))}
          </View>
        ) : null}
      </Card.Content>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: 16,
    marginVertical: 6,
  },
  clip: {
    borderRadius: 12,
    overflow: 'hidden',
  },
  hero: {
    height: 150,
    justifyContent: 'flex-end',
  },
  heroPlaceholder: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusChip: {
    position: 'absolute',
    top: 10,
    left: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  jobOverlay: {
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 4,
  },
  jobName: { color: '#fff', fontWeight: '600' },
  jobBar: { height: 4, borderRadius: 2 },
  jobMeta: { flexDirection: 'row', justifyContent: 'space-between' },
  jobMetaText: { color: '#fff' },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  spools: { flexDirection: 'row', gap: 4 },
  spoolDot: { width: 18, height: 18, borderRadius: 9, borderWidth: 1 },
});

export const PrinterCard = React.memo(PrinterCardComponent);
