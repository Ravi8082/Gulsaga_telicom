// Copyright (c) 2026 Ravi Pal (https://github.com/Ravi8082), India. All rights reserved.
// SPDX-License-Identifier: UNLICENSED

'use client';

import Link from 'next/link';
import { useState, type ChangeEvent, type FormEvent } from 'react';
import { AlertTriangle, ArrowRight, CheckCircle2, FileText, Loader2, Upload } from 'lucide-react';
import {
  LEAD_SOURCE_KEYS,
  LEAD_SOURCE_LABELS,
  PERMISSIONS,
  type ImportPreviewResult,
  type ImportResult,
  type LeadSourceKey,
} from '@vaani/shared';
import { PageHeader, Panel } from '@/components/app/panel';
import { StateDenied } from '@/components/app/state';
import { ApiError } from '@/lib/api';
import { useCommitImport, usePreviewImport } from '@/lib/leads';
import { usePermissions } from '@/lib/session';

const MAPPING_FIELDS = [
  { key: 'name', label: 'Full name', required: true, hints: ['name', 'lead'] },
  {
    key: 'phone',
    label: 'Mobile number',
    required: true,
    hints: ['phone', 'mobile', 'number', 'contact'],
  },
  { key: 'email', label: 'Email', required: false, hints: ['email', 'mail'] },
  {
    key: 'company',
    label: 'Company',
    required: false,
    hints: ['company', 'organisation', 'organization', 'firm', 'business'],
  },
  { key: 'city', label: 'City', required: false, hints: ['city', 'location', 'area'] },
  {
    key: 'notes',
    label: 'Notes',
    required: false,
    hints: ['note', 'remark', 'comment', 'message'],
  },
] as const;

type MappingKey = (typeof MAPPING_FIELDS)[number]['key'];
type Mapping = Record<MappingKey, string>;

const SAMPLE_CSV = `Name,Mobile,Email,City,Company,Notes
Priya Sharma,98765 43210,priya@example.in,Pune,Sharma Realty,Wants a 3BHK near Baner
Rahul Verma,+91 91234 56780,rahul@example.in,Mumbai,Verma Homes,Budget under 2 crore
Meena Iyer,90000 00001,,Bengaluru,,Call after 6pm`;

