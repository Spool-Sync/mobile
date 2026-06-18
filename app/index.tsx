import { Redirect } from 'expo-router';
import React from 'react';

// Entry point: the AuthGate in app/_layout.tsx performs the real routing once
// bootstrap completes. We default into the app; the gate redirects to
// onboarding/login as needed.
export default function Index() {
  return <Redirect href="/(tabs)/spools" />;
}
