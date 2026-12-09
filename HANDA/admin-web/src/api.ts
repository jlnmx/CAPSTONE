import type { ActiveResponderRecord, AdminCategory, AdminSnapshot, CenterRecord, EvacuationRegistrationInput, EvacuationRegistrationRecord, EvacueeRecord, IncidentAssignment, IncidentPhotos, IncidentRecord, IncidentStatusEvent, LogRecord, UserInput, UserRecord } from './types';

const API_BASE = (import.meta.env.VITE_API_URL?.trim() || 'http://localhost:8000').replace(/\/$/, '');
export const ACCESS_TOKEN_KEY = 'handa.accessToken';

let onUnauthorized: () => void = () => undefined;

function normalizePhotoCount(value: unknown, fallback: number) {
  if (value == null) return fallback;
  const count = typeof value === 'number' ? value : Number(value);
  if (!Number.isSafeInteger(count) || count < 0) throw new Error('The incident service returned an invalid photo count.');
  return count;
}

export function setUnauthorizedHandler(handler: () => void) {
  onUnauthorized = handler;
}

export function clearAccessToken() {
  sessionStorage.removeItem(ACCESS_TOKEN_KEY);
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  const token = sessionStorage.getItem(ACCESS_TOKEN_KEY);
  if (token) headers.set('Authorization', `Bearer ${token}`);

  const response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (response.status === 401 && token) {
    clearAccessToken();
    onUnauthorized();
  }
  if (!response.ok) {
    const result = await response.json().catch(() => ({})) as { detail?: unknown };
    const message = Array.isArray(result.detail)
      ? result.detail.map((issue: { msg?: string }) => issue.msg || 'Invalid value').join(' ')
      : typeof result.detail === 'string' ? result.detail : `Request failed (${response.status}).`;
    throw new Error(message);
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

function normalizeIncident(record: Record<string, any>): IncidentRecord {
  const photoUris = (Array.isArray(record.photoUris ?? record.photo_uris) ? (record.photoUris ?? record.photo_uris) : []).filter((uri: unknown) => typeof uri === 'string' && uri);
  const responsePhotoUris = (Array.isArray(record.responsePhotoUris ?? record.response_photo_uris) ? (record.responsePhotoUris ?? record.response_photo_uris) : []).filter((uri: unknown) => typeof uri === 'string' && uri);
  return {
    id: String(record.id),
    type: record.type || 'Incident',
    description: record.description || '',
    location: record.location ?? record.location_text ?? '',
    createdAt: record.createdAt ?? record.created_at ?? '',
    status: record.status || 'acknowledged',
    syncStatus: record.syncStatus ?? record.sync_status ?? 'synced',
    latitude: record.latitude ?? null,
    longitude: record.longitude ?? null,
    severity: record.severity || 'medium',
    actionNotes: record.actionNotes ?? record.action_notes ?? '',
    responsePeople: record.responsePeople ?? record.response_people ?? '',
    responseOrganizations: record.responseOrganizations ?? record.response_organizations ?? '',
    responseEtaMinutes: record.responseEtaMinutes ?? record.response_eta_minutes ?? null,
    responseNotes: record.responseNotes ?? record.response_notes ?? '',
    photoCount: normalizePhotoCount(record.photoCount ?? record.photo_count, photoUris.length),
    responsePhotoCount: normalizePhotoCount(record.responsePhotoCount ?? record.response_photo_count, responsePhotoUris.length),
    photoUris,
    responsePhotoUris,
    statusHistory: normalizeIncidentStatusHistory(record.statusHistory ?? record.status_history),
  };
}

function normalizeIncidentStatusHistory(value: unknown): IncidentStatusEvent[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item: unknown) => {
    if (!item || typeof item !== 'object') return [];
    const event = item as Record<string, unknown>;
    if (typeof event.status !== 'string' || typeof event.at !== 'string') return [];
    const actorName = event.actorName ?? event.actor_name;
    return [{
      status: event.status,
      at: event.at,
      actorName: typeof actorName === 'string' ? actorName : undefined,
    }];
  });
}

