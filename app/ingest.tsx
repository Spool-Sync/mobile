// SpoolSync — ingest screen for an unknown NFC tag.
//
// Reached from the scan screen on a 404 (tag not linked). Two paths:
//   1. CREATE a new spool from the (optionally OpenPrintTag-prefilled) form,
//      then link the scanned tag to it via useLinkNfc.
//   2. LINK the scanned tag to an EXISTING spool (search + pick).
//
// On success we route to the spool detail. Handles validation, loading, and
// error states including 409 (tag already linked) and 403 (no permission).

import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  Banner,
  Button,
  Card,
  HelperText,
  SegmentedButtons,
  Text,
  useTheme,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useCreateSpool, useLinkNfc } from '@/api/hooks';
import type { OpenPrintTagData } from '@/lib/nfc';
import type { ApiError } from '@/lib/apiClient';
import type { Spool } from '@/types';
import { NewSpoolForm } from '@/components/scan/NewSpoolForm';
import { ExistingSpoolPicker } from '@/components/scan/ExistingSpoolPicker';
import {
  formFromOpenPrintTag,
  toCreateSpoolRequest,
  validateForm,
  type NewSpoolFormState,
} from '@/components/scan/ingestForm';

type Mode = 'create' | 'existing';

/** Safely parse the prefill param (JSON of OpenPrintTagData | null). */
function parsePrefill(raw: string | undefined): OpenPrintTagData | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as OpenPrintTagData | null;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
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
  const prefill = useMemo(() => parsePrefill(params.prefill), [params.prefill]);

  const [mode, setMode] = useState<Mode>('create');
  const [form, setForm] = useState<NewSpoolFormState>(() => formFromOpenPrintTag(prefill));
  const [selectedSpool, setSelectedSpool] = useState<Spool | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showValidation, setShowValidation] = useState(false);
  // H1: once the spool is created we keep its id so a failed link does NOT
  // re-create a second spool — the action becomes "retry link / open spool".
  const [createdSpoolId, setCreatedSpoolId] = useState<string | null>(null);

  const createSpool = useCreateSpool();
  const linkNfc = useLinkNfc();

  const validation = validateForm(form);
  const busy = createSpool.isPending || linkNfc.isPending;

  const goToSpool = (spoolId: string) => {
    // Replace so back doesn't return to the ingest form.
    router.replace(`/spool/${spoolId}`);
  };

  const handleCreate = async () => {
    setSubmitError(null);
    if (!validation.valid) {
      setShowValidation(true);
      return;
    }
    // If we already created the spool on a previous attempt, never create a
    // second one — only (re)try the link, then open the existing spool.
    let spoolId = createdSpoolId;
    try {
      if (!spoolId) {
        const created = await createSpool.mutateAsync(toCreateSpoolRequest(form));
        spoolId = created.spoolId;
        setCreatedSpoolId(spoolId);
      }
      if (nfcTagId) {
        // Link the scanned tag to the (freshly or previously) created spool.
        await linkNfc.mutateAsync({ spoolId, body: { nfcTagId } });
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
      await linkNfc.mutateAsync({ spoolId: selectedSpool.spoolId, body: { nfcTagId } });
      goToSpool(selectedSpool.spoolId);
    } catch (err) {
      setSubmitError(linkErrorMessage(err as ApiError));
    }
  };

  return (
    // Top inset comes from the navigation header, so exclude the 'top' edge here.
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
            {prefill ? (
              <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
                Prefilled from OpenPrintTag data.
              </Text>
            ) : null}
          </Card.Content>
        </Card>

        <SegmentedButtons
          value={mode}
          onValueChange={(v) => {
            // Lock the mode once a spool has been created so the user can't
            // switch away and accidentally orphan it.
            if (createdSpoolId) return;
            setMode(v as Mode);
            setSubmitError(null);
          }}
          buttons={[
            { value: 'create', label: 'New spool', icon: 'plus', disabled: !!createdSpoolId },
            {
              value: 'existing',
              label: 'Existing spool',
              icon: 'link-variant',
              disabled: !!createdSpoolId,
            },
          ]}
          style={styles.segment}
        />

        {!nfcTagId && mode === 'existing' ? (
          <Banner visible icon="alert" actions={[]}>
            No scanned tag is present, so there is nothing to link. Use "New spool" to
            create one, or go back and scan a tag.
          </Banner>
        ) : null}

        {mode === 'create' ? (
          <NewSpoolForm
            form={form}
            onChange={setForm}
            validation={showValidation ? validation : { valid: true, errors: {} }}
            disabled={busy || !!createdSpoolId}
          />
        ) : (
          <ExistingSpoolPicker
            selectedId={selectedSpool?.spoolId}
            onSelect={setSelectedSpool}
          />
        )}

        {createdSpoolId && mode === 'create' ? (
          <HelperText type="info" visible style={styles.error}>
            Spool created. The tag link failed — retry the link, or open the spool
            and link the tag later.
          </HelperText>
        ) : null}

        {submitError ? (
          <HelperText type="error" visible style={styles.error}>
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
            <Button mode="contained" onPress={handleCreate} loading={busy} disabled={busy}>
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
  segment: {},
  error: {},
  actions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 8,
    marginTop: 8,
  },
});
