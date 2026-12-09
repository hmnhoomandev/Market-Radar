import type { NextConfig } from 'next';

const config: NextConfig = {
  outputFileTracingRoot: process.cwd(),
  serverExternalPackages: ['@electric-sql/pglite', 'pg'],
  // Migrations and the catalogues are read from disk at run time (the /quality actions reload them).
  outputFileTracingIncludes: { '/*': ['./db/*.sql', './config/*.csv'] },
};

export default config;