function normalizeEvacuee(record: Record<string, any>): EvacueeRecord {
  const displayName = record.displayName
    ?? [record.firstName ?? record.first_name, record.middleName ?? record.middle_name, record.lastName ?? record.last_name].filter(Boolean).join(' ');
  const parsedAge = record.age == null || record.age === '' ? null : Number(record.age);
  return {
    id: String(record.id),
    displayName: displayName || 'Unnamed evacuee',
    age: parsedAge != null && Number.isFinite(parsedAge) ? parsedAge : null,
    barangay: record.barangay || record.address || '',
    contactNumber: record.contactNumber ?? record.contact_number ?? '',
    centerName: record.centerName ?? record.center_name ?? '',
    status: record.status ?? record.syncStatus ?? record.sync_status ?? 'registered',
    createdAt: record.createdAt ?? record.created_at ?? record.registered_at ?? '',
    profilePicture: record.profilePicture ?? null,
  };
}

function normalizeCenter(record: Record<string, any>): CenterRecord {
  return {
    id: String(record.id),
    name: record.name,
    location: record.location ?? record.location_text ?? '',
    capacity: Number(record.capacity || 0),
    currentOccupancy: Number(record.current_occupancy ?? record.currentOccupancy ?? 0),
    status: record.status || 'available',
    coordinatorName: record.coordinator_name ?? record.coordinatorName ?? '',
    contactNumber: record.contact_number ?? record.contactNumber ?? '',
    notes: record.notes || '',
    latitude: record.latitude ?? null,
    longitude: record.longitude ?? null,
  };
}

async function records<T>(path: string): Promise<T[]> {
  return apiRequest<T[]>(path);
}

export async function getCommandMapSnapshot(adminCategory?: AdminCategory | null) {
  const [incidents, centers, reporters] = await Promise.all([
    adminCategory === 'CSWD' ? Promise.resolve([]) : records<Record<string, any>>('/api/v1/incidents'),
    adminCategory === 'BCDRRMO' || adminCategory === null ? Promise.resolve([]) : records<Record<string, any>>('/api/v1/centers'),
    adminCategory === 'BCDRRMO' || adminCategory === undefined ? getReporterContacts() : Promise.resolve(new Map()),
  ]);
  return {
    incidents: incidents.map((record) => withReporter(normalizeIncident(record), reporters)),
    centers: centers.map(normalizeCenter),
  };
}

export async function getDispatchData() {
  const [incidentRows, responders, assignmentRows] = await Promise.all([
    records<Record<string, any>>('/api/v1/incidents'),
    records<ActiveResponderRecord>('/api/v1/responders/active'),
    records<IncidentAssignment>('/api/v1/incidents/responders'),
  ]);
  const assignments: Record<string, IncidentAssignment[]> = {};
  for (const assignment of assignmentRows) {
    (assignments[assignment.incident_id] ??= []).push(assignment);
  }
  return {
    incidents: incidentRows.map(normalizeIncident),
    responders,
    assignments,
  };
}

export async function getIncidentPhotos(incidentId: string): Promise<IncidentPhotos> {
  const result = await apiRequest<{ photoUris?: unknown; responsePhotoUris?: unknown }>(
    `/api/v1/incidents/${encodeURIComponent(incidentId)}/photos`,
  );
  const parseUris = (value: unknown, field: string): string[] => {
    if (!Array.isArray(value) || !value.every((uri) => typeof uri === 'string')) {
      throw new Error(`The incident photo service returned invalid ${field}.`);
    }
    return value;
  };
  return {
    photoUris: parseUris(result.photoUris, 'resident photos'),
    responsePhotoUris: parseUris(result.responsePhotoUris, 'responder photos'),
  };
}

export function dispatchIncident(incidentId: string, responderIds: string[]) {
  return apiRequest<{ incidentId: string; status: string; responders: { id: string; name: string }[] }>(
    `/api/v1/incidents/${encodeURIComponent(incidentId)}/dispatch`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ responderIds }) },
  );
}

