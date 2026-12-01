import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import React, { useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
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
  RadioButton,
  SegmentedButtons,
  Snackbar,
  Text,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  useAllTimelapses,
  useDeleteFile,
  useDeleteTimelapse,
  useFiles,
  usePrintFile,
  usePrinters,
} from '@/api/hooks';
import { getApiBaseUrl } from '@/lib/config';
import { getToken } from '@/lib/secureStore';
import { useAppTheme } from '@/theme';
import type { PrintFile, Printer, Timelapse } from '@/types';
import { EmptyState, ErrorState } from '@/components/spools/StateViews';
import { usePullRefresh } from '@/lib/usePullRefresh';

type Segment = 'files' | 'recordings';

export default function FilesScreen() {
  const [segment, setSegment] = useState<Segment>('files');
  const { colors } = useAppTheme();

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
      <View style={[styles.segmentWrap, { backgroundColor: colors.background }]}>
        <SegmentedButtons
          value={segment}
          onValueChange={(v) => setSegment(v as Segment)}
          buttons={[
            { value: 'files', label: 'Files', icon: 'file-code-outline' },
            { value: 'recordings', label: 'Recordings', icon: 'video-outline' },
          ]}
        />
      </View>
      <Divider />
      {segment === 'files' ? <FilesTab /> : <RecordingsTab />}
    </SafeAreaView>
  );
}

/* ---------------------------------------------------------------- helpers */

function formatSize(bytes: number): string {
  if (!bytes || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDuration(seconds?: number | null): string {
  if (seconds == null || seconds <= 0) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${s}s`;
  return `${s}s`;
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function fileExt(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** Open an authenticated server URL (timelapse video) in the in-app browser. */
async function openAuthedUrl(rawUrl: string): Promise<void> {
  const base = await getApiBaseUrl();
  const token = await getToken();
  // Server returns paths like "/api/v1/printers/.../timelapse_x.mp4".
  // baseURL is the host root, so strip a leading "/api/v1" if base already includes it.
  let path = rawUrl;
  let origin = base;
  try {
    if (/^https?:\/\//i.test(rawUrl)) {
      const u = new URL(rawUrl);
      origin = `${u.protocol}//${u.host}`;
      path = `${u.pathname}${u.search}`;
    } else if (base) {
      const b = new URL(base);
      origin = `${b.protocol}//${b.host}`;
    }
  } catch {
    /* fall back to naive join below */
  }
  const sep = path.includes('?') ? '&' : '?';
  const url = `${origin}${path}${token ? `${sep}token=${encodeURIComponent(token)}` : ''}`;
  await WebBrowser.openBrowserAsync(url);
}

/* ------------------------------------------------------------------ files */

function FilesTab() {
  const { data, isLoading, error, refetch } = useFiles();
  const pull = usePullRefresh(refetch);
  const printers = usePrinters();
  const printFile = usePrintFile();
  const deleteFile = useDeleteFile();

  const [sendTarget, setSendTarget] = useState<PrintFile | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [snack, setSnack] = useState<string | null>(null);

  const items = data ?? [];

  const onDelete = (file: PrintFile) => {
    setDeletingId(file.fileId);
    deleteFile.mutate(file.fileId, {
      onSettled: () => setDeletingId(null),
      onError: (e) => setSnack(e.message || 'Failed to delete file.'),
    });
  };

  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  if (isLoading)
    return (
      <View style={styles.loading}>
        <ActivityIndicator />
      </View>
    );

  return (
    <View style={{ flex: 1 }}>
      <HelperText type="info" visible style={styles.uploadHint}>
        Upload .gcode / .bgcode files from the web app, then send them to a printer here.
      </HelperText>
      {items.length === 0 ? (
        <EmptyState
          icon="file-code-outline"
          title="No files yet"
          description="Upload .gcode or .bgcode files from the web app to get started."
        />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(f) => f.fileId}
          contentContainerStyle={styles.listContent}
          onRefresh={pull.onRefresh}
          refreshing={pull.refreshing}
          renderItem={({ item }) => (
            <FileCard
              file={item}
              deleting={deletingId === item.fileId}
              onSend={() => setSendTarget(item)}
              onDelete={() => onDelete(item)}
            />
          )}
        />
      )}

      <SendToPrinterDialog
        file={sendTarget}
        printers={printers.data ?? []}
        onDismiss={() => setSendTarget(null)}
        onResult={(msg) => {
          setSendTarget(null);
          setSnack(msg);
        }}
        printFile={printFile}
      />

      <Snackbar visible={!!snack} onDismiss={() => setSnack(null)} duration={5000}>
        {snack ?? ''}
      </Snackbar>
    </View>
  );
}

