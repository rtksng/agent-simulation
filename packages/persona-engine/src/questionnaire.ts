import Papa from 'papaparse';
import ExcelJS from 'exceljs';
import type { QuestionnaireAnswer } from '@pixel/shared';

/**
 * Google Forms CSV/XLSX import (spec §4). Rows without explicit consent are skipped entirely (their answers are not
 * stored). Original rows of consenting participants are preserved verbatim for evidence.
 */

export interface ImportedParticipant {
  rowNumber: number;
  alias: string;
  consentGiven: true;
  consentText: string;
  photoConsent: boolean;
  photoRef?: string;
  answers: QuestionnaireAnswer[];
  rawRow: Record<string, string>;
}

export interface ImportedQuestionnaire {
  format: 'csv' | 'xlsx';
  questions: Array<{ number: number; text: string }>;
  participants: ImportedParticipant[];
  rows: number;
  skippedNoConsent: number;
  duplicates: number;
  errors: Array<{ row: number; message: string }>;
  warnings: string[];
}

export interface ColumnMapping {
  alias?: number;
  consent?: number;
  photoConsent?: number;
  photo?: number;
  questions?: number[];
}

const CONSENT_YES = /^\s*(yes|y|true|1|i\s+agree|agree|agreed|i\s+consent|consent|accept|accepted|ok)\b/i;

export function parseConsent(value: string | undefined): boolean {
  return !!value && CONSENT_YES.test(value);
}

export function detectColumns(headers: string[]): ColumnMapping & { ignored: number[] } {
  const h = headers.map((x) => x.toLowerCase());
  const used = new Set<number>();
  const find = (pred: (s: string) => boolean) => {
    const i = h.findIndex((s, idx) => !used.has(idx) && pred(s));
    if (i >= 0) used.add(i);
    return i >= 0 ? i : undefined;
  };
  const isPhoto = (s: string) => /photo|picture|image|selfie/.test(s);
  const isConsent = (s: string) => /consent|agree|permission/.test(s);
  const photoConsent = find((s) => isPhoto(s) && isConsent(s));
  const consent = find((s) => isConsent(s) && !isPhoto(s));
  const alias = find((s) => /(preferred\s+)?alias|nickname|^name|your name|full name|name or/.test(s) && !isConsent(s));
  const photo = find((s) => isPhoto(s) && !isConsent(s));
  const ignored: number[] = [];
  h.forEach((s, i) => {
    if (used.has(i)) return;
    if (/^timestamp$|time\s*stamp|^date$|email|e-mail|phone|address/.test(s)) {
      ignored.push(i);
      used.add(i);
    }
  });
  const questions = h.map((_, i) => i).filter((i) => !used.has(i));
  return { alias, consent, photoConsent, photo, questions, ignored };
}

async function readXlsx(buffer: Buffer | Uint8Array): Promise<string[][]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const rows: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const values = row.values as unknown[];
    const out: string[] = [];
    for (let c = 1; c < values.length; c++) out.push(cellToString(values[c]));
    rows.push(out);
  });
  return rows;
}

function cellToString(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') {
    const o = v as { richText?: Array<{ text: string }>; text?: string; result?: unknown; hyperlink?: string };
    if (o.richText) return o.richText.map((r) => r.text).join('');
    if (typeof o.text === 'string') return o.text;
    if (o.result !== undefined) return cellToString(o.result);
    if (o.hyperlink) return o.hyperlink;
    return JSON.stringify(v);
  }
  return String(v);
}

export async function importQuestionnaire(file: { name: string; data: Buffer | Uint8Array | string }, mapping?: ColumnMapping): Promise<ImportedQuestionnaire> {
  const isXlsx = /\.xlsx$/i.test(file.name);
  let table: string[][];
  if (isXlsx) {
    table = await readXlsx(typeof file.data === 'string' ? Buffer.from(file.data, 'binary') : file.data);
  } else {
    const text = typeof file.data === 'string' ? file.data : Buffer.from(file.data).toString('utf8');
    const parsed = Papa.parse<string[]>(text.replace(/^﻿/, ''), { skipEmptyLines: 'greedy' });
    table = parsed.data.map((r) => r.map((c) => (c ?? '').toString()));
  }
  const result: ImportedQuestionnaire = {
    format: isXlsx ? 'xlsx' : 'csv',
    questions: [],
    participants: [],
    rows: Math.max(0, table.length - 1),
    skippedNoConsent: 0,
    duplicates: 0,
    errors: [],
    warnings: [],
  };
  if (table.length < 2) {
    result.errors.push({ row: 0, message: 'The file has no data rows.' });
    return result;
  }
  const headers = table[0]!.map((h) => h.trim());
  const detected = detectColumns(headers);
  const cols = { ...detected, ...(mapping ?? {}) };
  if (cols.consent === undefined) {
    result.errors.push({ row: 0, message: 'No consent column found. Participants can only be imported with explicit consent.' });
    return result;
  }
  if (cols.alias === undefined) result.warnings.push('No name/alias column found; aliases will be generated.');
  let qCols = cols.questions ?? [];
  if (qCols.length > 15) {
    result.warnings.push(`Found ${qCols.length} question columns; using the first 15.`);
    qCols = qCols.slice(0, 15);
  } else if (qCols.length < 15) {
    result.warnings.push(`Expected 15 questions, found ${qCols.length}.`);
  }
  result.questions = qCols.map((c, i) => ({ number: i + 1, text: headers[c] ?? `Question ${i + 1}` }));
  const seen = new Map<string, number>();
  for (let r = 1; r < table.length; r++) {
    const row = table[r]!;
    if (row.every((c) => !c.trim())) continue;
    const consentText = row[cols.consent] ?? '';
    if (!parseConsent(consentText)) {
      result.skippedNoConsent++;
      continue;
    }
    let alias = (cols.alias !== undefined ? row[cols.alias] : '')?.trim() || `Participant ${r}`;
    alias = alias.replace(/\s+/g, ' ').slice(0, 40);
    const key = alias.toLowerCase();
    const count = seen.get(key) ?? 0;
    if (count > 0) {
      result.duplicates++;
      alias = `${alias} (${count + 1})`;
    }
    seen.set(key, count + 1);
    const answers = qCols.map((c, i) => ({ questionNumber: i + 1, questionText: headers[c] ?? '', answer: (row[c] ?? '').trim() }));
    const empty = answers.filter((a) => !a.answer).length;
    if (empty > 0) result.errors.push({ row: r + 1, message: `${alias}: ${empty} unanswered question(s)` });
    const rawRow: Record<string, string> = {};
    headers.forEach((h, i) => {
      if (!detected.ignored.includes(i) || /timestamp/i.test(h)) rawRow[h || `column_${i + 1}`] = row[i] ?? '';
    });
    result.participants.push({
      rowNumber: r + 1,
      alias,
      consentGiven: true,
      consentText,
      photoConsent: cols.photoConsent !== undefined ? parseConsent(row[cols.photoConsent]) : false,
      photoRef: cols.photo !== undefined ? row[cols.photo]?.trim() || undefined : undefined,
      answers,
      rawRow,
    });
  }
  return result;
}
