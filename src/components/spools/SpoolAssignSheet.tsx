import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Divider, List, Modal, Portal, Text } from 'react-native-paper';

import {
  useAssignSpoolToHolder,
  useAssignSpoolToZone,
  useLinkSpoolToLocation,
  usePrinters,
  useStorageLocations,
} from '@/api/hooks';
import type { ApiError } from '@/lib/apiClient';
import { useAppTheme } from '@/theme';

export type AssignMode = 'printer' | 'storage' | null;

interface SpoolAssignSheetProps {
  spoolId: string;
  mode: AssignMode;
  onDismiss: () => void;
  /** Surface a result message (success or error) to the caller for a snackbar. */
  onResult?: (message: string) => void;
}

/**
 * Bottom sheet to assign a spool to a printer tool (slot) or place it into a
 * storage location / section. Shown after the long-press drag gesture picks a
 * direction (up = printer, down = storage).
 */
export function SpoolAssignSheet({ spoolId, mode, onDismiss, onResult }: SpoolAssignSheetProps) {
  const theme = useAppTheme();
  const printers = usePrinters();
  const storage = useStorageLocations();
  const assignHolder = useAssignSpoolToHolder();
  const linkLocation = useLinkSpoolToLocation();
  const assignZone = useAssignSpoolToZone();

  const visible = mode !== null;
  const busy = assignHolder.isPending || linkLocation.isPending || assignZone.isPending;

  const run = async (p: Promise<unknown>, successMsg: string) => {
    try {
      await p;
      onResult?.(successMsg);
      onDismiss();
    } catch (e) {
      onResult?.((e as ApiError)?.message || 'Assignment failed.');
    }
  };

  return (
    <Portal>
      <Modal
        visible={visible}
        onDismiss={busy ? undefined : onDismiss}
        contentContainerStyle={[
          styles.modal,
          { backgroundColor: theme.colors.elevation.level3 },
        ]}
      >
        <Text variant="titleMedium" style={styles.title}>
          {mode === 'printer' ? 'Assign to printer tool' : 'Place in storage'}
        </Text>
        <Divider />

        <ScrollView style={styles.scroll}>
          {mode === 'printer' ? (
            printers.isLoading ? (
              <ActivityIndicator style={styles.loading} />
            ) : printers.data && printers.data.length > 0 ? (
              printers.data.map((p) => (
                <View key={p.printerId}>
                  <List.Subheader>{p.name}</List.Subheader>
                  {p.spoolHolders && p.spoolHolders.length > 0 ? (
                    [...p.spoolHolders]
                      .sort((a, b) => (a.slotIndex ?? 0) - (b.slotIndex ?? 0))
                      .map((h) => (
                        <List.Item
                          key={h.spoolHolderId}
                          title={h.name || `Tool ${(h.slotIndex ?? 0) + 1}`}
                          left={(props) => <List.Icon {...props} icon="printer-3d-nozzle" />}
                          disabled={busy}
                          onPress={() =>
                            run(
                              assignHolder.mutateAsync({
                                spoolHolderId: h.spoolHolderId,
                                spoolId,
                              }),
                              `Assigned to ${p.name}`,
                            )
                          }
                        />
                      ))
                  ) : (
                    <List.Item title="No tools on this printer" disabled />
                  )}
                </View>
              ))
            ) : (
              <Text style={styles.empty}>No printers available.</Text>
            )
          ) : storage.isLoading ? (
            <ActivityIndicator style={styles.loading} />
          ) : storage.data && storage.data.length > 0 ? (
            storage.data.map((loc) => (
              <View key={loc.storageLocationId}>
                <List.Subheader>{loc.name || 'Storage'}</List.Subheader>
                <List.Item
                  title="Whole location"
                  left={(props) => <List.Icon {...props} icon="archive-outline" />}
                  disabled={busy}
                  onPress={() =>
                    run(
                      linkLocation.mutateAsync({
                        storageLocationId: loc.storageLocationId,
                        spoolId,
                      }),
                      `Placed in ${loc.name || 'storage'}`,
                    )
                  }
                />
                {(loc.zones ?? []).map((z) => (
                  <List.Item
                    key={z.zoneId}
                    title={z.name}
                    left={(props) => <List.Icon {...props} icon="archive-arrow-down-outline" />}
                    disabled={busy}
                    onPress={() =>
                      run(
                        assignZone.mutateAsync({ zoneId: z.zoneId, spoolId }),
                        `Placed in ${z.name}`,
                      )
                    }
                  />
                ))}
              </View>
            ))
          ) : (
            <Text style={styles.empty}>No storage locations available.</Text>
          )}
        </ScrollView>
      </Modal>
    </Portal>
  );
}

const styles = StyleSheet.create({
  modal: {
    marginHorizontal: 20,
    borderRadius: 20,
    paddingVertical: 12,
    overflow: 'hidden',
  },
  title: {
    paddingHorizontal: 20,
    paddingBottom: 10,
  },
  scroll: {
    maxHeight: 440,
  },
  loading: {
    paddingVertical: 32,
  },
  empty: {
    padding: 24,
    textAlign: 'center',
    opacity: 0.7,
  },
});
