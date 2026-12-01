import { formatIncidentMapLocation } from '../incidentMapDetails';

describe('formatIncidentMapLocation', () => {
  it('removes trailing GPS coordinates from a readable address', () => {
    expect(formatIncidentMapLocation('Brgy. Zapote, Biñan City · 14.309734, 121.109332'))
      .toBe('Brgy. Zapote, Biñan City');
  });

  it('removes GPS labels when an address lookup is unavailable', () => {
    expect(formatIncidentMapLocation('GPS coordinates · 14.309734, 121.109332'))
      .toBe('Location shown by map pin');
  });

  it('removes the GPS suffix appended to a resolved address', () => {
    expect(formatIncidentMapLocation('Poblacion, Biñan City · GPS 14.309734, 121.109332'))
      .toBe('Poblacion, Biñan City');
  });

  it('provides a safe fallback for missing location text', () => {
    expect(formatIncidentMapLocation('')).toBe('Location shown by map pin');
  });
});
