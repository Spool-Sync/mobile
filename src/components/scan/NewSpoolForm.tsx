import React from 'react';
import { View, StyleSheet } from 'react-native';
import { HelperText, TextInput } from 'react-native-paper';

import type { FormValidation, NewSpoolFormState } from './ingestForm';

interface NewSpoolFormProps {
  form: NewSpoolFormState;
  onChange: (next: NewSpoolFormState) => void;
  validation: FormValidation;
  disabled?: boolean;
}

type FieldKey = keyof NewSpoolFormState;

export function NewSpoolForm({
  form,
  onChange,
  validation,
  disabled,
}: NewSpoolFormProps): React.ReactElement {
  const set = (key: FieldKey) => (text: string) => onChange({ ...form, [key]: text });

  const field = (
    key: FieldKey,
    label: string,
    opts?: { numeric?: boolean; placeholder?: string },
  ) => (
    <View>
      <TextInput
        mode="outlined"
        label={label}
        value={form[key]}
        onChangeText={set(key)}
        disabled={disabled}
        placeholder={opts?.placeholder}
        autoCapitalize={opts?.numeric ? 'none' : 'words'}
        keyboardType={opts?.numeric ? 'decimal-pad' : 'default'}
        error={!!validation.errors[key]}
      />
      {validation.errors[key] ? (
        <HelperText type="error" visible>
          {validation.errors[key]}
        </HelperText>
      ) : null}
    </View>
  );

  return (
    <View style={styles.container}>
      {field('name', 'Name')}
      {field('brand', 'Brand')}
      {field('material', 'Material (e.g. PLA, PETG)')}
      {field('colorHex', 'Color hex', { numeric: true, placeholder: '#1a73e8' })}

      <View style={styles.row}>
        <View style={styles.half}>{field('diameter_mm', 'Diameter (mm)', { numeric: true })}</View>
        <View style={styles.half}>{field('density_g_cm3', 'Density (g/cm³)', { numeric: true })}</View>
      </View>

      <View style={styles.row}>
        <View style={styles.half}>{field('initialWeight_g', 'Full weight (g)', { numeric: true })}</View>
        <View style={styles.half}>{field('spoolWeight_g', 'Empty spool (g)', { numeric: true })}</View>
      </View>

      {field('consumed_g', 'Already used (g)', { numeric: true })}

      <View style={styles.row}>
        <View style={styles.half}>{field('nozzleTempMin', 'Nozzle min (°C)', { numeric: true })}</View>
        <View style={styles.half}>{field('nozzleTempMax', 'Nozzle max (°C)', { numeric: true })}</View>
      </View>

      <View style={styles.row}>
        <View style={styles.half}>{field('bedTempMin', 'Bed min (°C)', { numeric: true })}</View>
        <View style={styles.half}>{field('bedTempMax', 'Bed max (°C)', { numeric: true })}</View>
      </View>

      {field('notes', 'Notes')}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 4 },
  row: { flexDirection: 'row', gap: 12 },
  half: { flex: 1 },
});
