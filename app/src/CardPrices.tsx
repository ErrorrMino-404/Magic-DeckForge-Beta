import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { cachedPrices, cheapest, loadPrices, localDay, priceHistory, type PricePoint, type PriceSnapshot } from './card-prices';

const euros = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const price = (cents: number | null) => cents === null ? 'N/D' : euros.format(cents / 100);
const DAY = 24 * 60 * 60 * 1000;
const PERIODS = [7, 30, 90] as const;
type Period = typeof PERIODS[number];
type Finish = 'normal' | 'foil';
const MESI = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const dayTime = (day: string) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const dayLabel = (time: number) => { const d = new Date(time); return `${d.getDate()} ${MESI[d.getMonth()]}`; };

interface Props { oracle: string; owned?: number; foil?: number }

export default function CardPrices({ oracle, owned = 0, foil = 0 }: Props) {
  const [snapshot, setSnapshot] = useState<PriceSnapshot | undefined>(() => cachedPrices(oracle));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);
    loadPrices(oracle).then(data => { if (active) setSnapshot(data); })
      .catch(() => { if (active) setError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [oracle, attempt]);
  // Lo storico lo aggiorna loadPrices: si rilegge ogni volta che arriva una rilevazione.
  const history = useMemo(() => priceHistory(oracle), [oracle, snapshot]);

  return <section className="cardprices" aria-label="Prezzi" aria-busy={loading}>
    <PriceTrend history={history} snapshot={snapshot} owned={owned} foil={foil} />
    {loading && !snapshot && <p role="status">Caricamento prezzi…</p>}
    {error && <p role="status">{snapshot ? 'Aggiornamento non riuscito: mostro gli ultimi prezzi salvati.' : 'Prezzi non disponibili. Serve una connessione a Internet.'} <button className="linky" onClick={() => setAttempt(n => n + 1)}>Riprova</button></p>}
    {snapshot && <details className="price-editions">
      <summary>Prezzi per edizione <span>{snapshot.rows.length}</span></summary>
      <p className="muted">Stime in euro · Cardmarket tramite Scryfall. Spedizione esclusa; lingua e condizioni possono incidere sul prezzo.</p>
      <p className="muted">Dati consultati il {new Date(snapshot.fetchedAt).toLocaleString('it-IT')}. Le quotazioni della fonte possono essere precedenti.</p>
      {snapshot.rows.length ? <table>
        <thead><tr><th scope="col">Edizione / numero</th><th scope="col">Normale</th><th scope="col">Foil</th></tr></thead>
        <tbody>{snapshot.rows.map(row => <tr key={row.id}>
          <th scope="row">{row.edition} <span className="muted">#{row.number}</span>{row.url && <a href={row.url} target="_blank" rel="noopener noreferrer">Cardmarket ↗</a>}</th>
          <td>{price(row.normal)}</td><td>{price(row.foil)}</td>
        </tr>)}</tbody>
      </table> : <p>Nessuna edizione cartacea disponibile.</p>}
      <p className="muted">N/D = quotazione non disponibile. Le finiture speciali come etched non hanno una colonna dedicata.</p>
    </details>}
  </section>;
}

/**
 * L'andamento del prezzo della stampa piu' economica. I punti sono quelli che
 * l'app ha salvato nei giorni in cui la carta e' stata aperta: l'asse dei
 * tempi e' quello vero, quindi un buco di dieci giorni resta un buco e non
 * viene schiacciato fra due punti vicini.
 */
