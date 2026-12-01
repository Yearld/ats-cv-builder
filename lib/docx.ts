import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  AlignmentType,
  BorderStyle,
} from 'docx';
import type { OptimizedResume } from '@/types/cv';
import { EXPORT_HEADINGS, type Lang } from './i18n';
import {
  cleanList, contactLine, dateRange, educationLine, experienceHeader, showSkillCategory,
} from './resume-format';

function sectionHeading(text: string): Paragraph {
  return new Paragraph({
    text,
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 240, after: 80 },
    border: {
      bottom: { style: BorderStyle.SINGLE, size: 6, color: '555555' },
    },
  });
}

function bullet(text: string): Paragraph {
  return new Paragraph({
    text: `• ${text}`,
    spacing: { after: 40 },
    indent: { left: 360 },
  });
}

function plain(text: string): Paragraph {
  return new Paragraph({ text, spacing: { after: 60 } });
}

export async function buildDocx(
  resume: OptimizedResume,
  candidateName?: string,
  lang: Lang = 'en',
): Promise<Buffer> {
  const h = EXPORT_HEADINGS[lang] ?? EXPORT_HEADINGS.en;
  const children: Paragraph[] = [];
  const name = (resume.contacts?.fullName || candidateName || '').trim();
  const contacts = contactLine(resume.contacts);

  if (name) {
    children.push(
      new Paragraph({
        children: [new TextRun({ text: name, bold: true, size: 36 })],
        alignment: AlignmentType.LEFT,
        spacing: { after: contacts ? 40 : 120 },
      })
    );
  }
  if (contacts) {
    children.push(
      new Paragraph({
        children: [new TextRun({ text: contacts, color: '333333' })],
        spacing: { after: 120 },
      })
    );
  }

  if (resume.professionalSummary) {
    children.push(sectionHeading(h.summary));
    children.push(plain(resume.professionalSummary));
  }

  const experience = resume.experience ?? [];
  if (experience.length > 0) {
    children.push(sectionHeading(h.experience));
    for (const exp of experience) {
      const dates = dateRange(exp.startDate, exp.endDate);
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: experienceHeader(exp), bold: true }),
            ...(dates ? [new TextRun({ text: `   ${dates}`, color: '555555' })] : []),
          ],
          spacing: { before: 120, after: 40 },
        })
      );
      for (const b of cleanList(exp.bullets)) {
        children.push(bullet(b));
      }
    }
  }

  const skills = (resume.skills ?? []).filter(g => cleanList(g.skills).length > 0);
  if (skills.length > 0) {
    children.push(sectionHeading(h.skills));
    for (const group of skills) {
      children.push(
        new Paragraph({
          children: [
            ...(showSkillCategory(group.category, lang)
              ? [new TextRun({ text: `${group.category.trim()}: `, bold: true })]
              : []),
            new TextRun({ text: cleanList(group.skills).join(', ') }),
          ],
          spacing: { after: 60 },
        })
      );
    }
  }

  const education = resume.education ?? [];
  if (education.length > 0) {
    children.push(sectionHeading(h.education));
    for (const edu of education) {
      children.push(
        new Paragraph({
          children: [
            new TextRun({ text: educationLine(edu), bold: true }),
            ...(edu.graduationDate ? [new TextRun({ text: `   ${edu.graduationDate}`, color: '555555' })] : []),
          ],
          spacing: { after: 60 },
        })
      );
    }
  }

  const certifications = cleanList(resume.certifications);
  if (certifications.length > 0) {
    children.push(sectionHeading(h.certifications));
    for (const c of certifications) {
      children.push(bullet(c));
    }
  }

  const languages = (resume.languages ?? []).filter(l => (l.language ?? '').trim());
  if (languages.length > 0) {
    children.push(sectionHeading(h.languages));
    for (const l of languages) {
      children.push(plain([l.language.trim(), (l.proficiency ?? '').trim()].filter(Boolean).join(': ')));
    }
  }

  const doc = new Document({
    creator: name || undefined,
    title: name || undefined,
    sections: [{ children }],
  });

  return Packer.toBuffer(doc);
}
