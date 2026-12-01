import { NextRequest, NextResponse } from 'next/server';
import { buildDocx } from '@/lib/docx';
import type { OptimizedResume } from '@/types/cv';
import { cleanResume, exportFileName, exportLang } from '@/lib/resume-format';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders });
}

export async function POST(req: NextRequest) {
  try {
    const { resume: rawResume, candidateName, format, language } = await req.json() as {
      resume: OptimizedResume;
      candidateName?: string;
      format: 'pdf' | 'docx';
      language?: string;
    };
    const lang = exportLang(language);
    // Пустые записи, добавленные в редакторе и не заполненные, в файл не попадают (R2-01)
    const resume = cleanResume(rawResume);
    const disposition = (ext: 'pdf' | 'docx') => {
      const name = exportFileName(resume, lang, ext);
      const ascii = /^[\x20-\x7e]+$/.test(name) ? name : `resume.${ext}`;
      return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
    };

    if (format === 'docx') {
      const buffer = await buildDocx(resume, candidateName, lang);
      return new NextResponse(new Uint8Array(buffer), {
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          'Content-Disposition': disposition('docx'),
        },
      });
    }

    if (format === 'pdf') {
      const { renderResumePdf } = await import('@/lib/pdf');
      const buffer = await renderResumePdf({ resume, candidateName, lang });
      return new NextResponse(new Uint8Array(buffer as Buffer), {
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/pdf',
          'Content-Disposition': disposition('pdf'),
        },
      });
    }

    return NextResponse.json({ error: 'Invalid format' }, { status: 400, headers: corsHeaders });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Export error';
    return NextResponse.json({ error: message }, { status: 500, headers: corsHeaders });
  }
}
