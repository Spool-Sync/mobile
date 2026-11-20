import { Stack, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { Image, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Banner,
  Button,
  Card,
  Chip,
  Dialog,
  Divider,
  Icon,
  IconButton,
  List,
  Modal,
  Portal,
  ProgressBar,
  SegmentedButtons,
  Snackbar,
  Text,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  useApplyTune,
  useAssignSpoolToHolder,
  useFilamentChange,
  useFilamentDialogResponse,
  useFilamentLoad,
  useFilamentUnload,
  useFirmwareAvailable,
  useFirmwareUpdates,
  useHomeAxes,
  useMoveAxis,
  useParkTool,
  usePauseJob,
  usePrinter,
  useRemoveSpoolFromHolder,
  useResumeJob,
  useSelectTool,
  useSpools,
  useStopJob,
  useTuneState,
  useUpdateFirmware,
} from '@/api/hooks';
import type { ApiError } from '@/lib/apiClient';
import type { Printer, SpoolHolder, Spool } from '@/types';
import { subscribePrinterFirmware, type FirmwareProgress } from '@/lib/socket';
import { useAuth } from '@/auth/AuthContext';
import { API_PATH } from '@/lib/config';
import { ColorSwatch } from '@/components/spools/ColorSwatch';
import { ErrorState } from '@/components/spools/StateViews';
import { formatGrams, remainingFraction, safeColorHex, spoolTitle } from '@/components/spools/spoolHelpers';
import { useAppTheme, type AppTheme } from '@/theme';

/* -------------------------------------------------------------------------- */
/* Helpers                                                                    */
/* -------------------------------------------------------------------------- */

const ACTIVE_STATUSES = ['PRINTING', 'PAUSED'];

function isActive(status: string | undefined): boolean {
  return !!status && ACTIVE_STATUSES.includes(status.toUpperCase());
}

function isIdle(status: string | undefined): boolean {
  return !!status && !isActive(status) && status.toUpperCase() !== 'OFFLINE';
}

/** Color role for a printer status chip. */
function statusColors(theme: AppTheme, status: string | undefined) {
  switch ((status ?? '').toUpperCase()) {
    case 'PRINTING':
      return { bg: theme.colors.infoContainer, fg: theme.colors.onInfoContainer };
    case 'PAUSED':
      return { bg: theme.colors.warningContainer, fg: theme.colors.onWarningContainer };
    case 'OPERATIONAL':
      return { bg: theme.colors.successContainer, fg: theme.colors.onSuccessContainer };
    case 'ERROR':
      return { bg: theme.colors.errorContainer, fg: theme.colors.onErrorContainer };
    default:
      return { bg: theme.colors.surfaceVariant, fg: theme.colors.onSurfaceVariant };
  }
}

function formatDuration(seconds: number | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}

function pct(value: number | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return `${Math.round(value)}%`;
}

function temp(t: number | undefined, target: number | undefined): string {
  if (t == null) return '—';
  const base = `${Math.round(t)}°`;
  return target != null && target > 0 ? `${base} / ${Math.round(target)}°` : base;
}

function hasFeature(printer: Printer, feature: string): boolean {
  return Array.isArray(printer.features) && printer.features.includes(feature);
}

/* -------------------------------------------------------------------------- */
/* Screen                                                                     */
/* -------------------------------------------------------------------------- */

type ConfirmKind = 'stop' | null;

export default function PrinterDetailScreen() {
  const { printerId, firmware } = useLocalSearchParams<{ printerId: string; firmware?: string }>();
  const theme = useAppTheme();
  const id = printerId ?? '';

  const { data: printer, isLoading, error, refetch } = usePrinter(printerId);
  const { data: firmwareUpdates } = useFirmwareUpdates();
  const updateAvailable = firmwareUpdates?.[id]?.updateAvailable ?? false;

  const [snack, setSnack] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmKind>(null);
  const [tuneOpen, setTuneOpen] = useState(false);
  // Open the firmware version switcher automatically when deep-linked (?firmware=1).
  const [firmwareOpen, setFirmwareOpen] = useState(firmware === '1');
  const [pickerHolder, setPickerHolder] = useState<SpoolHolder | null>(null);
  const [motionError, setMotionError] = useState<string | null>(null);

  const showError = (e: ApiError) => {
    if (e.status === 403) setSnack("You don't have permission to do that.");
    else if (e.status === 404) setSnack('Printer not found.');
    else if (e.status === 409) setSnack('Printer is busy.');
    else setSnack(e.message || 'Action failed.');
  };

  if (error) {
    return (
      <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ title: 'Printer' }} />
        <ErrorState error={error} onRetry={() => refetch()} />
      </SafeAreaView>
    );
  }

  if (isLoading || !printer) {
    return (
      <SafeAreaView style={styles.loading} edges={['left', 'right', 'bottom']}>
        <Stack.Screen options={{ title: 'Printer' }} />
        <ActivityIndicator />
      </SafeAreaView>
    );
  }

  const active = isActive(printer.status);
  const idle = isIdle(printer.status);
  const isConnectServer = printer.connectMode === 'connect_server';
  const job = printer.currentJobDetails;
  const sc = statusColors(theme, printer.status);

  const holders = [...(printer.spoolHolders ?? [])].sort(
    (a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0),
  );
  const toolCount = holders.length;
  const isToolchanger = toolCount > 1 && hasFeature(printer, 'toolchanger');
  const firmwareFilament = isConnectServer && hasFeature(printer, 'filament_reload');

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
      <Stack.Screen
        options={{
          title: printer.name,
          // Firmware version switcher / OTA. Badge dot when a newer build is out.
          headerRight: isConnectServer
            ? () => (
                <View>
                  <IconButton
                    icon="flash"
                    size={22}
                    onPress={() => setFirmwareOpen(true)}
                    accessibilityLabel="Firmware update"
                  />
                  {updateAvailable ? (
                    <View style={[styles.headerBadge, { backgroundColor: theme.colors.primary }]} />
                  ) : null}
                </View>
              )
            : undefined,
        }}
      />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={undefined}
      >
        {/* Header */}
        <Card mode="elevated">
          <Card.Content>
            <View style={styles.headerRow}>
              <Icon source="printer-3d" size={32} color={theme.colors.primary} />
              <View style={{ flex: 1 }}>
                <Text variant="titleLarge" numberOfLines={1}>
                  {printer.name}
                </Text>
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                  {[printer.connectionDetails?.printerModel || printer.type, printer.connectMode]
                    .filter(Boolean)
                    .join(' · ') || '—'}
                </Text>
              </View>
              <Chip
                compact
                style={{ backgroundColor: sc.bg }}
                textStyle={{ color: sc.fg }}
              >
                {printer.status || 'UNKNOWN'}
              </Chip>
            </View>
            {printer.connectionDetails?.firmwareVersion ? (
              <Text
                variant="bodySmall"
                style={{ color: theme.colors.onSurfaceVariant, marginTop: 8 }}
              >
                Firmware {printer.connectionDetails.firmwareVersion}
              </Text>
            ) : null}
          </Card.Content>
        </Card>

        {/* Camera / hero */}
        <CameraHero printer={printer} active={active} job={job} />

        {/* Filament operation live wizard */}
        {printer.filamentOp?.active ? (
          <FilamentOpPanel
            printer={printer}
            printerId={id}
            onError={showError}
            onResult={setSnack}
          />
        ) : null}

        {/* Current job + controls */}
        {active && job ? (
          <Card mode="elevated">
            <Card.Title title="Current job" subtitle={job.fileName || undefined} />
            <Card.Content>
              <View style={styles.statGrid}>
                <Stat label="Nozzle" value={temp(job.tempNozzle, job.targetNozzle)} icon="thermometer" />
                <Stat label="Bed" value={temp(job.tempBed, job.targetBed)} icon="radiator" />
                <Stat
                  label="Z height"
                  value={job.axisZ != null ? `${job.axisZ.toFixed(1)} mm` : '—'}
                  icon="arrow-up-down"
                />
                <Stat label="Speed" value={pct(job.speed)} icon="speedometer" />
                <Stat label="Flow" value={pct(job.flow)} icon="water" />
                <Stat
                  label="Elapsed / left"
                  value={`${formatDuration(job.timePrinting)} / ${formatDuration(job.timeRemaining)}`}
                  icon="clock-outline"
                />
              </View>

              {job.progress != null ? (
                <View style={{ marginTop: 12 }}>
                  <View style={styles.progressLabel}>
                    <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                      Progress
                    </Text>
                    <Text variant="bodySmall">{pct(job.progress)}</Text>
                  </View>
                  <ProgressBar
                    progress={Math.max(0, Math.min(1, job.progress / 100))}
                    color={theme.colors.primary}
                    style={styles.progressBar}
                  />
                </View>
              ) : null}
            </Card.Content>
            <Card.Actions style={styles.wrapActions}>
              <Button mode="outlined" icon="tune-variant" onPress={() => setTuneOpen(true)}>
                Tune
              </Button>
              <JobControlButtons
                printerId={id}
                status={printer.status}
                onError={showError}
                onResult={setSnack}
                onRequestStop={() => setConfirm('stop')}
              />
            </Card.Actions>
          </Card>
        ) : null}

        {/* Manual control (connect_server, idle) */}
        {isConnectServer && idle ? (
          <ManualControlCard
            printerId={id}
            isToolchanger={isToolchanger}
            toolCount={toolCount}
            activeTool={printer.activeTool}
            onError={(m) => setMotionError(m)}
            onResult={setSnack}
            motionError={motionError}
            onDismissError={() => setMotionError(null)}
          />
        ) : null}

        {/* Spool holders */}
        <SpoolHoldersCard
          printer={printer}
          firmwareFilament={firmwareFilament}
          onPickSpool={setPickerHolder}
          onError={showError}
          onResult={setSnack}
        />
      </ScrollView>

      {/* Tune modal */}
      <TuneModal
        visible={tuneOpen}
        printerId={id}
        onDismiss={() => setTuneOpen(false)}
        onError={showError}
        onResult={setSnack}
      />

      {/* Firmware version switcher / OTA */}
      <FirmwareModal
        visible={firmwareOpen}
        printerId={id}
        printerName={printer.name}
        installedVersion={printer.connectionDetails?.firmwareVersion}
        onDismiss={() => setFirmwareOpen(false)}
        onError={showError}
        onResult={setSnack}
      />

      {/* Spool picker */}
      <SpoolPickerModal
        holder={pickerHolder}
        onDismiss={() => setPickerHolder(null)}
        onResult={setSnack}
        onError={showError}
      />

      <Portal>
        <Dialog visible={confirm === 'stop'} onDismiss={() => setConfirm(null)}>
          <Dialog.Title>Stop print?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              This will cancel the active print. This cannot be undone.
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirm(null)}>Cancel</Button>
            <StopConfirmButton
              printerId={id}
              onDone={(msg) => {
                setConfirm(null);
                setSnack(msg);
              }}
              onError={(e) => {
                setConfirm(null);
                showError(e);
              }}
            />
          </Dialog.Actions>
        </Dialog>

        <Snackbar
          visible={snack !== null}
          onDismiss={() => setSnack(null)}
          duration={4000}
          action={{ label: 'OK', onPress: () => setSnack(null) }}
        >
          {snack ?? ''}
        </Snackbar>
      </Portal>
    </SafeAreaView>
  );
}

