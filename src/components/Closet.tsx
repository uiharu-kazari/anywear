import { useStore, CLOSET_MAX } from '../lib/store';

/** Saved cut-out pieces, to mix into a quick fit. Free and kept on this device. */
export default function Closet() {
  const { closet, wearFromCloset, removeFromCloset, twinPhoto, stage } = useStore();
  if (!closet.length) return null;
  const adding = stage.phase === 'fit';
  return (
    <section aria-label="Closet">
      <h2 className="tag-label mb-2">
        closet · {closet.length}/{CLOSET_MAX} pieces{adding ? ' · tap one to add it to this fit' : ''}
      </h2>
      <div className="flex gap-3 overflow-x-auto pb-2">
        {closet.map((c) => (
          <div key={c.id} className="group relative w-20 shrink-0">
            <button
              type="button"
              disabled={!twinPhoto}
              onClick={() => wearFromCloset(c)}
              className="block w-full overflow-hidden rounded-xl border border-line text-left transition hover:border-sage disabled:opacity-50"
              title={adding ? `Add ${c.label}` : `Wear ${c.label}`}
            >
              <img src={c.crop} alt={c.label} className="aspect-[3/4] w-full bg-ink/5 object-contain" />
            </button>
            <button
              type="button"
              aria-label={`Remove ${c.label} from closet`}
              onClick={() => removeFromCloset(c.id)}
              className="absolute top-1 right-1 rounded-full bg-paper/90 px-1.5 text-[10px] opacity-0 shadow transition group-hover:opacity-100 focus:opacity-100"
            >
              ✕
            </button>
            <span className="mt-1 block truncate text-[11px] text-ink-soft">{c.label}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
