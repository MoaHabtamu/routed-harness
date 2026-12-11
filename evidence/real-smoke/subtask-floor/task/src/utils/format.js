// Format integer cents as USD string: 0 -> "$0.00", 105 -> "$1.05", -1250 -> "-$12.50", 123456 -> "$1,234.56"
export function formatCents(cents) {
  const negative = cents < 0;
  const abs = Math.abs(Math.trunc(cents));
  const dollars = Math.floor(abs / 100);
  const remainder = abs % 100;
  const grouped = String(dollars).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fraction = String(remainder).padStart(2, "0");
  return `${negative ? "-" : ""}$${grouped}.${fraction}`;
}
