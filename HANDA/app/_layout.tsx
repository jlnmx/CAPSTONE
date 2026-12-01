/**
 * Root Layout
 */

import React from 'react';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Modal, StyleSheet, useWindowDimensions, View } from 'react-native';
import { ThemedText as Text } from '@components/ThemedText';
import { useFonts } from 'expo-font';
import { Sora_400Regular, Sora_500Medium, Sora_600SemiBold, Sora_700Bold, Sora_800ExtraBold } from '@expo-google-fonts/sora';
import { InstrumentSans_400Regular, InstrumentSans_500Medium, InstrumentSans_600SemiBold, InstrumentSans_700Bold } from '@expo-google-fonts/instrument-sans';
import { Stack, usePathname } from 'expo-router';
import { DefaultTheme, ThemeProvider as NavigationThemeProvider } from '@react-navigation/native';
import { AuthProvider, useAuth } from '@hooks/useAuth';
import { initializeLocalDatabase } from '@services/localDatabase';
import { syncPendingLocalData } from '@services/syncService';
import { Colors, BorderRadius, Shadows, Spacing } from '@constants/colors';
import { AppFontFamily } from '@constants/typography';
import { ThemeProvider } from '@hooks/useTheme';
import { HandaLogoBadge } from '@components/HandaLogo';
import RescueMascot from '@components/RescueMascot';
import PushNotificationManager from '@components/PushNotificationManager';
import { useTheme } from '@hooks/useTheme';
import { LinearGradient } from 'expo-linear-gradient';

const bodyTextStyle = { fontFamily: AppFontFamily };

export default function RootLayout() {
  return <ThemeProvider><RootLayoutContent /></ThemeProvider>;
}

function RootLayoutContent() {
  const { width } = useWindowDimensions();
  const { palette } = useTheme();
  const [fontsLoaded] = useFonts({ Sora_400Regular, Sora_500Medium, Sora_600SemiBold, Sora_700Bold, Sora_800ExtraBold, InstrumentSans_400Regular, InstrumentSans_500Medium, InstrumentSans_600SemiBold, InstrumentSans_700Bold });

  if (!fontsLoaded) return <View style={styles.fontLoading}><HandaLogoBadge size={96} style={styles.loadingLogo} /><ActivityIndicator color={Colors.secondary} /></View>;

  return (
      <AuthProvider>
        <OfflineSyncManager />
        <PushNotificationManager />
        <View style={[styles.root, { backgroundColor: palette.background }, width >= 1024 && styles.desktopRoot]}>
        <NavigationThemeProvider value={{ ...DefaultTheme, colors: { ...DefaultTheme.colors, background: palette.surface, card: palette.surface } }}>
        <Stack
          screenOptions={{
            headerShown: false,
            animation: 'fade',
          }}
        >
          <Stack.Screen name="index" />
          <Stack.Screen name="(auth)" />
          <Stack.Screen name="(admin)" />
          <Stack.Screen name="(responder)" />
          <Stack.Screen name="(resident)" />
        </Stack>
        </NavigationThemeProvider>
          <NavigationLoadingOverlay />
        </View>
      </AuthProvider>
  );
}

function OfflineSyncManager() {
  const { user } = useAuth();

  useEffect(() => {
    initializeLocalDatabase();
    if (!user?.id) return undefined;
    const sync = () => void syncPendingLocalData(user.id);
    sync();
    const retryTimer = setInterval(sync, 30_000);
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') sync();
    });

    return () => {
      clearInterval(retryTimer);
      appStateSubscription.remove();
    };
  }, [user?.id]);

  return null;
}

function NavigationLoadingOverlay() {
  const pathname = usePathname();
  const firstPath = useRef(pathname);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (pathname === firstPath.current) {
      return;
    }

    firstPath.current = pathname;
    setVisible(true);

    const timer = setTimeout(() => setVisible(false), 650);
    return () => clearTimeout(timer);
  }, [pathname]);

  return (
    <Modal visible={visible} transparent animationType="fade" statusBarTranslucent>
      <View style={styles.overlay}>
        <LinearGradient colors={['#FFFFFF', '#F6F9FC']} style={styles.loadingCard}>
          <View style={styles.mascotStage}>
            <RescueMascot size={86} animated />
          </View>
          <Text style={styles.loadingTitle}>Kaya is on it</Text>
          <Text style={styles.loadingMessage}>Getting your next screen ready</Text>
          <View style={styles.loadingStatus}>
            <ActivityIndicator size="small" color={Colors.primary} />
            <Text style={[bodyTextStyle, styles.loadingStatusText]}>Just a moment…</Text>
          </View>
        </LinearGradient>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    width: '100%',
  },
  fontLoading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.surface },
  loadingLogo: { marginBottom: Spacing.md },
  desktopRoot: {
    maxWidth: 1440,
    alignSelf: 'center',
  },
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.lg,
    backgroundColor: 'rgba(12, 31, 51, 0.48)',
  },
  loadingCard: {
    width: '100%',
    maxWidth: 310,
    alignItems: 'center',
    paddingVertical: 26,
    paddingHorizontal: 24,
    borderWidth: 1,
    borderColor: '#E8EDF2',
    borderRadius: 28,
    backgroundColor: Colors.surface,
    ...Shadows.lg,
  },
  mascotStage: {
    width: 126,
    height: 126,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 42,
    backgroundColor: '#FFF1F6',
    borderWidth: 1,
    borderColor: '#F6DCE8',
  },
  loadingTitle: {
    marginTop: Spacing.lg,
    color: Colors.primary,
    fontFamily: 'Sora_700Bold',
    fontSize: 19,
  },
  loadingMessage: {
    marginTop: 5,
    color: Colors.textMuted,
    fontFamily: 'InstrumentSans_500Medium',
    fontSize: 13,
    textAlign: 'center',
  },
  loadingStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: Spacing.lg,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: BorderRadius.full,
    backgroundColor: '#F1F5F9',
  },
  loadingStatusText: {
    color: Colors.textMuted,
    fontSize: 11,
  },
});
