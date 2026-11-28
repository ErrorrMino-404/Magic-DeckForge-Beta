import { useProfiles } from '../profiles';
import ManaText from '../ManaText';
import ActionDialog from '../ActionDialog';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BY_ID, CARDS, CARD_TAGS, TAGS, cardById, db, tagsOf } from '../db';
import { createCardSearch } from '../card-search';
import { deleteDeck, rehydrate, renameDeck, saveDeck, updateDeck, defaultDeckName } from '../decks-store';
import {
  BRACKETS, BRACKET_RULES, CATEGORY_LABEL, COMBO_CAVEAT, ROLES, TagIndex, buildCommanderDeck,
  commandersForCard, deckTotal, isBasicLand, isCommander, poolFor, rankCommanders,
  ARCHETYPES, classifyCommander, commanderFitFor, goldfish,
  type ArchetypeKey, type ArchetypeVerdict, type GoldfishReport,
  type Bracket, type BracketCategory, type BuiltDeck, type CommanderOption,
  type OwnedCard, type Role, type ScorePart,
} from '../engine';
import { SECTION_NAMES, THEMES } from '../engine/cube';
import { commanderThemeEvidence } from '../engine/theme';
import { aiEnabled, buildDeckWithAi, loadAiSettings, type AiPlan, type AiSettings } from '../ai';
import {
  addCard, alternativesFor, replaceCard, restat, type Alternative,
} from '../deck-edit';
import { COLORS, colorsOf, imageUrl, type Card, type SavedDeck } from '../types';
import { countByType, countByTribe } from '../card-facets';
import { useNavigation } from '../navigation';
import { liveQuery } from 'dexie';
import { useSavedDecks } from '../use-saved-decks';
import { deckCardCount } from '../card-usage';
import DeckCardSearch from '../DeckCardSearch';
import { emptyCommanderDeck, addManualCard, removeManualCard, additionError, manaGroups, cardQuantities } from '../manual-deck';

const ROLE_LABEL: Record<Role, string> = {
  ramp: 'mana extra', draw: 'pescata', removal: 'rimozioni', sweeper: 'pulizia campo',
  protection: 'protezione', tutor: 'ricerca carte', recursion: 'recupero', counter: 'neutralizza',
};

/** I limiti del bracket in una riga, quelli che il motore applica davvero. */
function bracketLimits(b: Bracket): string {
  const rule = BRACKET_RULES[b];
  const cap = (n: number, one: string, many: string) =>
    n === Infinity ? `${many} senza limite` : n === 0 ? `niente ${many}` : `fino a ${n} ${n === 1 ? one : many}`;
  return [
    cap(rule.gameChangers, 'Game Changer', 'Game Changer'),
    cap(rule.massLandDenial, 'carta che rade le terre', 'carte che radono le terre'),
    cap(rule.extraTurns, 'turno extra', 'turni extra'),
    cap(rule.tutors, 'carta che cerca nel mazzo', 'carte che cercano nel mazzo'),
  ].join(', ') + '.';
}

/** Quanti comandanti per blocco, sia in classifica sia fra quelli incompleti. */
const PAGE = 12;
/** Quelli non ancora costruibili sono una lista di servizio: blocco piu' corto. */
const SHORT_PAGE = 6;
/** Quanti comandanti in testa alla classifica come carte grandi da sfogliare. */
const CAROUSEL = 8;
const COLOR_IDENTITIES = Array.from({ length: 1 << COLORS.length }, (_, mask) => ({ mask, colors: colorsOf(mask) }))
  .sort((a, b) => a.colors.length - b.colors.length || a.mask - b.mask);

/** Il pulsante «mostra altri», identico ovunque si allunghi una lista. */
function MoreButton({ left, step, onMore }: { left: number; step: number; onMore: () => void }) {
  if (left <= 0) return null;
  const n = Math.min(step, left);
  return (
    <button type="button" className="cta ghost more" onClick={onMore}>
      Mostra altri {n} · ne restano {left}
    </button>
  );
}

/** Le quattro voci del punteggio, dette come le direbbe un giocatore. */
const PART_LABEL: Record<ScorePart['key'], { name: string; blurb: string }> = {
  quality: {
    name: 'qualità delle carte',
    blurb: 'quanto sono giocate su EDHREC le 60 carte migliori che hai nei suoi colori',
  },
  synergy: {
    name: 'sinergia',
    blurb: 'quanti temi quelle carte condividono con il comandante',
  },
  coverage: {
    name: 'copertura',
    blurb: 'se hai abbastanza carte nei suoi colori per riempire il mazzo; oltre il minimo non sale più',
  },
  commander: {
    name: 'il comandante',
    blurb: 'quanto è giocato il comandante stesso',
  },
};

/**
 * Come si legge un punteggio in valore assoluto.
 *
 * La scala e' compressa: sommando quattro medie pesate e' matematicamente
 * impossibile arrivare vicino a 100, e nelle collezioni reali i punteggi
 * stanno fra 25 e 50. Le soglie sono tarate su quell'intervallo, non su una
 * percentuale immaginaria, altrimenti ogni mazzo sembrerebbe una bocciatura.
 */
/**
 * Sinergia media sopra la quale un comandante e' davvero "a tema", e qualita'
 * media sopra la quale la collezione gli offre "carte forti". Sono soglie
 * assolute, non percentili: sinergia e qualita' hanno una scala propria, e una
 * collezione povera non deve vedersi promuovere il suo comandante meno peggio
 * solo perche' gli altri stanno sotto.
 */
const A_TEMA = 0.20;
const CARTE_FORTI = 0.42;

/**
 * La fascia dice a parole quello che il totale non sa separare.
 *
 * Prima si ricavava dal punteggio complessivo, e le due cose che nomina --
 * quanto e' a tema, quanto sono forti le carte -- sono due voci distinte che
 * la media confonde: Faramir, Field Commander ha la terza sinergia di tutta la
 * collezione di prova e si prendeva "costruibile, poco a tema" perche' il suo
 * totale cadeva a 37. Ora ogni meta' della frase viene dalla voce che la
 * riguarda.
 *
 * Sparisce anche una fascia che non si poteva raggiungere: "ottima base" era
 * legata a 45 punti, e su una collezione vera il massimo assoluto era 42.
 */
function scoreBand(option: CommanderOption): string {
  if (!option.buildable) return 'la collezione non basta';
  const tema = option.avgSynergy >= A_TEMA;
  const forti = option.avgQuality >= CARTE_FORTI;
  if (tema && forti) return 'ottima base';
  if (tema) return 'molto a tema';
  if (forti) return 'carte forti, tema annacquato';
  return 'costruibile, poco a tema';
}

/**
 * Il pannello che spiega il numero. Vive chiuso: chi ha capito la scala non
 * deve riscorrerla ogni volta, chi non l'ha capita non deve indovinarla.
 */
function ScoreLegend() {
  return (
    <details className="scorehelp">
      <summary>Cosa vuol dire un punteggio di 40 o 42?</summary>
      <div className="scorehelp-body">
        <p>
          È la <b>compatibilità fra quel comandante e la tua collezione</b>, da 0 a 100.
          Non è la forza del mazzo a un torneo: dice quanto bene le carte che possiedi
          già lavorano per lui.
        </p>
        <p>
          La scala è compressa. Nelle collezioni vere quasi tutti i punteggi cadono
          <b> fra 25 e 50</b>: 100 vorrebbe dire avere le carte più giocate del formato
          e tutte a tema, cioè un caso che non esiste. Quindi <b>40 è un buon punteggio</b>,
          non un quattro in pagella.
        </p>
        <p>
          La frase accanto al numero non viene dal numero: guarda le due voci che
          nomina, così un comandante molto a tema resta «a tema» anche quando la
          media lo tiene basso.
        </p>
        <ul className="scorebands">
          <li><b>ottima base</b> — carte forti <i>e</i> molto a tema.</li>
          <li><b>molto a tema</b> — la collezione lavora per lui, anche se le carte
            non sono le più giocate del formato.</li>
          <li><b>carte forti, tema annacquato</b> — buone carte nei suoi colori, ma
            poco che parli col comandante.</li>
          <li><b>costruibile, poco a tema</b> — le 100 carte ci sono, il resto lo fa
            il riempimento.</li>
          <li><b>la collezione non basta</b> — non arriva a 100 carte legali.</li>
        </ul>
        <p>
          Fra 40 e 42 la differenza è <b>minima</b>: due punti sono rumore, e a parità
          quasi totale conta più quale comandante ti diverte. Sopra i 4–5 punti di
          distacco, invece, il divario si vede giocando.
        </p>
        <p>Ogni punteggio nasce da quattro voci, con questi pesi:</p>
        <ul className="scorebands">
          <li><b>40%</b> {PART_LABEL.quality.name} — {PART_LABEL.quality.blurb}.</li>
          <li><b>35%</b> {PART_LABEL.synergy.name} — {PART_LABEL.synergy.blurb}.</li>
          <li><b>15%</b> {PART_LABEL.coverage.name} — {PART_LABEL.coverage.blurb}.</li>
          <li><b>10%</b> {PART_LABEL.commander.name} — {PART_LABEL.commander.blurb}.</li>
        </ul>
        <p className="hint">
          Su ogni comandante puoi aprire «da dove viene questo punteggio» per vedere
          quanto ha preso in ciascuna delle quattro voci.
        </p>
      </div>
    </details>
  );
}

/** Il dettaglio delle quattro voci per un singolo comandante. */
function ScoreBreakdown({ option, best }: { option: CommanderOption; best?: number }) {
  const total = Math.round(option.score * 100);
  const gap = best !== undefined ? Math.round(best * 100) - total : 0;
  return (
    <details className="scorewhy">
      <summary>Da dove viene questo {total}</summary>
      <div className="scoreparts">
        {option.parts.map((p) => (
          <div key={p.key} className="scorepart">
            <span className="pl">{PART_LABEL[p.key].name}</span>
            <span className="pb"><i style={{ width: `${Math.round(p.value * 100)}%` }} /></span>
            <span className="pv">{Math.round(p.value * 100)}<em>/100</em></span>
            <span className="pw">pesa {Math.round(p.weight * 100)}%</span>
          </div>
        ))}
      </div>
      {/* La fascia ("ottima base") sta gia' accanto al numero: qui serve il
          confronto, che e' l'unica cosa che il numero da solo non dice. */}
      <p className="hint">
        {gap <= 0
          // Gap 0 non vuol dire "il primo": due comandanti possono arrotondare
          // allo stesso numero. Si dice il vero, cioe' che sono a pari merito.
          ? 'è fra i punteggi più alti della tua collezione.'
          : gap <= 2
            ? `${gap} punt${gap === 1 ? 'o' : 'i'} sotto il primo della lista: differenza trascurabile.`
            : `${gap} punti sotto il primo della lista.`}
      </p>
    </details>
  );
}

