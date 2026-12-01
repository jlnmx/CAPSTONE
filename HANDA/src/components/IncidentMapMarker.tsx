import React from 'react';
import { StyleSheet, View } from 'react-native';

export default function IncidentMapMarker({ color, size = 28 }: { color: string; size?: number }) {
  return (
    <View
      style={[
        styles.glow,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          borderColor: `${color}80`,
          backgroundColor: `${color}30`,
          shadowColor: color,
          shadowRadius: size * 0.4,
        },
      ]}
    >
      <View
        style={[
          styles.core,
          {
            width: size * 0.43,
            height: size * 0.43,
            borderRadius: size * 0.22,
            backgroundColor: color,
          },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  glow: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.7,
    elevation: 7,
  },
  core: {
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
});
