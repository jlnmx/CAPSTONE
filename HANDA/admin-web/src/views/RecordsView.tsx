import React, { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownUp, CalendarDays, Check, ChevronLeft, ChevronRight, Download, Mail, MapPin, Phone, Plus, Search, SlidersHorizontal, Trash2, UserRoundPlus, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { createEvacuationRegistration, getAdminSnapshot, getCenters, getIncidentPhotos, getUsers } from '../api';
import type { AdminSnapshot, CenterRecord, EvacuationHouseholdMemberInput, EvacuationRegistrationInput, EvacueeRecord, IncidentPhotos, IncidentRecord, UserRecord } from '../types';
import { EmptyState, InlineNotice, LoadingState, PageHeading } from '../components/UI';
import { useAuth } from '../auth';
import { buildCsv, buildIncidentCsv, downloadReportFile } from '../reports';
import { useIncidentUpdates } from '../responderLive';

const emptySnapshot: AdminSnapshot = { incidents: [], evacuees: [], centers: [], activePersonnel: 0, source: 'unavailable' };
type RecordPeriod = 'all' | 'week' | 'month' | 'year';

function startOfPeriod(period: RecordPeriod, now: Date) {
  if (period === 'all') return null;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period === 'week') start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  if (period === 'month') start.setDate(1);
  if (period === 'year') {
    start.setMonth(0);
    start.setDate(1);
  }
  return start;
}

function inPeriod(value: string, start: Date | null, now: Date) {
  if (start === null) return true;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) && timestamp >= start.getTime() && timestamp <= now.getTime();
}

