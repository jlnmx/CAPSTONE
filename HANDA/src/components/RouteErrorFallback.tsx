import React, { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import type { ErrorBoundaryProps } from 'expo-router';
import { AnimatedPressable } from '@components/Buttons';
import { ThemeAwareView } from '@components/ThemeAware';
import { ThemedText as Text } from '@components/ThemedText';
import { Colors } from '@constants/colors';
import { AppBoldFontFamily, AppHeadingFontFamily, AppMediumFontFamily } from '@constants/typography';

export default function RouteErrorFallback({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    console.error('A role screen failed to render.', error);
  }, [error]);

  return (
    <ThemeAwareView style={styles.container} accessibilityRole="alert">
      <ThemeAwareView style={styles.card}>
        <Text style={styles.title}>This screen encountered a problem</Text>
        <Text style={styles.message}>Your account and incident data are unchanged. Try loading the screen again.</Text>
        <AnimatedPressable
          style={styles.button}
          onPress={() => { void retry(); }}
          accessibilityRole="button"
          accessibilityLabel="Try loading this screen again"
        >
          <Text style={styles.buttonText}>Try again</Text>
        </AnimatedPressable>
      </ThemeAwareView>
    </ThemeAwareView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: Colors.background },
  card: { width: '100%', maxWidth: 420, alignItems: 'center', padding: 24, borderRadius: 20, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  title: { color: Colors.primary, fontFamily: AppHeadingFontFamily, fontSize: 20, textAlign: 'center' },
  message: { marginTop: 10, color: Colors.textMuted, fontFamily: AppMediumFontFamily, fontSize: 14, lineHeight: 20, textAlign: 'center' },
  button: { minHeight: 46, minWidth: 140, alignItems: 'center', justifyContent: 'center', marginTop: 20, paddingHorizontal: 20, borderRadius: 14, backgroundColor: Colors.primary },
  buttonText: { color: Colors.white, fontFamily: AppBoldFontFamily, fontSize: 14 },
});
