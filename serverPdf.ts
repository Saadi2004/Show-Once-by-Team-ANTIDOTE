import fsSync from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import type { CheckResult, Guide } from './src/types.ts';

function formatSecs(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export async function buildGuidePdfBuffer(
  guide: Guide,
  resolveDiskPath: (raw?: string | null) => string | undefined
): Promise<Buffer> {
  return await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'LETTER',
      margins: { top: 48, bottom: 52, left: 48, right: 48 },
      info: {
        Title: guide.title,
        Author: 'Show Once',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const criticalCount = guide.steps.filter((s) => s.critical).length;
    const statusLabel = guide.reviewed_by_manager
      ? 'Manager Approved'
      : 'AI Draft — Human Review Required';
    const toolsText = guide.tools.length > 0 ? guide.tools.join(', ') : 'None';

    doc
      .font('Helvetica-Bold')
      .fontSize(20)
      .fillColor('#0F172A')
      .text(guide.title);

    if (guide.description) {
      doc
        .moveDown(0.35)
        .font('Helvetica')
        .fontSize(10.5)
        .fillColor('#334155')
        .text(guide.description);
    }

    doc
      .moveDown(0.5)
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor('#475569')
      .text(
        `Steps: ${guide.steps.length} (${criticalCount} critical)   |   Duration: ${formatSecs(
          guide.duration_seconds
        )}   |   Status: ${statusLabel}`
      )
      .text(`Tools needed: ${toolsText}`);

    doc
      .moveDown(0.6)
      .moveTo(48, doc.y)
      .lineTo(564, doc.y)
      .lineWidth(1)
      .strokeColor('#CBD5E1')
      .stroke();

    for (const step of guide.steps) {
      if (doc.y > 650) {
        doc.addPage();
      } else {
        doc.moveDown(0.8);
      }

      const criticalTag = step.critical ? '  [CRITICAL]' : '';
      doc
        .font('Helvetica-Bold')
        .fontSize(13)
        .fillColor(step.critical ? '#B91C1C' : '#0F172A')
        .text(`Step ${step.number}: ${step.title}${criticalTag}`);

      const stepTools = step.tools.length > 0 ? step.tools.join(', ') : 'None';
      doc
        .moveDown(0.15)
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#475569')
        .text(
          `Timestamp: ${formatSecs(step.start_time)}–${formatSecs(
            step.end_time
          )}   |   Tools: ${stepTools}`
        );

      doc
        .moveDown(0.3)
        .font('Helvetica')
        .fontSize(10.5)
        .fillColor('#1E293B')
        .text(step.description);

      if (step.spoken_cue) {
        doc
          .moveDown(0.2)
          .font('Helvetica-Oblique')
          .fontSize(9.5)
          .fillColor('#475569')
          .text(`Expert tip: "${step.spoken_cue}"`);
      }

      doc
        .moveDown(0.25)
        .font('Helvetica-Bold')
        .fontSize(9.5)
        .fillColor('#334155')
        .text('What done looks like: ', { continued: true })
        .font('Helvetica')
        .text(step.done_looks_like);

      if (step.yes_no_check) {
        doc
          .font('Helvetica-Bold')
          .fontSize(9.5)
          .fillColor('#334155')
          .text('Visual check: ', { continued: true })
          .font('Helvetica')
          .text(step.yes_no_check);
      }

      const frameDiskPath = resolveDiskPath(step.frame_url);
      if (frameDiskPath && fsSync.existsSync(frameDiskPath)) {
        const ext = path.extname(frameDiskPath).toLowerCase();
        if (ext === '.jpg' || ext === '.jpeg' || ext === '.png') {
          if (doc.y > 540) {
            doc.addPage();
          } else {
            doc.moveDown(0.4);
          }
          try {
            doc.image(frameDiskPath, {
              fit: [260, 175],
            });
          } catch {
            // Skip unreadable image gracefully
          }
        }
      }

      doc
        .moveDown(0.6)
        .moveTo(48, doc.y)
        .lineTo(564, doc.y)
        .lineWidth(0.5)
        .strokeColor('#E2E8F0')
        .stroke();
    }

    doc.end();
  });
}