export default function RecordsView({ mode }: { mode: 'all' | 'incidents' | 'evacuees' }) {
  const { user } = useAuth();
  const [data, setData] = useState(emptySnapshot);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'incidents' | 'evacuees'>(mode === 'evacuees' ? 'evacuees' : 'incidents');
  const [period, setPeriod] = useState<RecordPeriod>('all');
  const [addEvacueeOpen, setAddEvacueeOpen] = useState(false);

  const refresh = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      setData(await getAdminSnapshot(user?.isSuperAdmin ? undefined : user?.adminCategory ?? null));
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Records could not be loaded.');
    } finally {
      if (!quiet) setLoading(false);
    }
  }, [user?.id, user?.adminCategory, user?.isSuperAdmin]);
  useEffect(() => { void refresh(); }, [refresh]);
  useIncidentUpdates(
    () => refresh(true),
    mode === 'incidents' || (mode === 'all' && tab === 'incidents'),
  );
  useEffect(() => {
    if (mode === 'evacuees') setTab('evacuees');
    else if (mode === 'incidents') setTab('incidents');
  }, [mode]);

  const incidents = useMemo(() => {
    const now = new Date();
    const start = startOfPeriod(period, now);
    const normalizedQuery = query.trim().toLowerCase();
    return data.incidents.filter((row) => inPeriod(row.createdAt, start, now)
      && `${row.type} ${row.description} ${row.location} ${row.status}`.toLowerCase().includes(normalizedQuery));
  }, [data.incidents, period, query]);
  const evacuees = useMemo(() => {
    const now = new Date();
    const start = startOfPeriod(period, now);
    const normalizedQuery = query.trim().toLowerCase();
    return data.evacuees.filter((row) => inPeriod(row.createdAt, start, now)
      && `${row.displayName} ${row.barangay} ${row.centerName} ${row.status}`.toLowerCase().includes(normalizedQuery));
  }, [data.evacuees, period, query]);
  const visibleCount = tab === 'incidents' ? incidents.length : evacuees.length;
  const exportRecords = () => {
    if (tab === 'incidents') {
      downloadReportFile('handa-incidents.csv', buildIncidentCsv(incidents), 'text/csv;charset=utf-8');
      return;
    }
    const rows: unknown[][] = [
      ['Name', 'Age', 'Barangay / address', 'Center', 'Status', 'Registered at'],
      ...evacuees.map((row) => [row.displayName, row.age, row.barangay, row.centerName, row.status, row.createdAt]),
    ];
    downloadReportFile('handa-evacuees.csv', buildCsv(rows), 'text/csv;charset=utf-8');
  };

  return <div className="page-content records-page">
    <PageHeading eyebrow={tab === 'incidents' ? 'FIELD RESPONSE' : 'COMMUNITY RECORDS'} title={mode === 'evacuees' ? 'Evacuee directory' : mode === 'incidents' ? 'Incident records' : 'Operations records'} description="Search, review, and export records assigned to your department." action={<div className="heading-actions">{(mode === 'evacuees' || mode === 'all' && tab === 'evacuees') && <button className="button-primary" onClick={() => setAddEvacueeOpen(true)}><Plus size={16} /> Add household</button>}<button className="button-secondary" onClick={exportRecords} disabled={loading}><Download size={16} /> {tab === 'incidents' ? 'Export detailed CSV' : 'Export CSV'}</button></div>} />
    {error && <InlineNotice onRetry={() => void refresh()}>{error}</InlineNotice>}
    <section className="surface-panel records-panel">
      <div className="records-toolbar">
        {mode === 'all' && <div className="segmented-control records-tabs" role="tablist">{(['incidents', 'evacuees'] as const).map((item) => <button key={item} role="tab" aria-selected={tab === item} className={tab === item ? 'segment-active' : ''} onClick={() => setTab(item)}>{item === 'incidents' ? 'Incidents' : 'Evacuees'}<span className="segment-count">{item === 'incidents' ? incidents.length : evacuees.length}</span></button>)}</div>}
        <label className="search-field"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={tab === 'incidents' ? 'Search incidents or locations' : 'Search evacuees, barangay, or center'} /><kbd>/</kbd></label>
        <div className="records-toolbar-end">
          <CalendarDays size={16} aria-hidden="true" />
          <div className="segmented-control records-period-control" role="group" aria-label="Filter records by time period">
            {([{ value: 'all', label: 'All time' }, { value: 'week', label: 'Week' }, { value: 'month', label: 'Month' }, { value: 'year', label: 'Year' }] as const).map(({ value, label }) => <button type="button" key={value} aria-pressed={period === value} className={period === value ? 'segment-active' : ''} onClick={() => setPeriod(value)}>{label}</button>)}
          </div>
          <span className="results-count" aria-live="polite">{visibleCount} records</span>
        </div>
      </div>
      {loading ? <LoadingState label="Loading HANDA records" /> : tab === 'incidents' ? <IncidentTable rows={incidents} filtered={Boolean(query.trim() || period !== 'all')} /> : <EvacueeTable rows={evacuees} filtered={Boolean(query.trim() || period !== 'all')} />}
    </section>
    {addEvacueeOpen && <AddEvacueeModal onClose={() => setAddEvacueeOpen(false)} onCreated={async () => { await refresh(); }} />}
  </div>;
}

type HouseholdDraft = { name: string; relationship: string; age: string; sex: '' | 'Male' | 'Female'; contactNumber: string };
const emptyMember: HouseholdDraft = { name: '', relationship: '', age: '', sex: '', contactNumber: '' };

