import { ThemeAwareView } from '@components/ThemeAware';
/**
 * Resident Stack Layout
 */

import React, { useEffect, useRef } from 'react';
import { Animated, useWindowDimensions } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { Tabs, useRouter, useSegments } from 'expo-router';
import { StyleSheet, View, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemedText as Text } from '@components/ThemedText';
import { Colors } from '@constants/colors';
import { AnimatedPressable } from '@components/Buttons';
import { StartupLocationPermission } from '@components/StartupLocationPermission';
import { useAuth } from '@hooks/useAuth';
import { useTheme } from '@hooks/useTheme';
import { useUnreadActiveIncidentCount } from '@hooks/useUnreadActiveIncidentCount';
import { getResponsiveTabBarOptions, getResponsiveTabIconSize } from '@utils/responsiveTabBar';
import type { ErrorBoundaryProps } from 'expo-router';
import RouteErrorFallback from '@components/RouteErrorFallback';

interface TabBarIconProps {
  name: React.ComponentProps<typeof MaterialCommunityIcons>['name'];
  color: string;
  size: number;
  focused: boolean;
  badgeCount?: number;
}

function TabBarIcon({ name, color, size, focused, badgeCount = 0 }: TabBarIconProps) {
  const scale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.spring(scale, { toValue: focused ? 1.06 : 1, useNativeDriver: true, speed: 24, bounciness: 5 }).start();
  }, [focused, scale]);

  return (
    <Animated.View style={[styles.tabIcon, focused && styles.tabIconActive, { transform: [{ scale }] }]}>
      <MaterialCommunityIcons name={name} size={size} color={color} />
      {badgeCount > 0 && <ThemeAwareView style={styles.incidentBadge}><Text style={styles.incidentBadgeText}>{badgeCount > 99 ? '99+' : badgeCount}</Text></ThemeAwareView>}
    </Animated.View>
  );
}

function SosTabIcon({ active, size }: { active: boolean; size: number }) {
  const pulse = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!active) {
      pulse.stopAnimation();
      pulse.setValue(1);
      return undefined;
    }
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1.08, duration: 850, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: 850, useNativeDriver: true }),
    ]));
    animation.start();
    return () => animation.stop();
  }, [active, pulse]);

  return (
    <Animated.View style={[styles.sosTabShell, { transform: [{ scale: pulse }] }]}>
      <ThemeAwareView style={[styles.sosTab, { width: size + (Platform.OS === 'web' ? 20 : 14), height: size + (Platform.OS === 'web' ? 20 : 14) }]}>
        <MaterialCommunityIcons name="alarm-light-outline" size={size * 0.48} color="#FFFFFF" />
        <Text style={styles.sosTabText}>SOS</Text>
      </ThemeAwareView>
    </Animated.View>
  );
}

export default function ResidentLayout() {
  const { isAuthenticated, isLoading, user } = useAuth();
  const unreadIncidentCount = useUnreadActiveIncidentCount();
  const router = useRouter();
  const segments = useSegments();
  const { palette } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const responsiveTabBar = getResponsiveTabBarOptions(width, insets.bottom, palette);
  const tabIconSize = getResponsiveTabIconSize(width);

  useEffect(() => {
    if (isLoading || segments[0] !== '(resident)') return;
    if (!isAuthenticated) {
      router.replace('/(auth)/login');
    } else if (user?.role !== 'resident') {
      router.replace(user?.role === 'admin' ? '/(admin)' : '/(responder)');
    }
  }, [isAuthenticated, isLoading, router, segments, user]);

  return (
    <>
    <Tabs
      backBehavior="history"
      screenOptions={{
        ...responsiveTabBar,
        headerShown: false,
        animation: 'fade',
        tabBarHideOnKeyboard: true,
        tabBarButton: (props) => (
          <AnimatedPressable
            onPress={(event) => props.onPress?.(event)}
            style={props.style}
            accessibilityRole="button"
            accessibilityLabel={props.accessibilityLabel}
          >
            {props.children}
          </AnimatedPressable>
        ),
        tabBarActiveTintColor: '#D45B92',
        tabBarInactiveTintColor: '#6B7B85',
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ color, focused }) => <TabBarIcon name="home-variant-outline" color={color} size={tabIconSize} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="incidents"
        options={{
          title: 'Incidents',
          tabBarIcon: ({ color, focused }) => <TabBarIcon name="alert-outline" color={color} size={tabIconSize} focused={focused} badgeCount={unreadIncidentCount} />,
        }}
      />
      <Tabs.Screen
        name="sos"
        options={{
          title: 'SOS',
          tabBarLabel: () => null,
          tabBarIcon: ({ focused }) => <SosTabIcon active={focused} size={tabIconSize} />,
        }}
      />
      <Tabs.Screen
        name="map"
        options={{
          title: 'Map',
          tabBarIcon: ({ color, focused }) => <TabBarIcon name="map-outline" color={color} size={tabIconSize} focused={focused} />,
        }}
      />
      <Tabs.Screen
        name="more"
        options={{
          title: 'More',
          tabBarIcon: ({ color, focused }) => <TabBarIcon name="dots-horizontal" color={color} size={tabIconSize} focused={focused} />,
        }}
      />
      <Tabs.Screen name="alerts" options={{ href: null }} />
      <Tabs.Screen name="report" options={{ href: null }} />
      <Tabs.Screen name="register-evacuee" options={{ href: null }} />
      <Tabs.Screen name="verify-status" options={{ href: null }} />
      <Tabs.Screen name="household" options={{ href: null }} />
      <Tabs.Screen name="center-status" options={{ href: null }} />
      <Tabs.Screen name="emergency-contacts" options={{ href: null }} />
      <Tabs.Screen name="emergency-contact-details" options={{ href: null }} />
      <Tabs.Screen name="preparedness-guide" options={{ href: null }} />
      <Tabs.Screen name="chatbot" options={{ href: null }} />
      <Tabs.Screen name="weather" options={{ href: null }} />
    </Tabs>
    {isAuthenticated && user?.role === 'resident' && <StartupLocationPermission />}
    </>
  );
}

export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <RouteErrorFallback {...props} redirectTo="/(resident)/incidents" />;
}

const styles = StyleSheet.create({
  tabIcon: { width: 42, height: 32, borderRadius: 13, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  tabIconActive: { backgroundColor: 'rgba(33,139,37,0.12)' },
  incidentBadge: { position: 'absolute', top: -5, right: -5, minWidth: 17, height: 17, paddingHorizontal: 3, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: '#A83F70', borderWidth: 1.5, borderColor: '#FFFFFF', shadowColor: '#3D1730', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.2, shadowRadius: 2, elevation: 3 },
  incidentBadgeText: { color: '#FFFFFF', fontSize: 8, lineHeight: 10, fontWeight: '900', textAlign: 'center', includeFontPadding: false },
  sosTabShell: { marginTop: Platform.OS === 'web' ? -10 : -1, borderRadius: 999, padding: 3, backgroundColor: '#FCE1E1', shadowColor: '#A51D27', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.3, shadowRadius: 5, elevation: 6 },
  sosTab: { borderRadius: 999, borderWidth: 2, borderColor: '#FFFFFF', backgroundColor: '#D62828', alignItems: 'center', justifyContent: 'center', gap: 0 },
  sosTabText: { color: '#FFFFFF', fontSize: 11, lineHeight: 13, fontWeight: '900', letterSpacing: 0.7 },
});
