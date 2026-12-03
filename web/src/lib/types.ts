export type Role = "admin" | "tutor" | "leader";
export type Gender = "male" | "female";
export type DocKind = "passport" | "photo" | "cv" | "address" | "temp_address" | "school_cert" | "medical";
/** Every student must have these; the others are optional. */
export const REQUIRED_DOCS = ["passport", "photo", "cv", "address", "school_cert"] as const satisfies readonly DocKind[];
export const ALL_DOCS: DocKind[] = ["passport", "photo", "cv", "address", "temp_address", "school_cert", "medical"];
export type DocType = "passport" | "id_card";
export type CertType = "ielts" | "toefl" | "sat" | "duolingo" | "cefr" | "national" | "olympiad" | "other";
export type CertStatus = "pending" | "approved" | "rejected";

export interface Me {
  id: number;
  username: string;
  name: string | null;
  role: Role;
  is_admin: boolean;
  /** Any tutor (of some groups, or of all). */
  is_tutor: boolean;
  /** Admin, or tutor of all groups. */
  sees_all: boolean;
  /** Admins, and tutors (for the leader accounts of their groups). */
  can_manage_accounts: boolean;
  tutor_groups: { id: number; name: string }[];
  leader_groups: { id: number; name: string }[];
  must_change_password: boolean;
  telegram_connected: boolean;
}

export interface AppConfig {
  bot_username: string | null;
}

export interface DocumentInfo {
  present: boolean;
  pages: { index: number; mime: string | null; name: string | null; source: string; side: string | null }[];
  updated_at: string | null;
}

export interface Student {
  id: number;
  full_name: string;
  last_name: string;
  first_name: string;
  middle_name: string | null;
  birth_date: string;
  age: number;
  gender: Gender;
  phone: string;
  group: { id: number; name: string };
  document: {
    type: DocType | null;
    number: string | null;
    expiry: string | null;
    pinfl: string | null;
    nationality: string | null;
  };
  telegram: { id: number; username: string | null; first_name: string | null };
  documents: Record<DocKind, DocumentInfo>;
  created_at: string;
  updated_at: string;
}

export interface HistoryEntry {
  at: string;
  actor: string;
  action: string;
  details: Record<string, unknown> | null;
}

export interface StudentDetail extends Student {
  certificates: Certificate[];
  can_edit: boolean;
  can_delete: boolean;
  history: HistoryEntry[];
  attendance: AttendanceFigures & { limits: Limits };
}

export interface FilePage {
  index: number;
  mime: string | null;
  name: string | null;
}

export interface Certificate {
  id: number;
  type: CertType;
  result: string;
  status: CertStatus;
  note: string | null;
  files: (FilePage & { source: string })[];
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  /** In the certificates list (not on a student's page). */
  student?: { id: number; full_name: string; group: { id: number; name: string } };
  can_review?: boolean;
}

export interface CertificatePage extends Page<Certificate> {
  counts: Record<CertStatus, number>;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface Group {
  id: number;
  name: string;
  is_active: boolean;
  students: number;
  leaders: { id: number; label: string; username: string; telegram_connected: boolean }[];
  created_at: string;
}

export interface Account {
  id: number;
  username: string;
  display_name: string | null;
  label: string;
  roles: { role: Role; group: { id: number; name: string } | null }[];
  is_active: boolean;
  must_change_password: boolean;
  telegram: { id: number; username: string | null } | null;
  last_login_at: string | null;
  created_at: string;
  temporary_password?: string;
}

export interface Stats {
  students: number;
  groups: number;
  today: number;
  last_7_days: number;
  per_day: { date: string; count: number }[];
  gender: Record<Gender, number>;
  documents: { complete: number; no_photo: number; no_cv: number; no_address: number; no_school_cert: number };
  by_group: { id: number; name: string; students: number }[];
  certificates: { pending: number; approved: number };
}

export interface Prefs {
  registration_open: boolean;
  notify_leaders: boolean;
  max_document_pages: number;
  min_student_age: number;
  max_student_age: number;
  warn_limit: number;
  expel_limit: number;
  semester_start: string | null;
  semester_end: string | null;
  holidays: string[];
}

export interface SettingsPayload {
  prefs: Prefs;
  environment: { timezone: string };
}

export interface AuditEntry {
  id: number;
  at: string;
  actor: string;
  action: string;
  entity: string | null;
  entity_id: number | null;
  summary: string | null;
  details: Record<string, unknown> | null;
}

// ------------------------------------------------------------------ attendance

export type MarkStatus = "absent" | "excused";
export type AttendanceStatus = "ok" | "warning" | "expel";
export interface Limits {
  warn: number;
  expel: number;
}

export interface AttendanceFigures {
  absent: number;
  excused: number;
  held: number;
  /** 0..1, null before the first pair. */
  rate: number | null;
  limit_used: number;
  status: AttendanceStatus;
}

export interface LessonDetail {
  subject: string;
  teacher: string;
  room: string;
  sub: string;
}

export interface Lesson {
  id: number;
  date: string;
  period: number;
  starts: string;
  ends: string;
  subject: string;
  details: LessonDetail[];
}

export interface AttendanceWeek {
  group: { id: number; name: string };
  today: string;
  week: { start: string; end: string };
  range: { first: string | null; last: string | null };
  lessons: Lesson[];
  students: ({ id: number; full_name: string } & AttendanceFigures)[];
  marks: { lesson_id: number; student_id: number; status: MarkStatus }[];
  held: number;
  semester: { start: string | null; end: string | null };
  limits: Limits;
  can_edit: boolean;
}

export interface AttendanceSummary {
  today: string;
  limits: Limits;
  totals: {
    students: number;
    groups: number;
    held: number;
    pairs_today: number;
    absent: number;
    excused: number;
    rate: number | null;
    warning: number;
    expel: number;
  };
  daily: { date: string; pairs: number; absent: number; excused: number; rate: number }[];
  heatmap: { weekday: number; period: number; seats: number; missed: number; share: number }[];
  groups: {
    id: number;
    name: string;
    students: number;
    held: number;
    absent: number;
    excused: number;
    rate: number | null;
    warning: number;
    expel: number;
  }[];
  at_risk: ({ id: number; full_name: string; group: { id: number; name: string } } & AttendanceFigures)[];
  last_sync: string | null;
}

export interface SyncReport {
  created: number;
  updated: number;
  removed: number;
  groups: Record<string, "ok" | "not_in_edupage">;
  error: string | null;
}