export async function buildCheckPdfBuffer(
  check: CheckResult,
  resolveDiskPath: (raw?: string | null) => string | undefined
): Promise<Buffer> {
  return await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'LETTER',
      margins: { top: 48, bottom: 52, left: 48, right: 48 },
      info: {
        Title: `Worker Check Report — ${check.guide_title}`,
        Author: 'Show Once',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const overallMap: Record<string, { label: string; color: string }> = {
      pass: { label: 'PASS', color: '#15803D' },
      needs_work: { label: 'NEEDS WORK', color: '#B91C1C' },
      needs_review: { label: 'NEEDS REVIEW', color: '#6D28D9' },
    };
    const overall = overallMap[check.overall_result] ?? overallMap.needs_review;

    const doneCount = check.steps.filter((s) => s.status === 'done').length;
    const wrongCount = check.steps.filter((s) => s.status === 'wrong').length;
    const missedCount = check.steps.filter((s) => s.status === 'missed').length;
    const unsureCount = check.steps.filter((s) => s.status === 'not_sure').length;

    doc
      .font('Helvetica-Bold')
      .fontSize(20)
      .fillColor('#0F172A')
      .text(`Worker Check Report — ${check.guide_title}`);

    const createdDate = (check.created_at || new Date().toISOString()).slice(0, 10);
    doc
      .moveDown(0.4)
      .font('Helvetica-Bold')
      .fontSize(11)
      .fillColor(overall.color)
      .text(`Overall Result: ${overall.label}`, { continued: true })
      .font('Helvetica')
      .fontSize(10)
      .fillColor('#475569')
      .text(
        `   |   Run: ${check.label || 'Standard Worker Check'}   |   Date: ${createdDate}`
      );

    doc
      .moveDown(0.2)
      .font('Helvetica')
      .fontSize(9.5)
      .fillColor('#475569')
      .text(
        `Summary: ${doneCount} done, ${wrongCount} wrong, ${missedCount} missed, ${unsureCount} not sure   |   Sequence: ${
          check.in_right_order ? 'In order' : 'Out of order'
        }`
      );

    doc
      .moveDown(0.6)
      .moveTo(48, doc.y)
      .lineTo(564, doc.y)
      .lineWidth(1)
      .strokeColor('#CBD5E1')
      .stroke();

    const statusMeta: Record<string, { label: string; color: string }> = {
      done: { label: 'DONE', color: '#15803D' },
      wrong: { label: 'WRONG', color: '#B91C1C' },
      missed: { label: 'MISSED', color: '#B45309' },
      not_sure: { label: 'NOT SURE', color: '#6D28D9' },
    };

    for (const step of check.steps) {
      if (doc.y > 650) {
        doc.addPage();
      } else {
        doc.moveDown(0.8);
      }

      const st = statusMeta[step.status] ?? statusMeta.not_sure;
      const critText = step.critical ? ' [CRITICAL]' : '';
      const overrideText = step.manager_override ? ' (Manager Override)' : '';

      doc
        .font('Helvetica-Bold')
        .fontSize(12)
        .fillColor('#0F172A')
        .text(`Step ${step.step_number}: ${step.step_title}${critText} — `, {
          continued: true,
        })
        .fillColor(st.color)
        .text(`${st.label}${overrideText}`);

      doc
        .moveDown(0.15)
        .font('Helvetica')
        .fontSize(9)
        .fillColor('#475569')
        .text(
          `Worker moment: ${
            step.pass1_seen ? formatSecs(step.timestamp) : 'Not seen'
          }   |   Expected: ${step.done_looks_like}`
        );

      doc
        .moveDown(0.25)
        .font('Helvetica')
        .fontSize(10.5)
        .fillColor('#1E293B')
        .text(step.feedback || 'No feedback recorded.');

      if (step.manager_note && step.manager_note !== step.feedback) {
        doc
          .moveDown(0.2)
          .font('Helvetica-Bold')
          .fontSize(9.5)
          .fillColor('#334155')
          .text('Manager note: ', { continued: true })
          .font('Helvetica')
          .text(step.manager_note);
      }

      const workerImg = resolveDiskPath(step.worker_frame_url);
      if (workerImg && fsSync.existsSync(workerImg)) {
        const ext = path.extname(workerImg).toLowerCase();
        if (ext === '.jpg' || ext === '.jpeg' || ext === '.png') {
          if (doc.y > 540) {
            doc.addPage();
          } else {
            doc.moveDown(0.4);
          }
          try {
            doc.image(workerImg, {
              fit: [240, 165],
            });
          } catch {
            // Skip unreadable image
          }
        }
      }

      doc
        .moveDown(0.6)
        .moveTo(48, doc.y)
        .lineTo(564, doc.y)
        .lineWidth(0.5)
        .strokeColor('#E2E8F0')
        .stroke();
    }

    doc.end();
  });
}
