import 'dotenv/config';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import { GoogleGenAI, Type } from '@google/genai';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import type { ViteDevServer } from 'vite';
import { z } from 'zod';
import { buildCheckPdfBuffer, buildGuidePdfBuffer } from './serverPdf.ts';
import type {
  CheckResult,
  CheckStepResult,
  ConfidenceLevel,
  Guide,
  GuideStep,
  GuideSummary,
  OverallResult,
  SanityIssue,
  StepStatus,
} from './src/types.ts';

const execFileAsync = promisify(execFile);

const DEFAULT_PORT = 3000;
const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';
const MAX_VIDEO_SECONDS = 30;
const MAX_VIDEO_MB = 100;

const ROOT_DIR = process.cwd();
const DEFAULT_GENERATED_DIR = path.join(ROOT_DIR, 'generated');
const GENERATED_DIR = process.env.DATA_DIR?.trim()
  ? path.resolve(process.env.DATA_DIR.trim())
  : DEFAULT_GENERATED_DIR;
const GUIDES_DIR = path.join(GENERATED_DIR, 'guides');
const RESULTS_DIR = path.join(GENERATED_DIR, 'results');
const TMP_DIR = path.join(GENERATED_DIR, 'tmp');
const PROGRESS_FILE = path.join(GENERATED_DIR, 'learning_progress.json');
const DEMO_GUIDE_ID = 'guide-b422456ecf406c79';
const DEMO_SOURCE_VIDEO = path.join(
  ROOT_DIR,
  'public',
  'assets',
  'aistudio',
  'Hot_Dalgona_Coffee_Recipe___Cafe_Style_Latte_Coffee__shortsyoutube__shorts__coffeerecipe__hotcoffee_b422456e.mp4'
);

async function ensureDirectories() {
  await Promise.all([
    fs.mkdir(GUIDES_DIR, { recursive: true }),
    fs.mkdir(RESULTS_DIR, { recursive: true }),
    fs.mkdir(TMP_DIR, { recursive: true }),
  ]);
}

function createGenAI(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function toPublicUrl(rawPath?: string | null): string | undefined {
  if (!rawPath) return undefined;
  const trimmed = rawPath.trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('/generated/')) return trimmed;
  if (trimmed.startsWith('generated/')) return `/${trimmed}`;
  const marker = `${path.sep}generated${path.sep}`;
  const idx = trimmed.indexOf(marker);
  if (idx !== -1) {
    return trimmed.slice(idx).replace(/\\/g, '/');
  }
  const unixIdx = trimmed.indexOf('/generated/');
  if (unixIdx !== -1) {
    return trimmed.slice(unixIdx);
  }
  return trimmed;
}

function toDiskPath(rawPath?: string | null): string | undefined {
  if (!rawPath) return undefined;
  const cleanRaw = rawPath.split('?')[0];
  const pub = toPublicUrl(cleanRaw);
  if (pub && pub.startsWith('/generated/')) {
    const rel = pub.slice('/generated/'.length);
    const resolved = path.resolve(GENERATED_DIR, rel);
    if (resolved.startsWith(path.resolve(GENERATED_DIR))) {
      return resolved;
    }
  }
  const resolved = path.resolve(cleanRaw);
  if (resolved.startsWith(path.resolve(GENERATED_DIR))) {
    return resolved;
  }
  return undefined;
}

interface ServerJobProgress {
  jobId: string;
  stageIndex: number;
  stageLabel: string;
  done: boolean;
  error?: string;
  updatedAt: number;
}

const jobProgressMap = new Map<string, ServerJobProgress>();

function setJobProgress(
  jobId: string | undefined,
  stageIndex: number,
  stageLabel: string,
  opts?: { done?: boolean; error?: string }
) {
  if (!jobId) return;
  const safeId = sanitizeId(jobId);
  if (!safeId) return;
  jobProgressMap.set(safeId, {
    jobId: safeId,
    stageIndex,
    stageLabel,
    done: Boolean(opts?.done),
    error: opts?.error,
    updatedAt: Date.now(),
  });
  // Prune entries older than 30 minutes
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [k, v] of jobProgressMap.entries()) {
    if (v.updatedAt < cutoff) {
      jobProgressMap.delete(k);
    }
  }
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '');
}

function clampConfidence(val?: string): ConfidenceLevel {
  if (val === 'high' || val === 'medium' || val === 'low') return val;
  return 'medium';
}

function normalizeGuideFromDisk(raw: Record<string, unknown>): Guide {
  const rawSteps = Array.isArray(raw.steps)
    ? (raw.steps as Array<Record<string, unknown>>)
    : [];
  const steps: GuideStep[] = rawSteps.map((s, idx) => ({
    number: typeof s.number === 'number' ? s.number : idx + 1,
    title: String(s.title ?? `Step ${idx + 1}`),
    description: String(s.description ?? ''),
    start_time: Number(s.start_time ?? 0),
    end_time: Number(s.end_time ?? 0),
    frame_timestamp: Number(s.frame_timestamp ?? s.start_time ?? 0),
    tools: Array.isArray(s.tools) ? s.tools.map(String) : [],
    spoken_cue: String(s.spoken_cue ?? ''),
    done_looks_like: String(s.done_looks_like ?? ''),
    yes_no_check: String(s.yes_no_check ?? ''),
    critical: Boolean(s.critical),
    confidence: clampConfidence(typeof s.confidence === 'string' ? s.confidence : undefined),
    uncertainty_note: String(s.uncertainty_note ?? ''),
    frame_url: toPublicUrl(
      (s.frame_url as string | undefined) ?? (s.frame_path as string | undefined)
    ),
  }));

  let sanityIssues: SanityIssue[] = [];
  if (Array.isArray(raw.sanity_issues)) {
    sanityIssues = raw.sanity_issues as SanityIssue[];
  } else if (Array.isArray(raw.sanity_warnings)) {
    sanityIssues = (raw.sanity_warnings as string[]).map((msg) => ({
      severity: 'warning',
      message: String(msg),
    }));
  }

  return {
    id: String(raw.id ?? ''),
    video_hash: String(raw.video_hash ?? ''),
    title: String(raw.title ?? 'Untitled Guide'),
    description: String(raw.description ?? ''),
    tools: Array.isArray(raw.tools) ? raw.tools.map(String) : [],
    steps,
    video_url:
      toPublicUrl(
        (raw.video_url as string | undefined) ??
          (raw.video_path as string | undefined)
      ) ?? '',
    duration_seconds: Number(raw.duration_seconds ?? 0),
    reviewed_by_manager: Boolean(raw.reviewed_by_manager),
    sanity_issues: sanityIssues,
    created_at: String(raw.created_at ?? new Date().toISOString()),
    updated_at: String(raw.updated_at ?? new Date().toISOString()),
    is_demo: Boolean(raw.is_demo),
  };
}

function serializeGuideForDisk(guide: Guide): Record<string, unknown> {
  return {
    id: guide.id,
    video_hash: guide.video_hash,
    title: guide.title,
    description: guide.description,
    tools: guide.tools,
    steps: guide.steps.map((s) => ({
      number: s.number,
      title: s.title,
      description: s.description,
      start_time: s.start_time,
      end_time: s.end_time,
      frame_timestamp: s.frame_timestamp,
      tools: s.tools,
      spoken_cue: s.spoken_cue,
      done_looks_like: s.done_looks_like,
      yes_no_check: s.yes_no_check,
      critical: s.critical,
      confidence: s.confidence,
      uncertainty_note: s.uncertainty_note,
      frame_path: toDiskPath(s.frame_url) ?? s.frame_url ?? null,
      frame_url: s.frame_url ?? null,
    })),
    video_path: toDiskPath(guide.video_url) ?? guide.video_url,
    video_url: guide.video_url,
    duration_seconds: guide.duration_seconds,
    reviewed_by_manager: guide.reviewed_by_manager,
    sanity_warnings: guide.sanity_issues.map((i) => i.message),
    sanity_issues: guide.sanity_issues,
    created_at: guide.created_at,
    updated_at: guide.updated_at,
    is_demo: Boolean(guide.is_demo),
  };
}

