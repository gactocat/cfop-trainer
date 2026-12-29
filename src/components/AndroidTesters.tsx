'use client';

import { useState, useSyncExternalStore } from 'react';
import Link from '@/components/LocaleLink';
import { useLocale } from '@/hooks/useLocale';
import { useT } from '@/hooks/useT';
import { closeAppDialog } from '@/lib/app-dialog';
import { ANDROID_PAGE, closeTopNotice, getSample, getSampleServer, setSample, subscribeSample, TESTER_GROUP_URL, type SamplePlace } from '@/lib/android-testers';
import { buttonClass, CARD, CloseIcon, FLOATING, GUIDE, Icon, iconButtonClass, LINK, Segmented, Switch } from './ui';

// SAMPLE (lib/android-testers.ts): the search for testers of the Android app.
// `data-android` is what globals.css hides them by.

const PhoneIcon = () => <Icon className="size-5"><rect x="6" y="2" width="12" height="20" rx="2.5" /><path d="M11 18.5h2" /></Icon>;

/**
 * The notice that testers are wanted, on Android only, in one of three
 * places: `top`, a card near the top of the top page that × closes for good;
 * `end`, at the top page's end in place of the App Store's badge; `dialog`,
 * a line in the smart cube dialog where connecting failed or cannot start.
 */
export function AndroidTestersNotice({ place }: { place: 'top' | 'end' | 'dialog' }) {
  const { t } = useT();
  const words = t('android.notice');
  // After a full stop as wide as a letter (Japanese, Chinese) there is no space.
  const gap = words.endsWith('。') ? '' : ' ';
  if (place === 'end') {
    return (
      <div data-ui="AndroidTestersNotice.end" data-android="end" className="flex flex-wrap items-center gap-x-area gap-y-item">
        <p className="text-read text-secondary">{words}</p>
        <Link href={ANDROID_PAGE} className={buttonClass('secondary')}>{t('android.notice.link')}</Link>
      </div>
    );
  }
  if (place === 'dialog') {
    return (
      <p data-ui="AndroidTestersNotice.dialog" data-android="device" className={`text-center text-balance ${GUIDE}`}>
        {words}{gap}<Link href={ANDROID_PAGE} onClick={closeAppDialog} className={`${LINK} inline-block`}>{t('android.notice.link')}</Link>
      </p>
    );
  }
  return (
    <div data-ui="AndroidTestersNotice.top" data-android="top" className={`${CARD} flex min-h-row items-center gap-item pr-item`}>
      {/* The words are the link as a whole, so a finger has the card's height. */}
      <Link href={ANDROID_PAGE} className="press-dim flex min-h-row min-w-0 flex-1 items-center gap-part rounded-surface py-item pl-surface text-read focus-visible:outline-2 focus-visible:outline-emerald-600">
        <span className="text-faint"><PhoneIcon /></span>
        <span className="min-w-0 text-secondary">{words}{gap}<span className={`${LINK} inline-block`}>{t('android.notice.link')}</span></span>
      </Link>
      <button type="button" data-ui="AndroidTestersNotice.close" onClick={closeTopNotice} aria-label={t('common.close')} title={t('common.close')} className={iconButtonClass()}>
        <CloseIcon />
      </button>
    </div>
  );
}

