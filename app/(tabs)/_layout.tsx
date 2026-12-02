import { Tabs } from 'expo-router';
import React from 'react';
import { MaterialCommunityIcons as Icon } from '@expo/vector-icons';

import { useAuth } from '@/auth/AuthContext';
import { useAppTheme } from '@/theme';

export default function TabsLayout() {
  const { colors } = useAppTheme();
  // Standalone mode has no printers: their tab is hidden.
  const standalone = useAuth().mode === 'standalone';
  return (
    <Tabs
      screenOptions={{
        headerShown: true,
        // Match the Paper theme — React Navigation's Tabs don't inherit it.
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.onSurface,
        headerTitleStyle: { color: colors.onSurface },
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.outlineVariant },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.onSurfaceVariant,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, size }) => <Icon name="home-outline" color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="spools"
        options={{
          title: 'Spools',
          tabBarIcon: ({ color, size }) => <Icon name="circle-slice-8" color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="printers"
        options={{
          href: standalone ? null : undefined,
          title: 'Printers',
          tabBarIcon: ({ color, size }) => <Icon name="printer-3d" color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="storage"
        options={{
          title: 'Storage',
          tabBarIcon: ({ color, size }) => <Icon name="archive-outline" color={color} size={size} />,
        }}
      />
      <Tabs.Screen
        name="more"
        options={{
          title: 'More',
          tabBarIcon: ({ color, size }) => <Icon name="menu" color={color} size={size} />,
        }}
      />
    </Tabs>
  );
}
