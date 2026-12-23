import { kolhozExportBalance, matchShownScores } from "./kolhozResults.js";

export async function renderResultCard(match, nameById, label) {
  await document.fonts?.ready;
  const ids = (match.participants || []).slice(0, 20);
  const isKolhoz = match.mode === "kolhoz" && !match.solo;
  const balances = kolhozExportBalance(match);
  const shownScores = matchShownScores(match);
  const canvas = document.createElement("canvas");
  canvas.width = 1080; canvas.height = Math.max(1200, 620 + ids.length * 150);
  const c = canvas.getContext("2d");
  if (!c) throw new Error("Не удалось создать карточку");
  const g = c.createLinearGradient(0, 0, 1080, canvas.height); g.addColorStop(0, "#19382d"); g.addColorStop(1, "#09120f");
  c.fillStyle = g; c.fillRect(0, 0, canvas.width, canvas.height);
  c.strokeStyle = "#b69a62"; c.lineWidth = 2; c.strokeRect(48, 48, 984, canvas.height - 96);
  c.fillStyle = "#cbb887"; c.font = '600 28px Inter, sans-serif'; c.fillText("ТВОЙ БИЛЬЯРД", 100, 135);
  c.fillStyle = "#f4f0e7"; c.font = '600 68px Fraunces, serif'; c.fillText(match.solo ? "Тренировка" : "Хорошая партия.", 100, 245);
  c.fillStyle = "#a7b9ae"; c.font = '28px Inter, sans-serif'; c.fillText(String(label).slice(0, 48), 100, 315);
  if (isKolhoz) {
    c.fillStyle = "#cbb887"; c.font = '600 23px Inter, sans-serif'; c.textAlign = "right";
    c.fillText("Набрано очков", balances ? 735 : 955, 360);
    if (balances) c.fillText("Итоговый баланс", 955, 360);
    c.textAlign = "left";
  }
  ids.forEach((id, i) => {
    const y = 430 + i * 150; const winner = match.winnerId === id;
    c.fillStyle = winner ? "#213e30" : "#13271e"; c.fillRect(90, y - 60, 900, 125);
    c.fillStyle = winner ? "#e1c78d" : "#f4f0e7"; c.font = '600 36px Inter, sans-serif';
    const name = String(nameById(id));
    const width = balances ? 20 : 25;
    const chunks = name.length > width ? [name.slice(0, width), name.slice(width, 40)] : [name];
    chunks.forEach((line, j) => c.fillText(line, 120, y - (chunks.length > 1 ? 15 : 0) + j * 40));
    c.font = balances ? '700 41px "Space Mono", monospace' : '700 64px "Space Mono", monospace';
    c.textAlign = "right";
    c.fillText(String(shownScores[id] || 0), balances ? 735 : 955, y + 10);
    if (balances) {
      const n = balances[id] || 0;
      c.fillStyle = n > 0 ? "#a7e7b5" : n < 0 ? "#ffc4b9" : "#f4f0e7";
      c.fillText(n > 0 ? "+" + n : String(n), 955, y + 10);
    }
    c.textAlign = "left";
  });
  c.fillStyle = "#cbb887"; c.font = '28px Inter, sans-serif';
  c.fillText(match.winnerId ? `Победитель: ${String(nameById(match.winnerId)).slice(0, 38)}` : "Результат сохранён", 100, canvas.height - 190);
  c.fillStyle = "#81978b"; c.font = '24px Inter, sans-serif';
  c.fillText(new Date(match.date || Date.now()).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" }), 100, canvas.height - 125);
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error("Не удалось создать PNG")), "image/png"));
}
