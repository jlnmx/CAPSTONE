import { ThemeAwareView, ThemeAwarePressable } from '@components/ThemeAware';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { ThemedText as Text } from '@components/ThemedText';
import { Colors } from '@constants/colors';
import { incidentStatusColor, incidentStatusLabel, isActiveIncidentStatus } from '@constants/incidentStatus';
import type { MapEvacuationCenter } from '@/types/index';
import type { MapIncidentPoint } from './LeafletMap.types';
import useMapConnectivity from '@services/map/useMapConnectivity';
import { loadGoogleMapsApi } from '@services/map/googleMapsWeb';
import OfflineMapCanvas from './OfflineMapCanvas';
import type { OfflineMapPoint } from './OfflineMapCanvas';
import MapNavigation from './MapNavigation';
import type { MapNavigationTarget } from './MapNavigation.types';
import MapSearchBox from './MapSearchBox';
import type { MapSearchSuggestion } from './MapSearchBox';
import HazardAreaControls, { useHazardAreaVisibility } from './HazardAreaControls';
import HazardAreaOverlay from './HazardAreaOverlay.web';

const BINAN = { lat: 14.3036, lng: 121.0781 };

interface LeafletMapProps {
  centers?: MapEvacuationCenter[];
  incidents?: MapIncidentPoint[];
  onSelectCenter?: (centerId: string) => void;
  navigationTarget?: MapNavigationTarget | null;
  onNavigationTargetChange?: (target: MapNavigationTarget | null) => void;
}

