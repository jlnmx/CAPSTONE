import { ThemeAwareView, ThemeAwareScrollView, ThemeAwarePressable } from '@components/ThemeAware';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE, Region } from 'react-native-maps';
import * as Location from 'expo-location';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { ThemedText as Text } from '@components/ThemedText';
import { Colors } from '@constants/colors';
import { bearingDegrees, distanceMeters, distanceToRouteMeters, getMapRoutes, decodeRoutePolyline, getNearestRouteSegmentIndex, getRemainingRouteCoordinates, getRemainingRouteMetrics, MapCoordinate, MapRoute, MapTravelMode } from '@services/map/googleMaps';
import type { MapNavigationTarget } from './MapNavigation.types';

type Props = {
  target: MapNavigationTarget | null;
  onClose: () => void;
};

export default function MapNavigation({ target, onClose }: Props) {
  const mapRef = useRef<MapView>(null);
  const locationSubscription = useRef<Location.LocationSubscription | null>(null);
  const selectedRouteRef = useRef<MapRoute | null>(null);
  const offRouteCount = useRef(0);
  const lastRerouteAt = useRef(0);
  const passedRouteSegment = useRef(0);
  const [origin, setOrigin] = useState<MapCoordinate | null>(null);
  const [currentLocation, setCurrentLocation] = useState<MapCoordinate | null>(null);
  const [routes, setRoutes] = useState<MapRoute[]>([]);
  const [selectedRouteIndex, setSelectedRouteIndex] = useState(0);
  const [mode, setMode] = useState<MapTravelMode>('DRIVE');
  const [loading, setLoading] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const [rerouting, setRerouting] = useState(false);
  const [is3dView, setIs3dView] = useState(false);
  const [northUp, setNorthUp] = useState(false);
  const [error, setError] = useState('');
  const [stepIndex, setStepIndex] = useState(0);
  const [rerouteRevision, setRerouteRevision] = useState(0);

  const selectedRoute = routes[selectedRouteIndex] ?? null;
  selectedRouteRef.current = selectedRoute;
  const routeCoordinates = useMemo(
    () => routes.map((route) => decodeRoutePolyline(route.encodedPolyline)),
    [routes],
  );
  const region: Region = {
    latitude: origin?.latitude ?? target?.latitude ?? 14.3036,
    longitude: origin?.longitude ?? target?.longitude ?? 121.0781,
    latitudeDelta: 0.045,
    longitudeDelta: 0.045,
  };

  useEffect(() => {
    let active = true;
    const locate = async () => {
      try {
        let permission = await Location.getForegroundPermissionsAsync();
        if (!permission.granted) permission = await Location.requestForegroundPermissionsAsync();
        if (!permission.granted) {
          if (active) setError('Allow location access to calculate and follow a route.');
          return;
        }
        const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        if (!active) return;
        const coordinate = { latitude: position.coords.latitude, longitude: position.coords.longitude };
        setCurrentLocation(coordinate);
        setOrigin(coordinate);
        setError('');
      } catch {
        if (active) setError('Your current location is unavailable. Check location settings and try again.');
      }
    };
    void locate();
    return () => {
      active = false;
      locationSubscription.current?.remove();
      locationSubscription.current = null;
    };
  }, []);

  useEffect(() => {
    if (!origin || !target) return;
    let active = true;
    setLoading(true);
    setError('');
    void getMapRoutes(origin, target, mode).then((result) => {
      if (!active) return;
      setRoutes(result);
      passedRouteSegment.current = 0;
      offRouteCount.current = 0;
      setSelectedRouteIndex(0);
      setStepIndex(0);
      setRerouting(false);
      if (!result.length) setError('No route was found for this destination and travel mode.');
    }).catch((routeError: unknown) => {
      if (active) {
        setRoutes([]);
        setRerouting(false);
        setError(routeError instanceof Error ? routeError.message : 'Routes could not be calculated. Check your connection and try again.');
      }
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [origin, target, mode, rerouteRevision]);

  useEffect(() => {
    if (!routes.length || !target) return;
    const coordinates = routeCoordinates[selectedRouteIndex] ?? [];
    if (!coordinates.length) return;
    mapRef.current?.fitToCoordinates([...coordinates, target], {
      edgePadding: { top: 100, right: 35, bottom: navigating ? 250 : 220, left: 35 },
      animated: true,
    });
  }, [routeCoordinates, routes.length, selectedRouteIndex, target, navigating]);

  useEffect(() => {
    if (!navigating) {
      locationSubscription.current?.remove();
      locationSubscription.current = null;
      return undefined;
    }
    let active = true;
    let subscription: Location.LocationSubscription | null = null;
    void Location.watchPositionAsync({
      accuracy: Location.Accuracy.High,
      distanceInterval: 5,
      timeInterval: 3000,
    }, (position) => {
      if (!active || !target) return;
      const current = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      setCurrentLocation(current);
      const route = selectedRouteRef.current;
      if (!route) return;
      const stepEndForHeading = route.steps[Math.min(stepIndex, route.steps.length - 1)]?.endLocation ?? target;
      const heading = position.coords.heading !== null && position.coords.heading >= 0
        ? position.coords.heading
        : bearingDegrees(current, stepEndForHeading);
      mapRef.current?.animateCamera({
        center: current,
        heading: northUp ? 0 : heading,
        pitch: is3dView ? 55 : 0,
        zoom: 18,
      }, { duration: 900 });
      const distanceFromRoute = distanceToRouteMeters(current, decodeRoutePolyline(route.encodedPolyline));
      passedRouteSegment.current = Math.max(
        passedRouteSegment.current,
        getNearestRouteSegmentIndex(current, decodeRoutePolyline(route.encodedPolyline), passedRouteSegment.current),
      );
      offRouteCount.current = distanceFromRoute > 65 ? offRouteCount.current + 1 : 0;
      if (offRouteCount.current >= 2 && Date.now() - lastRerouteAt.current > 15_000) {
        offRouteCount.current = 0;
        lastRerouteAt.current = Date.now();
        setOrigin(current);
        setRerouting(true);
        setRerouteRevision((value) => value + 1);
        return;
      }
      if (distanceMeters(current, target) < 35) {
        setNavigating(false);
        setError('You have arrived at your destination.');
        return;
      }
      const currentStepIndex = Math.min(stepIndex, route.steps.length - 1);
      const stepEnd = route.steps[currentStepIndex]?.endLocation;
      if (stepEnd && distanceMeters(current, stepEnd) < 30) setStepIndex((value) => Math.min(value + 1, route.steps.length - 1));
    }).then((nextSubscription) => {
      if (active) {
        subscription = nextSubscription;
        locationSubscription.current = nextSubscription;
      } else {
        nextSubscription.remove();
      }
    }).catch(() => {
      if (active) setError('Location tracking stopped. Check location permission and try starting navigation again.');
    });
    return () => {
      active = false;
      subscription?.remove();
      if (locationSubscription.current === subscription) locationSubscription.current = null;
    };
  }, [navigating, stepIndex, target, is3dView, northUp]);

  const startNavigation = async () => {
    if (!currentLocation || !selectedRoute || !target) return;
    let permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted) permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) {
      setError('Location access is required for off-route detection and automatic rerouting.');
      return;
    }
    setOrigin(currentLocation);
    setNavigating(true);
    setNorthUp(false);
    setError('');
    mapRef.current?.animateCamera({
      center: currentLocation,
      heading: bearingDegrees(currentLocation, selectedRoute.steps[0]?.endLocation ?? target),
      pitch: is3dView ? 55 : 0,
      zoom: 18,
    }, { duration: 700 });
  };

  const step = selectedRoute?.steps[stepIndex];
  const navigationHeading = currentLocation && step?.endLocation
    ? bearingDegrees(currentLocation, step.endLocation)
    : 0;
  const remainingRoute = currentLocation && selectedRoute
    ? getRemainingRouteMetrics(currentLocation, selectedRoute, routeCoordinates[selectedRouteIndex] ?? [], passedRouteSegment.current)
    : null;
  const estimatedArrival = remainingRoute ? new Date(Date.now() + remainingRoute.durationSeconds * 1000) : null;
  const recenter = () => {
    if (!currentLocation) return;
    setNorthUp(false);
    mapRef.current?.animateCamera({
      center: currentLocation,
      heading: navigating ? navigationHeading : 0,
      pitch: is3dView ? 55 : 0,
      zoom: navigating ? 18 : 15,
    }, { duration: 600 });
  };
  const pointNorth = () => {
    setNorthUp(true);
    mapRef.current?.animateCamera({ heading: 0, pitch: is3dView ? 55 : 0 }, { duration: 450 });
  };

  return (
    <Modal visible={Boolean(target)} animationType="slide" onRequestClose={onClose}>
      <ThemeAwareView style={styles.container}>
        <MapView
          ref={mapRef}
          provider={PROVIDER_GOOGLE}
          style={StyleSheet.absoluteFill}
          initialRegion={region}
          showsUserLocation={Boolean(currentLocation) && !navigating}
          followsUserLocation={false}
          showsCompass
          toolbarEnabled={false}
          pitchEnabled
          rotateEnabled={!northUp}
          showsBuildings={is3dView}
        >
          {target && <Marker coordinate={target} title={target.title} pinColor="#D83B36" />}
          {navigating && currentLocation && <Marker
            coordinate={currentLocation}
            anchor={{ x: 0.5, y: 0.5 }}
            flat
            rotation={navigationHeading}
            tracksViewChanges
            zIndex={99}
          >
            <MaterialCommunityIcons name="navigation" size={31} color={Colors.primary} />
          </Marker>}
          {routes.map((route, index) => {
            if (navigating && index !== selectedRouteIndex) return null;
            const fullCoordinates = routeCoordinates[index] ?? [];
            const coordinates = navigating && currentLocation
              ? getRemainingRouteCoordinates(currentLocation, fullCoordinates, passedRouteSegment.current)
              : fullCoordinates;
            return coordinates?.length ? <Polyline
              key={route.id}
              coordinates={coordinates}
              strokeColor={index === selectedRouteIndex ? Colors.primary : '#88958C'}
              strokeWidth={index === selectedRouteIndex ? 6 : 3}
              lineDashPattern={index === selectedRouteIndex ? undefined : [5, 6]}
              zIndex={index === selectedRouteIndex ? 2 : 1}
            /> : null;
          })}
        </MapView>

        <ThemeAwareView style={styles.header}>
          <ThemeAwarePressable onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Close navigation">
            <MaterialCommunityIcons name="close" size={23} color={Colors.text} />
          </ThemeAwarePressable>
          <ThemeAwareView style={styles.headerCopy}><Text style={styles.eyebrow}>ROUTE TO</Text><Text numberOfLines={1} style={styles.title}>{target?.title}</Text></ThemeAwareView>
        </ThemeAwareView>

        <ThemeAwareView style={styles.mapControls}>
          <ThemeAwarePressable
            onPress={() => setIs3dView((value) => !value)}
            style={styles.mapControl}
            accessibilityRole="button"
            accessibilityLabel={is3dView ? 'Switch to 2D map view' : 'Switch to 3D map view'}
          >
            <MaterialCommunityIcons name={is3dView ? 'cube-outline' : 'cube-scan'} size={19} color={Colors.text} />
            <Text style={styles.mapControlLabel}>{is3dView ? '2D' : '3D'}</Text>
          </ThemeAwarePressable>
          <ThemeAwarePressable
            onPress={pointNorth}
            style={[styles.mapControl, northUp && styles.mapControlSelected]}
            accessibilityRole="button"
            accessibilityLabel="Point map north"
          >
            <MaterialCommunityIcons name="compass-outline" size={20} color={northUp ? Colors.primary : Colors.text} />
            <Text style={[styles.mapControlLabel, northUp && styles.mapControlLabelSelected]}>N</Text>
          </ThemeAwarePressable>
          <ThemeAwarePressable
            onPress={recenter}
            style={styles.mapControl}
            accessibilityRole="button"
            accessibilityLabel="Recenter map on your location"
          >
            <MaterialCommunityIcons name="crosshairs-gps" size={20} color={Colors.primary} />
          </ThemeAwarePressable>
        </ThemeAwareView>

        <ThemeAwareView style={navigating ? styles.navigationPanel : styles.panel}>
          {!navigating && <ThemeAwareView style={styles.modeRow}>
            {(['WALK', 'TWO_WHEELER', 'DRIVE'] as const).map((travelMode) => <ThemeAwarePressable
              key={travelMode}
              accessibilityLabel={travelMode === 'DRIVE' ? 'Four wheels' : travelMode === 'TWO_WHEELER' ? 'Two wheels' : 'Walking'}
              onPress={() => {
                if (navigating && currentLocation) setOrigin(currentLocation);
                setMode(travelMode);
              }}
              style={[styles.modeButton, mode === travelMode && styles.modeButtonSelected]}
              accessibilityRole="button"
              accessibilityState={{ selected: mode === travelMode }}
            >
              <MaterialCommunityIcons
                name={travelMode === 'DRIVE' ? 'car' : travelMode === 'TWO_WHEELER' ? 'motorbike' : 'walk'}
                size={18}
                color={mode === travelMode ? Colors.primary : Colors.textMuted}
              />
              <Text style={[styles.modeLabel, mode === travelMode && styles.modeLabelSelected]}>
                {travelMode === 'DRIVE' ? '4 wheels' : travelMode === 'TWO_WHEELER' ? '2 wheels' : 'Walk'}
              </Text>
            </ThemeAwarePressable>)}
          </ThemeAwareView>}

          {loading ? <ThemeAwareView style={styles.loading}><ActivityIndicator color={Colors.primary} /><Text style={styles.muted}>{rerouting ? 'Recalculating route…' : 'Finding routes…'}</Text></ThemeAwareView> : null}
          {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}

          {!loading && routes.length > 0 && !navigating && <ThemeAwareScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.routeList}>
            {routes.map((route, index) => <ThemeAwarePressable
              key={route.id}
              onPress={() => { setSelectedRouteIndex(index); setStepIndex(0); }}
              style={[styles.routeOption, index === selectedRouteIndex && styles.routeOptionSelected]}
              accessibilityRole="button"
              accessibilityState={{ selected: index === selectedRouteIndex }}
            >
              <Text style={styles.routeTime}>{formatDuration(route.durationSeconds)}</Text>
              <Text style={styles.routeDistance}>{index === 0 ? 'Recommended · ' : 'Alternate · '}{formatDistance(route.distanceMeters)}</Text>
            </ThemeAwarePressable>)}
          </ThemeAwareScrollView>}

          {navigating && <ThemeAwareView style={styles.instruction}>
            <MaterialCommunityIcons name="navigation" size={22} color={Colors.primary} />
            <ThemeAwareView style={styles.instructionCopy}>
              <Text style={styles.instructionTitle}>{rerouting ? 'Recalculating route…' : step?.instruction ?? 'Continue to your destination'}</Text>
              <Text style={styles.muted}>{step
                ? `${formatDistance(step.distanceMeters)} to next turn · ${formatDistance(remainingRoute?.distanceMeters ?? 0)} left`
                : `${formatDistance(remainingRoute?.distanceMeters ?? 0)} remaining`}</Text>
              {remainingRoute && estimatedArrival ? <Text style={styles.arrival}>{`ETA ${formatArrivalTime(estimatedArrival)} · ${formatDuration(remainingRoute.durationSeconds)} remaining`}</Text> : null}
            </ThemeAwareView>
          </ThemeAwareView>}

          <ThemeAwarePressable
            onPress={navigating ? () => setNavigating(false) : () => void startNavigation()}
            disabled={!selectedRoute || loading || !currentLocation}
            style={[styles.primaryButton, (!selectedRoute || loading || !currentLocation) && styles.buttonDisabled, navigating && styles.stopButton, navigating && styles.stopButtonCompact]}
            accessibilityRole="button"
          >
            <Text style={styles.primaryButtonText}>{navigating ? 'End' : 'Navigate'}</Text>
          </ThemeAwarePressable>
          {!navigating && <Text style={styles.disclaimer}>Routes need an internet connection and foreground location access.</Text>}
        </ThemeAwareView>
      </ThemeAwareView>
    </Modal>
  );
}

