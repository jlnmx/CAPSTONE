export type UserRole = 'admin' | 'resident' | 'responder';
export type AdminCategory = 'BCDRRMO' | 'CSWD';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  isSuperAdmin: boolean;
  adminCategory?: AdminCategory | null;
  firstName?: string;
  middleName?: string;
  lastName?: string;
  suffix?: string;
  position?: string;
  birthday?: string;
  sex?: string;
  mobileNumber?: string;
  currentAddress?: string;
  profilePicture?: string | null;
}

export interface IncidentRecord {
  id: string;
  type: string;
  description: string;
  location: string;
  createdAt: string;
  status: string;
  syncStatus: string;
  latitude?: number | null;
  longitude?: number | null;
  severity?: string;
  actionNotes?: string;
  responsePeople?: string;
  responseOrganizations?: string;
  responseEtaMinutes?: number | null;
  responseNotes?: string;
  photoCount?: number;
  responsePhotoCount?: number;
  photoUris?: string[];
  responsePhotoUris?: string[];
  reporterName?: string;
  reporterContact?: string;
  reporterPicture?: string | null;
  statusHistory?: IncidentStatusEvent[];
}

export interface IncidentStatusEvent {
  status: string;
  at: string;
  actorName?: string;
}

export interface IncidentPhotos {
  photoUris: string[];
  responsePhotoUris: string[];
}

export interface EvacueeRecord {
  id: string;
  displayName: string;
  age: number | null;
  barangay: string;
  contactNumber: string;
  centerName: string;
  status: string;
  createdAt: string;
  profilePicture?: string | null;
}

export interface CenterRecord {
  id: string;
  name: string;
  location: string;
  capacity: number;
  currentOccupancy: number;
  status: 'available' | 'limited' | 'full' | 'closed';
  coordinatorName: string;
  contactNumber: string;
  notes: string;
  latitude?: number | null;
  longitude?: number | null;
}

export interface EvacuationHouseholdMemberInput {
  firstName?: string;
  middleName?: string;
  lastName?: string;
  name?: string;
  relationship: string;
  age?: number | null;
  sex?: 'Male' | 'Female' | null;
  contactNumber?: string;
}

export interface EvacuationRegistrationInput {
  residentUserId?: string | null;
  centerId: string;
  firstName: string;
  middleName?: string | null;
  lastName: string;
  age: number;
  sex: 'Female' | 'Male' | 'Other';
  contactNumber?: string | null;
  address: string;
  householdSize: number;
  members: EvacuationHouseholdMemberInput[];
}

export interface EvacuationRegistrationMemberRecord {
  id: string;
  name: string;
  relationship: string;
  age: number | null;
  sex: string;
  contact_number: string;
  status: string;
}

export interface EvacuationRegistrationRecord {
  id: string;
  center_id: string;
  verification_code: string | null;
  status: 'registered' | 'checked_in' | 'evacuated' | 'released';
  registered_at: string;
  checked_in_at: string | null;
  first_name: string;
  middle_name: string | null;
  last_name: string;
  age: number;
  sex: string;
  contact_number: string;
  address: string;
  household_size: number;
  resident_name: string | null;
  resident_profile_picture: string | null;
  center_name: string;
  center_location: string;
  members: EvacuationRegistrationMemberRecord[];
}

export interface AdminSnapshot {
  incidents: IncidentRecord[];
  evacuees: EvacueeRecord[];
  centers: CenterRecord[];
  activePersonnel: number;
  source: 'remote' | 'unavailable';
}

export interface ActiveResponderRecord {
  id: string;
  name: string;
  responder_organization?: string | null;
  responder_barangay?: string | null;
}

export interface IncidentAssignment {
  incident_id: string;
  responder_id: string;
  name: string;
  responder_organization?: string | null;
  status: 'in_progress';
  created_at: string;
}

export interface UserRecord {
  id: string;
  name: string;
  email: string;
  role: 'Responder' | 'Resident' | 'Administrator';
  status: 'Active' | 'Inactive' | 'Pending';
  isSuperAdmin?: boolean;
  adminCategory?: AdminCategory | null;
  responderType?: 'Official' | 'Volunteer' | null;
  responderOrganization?: string | null;
  responderBarangay?: string | null;
  hasVerificationDocument?: boolean;
  birthday?: string;
  sex?: 'Male' | 'Female' | 'Other' | null;
  mobileNumber?: string;
  currentAddress?: string;
  profilePicture?: string | null;
  householdMembers?: EvacuationHouseholdMemberInput[];
  createdAt: string;
  updatedAt: string;
}

export interface UserInput {
  name: string;
  email: string;
  role: UserRecord['role'];
  status: UserRecord['status'];
  birthday?: string;
  mobileNumber?: string;
  currentAddress?: string;
  password?: string;
  isSuperAdmin?: boolean;
  adminCategory?: AdminCategory | null;
}

export interface LogRecord {
  id: number;
  action: string;
  entity_type: string;
  entity_id?: string;
  details: string;
  status: string;
  created_at: string;
  actor_name: string;
}