/**
 * Le tipologie di un comandante, dette senza numeri.
 *
 * Nessuna percentuale a video di proposito: una carta sola non porta il peso
 * di un tema che nei mazzi veri si distribuisce su decine di carte, e un
 * "58% Voltron" prometterebbe una precisione che i dati non hanno. Il
 * punteggio serve a ordinare, l'etichetta a orientare.
 */
function ArchetypeTags({ verdict }: { verdict: ArchetypeVerdict | undefined }) {
  if (!verdict) return null;
  const { matches, hybrid, tribe } = verdict;
  if (!matches.length && !tribe) {
    return (
      <div className="archs">
        <span className="arch none" title="il Tagger non copre abbastanza questa carta: la tipologia si chiarira costruendo il mazzo">
          tipologia non chiara da questa carta
        </span>
      </div>
    );
  }
  return (
    <div className="archs">
      {/* L'ibrido si annuncia prima delle etichette invece di infilare un "+"
          dentro la prima: le due tipologie sono pari merito, non una
          principale con un'appendice. */}
      {hybrid && <span className="arch mix" title="i primi due sono troppo vicini per sceglierne uno: il mazzo e davvero entrambe le cose">ibrido</span>}
      {matches.map((m, i) => (
        <span key={m.key} className={`arch s-${m.strength}${i === 0 && !hybrid ? ' lead' : ''}`} title={m.def.blurb}>
          {m.def.label}
        </span>
      ))}
      {tribe && <span className="arch tribe" title="il comandante chiede un tipo di creatura preciso">tribale: {tribe}</span>}
    </div>
  );
}

function Pips({ mask }: { mask: number }) {
  const cs = colorsOf(mask);
  if (!cs.length) return <ManaText text="{C}" />;
  return <>{cs.map((c) => <ManaText key={c} text={`{${c}}`} />)}</>;
}

