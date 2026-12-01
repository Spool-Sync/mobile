import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  Dialog,
  Divider,
  HelperText,
  IconButton,
  Menu,
  Portal,
  Snackbar,
  Text,
  TextInput,
  TouchableRipple,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  useCreateZone,
  useDeleteStorageLocation,
  useDeleteZone,
  useRemoveSpoolFromZone,
  useStorageLocationDetail,
  useUpdateZone,
} from '@/api/hooks';
import type { ApiError } from '@/lib/apiClient';
import type { Spool, StorageZone } from '@/types';
import { ColorSwatch } from '@/components/spools/ColorSwatch';
import { EmptyState, ErrorState } from '@/components/spools/StateViews';
import { useAppTheme } from '@/theme';
import { formatGrams, remainingFraction, spoolTitle } from '@/components/spools/spoolHelpers';
import { usePullRefresh } from '@/lib/usePullRefresh';

/** Human label for a storage-location type. */
function locationTypeLabel(type: string | undefined): string {
  switch (type) {
    case 'DRYER':
      return 'Dryer';
    case 'LONG_TERM_STORAGE':
      return 'Long-term storage';
    case 'OPEN_SHELF':
      return 'Open shelf';
    case 'OTHER':
      return 'Other';
    default:
      return type ? String(type) : 'Storage';
  }
}

function locationTypeIcon(type: string | undefined): string {
  switch (type) {
    case 'DRYER':
      return 'fan';
    case 'LONG_TERM_STORAGE':
      return 'package-variant-closed';
    case 'OPEN_SHELF':
      return 'bookshelf';
    default:
      return 'archive-outline';
  }
}

