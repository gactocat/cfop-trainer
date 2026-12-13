import { ContactPage } from '@/components/ContactForm';
import { pageMetadata } from '@/lib/page-metadata';
import { SITE_NAME } from '@/lib/site-metadata';

export const metadata = pageMetadata({
  title: `Contact | ${SITE_NAME}`,
  description: 'Send the developer of CFOP Trainer a problem, a question or a request.',
  path: '/contact',
  index: false,
});

export default function Contact() { return <ContactPage />; }
