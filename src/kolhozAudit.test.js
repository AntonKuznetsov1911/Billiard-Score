import { expect,test } from "vitest";
import { addGameEvent, undoGameEvent, startKolhozRound, kolhozSuggestOrder, setKolhozOrder, kolhozVictim, kolhozAllRounds, gameStandings, kolhozSettlement, kolhozGross, editCompletedMatch } from "./gameLogic.js";
import { pairObligations } from "./kolhozResults.js";

const game = (ids) => ({ participants:ids, scores:Object.fromEntries(ids.map(id=>[id,0])), events:[], undone:[], mode:"kolhoz", kolhoz:{order:ids,rounds:[]} });
let serial=0;
const add = (g,pid,d) => addGameEvent(g, {id:String(++serial),ts:serial,pid,d});
const apply = (g,amounts) => Object.entries(amounts).reduce((cur,[id,n])=>add(cur,id,n),g);
const close = g => startKolhozRound(g,kolhozSuggestOrder(g.kolhoz.order));
test("hand-calculated three alternating rounds, undo, zero/current and edit",()=>{
 const ids=["a","s","v"];
 let g=apply(game(ids),{a:5,s:3,v:2});
 expect(g.kolhoz.order.map(id=>kolhozVictim(g.kolhoz.order,id))).toEqual(["v","a","s"]);
 expect(gameStandings(g)).toEqual({a:2,s:1,v:-3});
 g=close(g);
 expect(kolhozAllRounds(g)).toHaveLength(1);
 expect(gameStandings(undoGameEvent(g))).toEqual({a:2,s:1,v:-3});
 g=apply(g,{a:1,s:6,v:4});
 g=add(g,"s",-5);
 expect(g.scores.s).toBe(1);
 g=undoGameEvent(g);
 expect(g.scores.s).toBe(6);
 expect(add(g,"s",-15).scores.s).toBe(0);
 expect(gameStandings(g)).toEqual({a:-1,s:6,v:-5});
 g=close(g);
 g=apply(g,{a:7,s:1,v:3});
 const rounds=kolhozAllRounds(g);
 expect(rounds).toHaveLength(3);
 expect(kolhozGross(ids,rounds)).toEqual({a:13,s:10,v:9});
 expect(gameStandings(g)).toEqual({a:5,s:4,v:-9});
 expect(pairObligations(ids,kolhozSettlement(ids,rounds))).toEqual([
  {from:"a",to:"s",amount:3},{from:"v",to:"a",amount:8},{from:"v",to:"s",amount:1},
 ]);
 const edited=editCompletedMatch({mode:"kolhoz",participants:ids,kolhozRounds:rounds,winnerId:"a"},null,rounds.map((r,i)=>i===2?{...r,scores:{...r.scores,a:2}}:r));
 expect(edited.kolhozNet).toEqual({a:0,s:4,v:-4});
 expect(edited.winnerId).toBe("s");
});
test("five players, position change and tied four-player zero sum",()=>{
 const ids=["a","b","c","d","e"];
 let g=setKolhozOrder(game(ids),["a","b","c","e","d"]);
 g=apply(g,{a:15,b:8,c:5,e:4,d:2});
 expect(gameStandings(g)).toEqual({a:7,b:3,c:1,d:-13,e:2});
 expect(Object.values(gameStandings(g)).reduce((a,b)=>a+b,0)).toBe(0);
 expect(kolhozAllRounds(close(g))).toHaveLength(1);
 expect(kolhozAllRounds(game(ids))).toHaveLength(0);
 expect(gameStandings(apply(game(ids.slice(0,4)),{a:1,b:1,c:1,d:1}))).toEqual({a:0,b:0,c:0,d:0});
});

test("share/card identify the balance separately from potted points", async()=>{
 const {kolhozExportBalance,matchShownScores}=await import("./kolhozResults.js");
 const participants=["a","s","v"];
 const match={mode:"kolhoz",participants,scores:{a:86,s:88,v:78},
  kolhozRounds:[{order:["s","a","v"],scores:{a:86,s:88,v:78}}]};
 expect(kolhozExportBalance(match)).toEqual({a:8,s:2,v:-10});
 expect(kolhozExportBalance({...match,kolhozRounds:undefined})).toBeNull();
 expect(kolhozExportBalance({...match,mode:"free"})).toBeNull();
 const two={...match,scores:{a:999},kolhozRounds:[{order:participants,scores:{a:600}},{order:participants,scores:{a:600}}]};
 expect(matchShownScores(two)).toEqual({a:1200,s:0,v:0});
});
