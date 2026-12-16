// Wallet names a transaction's category only through its icon, e.g.
// https://www.gstatic.com/pay/images/category_icons/food_drink_new_small_lt.png
const ICON = /\/category_icons\/([a-z0-9_]+?)(?:_new)?(?:_small|_large)?(?:_lt|_dk)?\.(?:png|svg|webp)(?:$|[?#])/;

// Categories seen so far. Others get a label derived from the icon name.
const LABELS = {
  food_drink: "Food & drink",
  health: "Health",
  shopping: "Shopping",
  travel: "Travel",
};

export function categoryFromIcon(src) {
  const match = ICON.exec(src ?? "");
  if (!match) return null;

  const id = match[1];
  return { id, label: LABELS[id] ?? humanize(id) };
}

function humanize(id) {
  const words = id.replaceAll("_", " ");
  return words[0].toUpperCase() + words.slice(1);
}
