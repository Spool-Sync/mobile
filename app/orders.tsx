import React, { useMemo, useState } from 'react';
import { FlatList, Linking, ScrollView, StyleSheet, View } from 'react-native';
import {
  Button,
  Card,
  Chip,
  Dialog,
  Divider,
  HelperText,
  IconButton,
  Menu,
  Modal,
  Portal,
  SegmentedButtons,
  Snackbar,
  Text,
  TextInput,
} from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  useCreateOrder,
  useDeleteOrder,
  useFilamentTypes,
  useOrders,
  useTriggerReorder,
  useUpdateOrder,
} from '@/api/hooks';
import type {
  CreateOrderRequest,
  FilamentType,
  Order,
  OrderStatus,
  UpdateOrderRequest,
} from '@/types';
import { useAppTheme } from '@/theme';
import { OrderStatusChip } from '@/components/spools/OrderStatusChip';
import { EmptyState, ErrorState, SpoolListSkeleton } from '@/components/spools/StateViews';
import { formatDate, safeColorHex } from '@/components/spools/spoolHelpers';
import { usePullRefresh } from '@/lib/usePullRefresh';

// Order procurement statuses, matching the backend contract.
const ORDER_STATUS_OPTIONS: OrderStatus[] = [
  'ORDERED',
  'DELIVERED',
  'REORDER_NEEDED',
  'IN_STOCK',
];

const STATUS_SHORT_LABEL: Record<string, string> = {
  ORDERED: 'Ordered',
  DELIVERED: 'Delivered',
  REORDER_NEEDED: 'Reorder',
  IN_STOCK: 'In stock',
};

function statusLabel(s: OrderStatus | undefined | null): string {
  if (!s) return 'Unknown';
  return STATUS_SHORT_LABEL[s] ?? String(s).replace(/_/g, ' ');
}

function filamentLabel(ft: FilamentType | undefined): string {
  if (!ft) return 'Unknown filament';
  return [ft.brand, ft.name].filter(Boolean).join(' ') || ft.material || 'Filament';
}

// ---------------------------------------------------------------------------
// Screen
// ---------------------------------------------------------------------------