/* -------------------------------------------------------------------------- */
/* Camera hero                                                                */
/* -------------------------------------------------------------------------- */

/** How often to pull a fresh camera poster, giving a near-live view. */
const POSTER_REFRESH_MS = 4000;

function CameraHero({
  printer,
  active,
  job,
}: {
  printer: Printer;
  active: boolean;
  job: Printer['currentJobDetails'];
}) {
  const theme = useAppTheme();
  const { host, token } = useAuth();
  const hasCamera = !!printer.cameraUrl;
  const [tick, setTick] = useState(0);
  const [ready, setReady] = useState(false);

  // The backend keeps a recent snapshot ("poster") warm so the first frame shows
  // instantly; we then re-pull it periodically for a near-live view. (React
  // Native's <Image> can't render the raw MJPEG/RTSP stream, so the periodic
  // poster IS the live feed here.)
  useEffect(() => {
    if (!hasCamera) return undefined;
    const id = setInterval(() => setTick((t) => t + 1), POSTER_REFRESH_MS);
    return () => clearInterval(id);
  }, [hasCamera]);

  const posterUri =
    hasCamera && host && token
      ? `${host}${API_PATH}/printers/${printer.printerId}/camera/poster?token=${token}&t=${tick}`
      : null;

  return (
    <Card mode="elevated">
      <View style={styles.heroWrap}>
        {posterUri ? (
          <>
            <Image
              source={{ uri: posterUri }}
              style={styles.hero}
              resizeMode="cover"
              onLoad={() => setReady(true)}
            />
            {!ready ? (
              <View style={[styles.heroPlaceholder, styles.heroOverlay, { backgroundColor: theme.colors.surfaceVariant }]}>
                <ActivityIndicator />
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 8 }}>
                  Connecting…
                </Text>
              </View>
            ) : null}
          </>
        ) : (
          <View style={[styles.hero, styles.heroPlaceholder, { backgroundColor: theme.colors.surfaceVariant }]}>
            <Icon source="camera-off-outline" size={40} color={theme.colors.onSurfaceVariant} />
            <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 8 }}>
              No camera configured
            </Text>
          </View>
        )}
        {active && job?.progress != null ? (
          <View style={styles.heroProgress}>
            <ProgressBar
              progress={Math.max(0, Math.min(1, job.progress / 100))}
              color={theme.colors.primary}
              style={styles.progressBar}
            />
          </View>
        ) : null}
      </View>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* Job controls                                                               */
