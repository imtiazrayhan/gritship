import { useEffect, useState } from 'react';
import type { Pictures } from '../../shared/board';
import type { Pair } from '../../shared/forge';
import { Panel } from './Parts';
import { caption, TAKING } from './picturing';

/** The pages that look different, each before and after the change. */
export function Pairs({
  pictures,
  pairs,
  large,
}: {
  pictures: Extract<Pictures, { ok: true }>;
  /** Empty while they are read. Each has its room already, so nothing moves when they come. */
  pairs: readonly Pair[];
  large: boolean;
}) {
  return pictures.pages.map(({ page, before, width, height }, n) => {
    const pair = pairs[n];
    const sides = [
      ...(before ? [{ name: 'Before', src: pair?.before }] : []),
      { name: before ? 'After' : 'New page', src: pair?.after },
    ];
    return (
      <section className="pictured" key={page} aria-label={page}>
        <h3 className="path">{page}</h3>
        <div className={large ? 'pair large' : 'pair'}>
          {sides.map(({ name, src }) => (
            <figure key={name}>
              <figcaption>{name}</figcaption>
              <div className="shot" style={{ aspectRatio: `${width} / ${height}` }}>
                {src && <img src={src} width={width} height={height} alt={`${name}: ${page}`} />}
              </div>
            </figure>
          ))}
        </div>
      </section>
    );
  });
}

/** The pictures of a change, or why there are none. */
export function Compare({
  id,
  pictures,
  taking,
  ask,
  studio,
}: {
  studio?: boolean;
  id: number;
  pictures: Pictures | undefined;
  /** True while they are taken. */
  taking: boolean;
  ask: (id: number) => Promise<Pair[]>;
}) {
  const [pairs, setPairs] = useState<readonly Pair[] | null>(null);
  const [index, setIndex] = useState(0);
  const [before, setBefore] = useState(false);
  const [large, setLarge] = useState(false);
  const at = pictures?.ok ? pictures.at : null;
  useEffect(() => {
    if (!at) return;
    let over = false;
    void ask(id).then((all) => {
      if (!over) setPairs(all);
    });
    return () => {
      over = true;
    };
  }, [ask, id, at]);
  // GritShip removes the pictures of a closed task. The record of them says nothing then.
  if (!taking && (!pictures || (pictures.ok && pairs?.length === 0)))
    return studio ? <p className="note">No screenshots are available for this change.</p> : null;
  const shown = !taking && pictures?.ok ? pictures : null;
  const page = shown?.pages[index];
  if (studio && shown && page) {
    const pair = pairs?.[index];
    const src = before && page.before ? pair?.before : pair?.after;
    return (
      <div className="studio-preview">
        <div className="studio-image" key={page.page}>
          {src ? (
            <img
              src={src}
              width={page.width}
              height={page.height}
              alt={`${before && page.before ? 'Before' : 'After'}: ${page.page}`}
            />
          ) : (
            <p className="note" role="status">
              {pairs ? 'This screenshot is unavailable.' : 'Loading screenshot…'}
            </p>
          )}
        </div>
        <div className="preview-tools">
          {page.before ? (
            <div className="segmented" role="group" aria-label="Compare screenshots">
              <button type="button" aria-pressed={before} onClick={() => setBefore(true)}>
                Before
              </button>
              <button type="button" aria-pressed={!before} onClick={() => setBefore(false)}>
                After
              </button>
            </div>
          ) : (
            <span>New page</span>
          )}
          {shown.pages.length > 1 ? (
            <select
              aria-label="Page"
              value={index}
              onChange={(e) => {
                setIndex(Number(e.target.value));
                setBefore(false);
              }}
            >
              {shown.pages.map((p, i) => (
                <option key={p.page} value={i}>
                  {p.page}
                </option>
              ))}
            </select>
          ) : (
            <span className="path">{page.page}</span>
          )}
        </div>
        <p className="hint">{caption(shown)}</p>
      </div>
    );
  }
  return (
    <Panel
      title="Before and after"
      right={
        shown && (
          <button type="button" className="button" onClick={() => setLarge(!large)}>
            {large ? 'Show side by side' : 'Show larger'}
          </button>
        )
      }
    >
      <div className="body" aria-live="polite">
        <p className="note">{taking || !pictures ? TAKING : caption(pictures)}</p>
        {shown && <Pairs pictures={shown} pairs={pairs ?? []} large={large} />}
      </div>
    </Panel>
  );
}
