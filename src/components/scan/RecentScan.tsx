import React from 'react';
import { Card, Text, Chip } from 'react-native-paper';
import { View, StyleSheet } from 'react-native';

import type { OpenPrintTagData } from '@/lib/nfc';

export interface RecentScanInfo {
  uid: string;
  openPrintTag?: OpenPrintTagData | null;
  /** Lookup outcome for feedback. */
  outcome: 'looking-up' | 'found' | 'not-found';
}

interface RecentScanProps {
  scan: RecentScanInfo;
}

/** Compact feedback card for the most recent scan. */
export function RecentScan({ scan }: RecentScanProps): React.ReactElement {
  const opt = scan.openPrintTag;
  const subtitle =
    scan.outcome === 'looking-up'
      ? 'Looking up spool…'
      : scan.outcome === 'found'
        ? 'Spool found — opening…'
        : 'No spool linked — starting ingest…';

  return (
    <Card mode="outlined">
      <Card.Title title="Last scan" subtitle={subtitle} titleVariant="titleMedium" />
      <Card.Content>
        <Text variant="bodyMedium" selectable style={styles.uid}>
          {scan.uid}
        </Text>
        {opt ? (
          <View style={styles.chips}>
            {opt.materialType ? <Chip compact icon="cube-outline">{opt.materialType}</Chip> : null}
            {opt.brand ? <Chip compact icon="factory">{opt.brand}</Chip> : null}
            {opt.colorHex ? <Chip compact icon="palette">{opt.colorHex}</Chip> : null}
          </View>
        ) : null}
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  uid: { fontFamily: 'monospace' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
});