/* -------------------------------------------------------------------------- */

function JobControlButtons({
  printerId,
  status,
  onError,
  onResult,
  onRequestStop,
}: {
  printerId: string;
  status: string | undefined;
  onError: (e: ApiError) => void;
  onResult: (m: string) => void;
  onRequestStop: () => void;
}) {
  const theme = useAppTheme();
  const pause = usePauseJob();
  const resume = useResumeJob();
  const isPaused = (status ?? '').toUpperCase() === 'PAUSED';

  if (isPaused) {
    return (
      <Button
        mode="contained"
        icon="play"
        buttonColor={theme.colors.success}
        textColor={theme.colors.onSuccess}
        loading={resume.isPending}
        onPress={() =>
          resume.mutate(printerId, {
            onSuccess: () => onResult('Resuming print.'),
            onError,
          })
        }
      >
        Resume
      </Button>
    );
  }

  return (
    <>
      <Button
        mode="contained"
        icon="pause"
        buttonColor={theme.colors.warning}
        textColor={theme.colors.onWarning}
        loading={pause.isPending}
        onPress={() =>
          pause.mutate(printerId, {
            onSuccess: () => onResult('Pausing print.'),
            onError,
          })
        }
      >
        Pause
      </Button>
      <Button mode="outlined" icon="stop" textColor={theme.colors.error} onPress={onRequestStop}>
        Stop
      </Button>
    </>
  );
}

