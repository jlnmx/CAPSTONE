import { ThemeAwareView, ThemeAwareScrollView, ThemeAwarePressable } from '@components/ThemeAware';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { ThemedText as Text } from '@components/ThemedText';
import { Colors } from '@constants/colors';
import { bearingDegrees, distanceMeters, distanceToRouteMeters, getMapRoutes, decodeRoutePolyline, getNearestRouteSegmentIndex, getRemainingRouteCoordinates, getRemainingRouteMetrics, MapCoordinate, MapRoute, MapTravelMode } from '@services/map/googleMaps';
import { loadGoogleMapsApi } from '@services/map/googleMapsWeb';
import type { MapNavigationTarget } from './MapNavigation.types';

type Props = {
  target: MapNavigationTarget | null;
  onClose: () => void;
};

export default function MapNavigation({ target, onClose }: Props) {
  const mapElement = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const targetMarker = useRef<google.maps.Marker | null>(null);
  const currentMarker = useRef<google.maps.Marker | null>(null);
  const lines = useRef<google.maps.Polyline[]>([]);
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
  const [mapReady, setMapReady] = useState(false);

  const selectedRoute = routes[selectedRouteIndex] ?? null;
  selectedRouteRef.current = selectedRoute;
  const routeCoordinates = useMemo(
    () => routes.map((route) => decodeRoutePolyline(route.encodedPolyline)),
    [routes],
  );

  useEffect(() => {
    let active = true;
    void loadGoogleMapsApi().then(() => {
      if (!active || !mapElement.current || !target) return;
      const map = new google.maps.Map(mapElement.current, {
        center: { lat: target.latitude, lng: target.longitude },
        zoom: 14,
        mapTypeId: google.maps.MapTypeId.ROADMAP,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
      });
      mapRef.current = map;
      targetMarker.current = new google.maps.Marker({
        map,
        position: { lat: target.latitude, lng: target.longitude },
        title: target.title,
      });
      setMapReady(true);
    }).catch((mapError: unknown) => {
      if (active) setError(mapError instanceof Error ? mapError.message : 'Google Maps could not be loaded.');
    });
    return () => {
      active = false;
      lines.current.forEach((line) => line.setMap(null));
      lines.current = [];
      targetMarker.current?.setMap(null);
      currentMarker.current?.setMap(null);
      targetMarker.current = null;
      currentMarker.current = null;
      mapRef.current = null;
      setMapReady(false);
    };
  }, [target]);

  useEffect(() => {
    if (!target || !navigator.geolocation) {
      if (!navigator.geolocation) setError('Location access is unavailable in this browser.');
      return undefined;
    }
    let active = true;
    const watchId = navigator.geolocation.watchPosition(({ coords }) => {
      if (!active || !target) return;
      const coordinate = { latitude: coords.latitude, longitude: coords.longitude };
      setCurrentLocation(coordinate);
      setOrigin((previous) => previous ?? coordinate);
      const route = selectedRouteRef.current;
      if (!navigating || !route) return;
      const stepEndForHeading = route.steps[Math.min(stepIndex, route.steps.length - 1)]?.endLocation ?? target;
      const heading = typeof coords.heading === 'number' && coords.heading >= 0
        ? coords.heading
        : bearingDegrees(coordinate, stepEndForHeading);
      if (mapRef.current) {
        currentMarker.current?.setIcon({
          path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
          scale: 6,
          fillColor: Colors.primary,
          fillOpacity: 1,
          strokeColor: '#FFFFFF',
          strokeWeight: 2,
          rotation: heading,
        });
        mapRef.current.setZoom(18);
        mapRef.current.setHeading(northUp ? 0 : heading);
        mapRef.current.setTilt(is3dView ? 45 : 0);
        mapRef.current.panTo({ lat: coordinate.latitude, lng: coordinate.longitude });
      }
      const distanceFromRoute = distanceToRouteMeters(coordinate, decodeRoutePolyline(route.encodedPolyline));
      passedRouteSegment.current = Math.max(
        passedRouteSegment.current,
        getNearestRouteSegmentIndex(coordinate, decodeRoutePolyline(route.encodedPolyline), passedRouteSegment.current),
      );
      offRouteCount.current = distanceFromRoute > 65 ? offRouteCount.current + 1 : 0;
      if (offRouteCount.current >= 2 && Date.now() - lastRerouteAt.current > 15_000) {
        offRouteCount.current = 0;
        lastRerouteAt.current = Date.now();
        setOrigin(coordinate);
        setRerouting(true);
        setRerouteRevision((value) => value + 1);
        return;
      }
      if (distanceMeters(coordinate, target) < 35) {
        setNavigating(false);
        setError('You have arrived at your destination.');
        return;
      }
      const stepEnd = route.steps[Math.min(stepIndex, route.steps.length - 1)]?.endLocation;
      if (stepEnd && distanceMeters(coordinate, stepEnd) < 30) setStepIndex((value) => Math.min(value + 1, route.steps.length - 1));
    }, (locationError) => {
      if (active) setError(locationError.message || 'Allow location access to find and follow a route.');
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
    return () => {
      active = false;
      navigator.geolocation.clearWatch(watchId);
    };
  }, [target, navigating, stepIndex, is3dView, northUp]);

  useEffect(() => {
    if (!mapReady || !currentLocation || !mapRef.current || !target) return;
    const route = selectedRouteRef.current;
    const stepEnd = route?.steps[Math.min(stepIndex, route.steps.length - 1)]?.endLocation ?? target;
    const heading = navigating ? bearingDegrees(currentLocation, stepEnd) : 0;
    const icon = navigating
      ? {
          path: google.maps.SymbolPath.FORWARD_CLOSED_ARROW,
          scale: 6,
          fillColor: Colors.primary,
          fillOpacity: 1,
          strokeColor: '#FFFFFF',
          strokeWeight: 2,
          rotation: heading,
        }
      : {
          path: google.maps.SymbolPath.CIRCLE,
          scale: 7,
          fillColor: '#1769AA',
          fillOpacity: 1,
          strokeColor: '#FFFFFF',
          strokeWeight: 2,
        };
    if (!currentMarker.current) currentMarker.current = new google.maps.Marker({
      map: mapRef.current,
      position: { lat: currentLocation.latitude, lng: currentLocation.longitude },
      title: navigating ? 'Navigation direction' : 'Your location',
      icon,
    });
    else {
      currentMarker.current.setPosition({ lat: currentLocation.latitude, lng: currentLocation.longitude });
      currentMarker.current.setTitle(navigating ? 'Navigation direction' : 'Your location');
      currentMarker.current.setIcon(icon);
    }
  }, [mapReady, currentLocation, navigating, stepIndex, target]);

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
    const map = mapReady ? mapRef.current : null;
    if (!map || !target) return;
    lines.current.forEach((line) => line.setMap(null));
    lines.current = [];
    routes.forEach((route, index) => {
      if (navigating && index !== selectedRouteIndex) return;
      const coordinates = navigating && currentLocation
        ? getRemainingRouteCoordinates(currentLocation, routeCoordinates[index] ?? [], passedRouteSegment.current)
        : routeCoordinates[index] ?? [];
      const path = coordinates.map((point) => ({ lat: point.latitude, lng: point.longitude }));
      lines.current.push(new google.maps.Polyline({
        map,
        path,
        clickable: false,
        strokeColor: index === selectedRouteIndex ? '#D45B92' : '#88958C',
        strokeOpacity: index === selectedRouteIndex ? 0.9 : 0.65,
        strokeWeight: index === selectedRouteIndex ? 6 : 3,
        zIndex: index === selectedRouteIndex ? 2 : 1,
      }));
    });
    if (!navigating && routes.length && routeCoordinates[selectedRouteIndex]?.length) {
      const bounds = new google.maps.LatLngBounds();
      routeCoordinates[selectedRouteIndex].forEach((point) => bounds.extend({ lat: point.latitude, lng: point.longitude }));
      bounds.extend({ lat: target.latitude, lng: target.longitude });
      map.fitBounds(bounds, { top: 100, right: 35, bottom: navigating ? 270 : 245, left: 35 });
    }
  }, [mapReady, routes, routeCoordinates, selectedRouteIndex, target, navigating, currentLocation]);

  const startNavigation = () => {
    if (!currentLocation || !selectedRoute) {
      setError('Waiting for a current location fix before starting navigation.');
      return;
    }
    setOrigin(currentLocation);
    setNavigating(true);
    setNorthUp(false);
    setError('');
    mapRef.current?.panTo({ lat: currentLocation.latitude, lng: currentLocation.longitude });
    mapRef.current?.setZoom(18);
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
    if (!currentLocation || !mapRef.current) return;
    setNorthUp(false);
    mapRef.current.setZoom(navigating ? 18 : 15);
    mapRef.current.setHeading(navigating ? navigationHeading : 0);
    mapRef.current.setTilt(is3dView ? 45 : 0);
    mapRef.current.panTo({ lat: currentLocation.latitude, lng: currentLocation.longitude });
  };
  const pointNorth = () => {
    setNorthUp(true);
    mapRef.current?.setHeading(0);
    mapRef.current?.setTilt(is3dView ? 45 : 0);
  };
  const toggle3dView = () => {
    const next = !is3dView;
    setIs3dView(next);
    mapRef.current?.setMapTypeId(next ? google.maps.MapTypeId.SATELLITE : google.maps.MapTypeId.ROADMAP);
    mapRef.current?.setTilt(next ? 45 : 0);
  };

  if (!target) return null;
  return (
    <ThemeAwareView style={styles.container}>
      <ThemeAwareView ref={mapElement as never} style={styles.map} />
      <ThemeAwareView style={styles.header}>
        <ThemeAwarePressable onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Close navigation">
          <MaterialCommunityIcons name="close" size={23} color={Colors.text} />
        </ThemeAwarePressable>
        <ThemeAwareView style={styles.headerCopy}><Text style={styles.eyebrow}>ROUTE TO</Text><Text numberOfLines={1} style={styles.title}>{target.title}</Text></ThemeAwareView>
      </ThemeAwareView>
      <ThemeAwareView style={styles.mapControls}>
        <ThemeAwarePressable
          onPress={toggle3dView}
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
          <MaterialCommunityIcons name="compass-outline" size={19} color={northUp ? Colors.primary : Colors.text} />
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
        <ThemeAwarePressable onPress={navigating ? () => setNavigating(false) : startNavigation} disabled={!selectedRoute || loading || !currentLocation} style={[styles.primaryButton, (!selectedRoute || loading || !currentLocation) && styles.buttonDisabled, navigating && styles.stopButton, navigating && styles.stopButtonCompact]} accessibilityRole="button">
          <Text style={styles.primaryButtonText}>{navigating ? 'End' : 'Navigate'}</Text>
        </ThemeAwarePressable>
        {!navigating && <Text style={styles.disclaimer}>Routes need an internet connection and browser location access.</Text>}
      </ThemeAwareView>
    </ThemeAwareView>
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
  container: { ...StyleSheet.absoluteFillObject, zIndex: 50, backgroundColor: '#E8ECEA' },
  map: { ...StyleSheet.absoluteFillObject },
  header: { position: 'absolute', top: 12, left: 12, right: 12, minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, borderRadius: 16, backgroundColor: Colors.white, elevation: 7, shadowColor: '#142418', shadowOpacity: 0.18, shadowRadius: 16, shadowOffset: { width: 0, height: 6 } },
  mapControls: { position: 'absolute', top: 90, right: 12, alignItems: 'flex-end', gap: 8 },
  mapControl: { minWidth: 44, height: 44, paddingHorizontal: 10, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 5, borderRadius: 13, backgroundColor: Colors.white, elevation: 6, shadowColor: '#142418', shadowOpacity: 0.18, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  mapControlSelected: { backgroundColor: '#FFF1F6', borderWidth: 1, borderColor: '#F1C7D9' },
  mapControlLabel: { color: Colors.text, fontSize: 11, fontWeight: '800' },
  mapControlLabelSelected: { color: Colors.primary },
  close: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: '#F1F4F1' },
  headerCopy: { flex: 1 },
  eyebrow: { color: Colors.textMuted, fontSize: 9, fontWeight: '800', letterSpacing: 1.1 },
  title: { color: Colors.text, fontSize: 15, fontWeight: '800' },
  panel: { position: 'absolute', left: 12, right: 12, bottom: 14, maxHeight: '54%', gap: 12, padding: 16, borderRadius: 19, backgroundColor: Colors.white, elevation: 9, shadowColor: '#142418', shadowOpacity: 0.2, shadowRadius: 18, shadowOffset: { width: 0, height: 7 } },
  navigationPanel: { position: 'absolute', left: 12, right: 12, bottom: 14, gap: 8, padding: 11, borderRadius: 16, backgroundColor: Colors.white, elevation: 9, shadowColor: '#142418', shadowOpacity: 0.2, shadowRadius: 18, shadowOffset: { width: 0, height: 7 } },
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
