from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.pagesizes import letter
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import (
    HRFlowable,
    Image as RLImage,
    KeepTogether,
    Paragraph,
    SimpleDocTemplate,
    Spacer,
)

from modules.models import CheckResult, Guide


def _fmt_time(sec: float) -> str:
    s = max(0, int(sec))
    return f"{s // 60}:{s % 60:02d}"


def _draw_page_footer(canvas, doc, title: str) -> None:
    canvas.saveState()
    canvas.setFont("Helvetica", 8)
    canvas.setFillColor(colors.HexColor("#64748B"))
    canvas.drawString(0.65 * inch, 0.42 * inch, f"Show Once · {title[:70]}")
    canvas.drawRightString(letter[0] - 0.65 * inch, 0.42 * inch, f"Page {doc.page}")
    canvas.restoreState()


def generate_guide_pdf(guide: Guide) -> bytes:
    """Render a clean, printable PDF work instruction from the Guide using ReportLab."""
    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        leftMargin=0.65 * inch,
        rightMargin=0.65 * inch,
        topMargin=0.65 * inch,
        bottomMargin=0.65 * inch,
        title=guide.title,
        author="Show Once",
    )
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "GuideTitle",
        parent=styles["Heading1"],
        fontSize=18,
        leading=22,
        spaceAfter=6,
        textColor=colors.HexColor("#0F172A"),
    )
    step_title_style = ParagraphStyle(
        "StepTitle",
        parent=styles["Heading2"],
        fontSize=13,
        leading=16,
        spaceBefore=6,
        spaceAfter=4,
        textColor=colors.HexColor("#0F172A"),
    )
    body_style = ParagraphStyle(
        "GuideBody",
        parent=styles["BodyText"],
        fontSize=10,
        leading=14,
        textColor=colors.HexColor("#1E293B"),
    )
    meta_style = ParagraphStyle(
        "Meta",
        parent=styles["BodyText"],
        fontSize=9,
        leading=12,
        textColor=colors.HexColor("#475569"),
    )
    critical_style = ParagraphStyle(
        "CriticalNote",
        parent=styles["BodyText"],
        fontSize=9,
        leading=12,
        textColor=colors.HexColor("#B91C1C"),
    )

    critical_count = sum(1 for s in guide.steps if s.critical)
    status_label = "Manager Approved" if guide.reviewed_by_manager else "AI Draft — Human Review Required"
    tools_text = ", ".join(guide.tools) if guide.tools else "None"

    story = [
        Paragraph(escape(guide.title), title_style),
        Paragraph(escape(guide.description), body_style),
        Spacer(1, 6),
        Paragraph(
            f"<b>Steps:</b> {len(guide.steps)} ({critical_count} critical) &nbsp;|&nbsp; "
            f"<b>Duration:</b> {_fmt_time(guide.duration_seconds)} &nbsp;|&nbsp; "
            f"<b>Status:</b> {escape(status_label)}",
            meta_style,
        ),
        Paragraph(f"<b>Tools needed:</b> {escape(tools_text)}", meta_style),
        Spacer(1, 8),
        HRFlowable(width="100%", thickness=1, color=colors.HexColor("#CBD5E1")),
        Spacer(1, 10),
    ]

    for step in guide.steps:
        block = []
        crit_badge = ' <font color="#B91C1C">[CRITICAL]</font>' if step.critical else ""
        block.append(
            Paragraph(
                f"Step {step.number}: {escape(step.title)}{crit_badge}",
                step_title_style,
            )
        )
        step_tools = ", ".join(step.tools) if step.tools else "None"
        block.append(
            Paragraph(
                f"<b>Timestamp:</b> {_fmt_time(step.start_time)}–{_fmt_time(step.end_time)} "
                f"&nbsp;|&nbsp; <b>Tools:</b> {escape(step_tools)}",
                meta_style,
            )
        )
        block.append(Spacer(1, 4))
        block.append(Paragraph(escape(step.description), body_style))

        if step.spoken_cue:
            block.append(Spacer(1, 3))
            block.append(Paragraph(f"<i>Expert cue:</i> {escape(step.spoken_cue)}", meta_style))

        block.append(Spacer(1, 4))
        block.append(
            Paragraph(f"<b>What done looks like:</b> {escape(step.done_looks_like)}", meta_style)
        )
        block.append(
            Paragraph(f"<b>Visual check:</b> {escape(step.yes_no_check)}", meta_style)
        )

        if step.critical:
            block.append(Spacer(1, 3))
            block.append(
                Paragraph("<b>Critical step:</b> Skipping or doing this wrong ruins the task.", critical_style)
            )

        if step.frame_path and Path(step.frame_path).exists():
            block.append(Spacer(1, 6))
            block.append(
                RLImage(
                    step.frame_path,
                    width=3.6 * inch,
                    height=2.7 * inch,
                    kind="proportional",
                )
            )

        block.append(Spacer(1, 8))
        block.append(HRFlowable(width="100%", thickness=0.5, color=colors.HexColor("#E2E8F0")))
        block.append(Spacer(1, 8))
        story.append(KeepTogether(block))

    footer_cb = lambda canvas, d: _draw_page_footer(canvas, d, guide.title)
    doc.build(story, onFirstPage=footer_cb, onLaterPages=footer_cb)
    return buffer.getvalue()


