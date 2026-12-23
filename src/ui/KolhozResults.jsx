import React from "react";
import { kolhozResultView } from "../kolhozResults.js";
import { PlayerBall } from "./icons.jsx";

const signed = (n) => n > 0 ? "+" + n : n < 0 ? "−" + Math.abs(n) : "0";
const tone = (n) => n > 0 ? "positive" : n < 0 ? "negative" : "zero";

export function KolhozResults({ participants, settlement, rounds, nameById, playerColor }) {
  const result = kolhozResultView(participants, settlement, rounds);
  const Player = ({ id }) => <span className="kolhoz-name"><PlayerBall color={playerColor(id)} size={12} /> <span>{nameById(id)}</span></span>;
  const Amount = ({ value }) => <strong className={`kolhoz-amount kolhoz-${tone(value)}`}>{signed(value)}</strong>;
  const Obligations = ({ rows }) => rows.length ? (
    <ul className="kolhoz-list">
      {rows.map(({ from, to, amount }) => (
        <li key={from + ":" + to} className="kolhoz-result-row">
          <span className="kolhoz-pair"><Player id={from} /><span aria-hidden="true">→</span><span className="sr-only"> должен </span><Player id={to} /></span>
          <strong className="kolhoz-amount">{amount} <small>очк.</small></strong>
        </li>
      ))}
    </ul>
  ) : <p className="kolhoz-note">Никто никому не должен.</p>;

  return (
    <div className="kolhoz-results">
      <section className="kolhoz-section" aria-label="Итог по игрокам">
        <h3>Итог по игрокам</h3>
        <p className="kolhoz-note">Баланс в очках: плюс — причитается, минус — должен.</p>
        <ul className="kolhoz-list">
          {result.standings.map(({ id, place, points }) => (
            <li className="kolhoz-result-row" key={id}>
              <span className="kolhoz-rank"><span>{place}.</span><Player id={id} /></span><Amount value={points} />
            </li>
          ))}
        </ul>
      </section>
      <section className="kolhoz-section" aria-label="Кто кому должен">
        <h3>Кто кому должен</h3>
        <Obligations rows={result.obligations} />
      </section>
      <details className="kolhoz-section kolhoz-rounds">
        <summary>Детали по кругам{result.rounds.length ? ` · ${result.rounds.length}` : ""}</summary>
        {!result.rounds.length && <p className="kolhoz-note">В записи нет сохранённых данных по кругам.</p>}
        {result.rounds.map(({ number, obligations, scores }) => (
          <details className="kolhoz-round" key={number}>
            <summary>Круг {number}</summary>
            <p className="kolhoz-note">Игрок → соперник · забито / баланс за круг</p>
            <ul className="kolhoz-list">
              {scores.map(({ id, opponent, points, balance }) => (
                <li key={id} className="kolhoz-result-row">
                  <span className="kolhoz-pair"><Player id={id} />{opponent != null && <> <span aria-label="против">→</span> <Player id={opponent} /></>}</span>
                  <span className="kolhoz-round-amount"><span>{points}</span> <span aria-hidden="true">/</span> <Amount value={balance} /></span>
                </li>
              ))}
            </ul>
            <h4>Кто кому должен за круг</h4>
            <Obligations rows={obligations} />
          </details>
        ))}
      </details>
    </div>
  );
}
