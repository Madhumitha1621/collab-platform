import { useEffect, useState } from 'react';

const ADA = 'Sign-ups open on 14 January.';
const BEN = 'Good, that leaves a week to test on phones.';
const BEN_STARTS_AT = 9;
const LAST_TICK = BEN_STARTS_AT + BEN.length;

function Caret({ name, color }: { name: string; color: string }) {
  return (
    <span className="collaboration-carets__caret" style={{ borderColor: color }}>
      <span className="collaboration-carets__label" style={{ background: color }}>
        {name}
      </span>
    </span>
  );
}

/** Two people writing at once: what the product does, shown once on the sign-in page. */
export function WritingDemo() {
  const [tick, setTick] = useState(() => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? LAST_TICK : 0));
  const done = tick >= LAST_TICK;

  useEffect(() => {
    if (done) return;
    const timer = setTimeout(() => setTick((n) => n + 1), 65);
    return () => clearTimeout(timer);
  }, [tick, done]);

  return (
    <figure className="demo">
      <div className="demo-sheet" aria-hidden="true">
        <p className="demo-title">Launch plan</p>
        <p>
          {ADA.slice(0, tick)}
          <Caret name="Ada" color="#1661a8" />
        </p>
        <p>
          {tick > BEN_STARTS_AT && (
            <>
              {BEN.slice(0, tick - BEN_STARTS_AT)}
              <Caret name="Ben" color="#b4380b" />
            </>
          )}
        </p>
      </div>
      <figcaption>Write in the same document at the same time. Everyone sees each word as it lands, and nobody's edit is lost.</figcaption>
    </figure>
  );
}
