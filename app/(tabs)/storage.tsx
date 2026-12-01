import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Card,
  Dialog,
  FAB,
  HelperText,
  Icon,
  Portal,
  SegmentedButtons,
  Snackbar,
  Text,
  TextInput,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useCreateStorageLocation, useStorageLocations } from '@/api/hooks';
import type { ApiError } from '@/lib/apiClient';
import type { StorageLocation } from '@/types';
import { useAppTheme } from '@/theme';
import { EmptyState, ErrorState } from '@/components/spools/StateViews';
import { usePullRefresh } from '@/lib/usePullRefresh';

const TYPE_OPTIONS = [
  { value: 'OPEN_SHELF', label: 'Shelf', icon: 'bookshelf' },
  { value: 'DRYER', label: 'Dryer', icon: 'fan' },
  { value: 'LONG_TERM_STORAGE', label: 'Storage', icon: 'package-variant-closed' },
  { value: 'OTHER', label: 'Other', icon: 'archive-outline' },
];

export default function StorageScreen() {
  const { data, isLoading, error, refetch } = useStorageLocations();
  const pull = usePullRefresh(refetch);
  const items = data ?? [];

  const createLocation = useCreateStorageLocation();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [name, setName] = useState('');
  const [type, setType] = useState('OPEN_SHELF');
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [snack, setSnack] = useState<string | null>(null);

  const openDialog = () => {
    setName('');
    setType('OPEN_SHELF');
    setDescription('');
    setFormError(null);
    setDialogOpen(true);
  };

  const submit = () => {
    if (!name.trim()) {
      setFormError('Enter a name.');
      return;
    }
    createLocation.mutate(
      { name: name.trim(), type, description: description.trim() || null },
      {
        onSuccess: () => {
          setDialogOpen(false);
          setSnack('Storage location created.');
        },
        onError: (e: ApiError) =>
          setFormError(e.status === 403 ? "You don't have permission." : e.message || 'Failed.'),
      },
    );
  };

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right']}>
      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <View style={styles.loading}>
          <ActivityIndicator />
        </View>
      ) : items.length === 0 ? (
        <EmptyState
          icon="archive-outline"
          title="No storage locations"
          description="Add a shelf, dryer, or bin to organize your spools."
        />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(l) => l.storageLocationId}
          renderItem={({ item }) => <StorageLocationCard item={item} />}
          contentContainerStyle={styles.listContent}
          onRefresh={pull.onRefresh}
          refreshing={pull.refreshing}
        />
      )}

      <FAB icon="plus" style={styles.fab} onPress={openDialog} />

      <Portal>
        <Dialog visible={dialogOpen} onDismiss={() => setDialogOpen(false)}>
          <Dialog.Title>New storage location</Dialog.Title>
          <Dialog.Content>
            <TextInput
              mode="outlined"
              label="Name"
              value={name}
              onChangeText={(t) => {
                setName(t);
                if (formError) setFormError(null);
              }}
              autoFocus
            />
            <Text variant="labelMedium" style={styles.typeLabel}>
              Type
            </Text>
            <SegmentedButtons value={type} onValueChange={setType} buttons={TYPE_OPTIONS} />
            <TextInput
              mode="outlined"
              label="Description (optional)"
              value={description}
              onChangeText={setDescription}
              multiline
              style={styles.descInput}
            />
            {formError ? (
              <HelperText type="error" visible>
                {formError}
              </HelperText>
            ) : null}
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setDialogOpen(false)} disabled={createLocation.isPending}>
              Cancel
            </Button>
            <Button onPress={submit} loading={createLocation.isPending} disabled={createLocation.isPending}>
              Create
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      <Snackbar visible={!!snack} onDismiss={() => setSnack(null)} duration={3000}>
        {snack ?? ''}
      </Snackbar>
    </SafeAreaView>
  );
}

function StorageLocationCard({ item }: { item: StorageLocation }) {
  const { colors } = useAppTheme();
  const router = useRouter();
  return (
    <Card
      mode="elevated"
      style={styles.card}
      onPress={() => router.push(`/storage/${item.storageLocationId}`)}
    >
      <Card.Content style={styles.cardRow}>
        <Icon source="archive-outline" size={30} color={colors.primary} />
        <View style={{ flex: 1 }}>
          <Text variant="titleMedium" numberOfLines={1}>
            {item.name || item.storageLocationId}
          </Text>
        </View>
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listContent: { paddingVertical: 8, flexGrow: 1 },
  card: { marginHorizontal: 16, marginVertical: 6 },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  fab: { position: 'absolute', right: 16, bottom: 16 },
  typeLabel: { marginTop: 16, marginBottom: 6 },
  descInput: { marginTop: 12 },
});
