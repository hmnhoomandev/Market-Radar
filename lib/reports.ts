import { randomUUID } from 'node:crypto';
import { database } from './db';
import { one, type Query } from './analytics';

const keys = ['data','x','y','z','view','canton','role','skill','industry','language','seniority','source','from','to'];

export function reportParameters(query: Query): Query {
  return Object.fromEntries(keys.flatMap(key => {
    const value = one(query,key).trim().slice(0,200);
    return value ? [[key,value]] : [];
  }));
}

export async function savedReports(owner: string) {
  const db = await database();
  return (await db.query<{ id: string; title: string; parameters: Query }>(
    'SELECT id,title,parameters FROM radar_analysis_reports WHERE owner_id=$1 ORDER BY updated_at DESC,id', [owner])).rows;
}

export async function saveReport(owner: string,title: string,query: Query) {
  const db = await database();
  await db.query(`INSERT INTO radar_analysis_reports(id,owner_id,title,parameters) VALUES($1,$2,$3,$4)
    ON CONFLICT(owner_id,title) DO UPDATE SET parameters=excluded.parameters,updated_at=now()`,
    [randomUUID(),owner,title,JSON.stringify(reportParameters(query))]);
}

export async function deleteReport(owner: string,id: string) {
  const db = await database();
  await db.query('DELETE FROM radar_analysis_reports WHERE id=$1 AND owner_id=$2',[id,owner]);
}
