/**
 * Единые пороги цвета и подписи для процентов и оценок 0–100 (R2-05): одна и та же цифра
 * на «Шансах» и «Оценках» одного цвета. Пороги совпадают с правилами вердикта в промпте
 * (lib/pipeline.ts: Strong=75-100%, Good=50-74%, Fair=25-49%, Weak=0-24%).
 */
export type Tone = 'Strong' | 'Good' | 'Fair' | 'Weak';

export function scoreTone(n: number): Tone {
  if (n >= 75) return 'Strong';
  if (n >= 50) return 'Good';
  if (n >= 25) return 'Fair';
  return 'Weak';
}

export const TONE_STYLE: Record<Tone, { color: string; bg: string; border: string; bar: string }> = {
  Strong: { color: 'text-green-700', bg: 'bg-green-50', border: 'border-green-200', bar: 'bg-green-500' },
  Good: { color: 'text-blue-700', bg: 'bg-blue-50', border: 'border-blue-200', bar: 'bg-blue-500' },
  Fair: { color: 'text-yellow-700', bg: 'bg-yellow-50', border: 'border-yellow-200', bar: 'bg-yellow-500' },
  Weak: { color: 'text-red-700', bg: 'bg-red-50', border: 'border-red-200', bar: 'bg-red-500' },
};