function StopConfirmButton({
  printerId,
  onDone,
  onError,
}: {
  printerId: string;
  onDone: (msg: string) => void;
  onError: (e: ApiError) => void;
}) {
  const theme = useAppTheme();
  const stop = useStopJob();
  return (
    <Button
      textColor={theme.colors.error}
      loading={stop.isPending}
      onPress={() =>
        stop.mutate(printerId, {
          onSuccess: () => onDone('Print stopped.'),
          onError,
        })
      }
    >
      Stop print
    </Button>
  );
}

/* -------------------------------------------------------------------------- */
/* Tune modal                                                                 */
/* -------------------------------------------------------------------------- */

const TUNE_STEPS = [50, 75, 90, 100, 110, 125, 150, 200];

function TuneModal({
  visible,
  printerId,
  onDismiss,
  onError,
  onResult,
}: {
  visible: boolean;
  printerId: string;
  onDismiss: () => void;
  onError: (e: ApiError) => void;
  onResult: (m: string) => void;
}) {
  const theme = useAppTheme();
  const tune = useTuneState(visible ? printerId : undefined);
  const apply = useApplyTune();

  const [speed, setSpeed] = useState<number | null>(null);
  const [flow, setFlow] = useState<number | null>(null);

  // Seed local sliders from server state when the modal opens / data arrives.
  React.useEffect(() => {
    if (visible && tune.data) {
      setSpeed((s) => (s == null ? Math.round(tune.data?.speed ?? 100) : s));
      setFlow((f) => (f == null ? Math.round(tune.data?.flow ?? 100) : f));
    }
    if (!visible) {
      setSpeed(null);
      setFlow(null);
    }
  }, [visible, tune.data]);

  const speedVal = speed ?? 100;
  const flowVal = flow ?? 100;

  const onApply = () => {
    apply.mutate(
      { printerId, body: { speed: speedVal, flow: flowVal } },
      {
        onSuccess: () => {
          onResult('Tune applied.');
          onDismiss();
        },
        onError,
      },
    );
  };

  return (
    <Portal>
      <Modal
        visible={visible}
        onDismiss={apply.isPending ? undefined : onDismiss}
        contentContainerStyle={[styles.modal, { backgroundColor: theme.colors.elevation.level3 }]}
      >
        <Text variant="titleMedium" style={styles.modalTitle}>
          Tune print
        </Text>
        {tune.isLoading ? (
          <ActivityIndicator style={{ marginVertical: 24 }} />
        ) : (
          <View style={styles.modalBody}>
            <Stepper label="Speed" value={speedVal} onChange={setSpeed} options={TUNE_STEPS} />
            <Stepper label="Flow" value={flowVal} onChange={setFlow} options={TUNE_STEPS} />
          </View>
        )}
        <View style={styles.modalActions}>
          <Button onPress={onDismiss} disabled={apply.isPending}>
            Cancel
          </Button>
          <Button mode="contained" loading={apply.isPending} onPress={onApply}>
            Apply
          </Button>
        </View>
      </Modal>
    </Portal>
  );
}

