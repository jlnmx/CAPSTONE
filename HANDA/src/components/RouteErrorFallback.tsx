import React, { useEffect } from 'react';
import { ActivityIndicator, StyleSheet } from 'react-native';
import { useRouter, type ErrorBoundaryProps, type Href } from 'expo-router';
import { ThemeAwareView } from '@components/ThemeAware';
import { Colors } from '@constants/colors';

export default function RouteErrorFallback({ error, redirectTo }: ErrorBoundaryProps & { redirectTo: Href }) {
  const router = useRouter();

  useEffect(() => {
    console.error('A role screen failed to render.', error);
    router.replace(redirectTo);
  }, [error, redirectTo, router]);

  return (
    <ThemeAwareView style={styles.container}>
      <ActivityIndicator color={Colors.primary} accessibilityLabel="Returning to the incidents list" />
    </ThemeAwareView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: Colors.background },
});