function getResidentAge(birthday?: string) {
  if (!birthday) return '';
  const date = new Date(`${birthday.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return '';
  const today = new Date();
  let age = today.getFullYear() - date.getFullYear();
  if (today.getMonth() < date.getMonth() || (today.getMonth() === date.getMonth() && today.getDate() < date.getDate())) age -= 1;
  return age >= 0 && age <= 150 ? String(age) : '';
}

export function AddEvacueeModal({ onClose, onCreated, initialCenterId }: { onClose: () => void; onCreated: () => Promise<void>; initialCenterId?: string }) {
  const [centers, setCenters] = useState<CenterRecord[]>([]);
  const [residents, setResidents] = useState<UserRecord[]>([]);
  const [loadingOptions, setLoadingOptions] = useState(true);
  const [optionsError, setOptionsError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [centerId, setCenterId] = useState(initialCenterId ?? '');
  const [residentUserId, setResidentUserId] = useState('');
  const [centerQuery, setCenterQuery] = useState('');
  const [centerFilter, setCenterFilter] = useState<'all' | 'many-spaces' | 'few-spaces'>('all');
  const [centerSort, setCenterSort] = useState<'name' | 'spaces'>('name');
  const [residentQuery, setResidentQuery] = useState('');
  const [residentFilter, setResidentFilter] = useState<'all' | 'email' | 'phone'>('all');
  const [residentSort, setResidentSort] = useState<'name' | 'email'>('name');
  const [firstName, setFirstName] = useState('');
  const [middleName, setMiddleName] = useState('');
  const [lastName, setLastName] = useState('');
  const [age, setAge] = useState('');
  const [sex, setSex] = useState<'' | 'Female' | 'Male' | 'Other'>('Female');
  const [contactNumber, setContactNumber] = useState('');
  const [address, setAddress] = useState('');
  const [members, setMembers] = useState<HouseholdDraft[]>([]);
  const [verificationReceipt, setVerificationReceipt] = useState<{ code: string; centerName: string } | null>(null);

  useEffect(() => {
    let active = true;
    void Promise.all([getCenters(), getUsers({ includeHouseholdMembers: true })])
      .then(([centerRows, userRows]) => {
        if (!active) return;
        const activeCenters = centerRows.filter((center) => center.status !== 'closed' && center.status !== 'full' && center.currentOccupancy < center.capacity);
        setCenters(activeCenters);
        setCenterId(activeCenters.find((center) => center.id === initialCenterId)?.id ?? activeCenters[0]?.id ?? '');
        setResidents(userRows.filter((user) => user.role === 'Resident' && user.status === 'Active'));
        setOptionsError('');
      })
      .catch((cause) => {
        if (active) setOptionsError(cause instanceof Error ? cause.message : 'Centers and Resident accounts could not be loaded.');
      })
      .finally(() => { if (active) setLoadingOptions(false); });
    return () => { active = false; };
  }, [initialCenterId]);

  const filteredCenters = useMemo(() => centers
    .filter((center) => !initialCenterId || center.id === initialCenterId)
    .filter((center) => `${center.name} ${center.location}`.toLowerCase().includes(centerQuery.trim().toLowerCase()))
    .filter((center) => {
      const spaces = Math.max(0, center.capacity - center.currentOccupancy);
      return centerFilter === 'all' || (centerFilter === 'many-spaces' ? spaces >= 20 : spaces < 20);
    })
    .sort((left, right) => centerSort === 'name'
      ? left.name.localeCompare(right.name)
      : (right.capacity - right.currentOccupancy) - (left.capacity - left.currentOccupancy)), [centers, centerQuery, centerFilter, centerSort]);

  const filteredResidents = useMemo(() => residents
    .filter((resident) => `${resident.name} ${resident.email} ${resident.mobileNumber ?? ''} ${resident.currentAddress ?? ''}`.toLowerCase().includes(residentQuery.trim().toLowerCase()))
    .filter((resident) => residentFilter === 'all'
      || (residentFilter === 'email' ? Boolean(resident.email) : Boolean(resident.mobileNumber)))
    .sort((left, right) => residentSort === 'name'
      ? left.name.localeCompare(right.name)
      : left.email.localeCompare(right.email)), [residents, residentQuery, residentFilter, residentSort]);

  const updateMember = (index: number, patch: Partial<HouseholdDraft>) => {
    setMembers((current) => current.map((member, memberIndex) => memberIndex === index ? { ...member, ...patch } : member));
  };

  const selectResident = (resident: UserRecord) => {
    const nameParts = resident.name.trim().split(/\s+/).filter(Boolean);
    setResidentUserId(resident.id);
    setFirstName(nameParts[0] ?? '');
    setMiddleName(nameParts.length > 2 ? nameParts.slice(1, -1).join(' ') : '');
    setLastName(nameParts.length > 1 ? nameParts[nameParts.length - 1] : '');
    setAge(getResidentAge(resident.birthday));
    setSex(resident.sex === 'Male' || resident.sex === 'Female' || resident.sex === 'Other' ? resident.sex : '');
    setContactNumber(resident.mobileNumber ?? '');
    setAddress(resident.currentAddress ?? '');
    setMembers((resident.householdMembers ?? []).map((member) => ({
      name: member.name?.trim() || [member.firstName, member.middleName, member.lastName].filter(Boolean).join(' '),
      relationship: member.relationship,
      age: member.age == null ? '' : String(member.age),
      sex: member.sex === 'Male' || member.sex === 'Female' ? member.sex : '',
      contactNumber: member.contactNumber ?? '',
    })));
  };

  const selectWalkIn = () => {
    setResidentUserId('');
    setFirstName('');
    setMiddleName('');
    setLastName('');
    setAge('');
    setSex('Female');
    setContactNumber('');
    setAddress('');
    setMembers([]);
  };

  const linkedResident = residents.find((resident) => resident.id === residentUserId);
  const missingResidentFields = linkedResident ? [
    !firstName.trim() ? 'first name' : '',
    !lastName.trim() ? 'last name' : '',
    !age.trim() ? 'age' : '',
    !sex ? 'sex' : '',
    !address.trim() ? 'home address' : '',
  ].filter(Boolean) : [];

  async function submit(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (!centerId) throw new Error('Choose an evacuation center with available capacity.');
      if (!firstName.trim() || !lastName.trim() || !address.trim()) throw new Error('Enter the evacuee’s name and address.');
      const parsedAge = Number(age);
      if (!Number.isInteger(parsedAge) || parsedAge < 0 || parsedAge > 150) throw new Error('Enter a valid age between 0 and 150.');
      if (!sex) throw new Error('Choose a sex for the evacuee.');
      if (members.some((member) => !member.name.trim() || !member.relationship.trim())) {
        throw new Error('Enter a name and relationship for each household member.');
      }
      const payload: EvacuationRegistrationInput = {
        residentUserId: residentUserId || null,
        centerId,
        firstName: firstName.trim(),
        middleName: middleName.trim() || null,
        lastName: lastName.trim(),
        age: parsedAge,
        sex,
        contactNumber: contactNumber.trim() || null,
        address: address.trim(),
        householdSize: members.length + 1,
        members: members.map((member): EvacuationHouseholdMemberInput => ({
          name: member.name.trim(),
          relationship: member.relationship.trim(),
          age: member.age.trim() ? Number(member.age) : null,
          sex: member.sex || null,
          contactNumber: member.contactNumber.trim(),
        })),
      };
      const created = await createEvacuationRegistration(payload);
      setVerificationReceipt({
        code: created.verificationCode,
        centerName: centers.find((center) => center.id === created.centerId)?.name ?? 'the assigned evacuation center',
      });
      await onCreated();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The household could not be added.');
    } finally {
      setSaving(false);
    }
  }

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onClose(); }}>
    <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="add-evacuee-title">
      <div className="modal-heading"><div><p className="eyebrow">CENTER MANAGEMENT</p><h2 id="add-evacuee-title">{verificationReceipt ? 'Household registered' : 'Add evacuee household'}</h2></div><button className="icon-button" onClick={onClose} disabled={saving} aria-label="Close">×</button></div>
      {verificationReceipt ? <div className="evacuation-verification-receipt">
        <div className="attention-icon attention-green"><Check size={19} /></div>
        <h3>Give this verification code to the household</h3>
        <p>Personnel can search this code and compare the registered household roster at {verificationReceipt.centerName}.</p>
        <strong className="evacuation-verification-code" aria-label={`Household verification code ${verificationReceipt.code}`}>{verificationReceipt.code}</strong>
        <p className="cell-subtitle">The linked Resident can also find this code in HANDA under My evacuation status.</p>
        <div className="modal-actions"><button type="button" className="button-primary" onClick={onClose}>Done</button></div>
      </div> : loadingOptions ? <div className="loading-state"><span className="loader" /><span>Loading centers and Resident accounts</span></div> : optionsError ? <InlineNotice tone="error">{optionsError}</InlineNotice> : <form className="form-grid" onSubmit={(event) => void submit(event)}>
        {!centers.length && <div className="form-field-wide"><InlineNotice tone="error">There are no open evacuation centers with remaining capacity. Update a center before adding this household.</InlineNotice></div>}
        <div className="form-field form-field-wide"><span>Assign to center *</span>
          {centerId && <div className="picker-selection"><MapPin size={16} /><span><strong>{centers.find((center) => center.id === centerId)?.name}</strong><small>{Math.max(0, (centers.find((center) => center.id === centerId)?.capacity ?? 0) - (centers.find((center) => center.id === centerId)?.currentOccupancy ?? 0))} spaces currently available</small></span><Check size={16} /></div>}
          {!initialCenterId && <>
          <div className="option-picker-toolbar">
            <label className="option-search"><Search size={15} /><input value={centerQuery} onChange={(event) => setCenterQuery(event.target.value)} placeholder="Search center name or location" aria-label="Search evacuation centers" /></label>
            <label className="option-control"><SlidersHorizontal size={14} /><select value={centerFilter} onChange={(event) => setCenterFilter(event.target.value as typeof centerFilter)} aria-label="Filter centers"><option value="all">Any capacity</option><option value="many-spaces">20+ spaces</option><option value="few-spaces">Under 20</option></select></label>
            <label className="option-control"><ArrowDownUp size={14} /><select value={centerSort} onChange={(event) => setCenterSort(event.target.value as typeof centerSort)} aria-label="Sort centers"><option value="name">Name A–Z</option><option value="spaces">Most spaces</option></select></label>
          </div>
          <div className="option-picker-list" role="listbox" aria-label="Available evacuation centers">
            {filteredCenters.map((center) => {
              const spaces = Math.max(0, center.capacity - center.currentOccupancy);
              const selected = centerId === center.id;
              return <button type="button" key={center.id} role="option" aria-selected={selected} className={`option-picker-item ${selected ? 'option-picker-item-selected' : ''}`} onClick={() => setCenterId(center.id)}>
                <MapPin size={17} /><span><strong>{center.name}</strong><small>{center.location || 'Location not specified'}</small></span><span className="option-capacity">{spaces} {spaces === 1 ? 'space' : 'spaces'}</span>{selected && <Check size={16} />}
              </button>;
            })}
            {!filteredCenters.length && <div className="option-empty">No centers match these search and filter options.</div>}
          </div>
          <small className="option-result-count">Showing {filteredCenters.length} of {centers.length} available centers</small>
          </>}
        </div>
        <div className="form-field form-field-wide"><span>Link Resident account <small>(optional)</small></span>
          <button type="button" className={`resident-link-choice ${!residentUserId ? 'resident-link-choice-selected' : ''}`} onClick={selectWalkIn} aria-pressed={!residentUserId}>
            <UserRoundPlus size={17} /><span><strong>Walk-in / no account</strong><small>Record this household without linking a HANDA account</small></span>{!residentUserId && <Check size={16} />}
          </button>
          <div className="option-picker-toolbar">
            <label className="option-search"><Search size={15} /><input value={residentQuery} onChange={(event) => setResidentQuery(event.target.value)} placeholder="Search resident name, email, phone, or address" aria-label="Search Resident accounts" /></label>
            <label className="option-control"><SlidersHorizontal size={14} /><select value={residentFilter} onChange={(event) => setResidentFilter(event.target.value as typeof residentFilter)} aria-label="Filter Resident accounts"><option value="all">All accounts</option><option value="email">Has email</option><option value="phone">Has phone</option></select></label>
            <label className="option-control"><ArrowDownUp size={14} /><select value={residentSort} onChange={(event) => setResidentSort(event.target.value as typeof residentSort)} aria-label="Sort Resident accounts"><option value="name">Name A–Z</option><option value="email">Email A–Z</option></select></label>
          </div>
          <div className="option-picker-list resident-option-list" role="listbox" aria-label="Active Resident accounts">
            {filteredResidents.map((resident) => {
              const selected = residentUserId === resident.id;
              return <button type="button" key={resident.id} role="option" aria-selected={selected} className={`option-picker-item ${selected ? 'option-picker-item-selected' : ''}`} onClick={() => selectResident(resident)}>
                <ResidentOptionAvatar resident={resident} />
                <span><strong>{resident.name}</strong><small><Mail size={12} /> {resident.email || 'No email'}{resident.mobileNumber && <><span className="option-meta-separator">·</span><Phone size={12} /> {resident.mobileNumber}</>}</small></span>
                {selected && <Check size={16} />}
              </button>;
            })}
            {!filteredResidents.length && <div className="option-empty">No active Resident accounts match these search and filter options.</div>}
          </div>
          <small className="option-result-count">Showing {filteredResidents.length} of {residents.length} active Resident accounts</small>
        </div>
        {linkedResident && <div className="resident-linked-summary form-field-wide">
          <ResidentOptionAvatar resident={linkedResident} />
          <span><strong>{linkedResident.name}</strong><small>Resident account linked · registration details filled from profile</small></span>
          <Check size={16} />
        </div>}
        {(!linkedResident || missingResidentFields.length > 0) && <>
          {linkedResident && <div className="form-field-wide"><InlineNotice>Complete the missing details{missingResidentFields.length ? `: ${missingResidentFields.join(', ')}.` : '.'}</InlineNotice></div>}
          {(!linkedResident || !firstName.trim()) && <Field label="First name" value={firstName} onChange={setFirstName} required />}
          {!linkedResident && <Field label="Middle name" value={middleName} onChange={setMiddleName} />}
          {(!linkedResident || !lastName.trim()) && <Field label="Last name" value={lastName} onChange={setLastName} required />}
          {(!linkedResident || !age.trim()) && <Field label="Age" value={age} onChange={setAge} type="number" min="0" max="150" required />}
          {(!linkedResident || !sex) && <label className="form-field"><span>Sex *</span><select value={sex} onChange={(event) => setSex(event.target.value as typeof sex)}><option value="">Select sex</option><option>Female</option><option>Male</option><option>Other</option></select></label>}
          {!linkedResident && <Field label="Contact number" value={contactNumber} onChange={setContactNumber} />}
          {(!linkedResident || !address.trim()) && <Field label="Home address" value={address} onChange={setAddress} required wide />}
        </>}

        <div className="form-field-wide household-form-heading">
          <div><strong>Household members</strong><small>{members.length + 1} people in this household; center occupancy updates as soon as the household is added.</small></div>
          <button type="button" className="button-secondary" onClick={() => setMembers((current) => current.length < 20 ? [...current, { ...emptyMember }] : current)} disabled={members.length >= 20}><UserRoundPlus size={15} /> Add member</button>
        </div>
        {members.map((member, index) => <div className="form-field-wide household-member-form" key={index}>
          <div className="household-member-title"><strong>Member {index + 1}</strong><button type="button" className="text-button" onClick={() => setMembers((current) => current.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Remove household member ${index + 1}`}><Trash2 size={14} /> Remove</button></div>
          <Field label="Full name" value={member.name} onChange={(name) => updateMember(index, { name })} required />
          <Field label="Relationship" value={member.relationship} onChange={(relationship) => updateMember(index, { relationship })} placeholder="Child, spouse, parent" required />
          <Field label="Age" value={member.age} onChange={(value) => updateMember(index, { age: value })} type="number" min="0" max="150" />
          <label className="form-field"><span>Sex</span><select value={member.sex} onChange={(event) => updateMember(index, { sex: event.target.value as HouseholdDraft['sex'] })}><option value="">Not specified</option><option>Female</option><option>Male</option></select></label>
          <Field label="Contact number" value={member.contactNumber} onChange={(contact) => updateMember(index, { contactNumber: contact })} />
        </div>)}
        <div className="form-field-wide"><InlineNotice>Adding this household marks them as evacuated to this center and immediately updates its occupancy. The linked Resident, if selected, will receive a notification.</InlineNotice></div>
        {error && <div className="form-field-wide"><InlineNotice tone="error">{error}</InlineNotice></div>}
        <div className="modal-actions form-field-wide"><button type="button" className="button-secondary" onClick={onClose} disabled={saving}>Cancel</button><button type="submit" className="button-primary" disabled={saving || !centers.length}>{saving && <span className="button-spinner" />}Register as evacuated</button></div>
      </form>}
    </section>
  </div>;
}

