import type { NextConfig } from 'next';

const config: NextConfig = {
  // The dev badge sat over the sidebar's Sign in; errors still show (docs/redesign-plan.md §1).
  devIndicators: false,
  outputFileTracingRoot: process.cwd(),
  // CSV files are sent from the sources page to a Server Action (lib/pipeline/uploads.ts holds the same limit).
  experimental: { serverActions: { bodySizeLimit: '25mb' } },
  serverExternalPackages: ['@electric-sql/pglite', 'pg'],
  // Migrations and the catalogues are read from disk at run time (the /quality actions reload them).
  outputFileTracingIncludes: { '/*': ['./db/*.sql', './config/*.csv', './config/headcount-public.json.gz'] },
};

export default config;