function PriceTrend({ history, snapshot, owned, foil }: { history: PricePoint[]; snapshot?: PriceSnapshot; owned: number; foil: number }) {
  const [period, setPeriod] = useState<Period>(30);
  const [finishChoice, setFinish] = useState<Finish>('normal');
  const [hover, setHover] = useState<number | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const hasFoil = history.some(p => p.foil !== null) || (!!snapshot && cheapest(snapshot.rows, 'foil') !== null);
  const finish: Finish = hasFoil ? finishChoice : 'normal';

  const today = dayTime(localDay(Date.now()));
  const from = today - (period - 1) * DAY;
  const points = history
    .filter(p => p[finish] !== null && dayTime(p.day) >= from)
    .map(p => ({ t: dayTime(p.day), v: p[finish] as number }));
  const current = snapshot ? cheapest(snapshot.rows, finish) : points.at(-1)?.v ?? null;
  const charted = points.length >= 2;

  const values = points.map(p => p.v);
  const min = values.length ? Math.min(...values) : null;
  const max = values.length ? Math.max(...values) : null;
  // Margine sopra e sotto, arrotondato a 10 centesimi: le etichette restano leggibili.
  const pad = min !== null && max !== null ? Math.max((max - min) * 0.15, 10) : 10;
  const lo = min !== null ? Math.max(0, Math.floor((min - pad) / 10) * 10) : 0;
  const hi = max !== null ? Math.ceil((max + pad) / 10) * 10 : 1;
  const x = (t: number) => (today === from ? 100 : (t - from) / (today - from) * 100);
  const y = (v: number) => 100 - (v - lo) / (hi - lo || 1) * 100;
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(2)} ${y(p.v).toFixed(2)}`).join(' ');
  const focus = hover !== null && hover < points.length ? hover : points.length - 1;
  const focused = points[focus];

  const first = points[0], last = points.at(-1);
  const delta = charted && first && last && first.v > 0 ? (last.v - first.v) / first.v * 100 : null;
  const normalNow = snapshot ? cheapest(snapshot.rows, 'normal') : null;
  const foilNow = snapshot ? cheapest(snapshot.rows, 'foil') : null;
  const plain = Math.max(0, owned - foil);
  const ownedValue = owned > 0 && (plain === 0 || normalNow !== null) && (foil === 0 || foilNow !== null)
    ? plain * (normalNow ?? 0) + foil * (foilNow ?? 0) : null;

  const pick = (event: PointerEvent<HTMLDivElement>) => {
    const box = plot.current?.getBoundingClientRect();
    if (!box || !points.length) return;
    const t = from + (event.clientX - box.left) / box.width * (today - from);
    let best = 0;
    points.forEach((p, i) => { if (Math.abs(p.t - t) < Math.abs(points[best].t - t)) best = i; });
    setHover(best);
  };
  const shown = hover !== null && focused ? focused.v : current;

  return <div className="price-trend">
    <div className="price-head">
      <h4>Andamento del prezzo</h4>
      <div className="seg" role="group" aria-label="Periodo">
        {PERIODS.map(p => <button key={p} type="button" aria-pressed={period === p} onClick={() => { setPeriod(p); setHover(null); }}>{p}g</button>)}
      </div>
    </div>
    <div className="price-card">
      <div className="price-now">
        <div>
          <span className="muted">{finish === 'foil' ? 'Foil' : 'Normale'} · {hover !== null && focused ? dayLabel(focused.t) : 'oggi'}</span>
          <strong>{shown === null ? '—' : price(shown)}</strong>
        </div>
        {delta !== null && first && <span className="price-delta">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={delta >= 0 ? 'var(--ok)' : 'var(--err)'} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {delta >= 0 ? <><path d="M12 19V5" /><path d="m5 12 7-7 7 7" /></> : <><path d="M12 5v14" /><path d="m19 12-7 7-7-7" /></>}
          </svg>
          {delta >= 0 ? '+' : '−'}{Math.abs(delta).toLocaleString('it-IT', { maximumFractionDigits: 1 })}% dal {dayLabel(first.t)}
        </span>}
      </div>
      {hasFoil && <div className="seg small" role="group" aria-label="Finitura">
        {(['normal', 'foil'] as const).map(f => <button key={f} type="button" aria-pressed={finish === f} onClick={() => { setFinish(f); setHover(null); }}>{f === 'foil' ? 'Foil' : 'Normale'}</button>)}
      </div>}

      {charted ? <>
        <div className="chart">
          <div className="y-axis" aria-hidden="true"><span>{price(hi)}</span><span>{price(Math.round((hi + lo) / 2))}</span><span>{price(lo)}</span></div>
          <div className="plot" ref={plot} onPointerMove={pick} onPointerDown={pick} onPointerLeave={() => setHover(null)}>
            <i className="grid top" /><i className="grid mid" /><i className="grid base" />
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img"
              aria-label={`Prezzo ${finish === 'foil' ? 'foil' : 'normale'} dal ${dayLabel(first!.t)} a oggi: da ${price(first!.v)} a ${price(last!.v)}, minimo ${price(min)}, massimo ${price(max)}.`}>
              <path className="area" d={`${line} L${x(last!.t).toFixed(2)} 100 L${x(first!.t).toFixed(2)} 100 Z`} />
              <path className="line" d={line} vectorEffect="non-scaling-stroke" />
            </svg>
            {hover !== null && focused && <i className="crosshair" style={{ left: `${x(focused.t)}%` }} />}
            {focused && <i className="marker" style={{ left: `${x(focused.t)}%`, top: `${y(focused.v)}%` }} />}
            {hover !== null && focused && <span className={'tip' + (x(focused.t) > 55 ? ' left' : '')} style={{ left: `${x(focused.t)}%` }}>
              <b>{price(focused.v)}</b><span>{dayLabel(focused.t)}</span>
            </span>}
          </div>
        </div>
        <div className="x-axis" aria-hidden="true"><span>{dayLabel(from)}</span><span>{dayLabel(from + (today - from) / 2)}</span><span>oggi</span></div>
      </> : <p className="price-empty">
        {points.length === 1 ? 'Primo prezzo salvato. ' : ''}
        Lo storico si costruisce da solo: ogni giorno in cui apri questa carta con la rete il prezzo viene salvato, e il grafico si riempie.
      </p>}

      <div className="price-stats">
        <div><span>Minimo</span><b>{price(min)}</b></div>
        <div><span>Massimo</span><b>{price(max)}</b></div>
        <div><span>{owned === 1 ? 'La tua copia' : 'Le tue copie'}</span><b>{owned > 0 ? price(ownedValue) : '—'}</b></div>
      </div>
      <p className="muted">Stampa più economica su Cardmarket, tramite Scryfall · euro, spedizione esclusa · {history.length} {history.length === 1 ? 'giorno salvato' : 'giorni salvati'}</p>
    </div>
  </div>;
}