function FileCard({
  file,
  deleting,
  onSend,
  onDelete,
}: {
  file: PrintFile;
  deleting: boolean;
  onSend: () => void;
  onDelete: () => void;
}) {
  const { colors } = useAppTheme();
  const ext = fileExt(file.name);
  const isBgcode = ext === 'bgcode';
  const extColors = isBgcode
    ? { bg: colors.infoContainer, fg: colors.onInfoContainer }
    : { bg: colors.successContainer, fg: colors.onSuccessContainer };
  const tools = file.tools ?? [];

  return (
    <Card mode="elevated" style={styles.card}>
      <Card.Content style={{ gap: 8 }}>
        <View style={styles.fileHeader}>
          <Chip
            compact
            textStyle={{ color: extColors.fg }}
            style={{ backgroundColor: extColors.bg }}
          >
            {ext ? `.${ext}` : 'file'}
          </Chip>
          <Text variant="titleMedium" numberOfLines={1} style={{ flex: 1 }}>
            {file.name}
          </Text>
        </View>

        <View style={styles.metaRow}>
          {file.printerModel ? (
            <Chip
              compact
              icon="printer-3d"
              textStyle={{ color: colors.onSecondaryContainer }}
              style={{ backgroundColor: colors.secondaryContainer }}
            >
              {file.printerModel}
            </Chip>
          ) : null}
          {file.estimatedTime ? (
            <Chip compact icon="clock-outline">
              {formatDuration(file.estimatedTime)}
            </Chip>
          ) : null}
          {file.filamentUsed ? (
            <Chip
              compact
              icon="weight-gram"
              textStyle={{ color: colors.onWarningContainer }}
              style={{ backgroundColor: colors.warningContainer }}
            >
              {`${file.filamentUsed}g`}
            </Chip>
          ) : null}
        </View>

        {tools.length > 0 ? (
          <View style={styles.metaRow}>
            {tools.slice(0, 4).map((t) => (
              <View key={t.tool} style={styles.toolPill}>
                <View
                  style={[
                    styles.swatch,
                    { backgroundColor: t.color || colors.surfaceVariant },
                  ]}
                />
                <Text variant="bodySmall">
                  {`T${t.tool}${t.material ? ` ${t.material}` : ''}`}
                </Text>
              </View>
            ))}
            {tools.length > 4 ? (
              <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
                {`+${tools.length - 4} more`}
              </Text>
            ) : null}
          </View>
        ) : null}

        <View style={styles.fileFooter}>
          <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
            {`${formatSize(file.size)} · ${formatDate(file.createdAt)}`}
          </Text>
          <View style={styles.actions}>
            <IconButton
              icon="send"
              mode="contained-tonal"
              size={20}
              onPress={onSend}
              accessibilityLabel="Send to printer"
            />
            <IconButton
              icon="delete-outline"
              size={20}
              iconColor={colors.error}
              disabled={deleting}
              loading={deleting}
              onPress={onDelete}
              accessibilityLabel="Delete file"
            />
          </View>
        </View>
      </Card.Content>
    </Card>
  );
}

function statusColor(status: string, colors: ReturnType<typeof useAppTheme>['colors']) {
  switch (status?.toUpperCase()) {
    case 'OPERATIONAL':
    case 'IDLE':
    case 'FINISHED':
      return { bg: colors.successContainer, fg: colors.onSuccessContainer };
    case 'PRINTING':
      return { bg: colors.infoContainer, fg: colors.onInfoContainer };
    case 'PAUSED':
    case 'PAUSING':
      return { bg: colors.warningContainer, fg: colors.onWarningContainer };
    case 'ERROR':
    case 'OFFLINE':
      return { bg: colors.errorContainer, fg: colors.onErrorContainer };
    default:
      return { bg: colors.surfaceVariant, fg: colors.onSurfaceVariant };
  }
}

