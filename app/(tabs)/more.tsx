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
            title="Settings"
            description="Account, server, and appearance"
            left={(props) => <List.Icon {...props} icon="cog" />}
            right={(props) => <List.Icon {...props} icon="chevron-right" />}
            onPress={() => router.push('/settings')}
          />
        </List.Section>
      </ScrollView>
    </SafeAreaView>
  );
}