export default function OrdersScreen() {
  const { colors } = useAppTheme();

  const [statusFilter, setStatusFilter] = useState<OrderStatus | undefined>();
  const { data, isLoading, error, refetch } = useOrders(statusFilter);
  const pull = usePullRefresh(refetch);

  const [formVisible, setFormVisible] = useState(false);
  const [editing, setEditing] = useState<Order | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Order | null>(null);
  const [snack, setSnack] = useState<string | null>(null);

  const triggerReorder = useTriggerReorder();
  const deleteOrder = useDeleteOrder();

  const orders = useMemo(() => {
    const list = data ?? [];
    // Newest first by order date.
    return [...list].sort(
      (a, b) => new Date(b.orderDate).getTime() - new Date(a.orderDate).getTime(),
    );
  }, [data]);

  const openCreate = () => {
    setEditing(null);
    setFormVisible(true);
  };

  const openEdit = (order: Order) => {
    setEditing(order);
    setFormVisible(true);
  };

  const confirmDelete = () => {
    if (!pendingDelete) return;
    const label = filamentLabel(pendingDelete.filamentType);
    deleteOrder.mutate(pendingDelete.orderId, {
      onSuccess: () => setSnack(`Deleted order for ${label}`),
      onError: (e) => setSnack(e.message || 'Failed to delete order'),
    });
    setPendingDelete(null);
  };

  const onTriggerReorder = () => {
    triggerReorder.mutate(undefined, {
      onSuccess: (res) =>
        setSnack(
          res.processed > 0
            ? `Created ${res.orders.length} order${res.orders.length === 1 ? '' : 's'} for ${res.processed} item${res.processed === 1 ? '' : 's'}`
            : 'Nothing needs reordering',
        ),
      onError: (e) => setSnack(e.message || 'Failed to trigger reorder'),
    });
  };

  const filterChips: { label: string; value: OrderStatus | undefined }[] = [
    { label: 'All', value: undefined },
    ...ORDER_STATUS_OPTIONS.map((s) => ({ label: statusLabel(s), value: s })),
  ];

  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right', 'bottom']}>
      <View style={styles.toolbar}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {filterChips.map((c) => (
            <Chip
              key={c.label}
              compact
              selected={statusFilter === c.value}
              showSelectedOverlay
              onPress={() => setStatusFilter(c.value)}
              style={styles.filterChip}
            >
              {c.label}
            </Chip>
          ))}
        </ScrollView>
        <IconButton
          icon="cart-arrow-down"
          mode="contained-tonal"
          accessibilityLabel="Trigger reorder for low stock"
          disabled={triggerReorder.isPending}
          onPress={onTriggerReorder}
        />
        <IconButton
          icon="plus"
          mode="contained"
          accessibilityLabel="New order"
          onPress={openCreate}
        />
      </View>

      <Divider />

      {error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : isLoading ? (
        <SpoolListSkeleton />
      ) : orders.length === 0 ? (
        <EmptyState
          icon="package-variant-closed"
          title="No orders yet"
          description={
            statusFilter
              ? 'No orders match this filter.'
              : 'Add an order to track incoming filament.'
          }
          actionLabel="New order"
          onAction={openCreate}
        />
      ) : (
        <FlatList
          data={orders}
          keyExtractor={(o) => o.orderId}
          renderItem={({ item }) => (
            <OrderCard
              order={item}
              onEdit={() => openEdit(item)}
              onDelete={() => setPendingDelete(item)}
            />
          )}
          contentContainerStyle={styles.listContent}
          onRefresh={pull.onRefresh}
          refreshing={pull.refreshing}
        />
      )}

      <OrderFormModal
        visible={formVisible}
        order={editing}
        onDismiss={() => setFormVisible(false)}
        onSaved={(msg) => {
          setFormVisible(false);
          setSnack(msg);
        }}
      />

      <Portal>
        <Dialog visible={!!pendingDelete} onDismiss={() => setPendingDelete(null)}>
          <Dialog.Title>Delete order</Dialog.Title>
          <Dialog.Content>
            <Text variant="bodyMedium">
              Delete order for {filamentLabel(pendingDelete?.filamentType)}? This cannot be undone.
            </Text>
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setPendingDelete(null)}>Cancel</Button>
            <Button textColor={colors.error} onPress={confirmDelete}>
              Delete
            </Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>

      <Snackbar
        visible={!!snack}
        onDismiss={() => setSnack(null)}
        duration={4000}
        action={{ label: 'Dismiss', onPress: () => setSnack(null) }}
      >
        {snack ?? ''}
      </Snackbar>
    </SafeAreaView>
  );
}

// ---------------------------------------------------------------------------
// Order card
// ---------------------------------------------------------------------------