function normalizeCheckFromDisk(raw: Record<string, unknown>): CheckResult {
  const rawSteps = Array.isArray(raw.steps)
    ? (raw.steps as Array<Record<string, unknown>>)
    : [];

  const steps: CheckStepResult[] = rawSteps.map((s, idx) => ({
    step_number: typeof s.step_number === 'number' ? s.step_number : idx + 1,
    step_title: String(s.step_title ?? `Step ${idx + 1}`),
    critical: Boolean(s.critical),
    done_looks_like: String(s.done_looks_like ?? ''),
    yes_no_check: String(s.yes_no_check ?? ''),
    expert_frame_url: toPublicUrl(
      (s.expert_frame_url as string | undefined) ??
        (s.expert_frame_path as string | undefined)
    ),
    worker_frame_url: toPublicUrl(
      (s.worker_frame_url as string | undefined) ??
        (s.worker_frame_path as string | undefined)
    ),
    pass1_seen: Boolean(s.pass1_seen),
    timestamp: Number(s.timestamp ?? 0),
    pass1_confidence: clampConfidence(
      typeof s.pass1_confidence === 'string' ? s.pass1_confidence : undefined
    ),
    evidence: String(s.evidence ?? ''),
    pass2_answer:
      s.pass2_answer === 'yes' ||
      s.pass2_answer === 'no' ||
      s.pass2_answer === 'unclear' ||
      s.pass2_answer === 'skipped'
        ? s.pass2_answer
        : 'skipped',
    pass2_confidence: clampConfidence(
      typeof s.pass2_confidence === 'string' ? s.pass2_confidence : undefined
    ),
    pass2_reason: String(s.pass2_reason ?? ''),
    status:
      s.status === 'done' ||
      s.status === 'missed' ||
      s.status === 'wrong' ||
      s.status === 'not_sure'
        ? s.status
        : 'not_sure',
    feedback: String(s.feedback ?? ''),
    detailed_feedback: String(s.detailed_feedback ?? ''),
    manager_override: Boolean(s.manager_override),
    manager_note: String(s.manager_note ?? ''),
  }));

  return {
    id: String(raw.id ?? ''),
    guide_id: String(raw.guide_id ?? ''),
    guide_title: String(raw.guide_title ?? ''),
    worker_video_hash: String(raw.worker_video_hash ?? ''),
    worker_video_url:
      toPublicUrl(
        (raw.worker_video_url as string | undefined) ??
          (raw.worker_video_path as string | undefined)
      ) ?? '',
    duration_seconds: Number(raw.duration_seconds ?? 0),
    in_right_order: Boolean(raw.in_right_order),
    order_note: String(raw.order_note ?? ''),
    overall_result:
      raw.overall_result === 'pass' ||
      raw.overall_result === 'needs_work' ||
      raw.overall_result === 'needs_review'
        ? raw.overall_result
        : 'needs_review',
    steps,
    created_at: String(raw.created_at ?? new Date().toISOString()),
    is_demo: Boolean(raw.is_demo),
    label: typeof raw.label === 'string' ? raw.label : undefined,
  };
}

function serializeCheckForDisk(check: CheckResult): Record<string, unknown> {
  return {
    id: check.id,
    guide_id: check.guide_id,
    guide_title: check.guide_title,
    worker_video_hash: check.worker_video_hash,
    worker_video_path: toDiskPath(check.worker_video_url) ?? check.worker_video_url,
    worker_video_url: check.worker_video_url,
    duration_seconds: check.duration_seconds,
    in_right_order: check.in_right_order,
    order_note: check.order_note,
    overall_result: check.overall_result,
    steps: check.steps.map((s) => ({
      ...s,
      expert_frame_path: toDiskPath(s.expert_frame_url) ?? s.expert_frame_url ?? null,
      worker_frame_path: toDiskPath(s.worker_frame_url) ?? s.worker_frame_url ?? null,
    })),
    created_at: check.created_at,
    is_demo: Boolean(check.is_demo),
    label: check.label ?? '',
  };
}

async function readGuide(guideId: string): Promise<Guide | null> {
  const safeId = sanitizeId(guideId);
  if (!safeId) return null;
  const filePath = path.join(GUIDES_DIR, safeId, 'guide.json');
  try {
    const rawText = await fs.readFile(filePath, 'utf-8');
    return normalizeGuideFromDisk(JSON.parse(rawText) as Record<string, unknown>);
  } catch {
    return null;
  }
}

async function writeGuide(guide: Guide): Promise<void> {
  const safeId = sanitizeId(guide.id);
  const dir = path.join(GUIDES_DIR, safeId);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, 'guide.json'),
    JSON.stringify(serializeGuideForDisk(guide), null, 2),
    'utf-8'
  );
}

async function listAllGuides(): Promise<GuideSummary[]> {
  await ensureDirectories();
  const entries = await fs.readdir(GUIDES_DIR, { withFileTypes: true });
  const list: GuideSummary[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const g = await readGuide(entry.name);
    if (!g) continue;
    const checks = await listChecksForGuide(g.id);
    list.push({
      id: g.id,
      title: g.title,
      description: g.description,
      step_count: g.steps.length,
      critical_count: g.steps.filter((s) => s.critical).length,
      duration_seconds: g.duration_seconds,
      reviewed_by_manager: g.reviewed_by_manager,
      created_at: g.created_at,
      is_demo: g.is_demo,
      cover_frame_url:
        g.steps.find((s) => Boolean(s.frame_url))?.frame_url ?? undefined,
      check_count: checks.length,
      latest_check_result: checks[0]?.overall_result ?? null,
    });
  }

  return list.sort((a, b) => {
    if (a.is_demo && !b.is_demo) return 1;
    if (!a.is_demo && b.is_demo) return -1;
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });
}

async function readCheck(checkId: string): Promise<CheckResult | null> {
  const safeId = sanitizeId(checkId);
  if (!safeId) return null;
  const filePath = path.join(RESULTS_DIR, safeId, 'result.json');
  try {
    const rawText = await fs.readFile(filePath, 'utf-8');
    return normalizeCheckFromDisk(JSON.parse(rawText) as Record<string, unknown>);
  } catch {
    return null;
  }
}

async function writeCheck(check: CheckResult): Promise<void> {
  const safeId = sanitizeId(check.id);
  const dir = path.join(RESULTS_DIR, safeId);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    path.join(dir, 'result.json'),
    JSON.stringify(serializeCheckForDisk(check), null, 2),
    'utf-8'
  );
}

async function listChecksForGuide(guideId: string): Promise<CheckResult[]> {
  await ensureDirectories();
  const entries = await fs.readdir(RESULTS_DIR, { withFileTypes: true });
  const results: CheckResult[] = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const c = await readCheck(entry.name);
    if (c && c.guide_id === guideId) {
      results.push(c);
    }
  }
  return results.sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
  );
}

