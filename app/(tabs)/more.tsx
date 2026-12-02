import { useRouter } from 'expo-router';
import React from 'react';
import { List } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ScrollView } from 'react-native-gesture-handler';

/**
 * "More" tab — a simple menu of secondary destinations. Starts with Settings;
 * add further entries here as the app grows.
 */
export default function MoreScreen() {
  const router = useRouter();
  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={{ paddingVertical: 8 }}>
        <List.Section>
          <List.Item
            title="Orders"
            left={(props) => <List.Icon {...props} icon="clipboard-list-outline" />}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => router.push('/orders')}
          />
          <List.Item
            title="Spool Holders"
            left={(props) => <List.Icon {...props} icon="tray" />}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => router.push('/spool-holders')}
          />
          <List.Item
            title="ESP32 Devices"
            left={(props) => <List.Icon {...props} icon="chip" />}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => router.push('/esp32')}
          />
          <List.Item
            title="Read OpenPrintTag"
            description="Decode a tag and check it against Prusa firmware"
            left={(props) => <List.Icon {...props} icon="nfc-search-variant" />}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => router.push('/opt-inspect')}
          />
          <List.Item
            title="Weigh"
            left={(props) => <List.Icon {...props} icon="scale" />}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => router.push('/weigh')}
          />
          <List.Item
            title="Files"
            left={(props) => <List.Icon {...props} icon="file-multiple-outline" />}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => router.push('/files')}
          />
          <List.Item
            title="Users"
            left={(props) => <List.Icon {...props} icon="account-multiple-outline" />}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => router.push('/users')}
          />
          <List.Item
            title="Roles"
            left={(props) => <List.Icon {...props} icon="shield-account-outline" />}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => router.push('/roles')}
          />
          <List.Item
            title="Settings"
            description="Account, server, and appearance"
            left={(props) => <List.Icon {...props} icon="cog" />}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => router.push('/settings')}
          />
          <List.Item
            title="Advanced settings"
            left={(props) => <List.Icon {...props} icon="cog-outline" />}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => router.push('/settings-advanced')}
          />
        </List.Section>
      </ScrollView>
    </SafeAreaView>
  );
}
