import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Button, Card, Icon, Text, useTheme } from 'react-native-paper';

import type { ApiError } from '@/lib/apiClient';

/** A pulsing-less skeleton placeholder card used while spool lists load. */
export function SpoolCardSkeleton() {
  const theme = useTheme();
  const block = (w: number | string, h: number) => (
    <View
      style={{
        width: w as number,
        height: h,
        borderRadius: 6,
        backgroundColor: theme.colors.surfaceVariant,
      }}
    />
  );
  return (
    <Card mode="elevated" style={styles.skeletonCard}>
      <Card.Content>
        <View style={styles.skeletonHeader}>
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: theme.colors.surfaceVariant,
            }}
          />
          <View style={{ flex: 1, gap: 6 }}>
            {block('60%', 16)}
            {block('40%', 12)}
          </View>
        </View>
        <View style={{ marginTop: 14, gap: 8 }}>
          {block('100%', 6)}
          {block('30%', 24)}
        </View>
      </Card.Content>
    </Card>
  );
}

/** Renders N skeleton cards. */
export function SpoolListSkeleton({ count = 6 }: { count?: number }) {
  return (
    <View>
      {Array.from({ length: count }).map((_, i) => (
        <SpoolCardSkeleton key={i} />
      ))}
    </View>
  );
}

interface EmptyStateProps {
  icon?: string;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
}

/** Centered empty-state placeholder. */
export function EmptyState({ icon = 'tray', title, description, actionLabel, onAction }: EmptyStateProps) {
  const theme = useTheme();
  return (
    <View style={styles.centered}>
      <Icon source={icon} size={48} color={theme.colors.onSurfaceVariant} />
      <Text variant="titleMedium" style={styles.centerTitle}>
        {title}
      </Text>
      {description ? (
        <Text variant="bodyMedium" style={[styles.centerText, { color: theme.colors.onSurfaceVariant }]}>
          {description}
        </Text>
      ) : null}
      {actionLabel && onAction ? (
        <Button mode="contained-tonal" onPress={onAction} style={styles.centerAction}>
          {actionLabel}
        </Button>
      ) : null}
    </View>
  );
}

interface ErrorStateProps {
  error: ApiError | Error | null | undefined;
  onRetry?: () => void;
}

function errorMessage(error: ApiError | Error | null | undefined): string {
  if (!error) return 'Something went wrong.';
  const status = (error as ApiError).status;
  if (status === 403) return "You don't have permission to view this.";
  if (status === 404) return 'Not found.';
  if (status === 401) return 'Your session expired. Please sign in again.';
  return error.message || 'Something went wrong.';
}

/** Centered error-state placeholder with optional retry. */
export function ErrorState({ error, onRetry }: ErrorStateProps) {
  const theme = useTheme();
  return (
    <View style={styles.centered}>
      <Icon source="alert-circle-outline" size={48} color={theme.colors.error} />
      <Text variant="titleMedium" style={styles.centerTitle}>
        Unable to load
      </Text>
      <Text variant="bodyMedium" style={[styles.centerText, { color: theme.colors.onSurfaceVariant }]}>
        {errorMessage(error)}
      </Text>
      {onRetry ? (
        <Button mode="contained-tonal" onPress={onRetry} style={styles.centerAction}>
          Retry
        </Button>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  skeletonCard: {
    marginHorizontal: 16,
    marginVertical: 6,
  },
  skeletonHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 8,
    minHeight: 240,
  },
  centerTitle: {
    marginTop: 8,
    textAlign: 'center',
  },
  centerText: {
    textAlign: 'center',
  },
  centerAction: {
    marginTop: 12,
  },
});