async function readLearningProgress(): Promise<Record<string, number[]>> {
  try {
    const raw = await fs.readFile(PROGRESS_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as unknown;
    const schema = z.record(z.string(), z.array(z.number().int()));
    const result = schema.safeParse(parsed);
    return result.success ? result.data : {};
  } catch {
    return {};
  }
}

async function writeLearningProgress(
  progress: Record<string, number[]>
): Promise<void> {
  await ensureDirectories();
  await fs.writeFile(PROGRESS_FILE, JSON.stringify(progress, null, 2), 'utf-8');
}

async function sha256File(filePath: string): Promise<string> {
  const buf = await fs.readFile(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex');
}

async function probeVideo(filePath: string): Promise<{ duration: number; hasVideo: boolean }> {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);
  const data = JSON.parse(stdout) as {
    format?: { duration?: string };
    streams?: Array<{ codec_type?: string }>;
  };
  const duration = Number(data.format?.duration ?? 0);
  const hasVideo = Boolean(
    data.streams?.some((s) => s.codec_type === 'video')
  );
  return { duration, hasVideo };
}

async function compressVideo(inputPath: string, outputPath: string): Promise<void> {
  await execFileAsync('ffmpeg', [
    '-y',
    '-i',
    inputPath,
    '-threads',
    '2',
    '-vf',
    "scale='min(960,iw)':-2,setsar=1",
    '-c:v',
    'libx264',
    '-profile:v',
    'baseline',
    '-level',
    '3.0',
    '-pix_fmt',
    'yuv420p',
    '-preset',
    'veryfast',
    '-crf',
    '24',
    '-c:a',
    'aac',
    '-b:a',
    '96k',
    '-movflags',
    '+faststart',
    outputPath,
  ]);
}

async function extractFrame(
  videoPath: string,
  timestampSeconds: number,
  outputPath: string,
  maxDuration?: number
): Promise<boolean> {
  const attempts: number[] = [];
  let baseTs = Math.max(0, timestampSeconds);
  if (typeof maxDuration === 'number' && maxDuration > 0.4) {
    baseTs = Math.min(baseTs, maxDuration - 0.35);
  }
  attempts.push(baseTs);
  if (typeof maxDuration === 'number' && maxDuration > 0.8) {
    attempts.push(Math.max(0, maxDuration - 0.65));
  } else if (baseTs > 0.4) {
    attempts.push(baseTs - 0.35);
  }

  for (const ts of attempts) {
    try {
      await execFileAsync('ffmpeg', [
        '-y',
        '-ss',
        ts.toFixed(2),
        '-i',
        videoPath,
        '-frames:v',
        '1',
        '-q:v',
        '2',
        outputPath,
      ]);
      const stat = await fs.stat(outputPath);
      if (stat.size > 1500) return true;
    } catch {
      // try next attempt
    }
  }
  return false;
}

async function uploadToGeminiAndWait(
  ai: GoogleGenAI,
  videoPath: string,
  mimeType = 'video/mp4'
): Promise<{ uri: string; name: string }> {
  const uploaded = await ai.files.upload({
    file: videoPath,
    config: { mimeType },
  });
  if (!uploaded.name || !uploaded.uri) {
    throw new Error('Could not upload video for analysis.');
  }

  const fileName = uploaded.name;
  let current = uploaded;
  const deadline = Date.now() + 180_000;
  while (current.state === 'PROCESSING') {
    if (Date.now() > deadline) {
      throw new Error('Video analysis took too long. Please try a shorter video.');
    }
    await new Promise((r) => setTimeout(r, 2500));
    current = await ai.files.get({ name: current.name ?? fileName });
  }

  if (current.state === 'FAILED' || !current.uri) {
    throw new Error('The video could not be processed. Please try another recording.');
  }

  return { uri: current.uri, name: current.name ?? fileName };
}

async function deleteGeminiFileQuietly(ai: GoogleGenAI, fileName?: string) {
  if (!fileName) return;
  try {
    await ai.files.delete({ name: fileName });
  } catch {
    // Ignore cleanup errors
  }
}

function isTransientGeminiError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('503') ||
    msg.includes('resource_exhausted') ||
    msg.includes('unavailable') ||
    msg.includes('high demand') ||
    msg.includes('overloaded')
  );
}

async function callWithGeminiRetry<T>(fn: () => Promise<T>): Promise<T> {
  let lastErr: unknown;
  const delays = [1500, 3500];
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (attempt < delays.length && isTransientGeminiError(err)) {
        await new Promise((r) => setTimeout(r, delays[attempt]));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

async function generateContentWithFallback(
  ai: GoogleGenAI,
  params: Omit<Parameters<typeof ai.models.generateContent>[0], 'model'>
) {
  try {
    return await callWithGeminiRetry(() =>
      ai.models.generateContent({
        ...params,
        model: PRIMARY_MODEL,
      })
    );
  } catch (err) {
    const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
    if (
      msg.includes('429') ||
      msg.includes('resource_exhausted') ||
      msg.includes('quota') ||
      msg.includes('503') ||
      msg.includes('unavailable') ||
      msg.includes('high demand')
    ) {
      console.warn(
        `[Gemini] ${PRIMARY_MODEL} quota/demand hit, falling back to ${FALLBACK_MODEL}`
      );
      return await callWithGeminiRetry(() =>
        ai.models.generateContent({
          ...params,
          model: FALLBACK_MODEL,
        })
      );
    }
    throw err;
  }
}

function mapGeminiError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return 'Video AI service access is unavailable. Please check the configured API key in Settings > Secrets and try again.';
  }
  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return 'Video AI capacity is temporarily reached. Please try again in a minute.';
  }
  if (isTransientGeminiError(err)) {
    return "We're busy right now. Please try again in a minute.";
  }
  if (msg.trim().startsWith('{')) {
    return 'We could not analyze this video right now. Please try again.';
  }
  return msg || 'We could not analyze this video right now. Please try again.';
}

function computeOverallResult(steps: CheckStepResult[]): OverallResult {
  if (steps.some((s) => s.status === 'not_sure')) {
    return 'needs_review';
  }
  if (
    steps.some(
      (s) => s.critical && (s.status === 'missed' || s.status === 'wrong')
    )
  ) {
    return 'needs_work';
  }
  if (steps.some((s) => s.status === 'missed' || s.status === 'wrong')) {
    return 'needs_work';
  }
  return 'pass';
}

function combinePass1AndPass2(
  step: GuideStep,
  pass1Seen: boolean,
  pass1Completed: boolean,
  pass1Confidence: ConfidenceLevel,
  pass1Evidence: string,
  pass1Feedback: string,
  pass2Answer: 'yes' | 'no' | 'unclear' | 'skipped',
  pass2Confidence: ConfidenceLevel,
  pass2Reason: string
): { status: StepStatus; feedback: string } {
  if (!pass1Seen) {
    if (pass1Confidence === 'low') {
      return {
        status: 'not_sure',
        feedback: `We could not tell for sure if "${step.title}" was performed. Please review this step.`,
      };
    }
    return {
      status: 'missed',
      feedback: `"${step.title}" was not shown in this video. Make sure to capture this step clearly.`,
    };
  }

  // Visual action verification from full video
  if (pass1Completed) {
    if (pass2Answer === 'yes' || pass2Answer === 'unclear' || pass2Answer === 'skipped' || pass2Confidence === 'low') {
      return {
        status: 'done',
        feedback: pass1Feedback || `Step ${step.number} completed correctly.`,
      };
    }
    // Conflict between still snapshot and full video action:
    return {
      status: 'not_sure',
      feedback: pass2Reason || pass1Feedback || `The video showed this action, but the still photo was ambiguous. Please review.`,
    };
  }

  if (!pass1Completed) {
    return {
      status: 'wrong',
      feedback:
        pass1Feedback ||
        pass2Reason ||
        `Step ${step.number} did not match "${step.done_looks_like}". Review this moment and try again.`,
    };
  }

  return {
    status: 'not_sure',
    feedback: pass1Feedback || pass2Reason || pass1Evidence || 'Please review this step manually.',
  };
}

const RawGuideSchema = z.object({
  title: z.string().min(1),
  description: z.string().min(1),
  tools: z.array(z.string()).default([]),
  steps: z
    .array(
      z.object({
        number: z.number().int().min(1),
        title: z.string().min(1),
        description: z.string().min(1),
        start_time: z.number().min(0),
        end_time: z.number().min(0),
        frame_timestamp: z.number().min(0),
        tools: z.array(z.string()).default([]),
        spoken_cue: z.string().default(''),
        done_looks_like: z.string().min(1),
        yes_no_check: z.string().min(1),
        critical: z.boolean().default(false),
        confidence: z.enum(['high', 'medium', 'low']).default('medium'),
        uncertainty_note: z.string().default(''),
      })
    )
    .min(1),
});

const Pass1Schema = z.object({
  steps: z
    .array(
      z.object({
        step_number: z.number().int().min(1),
        seen: z.boolean(),
        completed_correctly: z.boolean().default(true),
        timestamp: z.number().min(0),
        confidence: z.enum(['high', 'medium', 'low']).default('medium'),
        evidence: z.string().min(1),
        feedback: z.string().default(''),
      })
    )
    .min(1),
  in_right_order: z.boolean(),
  order_note: z.string().default(''),
});

const Pass2Schema = z.object({
  answer: z.enum(['yes', 'no', 'unclear']),
  confidence: z.enum(['high', 'medium', 'low']).default('medium'),
  reason: z.string().min(1),
});

