export type ConfidenceLevel = 'high' | 'medium' | 'low';

export type StepStatus = 'done' | 'missed' | 'wrong' | 'not_sure';

export type OverallResult = 'pass' | 'needs_work' | 'needs_review';

export interface GuideStep {
  number: number;
  title: string;
  description: string;
  start_time: number;
  end_time: number;
  frame_timestamp: number;
  tools: string[];
  spoken_cue: string;
  done_looks_like: string;
  yes_no_check: string;
  critical: boolean;
  confidence: ConfidenceLevel;
  uncertainty_note: string;
  frame_url?: string;
}

export interface SanityIssue {
  step_number?: number;
  severity: 'warning' | 'error';
  message: string;
}

export interface Guide {
  id: string;
  video_hash: string;
  title: string;
  description: string;
  tools: string[];
  steps: GuideStep[];
  video_url: string;
  duration_seconds: number;
  reviewed_by_manager: boolean;
  sanity_issues: SanityIssue[];
  created_at: string;
  updated_at: string;
  is_demo?: boolean;
}

export interface GuideSummary {
  id: string;
  title: string;
  description: string;
  step_count: number;
  critical_count: number;
  duration_seconds: number;
  reviewed_by_manager: boolean;
  created_at: string;
  is_demo?: boolean;
  cover_frame_url?: string;
  check_count?: number;
  latest_check_result?: OverallResult | null;
}

export interface CheckStepResult {
  step_number: number;
  step_title: string;
  critical: boolean;
  done_looks_like: string;
  yes_no_check: string;
  expert_frame_url?: string;
  worker_frame_url?: string;
  pass1_seen: boolean;
  timestamp: number;
  pass1_confidence: ConfidenceLevel;
  evidence: string;
  pass2_answer: 'yes' | 'no' | 'unclear' | 'skipped';
  pass2_confidence: ConfidenceLevel;
  pass2_reason: string;
  status: StepStatus;
  feedback: string;
  detailed_feedback?: string;
  manager_override?: boolean;
  manager_note?: string;
}

export interface CheckResult {
  id: string;
  guide_id: string;
  guide_title: string;
  worker_video_hash: string;
  worker_video_url: string;
  duration_seconds: number;
  in_right_order: boolean;
  order_note: string;
  overall_result: OverallResult;
  steps: CheckStepResult[];
  created_at: string;
  is_demo?: boolean;
  label?: string;
}

export interface JobProgress {
  jobId: string;
  stageIndex: number;
  stageLabel: string;
  done: boolean;
  error?: string;
}
