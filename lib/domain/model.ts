// Row types of the MVP tables (db/002_reference.sql, db/003_pipeline.sql) and the contracts shared by the
// pipeline, the metrics and the pages. Field names follow the SQL columns, so query results need no mapping.
// Driver conventions (lib/data/db.ts): date columns arrive as 'YYYY-MM-DD' text, timestamptz as Date, integer
// and real as number, numeric (cost_usd) as text.

import type {
  CefrLevel, CompanyAgencyReason, ConceptOrigin, Country, EducationBucket, FieldStatus, IssueKind, IssueStatus,
  JobAgencyReason, LanguageOrigin, Market, OccupationRelation, QualityFlag, RemoteMode, Requirement, ResolvedField,
  ResolvedOrigin, RunKind, RunStatus, Sample, SizeClass, SkillKind, SkillLevel, SkillOrigin, SpotCheckSubject,
  SpotCheckVerdict, X28TagType,
} from './vocabulary';

/** Labels per language code, for example { de: 'Datenwissenschaftler', en: 'data scientist' }. */
export type Labels = Partial<Record<string, string>>;
/** Alternative labels per language code. */
export type AltLabels = Partial<Record<string, string[]>>;

// Reference data -------------------------------------------------------------------------------------

export type OccupationRow = {
  id: string;
  uri: string;
  esco_code: string | null;
  isco_code: string | null;
  label_en: string;
  labels: Labels;
  alt_labels: AltLabels;
  description_en: string | null;
  status: string | null;
  taxonomy_version_id: number | null;
};

export type SkillRow = {
  id: string;
  uri: string | null;
  origin: ConceptOrigin;
  label_en: string;
  labels: Labels;
  alt_labels: AltLabels;
  skill_type: string | null;
  reuse_level: string | null;
  kind: SkillKind;
  level: SkillLevel | null;
  parent_id: string | null;
  canonical_id: string | null;
  status: string | null;
  taxonomy_version_id: number | null;
};

export type OccupationSkillRow = { occupation_id: string; skill_id: string; relation: OccupationRelation };

export type RoleFamilyRow = {
  id: string;
  label_en: string;
  sort: number;
  is_it: boolean;
  catch_all: boolean;
  /** Families this one specialises; an AI answer naming this family refines an x28 answer naming one of them. */
  refines: string[];
};

export type CantonRow = {
  code: string;
  bfs_number: number | null;
  label: string;
  labels: Labels;
  region_code: string | null;
  country: Country;
};

export type EducationLevelRow = {
  id: string;
  label_en: string;
  labels: Labels;
  isced: string | null;
  rank: number;
  bucket: EducationBucket;
};

// Pipeline and star schema ---------------------------------------------------------------------------

export type PipelineRunRow = {
  id: string;
  kind: RunKind;
  source: string;
  input: string | null;
  started_at: Date;
  finished_at: Date | null;
  status: RunStatus;
  as_of: string | null;
  stats: Record<string, unknown>;
  warnings: unknown[];
};

export type CompanyRow = {
  id: string;
  source: string;
  source_company_id: string;
  uid: string | null;
  name: string;
  is_agency: boolean;
  agency_reason: CompanyAgencyReason | null;
  size_class: SizeClass | null;
  industry_code: string | null;
  industries: string[];
  market: Market | null;
};

export type JobRow = {
  id: string;
  source: string;
  external_id: string;
  url: string | null;
  title: string;
  sample: Sample | null;
  created_at: Date;
  updated_at: Date | null;
  first_seen: string;
  last_seen: string;
  deleted: boolean;
  company_id: string;
  occupation_id: string | null;
  role_family_id: string;
  is_it: boolean;
  is_entry_level: boolean | null;
  posting_language: string | null;
  workload_min: number | null;
  workload_max: number | null;
  remote: RemoteMode | null;
  experience_min_years: number | null;
  education_level_id: string | null;
  via_agency: boolean;
  agency_reason: JobAgencyReason | null;
  duplicate_of: string | null;
  quality_flags: QualityFlag[];
  /** Private: PII-stripped posting text. Never sent to the dashboard. */
  text_clean: string | null;
  text_hash: string | null;
  run_id: string | null;
};

/** A row of the radar_universe view: a job as metrics see it, without the private text. */
export type UniverseJob = Omit<JobRow, 'deleted' | 'is_it' | 'duplicate_of' | 'text_clean' | 'text_hash' | 'run_id'>;

export type JobLocationRow = { job_id: string; canton: string; n_locations: number; is_primary: boolean };

export type JobTagRow = {
  job_id: string;
  tag_type: X28TagType;
  tag_id: string;
  label: string;
  phrase: string | null;
  level: string | null;
  position: number;
};

export type JobSkillRow = {
  job_id: string;
  skill_id: string;
  origin: SkillOrigin;
  requirement: Requirement;
  evidence: string | null;
  source_tag: string | null;
  inferred_from: string[] | null;
};

export type JobLanguageRow = {
  job_id: string;
  language: string;
  origin: LanguageOrigin;
  min_level: CefrLevel | null;
  requirement: Requirement;
  evidence: string | null;
};

/** A row of the radar_job_languages_resolved view. */
export type ResolvedJobLanguage = Omit<JobLanguageRow, 'origin'> & {
  resolved_origin: LanguageOrigin;
  origins: LanguageOrigin[];
};

// AI, verification and review ------------------------------------------------------------------------

export type JobFieldRow = {
  job_id: string;
  field: ResolvedField;
  source_value: unknown;
  ai_value: unknown;
  ai_evidence: string | null;
  ai_confidence: number | null;
  manual_value: unknown;
  resolved_value: unknown;
  resolved_origin: ResolvedOrigin;
  status: FieldStatus;
};

export type IssueRow = {
  id: number;
  job_id: string | null;
  kind: IssueKind;
  field: string | null;
  detail: Record<string, unknown>;
  status: IssueStatus;
  resolution: string | null;
  created_at: Date;
  resolved_at: Date | null;
};

export type SpotCheckRow = {
  id: number;
  job_id: string;
  field: string;
  item: string;
  subject: SpotCheckSubject;
  verdict: SpotCheckVerdict;
  reviewer: string;
  checked_at: Date;
};

// Metric contracts (docs/metrics.md §1) ---------------------------------------------------------------

export type ExperienceBucket = '0-1' | '2-3' | '4+' | 'unknown';
export type EducationFilterBucket = EducationBucket | 'unknown';

/** The shared filter, parsed from URL parameters. Empty lists and false toggles mean "no restriction". */
export type Filter = {
  from?: string;
  to?: string;
  cantons: string[];
  roles: string[];
  occupations: string[];
  skills: string[];
  skillMatch: 'any' | 'all';
  softSkills: string[];
  languages: string[];
  languageSet?: string;
  companies: string[];
  experience: ExperienceBucket[];
  education: EducationFilterBucket[];
  entryOnly: boolean;
  excludeAgencies: boolean;
  excludeStale: boolean;
};

export type SourceRef = { source: 'x28'; asOf: string; label: 'x28 test sample' };

export type MetricResult<T> = {
  data: T;
  /** Jobs in the panel's universe after its filter: the denominator for shares. */
  base: number;
  source: SourceRef;
  /** Caveats for the panel footer. */
  notes: string[];
};
