// The keypad's sums, with no imports so backend/tests/test_offline.py can run it.
// "1200+80×2" in paise: × and ÷ first, then + and −. A half-typed sum counts what's there.
export function sumPaise(expr: string) {
  let total = 0;
  for (const part of expr.replace(/−/g, "+−").split("+")) {
    if (!part || part === "−") continue;
    const neg = part[0] === "−", bits = (neg ? part.slice(1) : part).split(/([×÷])/);
    let v = parseFloat(bits[0]) || 0;
    for (let i = 1; i < bits.length; i += 2) {
      const n = parseFloat(bits[i + 1]);
      if (n) v = bits[i] === "×" ? v * n : v / n;
    }
    total += neg ? -v : v;
  }
  return Math.max(0, Math.min(9999999999, Math.round(total * 100))); // the most the server's own field took before
}

export const isSum = (expr: string) => /[÷×−+]/.test(expr);

// What's on the display after one key. Keys that make no sense there change nothing.
export function pressKey(expr: string, k: string) {
  if (k === "del") return expr.slice(0, -1);
  if (isSum(k)) return !expr ? expr : (isSum(expr.slice(-1)) ? expr.slice(0, -1) : expr) + k;
  const num = expr.split(/[÷×−+]/).pop()!;
  if (k === ".") return num.includes(".") ? expr : expr + (num ? "." : "0.");
  if (/\.\d\d$/.test(num) || (!num.includes(".") && num.length + k.length > 8)) return expr;
  if (/^0*$/.test(num)) return expr.slice(0, expr.length - num.length) + (/^0+$/.test(k) ? "0" : k); // no 007
  return (expr + k).replace(/(\.\d\d)\d+$/, "$1");
}

// What an expense was for, guessed from its name. The server only keeps it for trips.
export function guessCat(text: string) {
  const words: [RegExp, "food" | "travel" | "stay" | "activities" | "shopping"][] = [
    [/\b(dinner|lunch|breakfast|brunch|food|cafe|chai|tea|coffee|pizza|snacks?|drinks?|beer|restaurant|thali|biryani|dosa|swiggy|zomato)\b/i, "food"],
    [/\b(trains?|cabs?|taxi|autos?|rickshaw|bus|metro|flights?|fuel|petrol|diesel|toll|parking|uber|ola|travel)\b/i, "travel"],
    [/\b(hotel|room|stay|hostel|airbnb|resort|homestay|rent)\b/i, "stay"],
    [/\b(tickets?|movie|fort|museum|show|concert|trek|safari|entry|tour|guide)\b/i, "activities"],
    [/\b(shopping|clothes|gifts?|souvenirs?|groceries|market|mall)\b/i, "shopping"],
  ];
  return words.find(([re]) => re.test(text))?.[1] ?? "other";
}