function SendToPrinterDialog({
  file,
  printers,
  onDismiss,
  onResult,
  printFile,
}: {
  file: PrintFile | null;
  printers: Printer[];
  onDismiss: () => void;
  onResult: (msg: string) => void;
  printFile: ReturnType<typeof usePrintFile>;
}) {
  const { colors } = useAppTheme();
  const [selected, setSelected] = useState<string | null>(null);

  // Reset selection whenever the dialog opens for a new file.
  React.useEffect(() => {
    setSelected(null);
  }, [file?.fileId]);

  const send = (printAfterUpload: boolean) => {
    if (!file || !selected) return;
    printFile.mutate(
      { fileId: file.fileId, printerId: selected, printAfterUpload },
      {
        onSuccess: () =>
          onResult(printAfterUpload ? 'Print started.' : 'File uploaded to printer.'),
        onError: (e) => onResult(e.message || 'Failed to send file.'),
      },
    );
  };

  const busy = printFile.isPending;

  return (
    <Portal>
      <Dialog visible={!!file} onDismiss={busy ? undefined : onDismiss}>
        <Dialog.Title>Send to Printer</Dialog.Title>
        <Dialog.Content>
          {file ? (
            <Text variant="bodyMedium" numberOfLines={1} style={{ marginBottom: 8 }}>
              {file.name}
              {file.printerModel ? ` · ${file.printerModel}` : ''}
            </Text>
          ) : null}
          <Divider style={{ marginBottom: 4 }} />
          {printers.length === 0 ? (
            <Text variant="bodyMedium" style={{ color: colors.onSurfaceVariant }}>
              No printers available.
            </Text>
          ) : (
            <RadioButton.Group
              value={selected ?? ''}
              onValueChange={(v) => setSelected(v)}
            >
              {printers.map((p) => {
                const sc = statusColor(p.status, colors);
                const compatible =
                  !!file?.printerModel &&
                  !!p.connectionDetails?.printerModel &&
                  file.printerModel.toLowerCase() ===
                    p.connectionDetails.printerModel.toLowerCase();
                return (
                  <List.Item
                    key={p.printerId}
                    title={p.name}
                    description={p.type}
                    onPress={() => setSelected(p.printerId)}
                    left={() => (
                      <RadioButton value={p.printerId} />
                    )}
                    right={() => (
                      <View style={styles.printerRight}>
                        {compatible ? (
                          <Chip
                            compact
                            textStyle={{ color: colors.onSuccessContainer }}
                            style={{ backgroundColor: colors.successContainer }}
                          >
                            Match
                          </Chip>
                        ) : null}
                        <Chip
                          compact
                          textStyle={{ color: sc.fg }}
                          style={{ backgroundColor: sc.bg }}
                        >
                          {p.status}
                        </Chip>
                      </View>
                    )}
                  />
                );
              })}
            </RadioButton.Group>
          )}
        </Dialog.Content>
        <Dialog.Actions>
          <Button onPress={onDismiss} disabled={busy}>
            Cancel
          </Button>
          <Button
            mode="contained-tonal"
            onPress={() => send(false)}
            disabled={!selected || busy}
            loading={busy}
          >
            Upload
          </Button>
          <Button
            mode="contained"
            onPress={() => send(true)}
            disabled={!selected || busy}
          >
            Print
          </Button>
        </Dialog.Actions>
      </Dialog>
    </Portal>
  );
}

/* ------------------------------------------------------------- recordings */

