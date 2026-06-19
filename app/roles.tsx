import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Card,
  Chip,
  Dialog,
  Divider,
  HelperText,
  Icon,
  IconButton,
  Portal,
  Snackbar,
  Text,
  TextInput,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  useCreateRole,
  useDeleteRole,
  usePermissions,
  useRoles,
  useUpdateRole,
} from '@/api/hooks';
import type { ApiError } from '@/lib/apiClient';
import type { PermissionOption, Role } from '@/types';
import { EmptyState, ErrorState } from '@/components/spools/StateViews';
import { useAppTheme } from '@/theme';

type FormMode = { kind: 'create' } | { kind: 'edit'; role: Role } | null;

export default function RolesScreen() {
  const { colors } = useAppTheme();

  const roles = useRoles();
  const permissions = usePermissions();
  const createRole = useCreateRole();
  const updateRole = useUpdateRole();
  const deleteRole = useDeleteRole();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [form, setForm] = useState<FormMode>(null);
  const [nameInput, setNameInput] = useState('');
  const [descInput, setDescInput] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<Role | null>(null);
  const [snack, setSnack] = useState<string | null>(null);

  // Permission edit state (for the selected role's editor panel).
  const [editingPerms, setEditingPerms] = useState(false);
  const [draftPerms, setDraftPerms] = useState<string[]>([]);

  const items = roles.data ?? [];
  const selected = useMemo(
    () => items.find((r) => r.id === selectedId) ?? null,
    [items, selectedId],
  );

  const showError = (e: ApiError) => {
    if (e.status === 403) setSnack("You don't have permission to do that.");
    else setSnack(e.message || 'Action failed.');
  };

  const selectRole = (role: Role) => {
    setSelectedId(role.id);
    setEditingPerms(false);
    setDraftPerms(role.permissions);
  };

  const openCreate = () => {
    setForm({ kind: 'create' });
    setNameInput('');
    setDescInput('');
  };

  const openEdit = (role: Role) => {
    setForm({ kind: 'edit', role });
    setNameInput(role.name);
    setDescInput(role.description ?? '');
  };

  const closeForm = () => setForm(null);

  const submitForm = () => {
    const name = nameInput.trim();
    if (!name) {
      setSnack('Name is required.');
      return;
    }
    const description = descInput.trim() || null;
    if (form?.kind === 'create') {
      createRole.mutate(
        { name, description, permissions: [] },
        {
          onSuccess: (created) => {
            setSnack('Role created.');
            closeForm();
            selectRole(created);
          },
          onError: showError,
        },
      );
    } else if (form?.kind === 'edit') {
      updateRole.mutate(
        { roleId: form.role.id, body: { name, description } },
        {
          onSuccess: () => {
            setSnack('Role updated.');
            closeForm();
          },
          onError: showError,
        },
      );
    }
  };

  const togglePerm = (perm: string) => {
    setDraftPerms((prev) =>
      prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm],
    );
  };

  const startEditPerms = () => {
    if (!selected) return;
    setDraftPerms(selected.permissions);
    setEditingPerms(true);
  };

  const cancelEditPerms = () => {
    setEditingPerms(false);
    if (selected) setDraftPerms(selected.permissions);
  };

  const savePerms = () => {
    if (!selected) return;
    updateRole.mutate(
      { roleId: selected.id, body: { permissions: draftPerms } },
      {
        onSuccess: () => {
          setSnack('Permissions saved.');
          setEditingPerms(false);
        },
        onError: showError,
      },
    );
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    deleteRole.mutate(target.id, {
      onSuccess: () => {
        setSnack('Role deleted.');
        setDeleteTarget(null);
        if (selectedId === target.id) setSelectedId(null);
      },
      onError: (e) => {
        showError(e);
        setDeleteTarget(null);
      },
    });
  };

  if (roles.error) {
    return (
      <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
        <ErrorState error={roles.error} onRetry={() => roles.refetch()} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.headerRow}>
          <Text variant="titleLarge">Roles</Text>
          <Button mode="contained-tonal" icon="plus" onPress={openCreate}>
            Add role
          </Button>
        </View>

        {roles.isLoading ? (
          <View style={styles.loading}>
            <ActivityIndicator />
          </View>
        ) : items.length === 0 ? (
          <EmptyState
            icon="shield-account-outline"
            title="No roles defined"
            description="Create a role to grant scoped access."
            actionLabel="Add role"
            onAction={openCreate}
          />
        ) : (
          items.map((role) => (
            <RoleCard
              key={role.id}
              role={role}
              selected={role.id === selectedId}
              onPress={() => selectRole(role)}
              onEdit={() => openEdit(role)}
              onDelete={() => setDeleteTarget(role)}
            />
          ))
        )}

        {selected ? (
          <>
            <Divider style={styles.sectionDivider} />
            <PermissionsEditor
              role={selected}
              groups={permissions.data}
              loading={permissions.isLoading}
              error={permissions.error}
              onRetry={() => permissions.refetch()}
              editing={editingPerms}
              draft={draftPerms}
              saving={updateRole.isPending}
              onStartEdit={startEditPerms}
              onCancel={cancelEditPerms}
              onSave={savePerms}
              onTogglePerm={togglePerm}
            />
          </>
        ) : items.length > 0 ? (
          <Text
            variant="bodyMedium"
            style={[styles.hint, { color: colors.onSurfaceVariant }]}
          >
            Select a role to view its permissions.
          </Text>
        ) : null}
      </ScrollView>

      <Portal>
        {/* Create / edit role metadata */}
        <Dialog visible={form !== null} onDismiss={closeForm}>
          <Dialog.Title>{form?.kind === 'edit' ? 'Edit role' : 'New role'}</Dialog.Title>
          <Dialog.Content>
            <TextInput
              label="Name"
              mode="outlined"
              value={nameInput}
              onChangeText={setNameInput}
              autoFocus
            />
            <TextInput
              label="Description"
              mode="outlined"
              value={descInput}
              onChangeText={setDescInput}
              style={{ marginTop: 12 }}
            />
            <HelperText type="info">A name is required.</HelperText>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={closeForm}>Cancel</Button>
            <Button
              loading={createRole.isPending || updateRole.isPending}
              disabled={!nameInput.trim()}
              onPress={submitForm}
            >
              Save
            </Button>
          </Dialog.Actions>
        </Dialog>

        {/* Delete confirmation */}
        <Dialog visible={deleteTarget !== null} onDismiss={() => setDeleteTarget(null)}>
          <Dialog.Title>Delete role</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              Are you sure you want to delete {deleteTarget?.name}? This cannot be undone.
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setDeleteTarget(null)}>Cancel</Button>
            <Button
              textColor={colors.error}
              loading={deleteRole.isPending}
              onPress={confirmDelete}
            >
              Delete
            </Button>
          </Dialog.Actions>
        </Dialog>

        <Snackbar
          visible={snack !== null}
          onDismiss={() => setSnack(null)}
          duration={3500}
          action={{ label: 'OK', onPress: () => setSnack(null) }}
        >
          {snack ?? ''}
        </Snackbar>
      </Portal>
    </SafeAreaView>
  );
}