/** Does a spool match the active search/material/brand filters? */
function spoolMatches(
  spool: Spool,
  search: string,
  material: string | null,
  brand: string | null,
): boolean {
  const ft = spool.filamentType;
  if (material && ft?.material !== material) return false;
  if (brand && ft?.brand !== brand) return false;
  if (search) {
    const q = search.toLowerCase();
    const haystack = [
      spool.nfcTagId,
      ft?.brand,
      ft?.name,
      ft?.color,
      ft?.material,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    if (!haystack.includes(q)) return false;
  }
  return true;
}

type ZoneDialogState =
  | { kind: 'create' }
  | { kind: 'edit'; zone: StorageZone }
  | { kind: 'delete'; zone: StorageZone }
  | { kind: 'remove-spool'; zone: StorageZone; spool: Spool }
  | { kind: 'delete-location' }
  | null;

export default function StorageLocationDetailScreen() {
  const { storageLocationId } = useLocalSearchParams<{ storageLocationId: string }>();
  const router = useRouter();
  const theme = useAppTheme();

  const locationId = storageLocationId ?? '';
  const { data: location, isLoading, error, refetch } =
    useStorageLocationDetail(storageLocationId);
  const pull = usePullRefresh(refetch);

  const createZone = useCreateZone();
  const updateZone = useUpdateZone();
  const deleteZone = useDeleteZone();
  const removeSpool = useRemoveSpoolFromZone();
  const deleteLocation = useDeleteStorageLocation();

  const [menuVisible, setMenuVisible] = useState(false);

  const [search, setSearch] = useState('');
  const [material, setMaterial] = useState<string | null>(null);
  const [brand, setBrand] = useState<string | null>(null);
  const [materialMenu, setMaterialMenu] = useState(false);
  const [brandMenu, setBrandMenu] = useState(false);

  const [dialog, setDialog] = useState<ZoneDialogState>(null);
  const [nameInput, setNameInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [snack, setSnack] = useState<string | null>(null);

  const zones = location?.zones ?? [];
  // The endpoint returns join records ({ spool, zone }); unwrap to real spools.
  const unzoned: Spool[] = (location?.spools ?? [])
    .map((j) => j.spool)
    .filter((s): s is Spool => !!s);

  // Build material/brand filter options from every spool in the location.
  const { materials, brands } = useMemo(() => {
    const allSpools: Spool[] = [
      ...unzoned,
      ...zones.flatMap((z) =>
        (z.spools ?? []).map((j) => j.spool).filter((s): s is Spool => !!s),
      ),
    ];
    const mats = new Set<string>();
    const brs = new Set<string>();
    for (const s of allSpools) {
      if (s.filamentType?.material) mats.add(s.filamentType.material);
      if (s.filamentType?.brand) brs.add(s.filamentType.brand);
    }
    return {
      materials: Array.from(mats).sort(),
      brands: Array.from(brs).sort(),
    };
  }, [zones, unzoned]);

  const activeFilterCount = (search ? 1 : 0) + (material ? 1 : 0) + (brand ? 1 : 0);
  const filtering = activeFilterCount > 0;

  const clearFilters = () => {
    setSearch('');
    setMaterial(null);
    setBrand(null);
  };

  const showError = (e: ApiError) => {
    if (e.status === 403) setSnack("You don't have permission to do that.");
    else if (e.status === 404) setSnack('Not found.');
    else setSnack(e.message || 'Action failed.');
  };

  const closeDialog = () => setDialog(null);

  const openCreate = () => {
    setNameInput('');
    setDescInput('');
    setDialog({ kind: 'create' });
  };

  const openEdit = (zone: StorageZone) => {
    setNameInput(zone.name ?? '');
    setDescInput(zone.description ?? '');
    setDialog({ kind: 'edit', zone });
  };

  const submitZone = () => {
    const name = nameInput.trim();
    if (!name) {
      setSnack('Section name is required.');
      return;
    }
    const description = descInput.trim() || null;
    if (dialog?.kind === 'create') {
      createZone.mutate(
        { locationId, body: { name, description } },
        {
          onSuccess: () => {
            setSnack('Section added.');
            closeDialog();
          },
          onError: showError,
        },
      );
    } else if (dialog?.kind === 'edit') {
      updateZone.mutate(
        { zoneId: dialog.zone.zoneId, locationId, body: { name, description } },
        {
          onSuccess: () => {
            setSnack('Section updated.');
            closeDialog();
          },
          onError: showError,
        },
      );
    }
  };

  const confirmDeleteZone = () => {
    if (dialog?.kind !== 'delete') return;
    deleteZone.mutate(
      { zoneId: dialog.zone.zoneId, locationId },
      {
        onSuccess: () => {
          setSnack('Section deleted.');
          closeDialog();
        },
        onError: (e) => {
          showError(e);
          closeDialog();
        },
      },
    );
  };

  const confirmRemoveSpool = () => {
    if (dialog?.kind !== 'remove-spool') return;
    removeSpool.mutate(
      { zoneId: dialog.zone.zoneId, spoolId: dialog.spool.spoolId },
      {
        onSuccess: () => {
          setSnack('Spool moved to unsectioned.');
          closeDialog();
        },
        onError: (e) => {
          showError(e);
          closeDialog();
        },
      },
    );
  };

  const confirmDeleteLocation = () => {
    if (dialog?.kind !== 'delete-location') return;
    deleteLocation.mutate(locationId, {
      onSuccess: () => {
        closeDialog();
        router.back();
      },
      onError: (e) => {
        showError(e);
        closeDialog();
      },
    });
  };

  if (error) {
    return (
      <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
        <ErrorState error={error} onRetry={() => refetch()} />
      </SafeAreaView>
    );
  }

  if (isLoading || !location) {
    return (
      <SafeAreaView style={styles.loading} edges={['left', 'right', 'bottom']}>
        <ActivityIndicator />
      </SafeAreaView>
    );
  }

  const title = location.name || locationTypeLabel(location.type);
  const locationSpoolCount = location.spools?.length ?? 0;

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
      <Stack.Screen
        options={{
          title,
          headerRight: () => (
            <Menu
              visible={menuVisible}
              onDismiss={() => setMenuVisible(false)}
              anchor={
                <IconButton icon="dots-vertical" onPress={() => setMenuVisible(true)} />
              }
            >
              <Menu.Item
                leadingIcon="delete"
                title="Delete location"
                onPress={() => {
                  setMenuVisible(false);
                  setDialog({ kind: 'delete-location' });
                }}
              />
            </Menu>
          ),
        }}
      />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={pull.refreshing} onRefresh={pull.onRefresh} />
        }
      >
        {/* Header */}
        <Card mode="elevated">
          <Card.Content>
            <View style={styles.headerRow}>
              <Chip
                icon={locationTypeIcon(location.type)}
                compact
                style={{ backgroundColor: theme.colors.primaryContainer }}
                textStyle={{ color: theme.colors.onPrimaryContainer }}
              >
                {locationTypeLabel(location.type)}
              </Chip>
            </View>
            {location.description ? (
              <Text
                variant="bodyMedium"
                style={{ color: theme.colors.onSurfaceVariant, marginTop: 8 }}
              >
                {location.description}
              </Text>
            ) : null}
            <Button
              mode="contained"
              icon="plus"
              style={{ marginTop: 14 }}
              onPress={openCreate}
            >
              Add section
            </Button>
          </Card.Content>
        </Card>

        {/* Search & filter */}
        <Card mode="elevated">
          <Card.Content style={{ gap: 10 }}>
            <TextInput
              mode="outlined"
              dense
              placeholder="Search NFC, brand, color, material"
              value={search}
              onChangeText={setSearch}
              left={<TextInput.Icon icon="magnify" />}
              right={
                search ? (
                  <TextInput.Icon icon="close" onPress={() => setSearch('')} />
                ) : undefined
              }
              autoCapitalize="none"
              autoCorrect={false}
            />
            <View style={styles.filterRow}>
              <Menu
                visible={materialMenu}
                onDismiss={() => setMaterialMenu(false)}
                anchor={
                  <Chip
                    icon="filter-variant"
                    selected={!!material}
                    onPress={() => setMaterialMenu(true)}
                    disabled={materials.length === 0}
                  >
                    {material ?? 'Material'}
                  </Chip>
                }
              >
                <Menu.Item
                  title="All materials"
                  onPress={() => {
                    setMaterial(null);
                    setMaterialMenu(false);
                  }}
                />
                {materials.map((m) => (
                  <Menu.Item
                    key={m}
                    title={m}
                    onPress={() => {
                      setMaterial(m);
                      setMaterialMenu(false);
                    }}
                  />
                ))}
              </Menu>

              <Menu
                visible={brandMenu}
                onDismiss={() => setBrandMenu(false)}
                anchor={
                  <Chip
                    icon="filter-variant"
                    selected={!!brand}
                    onPress={() => setBrandMenu(true)}
                    disabled={brands.length === 0}
                  >
                    {brand ?? 'Brand'}
                  </Chip>
                }
              >
                <Menu.Item
                  title="All brands"
                  onPress={() => {
                    setBrand(null);
                    setBrandMenu(false);
                  }}
                />
                {brands.map((b) => (
                  <Menu.Item
                    key={b}
                    title={b}
                    onPress={() => {
                      setBrand(b);
                      setBrandMenu(false);
                    }}
                  />
                ))}
              </Menu>

              {filtering ? (
                <Chip icon="close" onPress={clearFilters}>
                  Clear ({activeFilterCount})
                </Chip>
              ) : null}
            </View>
          </Card.Content>
        </Card>

        {/* Zones */}
        {zones.map((zone) => (
          <ZoneCard
            key={zone.zoneId}
            zone={zone}
            search={search}
            material={material}
            brand={brand}
            filtering={filtering}
            onEdit={() => openEdit(zone)}
            onDelete={() => setDialog({ kind: 'delete', zone })}
            onSpoolPress={(s) => router.push(`/spool/${s.spoolId}`)}
            onRemoveSpool={(s) => setDialog({ kind: 'remove-spool', zone, spool: s })}
          />
        ))}

        {/* Unsectioned spools */}
        <Card mode="elevated">
          <Card.Content>
            <View style={styles.zoneHeader}>
              <Text variant="titleMedium" style={styles.zoneTitle}>
                {zones.length > 0 ? 'Unsectioned spools' : 'Stored spools'}
              </Text>
              <SpoolCountChip
                spools={unzoned}
                search={search}
                material={material}
                brand={brand}
                filtering={filtering}
              />
            </View>
            <SpoolRows
              spools={unzoned}
              search={search}
              material={material}
              brand={brand}
              filtering={filtering}
              onSpoolPress={(s) => router.push(`/spool/${s.spoolId}`)}
            />
          </Card.Content>
        </Card>

        {zones.length === 0 && unzoned.length === 0 ? (
          <EmptyState
            icon="archive-outline"
            title="Empty location"
            description="Add a section or link spools to this location."
          />
        ) : null}
      </ScrollView>

      <Portal>
        {/* Add / edit zone */}
        <Dialog
          visible={dialog?.kind === 'create' || dialog?.kind === 'edit'}
          onDismiss={closeDialog}
        >
          <Dialog.Title>
            {dialog?.kind === 'edit' ? 'Edit section' : 'Add section'}
          </Dialog.Title>
          <Dialog.Content>
            <TextInput
              label="Section name"
              mode="outlined"
              value={nameInput}
              onChangeText={setNameInput}
              autoFocus
            />
            <TextInput
              label="Description (optional)"
              mode="outlined"
              value={descInput}
              onChangeText={setDescInput}
              multiline
              style={{ marginTop: 10 }}
            />
            <HelperText type="info">A name helps you find spools faster.</HelperText>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={closeDialog}>Cancel</Button>
            <Button
              loading={createZone.isPending || updateZone.isPending}
              disabled={!nameInput.trim()}
              onPress={submitZone}
            >
              Save
            </Button>
          </Dialog.Actions>
        </Dialog>

        {/* Delete zone */}
        <Dialog visible={dialog?.kind === 'delete'} onDismiss={closeDialog}>
          <Dialog.Title>Delete section?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              Spools in this section will be moved to Unsectioned. This cannot be undone.
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={closeDialog}>Cancel</Button>
            <Button
              textColor={theme.colors.error}
              loading={deleteZone.isPending}
              onPress={confirmDeleteZone}
            >
              Delete
            </Button>
          </Dialog.Actions>
        </Dialog>

        {/* Delete location */}
        <Dialog visible={dialog?.kind === 'delete-location'} onDismiss={closeDialog}>
          <Dialog.Title>Delete location?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              {locationSpoolCount > 0
                ? `This location has ${locationSpoolCount} spool${
                    locationSpoolCount === 1 ? '' : 's'
                  }. Deleting it will remove ${
                    locationSpoolCount === 1 ? 'it' : 'them'
                  } from this location — the spool${
                    locationSpoolCount === 1 ? '' : 's'
                  } ${locationSpoolCount === 1 ? 'is' : 'are'} kept. This cannot be undone.`
                : 'This location will be deleted. This cannot be undone.'}
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={closeDialog}>Cancel</Button>
            <Button
              textColor={theme.colors.error}
              loading={deleteLocation.isPending}
              onPress={confirmDeleteLocation}
            >
              Delete
            </Button>
          </Dialog.Actions>
        </Dialog>

        {/* Remove spool from zone */}
        <Dialog visible={dialog?.kind === 'remove-spool'} onDismiss={closeDialog}>
          <Dialog.Title>Remove from section?</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              This spool will remain in the location but move to Unsectioned.
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={closeDialog}>Cancel</Button>
            <Button loading={removeSpool.isPending} onPress={confirmRemoveSpool}>
              Remove
            </Button>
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

function SpoolCountChip({
  spools,
  search,
  material,
  brand,
  filtering,
}: {
  spools: Spool[];
  search: string;
  material: string | null;
  brand: string | null;
  filtering: boolean;
}) {
  const theme = useAppTheme();
  const total = spools.length;
  const shown = filtering
    ? spools.filter((s) => spoolMatches(s, search, material, brand)).length
    : total;
  return (
    <Text variant="labelMedium" style={{ color: theme.colors.onSurfaceVariant }}>
      {filtering ? `${shown}/${total}` : total}
    </Text>
  );
}

function ZoneCard({
  zone,
  search,
  material,
  brand,
  filtering,
  onEdit,
  onDelete,
  onSpoolPress,
  onRemoveSpool,
}: {
  zone: StorageZone;
  search: string;
  material: string | null;
  brand: string | null;
  filtering: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onSpoolPress: (spool: Spool) => void;
  onRemoveSpool: (spool: Spool) => void;
}) {
  const theme = useAppTheme();
  // Zone spools come as join records ({ spool, zone }); unwrap to real spools.
  const spools: Spool[] = (zone.spools ?? [])
    .map((j) => j.spool)
    .filter((s): s is Spool => !!s);
  return (
    <Card mode="elevated">
      <Card.Content>
        <View style={styles.zoneHeader}>
          <View style={styles.zoneTitleRow}>
            <Text variant="titleMedium" numberOfLines={1} style={styles.zoneTitle}>
              {zone.name}
            </Text>
            <SpoolCountChip
              spools={spools}
              search={search}
              material={material}
              brand={brand}
              filtering={filtering}
            />
          </View>
          <View style={styles.zoneActions}>
            <IconButton icon="pencil" size={18} onPress={onEdit} />
            <IconButton
              icon="trash-can-outline"
              size={18}
              iconColor={theme.colors.error}
              onPress={onDelete}
            />
          </View>
        </View>
        {zone.description ? (
          <Text
            variant="bodySmall"
            style={{ color: theme.colors.onSurfaceVariant, marginBottom: 4 }}
          >
            {zone.description}
          </Text>
        ) : null}
        <SpoolRows
          spools={spools}
          search={search}
          material={material}
          brand={brand}
          filtering={filtering}
          onSpoolPress={onSpoolPress}
          onRemoveSpool={onRemoveSpool}
        />
      </Card.Content>
    </Card>
  );
}

function SpoolRows({
  spools,
  search,
  material,
  brand,
  filtering,
  onSpoolPress,
  onRemoveSpool,
}: {
  spools: Spool[];
  search: string;
  material: string | null;
  brand: string | null;
  filtering: boolean;
  onSpoolPress: (spool: Spool) => void;
  onRemoveSpool?: (spool: Spool) => void;
}) {
  const theme = useAppTheme();
  const visible = filtering
    ? spools.filter((s) => spoolMatches(s, search, material, brand))
    : spools;

  if (visible.length === 0) {
    return (
      <Text
        variant="bodySmall"
        style={{ color: theme.colors.onSurfaceVariant, paddingVertical: 8 }}
      >
        {filtering ? 'No spools match filters.' : 'No spools.'}
      </Text>
    );
  }

  return (
    <View style={{ marginTop: 4 }}>
      {visible.map((s, i) => (
        <SpoolRow
          key={s.spoolId}
          spool={s}
          divider={i > 0}
          onPress={() => onSpoolPress(s)}
          onRemove={onRemoveSpool ? () => onRemoveSpool(s) : undefined}
        />
      ))}
    </View>
  );
}

function SpoolRow({
  spool,
  divider,
  onPress,
  onRemove,
}: {
  spool: Spool;
  divider: boolean;
  onPress: () => void;
  onRemove?: () => void;
}) {
  const theme = useAppTheme();
  const ft = spool.filamentType;
  const title = ft?.name || ft?.material || spoolTitle(spool);
  const subtitle = [ft?.brand, ft?.material].filter(Boolean).join(' · ');
  const frac = remainingFraction(spool);
  const isSpent = spool.status === 'SPENT';

  return (
    <>
      {divider ? <Divider /> : null}
      <View style={styles.spoolRow}>
        <TouchableRipple style={styles.spoolPressable} onPress={onPress}>
          <View style={styles.spoolRowInner}>
            <ColorSwatch colorHex={ft?.colorHex} size={36} />
            <View style={{ flex: 1 }}>
              <Text variant="bodyLarge" numberOfLines={1} style={{ fontWeight: '600' }}>
                {title}
              </Text>
              {subtitle ? (
                <Text
                  variant="bodySmall"
                  numberOfLines={1}
                  style={{ color: theme.colors.onSurfaceVariant }}
                >
                  {subtitle}
                </Text>
              ) : null}
              <Text
                variant="bodySmall"
                style={{ color: theme.colors.onSurfaceVariant, marginTop: 2 }}
              >
                {isSpent
                  ? 'Spent'
                  : `${formatGrams(spool.currentWeight_g)} remaining${
                      frac != null ? ` · ${Math.round(frac * 100)}%` : ''
                    }`}
              </Text>
            </View>
          </View>
        </TouchableRipple>
        {onRemove ? (
          <IconButton
            icon="close-circle-outline"
            size={20}
            onPress={onRemove}
            accessibilityLabel="Remove from section"
          />
        ) : null}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, gap: 12 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  filterRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  zoneHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  zoneTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  zoneTitle: { fontWeight: '700', flexShrink: 1 },
  zoneActions: { flexDirection: 'row', alignItems: 'center' },
  spoolRow: { flexDirection: 'row', alignItems: 'center' },
  spoolPressable: { flex: 1, borderRadius: 8 },
  spoolRowInner: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
});
