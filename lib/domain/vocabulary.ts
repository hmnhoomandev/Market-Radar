// The closed value lists of the MVP data model (docs/data-model.md). Each list mirrors a CHECK constraint
// in db/002_reference.sql or db/003_pipeline.sql; tests/schema.test.ts fails when the two drift apart.

export const taxonomySources = ['esco', 'radar'] as const;
export const conceptOrigins = ['esco', 'radar'] as const;
export const skillKinds = ['hard', 'soft', 'language', 'other'] as const;
export const skillLevels = ['category', 'skill', 'tool'] as const;
export const occupationRelations = ['essential', 'optional'] as const;

export const conceptTypes = ['occupation', 'skill', 'language', 'education', 'industry'] as const;
export const aliasOrigins = ['esco', 'x28', 'radar', 'ai'] as const;
export const mappingMethods = ['exact', 'alias', 'ai', 'manual'] as const;
export const unknownTermStatuses = ['open', 'mapped', 'ignored'] as const;

export const cefrLevels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
export const educationBuckets = ['none', 'vocational', 'tertiary'] as const;
export const countries = ['CH', 'LI'] as const;

export const runKinds = ['ingest', 'map', 'enrich', 'resolve', 'sync', 'evaluate'] as const;
export const runStatuses = ['running', 'ok', 'failed'] as const;

export const companyAgencyReasons = ['source_flag', 'agency_list'] as const;
export const jobAgencyReasons = ['source_flag', 'agency_list', 'phrase'] as const;
export const sizeClasses = ['micro', 'small', 'medium', 'large'] as const;
export const markets = ['national', 'regional', 'international'] as const;
export const samples = ['junior', 'general', 'both'] as const;
export const remoteModes = ['onsite', 'hybrid', 'remote'] as const;
export const qualityFlags = ['stale', 'multi_region', 'no_location', 'language_unknown'] as const;
/** Why an employer's jobs are left out of the statistics (db/017_headcountlabs.sql). */
export const exclusionReasons = ['reseller', 'suspicious', 'placeholder', 'other'] as const;

export const x28TagTypes = ['JOB', 'JOB_CLUSTER', 'SKILL', 'JOB_EXPERIENCE', 'LANGUAGE_SKILL'] as const;
/** The x28 tag types that step 5 maps to concepts (JOB → occupation, the others → skill). */
export const x28MappedTagTypes = ['JOB', 'SKILL', 'JOB_EXPERIENCE'] as const;
export const skillOrigins = ['source', 'ai', 'inferred', 'manual'] as const;
export const languageOrigins = ['source', 'ai', 'manual'] as const;
export const requirements = ['required', 'preferred', 'unknown'] as const;

export const resolvedFields = ['is_it', 'role_family', 'occupation', 'entry_level', 'seniority', 'experience_min_years', 'education_level', 'remote', 'posting_language'] as const;
export const resolvedOrigins = ['source', 'ai', 'manual', 'rule', 'none'] as const;
export const fieldStatuses = ['agree', 'refined', 'ai_only', 'source_only', 'conflict', 'none'] as const;

/** The finer level of a job, and the three groups they fall into (docs/data-pipeline-plan.md §5). Not stated is null, never a group. */
export const seniorities = ['intern', 'apprentice', 'trainee', 'assistant', 'junior', 'mid', 'senior', 'lead'] as const;
export const seniorityGroups = ['junior', 'middle', 'senior'] as const;
export const seniorityGroupOf = (level: typeof seniorities[number]): typeof seniorityGroups[number] =>
  level === 'mid' ? 'middle' : level === 'senior' || level === 'lead' ? 'senior' : 'junior';

export const issueKinds = ['conflict', 'invalid_ai', 'consistency', 'unmapped_tag'] as const;
export const issueStatuses = ['open', 'resolved', 'ignored'] as const;
export const spotCheckSubjects = ['ai', 'source'] as const;
export const spotCheckVerdicts = ['right', 'wrong', 'missed'] as const;

export type TaxonomySource = typeof taxonomySources[number];
export type ConceptOrigin = typeof conceptOrigins[number];
export type SkillKind = typeof skillKinds[number];
export type SkillLevel = typeof skillLevels[number];
export type OccupationRelation = typeof occupationRelations[number];
export type ConceptType = typeof conceptTypes[number];
export type AliasOrigin = typeof aliasOrigins[number];
export type MappingMethod = typeof mappingMethods[number];
export type UnknownTermStatus = typeof unknownTermStatuses[number];
export type CefrLevel = typeof cefrLevels[number];
export type EducationBucket = typeof educationBuckets[number];
export type Country = typeof countries[number];
export type RunKind = typeof runKinds[number];
export type RunStatus = typeof runStatuses[number];
export type CompanyAgencyReason = typeof companyAgencyReasons[number];
export type JobAgencyReason = typeof jobAgencyReasons[number];
export type SizeClass = typeof sizeClasses[number];
export type Market = typeof markets[number];
export type Sample = typeof samples[number];
export type RemoteMode = typeof remoteModes[number];
export type QualityFlag = typeof qualityFlags[number];
export type ExclusionReason = typeof exclusionReasons[number];
export type X28TagType = typeof x28TagTypes[number];
export type X28MappedTagType = typeof x28MappedTagTypes[number];
export type SkillOrigin = typeof skillOrigins[number];
export type LanguageOrigin = typeof languageOrigins[number];
export type Requirement = typeof requirements[number];
export type ResolvedField = typeof resolvedFields[number];
export type ResolvedOrigin = typeof resolvedOrigins[number];
export type FieldStatus = typeof fieldStatuses[number];
export type Seniority = typeof seniorities[number];
export type SeniorityGroup = typeof seniorityGroups[number];
export type IssueKind = typeof issueKinds[number];
export type IssueStatus = typeof issueStatuses[number];
export type SpotCheckSubject = typeof spotCheckSubjects[number];
export type SpotCheckVerdict = typeof spotCheckVerdicts[number];
