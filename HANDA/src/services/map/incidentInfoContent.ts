import { AppBoldFontFamily, AppFontFamily, AppHeadingFontFamily } from '@constants/typography';
import { incidentStatusColor, incidentStatusLabel } from '@constants/incidentStatus';
import { formatIncidentMapLocation } from './incidentMapDetails';

type IncidentMapInfo = {
  type: string;
  status: string;
  location: string;
};

export function createIncidentInfoContent(
  incident: IncidentMapInfo,
  onNavigate?: () => void,
): HTMLDivElement {
  const color = incidentStatusColor(incident.status);
  const card = document.createElement('div');
  card.setAttribute('role', 'group');
  card.setAttribute('aria-label', `${incident.type} incident details`);
  Object.assign(card.style, {
    width: '250px',
    maxWidth: 'calc(100vw - 96px)',
    padding: '4px 2px 2px',
    boxSizing: 'border-box',
    color: '#17212B',
    fontFamily: AppFontFamily,
  });

  const eyebrow = document.createElement('div');
  eyebrow.textContent = 'INCIDENT REPORT';
  Object.assign(eyebrow.style, {
    color: '#68767D',
    fontFamily: AppBoldFontFamily,
    fontSize: '9px',
    letterSpacing: '0.8px',
  });

  const title = document.createElement('div');
  title.textContent = incident.type;
  Object.assign(title.style, {
    marginTop: '3px',
    color: '#17212B',
    fontFamily: AppHeadingFontFamily,
    fontSize: '15px',
    lineHeight: '20px',
    overflowWrap: 'anywhere',
  });
  card.append(eyebrow, title);

  const status = document.createElement('div');
  Object.assign(status.style, {
    display: 'inline-flex',
    alignItems: 'center',
    gap: '6px',
    marginTop: '8px',
    padding: '5px 9px',
    borderRadius: '999px',
    color,
    backgroundColor: `${color}1A`,
    fontSize: '10px',
    fontFamily: AppBoldFontFamily,
  });
  const statusDot = document.createElement('span');
  Object.assign(statusDot.style, {
    width: '7px',
    height: '7px',
    flex: '0 0 7px',
    borderRadius: '50%',
    backgroundColor: color,
  });
  status.append(statusDot, document.createTextNode(incidentStatusLabel(incident.status)));
  card.append(status);

  const location = document.createElement('div');
  location.textContent = formatIncidentMapLocation(incident.location);
  Object.assign(location.style, {
    marginTop: '8px',
    color: '#52616B',
    fontSize: '11px',
    lineHeight: '16px',
    overflowWrap: 'anywhere',
  });
  card.append(location);

  if (onNavigate) {
    const navigateButton = document.createElement('button');
    navigateButton.type = 'button';
    navigateButton.textContent = 'Navigate';
    navigateButton.setAttribute('aria-label', `Navigate to ${incident.type} incident`);
    Object.assign(navigateButton.style, {
      width: '100%',
      minHeight: '40px',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: '10px',
      border: '0',
      borderRadius: '10px',
      background: '#D45B92',
      color: '#FFFFFF',
      fontSize: '12px',
      fontFamily: AppBoldFontFamily,
      cursor: 'pointer',
    });
    navigateButton.addEventListener('click', onNavigate);
    card.append(navigateButton);
  }

  return card;
}