def generate_check_pdf(check: CheckResult) -> bytes:
    """Render a clean, printable Worker Evaluation Report PDF using ReportLab."""
    buffer = BytesIO()
    report_title = f"Worker Check: {check.guide_title}"
    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        leftMargin=0.65 * inch,
        rightMargin=0.65 * inch,
        topMargin=0.65 * inch,
        bottomMargin=0.65 * inch,
        title=report_title,
        author="Show Once",
    )
    styles = getSampleStyleSheet()
    title_style = ParagraphStyle(
        "CheckTitle",
        parent=styles["Heading1"],
        fontSize=18,
        leading=22,
        spaceAfter=6,
        textColor=colors.HexColor("#0F172A"),
    )
    step_title_style = ParagraphStyle(
        "CheckStepTitle",
        parent=styles["Heading2"],
        fontSize=12,
        leading=15,
        spaceBefore=6,
        spaceAfter=4,
        textColor=colors.HexColor("#0F172A"),
    )
    body_style = ParagraphStyle(
        "CheckBody",
        parent=styles["BodyText"],
        fontSize=10,
        leading=14,
        textColor=colors.HexColor("#1E293B"),
    )
    meta_style = ParagraphStyle(
        "CheckMeta",
        parent=styles["BodyText"],
        fontSize=9,
        leading=12,
        textColor=colors.HexColor("#475569"),
    )

    overall_map = {
        "pass": ("PASS", "#15803D"),
        "needs_work": ("NEEDS WORK", "#B91C1C"),
        "needs_review": ("NEEDS REVIEW", "#6D28D9"),
    }
    overall_label, overall_color = overall_map.get(
        check.overall_result, ("NEEDS REVIEW", "#6D28D9")
    )
    done_count = sum(1 for s in check.steps if s.status == "done")
    wrong_count = sum(1 for s in check.steps if s.status == "wrong")
    missed_count = sum(1 for s in check.steps if s.status == "missed")
    unsure_count = sum(1 for s in check.steps if s.status == "not_sure")

    run_label = check.label.strip() or "Standard Worker Check"
    story = [
        Paragraph(escape(f"Worker Check Report — {check.guide_title}"), title_style),
        Paragraph(
            f'<b>Result:</b> <font color="{overall_color}"><b>{overall_label}</b></font> '
            f"&nbsp;|&nbsp; <b>Run:</b> {escape(run_label)} "
            f"&nbsp;|&nbsp; <b>Date:</b> {escape(check.created_at[:10])}",
            meta_style,
        ),
        Paragraph(
            f"<b>Summary:</b> {done_count} done, {wrong_count} wrong, {missed_count} missed, {unsure_count} not sure "
            f"&nbsp;|&nbsp; <b>Sequence:</b> {'In order' if check.in_right_order else 'Out of order'}",
            meta_style,
        ),
        Spacer(1, 8),
        HRFlowable(width="100%", thickness=1, color=colors.HexColor("#CBD5E1")),
        Spacer(1, 10),
    ]

    status_colors = {
        "done": ("DONE", "#15803D"),
        "wrong": ("WRONG", "#B91C1C"),
        "missed": ("MISSED", "#B45309"),
        "not_sure": ("NOT SURE", "#6D28D9"),
    }

    for step in check.steps:
        status_label, status_color = status_colors.get(step.status, ("NOT SURE", "#6D28D9"))
        crit_text = ' <font color="#B91C1C">[CRITICAL]</font>' if step.critical else ""
        override_text = " (Manager Override)" if step.manager_override else ""
        block = [
            Paragraph(
                f'Step {step.step_number}: {escape(step.step_title)}{crit_text} — '
                f'<font color="{status_color}"><b>{status_label}</b></font>{escape(override_text)}',
                step_title_style,
            ),
            Paragraph(
                f"<b>Worker timestamp:</b> {_fmt_time(step.timestamp) if step.pass1_seen else 'Not seen'} "
                f"&nbsp;|&nbsp; <b>Expected:</b> {escape(step.done_looks_like)}",
                meta_style,
            ),
            Spacer(1, 3),
            Paragraph(escape(step.feedback or "No feedback recorded."), body_style),
        ]
        if step.manager_note:
            block.append(Spacer(1, 2))
            block.append(Paragraph(f"<b>Manager note:</b> {escape(step.manager_note)}", meta_style))

        if step.worker_frame_path and Path(step.worker_frame_path).exists():
            block.append(Spacer(1, 5))
            block.append(
                RLImage(
                    step.worker_frame_path,
                    width=3.2 * inch,
                    height=2.4 * inch,
                    kind="proportional",
                )
            )

        block.append(Spacer(1, 8))
        block.append(HRFlowable(width="100%", thickness=0.5, color=colors.HexColor("#E2E8F0")))
        block.append(Spacer(1, 8))
        story.append(KeepTogether(block))

    footer_cb = lambda canvas, d: _draw_page_footer(canvas, d, report_title)
    doc.build(story, onFirstPage=footer_cb, onLaterPages=footer_cb)
    return buffer.getvalue()