function ResidentOptionAvatar({ resident }: { resident: UserRecord }) {
  const [imageFailed, setImageFailed] = useState(false);
  const initials = resident.name.trim().split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase() || 'R';
  return <span className="resident-option-avatar">
    {resident.profilePicture && !imageFailed
      ? <img src={resident.profilePicture} alt="" onError={() => setImageFailed(true)} />
      : initials}
  </span>;
}

function Field({ label, value, onChange, required = false, type = 'text', min, max, wide = false, placeholder }: { label: string; value: string; onChange: (value: string) => void; required?: boolean; type?: string; min?: string; max?: string; wide?: boolean; placeholder?: string }) {
  return <label className={`form-field ${wide ? 'form-field-wide' : ''}`}><span>{label}{required && <i> *</i>}</span><input type={type} value={value} onChange={(event) => onChange(event.target.value)} required={required} min={min} max={max} placeholder={placeholder} /></label>;
}

function IncidentTable({ rows, filtered }: { rows: IncidentRecord[]; filtered: boolean }) {
  if (!rows.length) return <EmptyState title={filtered ? 'No matching incident records' : 'No incident records found'} detail={filtered ? 'Try another search or time period.' : 'Incident reports will appear here when they are submitted.'} />;
  return <div className="table-scroll"><table className="data-table incident-records-table">
    <thead><tr><th>Incident</th><th>Location</th><th>Reporter</th><th>Reported photos</th><th>Scene photos (responders)</th><th>Reported</th><th>Status</th><th>Sync</th></tr></thead>
    <tbody>{rows.map((row) => <tr key={row.id}>
      <td><strong>{row.type}</strong><small className="cell-subtitle">{row.description}</small></td>
      <td><span className="incident-location-cell">{row.location || 'Location unavailable'}</span></td>
      <td>{row.reporterContact ? <div className="person-cell">
        <span className="avatar avatar-table" style={row.reporterPicture ? { padding: 0, overflow: 'hidden' } : undefined}>{row.reporterPicture ? <img src={row.reporterPicture} alt={`${row.reporterName || 'Resident'} profile`} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }} /> : (row.reporterName || 'R').split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</span>
        <span><strong>{row.reporterName || 'Resident'}</strong><small className="cell-subtitle">{row.reporterContact}</small></span>
      </div> : '—'}</td>
      <td><PhotoCell incidentId={row.id} count={row.photoCount ?? row.photoUris?.length ?? 0} source="photoUris" title={`${row.type} reported`} /></td>
      <td><PhotoCell incidentId={row.id} count={row.responsePhotoCount ?? row.responsePhotoUris?.length ?? 0} source="responsePhotoUris" title={`${row.type} scene`} /></td>
      <td className="incident-date-cell">{formatDate(row.createdAt)}</td>
      <td><StatusPill value={row.status} /></td>
      <td><span className="sync-state"><i />{row.syncStatus}</span></td>
    </tr>)}</tbody>
  </table></div>;
}

