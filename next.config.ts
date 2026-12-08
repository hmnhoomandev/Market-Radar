import type { NextConfig } from 'next';

const config: NextConfig = {
  outputFileTracingRoot: process.cwd(),
  serverExternalPackages: ['@electric-sql/pglite', 'exceljs', 'pg'],
  outputFileTracingIncludes: { '/*': ['./db/*.sql'] },
  experimental: { serverActions: { bodySizeLimit: '5mb' } },
};

export default config;
