import React, { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { ActivityIndicator, List, RadioButton, Text, TextInput } from 'react-native-paper';

import { useSpools } from '@/api/hooks';
import type { Spool } from '@/types';

interface ExistingSpoolPickerProps {
  selectedId?: string;
  onSelect: (spool: Spool) => void;
}

/** Search + pick an existing spool to link the scanned tag to. */
export function ExistingSpoolPicker({
  selectedId,
  onSelect,
}: ExistingSpoolPickerProps): React.ReactElement {
  const [search, setSearch] = useState('');
  const { data, isLoading, error } = useSpools({
    search: search.trim() || undefined,
    includeSpent: false,
    pageSize: 25,
  });

  return (
    <View style={styles.container}>
      <TextInput
        mode="outlined"
        label="Search spools"
        value={search}
        autoCapitalize="none"
        onChangeText={setSearch}
        right={<TextInput.Icon icon="magnify" />}
      />

      {isLoading ? <ActivityIndicator style={styles.loader} /> : null}
      {error ? (
        <Text variant="bodySmall">Could not load spools: {error.message}</Text>
      ) : null}

      {data && data.items.length === 0 && !isLoading ? (
        <Text variant="bodySmall" style={styles.empty}>
          No matching spools.
        </Text>
      ) : null}

      {data?.items.map((spool) => {
        const ft = spool.filamentType;
        const title = ft?.name ?? `Spool ${spool.spoolId.slice(0, 8)}`;
        const desc = [ft?.brand, ft?.material, `${spool.currentWeight_g} g`]
          .filter(Boolean)
          .join(' · ');
        return (
          <List.Item
            key={spool.spoolId}
            title={title}
            description={desc}
            onPress={() => onSelect(spool)}
            left={() => (
              <RadioButton
                value={spool.spoolId}
                status={selectedId === spool.spoolId ? 'checked' : 'unchecked'}
                onPress={() => onSelect(spool)}
              />
            )}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 8 },
  loader: { marginVertical: 12 },
  empty: { marginTop: 8 },
});