/** Istogramma della curva. Serie unica: nessuna legenda, il titolo la nomina. */
function Curve({ curve }: { curve: number[] }) {
  const max = Math.max(1, ...curve);
  return (
    <div className="curve">
      <div className="bars">
        {curve.map((n, i) => (
          <div key={i} className="bar">
            <span className="n">{n}</span>
            <div style={{ height: `${(n / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="axis">
        {curve.map((_, i) => <span key={i}>{i === 7 ? '7+' : i}</span>)}
      </div>
    </div>
  );
}


/**
 * Quante partite simula il pannello. Non duemila come nei test: qui gira sul
 * telefono a ogni modifica del mazzo, e fra seicento e duemila le percentuali
 * ballano di un paio di punti -- irrilevante per una fascia, mentre il tempo
 * che costa non lo e'.
 */
const SIM_GAMES = 600;

/**
 * Il pannello che spiega il referto. Vive chiuso, come quello del punteggio:
 * chi ha capito cosa misura non deve rileggerlo ogni volta.
 */
function GoldfishLegend({ report }: { report: GoldfishReport }) {
  return (
    <details className="scorehelp">
      <summary>Che cosa vuol dire «{report.verdict}»?</summary>
      <div className="scorehelp-body">
        <p>
          Il mazzo viene <b>giocato da solo</b> {report.games} volte: si mescola, si
          pesca, si posa una terra per turno e si lancia quel che il mana consente,
          per {report.turns} turni. Nessun avversario, e le magie non fanno effetto.
        </p>
        <p>
          La frase viene da <b>quante partite lasciano il comandante in zona di
          comando</b> entro il sesto turno. Le soglie non sono a occhio: girando il
          simulatore su centocinquanta comandanti costruibili da una stessa
          collezione, i valori si dividono così.
        </p>
        <ul className="scorebands">
          <li><b>scende puntuale</b> — sotto il 10%: la base di terre lo regge.</li>
          <li><b>scende quasi sempre</b> — fino al 20%, il caso più comune.</li>
          <li><b>tarda spesso</b> — fino al 40%: si gioca, ma partendo indietro.</li>
          <li><b>resta in zona di comando</b> — oltre il 40%: i colori non arrivano.</li>
        </ul>
        <p>
          Conta soprattutto <b>quanti colori</b> chiede il comandante: su una base
          fatta di terre base la mediana passa dall'8% con un colore al 40% con tre.
          Non è un difetto della misura, è il prezzo vero di un mazzo multicolore
          costruito con quel che si possiede.
        </p>
        <p>
          I <b>turni fermi</b> si dividono in due, e le due metà si correggono in modi
          opposti: se in mano c'era una magia che costava quanto il mana disponibile
          e non è partita lo stesso, mancavano i <b>colori</b> — si aggiustano le
          terre. Se invece costava più del mana che c'era, è la <b>curva</b> — si
          aggiustano le carte.
        </p>
        <p>Quello che la simulazione <b>non</b> sa fare:</p>
        <ul className="scorebands">
          {report.caveats.map((c) => <li key={c}>{c}</li>)}
        </ul>
      </div>
    </details>
  );
}

/** Barre per turno, stesso linguaggio della curva di mana. */
function TurnBars({ values, label }: { values: number[]; label: string }) {
  const shown = values.slice(1);
  const max = Math.max(1, ...shown);
  return (
    <div className="curve turnbars">
      <div className="bars">
        {shown.map((n, i) => (
          <div key={i} className="bar">
            <span className="n">{n}</span>
            <div style={{ height: `${(n / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="axis">
        {shown.map((_, i) => <span key={i}>T{i + 1}</span>)}
      </div>
      <div className="axislabel">{label}</div>
    </div>
  );
}

/**
 * Il referto: il mazzo parte? Sta accanto alla curva e alla copertura dei ruoli
 * perche' e' la stessa domanda vista dall'altro lato -- non quante rimozioni ci
 * sono in lista, ma a che turno esce la prima.
 */
function GoldfishPanel({ deck, tags }: { deck: BuiltDeck; tags: TagIndex }) {
  const report = useMemo(
    () => goldfish(deck, tags, { games: SIM_GAMES }),
    [deck, tags],
  );
  const { commander, stuckOnColor, stuckOnCost } = report;
  const rolesShown = report.roles.filter((r) => r.target > 0);

  return (
    <div className="block">
      <div className="bhead">
        <span>Il mazzo parte?</span>
        <em>{report.games} partite simulate</em>
      </div>

      <div className="verdict">
        <b>{report.verdict}</b>
        <span>
          {commander.median === null
            ? <>il comandante non scende <b>mai</b> entro i primi {report.turns} turni</>
            : commander.never === 0
              ? <>il comandante scende <b>sempre</b>, al <b>turno {commander.median}</b></>
              : <>il comandante scende al <b>turno {commander.median}</b>, ma nel{' '}
                <b>{commander.never}%</b> delle partite non arriva a scendere</>}
        </span>
      </div>

      <div className="meter">
        <span className="lb">turni fermi</span>
        <div className="track split">
          <div className="fill low" style={{ width: `${stuckOnColor}%` }} />
          <div className="fill warn" style={{ width: `${stuckOnCost}%` }} />
        </div>
      </div>
      <p className="hint">
        Dei turni senza una magia: <b className="k-color">{stuckOnColor}%</b> il mana
        bastava ma non i colori, <b className="k-cost">{stuckOnCost}%</b> costava più
        del mana disponibile.
      </p>

      <TurnBars values={report.manaByTurn} label="mana disponibile per turno" />
      <TurnBars values={report.castByTurn} label="mana speso in magie per turno" />

      {rolesShown.length > 0 && (
        <>
          <div className="bhead"><span>Quando esce il primo</span></div>
          {rolesShown.map((r) => (
            <div key={r.role} className="meter">
              <span className="lb">{ROLE_LABEL[r.role]}</span>
              <span className={r.never > 40 ? 'v low' : 'v'}>
                {r.median === null ? 'mai' : `T${r.median}`}
              </span>
              <span className="rolenever">
                {r.median !== null && r.never > 0
                  && `non esce nel ${r.never}% delle partite`}
              </span>
            </div>
          ))}
        </>
      )}

      <GoldfishLegend report={report} />
    </div>
  );
}

/**
 * Da mazzo salvato a struttura mostrabile. Le statistiche NON sono conservate
 * nel salvataggio: si ricalcolano ogni volta sull'indice corrente, cosi' un
 * mazzo salvato mesi fa riflette le carte di oggi invece di una fotografia
 * stantia. Le carte sparite dall'indice finiscono nelle note.
 */
function viewSaved(saved: SavedDeck, tagIndex: TagIndex): BuiltDeck | null {
  const r = rehydrate(saved, BY_ID);
  if (!r.commander) return null;

  const keep = r.missing.length
    ? [`${r.missing.length} carte non sono piu nell indice: potrebbero essere state rimosse o l indice e piu vecchio del mazzo`]
    : [];

  return restat({
    commander: r.commander, spells: r.spells, lands: r.lands, basics: r.basics, keep,
    bracketTarget: saved.bracket,
    themeId: saved.themeId,
  }, tagIndex);
}

function useDeckInventory() {
  const { active } = useProfiles();
  const [owned, setOwned] = useState<OwnedCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    const subscription = liveQuery(() => db.owned.where('profileId').equals(active).toArray()).subscribe({
      next: rows => {
        setOwned(rows.map(row => ({ card: cardById(row.o), qty: row.qty }))
          .filter((row): row is OwnedCard => row.card !== undefined));
        setError(''); setLoading(false);
      },
      error: error => { setError(String(error)); setLoading(false); },
    });
    return () => subscription.unsubscribe();
  }, [active]);
  return { owned, loading, error };
}

/** Each visited saved deck keeps its own editor while navigating to other sections. */
export function LinkedDeckView({ saved, onBack, onDirtyChange, onSaved }: { saved: SavedDeck; onBack: () => void; onDirtyChange: (dirty: boolean) => void; onSaved: (saved: SavedDeck) => void }) {
  const { owned, error } = useDeckInventory();
  const { decks, loading } = useSavedDecks();
  const latest = decks.find(deck => deck.id === saved.id);
  const tagIndex = useMemo(() => new TagIndex(TAGS, CARD_TAGS), []);
  const built = useMemo(() => viewSaved(saved, tagIndex), [saved, tagIndex]);
  if (!built) return <div className="pad"><p role="alert">Il comandante di questo mazzo non è nel catalogo.</p><button className="chip" onClick={onBack}>Torna indietro</button></div>;
  return <>{error && <p role="alert" className="err">Impossibile leggere la collezione.</p>}
    {!loading && !latest && <p className="hint">Mazzo rimosso dall’archivio. Questa scheda conserva la copia aperta.</p>}
    {latest && latest.updatedAt !== saved.updatedAt && <p className="hint">Il mazzo salvato è cambiato. Questa scheda conserva la versione che stai modificando.</p>}
    <DeckDetail deck={built} plan={null} seed={null} owned={owned} tagIndex={tagIndex}
      savedName={latest?.name ?? saved.name} savedRecord={saved} saveBlocked={rehydrate(saved, BY_ID).missing.length > 0} preserveOnBack onBack={onBack} onDirtyChange={onDirtyChange} onSaved={onSaved} />
  </>;
}

export default function DecksView({ visible = true }: { visible?: boolean }) {
  const { active } = useProfiles();
  return <ProfileDecksView key={active} visible={visible} />;
}

function ProfileDecksView({ visible }: { visible: boolean }) {
  const { navigate, openDeck, openCard } = useNavigation();
  const { owned, loading: inventoryLoading, error: inventoryError } = useDeckInventory();
  const { decks: savedDecks, loading: decksLoading, error: decksError } = useSavedDecks();
  const loading = inventoryLoading || decksLoading;
  const [deck, setDeck] = useState<BuiltDeck | null>(null);
  const [creating, setCreating] = useState(false);
  const [manual, setManual] = useState(false);
  const [building, setBuilding] = useState(false);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ deck: SavedDeck; action: 'rename' | 'delete' } | null>(null);
  const [ai, setAi] = useState<AiSettings | null>(null);
  const [plan, setPlan] = useState<AiPlan | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [seed, setSeed] = useState<Card | null>(null);
  /**
   * Il bracket a cui costruire. Il 3 e' il valore di partenza perche' e' il
   * tavolo che la maggior parte dei giocatori ha in mente quando dice "un mazzo
   * costruito bene": chi vuole il precon o la lista senza freni lo sposta.
   */
  const [bracket, setBracket] = useState<Bracket>(3);
  /** La carta da cui e' nato il mazzo aperto: si mostra nel dettaglio. */
  const [builtFrom, setBuiltFrom] = useState<Card | null>(null);
  /**
   * Quanti comandanti mostrare. La classifica li calcola tutti: il taglio e'
   * solo per non aprire la schermata su cento schede. Si allarga a richiesta,
   * un blocco alla volta, fino a esaurire le proposte.
   */
  const [shown, setShown] = useState(PAGE);
  /** Lo stesso, per l'elenco dei comandanti a cui mancano ancora carte. */
  const [shownShort, setShownShort] = useState(SHORT_PAGE);
  const [identityMask, setIdentityMask] = useState<number | null>(null);
  const [archetype, setArchetype] = useState<ArchetypeKey | null>(null);
  const [themeId, setThemeId] = useState('');
  const theme = THEMES.find(candidate => candidate.id === themeId);
  /**
   * La creazione guidata: prima il comandante, poi il bracket. Null e' la
   * schermata dei mazzi salvati. Lo stato resta mentre si guarda il mazzo
   * costruito, cosi' «indietro» riporta al bracket per riprovare.
   */
  const [wizard, setWizard] = useState<null | 'commander' | 'bracket'>(null);
  const [startMode, setStartMode] = useState<'commander' | 'card'>('commander');
  const [picked, setPicked] = useState<{ option: CommanderOption; from: Card | null } | null>(null);

  // L'indice dei tag e' costoso da costruire e non cambia mai: una volta sola.
  const tagIndex = useMemo(() => new TagIndex(TAGS, CARD_TAGS), []);

  useEffect(() => {
    if (visible) void loadAiSettings().then(setAi).catch(error => setBuildError(String(error)));
  }, [visible]);

  // Tutti i comandanti possibili, non solo quelli mostrati: la classifica li
  // calcola comunque tutti e poi taglia, quindi la ricerca non costa niente in
  // piu' e non e' costretta a proporre solo i primi dodici.
  const allOptions = useMemo(
    () => (owned.length ? rankCommanders(owned, tagIndex, { assumeBasics: true }) : []),
    [owned, tagIndex],
  );

  /**
   * L'archetipo di ogni comandante, calcolato una volta sola. Serve ai
   * distintivi sulle schede: ricalcolarlo a ogni render con
   * qualche centinaio di comandanti si sentirebbe.
   */
  const verdicts = useMemo(() => {
    const map = new Map<string, ArchetypeVerdict>();
    for (const o of allOptions) map.set(o.commander.o, classifyCommander(tagIndex, o.commander));
    return map;
  }, [allOptions, tagIndex]);

  const identityOptions = useMemo(
    () => identityMask === null ? allOptions : allOptions.filter(o => o.commander.i === identityMask),
    [allOptions, identityMask],
  );

  const themeBoost = useMemo(() => {
    const boosts = new Map<string, number>();
    if (theme) {
      for (const { commander } of identityOptions) {
        const { enable, payoff } = commanderThemeEvidence(commander, theme);
        boosts.set(commander.o, Number(enable) * .02 + Number(payoff) * .03);
      }
    }
    return (option: CommanderOption) => boosts.get(option.commander.o) ?? 0;
  }, [theme, identityOptions]);

  const optionsByArchetype = useMemo(() => {
    const matches = new Map<ArchetypeKey, CommanderOption[]>();
    for (const option of identityOptions) {
      const verdict = verdicts.get(option.commander.o);
      if (!verdict) continue;
      const keys = new Set(verdict.matches.map(match => match.key));
      if (verdict.tribe) keys.add('tribal');
      else keys.delete('tribal');
      for (const key of keys) {
        const options = matches.get(key) ?? [];
        options.push(option);
        matches.set(key, options);
      }
    }
    return matches;
  }, [identityOptions, verdicts]);

  const filteredOptions = useMemo(() => {
    if (!archetype) return theme
      ? [...identityOptions].sort((a, b) =>
          b.score + themeBoost(b) - (a.score + themeBoost(a)))
      : identityOptions;
    return (optionsByArchetype.get(archetype) ?? [])
      .map(option => ({ option, fit: commanderFitFor(tagIndex, option.commander, archetype) }))
      .sort((a, b) => b.fit - a.fit
        || b.option.score + themeBoost(b.option) - (a.option.score + themeBoost(a.option)))
      .map(entry => entry.option);
  }, [archetype, identityOptions, optionsByArchetype, tagIndex, theme, themeBoost]);

  /**
   * Ricerca su tutta la collezione, non sui soli comandanti: chi parte da una
   * combo cerca la combo, e sapere in anticipo quale creatura leggendaria la
   * regge e' esattamente il lavoro che sta chiedendo all'app.
   */
  const cardMatches = useMemo(() => {
    if (!query.trim()) return [];
    const search = createCardSearch(query, tagsOf);
    return owned
      .filter(({ card }) => !isBasicLand(card))
      .map(({ card }) => ({ card, match: search(card) }))
      .filter(({ match }) => match > 0)
      .sort((a, b) => b.match - a.match || (a.card.e ?? 1e9) - (b.card.e ?? 1e9))
      .slice(0, 20)
      .map(({ card }) => card);
  }, [query, owned]);

  /** La carta scelta e' essa stessa un comandante possibile? */
  const seedAsCommander = useMemo(
    () => (seed ? identityOptions.find(o => o.commander.o === seed.o) ?? null : null),
    [seed, identityOptions],
  );

  /** Chi puo' giocarla, ordinato per quanto la sfrutta. */
  const seedOptions = useMemo(
    () => seed ? commandersForCard(owned, seed, tagIndex, { assumeBasics: true }) : [],
    [seed, owned, tagIndex],
  );
  const starts = useMemo(() => {
    const eligible = seedOptions.filter(({ option }) => identityMask === null || option.commander.i === identityMask);
    const score = ({ option, fit }: typeof eligible[number]) => 0.6 * fit + 0.4 * option.score + themeBoost(option);
    if (theme) eligible.sort((a, b) => Number(b.option.buildable) - Number(a.option.buildable) || score(b) - score(a));
    return eligible.slice(0, 8);
  }, [seedOptions, identityMask, theme, themeBoost]);

  /**
   * Costruzione con l'assistente. Il mazzo che ne esce e' un mazzo normale:
   * se la chiamata fallisce non si perde niente, resta il pulsante accanto.
   */
  const buildWithAi = useCallback(async (opt: CommanderOption, from?: Card | null) => {
    if (!ai) return;
    setAsking(opt.commander.o);
    setBuildError(null);
    setPlan(null);
    try {
      const res = await buildDeckWithAi(owned, opt.commander, tagIndex, ai, {
        assumeBasics: true, seed: from ?? undefined, bracket, themeId: theme?.id,
      });
      setPlan(res.plan);
      setBuiltFrom(from ?? null);
      setDeck(res.deck);
    } catch (error) {
      setBuildError(error instanceof Error ? error.message : 'L assistente non ha risposto.');
    } finally {
      setAsking(null);
    }
  }, [ai, owned, tagIndex, bracket, theme]);

  const build = useCallback((opt: CommanderOption, from?: Card | null) => {
    setBuilding(true);
    setBuildError(null);
    setPlan(null);
    // Cede il frame prima di ~400 ms di lavoro sincrono, cosi' il pulsante
    // mostra lo stato "costruisco" invece di sembrare bloccato.
    setTimeout(() => {
      try {
        setBuiltFrom(from ?? null);
        setDeck(buildCommanderDeck(owned, opt.commander, tagIndex, {
          assumeBasics: true,
          bracket,
          themeId: theme?.id,
          // La carta di partenza vale anche senza AI: chi la sceglie vuole
          // quella carta in mazzo, non un consiglio su di essa.
          pinned: from ? [from.o] : undefined,
        }));
      } catch (error) {
        setBuildError(error instanceof Error ? error.message : 'Non riesco a costruire questo mazzo.');
      } finally {
        setBuilding(false);
      }
    }, 20);
  }, [owned, tagIndex, bracket, theme]);

  if (deck) return (
    <DeckDetail manual={manual} deck={deck} plan={plan} owned={owned} tagIndex={tagIndex} seed={builtFrom}
      onBack={() => { setDeck(null); setPlan(null); setBuiltFrom(null); setManual(false) }} />
  );

  if (inventoryError || decksError) return <p className="err" role="alert">Impossibile leggere collezione o mazzi. Riapri l’app per riprovare.</p>;
  if (loading) return <div className="pad"><div className="spinner" /></div>;

  if (creating) return <div className="decks">
    <button className="context-back" onClick={() => setCreating(false)}>← Torna ai mazzi</button>
    <h2>Crea il tuo mazzo Commander</h2>
    <DeckCardSearch owned={owned} onInspect={openCard} onChoose={commander => {
      setManual(true); setPlan(null); setBuiltFrom(null);
      setDeck(emptyCommanderDeck(commander, tagIndex)); setCreating(false);
    }} />
  </div>;

  if (!owned.length && !savedDecks.length) return (
    <div className="pad empty">
      <h2>Il tuo primo mazzo</h2>
      <p>Scegli un comandante e costruisci il mazzo dal catalogo. Oppure scansiona le tue carte per ricevere proposte.</p>
      <button className="cta" onClick={() => setCreating(true)}>Crea mazzo</button>
      <button className="cta" onClick={() => navigate('scan')}>Scansiona una carta</button>
    </div>
  );



  const aiOn = ai !== null && aiEnabled(ai);

  // Le due liste si impaginano separatamente. Tagliando prima la classifica e
  // dividendo dopo, una collezione con dodici comandanti gia' costruibili non
  // mostrerebbe mai quelli a cui mancano poche carte -- che sono proprio
  // l'informazione utile per capire cosa comprare.
  const allReady = filteredOptions.filter(o => o.buildable);
  const allShort = filteredOptions.filter(o => !o.buildable);
  const ready = allReady.slice(0, shown);
  const short = allShort.slice(0, shownShort);
  const best = allOptions[0]?.score;

  const pick = (option: CommanderOption, from: Card | null = null) => {
    setPicked({ option, from });
    setBuildError(null);
  };
  const clearPick = () => {
    setPicked(null);
    setBuildError(null);
  };
  const changeStartMode = (mode: 'commander' | 'card') => {
    if (startMode === mode) return;
    setStartMode(mode);
    clearPick();
  };
  const isPicked = (option: CommanderOption) => picked?.option.commander.o === option.commander.o;
  const pickedName = picked ? picked.option.commander.it || picked.option.commander.n : null;

  // Passo 2: il bracket, poi si costruisce. Il comandante e' gia' scelto.
  if (wizard === 'bracket' && picked) {
    const c = picked.option.commander;
    return (
      <div className="decks wizard">
        <WizardHeader step={2} onBack={() => setWizard('commander')} />
        <button type="button" className="picked-summary" onClick={() => setWizard('commander')} aria-label={`Comandante scelto: ${pickedName}. Cambia`}>
          <img src={imageUrl(c)} alt="" loading="lazy" />
          <span className="meta">
            <span className="nm">{pickedName}</span>
            <span className="tl"><Pips mask={c.i} /> {picked.option.poolSize} carte tue · punteggio {Math.round(picked.option.score * 100)}</span>
            <span className="tl">Strategia · {theme?.label ?? 'Automatica'}</span>
            {picked.from && <span className="tl seedline">fissata nel mazzo: {picked.from.it || picked.from.n}</span>}
          </span>
          <span className="change">Cambia</span>
        </button>

        <div className="wizard-intro">
          <h3>Quanto deve tirare?</h3>
          <p className="hint">Il motore applica i limiti al pool prima di scegliere: una carta non ammessa non entra nemmeno per caso.</p>
        </div>
        <div className="bracket-cards" role="radiogroup" aria-label="Bracket del mazzo">
          {BRACKETS.map((b) => {
            const rule = BRACKET_RULES[b];
            const on = b === bracket;
            const cap = (n: number) => n === Infinity ? 'libero' : String(n);
            return <button key={b} type="button" role="radio" aria-checked={on}
              className={`bracket-card${on ? ' on' : ''}`} onClick={() => setBracket(b)}>
              <span className="row">
                <span className="num">{b}</span>
                <span className="txt"><b>{rule.name}</b><small>{rule.blurb}</small></span>
              </span>
              {on && <span className="limits" aria-label={bracketLimits(b)}>
                {([['Game Changer', rule.gameChangers], ['Terre rase', rule.massLandDenial], ['Turni extra', rule.extraTurns], ['Ricerca carte', rule.tutors]] as const).map(([label, n]) =>
                  <span key={label} className={n === Infinity ? 'free' : undefined}><b>{cap(n)}</b><small>{label}</small></span>)}
              </span>}
            </button>;
          })}
        </div>
        <p className="hint">Le {COMBO_CAVEAT}.</p>
        <p className="notice">Le terre base mancanti si considerano disponibili anche se non le hai scansionate.</p>
        {!picked.option.buildable && <p className="hint">Con questa collezione il mazzo non arriva a 100 carte: uscirà incompleto e lo dichiarerà nelle note.</p>}
        {!aiOn && <p className="hint">Con una chiave Gemini in Impostazioni puoi far scegliere a un modello il nucleo sinergico del mazzo.</p>}
        {buildError && <p role="alert" className="err">{buildError}</p>}
        <div className="wizard-bar">
          <button className="cta" disabled={building || asking !== null} onClick={() => build(picked.option, picked.from)}>
            {building ? 'Costruisco…' : `Costruisci 100 carte · bracket ${bracket}`}
          </button>
          {aiOn && <button className="cta ai" disabled={building || asking !== null} onClick={() => buildWithAi(picked.option, picked.from)}>
            {asking ? 'Chiedo all AI…' : 'Con l AI'}
          </button>}
        </div>
      </div>
    );
  }

  // Passo 1: il comandante, dalla classifica o partendo da una carta.
  if (wizard) return (
    <div className="decks wizard">
      <WizardHeader step={1} onBack={() => setWizard(null)} />
      <div className="seg wide" role="group" aria-label="Come vuoi partire">
        <button type="button" aria-pressed={startMode === 'commander'} onClick={() => changeStartMode('commander')}>Da un comandante</button>
        <button type="button" aria-pressed={startMode === 'card'} onClick={() => changeStartMode('card')}>Da una carta</button>
      </div>

      <div className="wizard-filters">
        <label>
          <span>Identità di colore esatta</span>
          <select value={identityMask ?? ''} onChange={event => {
            const value = event.target.value;
            setIdentityMask(value === '' ? null : Number(value));
            setArchetype(null);
            setShown(PAGE);
            setShownShort(SHORT_PAGE);
            clearPick();
          }}>
            <option value="">Qualsiasi identità</option>
            {COLOR_IDENTITIES.map(({ mask, colors }) => (
              <option key={mask} value={mask}>
                {colors.length === 0 ? 'Incolore' : colors.length === 1
                  ? `${SECTION_NAMES[colors[0]]} (${colors[0]})` : colors.join('')}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Strategia del mazzo</span>
          <select value={themeId} onChange={event => { setThemeId(event.target.value); setBuildError(null); }}
            aria-describedby="wizard-strategy-description">
            <option value="">Automatica</option>
            {THEMES.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.label}</option>)}
          </select>
        </label>
        <p className="hint" id="wizard-strategy-description">
          {theme ? theme.description : 'Il motore segue le sinergie del comandante. Puoi scegliere una strategia diversa.'}
        </p>
      </div>

      {startMode === 'commander' && <>
        {optionsByArchetype.size > 0 && (
          <details className="wizard-archetypes">
            <summary>
              Filtra per archetipo del comandante
              {archetype && ` · ${ARCHETYPES.find(candidate => candidate.key === archetype)?.label}`}
            </summary>
            <label>
              <span>Archetipo del comandante</span>
              <select value={archetype ?? ''} onChange={event => {
                const value = ARCHETYPES.find(candidate => candidate.key === event.target.value);
                setArchetype(value?.key ?? null);
                setShown(PAGE);
                setShownShort(SHORT_PAGE);
                clearPick();
              }}>
                <option value="">Qualsiasi archetipo</option>
                {ARCHETYPES.filter(candidate => optionsByArchetype.has(candidate.key)).map(candidate => (
                  <option key={candidate.key} value={candidate.key}>
                    {candidate.label} ({optionsByArchetype.get(candidate.key)?.length})
                  </option>
                ))}
              </select>
            </label>
            {archetype && <p className="hint">{ARCHETYPES.find(candidate => candidate.key === archetype)?.blurb}</p>}
          </details>
        )}

        {!allOptions.length && (
          <p className="hint">Nessuna creatura leggendaria nella collezione: senza comandante non si costruisce.</p>
        )}

        {allOptions.length > 0 && identityOptions.length === 0 && (
          <p className="hint">Nessun comandante della collezione ha questa identità di colore.</p>
        )}

        {identityOptions.length > 0 && filteredOptions.length === 0 && (
          <p className="hint">Nessun comandante della collezione corrisponde a questo archetipo.</p>
        )}

        {ready.length > 0 && <>
          <div className="sechead"><span>Pronti con terre base</span><em>{allReady.length}{theme ? ' · per compatibilità e strategia' : ' · per compatibilità'}</em></div>
          {/* I primi in classifica come carte grandi: il comandante si riconosce
              dall'illustrazione. Il dettaglio del punteggio sta sotto, per quello scelto. */}
          <div className="cmd-carousel" role="radiogroup" aria-label="Comandanti consigliati">
            {ready.slice(0, CAROUSEL).map((o) => (
              <button key={o.commander.o} type="button" role="radio" aria-checked={isPicked(o)}
                className={'cmd-pick' + (isPicked(o) ? ' on' : '')} onClick={() => pick(o)}>
                <span className="art"><img src={imageUrl(o.commander, 'normal')} alt="" loading="lazy" width="488" height="680" />
                  {isPicked(o) && <span className="check" aria-hidden="true">✓</span>}</span>
                <span className="nm">{o.commander.it || o.commander.n}</span>
                <span className="ids"><Pips mask={o.commander.i} /></span>
                <span className="sc"><b>{Math.round(o.score * 100)}</b> {scoreBand(o)}</span>
                <span className="tl">{o.poolSize} carte nei suoi colori</span>
              </button>
            ))}
          </div>
          {picked && !picked.from && <CommanderCard option={picked.option} aiOn={false} best={best}
            verdict={verdicts.get(picked.option.commander.o)} mode="detail" />}
          {ready.length > CAROUSEL && <>
            <div className="sechead"><span>Altri comandanti</span><em>{ready.length - CAROUSEL} di {allReady.length - CAROUSEL}</em></div>
            {ready.slice(CAROUSEL).map((o) => (
              <CommanderCard key={o.commander.o} option={o} aiOn={false} best={best}
                verdict={verdicts.get(o.commander.o)} mode="pick" picked={isPicked(o)} onPick={() => pick(o)} />
            ))}
          </>}
          <MoreButton left={allReady.length - ready.length} step={PAGE}
            onMore={() => setShown((n) => n + PAGE)} />
        </>}

        {short.length > 0 && (
          <>
            <div className="sechead"><span>Servono altre carte</span><em>{short.length} di {allShort.length}</em></div>
            {short.map((o) => (
              <button key={o.commander.o} type="button" className={'thin' + (isPicked(o) ? ' on' : '')} aria-pressed={isPicked(o)} onClick={() => pick(o)}>
                <img src={imageUrl(o.commander)} alt="" loading="lazy" />
                <span className="meta">
                  <span className="nm">{o.commander.it || o.commander.n}</span>{o.commander.it && <span className="alt-name">{o.commander.n}</span>}
                  <span className="tl">{o.reasons.find((r) => r.startsWith('servono')) ?? `${o.poolSize} carte disponibili`}</span>
                </span>
                <Pips mask={o.commander.i} />
              </button>
            ))}
            <MoreButton left={allShort.length - short.length} step={SHORT_PAGE}
              onMore={() => setShownShort((n) => n + SHORT_PAGE)} />
            <p className="hint">Si possono scegliere lo stesso: il mazzo resterà incompleto e lo dirà.</p>
          </>
        )}
        <p className="hint">Il punteggio stima la compatibilità con la tua collezione, non la forza competitiva del mazzo.</p>
        <ScoreLegend />
      </>}

      {startMode === 'card' && <>
        <div className="cmdsearch">
          <label htmlFor="cmdq">Parti da una carta</label>
          <input id="cmdq" type="search" value={query} spellCheck={false}
            placeholder="Nome o effetto, es. creare pedine"
            onChange={(e) => { setQuery(e.target.value); setSeed(null); clearPick() }} />
        </div>
        {!query.trim() && !seed && <p className="hint">Una combo, una bomba, qualsiasi carta: la carta scelta viene fissata nel mazzo e il motore costruisce il resto attorno.</p>}

        {/* Ricerca su tutta la collezione: il comandante e' solo un caso
            particolare di carta da cui partire. */}
        {query.trim() && !seed && (
          <>
            <div className="sechead">
              <span>Risultati</span>
              <em>{cardMatches.length ? `${cardMatches.length} cart${cardMatches.length === 1 ? 'a' : 'e'}` : 'nessuna'}</em>
            </div>
            {!cardMatches.length && (
              <p className="hint">
                Nessuna carta trovata nella tua collezione. Prova un altro nome o effetto.
              </p>
            )}
            <ul className="cardhits">
              {cardMatches.map((c) => (
                <li key={c.o}>
                  <button onClick={() => { setSeed(c); clearPick(); }}>
                    <img src={imageUrl(c)} alt="" loading="lazy" />
                    <span className="meta">
                      <span className="nm">{c.it || c.n}</span>
                      <span className="tl">{c.t}{isCommander(c) ? ' · puo comandare' : ''}</span>
                    </span>
                    <Pips mask={c.i} />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}

        {seed && (
          <>
            <div className="seedhead">
              <img src={imageUrl(seed)} alt="" loading="lazy" />
              <div className="meta">
                <span className="nm">{seed.it || seed.n}</span>
                <span className="tl">Fissata nel mazzo: il motore costruisce il resto attorno.</span>
              </div>
              <button className="clear" aria-label="cambia carta" onClick={() => { setSeed(null); clearPick(); }}>×</button>
            </div>

            {seedAsCommander && (
              <>
                <div className="sechead"><span>Come comandante</span></div>
                <CommanderCard option={seedAsCommander} aiOn={false} top best={best}
                  verdict={verdicts.get(seedAsCommander.commander.o)}
                  mode="pick" picked={isPicked(seedAsCommander) && !picked?.from} onPick={() => pick(seedAsCommander)} />
              </>
            )}

            <div className="sechead">
              <span>{seedAsCommander ? 'Oppure in un mazzo di' : 'Chi la comanda meglio'}</span>
              <em>{starts.length ? `${starts.length} propost${starts.length === 1 ? 'a' : 'e'}` : 'nessuna'}</em>
            </div>
            {!starts.length && !seedAsCommander && (
              <p className="hint">
                {identityMask === null
                  ? 'Nessun comandante della collezione ha un’identità di colore compatibile con questa carta.'
                  : 'Nessun comandante con l’identità scelta può giocare questa carta.'}
              </p>
            )}
            {starts.map(({ option, fit }, i) => (
              <CommanderCard key={option.commander.o} option={option} aiOn={false} best={best}
                verdict={verdicts.get(option.commander.o)}
                top={i === 0 && !seedAsCommander} fit={fit} seedName={seed.it || seed.n}
                mode="pick" picked={isPicked(option) && picked?.from?.o === seed.o} onPick={() => pick(option, seed)} />
            ))}
          </>
        )}
      </>}

      <div className="wizard-bar">
        <span className="who"><small>Comandante</small><b>{pickedName ?? 'nessuno scelto'}</b></span>
        <button className="cta" disabled={!picked} onClick={() => setWizard('bracket')}>Avanti</button>
      </div>
    </div>
  );

  return (
    <div className="decks">
      <div className="dhead">
        <h2>Mazzi</h2>
        <span>{owned.reduce((a, o) => a + o.qty, 0).toLocaleString('it')} carte in collezione</span>
      </div>

      <div className="deck-start">
        {allOptions.length > 0 && <button className="cta create-deck" onClick={() => { setWizard('commander'); setBuildError(null); }}>
          <span>Nuovo mazzo dalla collezione</span>
          <small>Scegli comandante, strategia e bracket</small>
        </button>}
        <button className="cta ghost" onClick={() => setCreating(true)}>Crea a mano dal catalogo</button>
      </div>
      {!allOptions.length && (
        <p className="hint">Nessuna creatura leggendaria nella collezione: per le proposte serve un comandante. Puoi comunque creare un mazzo a mano.</p>
      )}
      <div className="pills" aria-label="Formati">
        <span className="on">Commander</span>
        <span className="off" title="il motore per i 60 carte non c-e ancora">Modern</span>
        <span className="off" title="il motore per i 60 carte non c-e ancora">Legacy</span>
      </div>

      {editing && <ActionDialog
        title={editing.action === 'rename' ? 'Rinomina mazzo' : 'Elimina mazzo'}
        initialName={editing.action === 'rename' ? editing.deck.name : undefined}
        description={editing.action === 'delete' ? `Vuoi eliminare “${editing.deck.name}”? Le carte restano nella collezione.` : undefined}
        confirmLabel={editing.action === 'rename' ? 'Salva nome' : 'Elimina mazzo'}
        danger={editing.action === 'delete'} onClose={() => setEditing(null)}
        onConfirm={async name => {
          if (editing.action === 'rename') await renameDeck(editing.deck.id, name);
          else await deleteDeck(editing.deck.id);
        }} />}
      {savedDecks.length > 0 ? (
        <>
          <div className="sechead"><span>Mazzi condivisi</span><em>{savedDecks.length}</em></div>
          <p className="hint">Visibili a tutte le persone. Le proposte usano la collezione selezionata.</p>
          <div className="saved-grid">
          {savedDecks.map((sd) => {
            const cmd = cardById(sd.commander);
            return (
              <div key={sd.id} className="saved">
                <button className="open" onClick={() => openDeck(sd)}>
                  {cmd && <img src={imageUrl(cmd, 'art_crop')} alt="" loading="lazy" />}
                  <span className="meta">
                    <span className="nm">{sd.name}</span>
                    <span className="tl">{cmd?.it || cmd?.n || 'comandante sconosciuto'} · {sd.spells.length + sd.lands.length + sd.basics.reduce((a, b) => a + b.count, 0) + 1} carte{sd.bracket ? ` · bracket ${sd.bracket}` : ''}</span>
                  </span>
                </button>
<details className="deck-menu">
                  <summary aria-label={`Azioni per ${sd.name}`}>•••</summary>
                  <div className="deck-menu-items">
                    <button onClick={e => { e.currentTarget.closest('details')?.removeAttribute('open'); setEditing({ deck: sd, action: 'rename' }); }}>Rinomina</button>
                    <button className="danger" onClick={e => { e.currentTarget.closest('details')?.removeAttribute('open'); setEditing({ deck: sd, action: 'delete' }); }}>Elimina</button>
                  </div>
                </details>
              </div>
            );
          })}
          </div>
        </>
      ) : <p className="hint">Nessun mazzo salvato. Quelli che salvi compaiono qui, condivisi fra tutte le persone.</p>}
    </div>
  );
}

/** Intestazione dei due passaggi di creazione, con l'avanzamento. */
function WizardHeader({ step, onBack }: { step: 1 | 2; onBack: () => void }) {
  const steps = ['Comandante', 'Bracket', 'Costruisci'];
  return <div className="wizard-head">
    <div className="wizard-title">
      <button type="button" className="back" onClick={onBack} aria-label={step === 1 ? 'Torna ai mazzi' : 'Torna al comandante'}>←</button>
      <h2>Nuovo mazzo Commander</h2>
    </div>
    <ol className="steps" aria-label="Passaggi">
      {steps.map((label, i) => <li key={label} aria-current={i + 1 === step ? 'step' : undefined}
        className={i + 1 < step ? 'done' : i + 1 === step ? 'now' : undefined}>
        <i />{i + 1} · {label}{i + 1 < step && <span className="visually-hidden"> (fatto)</span>}
      </li>)}
    </ol>
  </div>;
}

/**
 * Un comandante candidato, con i suoi due modi di costruire. La stessa scheda
 * serve la classifica e la ricerca: cercando un comandante si devono avere le
 * stesse possibilita' di quelli proposti, altrimenti la ricerca sarebbe una
 * vetrina invece di una scelta.
 */
function CommanderCard({ option, aiOn, top, best, verdict, fit, seedName, busy = false, building = false, askingThis = false, onBuild, onBuildAi, mode = 'build', picked, onPick }: {
  option: CommanderOption;
  aiOn: boolean;
  /** Le tipologie di mazzo che questo comandante suggerisce. */
  verdict?: ArchetypeVerdict;
  top?: boolean;
  /** Il punteggio del primo in classifica, per dire di quanto questo dista. */
  best?: number;
  /** Quanto sfrutta la carta di partenza, quando si parte da una carta. */
  fit?: number;
  seedName?: string;
  busy?: boolean;
  /** Costruzione locale in corso: e' l'unica che blocca il thread e va detta. */
  building?: boolean;
  askingThis?: boolean;
  onBuild?: () => void;
  onBuildAi?: () => void;
  /**
   * 'build' costruisce subito; 'pick' sceglie il comandante nella creazione
   * guidata; 'detail' mostra solo il perche' del punteggio, senza pulsanti.
   */
  mode?: 'build' | 'pick' | 'detail';
  picked?: boolean;
  onPick?: () => void;
}) {
  const c = option.commander;
  return (
    <div className={`cmdr${top ? ' top' : ''}${picked ? ' picked' : ''}${mode === 'detail' ? ' detail' : ''}`}>
      <div className="row">
        <img src={imageUrl(c)} alt="" loading="lazy" />
        <div className="meta">
          <span className="nm">{c.it || c.n}</span>{c.it && <span className="alt-name">{c.n}</span>}
          <span className="tl">{c.t}</span>
          <div className="ids"><Pips mask={c.i} />
            <span>{option.poolSize} carte nei suoi colori</span></div>
        </div>
        <div className="score">
          <b>{Math.round(option.score * 100)}</b>
          <span>PUNTEGGIO</span>
          <span className="band">{scoreBand(option)}</span>
        </div>
      </div>
      <ArchetypeTags verdict={verdict} />
      <ScoreBreakdown option={option} best={best} />
      {(option.reasons.length > 0 || fit !== undefined) && (
        <div className="why">
          {fit !== undefined && (
            <span className={fit >= 0.2 ? 'fit' : 'fit weak'}>
              {fit >= 0.35 ? 'sfrutta' : fit >= 0.15 ? 'si sposa con' : 'la puo giocare'}
              {seedName ? ` ${seedName}` : ' la carta scelta'}
            </span>
          )}
          {/* La tribu' la dice gia' la riga delle tipologie, sopra: ripeterla
              qui era la stessa informazione due volte nella stessa scheda. */}
          {option.reasons
            .filter((r) => !(verdict?.tribe && r.startsWith('tema tribale')))
            .map((r) => <span key={r}>{r}</span>)}
        </div>
      )}
      {!option.buildable && (
        <p className="hint">Non arriva a 100 carte: il mazzo uscira incompleto e lo dichiarera nelle note.</p>
      )}
      {mode === 'build' && <div className="ctarow">
        <button className={top ? 'cta' : 'cta ghost'} disabled={busy} onClick={onBuild}>
          {building ? 'Costruisco…' : top ? 'Costruisci il mazzo' : 'Costruisci'}
        </button>
        {aiOn && (
          <button className="cta ai" disabled={busy} onClick={onBuildAi}>
            {askingThis ? 'Chiedo all AI…' : 'Costruisci con l AI'}
          </button>
        )}
      </div>}
      {mode === 'pick' && <div className="ctarow">
        <button className={picked ? 'cta' : 'cta ghost'} aria-pressed={!!picked} onClick={onPick}>
          {picked ? 'Scelto ✓' : 'Scegli questo comandante'}
        </button>
      </div>}
    </div>
  );
}

/**
 * Il bracket del mazzo aperto. Mostra il bracket *calcolato*, non quello
 * richiesto: sono la stessa cosa quasi sempre, e quando non lo sono -- un
 * comandante che e' lui stesso un Game Changer, una carta rimessa a mano --
 * l'unica informazione utile e' quella vera, con la richiesta accanto.
 */
function BracketBlock({ deck, onOpen }: { deck: BuiltDeck; onOpen: (c: Card) => void }) {
  const { bracket, target, counts } = deck.bracket;
  const rule = BRACKET_RULES[bracket];
  // In rosso solo quando il mazzo *supera* il bracket chiesto. Restare piu' in
  // basso non e' un errore -- e' un mazzo che al tavolo passa lo stesso -- e il
  // 5 non e' distinguibile dal 4 contando le carte, quindi segnalarlo ogni volta
  // sarebbe un allarme che non vuol dire niente.
  const off = target !== undefined && bracket > target;
  const categories = (Object.keys(CATEGORY_LABEL) as BracketCategory[])
    .filter((cat) => counts[cat].length > 0);

  return (
    <div className="block">
      <div className="bhead">
        <span>Bracket</span>
        <em className={off ? 'bad' : undefined}>
          {bracket} · {rule.name}
          {target !== undefined && target !== bracket ? ` (chiesto ${target})` : ''}
        </em>
      </div>
      <p className="hint">{rule.blurb}</p>
      {categories.length === 0 && (
        <p className="hint">Nessuna carta delle categorie che i bracket contano.</p>
      )}
      {categories.map((cat) => (
        <div key={cat} className="brk-cat">
          <span className="lb">{CATEGORY_LABEL[cat]} <b>{counts[cat].length}</b></span>
          <div className="facetrow">
            {counts[cat].map((c) => (
              <button key={c.o} type="button" className="chip" onClick={() => onOpen(c)}>
                {c.it || c.n}
              </button>
            ))}
          </div>
        </div>
      ))}
      <p className="hint">{COMBO_CAVEAT}.</p>
    </div>
  );
}

interface DetailProps {
  deck: BuiltDeck;
  plan: AiPlan | null;
  /** La carta da cui e' partita la costruzione, quando ce n'era una. */
  seed: Card | null;
  owned: OwnedCard[];
  tagIndex: TagIndex;
  onBack: () => void;
  savedName?: string;
  savedRecord?: SavedDeck;
  saveBlocked?: boolean;
  manual?: boolean;
  preserveOnBack?: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onSaved?: (saved: SavedDeck) => void;
}

function DeckDetail({ deck: built, plan, seed, owned, tagIndex, onBack, savedName, savedRecord, saveBlocked, manual, preserveOnBack, onDirtyChange, onSaved }: DetailProps) {
  const [list, setList] = useState(true);
  /** Pile di carte (si vede l'illustrazione) o righe compatte con i comandi. */
  const [layout, setLayout] = useState<'pile' | 'list'>('pile');
  const [groupBy, setGroupBy] = useState<'mana' | 'type'>('mana');
  const [catalogOpen, setCatalogOpen] = useState(!!manual);
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const [editError, setEditError] = useState('');
  const [identity, setIdentity] = useState(savedRecord);
  const [saveCopy, setSaveCopy] = useState(false);
  const [name, setName] = useState(savedName || defaultDeckName(built));
  const [savedMsg, setSavedMsg] = useState('');
  const { openCard, openDeck } = useNavigation();
  const [saveOpen, setSaveOpen] = useState(false);
  const [copyResult, setCopyResult] = useState<{ ok: boolean; text: string } | null>(null);
  // Il mazzo modificato vive qui: quello ricevuto resta il punto di partenza a
  // cui "Annulla modifiche" riporta.
  const [deck, setDeck] = useState(built);
  const [picking, setPicking] = useState<{ card: Card | null; alternatives: Alternative[] } | null>(null);
  useEffect(() => { setDeck(built); setSavedSnapshot(savedName ? built : null); setIdentity(savedRecord); setName(savedName || defaultDeckName(built)); setSavedMsg('') }, [built]);

  const edited = deck !== built;
  const [savedSnapshot, setSavedSnapshot] = useState<BuiltDeck | null>(savedName ? built : null);
  const unsaved = deck !== savedSnapshot;
  useEffect(() => { onDirtyChange?.(unsaved); }, [unsaved, onDirtyChange]);
  const setInspect = (card: Card) => openCard(card, deckCardCount({
    commander: deck.commander.o, spells: deck.spells.map(c => c.o), lands: deck.lands.map(c => c.o), basics: deck.basics,
  }, card));
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (unsaved) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  // Il pool serve solo quando si modifica, ma calcolarlo costa poco rispetto
  // alla costruzione ed evita di rifarlo a ogni scambio.
  const pool = useMemo(
    () => poolFor(owned, deck.commander, { assumeBasics: true }),
    [owned, deck.commander],
  );

  const openPicker = useCallback((card: Card | null) => {
    // Con `card` a null si riempie uno slot libero: le alternative sono quelle
    // della prima carta rimasta, cioe' semplicemente le migliori disponibili.
    const reference = card ?? deck.spells[0] ?? deck.commander;
    setPicking({ card, alternatives: alternativesFor(reference, deck, pool, tagIndex, 14) });
  }, [deck, pool, tagIndex]);

  const apply = useCallback((next: BuiltDeck) => {
    setDeck(next);
    setSavedMsg('');
    setPicking(null);
  }, []);

  const chooseCard = (card: Card) => {
    const error = additionError(deck, card);
    setEditError(error ?? '');
    if (error) return;
    setDeck(current => additionError(current, card) ? current : addManualCard(current, card, tagIndex));
    setSavedMsg('');
  };
  const remove = (card: Card) => { setDeck(current => removeManualCard(current, card, tagIndex)); setSavedMsg(''); };
  const total = deckTotal(deck);
  const landTotal = deck.lands.length + deck.basics.reduce((a, b) => a + b.count, 0);

  // Le terre base non stanno fra le carte: si aggiungono al conteggio terre a
  // mano, altrimenti il riepilogo mostrerebbe meno terre di quante ce ne sono.
  const composition = useMemo(() => {
    // Il comandante e' incluso: il riepilogo sta accanto alla casella "100
    // totale" e deve sommare a quella, non a 99.
    const cards = [deck.commander, ...deck.spells, ...deck.lands].map((card) => ({ card, qty: 1 }));
    const types = countByType(cards);
    const basics = deck.basics.reduce((a, b) => a + b.count, 0);
    if (basics) {
      const land = types.find((t) => t.key === 'land');
      if (land) land.count += basics;
      else types.push({ key: 'land', label: 'Terre', count: basics });
    }
    return { types, tribes: countByTribe(cards, { min: 3, limit: 6 }) };
  }, [deck]);
  const incomplete = total !== 100;

  const copy = useCallback(async () => {
    const lines = [
      `1 ${deck.commander.n}`,
      ...deck.spells.map((c) => `1 ${c.n}`),
      ...deck.lands.map((c) => `1 ${c.n}`),
      ...deck.basics.map((b) => `${b.count} ${b.name}`),
    ];
    try {
      if (!navigator.clipboard) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopyResult({ ok: true, text: 'Lista copiata' });
    } catch {
      setCopyResult({ ok: false, text: 'Copia non riuscita. Apri la lista e riprova in un browser che consenta gli appunti.' });
    }
  }, [deck]);

  return (
    <div className="deck">
      {saveOpen && <ActionDialog title={saveCopy ? "Salva una copia" : identity ? "Salva modifiche" : "Salva mazzo"} initialName={name} confirmLabel="Salva mazzo"
        onClose={() => setSaveOpen(false)} onConfirm={async name => {
          const row = identity && !saveCopy ? await updateDeck(deck, name, identity) : await saveDeck(deck, name);
          if (saveCopy) { openDeck(row); return; }
          setIdentity(row); setName(row.name); setSavedSnapshot(deck); setSavedMsg('salvato');
          onSaved?.(row);
        }} />}
      <div className="deck-hero">
        <img className="hero-art" src={imageUrl(deck.commander, 'art_crop')} alt="" />
        <button className="back" onClick={() => { if (preserveOnBack || !unsaved || window.confirm('Il mazzo contiene modifiche non salvate. Vuoi scartarle?')) onBack(); }} aria-label="indietro">←</button>
        <div className="dtop">
          <button className="hero-card" onClick={() => setInspect(deck.commander)} aria-label={`Scheda di ${deck.commander.it || deck.commander.n}`}>
            <img src={imageUrl(deck.commander, 'normal')} alt="" />
          </button>
          <div className="who">
            <strong>{name}{identity ? ' · Mazzo condiviso' : ' · Bozza'}</strong>
            <span className="nm">{deck.commander.it || deck.commander.n}</span>{deck.commander.it && <span className="alt-name">{deck.commander.n}</span>}
            <span className="hero-tags"><Pips mask={deck.commander.i} />
              <span className={'bracket-badge' + (deck.bracket.target !== undefined && deck.bracket.bracket > deck.bracket.target ? ' bad' : '')}>
                Bracket {deck.bracket.bracket} · {BRACKET_RULES[deck.bracket.bracket].name}</span></span>
          </div>
        </div>
      </div>
      <div className="tiles deck-tiles">
        <div><b>{deck.spells.length}</b><span>magie</span></div>
        <div><b>{landTotal}</b><span>terre</span></div>
        <div><b>{deck.avgMv.toFixed(1)}</b><span>mana medio</span></div>
        <div><b className={total === 100 ? 'ok' : 'bad'}>{total}</b><span>su 100</span></div>
      </div>
      <p className="tl deck-sub">Commander{deck.poolSize > 0 ? ` · ${deck.poolSize} carte disponibili` : identity ? ' · Mazzo salvato' : ' · Costruzione manuale'}
        {deck.themeId && <span> · Strategia {THEMES.find(theme => theme.id === deck.themeId)?.label ?? deck.themeId}</span>}
        {seed && <span className="seedline"> · costruito attorno a {seed.it || seed.n}</span>}
        {incomplete && <span className="bad"> · lista incompleta: {total}/100</span>}</p>

      <section className="manual-editor" aria-label="Editor del mazzo">
        <div className="editor-heading"><strong>{total}/100 carte</strong><span>{100 - total > 0 ? `${100 - total} slot liberi` : total === 100 ? 'Lista completa' : 'Troppe carte'}</span></div>
        <div className="dactions deck-actions">
          <button className="primary" onClick={() => { setCatalogOpen(value => !value); setList(true); }} aria-expanded={catalogOpen}>{catalogOpen ? 'Chiudi ricerca' : '+ Aggiungi carte'}</button>
          {identity && <button disabled={saveBlocked} onClick={() => { setSaveCopy(true); setSaveOpen(true); }}>Salva copia</button>}
          <button onClick={copy}>Copia lista</button>
          {edited && unsaved && <button onClick={() => { setDeck(savedSnapshot ?? built); setPicking(null); setEditError(''); }}>Annulla modifiche</button>}
        </div>
        {saveBlocked && <p className="err" role="alert">Alcune carte del mazzo non sono nel catalogo. Aggiorna il catalogo prima di salvare, per non perderle.</p>}
        {savedMsg === 'salvato' && !unsaved && <p role="status" className="ok">Mazzo salvato</p>}
        {copyResult && <p role={copyResult.ok ? 'status' : 'alert'} className={copyResult.ok ? 'ok' : 'err'}>{copyResult.text}</p>}
        {editError && <p role="alert" className="err">{editError}</p>}
        {catalogOpen && <DeckCardSearch deck={deck} owned={owned} onChoose={chooseCard} onInspect={setInspect} />}
        <div className="list-toolbar">
          <div className="seg" role="group" aria-label="Vista del mazzo">
            <button type="button" aria-pressed={layout === 'pile'} onClick={() => setLayout('pile')}>Pile</button>
            <button type="button" aria-pressed={layout === 'list'} onClick={() => setLayout('list')}>Lista</button>
          </div>
          <label>Raggruppa per <select value={groupBy} onChange={event => { setGroupBy(event.target.value as 'mana' | 'type'); setList(true); }}>
            <option value="mana">Valore di mana</option><option value="type">Magie e terre</option>
          </select></label>
        </div>
        {list && layout === 'pile' && <>
          {!deck.spells.length && <p className="hint">Nessuna magia. Usa “Aggiungi carte” per iniziare.</p>}
          <p className="hint pile-hint">Tocca una carta per sostituirla, toglierla o leggerla.</p>
          {(groupBy === 'mana' ? manaGroups(deck.spells) : [{ mana: -1, label: 'Magie', cards: deck.spells }]).map(group =>
            <CardPile key={group.mana} label={group.label} cards={cardQuantities(group.cards)} onPick={card => openPicker(card)} />)}
          <CardPile label="Terre" count={landTotal} cards={cardQuantities(deck.lands)} onPick={card => openPicker(card)} />
          {deck.basics.length > 0 && <ul className="full basics-list">
            {deck.basics.map(basic => { const card = CARDS.find(card => card.n === basic.name); return <li className="basic basic-editor" key={basic.name}>
              {card ? <button className="text-button" onClick={() => setInspect(card)}>{card.it || card.n}</button> : <span>{basic.name}</span>}
              <div className="basic-controls"><button className="chip" disabled={!card} aria-label={`Diminuisci ${basic.name} nel mazzo`} onClick={() => card && remove(card)}>−</button>
                <strong aria-live="polite">{basic.count}</strong><button className="chip" disabled={!card || !!additionError(deck, card)} aria-label={`Aumenta ${basic.name} nel mazzo`} onClick={() => card && chooseCard(card)}>+</button></div>
            </li>; })}
          </ul>}
          {!landTotal && <p className="hint">Nessuna terra. Cerca anche le terre base nel catalogo per aggiungerle.</p>}
        </>}
        {list && layout === 'list' && <>
          <ul className="full"><li className="grp">Comandante</li><CardRow c={deck.commander} onOpen={setInspect} /></ul>
          {!deck.spells.length && <p className="hint">Nessuna magia. Usa “Aggiungi carte” per iniziare.</p>}
          <div className={groupBy === 'mana' ? 'mana-board' : ''}>
            {(groupBy === 'mana' ? manaGroups(deck.spells) : [{ mana: -1, label: 'Magie', cards: deck.spells }]).map(group => <section className="mana-group" key={group.mana}>
              <h3>{group.label} <span>{group.cards.length}</span></h3>
              <ul className="full">{cardQuantities(group.cards).map(({ card, count }) => <CardRow key={card.o} c={card} quantity={count} onOpen={setInspect}
                why={plan?.why.get(card.o)} onReplace={() => openPicker(card)} onRemove={() => remove(card)} />)}</ul>
            </section>)}
          </div>
          <section className="mana-group"><h3>Terre <span>{landTotal}</span></h3>
            <ul className="full">{cardQuantities(deck.lands).map(({ card, count }) => <CardRow key={card.o} c={card} quantity={count} onOpen={setInspect} onReplace={() => openPicker(card)} onRemove={() => remove(card)} />)}
              {deck.basics.map(basic => { const card = CARDS.find(card => card.n === basic.name); return <li className="basic basic-editor" key={basic.name}>
                {card ? <button className="text-button" onClick={() => setInspect(card)}>{card.it || card.n}</button> : <span>{basic.name}</span>}
                <div className="basic-controls"><button className="chip" disabled={!card} aria-label={`Diminuisci ${basic.name} nel mazzo`} onClick={() => card && remove(card)}>−</button>
                  <strong aria-live="polite">{basic.count}</strong><button className="chip" disabled={!card || !!additionError(deck, card)} aria-label={`Aumenta ${basic.name} nel mazzo`} onClick={() => card && chooseCard(card)}>+</button></div>
              </li>; })}
            </ul>
            {!landTotal && <p className="hint">Nessuna terra. Cerca anche le terre base nel catalogo per aggiungerle.</p>}
          </section>
        </>}
      </section>
      <details className="deck-analysis" open={analysisOpen} onToggle={event => setAnalysisOpen(event.currentTarget.open)}><summary>Curva, ruoli, bracket e prova del mazzo</summary>
      {analysisOpen && <>

      {plan && (
        <div className="block plan">
          <div className="bhead">
            <span>Piano dell assistente</span>
            <em>{plan.kept} carte su {plan.requested}</em>
          </div>
          {plan.strategy && <p className="strategy">{plan.strategy}</p>}
          {plan.combos.length > 0 && (
            <ul className="combos">
              {plan.combos.map((c) => (
                <li key={c.cards.join('+')}>
                  <b>{c.cards.join(' + ')}</b>
                  <span>{c.how}</span>
                </li>
              ))}
            </ul>
          )}
          {plan.warnings.length > 0 && (
            <ul className="warnings">{plan.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
          )}
          <p className="hint">
            Il nucleo lo ha scelto {plan.model}; curva, ruoli e terre restano del motore
            locale. Le motivazioni compaiono accanto alle carte nella lista.
          </p>
        </div>
      )}

      <BracketBlock deck={deck} onOpen={setInspect} />

      <div className="block">
        <div className="bhead"><span>Curva di mana</span><em>{deck.spells.length} magie</em></div>
        <Curve curve={deck.curve} />
      </div>

      <div className="block">
        <div className="bhead"><span>Composizione</span></div>
        <div className="facetrow">
          {composition.types.map((t) => (
            <span key={t.key} className="chip static">{t.label} <b>{t.count}</b></span>
          ))}
        </div>
        {composition.tribes.length > 0 && (
          <div className="facetrow">
            {composition.tribes.map((t) => (
              <span key={t.key} className="chip static tribe">{t.label} <b>{t.count}</b></span>
            ))}
          </div>
        )}
      </div>

      <div className="block">
        <div className="bhead"><span>Copertura dei ruoli</span><em>
          {ROLES.filter((r) => deck.roles[r].target > 0 && deck.roles[r].got >= deck.roles[r].target).length}
          /{ROLES.filter((r) => deck.roles[r].target > 0).length} completi
        </em></div>
        {ROLES.filter((r) => deck.roles[r].target > 0).map((r) => {
          const { got, target } = deck.roles[r];
          const full = got >= target;
          return (
            <div key={r} className="meter">
              <span className="lb">{ROLE_LABEL[r]}</span>
              <div className="track">
                <div className={full ? 'fill ok' : 'fill low'}
                     style={{ width: `${Math.min(100, (got / target) * 100)}%` }} />
              </div>
              <span className={full ? 'v' : 'v low'}>{!full && <span aria-label="Sotto obiettivo">! </span>}{got}/{target}</span>
            </div>
          );
        })}
      </div>

      <GoldfishPanel deck={deck} tags={tagIndex} />

      {deck.notes.length > 0 && (
        <div className="notes">
          <b>Indicazioni sul mazzo</b>
          <ul>{deck.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        </div>
      )}


      </>}
      </details>
      {unsaved && <div className="save-bar" role="region" aria-label="Salvataggio del mazzo">
        <span className="what"><b>{identity ? 'Modifiche non salvate' : 'Mazzo non salvato'}</b><small>{total}/100 carte · bracket {deck.bracket.bracket}</small></span>
        <button type="button" className="icon" onClick={copy} aria-label="Copia lista">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" /></svg>
        </button>
        <button type="button" className="cta" onClick={() => { setSaveCopy(false); setSaveOpen(true); }} disabled={saveBlocked}>{identity ? 'Salva modifiche' : 'Salva mazzo'}</button>
      </div>}
      {picking && (
        <AlternativesDialog
          target={picking.card}
          alternatives={picking.alternatives}
          deck={deck}
          tagIndex={tagIndex}
          onClose={() => setPicking(null)}
          onInspect={card => { setPicking(null); setInspect(card); }}
          onRemove={card => { setPicking(null); remove(card); }}
          onPick={(card) => apply(picking.card
            ? replaceCard(deck, picking.card, card, tagIndex)
            : addCard(deck, card, tagIndex))}
        />
      )}
    </div>
  );
}

/**
 * Le alternative per uno slot. Sono sempre carte della collezione nei colori
 * del comandante: la schermata non puo' proporre carte che non si possiedono.
 */
function AlternativesDialog({ target, alternatives, deck, tagIndex, onPick, onClose, onInspect, onRemove }: {
  target: Card | null;
  alternatives: Alternative[];
  deck: BuiltDeck;
  tagIndex: TagIndex;
  onPick: (c: Card) => void;
  onClose: () => void;
  onInspect: (c: Card) => void;
  onRemove: (c: Card) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState<Card | null>(alternatives[0]?.card ?? null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    ref.current?.showModal();
    return () => { ref.current?.close(); previous?.focus() };
  }, []);
  /**
   * Prima di confermare si vede cosa cambia: mana medio e ruoli che si
   * spostano. Sostituire una rimozione con una bomba da otto mana alza il
   * punteggio e peggiora il mazzo, e qui si nota prima di farlo.
   */
  const impact = useMemo(() => {
    if (!choice) return null;
    const next = target ? replaceCard(deck, target, choice, tagIndex) : addCard(deck, choice, tagIndex);
    const roles = ROLES.filter(r => deck.roles[r].target > 0 && deck.roles[r].got !== next.roles[r].got)
      .map(r => ({ role: r, from: deck.roles[r].got, to: next.roles[r].got, target: deck.roles[r].target }));
    return { avg: [deck.avgMv, next.avgMv] as const, roles };
  }, [choice, target, deck, tagIndex]);
  const choiceName = choice ? choice.it || choice.n : '';

  return (
    <dialog ref={ref} className="action-dialog picker swap-sheet" aria-labelledby="pick-title"
      onCancel={(e) => { e.preventDefault(); onClose() }}>
      <div className="swap-head">
        <h2 id="pick-title">{target ? 'Sostituisci' : 'Riempi lo slot'}</h2>
        <button type="button" className="close" onClick={onClose} aria-label="Chiudi">✕</button>
      </div>
      {target && <div className="swap-out">
        <img src={imageUrl(target)} alt="" />
        <span className="meta">
          <small>ESCE</small>
          <span className="nm">{target.it || target.n}</span>
          <span className="tl"><ManaText text={target.m || ''} /> {target.t}</span>
        </span>
        <span className="swap-out-actions">
          <button type="button" className="chip" onClick={() => onInspect(target)}>Scheda</button>
          <button type="button" className="chip clear" onClick={() => onRemove(target)}>Togli</button>
        </span>
      </div>}
      <div className="sechead"><span>Dalla tua collezione</span><em>stesso ruolo per primo</em></div>
      {!alternatives.length && <p>Non hai altre carte legali nei colori del comandante.</p>}
      <ul className="alts alt-grid" role="radiogroup" aria-label="Alternative">
        {alternatives.map((a) => {
          const on = choice?.o === a.card.o;
          return <li key={a.card.o}>
            <button type="button" role="radio" aria-checked={on} className={on ? 'on' : undefined} onClick={() => setChoice(a.card)}>
              <img src={imageUrl(a.card, 'normal')} alt="" loading="lazy" width="488" height="680" />
              <span className="nm">{a.card.it || a.card.n}</span>
              <span className={a.shared.length ? 'role same' : 'role'}>{a.shared.length ? `✓ ${a.shared.map((r) => ROLE_LABEL[r]).join(', ')}` : 'ruolo diverso'}</span>
              <span className="tl">MV {target ? `${target.v} → ` : ''}{a.card.v}</span>
            </button>
          </li>;
        })}
      </ul>
      {impact && <div className="swap-impact" aria-live="polite">
        <span className="lb">Cosa cambia</span>
        <div><span>Mana medio</span><b>{impact.avg[0].toFixed(2)} → {impact.avg[1].toFixed(2)}</b></div>
        {impact.roles.map(r => <div key={r.role}><span>{ROLE_LABEL[r.role]}</span>
          <b className={r.to < r.target ? 'low' : undefined}>{r.from} → {r.to} / {r.target}{r.to < r.target ? ' · sotto quota' : ''}</b></div>)}
        {!impact.roles.length && <div><span>Ruoli</span><b>invariati</b></div>}
      </div>}
      <div className="dactions swap-actions">
        <button type="button" onClick={onClose}>Annulla</button>
        <button type="button" className="cta" autoFocus disabled={!choice} onClick={() => choice && onPick(choice)}>{choice ? `Metti ${choiceName}` : 'Scegli una carta'}</button>
      </div>
    </dialog>
  );
}

/**
 * Un gruppo del mazzo come pile di carte sovrapposte: di ogni carta si vede
 * la fascia in alto con il nome italiano, dell'ultima l'intera illustrazione.
 */
function CardPile({ label, count, cards, onPick }: {
  label: string;
  count?: number;
  cards: { card: Card; count: number }[];
  onPick: (card: Card) => void;
}) {
  if (!cards.length) return null;
  const columns: { card: Card; count: number }[][] = [[], []];
  cards.forEach((entry, i) => columns[i % 2].push(entry));
  return <section className="pile-group">
    <h3>{label} <span>{count ?? cards.reduce((a, c) => a + c.count, 0)}</span></h3>
    <div className="piles">
      {columns.map((column, i) => <div key={i} className="pile">
        {column.map(({ card, count }) => <button key={card.o} type="button" className="pile-card" onClick={() => onPick(card)}
          aria-label={`${card.it || card.n}${count > 1 ? `, ${count} copie` : ''}: sostituisci, togli o apri la scheda`}>
          <img src={imageUrl(card, 'normal')} alt="" loading="lazy" width="488" height="680" />
          <span className="pile-label" aria-hidden="true">
            <span className="nm">{count > 1 && `${count}× `}{card.it || card.n}</span>
            <span className="mv"><ManaText text={card.m} /></span>
          </span>
        </button>)}
      </div>)}
    </div>
  </section>;
}

function CardRow({ c, why, quantity = 1, onOpen, onReplace, onRemove }: {
  c: Card;
  why?: string;
  quantity?: number;
  onOpen?: (c: Card) => void;
  onReplace?: () => void;
  onRemove?: () => void;
}) {
  return (
    <li>
      {/* Nome e immagine aprono la scheda con il testo della carta; i comandi
          di sostituzione restano fuori dal bersaglio, altrimenti ogni tocco
          per leggere finirebbe per modificare il mazzo. */}
      <button className="inspect" onClick={() => onOpen?.(c)} disabled={!onOpen}
        aria-label={`Dettagli di ${c.it || c.n}`}>
        <img src={imageUrl(c)} alt="" loading="lazy" />
        <span className="nm">
          {quantity > 1 && `${quantity}× `}{c.it || c.n}{c.it && <small className="alt-name">{c.n}</small>}
          {why && <small className="why-ai">{why}</small>}
        </span>
        <span className="mv"><ManaText text={c.m} /></span>
      </button>
      {onReplace && (
        <span className="rowacts">
          <button onClick={onReplace} aria-label={`Sostituisci ${c.n}`}>⇄</button>
          <button onClick={onRemove} aria-label={`Togli ${c.n}`}>×</button>
        </span>
      )}
    </li>
  );
}