function OrderCard({
  order,
  onEdit,
  onDelete,
}: {
  order: Order;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { colors } = useAppTheme();
  const ft = order.filamentType;
  const swatch = safeColorHex(ft?.colorHex);

  return (
    <Card mode="elevated" style={styles.card}>
      <Card.Content style={styles.cardContent}>
        <View style={styles.cardHeader}>
          <View
            style={[
              styles.swatch,
              { backgroundColor: swatch, borderColor: colors.outlineVariant },
            ]}
          />
          <View style={{ flex: 1 }}>
            <Text variant="titleMedium" numberOfLines={1} style={styles.cardTitle}>
              {filamentLabel(ft)}
            </Text>
            <Text variant="bodySmall" style={{ color: colors.onSurfaceVariant }}>
              {order.quantity} {order.unit || 'spools'}
              {ft?.material ? ` · ${ft.material}` : ''}
            </Text>
          </View>
          <OrderStatusChip status={order.status} compact />
        </View>

        <View style={styles.metaRow}>
          <Meta icon="calendar" label="Ordered" value={formatDate(order.orderDate)} />
          {order.estimatedDeliveryDate ? (
            <Meta
              icon="truck-delivery-outline"
              label="ETA"
              value={formatDate(order.estimatedDeliveryDate)}
            />
          ) : null}
          {order.retailer ? (
            <Meta icon="storefront-outline" label="Retailer" value={order.retailer} />
          ) : null}
        </View>

        {order.notes ? (
          <Text
            variant="bodySmall"
            numberOfLines={2}
            style={{ color: colors.onSurfaceVariant, marginTop: 6 }}
          >
            {order.notes}
          </Text>
        ) : null}
      </Card.Content>

      <Card.Actions>
        {order.orderUrl ? (
          <Button
            compact
            icon="open-in-new"
            onPress={() => Linking.openURL(order.orderUrl as string)}
          >
            Open
          </Button>
        ) : null}
        <Button compact icon="pencil" onPress={onEdit}>
          Edit
        </Button>
        <Button compact icon="delete" textColor={colors.error} onPress={onDelete}>
          Delete
        </Button>
      </Card.Actions>
    </Card>
  );
}

function Meta({ icon, label, value }: { icon: string; label: string; value: string }) {
  return (
    <Chip compact icon={icon} style={styles.metaChip} textStyle={styles.metaChipText}>
      {label}: {value}
    </Chip>
  );
}

// ---------------------------------------------------------------------------
// Create / edit form
// ---------------------------------------------------------------------------

interface OrderFormModalProps {
  visible: boolean;
  order: Order | null;
  onDismiss: () => void;
  onSaved: (message: string) => void;
}

function OrderFormModal({ visible, order, onDismiss, onSaved }: OrderFormModalProps) {
  const { colors } = useAppTheme();
  const isEdit = !!order;

  const filamentTypes = useFilamentTypes();
  const createOrder = useCreateOrder();
  const updateOrder = useUpdateOrder();

  const [filamentTypeId, setFilamentTypeId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unit, setUnit] = useState('spools');
  const [status, setStatus] = useState<OrderStatus>('ORDERED');
  const [retailer, setRetailer] = useState('');
  const [orderUrl, setOrderUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [showErrors, setShowErrors] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Reset the form whenever the modal opens (for create or a specific order).
  React.useEffect(() => {
    if (!visible) return;
    setShowErrors(false);
    setSubmitError(null);
    setFilamentTypeId(order?.filamentTypeId ?? '');
    setQuantity(order ? String(order.quantity) : '1');
    setUnit(order?.unit ?? 'spools');
    setStatus(order?.status ?? 'ORDERED');
    setRetailer(order?.retailer ?? '');
    setOrderUrl(order?.orderUrl ?? '');
    setNotes(order?.notes ?? '');
  }, [visible, order]);

  const types = filamentTypes.data ?? [];
  const selectedType = types.find((t) => t.filamentTypeId === filamentTypeId);
  const quantityNum = Number(quantity);
  const quantityValid = quantity.trim() !== '' && !Number.isNaN(quantityNum) && quantityNum > 0;
  const filamentValid = filamentTypeId.trim() !== '';
  const canSave = filamentValid && quantityValid;

  const pending = createOrder.isPending || updateOrder.isPending;

  const submit = () => {
    setShowErrors(true);
    setSubmitError(null);
    if (!canSave) return;

    const base = {
      quantity: quantityNum,
      unit: unit.trim() || 'spools',
      status,
      retailer: retailer.trim() || null,
      orderUrl: orderUrl.trim() || null,
      notes: notes.trim() || null,
    };

    if (isEdit && order) {
      const body: UpdateOrderRequest = { ...base, filamentTypeId };
      updateOrder.mutate(
        { orderId: order.orderId, body },
        {
          onSuccess: () => onSaved('Order updated'),
          onError: (e) => setSubmitError(e.message || 'Failed to update order'),
        },
      );
    } else {
      const body: CreateOrderRequest = { ...base, filamentTypeId };
      createOrder.mutate(body, {
        onSuccess: () => onSaved('Order created'),
        onError: (e) => setSubmitError(e.message || 'Failed to create order'),
      });
    }
  };

  return (
    <Portal>
      <Modal
        visible={visible}
        onDismiss={onDismiss}
        contentContainerStyle={[styles.modal, { backgroundColor: colors.surface }]}
      >
        <Text variant="titleLarge" style={styles.modalTitle}>
          {isEdit ? 'Edit order' : 'New order'}
        </Text>

        <ScrollView contentContainerStyle={styles.formScroll} keyboardShouldPersistTaps="handled">
          {/* Filament type picker */}
          <Menu
            visible={pickerOpen}
            onDismiss={() => setPickerOpen(false)}
            anchor={
              <TextInput
                mode="outlined"
                label="Filament type"
                value={selectedType ? filamentLabel(selectedType) : ''}
                placeholder="Select a filament"
                editable={false}
                right={<TextInput.Icon icon="menu-down" onPress={() => setPickerOpen(true)} />}
                onPressIn={() => setPickerOpen(true)}
                error={showErrors && !filamentValid}
              />
            }
            contentStyle={styles.menuContent}
          >
            <ScrollView style={styles.menuScroll}>
              {types.length === 0 ? (
                <Menu.Item title="No filament types" disabled />
              ) : (
                types.map((t) => (
                  <Menu.Item
                    key={t.filamentTypeId}
                    title={filamentLabel(t)}
                    onPress={() => {
                      setFilamentTypeId(t.filamentTypeId);
                      setPickerOpen(false);
                    }}
                  />
                ))
              )}
            </ScrollView>
          </Menu>
          {showErrors && !filamentValid ? (
            <HelperText type="error" visible>
              Choose a filament type.
            </HelperText>
          ) : null}

          <View style={styles.row}>
            <View style={styles.half}>
              <TextInput
                mode="outlined"
                label="Quantity"
                value={quantity}
                onChangeText={setQuantity}
                keyboardType="number-pad"
                error={showErrors && !quantityValid}
              />
              {showErrors && !quantityValid ? (
                <HelperText type="error" visible>
                  Enter a number greater than 0.
                </HelperText>
              ) : null}
            </View>
            <View style={styles.half}>
              <TextInput mode="outlined" label="Unit" value={unit} onChangeText={setUnit} />
            </View>
          </View>

          <Text variant="labelLarge" style={styles.fieldLabel}>
            Status
          </Text>
          <SegmentedButtons
            value={status}
            onValueChange={(v) => setStatus(v as OrderStatus)}
            density="medium"
            buttons={ORDER_STATUS_OPTIONS.map((s) => ({
              value: s,
              label: statusLabel(s),
            }))}
          />

          <TextInput
            mode="outlined"
            label="Retailer"
            placeholder="e.g. Prusa Shop, Amazon"
            value={retailer}
            onChangeText={setRetailer}
            style={styles.spaced}
          />
          <TextInput
            mode="outlined"
            label="Order URL"
            placeholder="https://..."
            value={orderUrl}
            onChangeText={setOrderUrl}
            autoCapitalize="none"
            keyboardType="url"
            style={styles.spaced}
          />
          <TextInput
            mode="outlined"
            label="Notes"
            placeholder="Tracking #, special instructions…"
            value={notes}
            onChangeText={setNotes}
            multiline
            numberOfLines={3}
            style={styles.spaced}
          />

          {submitError ? (
            <HelperText type="error" visible>
              {submitError}
            </HelperText>
          ) : null}
        </ScrollView>

        <View style={styles.modalActions}>
          <Button onPress={onDismiss} disabled={pending}>
            Cancel
          </Button>
          <Button mode="contained" onPress={submit} loading={pending} disabled={pending}>
            {isEdit ? 'Save' : 'Create'}
          </Button>
        </View>
      </Modal>
    </Portal>
  );
}

const styles = StyleSheet.create({
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 6,
    gap: 2,
  },
  filterRow: {
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 4,
  },
  filterChip: {
    marginVertical: 4,
  },
  listContent: {
    paddingVertical: 8,
    flexGrow: 1,
  },
  card: {
    marginHorizontal: 16,
    marginVertical: 6,
  },
  cardContent: {
    paddingBottom: 4,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  cardTitle: {
    fontWeight: '700',
  },
  swatch: {
    width: 40,
    height: 40,
    borderRadius: 10,
    borderWidth: 1,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 10,
  },
  metaChip: {
    height: 30,
  },
  metaChipText: {
    fontSize: 12,
    lineHeight: undefined,
  },
  modal: {
    marginHorizontal: 16,
    borderRadius: 20,
    padding: 20,
    maxHeight: '88%',
  },
  modalTitle: {
    marginBottom: 12,
  },
  formScroll: {
    gap: 8,
    paddingBottom: 8,
  },
  fieldLabel: {
    marginTop: 6,
    marginBottom: 4,
  },
  spaced: {
    marginTop: 4,
  },
  row: {
    flexDirection: 'row',
    gap: 12,
  },
  half: {
    flex: 1,
  },
  menuContent: {
    maxHeight: 320,
  },
  menuScroll: {
    maxHeight: 300,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 12,
  },
});
