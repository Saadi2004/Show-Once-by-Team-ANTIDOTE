from typing import List, Literal, Optional
from pydantic import BaseModel, Field

ConfidenceLevel = Literal["high", "medium", "low"]
StepStatus = Literal["done", "missed", "wrong", "not_sure"]
Pass2Answer = Literal["yes", "no", "unclear", "skipped"]
OverallResult = Literal["pass", "needs_work", "needs_review"]


class GuideStep(BaseModel):
    number: int = Field(ge=1)
    title: str = Field(min_length=1)
    description: str = Field(min_length=1)
    start_time: float = Field(ge=0.0)
    end_time: float = Field(ge=0.0)
    frame_timestamp: float = Field(ge=0.0)
    tools: List[str] = Field(default_factory=list)
    spoken_cue: str = ""
    done_looks_like: str = Field(min_length=1)
    yes_no_check: str = Field(min_length=1)
    critical: bool = False
    confidence: ConfidenceLevel = "medium"
    uncertainty_note: str = ""
    frame_path: Optional[str] = None


class RawGuideOutput(BaseModel):
    title: str = Field(min_length=1)
    description: str = Field(min_length=1)
    tools: List[str] = Field(default_factory=list)
    steps: List[GuideStep] = Field(min_length=1)


class Guide(BaseModel):
    id: str
    video_hash: str
    title: str
    description: str
    tools: List[str] = Field(default_factory=list)
    steps: List[GuideStep]
    video_path: str
    duration_seconds: float
    reviewed_by_manager: bool = False
    sanity_warnings: List[str] = Field(default_factory=list)
    created_at: str
    updated_at: str
    is_demo: bool = False


class Pass1StepItem(BaseModel):
    step_number: int = Field(ge=1)
    seen: bool
    timestamp: float = Field(ge=0.0)
    confidence: ConfidenceLevel = "medium"
    evidence: str = Field(min_length=1)


class Pass1Output(BaseModel):
    steps: List[Pass1StepItem] = Field(min_length=1)
    in_right_order: bool
    order_note: str = ""


class Pass2Output(BaseModel):
    answer: Literal["yes", "no", "unclear"]
    confidence: ConfidenceLevel = "medium"
    reason: str = Field(min_length=1)


class FeedbackOutput(BaseModel):
    short_feedback: str = Field(min_length=1)
    detailed_feedback: str = Field(min_length=1)


class CheckStepResult(BaseModel):
    step_number: int
    step_title: str
    critical: bool
    done_looks_like: str
    yes_no_check: str
    expert_frame_path: Optional[str] = None
    worker_frame_path: Optional[str] = None
    pass1_seen: bool
    timestamp: float
    pass1_confidence: ConfidenceLevel
    evidence: str
    pass2_answer: Pass2Answer
    pass2_confidence: ConfidenceLevel = "medium"
    pass2_reason: str = ""
    status: StepStatus
    feedback: str
    detailed_feedback: str = ""
    manager_override: bool = False
    manager_note: str = ""


class CheckResult(BaseModel):
    id: str
    guide_id: str
    guide_title: str
    worker_video_hash: str
    worker_video_path: str
    duration_seconds: float
    in_right_order: bool
    order_note: str = ""
    overall_result: OverallResult
    steps: List[CheckStepResult]
    created_at: str
    is_demo: bool = False
    label: str = ""
