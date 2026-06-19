import React, { useEffect, useMemo, useState } from 'react';
import { Dimensions, FlatList, Keyboard, Platform, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Divider,
  Icon,
  IconButton,
  Modal,
  Portal,
  Searchbar,
  Text,
  TextInput,
  TouchableRipple,
} from 'react-native-paper';

import {
  useFilamentBrands,
  useFilamentVariants,
  useMaterialTypes,
  useMaterials,
  usePreferences,
  useUpdatePreferences,
} from '@/api/hooks';
import type { FilamentType, FilamentTypeData } from '@/types';
import { ColorSwatch } from '@/components/spools/ColorSwatch';
import { useAppTheme } from '@/theme';

/**
 * Track how far the keyboard intrudes from the bottom of the window, so the
 * bottom sheet can sit flush on top of it. Uses the keyboard's reported top edge
 * (screenY) rather than its height, which is more accurate with third-party
 * keyboards (e.g. Gboard) that report extra height.
 */
function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillChangeFrame' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const onShow = (e: { endCoordinates?: { screenY?: number; height?: number } }) => {
      const screenY = e.endCoordinates?.screenY;
      const winH = Dimensions.get('window').height;
      const fromTopEdge = screenY != null ? Math.max(0, winH - screenY) : 0;
      setInset(fromTopEdge || e.endCoordinates?.height || 0);
    };
    const show = Keyboard.addListener(showEvt, onShow);
    const hide = Keyboard.addListener(hideEvt, () => setInset(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return inset;
}

/** Result of the cascading picker — either a matched type or a new custom one. */
export interface FilamentSelection {
  filamentTypeId?: string;
  variant?: FilamentTypeData;
}

interface FilamentPickerProps {
  value: FilamentSelection | null;
  onChange: (sel: FilamentSelection | null) => void;
  disabled?: boolean;
}

/** A select field that opens a searchable bottom-sheet list of options. */
function PickerField({
  label,
  value,
  options,
  onSelect,
  disabled,
  loading,
  favorites,
  onToggleFavorite,
  allowCustom = true,
}: {
  label: string;
  value: string;
  options: string[];
  onSelect: (v: string) => void;
  disabled?: boolean;
  loading?: boolean;
  favorites?: Set<string>;
  onToggleFavorite?: (v: string) => void;
  allowCustom?: boolean;
}) {
  const theme = useAppTheme();
  const kb = useKeyboardInset();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');

  const sorted = useMemo(() => {
    if (!favorites || favorites.size === 0) return options;
    const fav = options.filter((o) => favorites.has(o));
    const rest = options.filter((o) => !favorites.has(o));
    return [...fav, ...rest];
  }, [options, favorites]);

  const trimmed = q.trim();
  const filtered = q ? sorted.filter((o) => o.toLowerCase().includes(q.toLowerCase())) : sorted;
  const showCustom =
    allowCustom &&
    trimmed.length > 0 &&
    !options.some((o) => o.toLowerCase() === trimmed.toLowerCase());

  const choose = (v: string) => {
    onSelect(v);
    setOpen(false);
    setQ('');
    Keyboard.dismiss();
  };

  return (
    <>
      <TouchableRipple disabled={disabled} onPress={() => setOpen(true)} style={{ opacity: disabled ? 0.5 : 1 }}>
        <View pointerEvents="none">
          <TextInput
            mode="outlined"
            label={label}
            value={value}
            editable={false}
            right={loading ? <TextInput.Icon icon="loading" /> : <TextInput.Icon icon="menu-down" />}
          />
        </View>
      </TouchableRipple>

      <Portal>
        <Modal
          visible={open}
          onDismiss={() => setOpen(false)}
          style={styles.sheetWrap}
          contentContainerStyle={[
            styles.sheet,
            { backgroundColor: theme.colors.elevation.level2, marginBottom: kb },
          ]}
        >
          <View style={styles.grabber} />
          <Text variant="titleMedium" style={styles.sheetTitle}>
            {label}
          </Text>
          <Searchbar
            placeholder={`Search ${label.toLowerCase()}`}
            value={q}
            onChangeText={setQ}
            style={styles.search}
            autoFocus
          />
          {loading ? (
            <ActivityIndicator style={{ paddingVertical: 24 }} />
          ) : (
            <FlatList
              data={filtered}
              keyExtractor={(o) => o}
              style={styles.list}
              keyboardShouldPersistTaps="handled"
              ItemSeparatorComponent={Divider}
              ListHeaderComponent={
                showCustom ? (
                  <TouchableRipple onPress={() => choose(trimmed)}>
                    <View style={styles.row}>
                      <Icon source="plus" size={20} color={theme.colors.primary} />
                      <Text variant="bodyLarge" style={{ color: theme.colors.primary, marginLeft: 12 }}>
                        Use “{trimmed}”
                      </Text>
                    </View>
                  </TouchableRipple>
                ) : null
              }
              renderItem={({ item }) => (
                <TouchableRipple onPress={() => choose(item)}>
                  <View style={styles.row}>
                    <Text variant="bodyLarge" style={{ flex: 1 }}>
                      {item}
                    </Text>
                    {item === value ? <Icon source="check" size={20} color={theme.colors.primary} /> : null}
                    {favorites && onToggleFavorite ? (
                      <IconButton
                        icon={favorites.has(item) ? 'star' : 'star-outline'}
                        iconColor={favorites.has(item) ? theme.colors.warning : undefined}
                        size={20}
                        onPress={() => onToggleFavorite(item)}
                      />
                    ) : null}
                  </View>
                </TouchableRipple>
              )}
              ListEmptyComponent={showCustom ? null : <Text style={styles.empty}>No options.</Text>}
            />
          )}
        </Modal>
      </Portal>
    </>
  );
}

interface ColorRow {
  key: string;
  label: string;
  colorHex: string | null;
  variant: FilamentType | { color: string | null; colorHex: string | null };
}

/** Color select: a dropdown showing a swatch + name per option. */
function ColorPickerField({
  variants,
  loading,
  selectedKey,
  selectedLabel,
  selectedHex,
  onPick,
  onAddCustom,
  disabled,
}: {
  variants: FilamentType[];
  loading?: boolean;
  selectedKey: string | null;
  selectedLabel: string;
  selectedHex: string | null;
  onPick: (row: ColorRow) => void;
  onAddCustom: (hex: string, name: string) => void;
  disabled?: boolean;
}) {
  const theme = useAppTheme();
  const kb = useKeyboardInset();
  const [open, setOpen] = useState(false);
  const [addMode, setAddMode] = useState(false);
  const [hex, setHex] = useState('#888888');
  const [name, setName] = useState('');

  const rows: ColorRow[] = useMemo(() => {
    const base: ColorRow[] = [
      { key: '|', label: 'No color / Unknown', colorHex: null, variant: { color: null, colorHex: null } },
    ];
    for (const v of variants) {
      base.push({
        key: `${v.colorHex ?? ''}|${v.color ?? ''}`,
        label: v.color || v.colorHex || 'Unknown',
        colorHex: v.colorHex ?? null,
        variant: v,
      });
    }
    return base;
  }, [variants]);

  const close = () => {
    setOpen(false);
    setAddMode(false);
  };

  return (
    <>
      <TouchableRipple disabled={disabled} onPress={() => setOpen(true)}>
        <View pointerEvents="none">
          <TextInput
            mode="outlined"
            label="Color"
            value={selectedKey ? selectedLabel : ''}
            placeholder="Select a color"
            editable={false}
            left={
              selectedKey ? (
                <TextInput.Icon icon={() => <ColorSwatch colorHex={selectedHex} size={22} />} />
              ) : undefined
            }
            right={<TextInput.Icon icon="menu-down" />}
          />
        </View>
      </TouchableRipple>

      <Portal>
        <Modal
          visible={open}
          onDismiss={close}
          style={styles.sheetWrap}
          contentContainerStyle={[
            styles.sheet,
            { backgroundColor: theme.colors.elevation.level2, marginBottom: kb },
          ]}
        >
          <View style={styles.grabber} />
          <Text variant="titleMedium" style={styles.sheetTitle}>
            Color
          </Text>
          {loading ? (
            <ActivityIndicator style={{ paddingVertical: 24 }} />
          ) : (
            <FlatList
              data={rows}
              keyExtractor={(r) => r.key}
              style={styles.list}
              keyboardShouldPersistTaps="handled"
              ItemSeparatorComponent={Divider}
              renderItem={({ item }) => (
                <TouchableRipple
                  onPress={() => {
                    onPick(item);
                    close();
                  }}
                >
                  <View style={styles.colorRow}>
                    <ColorSwatch colorHex={item.colorHex} size={28} />
                    <Text variant="bodyLarge" style={{ flex: 1 }}>
                      {item.label}
                    </Text>
                    {item.key === selectedKey ? (
                      <Icon source="check" size={20} color={theme.colors.primary} />
                    ) : null}
                  </View>
                </TouchableRipple>
              )}
              ListFooterComponent={
                <View>
                  <Divider />
                  {addMode ? (
                    <View style={styles.addRow}>
                      <TextInput
                        mode="outlined"
                        label="Hex"
                        value={hex}
                        onChangeText={setHex}
                        autoCapitalize="none"
                        style={styles.hexInput}
                      />
                      <TextInput
                        mode="outlined"
                        label="Name (optional)"
                        value={name}
                        onChangeText={setName}
                        style={{ flex: 1 }}
                      />
                      <Button
                        onPress={() => {
                          onAddCustom(hex, name);
                          close();
                        }}
                      >
                        Add
                      </Button>
                    </View>
                  ) : (
                    <TouchableRipple onPress={() => setAddMode(true)}>
                      <View style={styles.colorRow}>
                        <Icon source="plus" size={24} color={theme.colors.primary} />
                        <Text variant="bodyLarge" style={{ color: theme.colors.primary }}>
                          Add custom color
                        </Text>
                      </View>
                    </TouchableRipple>
                  )}
                </View>
              }
            />
          )}
        </Modal>
      </Portal>
    </>
  );
}

/** Cascading filament picker: Manufacturer → Material Type → Material → Color. */
export function FilamentPicker({ value, onChange, disabled }: FilamentPickerProps) {
  const [brand, setBrand] = useState('');
  const [materialType, setMaterialType] = useState('');
  const [material, setMaterial] = useState(''); // product name

  const brands = useFilamentBrands();
  const materialTypes = useMaterialTypes(brand || undefined);
  const materials = useMaterials(brand || undefined, materialType || undefined);
  const variants = useFilamentVariants(brand || undefined, materialType || undefined, material || undefined);

  const prefs = usePreferences();
  const updatePrefs = useUpdatePreferences();
  const favorites = useMemo(
    () => new Set<string>((prefs.data?.favoriteBrands as string[]) ?? []),
    [prefs.data],
  );
  const toggleFavorite = (b: string) => {
    const next = new Set(favorites);
    if (next.has(b)) next.delete(b);
    else next.add(b);
    updatePrefs.mutate({ ...(prefs.data ?? {}), favoriteBrands: [...next] } as never);
  };

  const [colorKey, setColorKey] = useState<string | null>(null);
  const [colorLabel, setColorLabel] = useState('');
  const [colorHex, setColorHex] = useState<string | null>(null);

  const resetColor = () => {
    setColorKey(null);
    setColorLabel('');
    setColorHex(null);
    onChange(null);
  };

  const pickRow = (row: ColorRow) => {
    setColorKey(row.key);
    setColorLabel(row.label);
    setColorHex(row.colorHex);
    const v = row.variant;
    if ('filamentTypeId' in v && v.filamentTypeId) {
      onChange({ filamentTypeId: v.filamentTypeId });
    } else {
      onChange({
        variant: {
          brand,
          material: materialType,
          name: material,
          color: v.color ?? null,
          colorHex: v.colorHex ?? null,
          custom: true,
        },
      });
    }
  };

  const addCustom = (hex: string, name: string) => {
    pickRow({
      key: `${hex}|${name}`,
      label: name || hex,
      colorHex: hex,
      variant: { color: name || null, colorHex: hex },
    });
  };

  return (
    <View style={styles.container}>
      <PickerField
        label="Manufacturer"
        value={brand}
        options={brands.data ?? []}
        loading={brands.isLoading}
        disabled={disabled}
        favorites={favorites}
        onToggleFavorite={toggleFavorite}
        onSelect={(b) => {
          setBrand(b);
          setMaterialType('');
          setMaterial('');
          resetColor();
        }}
      />
      <PickerField
        label="Material Type"
        value={materialType}
        options={materialTypes.data ?? []}
        loading={materialTypes.isFetching}
        disabled={disabled || !brand}
        onSelect={(m) => {
          setMaterialType(m);
          setMaterial('');
          resetColor();
        }}
      />
      <PickerField
        label="Material"
        value={material}
        options={materials.data ?? []}
        loading={materials.isFetching}
        disabled={disabled || !materialType}
        onSelect={(m) => {
          setMaterial(m);
          resetColor();
        }}
      />

      {material ? (
        <ColorPickerField
          variants={variants.data ?? []}
          loading={variants.isFetching}
          selectedKey={colorKey}
          selectedLabel={colorLabel}
          selectedHex={colorHex}
          onPick={pickRow}
          onAddCustom={addCustom}
          disabled={disabled}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 10 },
  sheetWrap: { justifyContent: 'flex-end', margin: 0 },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 8,
    maxHeight: '80%',
  },
  grabber: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(127,127,127,0.4)',
    marginBottom: 8,
  },
  sheetTitle: { paddingHorizontal: 20, paddingBottom: 8 },
  search: { marginHorizontal: 16, marginBottom: 8 },
  list: { maxHeight: 420 },
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: 20, paddingRight: 4, minHeight: 52 },
  colorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 20,
    minHeight: 56,
  },
  empty: { padding: 24, textAlign: 'center', opacity: 0.7 },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 16 },
  hexInput: { width: 110 },
});