export function updateIncidentStatus(incidentId: string, status: 'acknowledged' | 'in_progress' | 'resolved') {
  return apiRequest<void>(`/api/v1/incidents/${encodeURIComponent(incidentId)}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
}

// Contact details come from an admin/responder-only endpoint; a failure just hides them.
async function getReporterContacts() {
  try {
    const rows = await records<{ incident_id: string; name: string; mobile_number: string; profile_picture?: string | null }>('/api/v1/incidents/reporters');
    return new Map(rows.map((row) => [row.incident_id, row]));
  } catch {
    return new Map<string, { incident_id: string; name: string; mobile_number: string; profile_picture?: string | null }>();
  }
}

function withReporter(incident: IncidentRecord, reporters: Map<string, { name: string; mobile_number: string; profile_picture?: string | null }>): IncidentRecord {
  const reporter = reporters.get(incident.id);
  return reporter ? { ...incident, reporterName: reporter.name, reporterContact: reporter.mobile_number, reporterPicture: reporter.profile_picture ?? null } : incident;
}

export async function getAdminSnapshot(adminCategory?: AdminCategory | null): Promise<AdminSnapshot> {
  const scopedRequests: Array<[string, Promise<unknown[]>]> = adminCategory === null ? [] : adminCategory === 'BCDRRMO'
    ? [
      ['incidents', records<Record<string, any>>('/api/v1/incidents')],
      ['activePersonnel', records<ActiveResponderRecord>('/api/v1/responders/active')],
    ]
    : adminCategory === 'CSWD'
      ? [
        ['evacuees', records<Record<string, any>>('/api/v1/evacuees')],
        ['registrations', records<Record<string, any>>('/api/v1/evacuation-registrations')],
        ['centers', records<Record<string, any>>('/api/v1/centers')],
      ]
      : [
        ['incidents', records<Record<string, any>>('/api/v1/incidents')],
        ['evacuees', records<Record<string, any>>('/api/v1/evacuees')],
        ['registrations', records<Record<string, any>>('/api/v1/evacuation-registrations')],
        ['centers', records<Record<string, any>>('/api/v1/centers')],
        ['activePersonnel', records<ActiveResponderRecord>('/api/v1/responders/active')],
      ];
  const settled = await Promise.all(scopedRequests.map(([, request]) => Promise.allSettled([request]).then(([result]) => result)));
  const resultByKey = new Map(scopedRequests.map(([key], index) => [key, settled[index]]));
  const value = <T,>(key: string): T[] => {
    const result = resultByKey.get(key);
    return result?.status === 'fulfilled' ? result.value as T[] : [];
  };
  const incidents = value<Record<string, any>>('incidents');
  const reporters = adminCategory === 'CSWD' || adminCategory === null ? new Map() : await getReporterContacts();
  const registrations = value<Record<string, any>>('registrations');
  const registeredPeople = registrations.flatMap((registration) => {
    const shared = {
      barangay: registration.address || '',
      centerName: registration.center_name || '',
      status: registration.status || 'registered',
      createdAt: registration.registered_at || '',
    };
    const head = normalizeEvacuee({
      ...shared,
      id: `${registration.id}:head`,
      displayName: [registration.first_name, registration.middle_name, registration.last_name].filter(Boolean).join(' '),
      age: registration.age,
      contact_number: registration.contact_number,
      profilePicture: registration.resident_profile_picture ?? null,
    });
    const members = Array.isArray(registration.members) ? registration.members.map((member: Record<string, any>) => normalizeEvacuee({
      ...shared,
      id: `${registration.id}:member:${member.id}`,
      displayName: member.name,
      age: member.age,
    })) : [];
    return [head, ...members];
  });
  return {
    incidents: incidents.map((record) => withReporter(normalizeIncident(record), reporters)),
    evacuees: [...value<Record<string, any>>('evacuees').map(normalizeEvacuee), ...registeredPeople],
    centers: value<Record<string, any>>('centers').map(normalizeCenter),
    activePersonnel: value<ActiveResponderRecord>('activePersonnel').length,
    source: settled.every((result) => result.status === 'fulfilled') ? 'remote' : 'unavailable',
  };
}

export async function getCenters() {
  return (await records<Record<string, any>>('/api/v1/centers')).map(normalizeCenter);
}

export function createCenter(input: Omit<CenterRecord, 'id' | 'currentOccupancy' | 'status'>) {
  return apiRequest<CenterRecord>('/api/v1/centers', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
}

export function updateCenterCapacity(id: string, capacity: number) {
  return apiRequest<CenterRecord>(`/api/v1/centers/${encodeURIComponent(id)}`, {
    method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ capacity }),
  });
}

export function updateCenter(id: string, input: Omit<CenterRecord, 'id' | 'currentOccupancy'>) {
  return apiRequest<CenterRecord>(`/api/v1/centers/${encodeURIComponent(id)}`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
}

export function createEvacuationRegistration(input: EvacuationRegistrationInput) {
  return apiRequest<{ id: string; status: string; centerId: string; residentUserId: string | null; verificationCode: string }>('/api/v1/evacuation-registrations', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input),
  });
}

export function getCenterEvacuationRegistrations(centerId: string) {
  const query = new URLSearchParams({ center_id: centerId, include_released: 'true' });
  return records<EvacuationRegistrationRecord>(`/api/v1/evacuation-registrations?${query.toString()}`);
}

export function updateEvacuationRegistrationStatus(registrationId: string, status: 'released') {
  return apiRequest<void>(`/api/v1/evacuation-registrations/${encodeURIComponent(registrationId)}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
}

export async function getUsers(options: { includeHouseholdMembers?: boolean } = {}) {
  const query = options.includeHouseholdMembers ? '?includeHouseholdMembers=true' : '';
  const users = await records<Record<string, any>>(`/api/v1/users${query}`);
  return users.map((user): UserRecord => ({
    id: String(user.id), name: user.name, email: user.email, role: user.role, status: user.status,
    isSuperAdmin: Boolean(user.is_superadmin ?? user.isSuperAdmin),
    adminCategory: user.admin_category ?? user.adminCategory ?? null,
    responderType: user.responder_type ?? user.responderType ?? null,
    responderOrganization: user.responder_organization ?? user.responderOrganization ?? null,
    responderBarangay: user.responder_barangay ?? user.responderBarangay ?? null,
    hasVerificationDocument: Boolean(user.has_verification_document ?? user.hasVerificationDocument),
    birthday: user.birthday, sex: user.sex, mobileNumber: user.mobile_number ?? user.mobileNumber,
    currentAddress: user.current_address ?? user.currentAddress,
    profilePicture: user.profile_picture ?? null,
    householdMembers: Array.isArray(user.household_members) ? user.household_members : undefined,
    createdAt: user.createdAt ?? user.created_at ?? '', updatedAt: user.updatedAt ?? user.updated_at ?? '',
  }));
}

export type ResponderVerificationDocument = {
  fileName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  base64: string;
  faceFileName: string | null;
  faceMimeType: 'image/jpeg' | 'image/png' | 'image/webp' | null;
  faceBase64: string | null;
  responderType: 'Official' | 'Volunteer' | null;
};

export function getResponderVerificationDocument(userId: string) {
  return apiRequest<ResponderVerificationDocument>(`/api/v1/users/${encodeURIComponent(userId)}/verification-document`);
}

export function reviewResponderApplication(userId: string, decision: 'approved' | 'rejected') {
  return apiRequest<void>(`/api/v1/users/${encodeURIComponent(userId)}/responder-application`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision }),
  });
}

export function createUser(input: UserInput) {
  return apiRequest<UserRecord>('/api/v1/users', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
}

export function updateUser(id: string, input: Partial<UserInput>) {
  return apiRequest<UserRecord>(`/api/v1/users/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
}

export function getLogs(category: 'sync' | 'audit') {
  return records<LogRecord>(`/api/v1/logs/${category}`);
}