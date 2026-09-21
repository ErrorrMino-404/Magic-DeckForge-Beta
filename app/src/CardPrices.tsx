import { useEffect, useState } from 'react';
import { cachedPrices, loadPrices, type PriceSnapshot } from './card-prices';

const euros = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' });
const price = (cents: number | null) => cents === null ? 'N/D' : euros.format(cents / 100);

export default function CardPrices({ oracle }: { oracle: string }) {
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
  return <section className="cardprices" aria-label="Prezzi per edizione" aria-busy={loading}>
    <h4>Prezzi per edizione</h4>
    <p className="muted">Stime in euro · Cardmarket tramite Scryfall. Spedizione esclusa; lingua e condizioni possono incidere sul prezzo.</p>
    {loading && <p role="status">Caricamento prezzi…</p>}
    {error && <p role="status">{snapshot ? 'Aggiornamento non riuscito: mostro gli ultimi prezzi salvati.' : 'Prezzi non disponibili. Serve una connessione a Internet.'} <button className="linky" onClick={() => setAttempt(n => n + 1)}>Riprova</button></p>}
    {snapshot && <>
      <p className="muted">Dati consultati il {new Date(snapshot.fetchedAt).toLocaleString('it-IT')}. Le quotazioni della fonte possono essere precedenti.</p>
      {snapshot.rows.length ? <table>
        <thead><tr><th scope="col">Edizione / numero</th><th scope="col">Normale</th><th scope="col">Foil</th></tr></thead>
        <tbody>{snapshot.rows.map(row => <tr key={row.id}>
          <th scope="row">{row.edition} <span className="muted">#{row.number}</span>{row.url && <a href={row.url} target="_blank" rel="noopener noreferrer">Cardmarket ↗</a>}</th>
          <td>{price(row.normal)}</td><td>{price(row.foil)}</td>
        </tr>)}</tbody>
      </table> : <p>Nessuna edizione cartacea disponibile.</p>}
      <p className="muted">N/D = quotazione non disponibile. Le finiture speciali come etched non hanno una colonna dedicata.</p>
    </>}
  </section>;
}