/** The page about the test (/android): for somebody who comes straight to it too: what it is, what to do now (the one button, to the Google Group) and what comes later. */
export function AndroidTestersPage() {
  const { t } = useT();
  const [pressed, setPressed] = useState(false);
  const [before, after] = t('android.later.tell').split('{support}');
  const heading = 'text-lead font-semibold text-body';
  const join = `${buttonClass('primary', 'row')} max-w-full`;
  return (
    <article data-ui="AndroidTestersPage" className="mx-auto max-w-2xl space-y-group text-read leading-7 text-secondary">
      <div className="space-y-part">
        <h1 className="text-hero font-semibold text-body">{t('android.title')}</h1>
        <p>{t('android.intro')}</p>
        <p data-ui="AndroidTestersPage.otherDevice" data-android="other" className="font-medium text-body">{t('android.otherDevice')}</p>
      </div>
      <section className="space-y-item">
        <h2 className={heading}>{t('android.need.title')}</h2>
        <p>{t('android.need.body')}</p>
      </section>
      <section className="space-y-item">
        <h2 className={heading}>{t('android.now.title')}</h2>
        <p>{t('android.now.join')}</p>
        <div className="py-pair">
          {TESTER_GROUP_URL
            ? <a href={TESTER_GROUP_URL} target="_blank" rel="noopener noreferrer" data-ui="AndroidTestersPage.join" className={join}>{t('android.join')}</a>
            : <button type="button" data-ui="AndroidTestersPage.join" onClick={() => setPressed(true)} className={join}>{t('android.join')}</button>}
        </div>
        <p role="status" className={pressed ? 'font-medium text-body' : ''}>{t(pressed ? 'android.join.sample' : 'android.now.all')}</p>
      </section>
      <section className="space-y-item">
        <h2 className={heading}>{t('android.later.title')}</h2>
        <ol className="list-decimal space-y-item pl-area marker:text-faint">
          <li className="pl-pair">{t('android.later.mail')}</li>
          <li className="pl-pair">{t('android.later.keep')}</li>
          <li className="pl-pair">{before}<Link href="/support" className={LINK}>{t('support.title')}</Link>{after}</li>
        </ol>
      </section>
      <section className="space-y-item">
        <h2 className={heading}>{t('android.see.title')}</h2>
        <p>{t('android.see.body')}</p>
      </section>
      <AndroidTestersSample page />
    </article>
  );
}

const PLACES: readonly { value: SamplePlace; ja: string; en: string }[] = [
  { value: 'top', ja: '案 1: 上', en: '1: Top' }, { value: 'end', ja: '案 2: 下', en: '2: End' }, { value: 'both', ja: '両方', en: 'Both' },
];

/** The sample's own switches, over the page's foot: the places, and whether other devices are taken for Android. Not in the real one. */
export function AndroidTestersSample({ page = false }: { page?: boolean }) {
  const { locale } = useLocale();
  const { place, anyDevice } = useSyncExternalStore(subscribeSample, getSample, getSampleServer);
  const [open, setOpen] = useState(false);
  const say = (ja: string, en: string) => (locale === 'ja' ? ja : en);
  const choose = (next: SamplePlace) => {
    setSample({ place: next });
    if (next === 'both') return;
    window.scrollTo({ top: next === 'top' ? 0 : document.documentElement.scrollHeight, behavior: 'smooth' });
  };
  return (
    <div data-ui="AndroidTestersSample" className="fixed right-4 bottom-[max(var(--spacing-area),env(safe-area-inset-bottom))] z-40 flex flex-col items-end gap-item text-read leading-5">
      {open && (
        <div className={`${FLOATING} w-72 max-w-[calc(100vw-2rem)] space-y-part p-surface`}>
          {!page && <Segmented label={say('場所', 'Place')} value={place} onChange={choose} options={PLACES.map((option) => ({ value: option.value, label: say(option.ja, option.en) }))} />}
          <div className="flex items-center justify-between gap-item">
            <span id="android-sample-device" className="text-body">{say('この端末を Android とみなす', 'Take this device for Android')}</span>
            <Switch checked={anyDevice} onChange={(on) => setSample({ anyDevice: on })} labelledBy="android-sample-device" />
          </div>
          {!page && <button type="button" onClick={() => setSample({})} className={buttonClass('secondary')}>{say('× で閉じた案内を戻す', 'Bring back what × closed')}</button>}
        </div>
      )}
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={`${buttonClass('secondary')} shadow-xl`}>{say('見本の切り替え', 'Sample')}</button>
    </div>
  );
}