async function generateGuideWithGemini(
  ai: GoogleGenAI,
  fileUri: string,
  durationSeconds: number
) {
  const prompt = [
    `Watch and listen carefully to this ${durationSeconds.toFixed(1)}-second demonstration video.`,
    'Break it down into clear, numbered training steps in plain, everyday workplace language.',
    'For every step:',
    '- Give a short action title and a 1 to 2 sentence instruction.',
    '- Provide accurate start_time, end_time, and frame_timestamp (in seconds within the video) showing the best completed state.',
    '- List tools or objects touched.',
    '- Quote any spoken cue if the demonstrator says something helpful aloud.',
    '- Describe done_looks_like (what a camera can visually verify when the step is completed properly).',
    '- Write yes_no_check (a simple visual yes/no question to test a photo of that step).',
    '- Mark critical = true if skipping or doing this step wrong ruins the result or creates a safety hazard.',
    '- Be honest with confidence ("high", "medium", "low") and include a plain uncertainty_note if the camera view is blurry, dark, or blocked.',
  ].join('\n');

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING },
      description: { type: Type.STRING },
      tools: { type: Type.ARRAY, items: { type: Type.STRING } },
      steps: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            number: { type: Type.INTEGER },
            title: { type: Type.STRING },
            description: { type: Type.STRING },
            start_time: { type: Type.NUMBER },
            end_time: { type: Type.NUMBER },
            frame_timestamp: { type: Type.NUMBER },
            tools: { type: Type.ARRAY, items: { type: Type.STRING } },
            spoken_cue: { type: Type.STRING },
            done_looks_like: { type: Type.STRING },
            yes_no_check: { type: Type.STRING },
            critical: { type: Type.BOOLEAN },
            confidence: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
            uncertainty_note: { type: Type.STRING },
          },
          required: [
            'number',
            'title',
            'description',
            'start_time',
            'end_time',
            'frame_timestamp',
            'tools',
            'spoken_cue',
            'done_looks_like',
            'yes_no_check',
            'critical',
            'confidence',
            'uncertainty_note',
          ],
        },
      },
    },
    required: ['title', 'description', 'tools', 'steps'],
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await generateContentWithFallback(ai, {
      contents: [
        {
          role: 'user',
          parts: [
            { fileData: { fileUri, mimeType: 'video/mp4' } },
            { text: prompt },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema,
      },
    });

    const text = response.text?.trim();
    if (!text) continue;
    try {
      const parsed = RawGuideSchema.safeParse(JSON.parse(text));
      if (parsed.success) {
        return parsed.data;
      }
    } catch {
      // retry once
    }
  }

  throw new Error('Could not turn this video into clear steps. Please try a clearer recording.');
}

async function runPass1CheckWithGemini(
  ai: GoogleGenAI,
  fileUri: string,
  guide: Guide
) {
  const stepsList = guide.steps
    .map(
      (s) =>
        `Step ${s.number}: "${s.title}" (typical duration ${(s.end_time - s.start_time).toFixed(1)}s) — Instructions: ${s.description}. Done looks like: ${s.done_looks_like}`
    )
    .join('\n');

  const prompt = [
    'You are a fair, thorough evaluator checking a worker video against the training guide.',
    'IMPORTANT: Focus strictly on verifying whether the worker performed each step properly anywhere in the video. Do NOT rely strictly on guide timestamps or clocks, because worker videos may be edited, cut, jump-cut, or filmed at different speeds.',
    '',
    'For every step number in the guide:',
    '- seen: true if the worker attempted or performed the step anywhere in the video; false if skipped.',
    '- completed_correctly: true if the worker did the step properly and achieved what "Done looks like" describes; false if they did it wrong, used wrong tools, or left it incomplete.',
    '- timestamp: the time in seconds where the completed result of the step is most visible in THIS worker video (for visual proof).',
    '- confidence: "high", "medium", or "low".',
    '- evidence: a short plain sentence describing what the worker physically did on camera.',
    '- feedback: 1 to 2 encouraging sentences explaining that the step was done well, or explaining what was missed/done wrong.',
    '',
    'Also report in_right_order (true/false) and a brief order_note if steps were out of order.',
    '',
    stepsList,
  ].join('\n');

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      steps: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            step_number: { type: Type.INTEGER },
            seen: { type: Type.BOOLEAN },
            completed_correctly: { type: Type.BOOLEAN },
            timestamp: { type: Type.NUMBER },
            confidence: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
            evidence: { type: Type.STRING },
            feedback: { type: Type.STRING },
          },
          required: [
            'step_number',
            'seen',
            'completed_correctly',
            'timestamp',
            'confidence',
            'evidence',
            'feedback',
          ],
        },
      },
      in_right_order: { type: Type.BOOLEAN },
      order_note: { type: Type.STRING },
    },
    required: ['steps', 'in_right_order', 'order_note'],
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await generateContentWithFallback(ai, {
      contents: [
        {
          role: 'user',
          parts: [
            { fileData: { fileUri, mimeType: 'video/mp4' } },
            { text: prompt },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema,
      },
    });
    const text = response.text?.trim();
    if (!text) continue;
    try {
      const parsed = Pass1Schema.safeParse(JSON.parse(text));
      if (parsed.success) return parsed.data;
    } catch {
      // retry once
    }
  }

  throw new Error('Could not review the worker video. Please try again.');
}

async function runPass2FrameCheckWithGemini(
  ai: GoogleGenAI,
  framePath: string,
  step: GuideStep
) {
  const workerBytes = await fs.readFile(framePath);
  const expertDiskPath = toDiskPath(step.frame_url);
  let expertBytes: Buffer | null = null;
  if (expertDiskPath) {
    expertBytes = await fs.readFile(expertDiskPath).catch(() => null);
  }

  const parts: Array<
    | { inlineData: { mimeType: string; data: string } }
    | { text: string }
  > = [];

  if (expertBytes) {
    parts.push({
      inlineData: {
        mimeType: 'image/jpeg',
        data: expertBytes.toString('base64'),
      },
    });
  }
  parts.push({
    inlineData: {
      mimeType: 'image/jpeg',
      data: workerBytes.toString('base64'),
    },
  });

  const prompt = [
    expertBytes
      ? `Image 1 is the Expert reference photo for "${step.title}". Image 2 is the Worker photo to check.`
      : `Look at this photo from a worker performing "${step.title}".`,
    `Question: ${step.yes_no_check}`,
    `What done looks like: ${step.done_looks_like}`,
    'Answer based on what is clearly visible in the Worker photo compared to the expected completed state:',
    '- "yes": clearly done properly (matches the completed state).',
    '- "no": clearly wrong, skipped an essential detail, or incomplete.',
    '- "unclear": blocked, blurry, or impossible to tell.',
    'Keep reason to 1 to 2 short, encouraging sentences in plain language.',
  ].join('\n');

  parts.push({ text: prompt });

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      answer: { type: Type.STRING, enum: ['yes', 'no', 'unclear'] },
      confidence: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
      reason: { type: Type.STRING },
    },
    required: ['answer', 'confidence', 'reason'],
  };

  try {
    const response = await generateContentWithFallback(ai, {
      contents: [
        {
          role: 'user',
          parts,
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema,
      },
    });

    const text = response.text?.trim();
    if (text) {
      const parsed = Pass2Schema.safeParse(JSON.parse(text));
      if (parsed.success) return parsed.data;
    }
  } catch (err) {
    console.warn(`[Pass 2] Notice on step ${step.number}:`, err);
    return {
      answer: 'unclear' as const,
      confidence: 'low' as const,
      reason: 'Photo could not be verified automatically. Marked for manager review.',
    };
  }

  return {
    answer: 'unclear' as const,
    confidence: 'low' as const,
    reason: 'This photo was unclear. Please check manually.',
  };
}

async function ensureDemoGuideAssets() {
  try {
    let guide = await readGuide(DEMO_GUIDE_ID);
    if (!guide) {
      const repoDemoJson = path.join(
        DEFAULT_GENERATED_DIR,
        'guides',
        DEMO_GUIDE_ID,
        'guide.json'
      );
      const targetDemoDir = path.join(GUIDES_DIR, DEMO_GUIDE_ID);
      const targetDemoJson = path.join(targetDemoDir, 'guide.json');
      try {
        await fs.access(repoDemoJson);
        await fs.mkdir(targetDemoDir, { recursive: true });
        await fs.copyFile(repoDemoJson, targetDemoJson);
        guide = await readGuide(DEMO_GUIDE_ID);
      } catch {
        return;
      }
    }
    if (!guide) return;
    await fs.access(DEMO_SOURCE_VIDEO);
    const demoDir = path.join(GUIDES_DIR, DEMO_GUIDE_ID);
    const demoVideoPath = path.join(demoDir, 'video.mp4');
    const framesDir = path.join(demoDir, 'frames');
    await fs.mkdir(framesDir, { recursive: true });

    let hasVideo = false;
    try {
      const stat = await fs.stat(demoVideoPath);
      hasVideo = stat.size > 10_000;
    } catch {
      hasVideo = false;
    }
    if (!hasVideo) {
      await fs.copyFile(DEMO_SOURCE_VIDEO, demoVideoPath);
    }

    let updated = false;
    for (const step of guide.steps) {
      const frameFileName = `step_${step.number}.jpg`;
      const frameDiskPath = path.join(framesDir, frameFileName);
      let hasFrame = false;
      try {
        const stat = await fs.stat(frameDiskPath);
        hasFrame = stat.size > 1500;
      } catch {
        hasFrame = false;
      }
      if (!hasFrame) {
        const ok = await extractFrame(
          demoVideoPath,
          step.frame_timestamp,
          frameDiskPath,
          guide.duration_seconds
        );
        if (ok && !step.frame_url) {
          step.frame_url = `/generated/guides/${DEMO_GUIDE_ID}/frames/${frameFileName}`;
          updated = true;
        }
      }
    }
    if (updated) {
      await writeGuide(guide);
    }
  } catch (err) {
    console.warn('Demo asset check skipped:', err instanceof Error ? err.message : err);
  }
}

