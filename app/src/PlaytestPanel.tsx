import ManaText from './ManaText';
import { useCallback, useState } from 'react';
import {
  MAX_MULLIGANS, availableMana, canCast, canPayNow, castCard, castCommander,
  commanderCost, commanderOnBoard, draw, handCurve, handShape, keepHand, manaUnits,
  mulligan, newPlaytest, nextTurn, playLand, returnCommander, toBottom,
  type BuiltDeck, type PlayCard, type PlaytestState, type TagIndex,
} from './engine';
import { COLORS, COLOR_BIT, type Card } from './types';

/**
 * La prova a mano, nella scheda del mazzo.
 *
 * Il referto del goldfish dice se il mazzo parte, in percentuale su seicento
 * partite. Questo pannello risponde alla domanda che resta appesa: *come* si
 * gioca. Si pesca, si sceglie la terra, si lancia quel che il mana consente, e
 * si guarda cosa avanza in mano. La curva del mazzo e' un istogramma; la curva
 * della mano che hai adesso e' un'altra cosa, e si sente solo pescando.
 *
 * Il motore e' `engine/playtest`, che condivide con il goldfish la lettura dei
 * costi e il pagamento del mana: quel che qui e' lanciabile lo e' anche li'.
 */

/** Le curve stanno sulle stesse caselle: 0..7+ come nella curva del mazzo. */
function MiniCurve({ curve }: { curve: number[] }) {
  const max = Math.max(1, ...curve);
  return (
    <div className="curve minicurve">
      <div className="bars">
        {curve.map((n, i) => (
          <div key={i} className="bar">
            <span className="n">{n || ''}</span>
            <div style={{ height: `${(n / max) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="axis">
        {curve.map((_, i) => <span key={i}>{i === 7 ? '7+' : i}</span>)}
      </div>
      <div className="axislabel">costo delle magie in mano</div>
    </div>
  );
}

/** I colori che il mana disponibile sa pagare, senza ripetere due volte lo stesso. */
function ManaLine({ state }: { state: PlaytestState }) {
  const units = manaUnits(state);
  const mask = units.reduce((m, u) => m | u.mask, 0);
  const colorless = units.some((u) => u.mask === 0);
  return (
    <span className="manaline">
      {COLORS.filter((c) => mask & COLOR_BIT[c]).map((c) => <ManaText key={c} text={`{${c}}`} />)}
      {colorless && <ManaText text="{C}" />}
    </span>
  );
}

/** Una riga di mano: nome, costo, e il gesto che quella carta consente adesso. */
function HandRow({ card, state, onOpen, onPlay, onCast, selectable, selected, onToggle }: {
  card: PlayCard;
  state: PlaytestState;
  onOpen?: (c: Card) => void;
  onPlay: () => void;
  onCast: () => void;
  selectable: boolean;
  selected: boolean;
  onToggle: () => void;
}) {
  const { sim } = card;
  const playable = state.phase === 'gioco' && sim.land && !state.landPlayed;
  const castable = canCast(state, card);

  if (selectable) {
    return (
      <li className={selected ? 'pt-row picked' : 'pt-row'}>
        <button type="button" className="pt-pick" onClick={onToggle}
          aria-pressed={selected}>
          <span className="nm">{card.name}</span>
          {card.card && <span className="mv"><ManaText text={card.card.m} /></span>}
        </button>
      </li>
    );
  }

  return (
    <li className="pt-row">
      <button type="button" className="pt-name"
        onClick={() => card.card && onOpen?.(card.card)} disabled={!card.card || !onOpen}>
        <span className="nm">{card.name}</span>
        {card.card && <span className="mv"><ManaText text={card.card.m} /></span>}
      </button>
      {sim.land
        ? <button type="button" className="pt-do" disabled={!playable} onClick={onPlay}>
            {state.landPlayed ? 'terra posata' : 'Gioca'}
          </button>
        : <button type="button" className="pt-do" disabled={!castable} onClick={onCast}>
            {sim.castable ? 'Lancia' : 'non si lancia'}
          </button>}
    </li>
  );
}

export default function PlaytestPanel({ deck, tags, onOpen }: {
  deck: BuiltDeck;
  tags: TagIndex;
  onOpen?: (c: Card) => void;
}) {
  const [state, setState] = useState<PlaytestState | null>(null);
  const [bottom, setBottom] = useState<number[]>([]);
  const [openLog, setOpenLog] = useState(false);

  // Cambiare il mazzo (uno scambio di carta, "annulla modifiche") invalida la
  // partita in corso: si stava giocando un'altra lista, e continuarla mostrando
  // la nuova sarebbe la peggiore delle due cose possibili.
  const [playedDeck, setPlayedDeck] = useState<BuiltDeck | null>(null);
  const stale = state !== null && playedDeck !== deck;

  const start = useCallback((onThePlay: boolean) => {
    setState(newPlaytest(deck, tags, { onThePlay }));
    setPlayedDeck(deck);
    setBottom([]);
  }, [deck, tags]);

  const act = useCallback((f: (s: PlaytestState) => PlaytestState) => {
    setState((s) => (s ? f(s) : s));
  }, []);

  if (!state || stale) {
    return (
      <div className="block playtest">
        <div className="bhead">
          <span>Prova il mazzo</span>
          <em>{stale ? 'la lista e cambiata' : 'una partita a mano'}</em>
        </div>
        <p className="hint">
          Sette carte, mulligan alla londinese, una terra per turno e le magie che
          il mana consente. Nessun avversario: serve a <b>sentire come parte</b> il
          mazzo, non a vincere.
        </p>
        <div className="ctarow">
          <button type="button" className="cta" onClick={() => start(true)}>
            Pesca e gioca per primo
          </button>
          <button type="button" className="cta ghost" onClick={() => start(false)}>
            Gioca per secondo
          </button>
        </div>
      </div>
    );
  }

  const shape = handShape(state);
  const mana = availableMana(state);
  const cmdCost = commanderCost(state);
  const cmdOnBoard = commanderOnBoard(state);
  const cmdCastable = state.phase === 'gioco' && !cmdOnBoard && canPayNow(state, cmdCost);
  const want = toBottom(state);
  const lands = state.board.filter((p) => p.card.sim.land).length;

  return (
    <div className="block playtest">
      <div className="bhead">
        <span>Prova il mazzo</span>
        <em>
          {state.phase === 'mulligan'
            ? `mano di partenza${state.mulligans ? ` · ${state.mulligans} mulligan` : ''}`
            : `turno ${state.turn} · ${state.onThePlay ? 'primo' : 'secondo'} di mano`}
        </em>
      </div>

      {state.phase === 'mulligan' ? (
        <>
          <p className="hint">
            {want === 0
              ? <>Sette carte: <b>{shape.lands}</b> terre e <b>{shape.spells}</b> magie. Si tiene o si rimescola?</>
              : <>Alla londinese si pesca sette comunque: scegli <b>{want}</b> {want === 1 ? 'carta' : 'carte'} da
                rimettere sotto. Ne hai scelte <b>{bottom.length}</b>.</>}
          </p>
          <ul className="pt-hand">
            {state.hand.map((c) => (
              <HandRow key={c.uid} card={c} state={state} onOpen={onOpen}
                onPlay={() => {}} onCast={() => {}}
                selectable={want > 0} selected={bottom.includes(c.uid)}
                onToggle={() => setBottom((b) =>
                  b.includes(c.uid) ? b.filter((u) => u !== c.uid)
                    : b.length >= want ? b : [...b, c.uid])} />
            ))}
          </ul>
          <MiniCurve curve={handCurve(state)} />
          <div className="ctarow">
            <button type="button" className="cta" disabled={bottom.length !== want}
              onClick={() => { act((s) => keepHand(s, bottom)); setBottom([]) }}>
              {want === 0 ? 'Tengo questa mano' : `Tengo a ${7 - want}`}
            </button>
            <button type="button" className="cta ghost"
              disabled={state.mulligans >= MAX_MULLIGANS}
              onClick={() => { act(mulligan); setBottom([]) }}>
              {state.mulligans >= MAX_MULLIGANS ? 'niente piu mulligan' : `Mulligan a ${6 - state.mulligans}`}
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="tiles">
            <div><b>{state.turn}</b><span>turno</span></div>
            <div><b className={mana ? '' : 'bad'}>{mana}</b><span>mana</span></div>
            <div><b>{lands}</b><span>terre in gioco</span></div>
            <div><b>{state.hand.length}</b><span>in mano</span></div>
          </div>

          <div className="pt-mana">
            <span className="lb">disponibile</span>
            <ManaLine state={state} />
            {state.pool.length > 0 && <em>{state.pool.length} in riserva</em>}
          </div>

          <div className="pt-cmd">
            <span className="nm">{state.commander.name}</span>
            {cmdOnBoard ? (
              <>
                <span className="tag">in campo dal turno {state.commanderTurn}</span>
                <button type="button" className="pt-do" onClick={() => act(returnCommander)}>
                  Rimanda
                </button>
              </>
            ) : (
              <>
                <span className="tag">
                  <ManaText text={state.commander.card?.m ?? ''} />
                  {state.commanderCasts > 0 && ` +${2 * state.commanderCasts} tassa`}
                </span>
                <button type="button" className="pt-do" disabled={!cmdCastable}
                  onClick={() => act(castCommander)}>Lancia</button>
              </>
            )}
          </div>

          <ul className="pt-hand">
            {state.hand.map((c) => (
              <HandRow key={c.uid} card={c} state={state} onOpen={onOpen}
                onPlay={() => act((s) => playLand(s, c.uid))}
                onCast={() => act((s) => castCard(s, c.uid))}
                selectable={false} selected={false} onToggle={() => {}} />
            ))}
            {!state.hand.length && <li className="pt-empty">mano vuota</li>}
          </ul>

          <MiniCurve curve={handCurve(state)} />

          {state.board.length > 0 && (
            <div className="pt-board">
              {state.board.map((p, i) => (
                <span key={`${p.card.uid}-${i}`}
                  className={`chip static${p.tapped ? ' tapped' : ''}${p.sick ? ' sick' : ''}`}>
                  {p.card.name}
                </span>
              ))}
            </div>
          )}

          <div className="ctarow">
            <button type="button" className="cta" onClick={() => act(nextTurn)}>
              Turno {state.turn + 1}
            </button>
            <button type="button" className="cta ghost" onClick={() => act((s) => draw(s, 1))}>
              Pesca
            </button>
            <button type="button" className="cta ghost" onClick={() => start(state.onThePlay)}>
              Rimescola
            </button>
          </div>

          <details className="scorehelp" open={openLog}
            onToggle={(e) => setOpenLog((e.target as HTMLDetailsElement).open)}>
            <summary>Cosa e successo finora</summary>
            <div className="scorehelp-body">
              <ul className="pt-log">
                {state.log.map((l, i) => (
                  <li key={i} className={l.text.startsWith('---') ? 'sep' : undefined}>{l.text}</li>
                ))}
              </ul>
            </div>
          </details>
        </>
      )}
    </div>
  );
}
