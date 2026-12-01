import React from 'react';
import path from 'node:path';
import {
  Document,
  Page,
  Text,
  View,
  StyleSheet,
  Font,
  renderToBuffer,
} from '@react-pdf/renderer';
import type { OptimizedResume } from '@/types/cv';
import { EXPORT_HEADINGS, type Lang } from './i18n';
import {
  cleanList, contactLine, dateRange, educationLine, experienceHeader, showSkillCategory,
} from './resume-format';
import { sanitizeForPdf, sanitizePdfText } from './pdf-text';

// Встроенный шрифт с кириллицей (Liberation Sans, SIL OFL 1.1, см. lib/fonts/LICENSE-OFL.txt).
// Стандартная Helvetica в PDF — это WinAnsi без кириллицы: русский текст превращался в мусор (R1-01).
// Файлы читаются с диска сервера; для serverless-сборки они включены через
// experimental.outputFileTracingIncludes в next.config.mjs.
export const PDF_FONT_FAMILY = 'ResumeSans';
const FONT_DIR = path.join(process.cwd(), 'lib', 'fonts');

Font.register({
  family: PDF_FONT_FAMILY,
  fonts: [
    { src: path.join(FONT_DIR, 'LiberationSans-Regular.ttf'), fontWeight: 'normal' },
    { src: path.join(FONT_DIR, 'LiberationSans-Bold.ttf'), fontWeight: 'bold' },
  ],
});
/**
 * Известная проблема @react-pdf (4.x): один и тот же объект шрифта fontkit, переиспользованный
 * во втором документе того же процесса, портит подмножество глифов: пропадают буквы
 * («MBA» → «A»), в тексте PDF «KPI» → «KQI». Поэтому перед каждым рендером сбрасываем
 * загруженный шрифт (он перечитывается с диска), а рендеры выполняем строго по очереди,
 * чтобы сброс не задел параллельный запрос.
 */
function resetEmbeddedFont() {
  const family = Font.getRegisteredFonts()[PDF_FONT_FAMILY] as unknown as {
    sources: { data: unknown; loadResultPromise: unknown }[];
  } | undefined;
  for (const src of family?.sources ?? []) {
    src.data = null;
    src.loadResultPromise = null;
  }
}

let renderQueue: Promise<unknown> = Promise.resolve();

export function renderResumePdf(props: ResumePDFProps): Promise<Buffer> {
  const job = renderQueue.then(() => {
    resetEmbeddedFont();
    return renderToBuffer(<ResumePDF {...props} />);
  });
  renderQueue = job.catch(() => undefined);
  return job;
}

// Не переносить слова по слогам: английские правила переноса ломают русские слова.
Font.registerHyphenationCallback(word => [word]);

const styles = StyleSheet.create({
  page: {
    fontFamily: PDF_FONT_FAMILY,
    fontSize: 10,
    paddingTop: 36,
    paddingBottom: 36,
    paddingHorizontal: 48,
    color: '#111',
  },
  name: {
    fontSize: 18,
    fontWeight: 'bold',
    marginBottom: 4,
  },
  contacts: {
    fontSize: 10,
    color: '#333',
    marginBottom: 4,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: 'bold',
    textTransform: 'uppercase',
    borderBottomWidth: 1,
    borderBottomColor: '#555',
    borderBottomStyle: 'solid',
    marginTop: 12,
    marginBottom: 4,
    paddingBottom: 2,
  },
  text: {
    fontSize: 10,
    lineHeight: 1.5,
    marginBottom: 2,
  },
  bullet: {
    fontSize: 10,
    lineHeight: 1.5,
    marginBottom: 2,
    marginLeft: 12,
  },
  jobHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 2,
  },
  // Длинная должность переносится внутри своей колонки, а не налезает на даты
  jobTitle: {
    flex: 1,
    fontSize: 10,
    fontWeight: 'bold',
    lineHeight: 1.4,
    paddingRight: 8,
  },
  jobDates: {
    flexShrink: 0,
    fontSize: 10,
    lineHeight: 1.4,
    color: '#555',
  },
  bold: {
    fontWeight: 'bold',
  },
});

interface ResumePDFProps {
  resume: OptimizedResume;
  candidateName?: string;
  lang?: Lang;
}

export function ResumePDF({ resume: rawResume, candidateName, lang = 'en' }: ResumePDFProps) {
  const h = EXPORT_HEADINGS[lang] ?? EXPORT_HEADINGS.en;
  // Символы, которых нет во встроенном шрифте (₸, ₽, ✓, эмодзи…), заменяются до рендера (R1-16)
  const resume = sanitizeForPdf(rawResume, lang);
  const name = sanitizePdfText((resume.contacts?.fullName || candidateName || '').trim(), lang);
  const contacts = contactLine(resume.contacts);
  const experience = resume.experience ?? [];
  const skills = (resume.skills ?? []).filter(g => cleanList(g.skills).length > 0);
  const education = resume.education ?? [];
  const certifications = cleanList(resume.certifications);
  const languages = (resume.languages ?? []).filter(l => (l.language ?? '').trim());

  return (
    <Document title={name || undefined} author={name || undefined} language={lang}>
      <Page size="A4" style={styles.page}>
        {name ? <Text style={styles.name}>{name}</Text> : null}
        {contacts ? <Text style={styles.contacts}>{contacts}</Text> : null}

        {resume.professionalSummary ? (
          <>
            <Text style={styles.sectionTitle}>{h.summary}</Text>
            <Text style={styles.text}>{resume.professionalSummary}</Text>
          </>
        ) : null}

        {experience.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>{h.experience}</Text>
            {experience.map((exp, i) => (
              <View key={i} style={{ marginBottom: 8 }}>
                <View style={styles.jobHeader} wrap={false}>
                  <Text style={styles.jobTitle}>{experienceHeader(exp)}</Text>
                  <Text style={styles.jobDates}>{dateRange(exp.startDate, exp.endDate)}</Text>
                </View>
                {cleanList(exp.bullets).map((b, j) => (
                  <Text key={j} style={styles.bullet}>
                    • {b}
                  </Text>
                ))}
              </View>
            ))}
          </>
        )}

        {skills.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>{h.skills}</Text>
            {skills.map((group, i) => (
              <View key={i} style={{ marginBottom: 4 }}>
                <Text style={styles.text}>
                  {showSkillCategory(group.category, lang) ? (
                    <Text style={styles.bold}>{group.category.trim()}: </Text>
                  ) : null}
                  {cleanList(group.skills).join(', ')}
                </Text>
              </View>
            ))}
          </>
        )}

        {education.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>{h.education}</Text>
            {education.map((edu, i) => (
              <View key={i} style={styles.jobHeader} wrap={false}>
                <Text style={styles.jobTitle}>{educationLine(edu)}</Text>
                <Text style={styles.jobDates}>{edu.graduationDate}</Text>
              </View>
            ))}
          </>
        )}

        {certifications.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>{h.certifications}</Text>
            {certifications.map((c, i) => (
              <Text key={i} style={styles.bullet}>
                • {c}
              </Text>
            ))}
          </>
        )}

        {languages.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>{h.languages}</Text>
            {languages.map((l, i) => (
              <Text key={i} style={styles.text}>
                {[l.language.trim(), (l.proficiency ?? '').trim()].filter(Boolean).join(': ')}
              </Text>
            ))}
          </>
        )}
      </Page>
    </Document>
  );
}