function Stepper({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  options: number[];
}) {
  const theme = useAppTheme();
  const clamp = (v: number) => Math.max(0, Math.min(200, v));
  return (
    <View style={{ gap: 6 }}>
      <View style={styles.stepperHeader}>
        <Text variant="labelLarge">{label}</Text>
        <Text variant="titleMedium" style={{ color: theme.colors.primary }}>
          {value}%
        </Text>
      </View>
      <View style={styles.stepperRow}>
        <IconButton icon="minus" mode="contained-tonal" size={18} onPress={() => onChange(clamp(value - 5))} />
        <View style={styles.stepperChips}>
          {options.map((opt) => (
            <Chip
              key={opt}
              compact
              selected={value === opt}
              showSelectedCheck={false}
              onPress={() => onChange(opt)}
            >
              {opt}
            </Chip>
          ))}
        </View>
        <IconButton icon="plus" mode="contained-tonal" size={18} onPress={() => onChange(clamp(value + 5))} />
      </View>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Manual control                                                             */
/* -------------------------------------------------------------------------- */

const XY_STEPS = [1, 10, 50];

function ManualControlCard({
  printerId,
  isToolchanger,
  toolCount,
  activeTool,
  onError,
  onResult,
  motionError,
  onDismissError,
}: {
  printerId: string;
  isToolchanger: boolean;
  toolCount: number;
  activeTool: number | undefined;
  onError: (m: string) => void;
  onResult: (m: string) => void;
  motionError: string | null;
  onDismissError: () => void;
}) {
  const move = useMoveAxis();
  const home = useHomeAxes();
  const selectTool = useSelectTool();
  const parkTool = useParkTool();

  const [step, setStep] = useState(10);
  const busy = move.isPending || home.isPending;

  const jog = (axis: string, distance: number) => {
    move.mutate(
      { printerId, axis, distance },
      {
        onSuccess: () => onResult('Move queued (executes within 30s).'),
        onError: (e: ApiError) =>
          onError(e.status === 409 ? 'Printer is busy.' : e.message || 'Move failed.'),
      },
    );
  };

  return (
    <Card mode="elevated">
      <Card.Title title="Manual control" />
      <Card.Content style={{ gap: 14 }}>
        {motionError ? (
          <Banner visible actions={[{ label: 'Dismiss', onPress: onDismissError }]} icon="alert-circle-outline">
            {motionError}
          </Banner>
        ) : null}

        <SegmentedButtons
          value={String(step)}
          onValueChange={(v) => setStep(Number(v))}
          buttons={XY_STEPS.map((s) => ({ value: String(s), label: `${s} mm` }))}
        />

        {/* XY jog pad */}
        <View style={styles.jogPad}>
          <IconButton icon="arrow-up-bold" mode="contained-tonal" disabled={busy} onPress={() => jog('Y', step)} />
          <View style={styles.jogMid}>
            <IconButton icon="arrow-left-bold" mode="contained-tonal" disabled={busy} onPress={() => jog('X', -step)} />
            <IconButton
              icon="home"
              mode="contained"
              disabled={busy}
              loading={home.isPending}
              onPress={() =>
                home.mutate(
                  { printerId, axes: 'XYZ' },
                  {
                    onSuccess: () => onResult('Home queued.'),
                    onError: (e: ApiError) => onError(e.message || 'Home failed.'),
                  },
                )
              }
            />
            <IconButton icon="arrow-right-bold" mode="contained-tonal" disabled={busy} onPress={() => jog('X', step)} />
          </View>
          <IconButton icon="arrow-down-bold" mode="contained-tonal" disabled={busy} onPress={() => jog('Y', -step)} />
        </View>

        {/* Z + extrude */}
        <View style={styles.zRow}>
          <View style={styles.zCol}>
            <Text variant="labelMedium">Z axis</Text>
            <View style={styles.inlineButtons}>
              <Button compact mode="outlined" disabled={busy} onPress={() => jog('Z', step)}>
                Up
              </Button>
              <Button compact mode="outlined" disabled={busy} onPress={() => jog('Z', -step)}>
                Down
              </Button>
            </View>
          </View>
          <View style={styles.zCol}>
            <Text variant="labelMedium">Extruder</Text>
            <View style={styles.inlineButtons}>
              <Button compact mode="outlined" icon="arrow-down" disabled={busy} onPress={() => jog('E', 5)}>
                Extrude
              </Button>
              <Button compact mode="outlined" icon="arrow-up" disabled={busy} onPress={() => jog('E', -5)}>
                Retract
              </Button>
            </View>
          </View>
        </View>

        {/* Toolchanger */}
        {isToolchanger ? (
          <View style={{ gap: 6 }}>
            <Text variant="labelMedium">Tools</Text>
            <View style={styles.toolRow}>
              {Array.from({ length: toolCount }).map((_, i) => (
                <Button
                  key={i}
                  compact
                  mode={activeTool === i ? 'contained' : 'outlined'}
                  loading={selectTool.isPending && selectTool.variables?.tool === i}
                  onPress={() =>
                    selectTool.mutate(
                      { printerId, tool: i },
                      {
                        onSuccess: () => onResult(`Tool ${i} select queued.`),
                        onError: (e: ApiError) =>
                          onError(e.status === 409 ? 'Printer is busy.' : e.message || 'Tool select failed.'),
                      },
                    )
                  }
                >
                  {`T${i}`}
                </Button>
              ))}
              <Button
                compact
                mode="outlined"
                icon="parking"
                loading={parkTool.isPending}
                onPress={() =>
                  parkTool.mutate(printerId, {
                    onSuccess: () => onResult('Park queued.'),
                    onError: (e: ApiError) => onError(e.message || 'Park failed.'),
                  })
                }
              >
                Park
              </Button>
            </View>
          </View>
        ) : null}
      </Card.Content>
    </Card>
  );
}

/* -------------------------------------------------------------------------- */
/* Filament op live wizard                                                    */
/* -------------------------------------------------------------------------- */

function FilamentOpPanel({
  printer,
  printerId,
  onError,
  onResult,
}: {
  printer: Printer;
  printerId: string;
  onError: (e: ApiError) => void;
  onResult: (m: string) => void;
}) {
  const theme = useAppTheme();
  const respond = useFilamentDialogResponse();
  const op = printer.filamentOp;
  const buttons = op?.buttons ?? [];
  const dialogId = op?.dialogId;

  return (
    <Banner
      visible
      icon="swap-vertical"
      style={{ backgroundColor: theme.colors.warningContainer }}
      actions={
        dialogId && buttons.length > 0
          ? buttons.map((b) => ({
              label: b,
              disabled: respond.isPending,
              onPress: () =>
                respond.mutate(
                  { printerId, dialogId, button: b },
                  {
                    onSuccess: () => onResult('Response sent.'),
                    onError,
                  },
                ),
            }))
          : []
      }
    >
      <Text style={{ color: theme.colors.onWarningContainer }}>
        {op?.phase ? `Filament operation: ${op.phase}` : 'Filament operation in progress'}
        {dialogId && buttons.length === 0 ? '\nWorking — no action needed.' : ''}
      </Text>
    </Banner>
  );
}

/* -------------------------------------------------------------------------- */
/* Spool holders                                                              */
/* -------------------------------------------------------------------------- */

function SpoolHoldersCard({
  printer,
  firmwareFilament,
  onPickSpool,
  onError,
  onResult,
}: {
  printer: Printer;
  firmwareFilament: boolean;
  onPickSpool: (h: SpoolHolder) => void;
  onError: (e: ApiError) => void;
  onResult: (m: string) => void;
}) {
  const theme = useAppTheme();
  const holders = [...(printer.spoolHolders ?? [])].sort(
    (a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0),
  );

  return (
    <Card mode="elevated">
      <Card.Title title="Spool holders" />
      <Card.Content style={{ gap: 12 }}>
        {holders.length === 0 ? (
          <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
            Set the holder count to get started.
          </Text>
        ) : (
          holders.map((h, i) => (
            <HolderRow
              key={h.spoolHolderId}
              holder={h}
              index={i}
              activeTool={printer.activeTool}
              firmwareFilament={firmwareFilament}
              onPickSpool={() => onPickSpool(h)}
              onError={onError}
              onResult={onResult}
            />
          ))
        )}
      </Card.Content>
    </Card>
  );
}

function HolderRow({
  holder,
  index,
  activeTool,
  firmwareFilament,
  onPickSpool,
  onError,
  onResult,
}: {
  holder: SpoolHolder;
  index: number;
  activeTool: number | undefined;
  firmwareFilament: boolean;
  onPickSpool: () => void;
  onError: (e: ApiError) => void;
  onResult: (m: string) => void;
}) {
  const theme = useAppTheme();
  const remove = useRemoveSpoolFromHolder();
  const load = useFilamentLoad();
  const unload = useFilamentUnload();
  const change = useFilamentChange();
  const [confirmRemove, setConfirmRemove] = useState(false);

  // The holder may carry a denormalized spool relation under a few keys.
  const spool =
    (holder.spool as Spool | undefined) ??
    (holder.associatedSpool as Spool | undefined) ??
    undefined;
  const ft = spool?.filamentType;
  const occupied = !!holder.associatedSpoolId || !!spool;
  const tool = holder.slotIndex ?? index;
  const isActiveTool = activeTool != null && activeTool === tool;
  const frac = spool ? remainingFraction(spool) : null;

  return (
    <View
      style={[
        styles.holder,
        { borderColor: theme.colors.outlineVariant },
      ]}
    >
      <View
        style={[
          styles.holderAccent,
          { backgroundColor: occupied ? safeColorHex(ft?.colorHex, theme.colors.primary) : theme.colors.surfaceVariant },
        ]}
      />
      <View style={styles.holderBody}>
        <View style={styles.holderHeader}>
          {occupied ? (
            <ColorSwatch colorHex={ft?.colorHex} size={28} />
          ) : (
            <Icon source="tray-minus" size={24} color={theme.colors.onSurfaceVariant} />
          )}
          <View style={{ flex: 1 }}>
            <Text variant="titleSmall">{holder.name || `Tool ${tool + 1}`}</Text>
            {occupied && spool ? (
              <Text variant="bodySmall" numberOfLines={1} style={{ color: theme.colors.onSurfaceVariant }}>
                {spoolTitle(spool)}
              </Text>
            ) : (
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                Empty
              </Text>
            )}
          </View>
          {isActiveTool ? (
            <Chip
              compact
              style={{ backgroundColor: theme.colors.successContainer }}
              textStyle={{ color: theme.colors.onSuccessContainer }}
            >
              Active
            </Chip>
          ) : null}
        </View>

        {occupied && spool ? (
          <>
            <View style={styles.holderChips}>
              {ft?.material ? <Chip compact>{ft.material}</Chip> : null}
              {ft?.color ? <Chip compact>{ft.color}</Chip> : null}
            </View>
            {frac != null ? (
              <View>
                <ProgressBar progress={frac} color={theme.colors.primary} style={styles.progressBar} />
                <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 4 }}>
                  {formatGrams(spool.currentWeight_g)} remaining
                </Text>
              </View>
            ) : null}
          </>
        ) : null}

        <View style={styles.holderActions}>
          <Button compact mode="outlined" icon="swap-horizontal" onPress={onPickSpool}>
            {occupied ? 'Replace' : 'Load'}
          </Button>
          {occupied ? (
            <Button
              compact
              mode="outlined"
              icon="tray-minus"
              textColor={theme.colors.error}
              loading={remove.isPending}
              onPress={() => setConfirmRemove(true)}
            >
              Remove
            </Button>
          ) : null}
        </View>

        {firmwareFilament ? (
          <View style={styles.holderActions}>
            <Button
              compact
              mode="text"
              icon="arrow-down"
              loading={load.isPending}
              onPress={() =>
                load.mutate(
                  { printerId: holder.attachedPrinterId ?? '', tool },
                  {
                    onSuccess: () => onResult('Filament load queued.'),
                    onError,
                  },
                )
              }
            >
              Load
            </Button>
            <Button
              compact
              mode="text"
              icon="arrow-up"
              loading={unload.isPending}
              onPress={() =>
                unload.mutate(
                  { printerId: holder.attachedPrinterId ?? '', tool },
                  {
                    onSuccess: () => onResult('Filament unload queued.'),
                    onError,
                  },
                )
              }
            >
              Eject
            </Button>
            <Button
              compact
              mode="text"
              icon="swap-vertical"
              loading={change.isPending}
              onPress={() =>
                change.mutate(
                  { printerId: holder.attachedPrinterId ?? '', tool },
                  {
                    onSuccess: () => onResult('Filament change queued.'),
                    onError,
                  },
                )
              }
            >
              Change
            </Button>
          </View>
        ) : null}
      </View>

      <Portal>
        <Dialog visible={confirmRemove} onDismiss={() => setConfirmRemove(false)}>
          <Dialog.Title>Remove spool?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">Unassign the spool from {holder.name || `Tool ${tool + 1}`}?</Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setConfirmRemove(false)}>Cancel</Button>
            <Button
              textColor={theme.colors.error}
              loading={remove.isPending}
              onPress={() =>
                remove.mutate(
                  { spoolHolderId: holder.spoolHolderId },
                  {
                    onSuccess: () => {
                      setConfirmRemove(false);
                      onResult('Spool removed.');
                    },
                    onError: (e) => {
                      setConfirmRemove(false);
                      onError(e);
                    },
                  },
                )
              }
            >
              Remove
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </View>
  );
}

