import { ThemeAwareView } from '@components/ThemeAware';
import React from 'react';
import { StyleSheet, View } from 'react-native';
import { ThemedText as Text } from '@components/ThemedText';
import { Colors } from '@constants/colors';
import type { MapEvacuationCenter } from '@/types/index';
import type { MapNavigationTarget } from './MapNavigation.types';
import type { MapIncidentPoint } from './LeafletMap.types';

interface LeafletMapProps {
  centers?: MapEvacuationCenter[];
  incidents?: MapIncidentPoint[];
  onSelectCenter?: (centerId: string) => void;
  navigationTarget?: MapNavigationTarget | null;
  onNavigationTargetChange?: (target: MapNavigationTarget | null) => void;
}

export default function LeafletMap({ centers = [], incidents = [] }: LeafletMapProps) {
  return (
    <ThemeAwareView style={styles.container}>
      <Text style={styles.text}>{centers.length || incidents.length ? 'Map view is not available on this platform.' : 'Map locations are unavailable.'}</Text>
    </ThemeAwareView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surfaceMuted,
  },
  text: {
    color: '#D45B92',
    fontSize: 14,
  },
});
