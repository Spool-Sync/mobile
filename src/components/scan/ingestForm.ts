import type { OpenPrintTagData } from '@/lib/nfc';
import type { CreateSpoolRequest, FilamentTypeData } from '@/types';

/**
 * String-backed form state for the new-spool ingest form. We keep everything as
 * strings for controlled TextInputs and parse on submit.
 */
export interface NewSpoolFormState {
  name: string;
  brand: string;
  material: string;
  colorHex: string;
  diameter_mm: string;
  density_g_cm3: string;
  nozzleTempMin: string;
  nozzleTempMax: string;
  bedTempMin: string;
  bedTempMax: string;
  /** Full (loaded) spool weight incl. filament, grams. */
  initialWeight_g: string;
  /** Empty spool / core weight, grams. */
  spoolWeight_g: string;
  /** Already-consumed filament, grams (from OpenPrintTag). */
  consumed_g: string;
  notes: string;
}

const EMPTY: NewSpoolFormState = {
  name: '',
  brand: '',
  material: '',
  colorHex: '',
  diameter_mm: '',
  density_g_cm3: '',
  nozzleTempMin: '',
  nozzleTempMax: '',
  bedTempMin: '',
  bedTempMax: '',
  initialWeight_g: '',
  spoolWeight_g: '',
  consumed_g: '',
  notes: '',
};

function str(v: number | string | null | undefined): string {
  if (v == null) return '';
  return String(v);
}

/** Build initial form state, prefilled from a parsed OpenPrintTag if present. */
export function formFromOpenPrintTag(tag: OpenPrintTagData | null): NewSpoolFormState {
  if (!tag) return { ...EMPTY };
  return {
    ...EMPTY,
    name: tag.materialName ?? '',
    brand: tag.brand ?? '',
    material: tag.materialType ?? tag.materialName ?? '',
    colorHex: tag.colorHex ?? '',
    diameter_mm: str(tag.diameter),
    density_g_cm3: str(tag.density),
    nozzleTempMin: str(tag.nozzleMin),
    nozzleTempMax: str(tag.nozzleMax),
    bedTempMin: str(tag.bedMin),
    bedTempMax: str(tag.bedMax),
    initialWeight_g: str(tag.fullWeight_g),
    spoolWeight_g: str(tag.spoolWeight_g),
    consumed_g: tag.consumed_g ? String(tag.consumed_g) : '',
  };
}

function num(v: string): number | undefined {
  const t = v.trim();
  if (t === '') return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

export interface FormValidation {
  valid: boolean;
  errors: Partial<Record<keyof NewSpoolFormState, string>>;
}

/** Light validation — material + a sane initial weight are the essentials. */
export function validateForm(form: NewSpoolFormState): FormValidation {
  const errors: Partial<Record<keyof NewSpoolFormState, string>> = {};

  if (!form.material.trim() && !form.name.trim()) {
    errors.material = 'Enter a material or name';
  }

  const initial = num(form.initialWeight_g);
  if (initial == null) {
    errors.initialWeight_g = 'Enter the full spool weight in grams';
  } else if (initial <= 0) {
    errors.initialWeight_g = 'Weight must be greater than 0';
  }

  for (const key of ['diameter_mm', 'density_g_cm3', 'spoolWeight_g', 'consumed_g'] as const) {
    if (form[key].trim() !== '' && num(form[key]) == null) {
      errors[key] = 'Must be a number';
    }
  }

  return { valid: Object.keys(errors).length === 0, errors };
}

/**
 * Convert validated form state into a CreateSpoolRequest. Sends an inline
 * filamentTypeData definition plus the spool weights per the API contract.
 * `currentWeight_g` is derived from the full weight minus any consumed amount.
 */
export function toCreateSpoolRequest(form: NewSpoolFormState): CreateSpoolRequest {
  const initial = num(form.initialWeight_g) ?? 0;
  const consumed = num(form.consumed_g) ?? 0;
  const current = Math.max(0, initial - consumed);

  const filamentTypeData: FilamentTypeData = {
    name: form.name.trim() || form.material.trim() || undefined,
    brand: form.brand.trim() || undefined,
    material: form.material.trim() || undefined,
    colorHex: form.colorHex.trim() || undefined,
    diameter_mm: num(form.diameter_mm),
    density_g_cm3: num(form.density_g_cm3),
    nozzleTempMin: num(form.nozzleTempMin),
    nozzleTempMax: num(form.nozzleTempMax),
    bedTempMin: num(form.bedTempMin),
    bedTempMax: num(form.bedTempMax),
  };

  // Strip undefined keys so we only send what we actually have.
  for (const k of Object.keys(filamentTypeData) as (keyof FilamentTypeData)[]) {
    if (filamentTypeData[k] === undefined) delete filamentTypeData[k];
  }

  const req: CreateSpoolRequest = {
    filamentTypeData,
    initialWeight_g: initial,
    currentWeight_g: current,
  };

  const spoolWeight = num(form.spoolWeight_g);
  if (spoolWeight != null) {
    req.coreWeight_g = spoolWeight;
    req.filamentTypeSpoolWeight_g = spoolWeight;
  }
  if (form.notes.trim()) req.notes = form.notes.trim();

  return req;
}