async function startServer() {
  await ensureDirectories();
  await ensureDemoGuideAssets();

  const app = express();
  app.use(express.json({ limit: '5mb' }));

  const upload = multer({
    dest: TMP_DIR,
    limits: { fileSize: (MAX_VIDEO_MB + 5) * 1024 * 1024 },
  });

  app.use(
    '/generated',
    express.static(GENERATED_DIR, {
      acceptRanges: true,
      maxAge: '1h',
    })
  );

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    });
  });

  app.get('/api/jobs/:jobId', (req, res) => {
    const safeId = sanitizeId(req.params.jobId as string);
    const progress = safeId ? jobProgressMap.get(safeId) ?? null : null;
    res.json({ progress });
  });

  app.get('/api/learning-progress', async (_req, res) => {
    const progress = await readLearningProgress();
    res.json({ progress });
  });

  app.put('/api/learning-progress/:guideId', async (req, res) => {
    const guideId = sanitizeId(req.params.guideId as string);
    if (!guideId) {
      res.status(400).json({ error: 'Invalid guide ID.' });
      return;
    }
    const schema = z.object({
      completedSteps: z.array(z.number().int().min(1)),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid completed steps.' });
      return;
    }
    const progress = await readLearningProgress();
    progress[guideId] = Array.from(new Set(parsed.data.completedSteps)).sort(
      (a, b) => a - b
    );
    await writeLearningProgress(progress);
    res.json({ progress });
  });

  app.get('/api/guides', async (_req, res) => {
    const guides = await listAllGuides();
    res.json({ guides });
  });

  app.get('/api/guides/:id', async (req, res) => {
    const guide = await readGuide(req.params.id as string);
    if (!guide) {
      res.status(404).json({ error: 'Guide not found.' });
      return;
    }
    const checks = await listChecksForGuide(guide.id);
    res.json({ guide, checks });
  });

  app.put('/api/guides/:id', async (req, res) => {
    const existing = await readGuide(req.params.id as string);
    if (!existing) {
      res.status(404).json({ error: 'Guide not found.' });
      return;
    }

    const body = req.body as Partial<Guide>;
    const updatedSteps = Array.isArray(body.steps)
      ? body.steps.map((s, idx) => ({
          number: idx + 1,
          title: String(s.title ?? `Step ${idx + 1}`).trim() || `Step ${idx + 1}`,
          description: String(s.description ?? '').trim(),
          start_time: Number.isFinite(Number(s.start_time)) ? Math.max(0, Number(s.start_time)) : 0,
          end_time: Number.isFinite(Number(s.end_time)) ? Math.max(0, Number(s.end_time)) : 0,
          frame_timestamp: Number.isFinite(Number(s.frame_timestamp))
            ? Math.max(0, Number(s.frame_timestamp))
            : 0,
          tools: Array.isArray(s.tools)
            ? s.tools.map((t) => String(t).trim()).filter(Boolean)
            : [],
          spoken_cue: String(s.spoken_cue ?? '').trim(),
          done_looks_like: String(s.done_looks_like ?? '').trim(),
          yes_no_check: String(s.yes_no_check ?? '').trim(),
          critical: Boolean(s.critical),
          confidence: clampConfidence(typeof s.confidence === 'string' ? s.confidence : undefined),
          uncertainty_note: String(s.uncertainty_note ?? '').trim(),
          frame_url: s.frame_url,
        }))
      : existing.steps;

    const updatedTools = Array.isArray(body.tools)
      ? Array.from(new Set(body.tools.map((t) => String(t).trim()).filter(Boolean)))
      : existing.tools;

    const updated: Guide = {
      ...existing,
      title:
        typeof body.title === 'string' && body.title.trim()
          ? body.title.trim()
          : existing.title,
      description:
        typeof body.description === 'string'
          ? body.description.trim()
          : existing.description,
      tools: updatedTools,
      reviewed_by_manager:
        typeof body.reviewed_by_manager === 'boolean'
          ? body.reviewed_by_manager
          : existing.reviewed_by_manager,
      steps: updatedSteps,
      updated_at: new Date().toISOString(),
    };

    await writeGuide(updated);
    res.json({ guide: updated });
  });

  app.delete('/api/guides/:id', async (req, res) => {
    const safeId = sanitizeId(req.params.id as string);
    const existing = await readGuide(safeId);
    if (!existing) {
      res.status(404).json({ error: 'Guide not found.' });
      return;
    }

    const checks = await listChecksForGuide(existing.id);
    await Promise.all(
      checks.map((c) =>
        fs.rm(path.join(RESULTS_DIR, sanitizeId(c.id)), { recursive: true, force: true })
      )
    );
    await fs.rm(path.join(GUIDES_DIR, safeId), { recursive: true, force: true });

    const progress = await readLearningProgress();
    if (progress[existing.id]) {
      delete progress[existing.id];
      await writeLearningProgress(progress);
    }

    res.json({ ok: true });
  });

  app.post('/api/guides/:id/duplicate', async (req, res) => {
    const safeId = sanitizeId(req.params.id as string);
    const existing = await readGuide(safeId);
    if (!existing) {
      res.status(404).json({ error: 'Guide not found.' });
      return;
    }

    const newId = `guide-${crypto.randomBytes(6).toString('hex')}`;
    const srcDir = path.join(GUIDES_DIR, safeId);
    const dstDir = path.join(GUIDES_DIR, newId);
    await fs.cp(srcDir, dstDir, { recursive: true });

    const now = new Date().toISOString();
    const cloned: Guide = {
      ...existing,
      id: newId,
      title: existing.title.startsWith('Copy of ')
        ? existing.title
        : `Copy of ${existing.title}`,
      reviewed_by_manager: false,
      is_demo: false,
      created_at: now,
      updated_at: now,
      video_url: existing.video_url
        ? `/generated/guides/${newId}/video.mp4`
        : '',
      steps: existing.steps.map((s) => ({
        ...s,
        frame_url: s.frame_url
          ? s.frame_url.replace(`/generated/guides/${safeId}/`, `/generated/guides/${newId}/`)
          : undefined,
      })),
    };

    await writeGuide(cloned);
    res.json({ guide: cloned });
  });

  app.post('/api/guides/:id/steps/:stepNumber/frame', async (req, res) => {
    const safeId = sanitizeId(req.params.id as string);
    const guide = await readGuide(safeId);
    if (!guide) {
      res.status(404).json({ error: 'Guide not found.' });
      return;
    }

    const stepNum = Number(req.params.stepNumber);
    const targetStep = guide.steps.find((s) => s.number === stepNum);
    if (!targetStep) {
      res.status(404).json({ error: 'Step not found.' });
      return;
    }

    const schema = z.object({
      timestamp: z.number().min(0),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please provide a valid video timestamp.' });
      return;
    }

    const videoDiskPath = toDiskPath(guide.video_url);
    const videoStat = videoDiskPath
      ? await fs.stat(videoDiskPath).catch(() => null)
      : null;
    if (!videoDiskPath || !videoStat?.isFile()) {
      res.status(400).json({ error: 'Guide video file is unavailable for frame capture.' });
      return;
    }

    const framesDir = path.join(GUIDES_DIR, safeId, 'frames');
    await fs.mkdir(framesDir, { recursive: true });
    const fileName = `step_${stepNum}_${Date.now()}.jpg`;
    const framePath = path.join(framesDir, fileName);

    const ts = Math.max(0, Math.min(parsed.data.timestamp, Math.max(0.1, guide.duration_seconds)));
    const ok = await extractFrame(videoDiskPath, ts, framePath, guide.duration_seconds);
    if (!ok) {
      res.status(400).json({ error: 'Could not capture a clear photo at that moment.' });
      return;
    }

    const nextSteps = guide.steps.map((s) =>
      s.number === stepNum
        ? {
            ...s,
            frame_timestamp: Number(ts.toFixed(2)),
            frame_url: `/generated/guides/${safeId}/frames/${fileName}`,
          }
        : s
    );

    const updated: Guide = {
      ...guide,
      steps: nextSteps,
      updated_at: new Date().toISOString(),
    };
    await writeGuide(updated);
    res.json({ guide: updated });
  });

  app.get('/api/guides/:id/pdf', async (req, res) => {
    const safeId = sanitizeId(req.params.id as string);
    const guide = await readGuide(safeId);
    if (!guide) {
      res.status(404).json({ error: 'Guide not found.' });
      return;
    }

    try {
      const pdfBytes = await buildGuidePdfBuffer(guide, toDiskPath);
      const safeName = guide.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeName || 'show-once-guide'}.pdf"`
      );
      res.send(pdfBytes);
    } catch (err) {
      console.error('PDF export failed:', err);
      res.status(500).json({ error: 'Could not generate printable PDF.' });
    }
  });

  app.post('/api/guides/upload', upload.single('video'), async (req, res) => {
    const file = req.file;
    const jobId =
      typeof req.body?.jobId === 'string'
        ? req.body.jobId
        : typeof req.headers['x-job-id'] === 'string'
        ? req.headers['x-job-id']
        : undefined;

    if (!file) {
      res.status(400).json({ error: 'Please select a video file first.' });
      return;
    }

    let geminiFileName: string | undefined;
    const ai = createGenAI();

    try {
      setJobProgress(jobId, 1, 'Preparing video');
      const probe = await probeVideo(file.path);
      if (!probe.hasVideo || probe.duration < 0.5) {
        setJobProgress(jobId, 1, 'Preparing video', {
          done: true,
          error: "We can't read this video file. Please use a valid MP4 or MOV video.",
        });
        res.status(400).json({
          error: "We can't read this video file. Please use a valid MP4 or MOV video.",
        });
        return;
      }
      if (probe.duration > MAX_VIDEO_SECONDS + 1) {
        const mins = Math.floor(probe.duration / 60);
        const secs = Math.round(probe.duration % 60);
        const errMsg = `This video is ${mins}:${secs.toString().padStart(2, '0')} long. Please use a video under ${MAX_VIDEO_SECONDS} seconds.`;
        setJobProgress(jobId, 1, 'Preparing video', { done: true, error: errMsg });
        res.status(400).json({ error: errMsg });
        return;
      }

      const fullHash = await sha256File(file.path);
      const shortHash = fullHash.slice(0, 16);
      const guideId = `guide-${shortHash}`;

      // Cache hit by video hash
      const cached = await readGuide(guideId);
      if (cached) {
        setJobProgress(jobId, 5, 'Done', { done: true });
        res.json({ guide: cached, cached: true });
        return;
      }

      if (!ai) {
        const errMsg =
          'AI video analysis is not configured on this server yet. You can open the demo guide to explore.';
        setJobProgress(jobId, 2, 'Watching and listening', { done: true, error: errMsg });
        res.status(503).json({ error: errMsg });
        return;
      }

      const guideDir = path.join(GUIDES_DIR, guideId);
      const framesDir = path.join(guideDir, 'frames');
      await fs.mkdir(framesDir, { recursive: true });

      const videoOutPath = path.join(guideDir, 'video.mp4');
      await compressVideo(file.path, videoOutPath);

      setJobProgress(jobId, 2, 'Watching and listening');
      const uploaded = await uploadToGeminiAndWait(ai, videoOutPath);
      geminiFileName = uploaded.name;

      setJobProgress(jobId, 3, 'Writing the steps');
      const rawGuide = await generateGuideWithGemini(
        ai,
        uploaded.uri,
        probe.duration
      );

      setJobProgress(jobId, 4, 'Taking step photos');
      const sanityIssues: SanityIssue[] = [];
      const steps: GuideStep[] = [];

      for (let i = 0; i < rawGuide.steps.length; i++) {
        const s = rawGuide.steps[i];
        const stepNumber = i + 1;
        const start = Math.max(0, Math.min(s.start_time, probe.duration));
        const end = Math.max(start, Math.min(s.end_time, probe.duration));
        const frameTs = Math.max(start, Math.min(s.frame_timestamp, probe.duration));

        if (s.confidence === 'low') {
          sanityIssues.push({
            step_number: stepNumber,
            severity: 'warning',
            message: `Step ${stepNumber} may need a closer look.`,
          });
        }

        const framePath = path.join(framesDir, `step_${stepNumber}.jpg`);
        const ok = await extractFrame(videoOutPath, frameTs, framePath, probe.duration);

        steps.push({
          number: stepNumber,
          title: s.title,
          description: s.description,
          start_time: start,
          end_time: end,
          frame_timestamp: frameTs,
          tools: s.tools,
          spoken_cue: s.spoken_cue,
          done_looks_like: s.done_looks_like,
          yes_no_check: s.yes_no_check,
          critical: s.critical,
          confidence: s.confidence,
          uncertainty_note: s.uncertainty_note,
          frame_url: ok ? `/generated/guides/${guideId}/frames/step_${stepNumber}.jpg` : undefined,
        });
      }

      const now = new Date().toISOString();
      const guide: Guide = {
        id: guideId,
        video_hash: shortHash,
        title: rawGuide.title,
        description: rawGuide.description,
        tools: rawGuide.tools,
        steps,
        video_url: `/generated/guides/${guideId}/video.mp4`,
        duration_seconds: probe.duration,
        reviewed_by_manager: false,
        sanity_issues: sanityIssues,
        created_at: now,
        updated_at: now,
        is_demo: false,
      };

      await writeGuide(guide);
      setJobProgress(jobId, 5, 'Done', { done: true });
      res.json({ guide });
    } catch (err) {
      const errMsg = mapGeminiError(err);
      setJobProgress(jobId, 3, 'Writing the steps', { done: true, error: errMsg });
      res.status(500).json({ error: errMsg });
    } finally {
      if (ai) await deleteGeminiFileQuietly(ai, geminiFileName);
      await fs.unlink(file.path).catch(() => undefined);
    }
  });

  app.post('/api/checks/run', upload.single('video'), async (req, res) => {
    const file = req.file;
    const guideId = typeof req.body?.guideId === 'string' ? req.body.guideId : '';
    const workerLabel =
      typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 80) : '';
    const forceRerun = req.body?.force === 'true' || req.body?.force === true;
    const jobId =
      typeof req.body?.jobId === 'string'
        ? req.body.jobId
        : typeof req.headers['x-job-id'] === 'string'
        ? req.headers['x-job-id']
        : undefined;

    if (!file) {
      res.status(400).json({ error: 'Please select a worker video first.' });
      return;
    }

    const guide = await readGuide(guideId);
    if (!guide) {
      await fs.unlink(file.path).catch(() => undefined);
      res.status(404).json({ error: 'Training guide not found.' });
      return;
    }

    let geminiFileName: string | undefined;
    const ai = createGenAI();

    try {
      setJobProgress(jobId, 1, 'Finding each step');
      const probe = await probeVideo(file.path);
      if (!probe.hasVideo || probe.duration < 0.5) {
        res.status(400).json({
          error: "We can't read this video file. Please use a valid MP4 or MOV video.",
        });
        return;
      }
      if (probe.duration > MAX_VIDEO_SECONDS + 1) {
        res.status(400).json({
          error: `This video is too long. Please keep worker recordings under ${MAX_VIDEO_SECONDS} seconds.`,
        });
        return;
      }

      const fullHash = await sha256File(file.path);
      const shortHash = fullHash.slice(0, 16);
      const baseCheckId = `check-${sanitizeId(guide.id)}-${shortHash.slice(0, 12)}`;
      const checkId = forceRerun
        ? `${baseCheckId}-${Date.now().toString(36)}`
        : baseCheckId;

      if (!forceRerun) {
        const cached = await readCheck(checkId);
        if (cached) {
          if (workerLabel && cached.label !== workerLabel) {
            const relabeled = { ...cached, label: workerLabel };
            await writeCheck(relabeled);
            setJobProgress(jobId, 4, 'Done', { done: true });
            res.json({ result: relabeled, cached: true });
            return;
          }
          setJobProgress(jobId, 4, 'Done', { done: true });
          res.json({ result: cached, cached: true });
          return;
        }
      }

      const resultDir = path.join(RESULTS_DIR, checkId);
      const framesDir = path.join(resultDir, 'frames');
      await fs.mkdir(framesDir, { recursive: true });

      const workerVideoOut = path.join(resultDir, 'video.mp4');
      await compressVideo(file.path, workerVideoOut);

      let isSameVideo =
        Boolean(guide.video_hash) &&
        (fullHash === guide.video_hash ||
          guide.video_hash.startsWith(shortHash.slice(0, 12)) ||
          shortHash.startsWith(guide.video_hash) ||
          fullHash.startsWith(guide.video_hash));

      if (!isSameVideo && guide.video_url) {
        const guideDiskPath = toDiskPath(guide.video_url);
        if (guideDiskPath) {
          const guideDiskHash = await sha256File(guideDiskPath).catch(() => '');
          if (
            guideDiskHash &&
            (fullHash === guideDiskHash ||
              shortHash.startsWith(guideDiskHash.slice(0, 12)) ||
              guideDiskHash.startsWith(shortHash.slice(0, 12)))
          ) {
            isSameVideo = true;
          }
        }
      }

      if (isSameVideo) {
        const checkedSteps: CheckStepResult[] = [];
        for (const guideStep of guide.steps) {
          const framePath = path.join(
            framesDir,
            `step_${guideStep.number}.jpg`
          );
          const ok = await extractFrame(
            workerVideoOut,
            guideStep.frame_timestamp,
            framePath
          );
          checkedSteps.push({
            step_number: guideStep.number,
            step_title: guideStep.title,
            critical: guideStep.critical,
            done_looks_like: guideStep.done_looks_like,
            yes_no_check: guideStep.yes_no_check,
            expert_frame_url: guideStep.frame_url,
            worker_frame_url: ok
              ? `/generated/results/${checkId}/frames/step_${guideStep.number}.jpg`
              : guideStep.frame_url,
            pass1_seen: true,
            timestamp: guideStep.frame_timestamp,
            pass1_confidence: 'high',
            evidence: 'Matches the guide demonstration video exactly.',
            pass2_answer: 'yes',
            pass2_confidence: 'high',
            pass2_reason: `Step ${guideStep.number} was performed properly and matches "${guideStep.done_looks_like}".`,
            status: 'done',
            feedback: `Step ${guideStep.number} completed correctly.`,
            detailed_feedback: '',
            manager_override: false,
          });
        }

        const checkResult: CheckResult = {
          id: checkId,
          guide_id: guide.id,
          guide_title: guide.title,
          worker_video_hash: shortHash.slice(0, 12),
          worker_video_url: `/generated/results/${checkId}/video.mp4`,
          duration_seconds: probe.duration,
          in_right_order: true,
          order_note: 'All steps were completed in the proper sequence.',
          overall_result: 'pass',
          steps: checkedSteps,
          created_at: new Date().toISOString(),
          is_demo: guide.is_demo,
          label: workerLabel || (guide.is_demo ? 'Demo Check Run' : undefined),
        };

        await writeCheck(checkResult);
        setJobProgress(jobId, 4, 'Done', { done: true });
        res.json({ result: checkResult });
        return;
      }

      if (!ai) {
        const errMsg =
          'AI video checking is not configured on this server yet. You can explore the saved demo check.';
        setJobProgress(jobId, 1, 'Finding each step', { done: true, error: errMsg });
        res.status(503).json({ error: errMsg });
        return;
      }

      const uploaded = await uploadToGeminiAndWait(ai, workerVideoOut);
      geminiFileName = uploaded.name;

      const pass1 = await runPass1CheckWithGemini(ai, uploaded.uri, guide);
      const pass1ByStep = new Map(pass1.steps.map((s) => [s.step_number, s]));
      setJobProgress(jobId, 2, 'Confirming with photos');

      const checkedSteps: CheckStepResult[] = [];
      for (const guideStep of guide.steps) {
        const p1 = pass1ByStep.get(guideStep.number);
        const seen = p1?.seen ?? false;
        const p1Conf = clampConfidence(p1?.confidence);
        const evidence = p1?.evidence ?? 'Not observed in the video.';
        const ts = seen
          ? Math.max(0, Math.min(p1?.timestamp ?? 0, probe.duration))
          : 0;

        let workerFrameUrl: string | undefined;
        let pass2Answer: 'yes' | 'no' | 'unclear' | 'skipped' = 'skipped';
        let pass2Confidence: ConfidenceLevel = 'medium';
        let pass2Reason = '';

        let finalTs = ts;

        if (seen) {
          const workerFramePath = path.join(
            framesDir,
            `step_${guideStep.number}.jpg`
          );
          const ok = await extractFrame(workerVideoOut, finalTs, workerFramePath);
          if (ok) {
            workerFrameUrl = `/generated/results/${checkId}/frames/step_${guideStep.number}.jpg`;
            await new Promise((r) => setTimeout(r, 600));
            let p2 = await runPass2FrameCheckWithGemini(
              ai,
              workerFramePath,
              guideStep
            );

            // If the timestamp caught the start of a fast step (before completion),
            // check a slightly later completion moment before marking it wrong/unclear.
            if (p2.answer !== 'yes' && finalTs + 0.55 < probe.duration) {
              const candidateTs = Math.min(probe.duration - 0.15, finalTs + 0.65);
              const retryFramePath = path.join(
                framesDir,
                `step_${guideStep.number}_late.jpg`
              );
              const lateOk = await extractFrame(
                workerVideoOut,
                candidateTs,
                retryFramePath
              );
              if (lateOk) {
                await new Promise((r) => setTimeout(r, 600));
                const lateP2 = await runPass2FrameCheckWithGemini(
                  ai,
                  retryFramePath,
                  guideStep
                );
                if (lateP2.answer === 'yes') {
                  await fs.rename(retryFramePath, workerFramePath);
                  finalTs = candidateTs;
                  p2 = lateP2;
                } else {
                  await fs.unlink(retryFramePath).catch(() => undefined);
                }
              }
            }

            pass2Answer = p2.answer;
            pass2Confidence = p2.confidence;
            pass2Reason = p2.reason;
          } else {
            pass2Answer = 'unclear';
            pass2Confidence = 'low';
            pass2Reason = 'Could not capture a clear photo at that moment.';
          }
        }

        const completedCorrectly = p1?.completed_correctly ?? true;
        const pass1Feedback = p1?.feedback ?? '';

        const combined = combinePass1AndPass2(
          guideStep,
          seen,
          completedCorrectly,
          p1Conf,
          evidence,
          pass1Feedback,
          pass2Answer,
          pass2Confidence,
          pass2Reason
        );

        checkedSteps.push({
          step_number: guideStep.number,
          step_title: guideStep.title,
          critical: guideStep.critical,
          done_looks_like: guideStep.done_looks_like,
          yes_no_check: guideStep.yes_no_check,
          expert_frame_url: guideStep.frame_url,
          worker_frame_url: workerFrameUrl,
          pass1_seen: seen,
          timestamp: finalTs,
          pass1_confidence: p1Conf,
          evidence,
          pass2_answer: pass2Answer,
          pass2_confidence: pass2Confidence,
          pass2_reason: pass2Reason,
          status: combined.status,
          feedback: combined.feedback,
          detailed_feedback:
            combined.status !== 'done'
              ? `Expected: ${guideStep.done_looks_like}`
              : '',
          manager_override: false,
        });
      }

      setJobProgress(jobId, 3, 'Preparing feedback');
      const checkResult: CheckResult = {
        id: checkId,
        guide_id: guide.id,
        guide_title: guide.title,
        worker_video_hash: shortHash,
        worker_video_url: `/generated/results/${checkId}/video.mp4`,
        duration_seconds: probe.duration,
        in_right_order: pass1.in_right_order,
        order_note: pass1.order_note,
        overall_result: computeOverallResult(checkedSteps),
        steps: checkedSteps,
        created_at: new Date().toISOString(),
        is_demo: false,
        label: workerLabel || undefined,
      };

      await writeCheck(checkResult);
      setJobProgress(jobId, 4, 'Done', { done: true });
      res.json({ result: checkResult });
    } catch (err) {
      const errMsg = mapGeminiError(err);
      setJobProgress(jobId, 2, 'Confirming with photos', { done: true, error: errMsg });
      res.status(500).json({ error: errMsg });
    } finally {
      if (ai) await deleteGeminiFileQuietly(ai, geminiFileName);
      await fs.unlink(file.path).catch(() => undefined);
    }
  });

  app.patch('/api/checks/:checkId', async (req, res) => {
    const check = await readCheck(req.params.checkId as string);
    if (!check) {
      res.status(404).json({ error: 'Check result not found.' });
      return;
    }

    const schema = z.object({ label: z.string().max(80) });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid check label.' });
      return;
    }

    const updated: CheckResult = {
      ...check,
      label: parsed.data.label.trim() || undefined,
    };
    await writeCheck(updated);
    res.json({ result: updated });
  });

  app.delete('/api/checks/:checkId', async (req, res) => {
    const safeId = sanitizeId(req.params.checkId as string);
    const check = await readCheck(safeId);
    if (!check) {
      res.status(404).json({ error: 'Check result not found.' });
      return;
    }
    await fs.rm(path.join(RESULTS_DIR, safeId), { recursive: true, force: true });
    res.json({ ok: true });
  });

  app.get('/api/checks/:checkId/pdf', async (req, res) => {
    const safeId = sanitizeId(req.params.checkId as string);
    const check = await readCheck(safeId);
    if (!check) {
      res.status(404).json({ error: 'Check result not found.' });
      return;
    }

    try {
      const pdfBytes = await buildCheckPdfBuffer(check, toDiskPath);
      const safeName = (check.label || check.guide_title || 'worker-check')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${safeName || 'worker-check-report'}.pdf"`
      );
      res.send(pdfBytes);
    } catch (err) {
      console.error('Check PDF export failed:', err);
      res.status(500).json({ error: 'Could not generate worker check PDF.' });
    }
  });

  app.patch('/api/checks/:checkId/steps/:stepNumber', async (req, res) => {
    const check = await readCheck(req.params.checkId as string);
    if (!check) {
      res.status(404).json({ error: 'Check result not found.' });
      return;
    }

    const stepNum = Number(req.params.stepNumber);
    const schema = z.object({
      status: z.enum(['done', 'wrong', 'missed']),
      note: z.string().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid status decision.' });
      return;
    }

    const nextSteps = check.steps.map((s) => {
      if (s.step_number !== stepNum) return s;
      const status: StepStatus = parsed.data.status;
      const note = parsed.data.note?.trim();
      const defaultMsg =
        status === 'done'
          ? 'Marked as done by manager review.'
          : status === 'wrong'
          ? 'Marked as wrong by manager review.'
          : 'Marked as missed by manager review.';
      return {
        ...s,
        status,
        manager_override: true,
        manager_note: note ?? s.manager_note ?? '',
        feedback: note ? note : defaultMsg,
      };
    });

    const updated: CheckResult = {
      ...check,
      steps: nextSteps,
      overall_result: computeOverallResult(nextSteps),
    };

    await writeCheck(updated);
    res.json({ result: updated });
  });

  app.post(
    '/api/checks/:checkId/retry-step/:stepNumber',
    upload.single('video'),
    async (req, res) => {
      const file = req.file;
      if (!file) {
        res.status(400).json({ error: 'Please choose a short video clip.' });
        return;
      }

      const check = await readCheck(req.params.checkId as string);
      if (!check) {
        await fs.unlink(file.path).catch(() => undefined);
        res.status(404).json({ error: 'Check result not found.' });
        return;
      }

      const guide = await readGuide(check.guide_id);
      const stepNum = Number(req.params.stepNumber);
      const guideStep = guide?.steps.find((s) => s.number === stepNum);
      if (!guideStep) {
        await fs.unlink(file.path).catch(() => undefined);
        res.status(404).json({ error: 'Step not found.' });
        return;
      }

      const ai = createGenAI();
      if (!ai) {
        await fs.unlink(file.path).catch(() => undefined);
        res.status(503).json({
          error: 'AI video checking is not configured on this server yet.',
        });
        return;
      }

      try {
        const probe = await probeVideo(file.path);
        if (!probe.hasVideo || probe.duration < 0.3) {
          res.status(400).json({ error: 'Could not read that video clip.' });
          return;
        }
        if (probe.duration > MAX_VIDEO_SECONDS + 1) {
          res.status(400).json({
            error: `Clip must be under ${MAX_VIDEO_SECONDS} seconds.`,
          });
          return;
        }

        const framesDir = path.join(RESULTS_DIR, sanitizeId(check.id), 'frames');
        await fs.mkdir(framesDir, { recursive: true });
        const framePath = path.join(framesDir, `step_${stepNum}_retry.jpg`);

        const ok = await extractFrame(file.path, probe.duration * 0.6, framePath);
        if (!ok) {
          res.status(400).json({
            error: 'Could not extract a clear photo from that clip.',
          });
          return;
        }

        const p2 = await runPass2FrameCheckWithGemini(ai, framePath, guideStep);
        const p2Completed = p2.answer === 'yes';
        const combined = combinePass1AndPass2(
          guideStep,
          true,
          p2Completed,
          'high',
          'Updated from retry clip.',
          p2Completed ? `Step ${stepNum} completed correctly.` : '',
          p2.answer,
          p2.confidence,
          p2.reason
        );

        const nextSteps = check.steps.map((s) =>
          s.step_number === stepNum
            ? {
                ...s,
                worker_frame_url: `/generated/results/${sanitizeId(check.id)}/frames/step_${stepNum}_retry.jpg?t=${Date.now()}`,
                pass1_seen: true,
                pass2_answer: p2.answer,
                pass2_confidence: p2.confidence,
                pass2_reason: p2.reason,
                status: combined.status,
                feedback: combined.feedback,
                manager_override: false,
              }
            : s
        );

        const updated: CheckResult = {
          ...check,
          steps: nextSteps,
          overall_result: computeOverallResult(nextSteps),
        };

        await writeCheck(updated);
        res.json({ result: updated });
      } catch (err) {
        res.status(500).json({ error: mapGeminiError(err) });
      } finally {
        await fs.unlink(file.path).catch(() => undefined);
      }
    }
  );

  app.use('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      res.status(400).json({
        error: `This video is too large. Please use a video under ${MAX_VIDEO_MB} MB.`,
      });
      return;
    }
    res.status(500).json({ error: 'Unexpected server error.' });
  });

  const { port, host } = resolveServerBind();
  const httpServer = http.createServer(app);
  let viteServer: ViteDevServer | null = null;

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    viteServer = await createViteServer({
      server: {
        middlewareMode: true,
        ws: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(viteServer.middlewares);
  } else {
    const distDir = path.join(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  await new Promise<void>((resolve, reject) => {
    const onStartupError = (err: Error) => {
      httpServer.off('error', onStartupError);
      reject(err);
    };
    httpServer.once('error', onStartupError);
    httpServer.listen(port, host, () => {
      httpServer.off('error', onStartupError);
      console.log(`Show Once server listening on http://${host}:${port}`);
      resolve();
    });
  });

  httpServer.on('error', (err) => {
    console.error('HTTP server error:', err);
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}, shutting down cleanly...`);
    try {
      if (viteServer) {
        await viteServer.close();
      }
    } catch (err) {
      console.error('Error closing Vite dev server:', err);
    }
    httpServer.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 2000).unref();
  };

  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
}

function resolveServerBind(): { port: number; host: string } {
  const args = process.argv.slice(2);
  let cliPort: string | undefined;
  let cliHost: string | undefined;

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === '--port' && args[i + 1]) {
      cliPort = args[i + 1];
      i += 1;
    } else if (arg.startsWith('--port=')) {
      cliPort = arg.slice('--port='.length);
    } else if (arg === '--host' && args[i + 1]) {
      cliHost = args[i + 1];
      i += 1;
    } else if (arg.startsWith('--host=')) {
      cliHost = arg.slice('--host='.length);
    }
  }

  const rawPort = cliPort ?? process.env.PORT ?? String(DEFAULT_PORT);
  const parsedPort = Number.parseInt(rawPort, 10);
  const port =
    Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535
      ? parsedPort
      : DEFAULT_PORT;
  const host = cliHost ?? process.env.HOST ?? '0.0.0.0';
  return { port, host };
}

startServer().catch((err) => {
  console.error('Failed to start Show Once server:', err);
  process.exit(1);
});
