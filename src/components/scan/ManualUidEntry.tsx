import React, { useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Button, HelperText, TextInput } from 'react-native-paper';

interface ManualUidEntryProps {
  onSubmit: (uid: string) => void;
  disabled?: boolean;
}

/**
 * Manual UID fallback — lets you exercise the lookup/ingest flow without a
 * physical tag (e.g. in a simulator, or when NFC is unavailable). The UID must
 * be the lowercase colon-separated hex format the backend expects (see
 * src/lib/nfc.ts UID contract). We normalize/validate light-touch here so the
 * canonical formatUid() in lib/nfc remains the single source of truth.
 */
export function ManualUidEntry({ onSubmit, disabled }: ManualUidEntryProps): React.ReactElement {
  const [value, setValue] = useState('');

  const normalized = value.trim().toLowerCase();
  const looksValid = /^([0-9a-f]{2})(:[0-9a-f]{2})+$/.test(normalized);
  const showError = normalized.length > 0 && !looksValid;

  return (
    <View style={styles.container}>
      <TextInput
        mode="outlined"
        label="Enter tag UID manually"
        placeholder="04:a3:2f:8b"
        autoCapitalize="none"
        autoCorrect={false}
        value={value}
        onChangeText={setValue}
        disabled={disabled}
        right={<TextInput.Icon icon="keyboard" />}
      />
      <HelperText type={showError ? 'error' : 'info'} visible>
        {showError
          ? 'Use lowercase colon-separated hex, e.g. 04:a3:2f:8b'
          : 'For testing without a physical tag.'}
      </HelperText>
      <Button
        mode="outlined"
        disabled={disabled || !looksValid}
        onPress={() => onSubmit(normalized)}
      >
        Look up UID
      </Button>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 4 },
});
