// Split totalCents across integer weights so the parts sum to totalCents.
// Allocate floor shares first, then distribute remaining cents one-by-one to the
// largest fractional remainders (ties broken by earlier index).
export function splitInvoice(totalCents, weights) {
  if (totalCents < 0) throw new RangeError("Invoice total cannot be negative");

  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0) {
    if (totalCents === 0) return weights.map(() => 0);
    throw new RangeError("A positive invoice total requires a positive weight sum");
  }

  const shares = [];
  let remaining = totalCents;
  const remainders = weights.map((weight, index) => {
    const numerator = totalCents * weight;
    const share = Math.floor(numerator / sum);
    shares.push(share);
    remaining -= share;
    return { index, remainder: numerator - share * sum };
  });

  remainders.sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (let i = 0; i < remaining; i++) shares[remainders[i].index]++;
  return shares;
}