/* -------------------------------------------------------------------------- */
/* Spool picker                                                               */
/* -------------------------------------------------------------------------- */

function SpoolPickerModal({
  holder,
  onDismiss,
  onResult,
  onError,
}: {
  holder: SpoolHolder | null;
  onDismiss: () => void;
  onResult: (m: string) => void;
  onError: (e: ApiError) => void;
}) {
  const theme = useAppTheme();
  const visible = holder !== null;
  const assign = useAssignSpoolToHolder();
  const { data, isLoading } = useSpools(
    visible ? { pageSize: 100, sortBy: 'dateAdded', sortOrder: 'desc' } : undefined,
  );

  const items = useMemo(() => data?.items ?? [], [data]);

  return (
    <Portal>
      <Modal
        visible={visible}
        onDismiss={assign.isPending ? undefined : onDismiss}
        contentContainerStyle={[styles.modal, { backgroundColor: theme.colors.elevation.level3 }]}
      >
        <Text variant="titleMedium" style={styles.modalTitle}>
          Assign spool to {holder?.name || 'holder'}
        </Text>
        <Divider />
        <ScrollView style={{ maxHeight: 440 }}>
          {isLoading ? (
            <ActivityIndicator style={{ marginVertical: 32 }} />
          ) : items.length === 0 ? (
            <Text style={styles.pickerEmpty}>No spools available.</Text>
          ) : (
            items.map((spool) => (
              <List.Item
                key={spool.spoolId}
                title={spoolTitle(spool)}
                description={[spool.filamentType?.material, formatGrams(spool.currentWeight_g)]
                  .filter(Boolean)
                  .join(' · ')}
                left={() => (
                  <View style={{ justifyContent: 'center', paddingLeft: 12 }}>
                    <ColorSwatch colorHex={spool.filamentType?.colorHex} size={24} />
                  </View>
                )}
                disabled={assign.isPending}
                onPress={() =>
                  holder &&
                  assign.mutate(
                    { spoolHolderId: holder.spoolHolderId, spoolId: spool.spoolId },
                    {
                      onSuccess: () => {
                        onResult('Spool assigned.');
                        onDismiss();
                      },
                      onError,
                    },
                  )
                }
              />
            ))
          )}
        </ScrollView>
      </Modal>
    </Portal>
  );
}

