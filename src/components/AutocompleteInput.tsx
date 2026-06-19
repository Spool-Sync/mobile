import React, { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Divider, HelperText, Surface, Text, TextInput } from 'react-native-paper';

import { useAppTheme } from '@/theme';

interface AutocompleteInputProps {
  label: string;
  value: string;
  onChangeText: (text: string) => void;
  /** Candidate values to suggest; free text is always allowed (combobox-style). */
  suggestions: string[];
  disabled?: boolean;
  error?: string | null;
  placeholder?: string;
  autoCapitalize?: 'none' | 'words' | 'sentences' | 'characters';
  maxSuggestions?: number;
}

/**
 * Combobox-style input: a normal text field that also surfaces a dropdown of
 * matching existing values (like the web's v-combobox). Picking a suggestion
 * fills the field; typing a new value is always allowed.
 */
export function AutocompleteInput({
  label,
  value,
  onChangeText,
  suggestions,
  disabled,
  error,
  placeholder,
  autoCapitalize = 'words',
  maxSuggestions = 6,
}: AutocompleteInputProps) {
  const theme = useAppTheme();
  const [focused, setFocused] = useState(false);

  const q = value.trim().toLowerCase();
  const matches = focused
    ? suggestions
        .filter((s) => s && s.toLowerCase().includes(q) && s.toLowerCase() !== q)
        .slice(0, maxSuggestions)
    : [];

  return (
    <View style={styles.wrap}>
      <TextInput
        mode="outlined"
        label={label}
        value={value}
        disabled={disabled}
        error={!!error}
        placeholder={placeholder}
        autoCapitalize={autoCapitalize}
        autoCorrect={false}
        right={value ? <TextInput.Icon icon="close" onPress={() => onChangeText('')} /> : undefined}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        // Delay so a suggestion tap registers before the dropdown closes.
        onBlur={() => setTimeout(() => setFocused(false), 150)}
      />

      {matches.length > 0 ? (
        <Surface elevation={3} style={styles.dropdown}>
          {matches.map((s, i) => (
            <View key={s}>
              {i > 0 ? <Divider /> : null}
              <Pressable
                onPress={() => {
                  onChangeText(s);
                  setFocused(false);
                }}
                android_ripple={{ color: theme.colors.surfaceVariant }}
                style={styles.row}
              >
                <Text variant="bodyMedium">{s}</Text>
              </Pressable>
            </View>
          ))}
        </Surface>
      ) : null}

      {error ? (
        <HelperText type="error" visible>
          {error}
        </HelperText>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { zIndex: 1 },
  dropdown: {
    borderRadius: 8,
    marginTop: 2,
    overflow: 'hidden',
  },
  row: {
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
});
