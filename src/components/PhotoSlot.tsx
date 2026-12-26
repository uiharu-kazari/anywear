import { useId, useRef } from 'react';
import { useStore } from '../lib/store';
import { Icon } from './ui';

export default function PhotoSlot(props: {
  label: string;
  need: string;
  hint: string;
  photo: string | null;
  onPhoto: (dataUrl: string) => void;
}) {
  const id = useId();
  const readImage = useStore((s) => s.readImage);
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="heading cursor-pointer">
        {props.label} <span className="block text-xs font-normal text-ink-soft">{props.need}</span>
      </label>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="group relative aspect-[3/4] w-full overflow-hidden cursor-pointer rounded-2xl border border-dashed border-ink/30 bg-white transition hover:border-ink"
      >
        {props.photo ? (
          <>
            <img src={props.photo} alt={props.label} className="h-full w-full object-contain" />
            <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/60 to-transparent px-3 pt-8 pb-2 text-left text-xs font-medium text-white opacity-0 transition group-hover:opacity-100">
              Replace photo
            </span>
          </>
        ) : (
          <span className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center">
            <Icon name="photo" className="h-7 w-7 text-ink-soft" />
            <span className="text-[0.8125rem] leading-snug text-ink-soft">{props.hint}</span>
          </span>
        )}
      </button>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        onChange={async (e) => {
          const dataUrl = await readImage(e.target.files?.[0]);
          e.target.value = '';
          if (dataUrl) props.onPhoto(dataUrl);
        }}
      />
    </div>
  );
}
