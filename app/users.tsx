// Users admin — list/search users, create/edit (username, email, password,
// role multiselect) and delete (self-delete blocked). Mirrors the web's users
// admin: Paper cards, role chips (SSO roles tinted differently), super-admin
// badge. Pushed onto the root Stack via app/_layout.tsx (Wire phase).
import React, { useMemo, useState } from 'react';
import { Alert, FlatList, StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import {
  ActivityIndicator,
  Badge,
  Button,
  Card,
  Chip,
  Divider,
  HelperText,
  IconButton,
  Modal,
  Portal,
  Searchbar,
  Text,
  TextInput,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  useCreateUser,
  useDeleteUser,
  useMe,
  useRoles,
  useUpdateUser,
  useUsers,
} from '@/api/hooks';
import type { ApiError } from '@/lib/apiClient';
import type { CreateUserRequest, Role, UpdateUserRequest, User } from '@/types';
import { EmptyState, ErrorState } from '@/components/spools/StateViews';
import { useAppTheme } from '@/theme';
import { usePullRefresh } from '@/lib/usePullRefresh';

export default function UsersAdminScreen() {
  const { data, isLoading, error, refetch } = useUsers();
  const pull = usePullRefresh(refetch);
  const { data: me } = useMe();
  const deleteUser = useDeleteUser();

  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<User | null>(null);
  const [creating, setCreating] = useState(false);

  const users = data ?? [];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.username.toLowerCase().includes(q) || u.email.toLowerCase().includes(q),
    );
  }, [users, search]);

  const confirmDelete = (user: User) => {
    Alert.alert(
      'Delete user',
      `Delete "${user.username}"? This cannot be undone.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () =>
            deleteUser.mutate(user.userId, {
              onError: (e) =>
                Alert.alert('Delete failed', apiErrorMessage(e)),
            }),
        },
      ],
    );
  };

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
      <View style={styles.searchWrap}>
        <Searchbar
          placeholder="Search users"
          value={search}
          onChangeText={setSearch}
          style={styles.searchbar}
        />
        <IconButton
          icon="account-plus"
          mode="contained-tonal"
          onPress={() => setCreating(true)}
          accessibilityLabel="Add user"
        />
      </View>
      <Divider />

      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <View style={styles.loading}>
          <ActivityIndicator />
        </View>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon="account-group-outline"
          title={search ? 'No matching users' : 'No users yet'}
          description={
            search ? 'No users match your search.' : 'Add a user to get started.'
          }
          actionLabel={search ? undefined : 'Add user'}
          onAction={search ? undefined : () => setCreating(true)}
        />
      ) : (
        <FlatList
          data={filtered}
          keyExtractor={(u) => u.userId}
          renderItem={({ item }) => (
            <UserRow
              user={item}
              isSelf={item.userId === me?.userId}
              onEdit={() => setEditing(item)}
              onDelete={() => confirmDelete(item)}
              deleting={deleteUser.isPending && deleteUser.variables === item.userId}
            />
          )}
          contentContainerStyle={styles.listContent}
          onRefresh={pull.onRefresh}
          refreshing={pull.refreshing}
        />
      )}

      <Portal>
        {(creating || editing) && (
          <UserFormModal
            user={editing}
            onDismiss={() => {
              setCreating(false);
              setEditing(null);
            }}
          />
        )}
      </Portal>
    </SafeAreaView>
  );
}

// ---- List row ------------------------------------------------------------

function UserRow({
  user,
  isSelf,
  onEdit,
  onDelete,
  deleting,
}: {
  user: User;
  isSelf: boolean;
  onEdit: () => void;
  onDelete: () => void;
  deleting: boolean;
}) {
  const theme = useAppTheme();
  const roles = user.customRoles ?? [];
  return (
    <Card mode="elevated" style={styles.card}>
      <Card.Content style={styles.cardRow}>
        <View style={[styles.avatar, { backgroundColor: theme.colors.primaryContainer }]}>
          <Text style={{ color: theme.colors.onPrimaryContainer }} variant="titleMedium">
            {initials(user.username)}
          </Text>
        </View>

        <View style={{ flex: 1, gap: 4 }}>
          <View style={styles.titleLine}>
            <Text variant="titleMedium" numberOfLines={1} style={{ flexShrink: 1 }}>
              {user.username}
            </Text>
            {user.isSuperAdmin ? (
              <Badge style={{ backgroundColor: theme.colors.primary }}>Super admin</Badge>
            ) : null}
          </View>
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }} numberOfLines={1}>
            {user.email}
          </Text>
          {roles.length > 0 ? (
            <View style={styles.chipWrap}>
              {roles.map((r) => (
                <RoleChip key={r.id} role={r} />
              ))}
            </View>
          ) : null}
          {user.createdAt ? (
            <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
              Joined {formatDate(user.createdAt)}
            </Text>
          ) : null}
        </View>

        <View>
          <IconButton icon="pencil" size={20} onPress={onEdit} accessibilityLabel="Edit user" />
          <IconButton
            icon="delete"
            size={20}
            iconColor={theme.colors.error}
            disabled={isSelf || deleting}
            loading={deleting}
            onPress={onDelete}
            accessibilityLabel="Delete user"
          />
        </View>
      </Card.Content>
    </Card>
  );
}

function RoleChip({ role }: { role: Role }) {
  const theme = useAppTheme();
  const isSso = role.source === 'sso';
  const bg = isSso ? theme.colors.infoContainer : theme.colors.secondaryContainer;
  const fg = isSso ? theme.colors.onInfoContainer : theme.colors.onSecondaryContainer;
  return (
    <Chip
      compact
      style={[styles.roleChip, { backgroundColor: bg }]}
      textStyle={{ color: fg, fontSize: 12 }}
      icon={isSso ? 'link-variant' : undefined}
    >
      {role.name}
    </Chip>
  );
}

// ---- Create / edit modal -------------------------------------------------

function UserFormModal({ user, onDismiss }: { user: User | null; onDismiss: () => void }) {
  const theme = useAppTheme();
  const isEdit = !!user;

  const { data: roles, isLoading: rolesLoading } = useRoles();
  const createUser = useCreateUser();
  const updateUser = useUpdateUser();

  const [username, setUsername] = useState(user?.username ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [roleIds, setRoleIds] = useState<string[]>(
    user?.customRoles?.map((r) => r.id) ?? [],
  );
  const [submitError, setSubmitError] = useState<string | null>(null);

  const pending = createUser.isPending || updateUser.isPending;

  const trimmedUser = username.trim();
  const trimmedEmail = email.trim();
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail);
  const passwordRequired = !isEdit;
  const passwordEntered = password.length > 0;
  const passwordMismatch = passwordEntered && password !== confirm;

  const usernameError = !trimmedUser ? 'Username is required' : null;
  const emailError = !trimmedEmail
    ? 'Email is required'
    : !emailValid
      ? 'Enter a valid email'
      : null;
  const passwordError =
    passwordRequired && !passwordEntered
      ? 'Password is required'
      : passwordMismatch
        ? 'Passwords do not match'
        : null;

  const canSubmit =
    !usernameError && !emailError && !passwordError && !pending;

  const toggleRole = (id: string) =>
    setRoleIds((prev) =>
      prev.includes(id) ? prev.filter((r) => r !== id) : [...prev, id],
    );

  const onSave = () => {
    if (!canSubmit) return;
    setSubmitError(null);

    if (isEdit && user) {
      const body: UpdateUserRequest = {
        username: trimmedUser,
        email: trimmedEmail,
        roleIds,
      };
      if (passwordEntered) body.password = password;
      updateUser.mutate(
        { userId: user.userId, body },
        {
          onSuccess: onDismiss,
          onError: (e) => setSubmitError(apiErrorMessage(e)),
        },
      );
    } else {
      const body: CreateUserRequest = {
        username: trimmedUser,
        email: trimmedEmail,
        password,
        roleIds,
      };
      createUser.mutate(body, {
        onSuccess: onDismiss,
        onError: (e) => setSubmitError(apiErrorMessage(e)),
      });
    }
  };

  return (
    <Modal
      visible
      onDismiss={pending ? undefined : onDismiss}
      contentContainerStyle={[
        styles.modal,
        { backgroundColor: theme.colors.elevation.level2 },
      ]}
    >
      <ScrollView keyboardShouldPersistTaps="handled">
        <Text variant="titleLarge" style={styles.modalTitle}>
          {isEdit ? 'Edit user' : 'Add user'}
        </Text>

        <TextInput
          label="Username"
          mode="outlined"
          value={username}
          onChangeText={setUsername}
          autoCapitalize="none"
          error={!!usernameError}
          style={styles.input}
        />
        <HelperText type="error" visible={!!usernameError}>
          {usernameError}
        </HelperText>

        <TextInput
          label="Email"
          mode="outlined"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          error={!!emailError}
          style={styles.input}
        />
        <HelperText type="error" visible={!!emailError}>
          {emailError}
        </HelperText>

        <Text variant="labelLarge" style={styles.sectionLabel}>
          Roles
        </Text>
        {rolesLoading ? (
          <ActivityIndicator style={{ marginVertical: 8 }} />
        ) : (roles ?? []).length === 0 ? (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginBottom: 8 }}>
            No roles available.
          </Text>
        ) : (
          <View style={styles.chipWrap}>
            {(roles ?? []).map((r) => {
              const selected = roleIds.includes(r.id);
              return (
                <Chip
                  key={r.id}
                  selected={selected}
                  showSelectedCheck
                  mode={selected ? 'flat' : 'outlined'}
                  onPress={() => toggleRole(r.id)}
                  style={styles.selectChip}
                >
                  {r.name}
                </Chip>
              );
            })}
          </View>
        )}

        <Divider style={{ marginVertical: 16 }} />

        <Text variant="labelLarge" style={styles.sectionLabel}>
          {isEdit ? 'Change password' : 'Password'}
        </Text>
        {isEdit ? (
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant, marginBottom: 8 }}>
            Leave blank to keep the current password.
          </Text>
        ) : null}

        <TextInput
          label={isEdit ? 'New password' : 'Password'}
          mode="outlined"
          value={password}
          onChangeText={setPassword}
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          error={!!passwordError && passwordRequired && !passwordEntered}
          right={
            <TextInput.Icon
              icon={showPassword ? 'eye-off' : 'eye'}
              onPress={() => setShowPassword((s) => !s)}
            />
          }
          style={styles.input}
        />

        {passwordEntered ? (
          <TextInput
            label="Confirm password"
            mode="outlined"
            value={confirm}
            onChangeText={setConfirm}
            secureTextEntry={!showPassword}
            autoCapitalize="none"
            error={passwordMismatch}
            style={[styles.input, { marginTop: 8 }]}
          />
        ) : null}
        <HelperText type="error" visible={!!passwordError}>
          {passwordError}
        </HelperText>

        {submitError ? (
          <HelperText type="error" visible>
            {submitError}
          </HelperText>
        ) : null}

        <View style={styles.modalActions}>
          <Button mode="text" onPress={onDismiss} disabled={pending}>
            Cancel
          </Button>
          <Button mode="contained" onPress={onSave} loading={pending} disabled={!canSubmit}>
            Save
          </Button>
        </View>
      </ScrollView>
    </Modal>
  );
}

// ---- helpers -------------------------------------------------------------

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString();
}

function apiErrorMessage(error: ApiError | Error): string {
  const status = (error as ApiError).status;
  if (status === 403) return "You don't have permission to do this.";
  if (status === 409) return 'A user with that username or email already exists.';
  return error.message || 'Something went wrong.';
}

const styles = StyleSheet.create({
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 12,
    gap: 4,
  },
  searchbar: { flex: 1 },
  listContent: { paddingVertical: 8, flexGrow: 1 },
  card: { marginHorizontal: 16, marginVertical: 6 },
  cardRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  roleChip: { height: 28 },
  selectChip: { marginBottom: 4 },
  modal: {
    marginHorizontal: 20,
    borderRadius: 16,
    padding: 20,
    maxHeight: '88%',
  },
  modalTitle: { marginBottom: 16 },
  input: {},
  sectionLabel: { marginTop: 4, marginBottom: 8 },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 8,
  },
});
