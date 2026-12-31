/**
 * The day the privacy policy as it reads now went live, as its first line says
 * in every language. Set it to the day the change is merged to `main`
 * (docs/release.md, The privacy policy's date).
 */
export const PRIVACY_UPDATED = '2026-12-31';

/** That day in a language's words, `intl` its translator's tag: "December 30, 2026", "2026 年 12 月 30 日". */
export function privacyDate(intl: string, day = PRIVACY_UPDATED): string {
  const date = new Intl.DateTimeFormat(intl, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`));
  // Beside other numbers in the text, which all have a space there.
  return date.replace(/(\d)(?=[年月日])/g, '$1 ').replace(/([年月])(?=\d)/g, '$1 ');
}
