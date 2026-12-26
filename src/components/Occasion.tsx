import { useState } from 'react';
import { useStore } from '../lib/store';

const OCCASIONS = ['a regular day out', 'the office', 'a first date', 'a job interview', 'a wedding guest look', 'a night out'];

/** What you are dressing for: the stylist judges the look against it. */
export default function Occasion() {
  const { occasion, setOccasion } = useStore();
  const [custom, setCustom] = useState('');
  return (
    <section aria-label="Dressing for">
      <h3 className="heading mb-2.5">Dressing for</h3>
      <div className="flex flex-wrap gap-1.5">
        {OCCASIONS.map((o) => (
          <button
            key={o}
            type="button"
            onClick={() => {
              setOccasion(o);
              setCustom('');
            }}
            aria-pressed={occasion === o}
            className="chip"
          >
            {o}
          </button>
        ))}
      </div>
      <form
        className="mt-2.5 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (custom.trim()) setOccasion(custom.trim());
        }}
      >
        <input
          value={custom}
          onChange={(e) => setCustom(e.target.value)}
          placeholder="or type your own…"
          aria-label="Your own occasion"
          className="field"
        />
        <button type="submit" className="btn btn-line btn-small !min-h-10">
          Set
        </button>
      </form>
    </section>
  );
}
