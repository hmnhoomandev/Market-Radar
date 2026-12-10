import type { NextConfig } from 'next';

const config: NextConfig = {
  // The dev badge sat over the sidebar's Sign in; errors still show (docs/redesign-plan.md §1).
  devIndicators: false,
  outputFileTracingRoot: process.cwd(),
  serverExternalPackages: ['@electric-sql/pglite', 'pg'],
  // Migrations and the catalogues are read from disk at run time (the /quality actions reload them).
  outputFileTracingIncludes: { '/*': ['./db/*.sql', './config/*.csv'] },
};

export default config;