function formatDistance(meters: number) {
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

function formatDuration(seconds: number) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return minutes >= 60 ? `${Math.floor(minutes / 60)} hr ${minutes % 60} min` : `${minutes} min`;
}

function formatArrivalTime(value: Date) {
  return value.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#E8ECEA' },
  header: { position: 'absolute', top: 12, left: 12, right: 12, minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, borderRadius: 16, backgroundColor: Colors.white, elevation: 7 },
  mapControls: { position: 'absolute', top: 90, right: 12, alignItems: 'flex-end', gap: 8 },
  mapControl: { minWidth: 44, height: 44, paddingHorizontal: 10, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 5, borderRadius: 13, backgroundColor: Colors.white, elevation: 6 },
  mapControlSelected: { backgroundColor: '#FFF1F6', borderWidth: 1, borderColor: '#F1C7D9' },
  mapControlLabel: { color: Colors.text, fontSize: 11, fontWeight: '800' },
  mapControlLabelSelected: { color: Colors.primary },
  close: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: '#F1F4F1' },
  headerCopy: { flex: 1 },
  eyebrow: { color: Colors.textMuted, fontSize: 9, fontWeight: '800', letterSpacing: 1.1 },
  title: { color: Colors.text, fontSize: 15, fontWeight: '800' },
  panel: { position: 'absolute', left: 12, right: 12, bottom: 14, maxHeight: '54%', gap: 12, padding: 16, borderRadius: 19, backgroundColor: Colors.white, elevation: 9 },
  navigationPanel: { position: 'absolute', left: 12, right: 12, bottom: 14, gap: 8, padding: 11, borderRadius: 16, backgroundColor: Colors.white, elevation: 9 },
  modeRow: { flexDirection: 'row', gap: 9 },
  modeButton: { flex: 1, minHeight: 46, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, borderRadius: 12, backgroundColor: '#F3F6F2' },
  modeButtonSelected: { backgroundColor: '#FFF1F6', borderWidth: 1, borderColor: '#F1C7D9' },
  modeLabel: { color: Colors.textMuted, fontSize: 12, fontWeight: '700' },
  modeLabelSelected: { color: Colors.primary },
  loading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 8 },
  muted: { color: Colors.textMuted, fontSize: 11 },
  error: { color: '#A52D2D', fontSize: 11, textAlign: 'center' },
  routeList: { gap: 8, paddingVertical: 2 },
  routeOption: { minWidth: 142, padding: 12, borderWidth: 1, borderColor: '#DDE5DD', borderRadius: 12, backgroundColor: '#FAFCFA' },
  routeOptionSelected: { borderColor: Colors.primary, backgroundColor: '#F0F8EF' },
  routeTime: { color: Colors.text, fontSize: 15, fontWeight: '800' },
  routeDistance: { marginTop: 3, color: Colors.textMuted, fontSize: 10 },
  instruction: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 13, borderRadius: 13, backgroundColor: '#F0F8EF' },
  instructionCopy: { flex: 1, gap: 3 },
  instructionTitle: { color: Colors.text, fontSize: 13, fontWeight: '700' },
  arrival: { color: Colors.text, fontSize: 10, fontWeight: '700' },
  primaryButton: { minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: Colors.primary },
  primaryButtonText: { color: Colors.white, fontSize: 14, fontWeight: '800' },
  stopButton: { backgroundColor: '#8E3131' },
  stopButtonCompact: { minHeight: 38, alignSelf: 'flex-end', paddingHorizontal: 18 },
  buttonDisabled: { opacity: 0.5 },
  disclaimer: { color: Colors.textMuted, fontSize: 9, textAlign: 'center' },
});