function PhotoCell({ incidentId, count, source, title }: { incidentId: string; count: number; source: keyof IncidentPhotos; title: string }) {
  const [photos, setPhotos] = useState<string[] | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const requestId = useRef(0);
  const photoUris = photos ?? [];

  useEffect(() => {
    setPhotos(null);
    setOpen(null);
    setLoading(false);
    setError('');
    return () => { requestId.current += 1; };
  }, [incidentId, count, source]);

  useEffect(() => {
    if (open === null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(null);
      if (event.key === 'ArrowLeft') setOpen((index) => index === null ? null : Math.max(0, index - 1));
      if (event.key === 'ArrowRight') setOpen((index) => index === null ? null : Math.min(photoUris.length - 1, index + 1));
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, photoUris.length]);

  const openViewer = async () => {
    if (photoUris.length) {
      setOpen(0);
      return;
    }
    const request = ++requestId.current;
    setLoading(true);
    setError('');
    try {
      const result = await getIncidentPhotos(incidentId);
      if (requestId.current !== request) return;
      const loadedPhotos = result[source];
      setPhotos(loadedPhotos);
      if (loadedPhotos.length) setOpen(0);
      else setError('No photos were returned. Refresh to check again.');
    } catch (cause) {
      if (requestId.current !== request) return;
      console.error(`Could not load ${title.toLowerCase()} photos:`, cause);
      setError('Could not load photos. Click to retry.');
    } finally {
      if (requestId.current === request) setLoading(false);
    }
  };

  if (count < 1) return <>—</>;
  return <>
    <div className="photo-cell">
      <button type="button" className="photo-more" onClick={() => void openViewer()} disabled={loading} aria-label={`View ${count} ${title} photos`}>
        {loading ? '…' : count}
      </button>
      {error && <span className="cell-subtitle" role="status">{error}</span>}
    </div>
    {open !== null && photoUris.length > 0 && createPortal(<div className="photo-viewer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(null); }}>
      <section className="photo-viewer" role="dialog" aria-modal="true" aria-label={`${title} photos`}>
        <div className="photo-viewer-heading"><div><p className="eyebrow">INCIDENT PHOTOS</p><h2>{title}</h2></div><button className="icon-button" onClick={() => setOpen(null)} aria-label="Close photo viewer"><X size={18} /></button></div>
        <div className="photo-viewer-stage">
          <button type="button" className="photo-viewer-nav" onClick={() => setOpen((index) => index === null ? null : Math.max(0, index - 1))} disabled={open === 0} aria-label="Previous photo"><ChevronLeft size={20} /></button>
          <img src={photoUris[open]} alt={`${title} photo ${open + 1}`} />
          <button type="button" className="photo-viewer-nav" onClick={() => setOpen((index) => index === null ? null : Math.min(photoUris.length - 1, index + 1))} disabled={open === photoUris.length - 1} aria-label="Next photo"><ChevronRight size={20} /></button>
        </div>
        <div className="photo-viewer-footer"><span>{open + 1} of {photoUris.length} photos</span><div className="photo-viewer-thumbnails" aria-label="Choose a photo">
          {photoUris.map((uri, index) => <button type="button" key={index} className={`photo-viewer-thumb ${open === index ? 'photo-viewer-thumb-active' : ''}`} onClick={() => setOpen(index)} aria-label={`Show photo ${index + 1}`} aria-pressed={open === index}><img src={uri} alt="" /></button>)}
        </div></div>
      </section>
    </div>, document.body)}
  </>;
}

function EvacueeTable({ rows, filtered }: { rows: EvacueeRecord[]; filtered: boolean }) {
  if (!rows.length) return <EmptyState title={filtered ? 'No matching evacuees' : 'No evacuees found'} detail={filtered ? 'Try another search or time period.' : 'Registered evacuees will appear here.'} />;
  return <div className="table-scroll"><table className="data-table"><thead><tr><th>Person</th><th>Barangay</th><th>Center</th><th>Age</th><th>Registered</th><th>Status</th></tr></thead><tbody>{rows.map((row) => <tr key={row.id}><td><div className="person-cell"><span className="avatar avatar-table" style={row.profilePicture ? { padding: 0, overflow: 'hidden' } : undefined}>{row.profilePicture ? <img src={row.profilePicture} alt={`${row.displayName} profile`} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }} /> : row.displayName.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</span><strong>{row.displayName}</strong></div><small className="cell-subtitle">{row.contactNumber}</small></td><td>{row.barangay || 'Not provided'}</td><td>{row.centerName || 'Not assigned'}</td><td>{row.age == null ? '—' : row.age}</td><td>{formatDate(row.createdAt)}</td><td><StatusPill value={row.status} /></td></tr>)}</tbody></table></div>;
}

function StatusPill({ value }: { value: string }) {
  const normalized = value.toLowerCase().replace(/_/g, ' ');
  const tone = /resolved|active|registered|success|synced|available/.test(normalized) ? 'good' : /new|pending|acknowledged|limited/.test(normalized) ? 'pending' : /closed|failed|critical|full|inactive/.test(normalized) ? 'danger' : 'neutral';
  return <span className={`status-pill status-${tone}`}><i />{normalized}</span>;
}

function formatDate(value: string) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}