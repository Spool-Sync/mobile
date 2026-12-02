// SpoolSync — ingest screen for an unknown NFC tag.
//
// Reached from the scan screen on a 404 (tag not linked). Two paths:
//   1. CREATE a new spool by picking its filament from the cascading catalog
//      (Manufacturer → Material Type → Material → Color), then link the tag.
//   2. LINK the scanned tag to an EXISTING spool (search + pick).
//
// Mirrors the web Ingest dialog's manual flow. On success we route to the spool
// detail. Handles loading and error states including 409 / 403.

import { useBleHolderWeight } from '@/lib/bleScale';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  Banner,
  Button,
  Card,
  Chip,
  HelperText,
  Icon,
  Menu,
  SegmentedButtons,
  Text,
  TextInput,
  TouchableRipple,
  useTheme,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  useCreateSpool,
  useFilamentMatch,
  useIngestStations,
  useLinkNfc,
  usePreferences,
  useUpdatePreferences,
} from '@/api/hooks';
import type { ApiError } from '@/lib/apiClient';
import type { OpenPrintTagData } from '@/lib/nfc';
import { subscribeIngestUpdates } from '@/lib/socket';
import type { CreateSpoolRequest, FilamentTypeData, Spool } from '@/types';
import { ColorSwatch } from '@/components/spools/ColorSwatch';
import { FilamentPicker, type FilamentSelection } from '@/components/scan/FilamentPicker';
import { ExistingSpoolPicker } from '@/components/scan/ExistingSpoolPicker';

type Mode = 'create' | 'existing';

/** Parse the prefill param (JSON of OpenPrintTagData | null) from the scan flow. */
function parsePrefill(raw: string | undefined): OpenPrintTagData | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as OpenPrintTagData | null;
    return v && typeof v === 'object' ? v : null;
  } catch {
    return null;
  }
}

/** RGB distance between two #rrggbb colors (for closest-variant matching). */
function colorDistance(a: string | null | undefined, b: string | null | undefined): number {
  if (!a || !b) return Infinity;
  const parse = (h: string) => [
    parseInt(h.slice(1, 3), 16),
    parseInt(h.slice(3, 5), 16),
    parseInt(h.slice(5, 7), 16),
  ];
  try {
    const [r1, g1, b1] = parse(a);
    const [r2, g2, b2] = parse(b);
    return Math.sqrt((r1 - r2) ** 2 + (g1 - g2) ** 2 + (b1 - b2) ** 2);
  } catch {
    return Infinity;
  }
}

/** Build a custom filament-type payload from an OpenPrintTag. */
function optToFilamentData(o: OpenPrintTagData): FilamentTypeData {
  return {
    brand: o.brand ?? undefined,
    name: o.materialName ?? undefined,
    material: o.materialType ?? undefined,
    color: o.colorHex ?? null,
    colorHex: o.colorHex ?? null,
    diameter_mm: o.diameter,
    density_g_cm3: o.density ?? undefined,
    nozzleTempMin: o.nozzleMin ?? undefined,
    nozzleTempMax: o.nozzleMax ?? undefined,
    bedTempMin: o.bedMin ?? undefined,
    bedTempMax: o.bedMax ?? undefined,
    spoolWeight_g: o.spoolWeight_g ?? undefined,
    custom: true,
  };
}

/** Translate API errors (esp. link-nfc) into friendly copy. */
function linkErrorMessage(err: ApiError): string {
  if (err.status === 409) {
    return 'This tag is already linked to another spool. Scan a different tag, or unlink it first.';
  }
  if (err.status === 403) {
    return 'You do not have permission to modify this spool.';
  }
  if (err.status === 404) {
    return 'That spool no longer exists. Pick another or create a new one.';
  }
  return err.message || 'Could not link the tag. Please try again.';
}