export default function ImportPage() {
  const permissions = usePermissions();
  const canView =
    permissions.has(PERMISSIONS.LEADS_VIEW_OWN) ||
    permissions.has(PERMISSIONS.LEADS_VIEW_TEAM) ||
    permissions.has(PERMISSIONS.LEADS_VIEW_ALL);

  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<Mapping>({
    name: '',
    phone: '',
    email: '',
    company: '',
    city: '',
    notes: '',
  });
  const [defaultSource, setDefaultSource] = useState<LeadSourceKey>('csv_import');
  const [pasted, setPasted] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  const previewMutation = usePreviewImport();
  const commitMutation = useCommitImport();

  if (!canView) return <StateDenied />;

  const tooMany = rows.length > 2000;
  const ready = mapping.name !== '' && mapping.phone !== '' && rows.length > 0 && !tooMany;

  function loadText(text: string, name: string) {
    setParseError(null);
    setPreview(null);
    setResult(null);
    try {
      const parsed = parseCsv(text);
      setFileName(name);
      setHeaders(parsed.headers);
      setRows(parsed.rows);
      setMapping(guessMapping(parsed.headers));
    } catch (error) {
      setHeaders([]);
      setRows([]);
      setParseError(error instanceof Error ? error.message : 'The file could not be read.');
    }
  }

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 2_000_000) {
      setParseError('Keep the file under 2 MB, or split it into smaller batches.');
      return;
    }
    loadText(await file.text(), file.name);
  }

  async function runPreview(event: FormEvent) {
    event.preventDefault();
    setPreview(null);
    setResult(null);
    try {
      const body = {
        fileName: fileName || 'pasted.csv',
        mapping: {
          name: mapping.name,
          phone: mapping.phone,
          ...(mapping.email ? { email: mapping.email } : {}),
          ...(mapping.company ? { company: mapping.company } : {}),
          ...(mapping.city ? { city: mapping.city } : {}),
          ...(mapping.notes ? { notes: mapping.notes } : {}),
        },
        rows: rows.slice(0, 2000),
        defaultSource,
      };
      setPreview(await previewMutation.mutateAsync(body));
    } catch {
      setPreview(null);
    }
  }

  async function runCommit() {
    if (!preview?.importId) return;
    try {
      setResult(await commitMutation.mutateAsync(preview.importId));
    } catch {
      // The mutation state drives the inline error message.
    }
  }

  function reset() {
    setFileName('');
    setHeaders([]);
    setRows([]);
    setMapping({ name: '', phone: '', email: '', company: '', city: '', notes: '' });
    setDefaultSource('csv_import');
    setPasted('');
    setParseError(null);
    setPreview(null);
    setResult(null);
    previewMutation.reset();
    commitMutation.reset();
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Import leads"
        description="Add leads from a CSV export. Numbers are normalised to Indian E.164, duplicates are skipped per workspace, and nothing is written until you commit the preview."
        actions={
          <Link href="/app/leads" className="btn-secondary btn-sm">
            Back to leads
          </Link>
        }
      />

      {result ? (
        <Panel title="Import finished">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-accent" aria-hidden="true" />
            <div>
              <p className="text-sm text-ink">
                {result.imported} lead{result.imported === 1 ? '' : 's'} imported · {result.skipped}{' '}
                duplicate{result.skipped === 1 ? '' : 's'} skipped · {result.failed} row
                {result.failed === 1 ? '' : 's'} rejected.
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                An import entry was written to every new lead&apos;s timeline. You can import
                another batch whenever you are ready.
              </p>
            </div>
          </div>
          {result.issues.length > 0 ? <IssueList issues={result.issues} /> : null}
          <div className="mt-5 flex flex-wrap gap-3">
            <Link href="/app/leads" className="btn-primary btn-sm">
              Open leads
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
            <button type="button" onClick={reset} className="btn-secondary btn-sm">
              Import another file
            </button>
          </div>
        </Panel>
      ) : (
        <div className="space-y-6">
          <Panel
            title="1. Choose the file"
            description="Upload a CSV or paste the rows. The file is read in your browser; only the mapped rows are sent."
          >
            <div className="grid gap-5 lg:grid-cols-2">
              <div>
                <label htmlFor="import-file" className="field-label">
                  CSV file
                </label>
                <div className="rounded-xl border border-dashed border-line bg-paper/50 px-4 py-6 text-center">
                  <Upload className="mx-auto h-5 w-5 text-muted" aria-hidden="true" />
                  <input
                    id="import-file"
                    type="file"
                    accept=".csv,text/csv"
                    onChange={(event) => void onFile(event)}
                    className="mt-3 block w-full text-xs text-muted file:mr-3 file:rounded-full file:border-0 file:bg-ink/5 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-ink"
                  />
                  <p className="mt-2 text-[0.7rem] text-muted">
                    Header row required. Up to 2000 rows and 2 MB per batch.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => loadText(SAMPLE_CSV, 'sample-leads.csv')}
                  className="btn-ghost btn-sm mt-2"
                >
                  Load a sample file
                </button>
              </div>

              <div>
                <label htmlFor="import-paste" className="field-label">
                  Or paste rows
                </label>
                <textarea
                  id="import-paste"
                  className="textarea min-h-[8.5rem] font-mono text-xs"
                  value={pasted}
                  onChange={(event) => setPasted(event.target.value)}
                  placeholder={'Name,Mobile,City\nPriya Sharma,9876543210,Pune'}
                />
                <button
                  type="button"
                  disabled={pasted.trim() === ''}
                  onClick={() => loadText(pasted, 'pasted.csv')}
                  className="btn-secondary btn-sm mt-2"
                >
                  Use pasted rows
                </button>
              </div>
            </div>

            {parseError ? (
              <p role="alert" className="mt-4 text-sm text-danger">
                {parseError}
              </p>
            ) : null}

            {headers.length > 0 ? (
              <p className="mt-4 flex items-center gap-2 text-sm text-ink">
                <FileText className="h-4 w-4 text-muted" aria-hidden="true" />
                {fileName || 'pasted.csv'} · {rows.length} row{rows.length === 1 ? '' : 's'} ·{' '}
                {headers.length} column{headers.length === 1 ? '' : 's'}
              </p>
            ) : null}
            {tooMany ? (
              <p role="alert" className="mt-2 text-sm text-danger">
                This file has {rows.length} rows. Import at most 2000 rows per batch.
              </p>
            ) : null}
          </Panel>

          {headers.length > 0 ? (
            <Panel
              title="2. Match the columns"
              description="Name and mobile are required. Optional columns left as “Not in file” are stored empty."
            >
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {MAPPING_FIELDS.map((field) => (
                  <div key={field.key}>
                    <label htmlFor={`map-${field.key}`} className="field-label">
                      {field.label}
                      {field.required ? ' *' : ''}
                    </label>
                    <select
                      id={`map-${field.key}`}
                      className="select"
                      value={mapping[field.key]}
                      onChange={(event) => {
                        setPreview(null);
                        setMapping({ ...mapping, [field.key]: event.target.value });
                      }}
                    >
                      <option value="">Not in file</option>
                      {headers.map((header) => (
                        <option key={header} value={header}>
                          {header}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
                <div>
                  <label htmlFor="map-source" className="field-label">
                    Source label
                  </label>
                  <select
                    id="map-source"
                    className="select"
                    value={defaultSource}
                    onChange={(event) => {
                      setPreview(null);
                      setDefaultSource(event.target.value as LeadSourceKey);
                    }}
                  >
                    {LEAD_SOURCE_KEYS.map((source) => (
                      <option key={source} value={source}>
                        {LEAD_SOURCE_LABELS[source]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <form onSubmit={runPreview} className="mt-5">
                <button
                  type="submit"
                  disabled={!ready || previewMutation.isPending}
                  className="btn-primary btn-sm"
                >
                  {previewMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : null}
                  Preview import
                </button>
                {!ready ? (
                  <p className="mt-2 text-xs text-muted">Map both required columns to continue.</p>
                ) : null}
                {previewMutation.isError ? (
                  <p role="alert" className="mt-2 text-sm text-danger">
                    {previewMutation.error instanceof ApiError
                      ? previewMutation.error.message
                      : 'The preview could not be prepared.'}
                  </p>
                ) : null}
              </form>
            </Panel>
          ) : null}

          {preview ? (
            <Panel
              title="3. Review the batch"
              description="Rows are stored with the batch, so the commit writes exactly what you reviewed."
            >
              <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line sm:grid-cols-4">
                <Stat label="Rows read" value={preview.totalRows} />
                <Stat label="Ready to import" value={preview.importable} />
                <Stat label="Duplicates" value={preview.duplicatePhones} />
                <Stat label="Rejected" value={preview.invalid} />
              </div>

              {preview.sample.length > 0 ? (
                <div className="mt-5 overflow-x-auto">
                  <table className="w-full min-w-[28rem] text-sm">
                    <caption className="sr-only">Sample of importable rows</caption>
                    <thead>
                      <tr className="border-b border-line text-left text-xs uppercase tracking-[0.12em] text-muted">
                        <th scope="col" className="px-2 py-2 font-semibold">
                          Name
                        </th>
                        <th scope="col" className="px-2 py-2 font-semibold">
                          Phone
                        </th>
                        <th scope="col" className="px-2 py-2 font-semibold">
                          City
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {preview.sample.map((row, index) => (
                        <tr key={`${row.phone}-${index}`}>
                          <td className="px-2 py-2 text-ink">{row.name}</td>
                          <td className="px-2 py-2 tabular-nums text-ink/85">{row.phone}</td>
                          <td className="px-2 py-2 text-muted">{row.city ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="mt-4 text-sm text-muted">
                  Nothing in this file can be imported. Fix the file and preview again.
                </p>
              )}

              {preview.issues.length > 0 ? <IssueList issues={preview.issues} /> : null}

              <div className="mt-5 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void runCommit()}
                  disabled={
                    !preview.importId || preview.importable === 0 || commitMutation.isPending
                  }
                  className="btn-primary btn-sm"
                >
                  {commitMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : null}
                  Import {preview.importable} lead{preview.importable === 1 ? '' : 's'}
                </button>
                <button type="button" onClick={reset} className="btn-ghost btn-sm">
                  Start over
                </button>
                {commitMutation.isError ? (
                  <p role="alert" className="text-sm text-danger">
                    {commitMutation.error instanceof ApiError
                      ? commitMutation.error.message
                      : 'The import could not be committed.'}
                  </p>
                ) : null}
              </div>
            </Panel>
          ) : null}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="bg-paper/70 px-4 py-3">
      <p className="text-[0.65rem] font-semibold uppercase tracking-[0.12em] text-muted">{label}</p>
      <p className="mt-1 font-display text-2xl tabular-nums">{value}</p>
    </div>
  );
}

function IssueList({ issues }: { issues: ImportPreviewResult['issues'] }) {
  return (
    <div className="mt-4 rounded-xl border border-warm/30 bg-warm-soft/40 p-3">
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.1em] text-warm">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        Rows that need attention
      </p>
      <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs text-ink/80">
        {issues.slice(0, 25).map((issue, index) => (
          <li key={`${issue.row}-${index}`}>
            Row {issue.row}: {issue.message}
          </li>
        ))}
      </ul>
      {issues.length > 25 ? (
        <p className="mt-2 text-[0.7rem] text-muted">
          Showing the first 25 of {issues.length} issues.
        </p>
      ) : null}
    </div>
  );
}

function guessMapping(headers: string[]): Mapping {
  const pick = (hints: readonly string[]) =>
    headers.find((header) => hints.some((hint) => header.toLowerCase().includes(hint))) ?? '';

  return {
    name: pick(['name', 'lead']),
    phone: pick(['phone', 'mobile', 'number', 'contact']),
    email: pick(['email', 'mail']),
    company: pick(['company', 'organisation', 'organization', 'firm', 'business']),
    city: pick(['city', 'location', 'area']),
    notes: pick(['note', 'remark', 'comment', 'message']),
  };
}

function parseCsv(text: string): { headers: string[]; rows: Record<string, string>[] } {
  const content = text.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let index = 0; index < content.length; index += 1) {
    const char = content[index];
    if (inQuotes) {
      if (char === '"') {
        if (content[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      records.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }
  if (inQuotes) throw new Error('The text has an unclosed quote.');
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    records.push(row);
  }

  const nonEmpty = records.filter((record) => record.some((cell) => cell.trim() !== ''));
  if (nonEmpty.length < 2) {
    throw new Error('The file needs a header row and at least one lead.');
  }

  const headers = makeHeaders(nonEmpty[0] ?? []);
  const body = nonEmpty.slice(1).map((record) => {
    const mapped: Record<string, string> = {};
    headers.forEach((header, index) => {
      mapped[header] = (record[index] ?? '').trim();
    });
    return mapped;
  });
  return { headers, rows: body };
}

function makeHeaders(cells: string[]): string[] {
  const seen = new Map<string, number>();
  return cells.map((cell, index) => {
    const base = cell.trim() || `Column ${index + 1}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base} (${count + 1})`;
  });
}
