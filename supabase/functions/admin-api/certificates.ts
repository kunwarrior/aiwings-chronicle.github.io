export type CertificateRegistration = { id: string; full_name: string; email: string; created_at: string };

// A registration UUID is high entropy; the stable ID makes retries idempotent.
export function certificateId(registration: CertificateRegistration) {
  return `AIW-${registration.created_at.slice(0, 4)}-${registration.id.replace(/-/g, "").toUpperCase()}`;
}

export function certificateRows(registrations: CertificateRegistration[], event: { id: string; title: string }, options: { achievement_type: string; issued_on: string; issued_by: string }) {
  return registrations.map(registration => ({
    certificate_id: certificateId(registration),
    full_name: registration.full_name,
    email: registration.email,
    event_id: event.id,
    event_title: event.title,
    ...options,
  }));
}