export default function LeafletMap({ centers = [], incidents = [], onSelectCenter, navigationTarget = null, onNavigationTargetChange }: LeafletMapProps) {
  const isOnline = useMapConnectivity();
  const mapElement = useRef<HTMLDivElement | null>(null);
  const [loadError, setLoadError] = useState('');
  const [locationError, setLocationError] = useState('');
  const [query, setQuery] = useState('');
  const [show3d, setShow3d] = useState(false);
  const hazardAreas = useHazardAreaVisibility();
  const [mapReady, setMapReady] = useState(false);
  const mapRef = useRef<google.maps.Map | null>(null);
  const markersRef = useRef<google.maps.Marker[]>([]);
  const userMarkerRef = useRef<google.maps.Marker | null>(null);
  const onSelectCenterRef = useRef(onSelectCenter);
  onSelectCenterRef.current = onSelectCenter;
  const validCenters = useMemo(() => centers.filter((center) => (
    center.latitude != null && center.longitude != null
      && Number.isFinite(Number(center.latitude)) && Number.isFinite(Number(center.longitude))
  )), [centers]);
  const validIncidents = useMemo(() => incidents.filter((incident) => (
    isActiveIncidentStatus(incident.status)
      && Number.isFinite(incident.latitude) && Number.isFinite(incident.longitude)
  )), [incidents]);
  const localSuggestions = useMemo<MapSearchSuggestion[]>(() => [
    ...validCenters.map((center) => ({
      id: `center-${center.id}`,
      title: center.name,
      subtitle: center.location || 'Evacuation center',
      latitude: Number(center.latitude),
      longitude: Number(center.longitude),
      kind: 'center' as const,
    })),
    ...validIncidents.map((incident) => ({
      id: `incident-${incident.id}`,
      title: incident.type,
      subtitle: `${incidentStatusLabel(incident.status)} · ${incident.location}`,
      latitude: incident.latitude,
      longitude: incident.longitude,
      kind: 'incident' as const,
    })),
  ], [validCenters, validIncidents]);

  useEffect(() => {
    if (isOnline === null || !isOnline || !mapElement.current) return undefined;
    let active = true;
    void loadGoogleMapsApi().then(() => {
      if (!active || !mapElement.current) return;
      const map = new google.maps.Map(mapElement.current, {
        center: BINAN,
        zoom: 13,
        mapTypeId: google.maps.MapTypeId.ROADMAP,
        tilt: 0,
        mapTypeControl: true,
        streetViewControl: false,
        fullscreenControl: false,
      });
      mapRef.current = map;
      setMapReady(true);
    }).catch((error: unknown) => {
      if (active) setLoadError(error instanceof Error ? error.message : 'Google Maps could not be loaded.');
    });

    return () => {
      active = false;
      userMarkerRef.current?.setMap(null);
      userMarkerRef.current = null;
      mapRef.current = null;
      setMapReady(false);
    };
  }, [isOnline]);

  useEffect(() => {
    const map = mapReady ? mapRef.current : null;
    if (!map) return undefined;
    markersRef.current.forEach((marker) => marker.setMap(null));
    const markers = validCenters.map((center) => {
      const marker = new google.maps.Marker({
        map,
        position: { lat: Number(center.latitude), lng: Number(center.longitude) },
        title: center.name,
        icon: center.status === 'closed' || center.status === 'full'
          ? undefined
          : { path: google.maps.SymbolPath.CIRCLE, scale: 8, fillColor: '#D45B92', fillOpacity: 1, strokeColor: '#FFFFFF', strokeWeight: 2 },
      });
      marker.addListener('click', () => onSelectCenterRef.current?.(center.id));
      return marker;
    });
    const infoWindows: google.maps.InfoWindow[] = [];
    validIncidents.forEach((incident) => {
      const color = incidentStatusColor(incident.status);
      const marker = new google.maps.Marker({
        map,
        position: { lat: incident.latitude, lng: incident.longitude },
        title: incident.type,
        icon: { path: google.maps.SymbolPath.CIRCLE, scale: incident.status === 'reported' ? 9 : 8, fillColor: color, fillOpacity: 1, strokeColor: color, strokeOpacity: 0.45, strokeWeight: 7 },
      });
      const content = document.createElement('div');
      const title = document.createElement('strong');
      title.textContent = incident.type;
      const details = document.createElement('div');
      details.textContent = `${incidentStatusLabel(incident.status)} · ${incident.location}`;
      content.append(title, details);
      const info = new google.maps.InfoWindow({ content });
      infoWindows.push(info);
      marker.addListener('click', () => info.open({ map, anchor: marker }));
      markers.push(marker);
    });
    markersRef.current = markers;
    return () => {
      markersRef.current.forEach((marker) => marker.setMap(null));
      markersRef.current = [];
      infoWindows.forEach((info) => info.close());
    };
  }, [mapReady, validCenters, validIncidents]);

  useEffect(() => {
    if (!isOnline || !mapReady || !mapRef.current || !navigator.geolocation) return undefined;
    const watchId = navigator.geolocation.watchPosition(({ coords }) => {
      const position = { lat: coords.latitude, lng: coords.longitude };
      setLocationError('');
      if (!userMarkerRef.current) {
        userMarkerRef.current = new google.maps.Marker({
          map: mapRef.current,
          position,
          title: 'Your location',
          zIndex: 1000,
          icon: { path: google.maps.SymbolPath.CIRCLE, scale: 8, fillColor: '#1769AA', fillOpacity: 1, strokeColor: '#FFFFFF', strokeWeight: 3 },
        });
      } else {
        userMarkerRef.current.setPosition(position);
      }
    }, () => {
      setLocationError('Allow browser location access to show your current location.');
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 });
    return () => {
      navigator.geolocation.clearWatch(watchId);
      userMarkerRef.current?.setMap(null);
      userMarkerRef.current = null;
    };
  }, [isOnline, mapReady]);

  if (isOnline === null) return <MapState label="Checking map connectivity..." />;
  if (!isOnline) return (
    <OfflineMapCanvas
      points={toOfflinePoints(centers, validIncidents)}
      onSelect={onSelectCenter}
      hazardVisibility={hazardAreas.visibility}
      onToggleFlood={hazardAreas.toggleFlood}
      onToggleEarthquake={hazardAreas.toggleEarthquake}
    />
  );
  if (loadError) return <MapState label={loadError} />;

  const recenter = () => {
    if (!navigator.geolocation) {
      setLocationError('Location access is unavailable in this browser.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocationError('');
        const position = { lat: coords.latitude, lng: coords.longitude };
        if (!userMarkerRef.current && mapRef.current) {
          userMarkerRef.current = new google.maps.Marker({
            map: mapRef.current,
            position,
            title: 'Your location',
            zIndex: 1000,
            icon: { path: google.maps.SymbolPath.CIRCLE, scale: 8, fillColor: '#1769AA', fillOpacity: 1, strokeColor: '#FFFFFF', strokeWeight: 3 },
          });
        } else userMarkerRef.current?.setPosition(position);
        mapRef.current?.panTo({ lat: coords.latitude, lng: coords.longitude });
        mapRef.current?.setZoom(16);
      },
      () => setLocationError('Could not access your location. Allow location access in browser settings and retry.'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const toggle3d = () => {
    const enabled = !show3d;
    setShow3d(enabled);
    const nextType = enabled ? google.maps.MapTypeId.SATELLITE : google.maps.MapTypeId.ROADMAP;
    mapRef.current?.setMapTypeId(nextType);
    mapRef.current?.setTilt(enabled ? 45 : 0);
  };

  return (
    <ThemeAwareView style={styles.container}>
      <ThemeAwareView ref={mapElement as never} style={styles.map} />
      <HazardAreaOverlay map={mapReady ? mapRef.current : null} showFlood={hazardAreas.visibility.flood} showEarthquake={hazardAreas.visibility.earthquake} />
      <MapSearchBox
        query={query}
        onChangeQuery={setQuery}
        localSuggestions={localSuggestions}
        onSelect={(suggestion) => {
          mapRef.current?.panTo({ lat: suggestion.latitude, lng: suggestion.longitude });
          mapRef.current?.setZoom(16);
          if (suggestion.kind === 'center') onSelectCenter?.(suggestion.id.replace(/^center-/, ''));
        }}
        onNavigate={(suggestion) => onNavigationTargetChange?.({ title: suggestion.title, latitude: suggestion.latitude, longitude: suggestion.longitude })}
        placeholder="Search your incidents, centers, or places"
        accessibilityLabel="Search your incidents, centers, or places"
      />
      <ThemeAwareView style={styles.controls}>
        <ThemeAwarePressable onPress={recenter} style={styles.control} accessibilityRole="button" accessibilityLabel="Recenter map">
          <MaterialCommunityIcons name="crosshairs-gps" size={20} color={Colors.primary} />
        </ThemeAwarePressable>
        <ThemeAwarePressable onPress={toggle3d} style={styles.control} accessibilityRole="button" accessibilityLabel="Toggle 3D map">
          <Text style={styles.controlLabel}>{show3d ? '2D' : '3D'}</Text>
        </ThemeAwarePressable>
      </ThemeAwareView>
      <HazardAreaControls
        visibility={hazardAreas.visibility}
        onToggleFlood={hazardAreas.toggleFlood}
        onToggleEarthquake={hazardAreas.toggleEarthquake}
      />
      {navigationTarget && <MapNavigation target={navigationTarget} onClose={() => onNavigationTargetChange?.(null)} />}
      {locationError ? <ThemeAwareView style={styles.errorBanner}><Text style={styles.errorText}>{locationError}</Text></ThemeAwareView> : null}
    </ThemeAwareView>
  );
}

function MapState({ label }: { label: string }) {
  return <ThemeAwareView style={styles.state}><ActivityIndicator color={Colors.primary} /><Text style={styles.stateText}>{label}</Text></ThemeAwareView>;
}

const styles = StyleSheet.create({
  container: { flex: 1, overflow: 'hidden', backgroundColor: Colors.surfaceMuted },
  map: { ...StyleSheet.absoluteFillObject, backgroundColor: Colors.surfaceMuted },
  state: { flex: 1, gap: 10, alignItems: 'center', justifyContent: 'center', padding: 18, backgroundColor: Colors.surfaceMuted },
  stateText: { color: Colors.textMuted, fontSize: 13, textAlign: 'center' },
  controls: { position: 'absolute', right: 12, bottom: 20, gap: 8 },
  control: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 8, backgroundColor: Colors.white, elevation: 4 },
  controlLabel: { color: Colors.primary, fontSize: 13, fontWeight: '800' },
  errorBanner: { position: 'absolute', bottom: 12, left: 12, right: 70, padding: 10, borderRadius: 8, backgroundColor: '#FCE8E6' },
  errorText: { color: '#A52D2D', fontSize: 12 },
});

function toOfflinePoints(centers: MapEvacuationCenter[], incidents: MapIncidentPoint[]): OfflineMapPoint[] {
  return [
    ...centers.flatMap((center) => center.latitude == null || center.longitude == null
      ? []
      : [{
        id: center.id,
        title: center.name,
        description: `${center.location || 'Evacuation center'} · ${center.status}`,
        latitude: center.latitude,
        longitude: center.longitude,
        color: center.status === 'closed' || center.status === 'full' ? '#D83B36' : Colors.primary,
      }]),
    ...incidents.map((incident) => ({
      id: `incident-${incident.id}`,
      title: incident.type,
      description: `${incidentStatusLabel(incident.status)} · ${incident.location}`,
      latitude: incident.latitude,
      longitude: incident.longitude,
      color: incidentStatusColor(incident.status),
      glow: true,
    })),
  ];
}
