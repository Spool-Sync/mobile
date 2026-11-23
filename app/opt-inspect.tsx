// SpoolSync — OpenPrintTag inspector: read any tag and show its decoded
// OpenPrintTag regions plus the problems Prusa firmware would complain about.
import { Stack, useRouter } from 'expo-router';
import React, { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Card, Icon, List, Text } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { apiClient, type ApiError } from '@/lib/apiClient';
import { describeNfcError, isNfcEnabled, isNfcSupported, readTagRaw, type RawTagRead } from '@/lib/nfc';
import {
  inspectOpenPrintTag,
  toHex,
  type InspectReport,
  type Severity,
} from '@/lib/openPrintTagInspect';
import { spoolTitle } from '@/components/spools/spoolHelpers';
import { useAppTheme } from '@/theme';
import type { Spool } from '@/types';

interface Result {
  tag: RawTagRead;
  report: InspectReport | null;
  spool: Spool | null;
}

export default function OpenPrintTagInspectScreen() {
  const theme = useAppTheme();
  const router = useRouter();
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [showHex, setShowHex] = useState(false);
  const [showMem, setShowMem] = useState(false);

  const read = async () => {
    setError(null);
    if (!(await isNfcSupported())) return setError('This device does not support NFC.');
    if (!(await isNfcEnabled())) return setError('NFC is turned off. Enable it in settings and try again.');
    setReading(true);
    try {
      const tag = await readTagRaw();
      const report = tag.openPrintTagPayload ? inspectOpenPrintTag(tag.openPrintTagPayload) : null;
      let spool: Spool | null = null;
      try {
        spool = (await apiClient.get<Spool>(`/spools/by-nfc/${tag.uid}`)).data ?? null;
      } catch (e) {
        if ((e as ApiError)?.status !== 404) console.warn('[opt-inspect] spool lookup failed', e);
      }
      setResult({ tag, report, spool });
      setShowHex(false);
      setShowMem(false);
    } catch (e) {
      const m = describeNfcError(e);
      setError(/cancel/i.test(m) ? null : m || 'Reading the tag failed.');
    } finally {
      setReading(false);
    }
  };

  const sevColor = (s: Severity) =>
    s === 'error' ? theme.colors.error : s === 'warning' ? theme.colors.warning : theme.colors.success;
  const sevIcon = (s: Severity) =>
    s === 'error' ? 'alert-circle' : s === 'warning' ? 'alert' : 'check-circle-outline';

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
      <Stack.Screen options={{ title: 'Read OpenPrintTag' }} />
      <ScrollView contentContainerStyle={styles.content}>
        <Button mode="contained" icon="nfc-search-variant" loading={reading} disabled={reading} onPress={read}>
          {result ? 'Read another tag' : 'Read tag'}
        </Button>
        {error ? <Text style={{ color: theme.colors.error }}>{error}</Text> : null}

        {result ? (
          <>
            <Card mode="elevated">
              <Card.Title title="Tag" />
              <Card.Content>
                <Row label="UID" value={result.tag.uid} mono />
                <Row label="Technology" value={result.tag.tech} />
                <Row label="NDEF capacity" value={result.tag.capacity ? `${result.tag.capacity} B` : 'unknown'} />
                {result.tag.nfcv ? (
                  <>
                    <Row
                      label="Memory"
                      value={`${result.tag.nfcv.blockCount} × ${result.tag.nfcv.blockSize} B blocks · data area ${result.tag.nfcv.dataArea} B`}
                    />
                    <Row label="Capability" value={result.tag.nfcv.cc} mono />
                    {result.tag.nfcv.issues.map((m, n) => (
                      <View key={`cc${n}`} style={styles.issue}>
                        <Icon source="alert" size={18} color={theme.colors.warning} />
                        <Text style={{ flex: 1 }}>{m}</Text>
                      </View>
                    ))}
                  </>
                ) : null}
                {result.tag.records.map((r, i) => (
                  <Row key={i} label={`Record ${i + 1}`} value={`${r.type || `TNF ${r.tnf}`} · ${r.payloadLength} B`} />
                ))}
                {result.tag.records.length === 0 ? <Row label="Records" value="none (empty tag)" /> : null}
                <Row
                  label="SpoolSync"
                  value={result.spool ? spoolTitle(result.spool) : 'not linked to a spool'}
                />
              </Card.Content>
              {result.spool ? (
                <Card.Actions>
                  <Button onPress={() => router.push(`/spool/${result.spool!.spoolId}`)}>Open spool</Button>
                </Card.Actions>
              ) : null}
            </Card>

            {result.tag.nfcv ? (
              <Card mode="elevated">
                <Card.Title title={`Tag memory (${result.tag.nfcv.memory.length} B)`} />
                <Card.Content>
                  {showMem ? (
                    <Text selectable style={styles.mono}>
                      {toHex(result.tag.nfcv.memory)}
                    </Text>
                  ) : null}
                </Card.Content>
                <Card.Actions>
                  <Button onPress={() => setShowMem((v) => !v)}>{showMem ? 'Hide memory' : 'Show memory'}</Button>
                </Card.Actions>
              </Card>
            ) : null}

            {!result.report ? (
              <Card mode="elevated">
                <Card.Content style={styles.issue}>
                  <Icon source="alert" size={20} color={theme.colors.warning} />
                  <Text style={{ flex: 1 }}>
                    No OpenPrintTag record (application/vnd.openprinttag) on this tag.
                  </Text>
                </Card.Content>
              </Card>
            ) : (
              <>
                <Card mode="elevated">
                  <Card.Title title="Printer compatibility" />
                  <Card.Content style={{ gap: 8 }}>
                    {result.report.issues.map((i, n) => (
                      <View key={n} style={styles.issue}>
                        <Icon source={sevIcon(i.severity)} size={20} color={sevColor(i.severity)} />
                        <Text style={{ flex: 1 }}>{i.message}</Text>
                      </View>
                    ))}
                  </Card.Content>
                </Card>

                {result.report.regions.map((r) => (
                  <Card mode="elevated" key={r.name}>
                    <Card.Title
                      title={`${r.name[0].toUpperCase()}${r.name.slice(1)} region`}
                      subtitle={`offset ${r.offset} · ${r.used ?? '?'} / ${r.size} B used`}
                    />
                    <Card.Content style={styles.list}>
                      {r.fields.length === 0 ? (
                        <Text style={{ color: theme.colors.onSurfaceVariant }}>No readable fields.</Text>
                      ) : (
                        r.fields.map((f, n) => (
                          <List.Item
                            key={n}
                            title={f.display}
                            titleNumberOfLines={3}
                            description={`${f.name} · key ${f.key} · ${f.encoding}`}
                            style={styles.item}
                          />
                        ))
                      )}
                    </Card.Content>
                  </Card>
                ))}

                <Card mode="elevated">
                  <Card.Title title={`Raw payload (${result.report.payloadSize} B)`} />
                  <Card.Content>
                    {showHex && result.tag.openPrintTagPayload ? (
                      <Text selectable style={styles.mono}>
                        {toHex(result.tag.openPrintTagPayload)}
                      </Text>
                    ) : null}
                  </Card.Content>
                  <Card.Actions>
                    <Button onPress={() => setShowHex((s) => !s)}>{showHex ? 'Hide hex' : 'Show hex'}</Button>
                  </Card.Actions>
                </Card>
              </>
            )}
          </>
        ) : !error ? (
          <Text style={{ color: theme.colors.onSurfaceVariant }}>
            Reads any NFC tag and decodes its OpenPrintTag data, flagging anything a Prusa printer would reject.
          </Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const theme = useAppTheme();
  return (
    <View style={styles.row}>
      <Text variant="bodyMedium" style={[styles.rowLabel, { color: theme.colors.onSurfaceVariant }]}>
        {label}
      </Text>
      <Text variant="bodyMedium" selectable style={[styles.rowValue, mono ? styles.mono : null]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 16, gap: 12 },
  issue: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  list: { paddingHorizontal: 0 },
  item: { paddingVertical: 0 },
  row: { flexDirection: 'row', paddingVertical: 4, gap: 12 },
  rowLabel: { width: 110 },
  rowValue: { flex: 1 },
  mono: { fontFamily: 'monospace', fontSize: 12 },
});
