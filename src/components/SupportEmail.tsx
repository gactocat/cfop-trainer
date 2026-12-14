import { SUPPORT_EMAIL } from '@/lib/inquiry/send-inquiry';
import { LINK } from './ui';

/** The support email address as a mailto link. */
export const SupportEmail = () => <a href={`mailto:${SUPPORT_EMAIL}`} className={`${LINK} whitespace-nowrap underline`} translate="no">{SUPPORT_EMAIL}</a>;

/** A sentence with `{email}` in it, the address as a link. */
export function WithSupportEmail({ text }: { text: string }) {
  const [before, after = ''] = text.split('{email}');
  return <>{before}<SupportEmail />{after}</>;
}
