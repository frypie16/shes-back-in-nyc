// Regenerates db/schema.sql from worker/schema.ts, which is the single source
// of truth. The Worker applies the schema itself, so the .sql file exists only
// for anyone who wants to read or apply it by hand.
//
// Run with: npm run db:schema
import { readFileSync, writeFileSync } from 'node:fs';

const source = readFileSync('worker/schema.ts', 'utf8');

// Only look inside the array, so backticks in the file's comments are ignored.
const start = source.indexOf('export const SCHEMA');
if (start === -1) throw new Error('could not find SCHEMA in worker/schema.ts');

// Pull out the backtick-quoted statements, in order.
const statements = [...source.slice(start).matchAll(/`([^`]+)`/g)].map((m) => m[1].trim());
if (statements.length === 0) throw new Error('no statements found in worker/schema.ts');

const header = [
  '-- she\'s back in NYC — D1 (SQLite) schema.',
  '--',
  '-- GENERATED from worker/schema.ts by scripts/write-schema-sql.mjs.',
  '-- Edit worker/schema.ts, then run `npm run db:schema`.',
  '--',
  '-- You do not normally need this file: the Worker creates these tables on',
  '-- its first request. It is here for applying the schema by hand.',
  '-- Safe to re-run — every statement is IF NOT EXISTS.',
  '',
].join('\n');

writeFileSync('db/schema.sql', `${header}\n${statements.join(';\n\n')};\n`);
console.log(`wrote db/schema.sql (${statements.length} statements)`);
