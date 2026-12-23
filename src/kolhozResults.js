import { kolhozGross, kolhozNet, kolhozSettlement, kolhozVictim } from "./gameLogic.js";

// Presentation only: a positive matrix entry means the column player owes the row player.
export function pairObligations(participants, settlement) {
  return participants.flatMap((first, i) => participants.slice(i + 1).flatMap((second) => {
    const value = settlement?.[first]?.[second] ?? -(settlement?.[second]?.[first] ?? 0);
    if (!Number.isFinite(value) || value === 0) return [];
    return [{ from: value > 0 ? second : first, to: value > 0 ? first : second, amount: Math.abs(value) }];
  }));
}

export function kolhozResultView(participants, settlement, history) {
  const finalSettlement = settlement ?? (Array.isArray(history) ? kolhozSettlement(participants, history) : null);
  const net = kolhozNet(finalSettlement);
  const standings = participants.map(id => ({ id, points: net[id] || 0 })).sort((a, b) => b.points - a.points);
  standings.forEach((player, index) => {
    player.place = index && player.points === standings[index - 1].points ? standings[index - 1].place : index + 1;
  });
  const rounds = Array.isArray(history) ? history.map((round, index) => {
    const matrix = kolhozSettlement(participants, [round]);
    const balances = kolhozNet(matrix);
    return {
      number: index + 1,
      obligations: pairObligations(participants, matrix),
      scores: round.order.map(id => ({
        id, opponent: kolhozVictim(round.order, id), points: round.scores?.[id] || 0, balance: balances[id] || 0,
      })),
    };
  }) : [];
  return { standings, obligations: pairObligations(participants, finalSettlement), rounds };
}


export function kolhozExportBalance(match) {
  if (match.mode !== "kolhoz" || match.solo) return null;
  if (match.settlement) return kolhozNet(match.settlement);
  if (Array.isArray(match.kolhozRounds)) return kolhozNet(kolhozSettlement(match.participants, match.kolhozRounds));
  return match.kolhozNet || null;
}


export function matchShownScores(match) {
  return match?.mode === "kolhoz" && Array.isArray(match.kolhozRounds)
    ? kolhozGross(match.participants, match.kolhozRounds)
    : match?.scores ?? {};
}