/* -------------------------------------------------------------------------- */
/* Firmware version switcher / OTA                                            */
/* -------------------------------------------------------------------------- */

function FirmwareModal({
  visible,
  printerId,
  printerName,
  installedVersion,
  onDismiss,
  onError,
  onResult,
}: {
  visible: boolean;
  printerId: string;
  printerName: string;
  installedVersion?: string;
  onDismiss: () => void;
  onError: (e: ApiError) => void;
  onResult: (m: string) => void;
}) {
  const theme = useAppTheme();
  const { data, isLoading } = useFirmwareAvailable(visible ? printerId : undefined);
  const update = useUpdateFirmware();
  const [selected, setSelected] = useState<string | null>(null);
  const [progress, setProgress] = useState<FirmwareProgress | null>(null);

  const versions = useMemo(() => data?.versions ?? [], [data]);

  // Default the selection to the newest non-installed build once versions load.
  React.useEffect(() => {
    if (visible && versions.length && selected == null) {
      setSelected((versions.find((v) => !v.isCurrent) ?? versions[0]).version);
    }
    if (!visible) {
      setSelected(null);
      setProgress(null);
    }
  }, [visible, versions, selected]);

  // Live push/flash progress over the socket (backend emits printer:firmware_*).
  React.useEffect(() => {
    if (!visible) return undefined;
    return subscribePrinterFirmware(printerId, setProgress);
  }, [visible, printerId]);

  const selectedIsCurrent = versions.find((v) => v.version === selected)?.isCurrent ?? false;
  const busy = update.isPending || (!!progress && progress.state !== 'error');

  const onUpdate = () => {
    if (!selected) return;
    setProgress({ printerId, version: selected, state: 'pushing', progress: 0 });
    update.mutate(
      { printerId, version: selected },
      {
        onSuccess: () => onResult(`Pushing firmware ${selected} to ${printerName}…`),
        onError: (e) => {
          setProgress(null);
          onError(e);
        },
      },
    );
  };

  return (
    <Portal>
      <Modal
        visible={visible}
        onDismiss={busy ? undefined : onDismiss}
        contentContainerStyle={[styles.modal, { backgroundColor: theme.colors.elevation.level3 }]}
      >
        <Text variant="titleMedium" style={styles.modalTitle}>
          Firmware
        </Text>
        <View style={{ paddingHorizontal: 20, paddingBottom: 8 }}>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            Installed: {installedVersion || 'Unknown'}
            {data?.model ? ` · ${data.model}` : ''}
          </Text>
        </View>
        <Divider />

        {/* Push / flash in progress */}
        {progress && progress.state !== 'error' ? (
          <View style={styles.modalBody}>
            <Text variant="bodyMedium">
              {progress.state === 'flashing'
                ? 'Flashing — the printer will reboot…'
                : `Pushing ${progress.version ?? ''} (${progress.progress ?? 0}%)`}
            </Text>
            <ProgressBar
              indeterminate={progress.state === 'flashing'}
              progress={(progress.progress ?? 0) / 100}
              color={theme.colors.primary}
            />
          </View>
        ) : isLoading ? (
          <ActivityIndicator style={{ marginVertical: 32 }} />
        ) : !data?.canUpdate && data?.reason ? (
          <View style={styles.modalBody}>
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              {data.reason}
            </Text>
          </View>
        ) : versions.length === 0 ? (
          <View style={styles.modalBody}>
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              No firmware versions have been published for this model yet.
            </Text>
          </View>
        ) : (
          <ScrollView style={{ maxHeight: 340 }}>
            {versions.map((v) => (
              <List.Item
                key={v.version}
                title={v.isCurrent ? `${v.version} (installed)` : v.version}
                description={v.built_at ? new Date(v.built_at).toLocaleDateString() : undefined}
                left={() => (
                  <View style={{ justifyContent: 'center', paddingLeft: 12 }}>
                    <Icon
                      source={
                        v.version === selected ? 'radiobox-marked' : 'radiobox-blank'
                      }
                      size={22}
                      color={v.version === selected ? theme.colors.primary : theme.colors.onSurfaceVariant}
                    />
                  </View>
                )}
                onPress={() => setSelected(v.version)}
              />
            ))}
          </ScrollView>
        )}

        {progress?.state === 'error' ? (
          <View style={{ paddingHorizontal: 20, paddingTop: 8 }}>
            <Text variant="bodySmall" style={{ color: theme.colors.error }}>
              {progress.message || 'Firmware update failed'}
            </Text>
          </View>
        ) : null}

        <View style={styles.modalActions}>
          <Button onPress={onDismiss} disabled={busy}>
            Close
          </Button>
          <Button
            mode="contained"
            loading={update.isPending}
            disabled={!data?.canUpdate || !selected || selectedIsCurrent || busy}
            onPress={onUpdate}
          >
            Update &amp; flash
          </Button>
        </View>
      </Modal>
    </Portal>
  );
}