function RoleCard({
  role,
  selected,
  onPress,
  onEdit,
  onDelete,
}: {
  role: Role;
  selected: boolean;
  onPress: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { colors } = useAppTheme();
  const userCount = role._count?.users ?? 0;
  return (
    <Card
      mode="elevated"
      onPress={onPress}
      style={[
        styles.card,
        selected ? { backgroundColor: colors.primaryContainer } : null,
      ]}
    >
      <Card.Content style={styles.cardRow}>
        <Icon
          source={role.isSystem ? 'shield-lock-outline' : 'shield-account-outline'}
          size={28}
          color={colors.primary}
        />
        <View style={{ flex: 1 }}>
          <View style={styles.titleRow}>
            <Text variant="titleMedium" numberOfLines={1} style={{ flexShrink: 1 }}>
              {role.name}
            </Text>
            {role.isSystem ? (
              <Chip
                compact
                style={{ backgroundColor: colors.warningContainer }}
                textStyle={{ color: colors.onWarningContainer, lineHeight: undefined }}
              >
                System
              </Chip>
            ) : null}
            {role.source === 'sso' ? (
              <Chip
                compact
                style={{ backgroundColor: colors.infoContainer }}
                textStyle={{ color: colors.onInfoContainer, lineHeight: undefined }}
              >
                SSO
              </Chip>
            ) : null}
          </View>
          <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
            {(role.description || 'No description') +
              ` • ${userCount} user${userCount === 1 ? '' : 's'}`}
          </Text>
        </View>
        <IconButton icon="pencil" size={20} onPress={onEdit} accessibilityLabel="Edit role" />
        {!role.isSystem ? (
          <IconButton
            icon="delete-outline"
            size={20}
            iconColor={colors.error}
            onPress={onDelete}
            accessibilityLabel="Delete role"
          />
        ) : null}
      </Card.Content>
    </Card>
  );
}

function PermissionsEditor({
  role,
  groups,
  loading,
  error,
  onRetry,
  editing,
  draft,
  saving,
  onStartEdit,
  onCancel,
  onSave,
  onTogglePerm,
}: {
  role: Role;
  groups: PermissionOption[] | undefined;
  loading: boolean;
  error: ApiError | null;
  onRetry: () => void;
  editing: boolean;
  draft: string[];
  saving: boolean;
  onStartEdit: () => void;
  onCancel: () => void;
  onSave: () => void;
  onTogglePerm: (perm: string) => void;
}) {
  const { colors } = useAppTheme();
  // In read mode show the role's saved permissions; in edit mode show the draft.
  const active = editing ? draft : role.permissions;

  return (
    <Card mode="elevated" style={styles.card}>
      <Card.Content>
        <View style={styles.editorHeader}>
          <View style={{ flex: 1 }}>
            <Text variant="titleMedium">{role.name}</Text>
            <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
              {role.permissions.length} permission
              {role.permissions.length === 1 ? '' : 's'}
            </Text>
          </View>
          {!editing ? (
            <IconButton
              icon="pencil"
              size={20}
              onPress={onStartEdit}
              accessibilityLabel="Edit permissions"
            />
          ) : null}
        </View>

        {role.source === 'sso' ? (
          <HelperText type="info" style={styles.ssoHint}>
            Auto-created from SSO claim — edit permissions to grant access.
          </HelperText>
        ) : null}

        <Divider style={{ marginVertical: 8 }} />

        {loading ? (
          <ActivityIndicator style={{ marginVertical: 16 }} />
        ) : error ? (
          <ErrorState error={error} onRetry={onRetry} />
        ) : !groups || groups.length === 0 ? (
          <Text variant="bodyMedium" style={{ color: colors.onSurfaceVariant }}>
            No permissions available.
          </Text>
        ) : (
          groups.map((group) => (
            <View key={group.group} style={styles.group}>
              <Text
                variant="labelLarge"
                style={[styles.groupLabel, { color: colors.onSurfaceVariant }]}
              >
                {group.label.toUpperCase()}
              </Text>
              <View style={styles.chipWrap}>
                {group.permissions.map((perm) => {
                  const checked = active.includes(perm);
                  const label = perm.includes(':') ? perm.split(':').slice(1).join(':') : perm;
                  return (
                    <Chip
                      key={perm}
                      compact
                      mode={checked ? 'flat' : 'outlined'}
                      selected={checked}
                      showSelectedCheck={editing}
                      disabled={!editing}
                      onPress={editing ? () => onTogglePerm(perm) : undefined}
                      style={
                        checked
                          ? { backgroundColor: colors.primaryContainer }
                          : undefined
                      }
                      textStyle={{
                        lineHeight: undefined,
                        ...(checked ? { color: colors.onPrimaryContainer } : null),
                      }}
                      selectedColor={checked ? colors.onPrimaryContainer : undefined}
                    >
                      {label}
                    </Chip>
                  );
                })}
              </View>
            </View>
          ))
        )}

        {editing ? (
          <View style={styles.editorActions}>
            <Button mode="text" onPress={onCancel} disabled={saving}>
              Cancel
            </Button>
            <Button mode="contained" onPress={onSave} loading={saving}>
              Save
            </Button>
          </View>
        ) : null}
      </Card.Content>
    </Card>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: 16,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  loading: {
    paddingVertical: 32,
    alignItems: 'center',
  },
  card: {
    marginVertical: 0,
  },
  cardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  sectionDivider: {
    marginTop: 8,
  },
  hint: {
    textAlign: 'center',
    paddingVertical: 16,
  },
  editorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  ssoHint: {
    paddingHorizontal: 0,
  },
  group: {
    marginBottom: 14,
  },
  groupLabel: {
    marginBottom: 6,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  editorActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 8,
  },
});
