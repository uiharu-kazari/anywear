import { useEffect } from 'react';
import { useStore } from '../lib/store';
import { Icon } from './ui';

const NOTICE_MS = 8000;
const GOOD_NEWS_MS = 3500;

/** A short message pinned to the top of the window (e.g. "that file couldn't
 * be opened"). Dismisses itself after a few seconds. */
export default function Notice() {
  const { notice, showNotice } = useStore();

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => showNotice(null), notice.startsWith('Saved') ? GOOD_NEWS_MS : NOTICE_MS);
    return () => clearTimeout(t);
  }, [notice, showNotice]);

  if (!notice) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4 md:right-[380px]">
      <div
        role="alert"
        className="rise pointer-events-auto flex max-w-lg items-start gap-3 rounded-2xl bg-ink px-5 py-3 text-sm leading-relaxed text-white shadow-[0_10px_30px_rgb(34_31_28/0.25)]"
      >
        <p>{notice}</p>
        <button
          type="button"
          onClick={() => showNotice(null)}
          aria-label="Dismiss"
          className="-mr-1.5 shrink-0 cursor-pointer rounded-full p-1 text-white/70 hover:text-white"
        >
          <Icon name="close" className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