/* -------------------------------------------------------------------------- */
/* Small bits                                                                 */
/* -------------------------------------------------------------------------- */

function Stat({ label, value, icon }: { label: string; value: string; icon: string }) {
  const theme = useAppTheme();
  return (
    <View style={styles.stat}>
      <View style={styles.statHeader}>
        <Icon source={icon} size={16} color={theme.colors.onSurfaceVariant} />
        <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
          {label}
        </Text>
      </View>
      <Text variant="titleSmall">{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, gap: 12 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },

  heroWrap: { borderRadius: 12, overflow: 'hidden' },
  hero: { width: '100%', aspectRatio: 16 / 9 },
  heroPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  heroOverlay: { ...StyleSheet.absoluteFillObject },
  heroProgress: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 8 },

  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  stat: { width: '46%', gap: 2 },
  statHeader: { flexDirection: 'row', alignItems: 'center', gap: 4 },

  progressLabel: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  progressBar: { height: 8, borderRadius: 4 },

  wrapActions: { flexWrap: 'wrap', gap: 8, justifyContent: 'flex-start' },

  headerBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  modal: { marginHorizontal: 20, borderRadius: 20, paddingVertical: 16 },
  modalTitle: { paddingHorizontal: 20, paddingBottom: 10 },
  modalBody: { paddingHorizontal: 20, gap: 20 },
  modalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, paddingHorizontal: 16, paddingTop: 16 },

  stepperHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepperChips: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' },

  jogPad: { alignItems: 'center', gap: 4 },
  jogMid: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  zRow: { flexDirection: 'row', gap: 16 },
  zCol: { flex: 1, gap: 6 },
  inlineButtons: { flexDirection: 'row', gap: 8 },
  toolRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },

  holder: { flexDirection: 'row', borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  holderAccent: { width: 6 },
  holderBody: { flex: 1, gap: 8, padding: 12 },
  holderHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  holderChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  holderActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },

  pickerEmpty: { padding: 24, textAlign: 'center', opacity: 0.7 },
});
