// ─── Row từ database hr_candidates ───────────────────────────────────────────
export interface HrCandidateRow {
  id: number;
  full_name: string;
  email: string;
  phone: string;
  region_code: '1' | '2' | '3' | '4' | '5' | '';
  desired_campus: string;
  work_block: string;
  subject_code: string;
  pedagogy_certificate_url: string;
  gen_id: number | null;
  gen_name: string;       // join từ hr_gen_catalog
  candidate_code: string;
  status: 'new' | 'in_training' | 'passed' | 'failed' | 'dropped';
  source: 'manual' | 'csv';
  created_by_email: string;
  updated_by_email: string | null;
  created_at: string;
  updated_at: string;
}

export interface HrSummary {
  total: number;
  assigned: number;
  unassigned: number;
  byGen: Record<string, number>;
  byRegion: Record<'1' | '2' | '3' | '4' | '5', number>;
}

export interface HrPagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export type GenTrainingProgressStatus =
  | 'not_open'
  | 'in_progress'
  | 'completed';

export interface GenTrainingProgress {
  status: GenTrainingProgressStatus;
  label: string;
  helper: string;
  sessionCount: number;
  firstStartAt: string | null;
  lastEndAt: string | null;
}

export interface GenCatalogItem {
  id: number;
  gen_name: string;
}

export interface GenEntry {
  key: string;
  id?: number;
  genCode: string;
  count: number;
  totalCandidates?: number;
  totalSessions?: number;
  regionCode: string;
  regionLabel: string;
  isTeacher4Plus: boolean;
  note: string;
  trainingProgress?: GenTrainingProgress;
  latestTrainingAt?: string | null;
}
