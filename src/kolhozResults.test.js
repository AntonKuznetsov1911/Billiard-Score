import { describe, it, expect } from "vitest";
import { kolhozSettlement } from "./gameLogic.js";
import { kolhozResultView, pairObligations } from "./kolhozResults.js";

const ids = ["s", "a", "v"];
const round = (s,a,v,order=ids) => ({ order, scores: { s,a,v } });
const rounds = [round(29,28,26), round(29,29,26), round(30,29,26)];
describe("Kolhoz result display", () => {
  it("ranks the example and lists each bilateral obligation once, without netting debts", () => {
    const view = kolhozResultView(ids, kolhozSettlement(ids, rounds), rounds);
    expect(view.standings).toEqual([
      { id:"a", points:8, place:1 }, { id:"s", points:2, place:2 }, { id:"v", points:-10, place:3 },
    ]);
    expect(view.obligations).toEqual([
      {from:"s",to:"a",amount:86}, {from:"v",to:"s",amount:88}, {from:"a",to:"v",amount:78},
    ]);
    expect(view.standings.reduce((sum, p) => sum + p.points, 0)).toBe(0);
    expect(view.rounds.map(r => r.number)).toEqual([1,2,3]);
    expect(view.rounds[0].scores).toEqual([
      { id:"s", opponent:"v", points:29, balance:1 },
      { id:"a", opponent:"s", points:28, balance:2 },
      { id:"v", opponent:"a", points:26, balance:-3 },
    ]);
    expect(view.rounds.every(r => r.scores.reduce((n, p) => n+p.balance,0)===0)).toBe(true);
  });
  it("keeps ties and no debt/no history distinct from a recorded zero round", () => {
    const view = kolhozResultView(ids, kolhozSettlement(ids, []));
    expect(view.standings.map(({place,points}) => [place,points])).toEqual([[1,0],[1,0],[1,0]]);
    expect(view.obligations).toEqual([]);
    expect(view.rounds).toEqual([]);
    const recorded = kolhozResultView(ids, null, [round(0,0,0)]);
    expect(recorded.rounds).toHaveLength(1);
    expect(recorded.rounds[0].obligations).toEqual([]);
  });
  it("uses each round’s order and preserves cancellation when positions change", () => {
    const values = [round(0,5,0),round(5,0,0,["a","s","v"])];
    const view = kolhozResultView(ids, kolhozSettlement(ids,values), values);
    expect(view.obligations).toEqual([]);
    expect(view.rounds.map(r=>r.obligations)).toEqual([[{from:"s",to:"a",amount:5}],[{from:"a",to:"s",amount:5}]]);
    expect(pairObligations(ids, { a: { s: 2 } })).toEqual([{ from:"s", to:"a",amount:2 }]);
  });
});
