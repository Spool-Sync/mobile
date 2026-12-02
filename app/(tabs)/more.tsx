import { useRouter } from 'expo-router';
import React from 'react';
import { List } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ScrollView } from 'react-native-gesture-handler';

import { useAuth } from '@/auth/AuthContext';

interface Entry {
  title: string;
  description?: string;
  icon: string;
  to: string;
  /** Shown in standalone mode too (the rest needs a server). */
  standalone?: boolean;
}

const ENTRIES: Entry[] = [
  { title: 'Orders', icon: 'clipboard-list-outline', to: '/orders' },
  { title: 'Spool Holders', icon: 'tray', to: '/spool-holders', standalone: true },
  { title: 'ESP32 Devices', icon: 'chip', to: '/esp32' },
  {
    title: 'Read OpenPrintTag',
    description: 'Decode a tag and check it against Prusa firmware',
    icon: 'nfc-search-variant',
    to: '/opt-inspect',
    standalone: true,
  },
  { title: 'Weigh', icon: 'scale', to: '/weigh', standalone: true },
  {
    title: 'Filament catalogue',
    description: 'Import the OpenPrintTag material database',
    icon: 'book-open-variant',
    to: '/catalogue',
    standalone: true,
  },
  { title: 'Files', icon: 'file-multiple-outline', to: '/files' },
  { title: 'Users', icon: 'account-multiple-outline', to: '/users' },
  { title: 'Roles', icon: 'shield-account-outline', to: '/roles' },
  {
    title: 'Settings',
    description: 'Account, server, and appearance',
    icon: 'cog',
    to: '/settings',
    standalone: true,
  },
  { title: 'Advanced settings', icon: 'cog-outline', to: '/settings-advanced' },
];

/**
 * "More" tab — a menu of secondary destinations. Standalone mode lists only
 * what works without a server.
 */
export default function MoreScreen() {
  const router = useRouter();
  const standalone = useAuth().mode === 'standalone';
  return (
    <SafeAreaView style={{ flex: 1 }} edges={['left', 'right']}>
      <ScrollView contentContainerStyle={{ paddingVertical: 8 }}>
        <List.Section>
          {ENTRIES.filter((e) => !standalone || e.standalone).map((e) => (
            <List.Item
              key={e.to}
              title={e.title}
              description={
                standalone && e.to === '/settings' ? 'Standalone mode, appearance' : e.description
              }
              left={(props) => <List.Icon {...props} icon={e.icon} />}
              right={(props) => <List.Icon {...props} icon="chevron-right" />}
              onPress={() => router.push(e.to as never)}
            />
          ))}
        </List.Section>
      </ScrollView>
    </SafeAreaView>
  );
}