function RecordingsTab() {
  const router = useRouter();
  const { colors } = useAppTheme();
  const { data, isLoading, error, refetch } = useAllTimelapses();
  const pull = usePullRefresh(refetch);
  const deleteTimelapse = useDeleteTimelapse();

  const [printerFilter, setPrinterFilter] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Timelapse | null>(null);
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [snack, setSnack] = useState<string | null>(null);

  const all = data ?? [];

  // Distinct printers present in the result set, for the filter row.
  const printerOptions = useMemo(() => {
    const map = new Map<string, string>();
    all.forEach((t) => map.set(t.printerId, t.printerName));
    return Array.from(map, ([printerId, printerName]) => ({ printerId, printerName }));
  }, [all]);

  const items = printerFilter
    ? all.filter((t) => t.printerId === printerFilter)
    : all;

  const onConfirmDelete = () => {
    if (!confirm) return;
    const key = `${confirm.printerId}:${confirm.jobId}`;
    setDeletingKey(key);
    deleteTimelapse.mutate(
      { printerId: confirm.printerId, jobId: confirm.jobId },
      {
        onSuccess: () => setConfirm(null),
        onError: (e) => {
          setConfirm(null);
          setSnack(e.message || 'Failed to delete recording.');
        },
        onSettled: () => setDeletingKey(null),
      },
    );
  };

  if (error) return <ErrorState error={error} onRetry={() => refetch()} />;
  if (isLoading)
    return (
      <View style={styles.loading}>
        <ActivityIndicator />
      </View>
    );

  return (
    <View style={{ flex: 1 }}>
      {printerOptions.length > 1 ? (
        <View style={styles.filterRow}>
          <FlatList
            horizontal
            showsHorizontalScrollIndicator={false}
            data={[{ printerId: '', printerName: 'All' }, ...printerOptions]}
            keyExtractor={(p) => p.printerId || 'all'}
            contentContainerStyle={styles.filterChips}
            renderItem={({ item }) => {
              const value = item.printerId || null;
              const active = printerFilter === value;
              return (
                <Chip
                  compact
                  selected={active}
                  showSelectedCheck={false}
                  onPress={() => setPrinterFilter(value)}
                  style={active ? { backgroundColor: colors.primaryContainer } : undefined}
                  textStyle={active ? { color: colors.onPrimaryContainer } : undefined}
                >
                  {item.printerName}
                </Chip>
              );
            }}
          />
        </View>
      ) : null}

      {items.length === 0 ? (
        <EmptyState icon="video-off-outline" title="No recordings found" />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(t) => `${t.printerId}:${t.jobId}`}
          contentContainerStyle={styles.listContent}
          onRefresh={pull.onRefresh}
          refreshing={pull.refreshing}
          renderItem={({ item }) => (
            <TimelapseCard
              item={item}
              deleting={deletingKey === `${item.printerId}:${item.jobId}`}
              onOpenPrinter={() => router.push(`/printer/${item.printerId}`)}
              onPlay={() =>
                openAuthedUrl(item.url).catch(() => setSnack('Could not open video.'))
              }
              onDelete={() => setConfirm(item)}
            />
          )}
        />
      )}

      <Portal>
        <Dialog visible={!!confirm} onDismiss={() => setConfirm(null)}>
          <Dialog.Title>Delete Recording</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              {confirm
                ? `Delete the recording for job ${confirm.jobId} on ${confirm.printerName}? This permanently removes all frames and the compiled video.`
                : ''}
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirm(null)} disabled={!!deletingKey}>
              Cancel
            </Button>
            <Button
              textColor={colors.error}
              onPress={onConfirmDelete}
              loading={!!deletingKey}
              disabled={!!deletingKey}
            >
              Delete
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      <Snackbar visible={!!snack} onDismiss={() => setSnack(null)} duration={5000}>
        {snack ?? ''}
      </Snackbar>
    </View>
  );
}

function TimelapseCard({
  item,
  deleting,
  onOpenPrinter,
  onPlay,
  onDelete,
}: {
  item: Timelapse;
  deleting: boolean;
  onOpenPrinter: () => void;
  onPlay: () => void;
  onDelete: () => void;
}) {
  const { colors } = useAppTheme();
  return (
    <Card mode="elevated" style={styles.card}>
      <Card.Content style={styles.timelapseRow}>
        <View style={{ flex: 1, gap: 6 }}>
          <Chip
            compact
            icon="printer-3d"
            onPress={onOpenPrinter}
            textStyle={{ color: colors.onPrimaryContainer }}
            style={{ backgroundColor: colors.primaryContainer, alignSelf: 'flex-start' }}
          >
            {item.printerName}
          </Chip>
          <Text
            variant="bodySmall"
            numberOfLines={1}
            style={[styles.mono, { color: colors.onSurfaceVariant }]}
          >
            {item.jobId}
          </Text>
        </View>
        <View style={styles.actions}>
          <IconButton
            icon="play-circle-outline"
            mode="contained-tonal"
            size={20}
            onPress={onPlay}
            accessibilityLabel="Play recording"
          />
          <IconButton
            icon="delete-outline"
            size={20}
            iconColor={colors.error}
            disabled={deleting}
            loading={deleting}
            onPress={onDelete}
            accessibilityLabel="Delete recording"
          />
        </View>
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  segmentWrap: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listContent: { paddingVertical: 8, flexGrow: 1 },
  card: { marginHorizontal: 16, marginVertical: 6 },
  uploadHint: { paddingHorizontal: 16 },
  fileHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  metaRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  toolPill: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  swatch: { width: 12, height: 12, borderRadius: 6, borderWidth: StyleSheet.hairlineWidth, borderColor: '#0006' },
  fileFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 4,
  },
  actions: { flexDirection: 'row', alignItems: 'center' },
  printerRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  filterRow: { paddingTop: 8 },
  filterChips: { paddingHorizontal: 16, gap: 8 },
  timelapseRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  mono: { fontFamily: 'monospace' },
});