export default function IngestScreen(): React.ReactElement {
  const router = useRouter();
  const theme = useTheme();
  const params = useLocalSearchParams<{ nfcTagId?: string; prefill?: string }>();
  const nfcTagId = typeof params.nfcTagId === 'string' ? params.nfcTagId : undefined;

  // OpenPrintTag data read from the scanned tag (https://openprinttag.org).
  const opt = useMemo(
    () => parsePrefill(typeof params.prefill === 'string' ? params.prefill : undefined),
    [params.prefill],
  );
  const hasOptIdentity = !!(opt?.brand && opt?.materialType);
  // The tag was just scanned here, so we know whether it held OpenPrintTag data.
  const nfcTagFormat = opt ? 'OPENPRINTTAG' : 'NFC';
  const [useManual, setUseManual] = useState(false);

  const [mode, setMode] = useState<Mode>('create');
  const [filament, setFilament] = useState<FilamentSelection | null>(null);
  const [initialWeight, setInitialWeight] = useState('1000');
  const [currentWeight, setCurrentWeight] = useState('1000');
  const [notes, setNotes] = useState('');
  const [selectedSpool, setSelectedSpool] = useState<Spool | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [createdSpoolId, setCreatedSpoolId] = useState<string | null>(null);

  // Ingest station (scale): when selected, weight comes live from the load cell.
  const stations = useIngestStations();
  const stationList = stations.data ?? [];
  const prefs = usePreferences();
  const updatePrefs = useUpdatePreferences();
  const [selectedStationId, setSelectedStationId] = useState<string | null>(null);
  const [stationTouched, setStationTouched] = useState(false);
  const [stationMenuOpen, setStationMenuOpen] = useState(false);
  const [liveWeight, setLiveWeight] = useState<number | null>(null);
  const selectedStation = stationList.find((s) => s.spoolHolderId === selectedStationId) ?? null;
  const usingScale = !!selectedStation?.hasLoadCell;

  // Default to the user's saved ingest station (web parity) until they change it.
  useEffect(() => {
    const def = prefs.data?.ingestStationId as string | undefined;
    if (!stationTouched && def && selectedStationId == null) {
      setSelectedStationId(def);
    }
  }, [prefs.data, stationTouched, selectedStationId]);

  // Pick a station and persist it as the user's default (matches the web).
  const chooseStation = (id: string | null) => {
    setStationTouched(true);
    setSelectedStationId(id);
    setStationMenuOpen(false);
    updatePrefs.mutate({ ...(prefs.data ?? {}), ingestStationId: id } as never);
  };

  // OpenPrintTag → match an existing filament type, else create a custom one.
  // Search by brand + material type (lenient, like the web), then prefer an
  // exact product-name hit and pick the closest color by hex.
  const optMatch = useFilamentMatch(
    hasOptIdentity ? (opt?.brand ?? undefined) : undefined,
    hasOptIdentity ? (opt?.materialType ?? undefined) : undefined,
  );

  useEffect(() => {
    if (!opt || useManual) return;
    if (opt.fullWeight_g != null) {
      setInitialWeight(String(Math.round(opt.fullWeight_g)));
      setCurrentWeight(String(Math.round(Math.max(0, opt.fullWeight_g - (opt.consumed_g ?? 0)))));
    }
    if (!hasOptIdentity || optMatch.isLoading) return;
    const list = optMatch.data ?? [];
    // Prefer variants whose product name matches the tag; otherwise consider all.
    const named = opt.materialName
      ? list.filter((v) => v.name?.toLowerCase() === opt.materialName?.toLowerCase())
      : [];
    const pool = named.length > 0 ? named : list;
    if (pool.length > 0) {
      let best = pool[0];
      if (opt.colorHex && pool.length > 1) {
        let min = Infinity;
        for (const v of pool) {
          const d = colorDistance(opt.colorHex, v.colorHex);
          if (d < min) {
            min = d;
            best = v;
          }
        }
      }
      // Catalog results merge OFDB entries that have no DB id — send those as
      // filamentTypeData so the backend find-or-creates the type on save.
      if (best.filamentTypeId) {
        setFilament({ filamentTypeId: best.filamentTypeId });
      } else {
        setFilament({
          variant: {
            brand: best.brand,
            name: best.name,
            material: best.material,
            color: best.color ?? null,
            colorHex: best.colorHex ?? null,
            custom: true,
          },
        });
      }
    } else {
      setFilament({ variant: optToFilamentData(opt) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opt, useManual, hasOptIdentity, optMatch.data, optMatch.isLoading]);

  const createSpool = useCreateSpool();
  const linkNfc = useLinkNfc();
  const busy = createSpool.isPending || linkNfc.isPending;

  // Seed weight from the station's last reading, then keep it live via the socket.
  useEffect(() => {
    const seed = selectedStation?.currentWeight_g ?? null;
    setLiveWeight(seed);
    if (seed != null) {
      const w = String(Math.round(seed));
      setInitialWeight(w);
      setCurrentWeight(w);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedStationId]);

  useEffect(() => {
    if (!selectedStationId) return undefined;
    const unsub = subscribeIngestUpdates((u) => {
      if (u.spoolHolderId !== selectedStationId) return;
      setLiveWeight(u.currentWeight_g);
      if (u.currentWeight_g != null) {
        const w = String(Math.round(u.currentWeight_g));
        setInitialWeight(w);
        setCurrentWeight(w);
      }
    });
    return unsub;
  }, [selectedStationId]);

  // Bluetooth readings from the station's scale (linked from launch) are
  // fresher than the socket; follow them whenever the rounded weight changes.
  const bleStation = useBleHolderWeight(selectedStationId ?? undefined);
  const bleRounded = bleStation ? Math.round(bleStation.weight_g) : null;
  useEffect(() => {
    if (bleRounded == null) return;
    setLiveWeight(bleRounded);
    const w = String(bleRounded);
    setInitialWeight(w);
    setCurrentWeight(w);
  }, [bleRounded]);

  const goToSpool = (spoolId: string) => router.replace(`/spool/${spoolId}`);

  const canCreate = !!filament && Number(initialWeight) > 0;

  const handleCreate = async () => {
    setSubmitError(null);
    if (!canCreate) {
      setSubmitError('Pick a filament and enter the spool weight.');
      return;
    }
    let spoolId = createdSpoolId;
    try {
      if (!spoolId) {
        const payload: CreateSpoolRequest = {
          ...(filament?.filamentTypeId
            ? { filamentTypeId: filament.filamentTypeId }
            : { filamentTypeData: filament?.variant }),
          initialWeight_g: Number(initialWeight),
          currentWeight_g: Number(currentWeight) || Number(initialWeight),
          orderStatus: 'IN_STOCK',
          notes: notes.trim() || undefined,
        };
        const created = await createSpool.mutateAsync(payload);
        spoolId = created.spoolId;
        setCreatedSpoolId(spoolId);
      }
      if (nfcTagId) {
        await linkNfc.mutateAsync({ spoolId, body: { nfcTagId, nfcTagFormat } });
      }
      goToSpool(spoolId);
    } catch (err) {
      setSubmitError(linkErrorMessage(err as ApiError));
    }
  };

  const handleLinkExisting = async () => {
    setSubmitError(null);
    if (!selectedSpool) {
      setSubmitError('Select a spool to link this tag to.');
      return;
    }
    if (!nfcTagId) {
      setSubmitError('No scanned tag to link. Go back and scan a tag first.');
      return;
    }
    try {
      await linkNfc.mutateAsync({ spoolId: selectedSpool.spoolId, body: { nfcTagId, nfcTagFormat } });
      goToSpool(selectedSpool.spoolId);
    } catch (err) {
      setSubmitError(linkErrorMessage(err as ApiError));
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Card mode="contained" style={styles.tagCard}>
          <Card.Content>
            <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
              Scanned tag
            </Text>
            <Text variant="bodyLarge" selectable style={styles.uid}>
              {nfcTagId ?? 'No tag — manual ingest'}
            </Text>
          </Card.Content>
        </Card>

        <SegmentedButtons
          value={mode}
          onValueChange={(v) => {
            if (createdSpoolId) return;
            setMode(v as Mode);
            setSubmitError(null);
          }}
          buttons={[
            { value: 'create', label: 'New spool', icon: 'plus', disabled: !!createdSpoolId },
            { value: 'existing', label: 'Existing spool', icon: 'link-variant', disabled: !!createdSpoolId },
          ]}
        />

        {!nfcTagId && mode === 'existing' ? (
          <Banner visible icon="alert" actions={[]}>
            No scanned tag is present, so there is nothing to link. Use "New spool" to create one,
            or go back and scan a tag.
          </Banner>
        ) : null}

        {mode === 'create' ? (
          <>
            {opt && hasOptIdentity && !useManual ? (
              <Card mode="contained" style={styles.optCard}>
                <Card.Content style={{ gap: 8 }}>
                  <View style={styles.optHeader}>
                    <Icon source="nfc-variant" size={20} color={theme.colors.primary} />
                    <Text variant="labelLarge" style={{ flex: 1 }}>
                      OpenPrintTag detected
                    </Text>
                    <Button compact onPress={() => setUseManual(true)} disabled={busy || !!createdSpoolId}>
                      Change manually
                    </Button>
                  </View>
                  <View style={styles.optBody}>
                    <ColorSwatch colorHex={opt.colorHex} size={36} />
                    <View style={{ flex: 1 }}>
                      <Text variant="titleMedium" numberOfLines={1}>
                        {[opt.brand, opt.materialName].filter(Boolean).join(' ')}
                      </Text>
                      <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                        {opt.materialType}
                        {opt.nozzleMin ? ` · ${opt.nozzleMin}–${opt.nozzleMax}°C nozzle` : ''}
                      </Text>
                    </View>
                  </View>
                  {optMatch.isLoading ? null : (optMatch.data?.length ?? 0) > 0 ? (
                    <Chip
                      icon="check-circle"
                      compact
                      style={{ alignSelf: 'flex-start', backgroundColor: theme.colors.secondaryContainer }}
                    >
                      Matched existing type
                    </Chip>
                  ) : (
                    <Chip
                      icon="plus-circle"
                      compact
                      style={{ alignSelf: 'flex-start', backgroundColor: theme.colors.secondaryContainer }}
                    >
                      New custom type will be created
                    </Chip>
                  )}
                </Card.Content>
              </Card>
            ) : (
              <FilamentPicker value={filament} onChange={setFilament} disabled={busy || !!createdSpoolId} />
            )}

            {stationList.length > 0 ? (
              <Menu
                visible={stationMenuOpen}
                onDismiss={() => setStationMenuOpen(false)}
                anchor={
                  <TouchableRipple onPress={() => setStationMenuOpen(true)} disabled={busy}>
                    <View pointerEvents="none">
                      <TextInput
                        mode="outlined"
                        label="Ingest station (scale)"
                        value={selectedStation?.name ?? 'None — enter weight manually'}
                        editable={false}
                        right={<TextInput.Icon icon="menu-down" />}
                      />
                    </View>
                  </TouchableRipple>
                }
              >
                <Menu.Item title="None — manual" onPress={() => chooseStation(null)} />
                {stationList.map((s) => (
                  <Menu.Item
                    key={s.spoolHolderId}
                    title={s.name ?? s.spoolHolderId}
                    leadingIcon={s.hasLoadCell ? 'scale' : undefined}
                    onPress={() => chooseStation(s.spoolHolderId)}
                  />
                ))}
              </Menu>
            ) : null}

            {usingScale ? (
              <Card mode="contained" style={styles.scaleCard}>
                <Card.Content style={styles.scaleRow}>
                  <Icon source="scale" size={28} color={theme.colors.primary} />
                  <View>
                    <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
                      Live scale weight
                    </Text>
                    <Text variant="headlineSmall">
                      {liveWeight != null ? `${Math.round(liveWeight)} g` : 'Waiting…'}
                    </Text>
                  </View>
                </Card.Content>
              </Card>
            ) : null}

            {/* Manual weight only when there's no live scale reading. */}
            {liveWeight == null ? (
              <View style={styles.row}>
                <TextInput
                  mode="outlined"
                  label="Initial weight (g)"
                  value={initialWeight}
                  onChangeText={setInitialWeight}
                  keyboardType="decimal-pad"
                  disabled={busy || !!createdSpoolId}
                  style={styles.half}
                />
                <TextInput
                  mode="outlined"
                  label="Current weight (g)"
                  value={currentWeight}
                  onChangeText={setCurrentWeight}
                  keyboardType="decimal-pad"
                  disabled={busy || !!createdSpoolId}
                  style={styles.half}
                />
              </View>
            ) : null}

            <TextInput
              mode="outlined"
              label="Notes (optional)"
              value={notes}
              onChangeText={setNotes}
              multiline
              disabled={busy || !!createdSpoolId}
            />
          </>
        ) : (
          <ExistingSpoolPicker selectedId={selectedSpool?.spoolId} onSelect={setSelectedSpool} />
        )}

        {createdSpoolId && mode === 'create' ? (
          <HelperText type="info" visible>
            Spool created. The tag link failed — retry the link, or open the spool and link later.
          </HelperText>
        ) : null}

        {submitError ? (
          <HelperText type="error" visible>
            {submitError}
          </HelperText>
        ) : null}

        <View style={styles.actions}>
          {createdSpoolId && mode === 'create' ? (
            <Button mode="text" onPress={() => goToSpool(createdSpoolId)} disabled={busy}>
              Open spool
            </Button>
          ) : (
            <Button mode="text" onPress={() => router.back()} disabled={busy}>
              Cancel
            </Button>
          )}
          {mode === 'create' ? (
            <Button
              mode="contained"
              onPress={handleCreate}
              loading={busy}
              disabled={busy || (!createdSpoolId && !canCreate)}
            >
              {createdSpoolId ? 'Retry link' : nfcTagId ? 'Create & link' : 'Create spool'}
            </Button>
          ) : (
            <Button
              mode="contained"
              onPress={handleLinkExisting}
              loading={busy}
              disabled={busy || !selectedSpool || !nfcTagId}
            >
              Link tag
            </Button>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: { padding: 20, gap: 16 },
  tagCard: {},
  uid: { fontFamily: 'monospace' },
  row: { flexDirection: 'row', gap: 12 },
  half: { flex: 1 },
  scaleCard: {},
  scaleRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  optCard: {},
  optHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  optBody: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
});
