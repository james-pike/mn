import { createClient } from "@libsql/client";
import { config } from "dotenv";
import { writeFileSync } from "fs";

config();

const url = process.env.TURSO_URL || process.env.VITE_TURSO_URL || "";

async function fetchAndWrite() {
  // No DB URL (e.g. a preview build without Turso env vars) — keep the committed
  // products.ts rather than crashing the build on an empty URL.
  if (!url) {
    console.log("No TURSO_URL set — skipping product refresh, keeping committed products.ts");
    return;
  }
  const db = createClient({
    url,
    authToken: process.env.TURSO_AUTH_TOKEN || process.env.VITE_TURSO_AUTH_TOKEN || undefined,
  });
  // Display overrides applied on top of the DB rows. The DB is the source of
  // truth for most fields, but these title/category tweaks live here so they
  // survive every regeneration — editing products.ts directly does NOT persist
  // (this script overwrites it on every build). Update the DB to retire one.
  const OVERRIDES: Record<string, Partial<{ name: string; category: string; sizes: string; img: string }>> = {
    // Coal Harbour Soft Shell Jackets: default the gallery to grey (women's) / navy (men's).
    "MN-19": { img: "/coalharbour-womens/grey.webp" },
    "MN-20": { img: "/coalharbour/black.webp" },
    "MN-41": { img: "/sku/102208-navy.png" }, // Carhartt Gilliam Jacket: default to navy
    "MN-5": { name: "Flexfit Trucker Ball Cap - Navy" },
    "MN-7": { name: "Men's Carhartt Winter Jacket - Navy" },
    "MN-9": { category: "Sweaters" },   // Pullover Hoodie: not a jacket
    "MN-10": { category: "Sweaters" },  // Full Zip Hoodie: not a jacket
    "MN-11": { name: "Men's FootJoy Speckle Print Polo", category: "Polos" },
    "MN-12": { name: "Women's FootJoy Speckle Print Polo", category: "Polos" },
    "MN-15": { category: "Polos" },   // Men's Under Armour Tech Polo
    "MN-16": { category: "Polos" },   // Women's Under Armour Tech Polo
    "MN-32": { category: "Polos", img: "/heater/heatherscooter-front.webp" }, // Heater: default gallery to red (heather scooter)
    "MN-33": { category: "Polos" },   // Men's Travis Mathew Heater Jersey Polo
    "MN-34": { category: "Polos", img: "/final-drive/greenbay.webp" }, // Final Drive: default gallery to green (green bay)
    "MN-35": { category: "Jackets" },  // Men's Travis Mathew Tour Ready Stripe 1/4 Zip (grouped with jackets; Sweaters category retired)
    "MN-13": { sizes: "25 oz" },        // Yeti Rambler: only the 25oz size
    "MN-14": { sizes: "35L" },          // Yeti Tundra Cooler: only the 35L size
    "MN-17": { name: "Insulated Two Compartment Cooler" },
    // Duck Bib: 3 fits — Regular S-5XL, Short (MS-4XLS), Tall (MT-4XLT).
    "MN-8": { sizes: "S - 5XL / MS - 4XLS / MT - 4XLT" },
    // FR Force Dearborn (100235): abbreviate "Long Sleeve" to "LS" so the long
    // title fits on one line in the catalog card.
    "MN-38": { name: "Carhartt FR Force Dearborn LS T-Shirt - Navy" },
    // Electrical kit pants: "Rugged Flex" in the name (mn2-only; the DB is shared with mn).
    "MN-36": { name: "Carhartt FR Rugged Flex Rigby Pants - Dark Khaki" },
  };

  try {
    const result = await db.execute(
      "SELECT * FROM products WHERE vendor = 'modernniagara' ORDER BY sort_order ASC"
    );

    const products = result.rows
      // Products flagged hidden in the admin are delisted from the storefront —
      // never emitted into the catalog bundle.
      .filter((row: any) => !row.hidden)
      // Staged rows (portals ∋ "staging", e.g. the Core365 gift lineup being
      // logo-placed in the sm SKU manager) are not live on any portal yet.
      .filter((row: any) => !String(row.portals || "").includes('"staging"'))
      .map((row: any) => ({
        sku: row.sku,
        name: row.name,
        category: row.category,
        sizes: row.sizes,
        badge: row.badge,
        colors: JSON.parse(row.colors || "[]"),
        price: row.price,
        img: row.img,
        imgs: JSON.parse(row.imgs || "[]"),
        material: row.material,
        details: row.details,
        pdf: row.pdf || undefined,
        // Login-group membership (e.g. ["electrical"]); drives the group views.
        portals: row.portals ? JSON.parse(row.portals) : undefined,
      })).map((p) => ({ ...p, ...OVERRIDES[p.sku] }));

    const output = `// AUTO-GENERATED — do not edit manually. Updated from database at build time.
import { t } from "../../i18n";
import type { Locale } from "../../i18n";

export const allProducts = ${JSON.stringify(products, null, 2)};

export type Product = typeof allProducts[0];

export const categories = ["All", ...Array.from(new Set(allProducts.map((p) => p.category)))];

export const badgeMap: Record<string, string> = { New: "badge.new", Popular: "badge.popular" };
export function badgeClass(badge: string) {
  return badge === "New" ? "product-card__badge product-card__badge--new" : "product-card__badge product-card__badge--popular";
}

export const colorNames: Record<string, Record<string, string>> = {
  "#00703c": { en: "Green", fr: "Vert" },
  "#1a1a18": { en: "Black", fr: "Noir" },
  "#ffffff": { en: "White", fr: "Blanc" },
  "#2c3e50": { en: "Navy", fr: "Marine" },
  "#6e6e6e": { en: "Grey", fr: "Gris" },
  "#a1a8b0": { en: "Grey", fr: "Gris" }, // towel grey (matches the SM blank swatch)
  "#ff6600": { en: "Safety Orange", fr: "Orange sécurité" },
  "#94a3b8": { en: "Silver", fr: "Argent" },
  "#4a4a4a": { en: "Charcoal", fr: "Charbon" },
  "#6b8bb0": { en: "Solace Blue", fr: "Bleu Solace" },
  "#517fa4": { en: "Copen Blue", fr: "Bleu Copen" }, // Travis Mathew Heater Polo (MN-32)
  "#c9c7c8": { en: "Heather Microchip", fr: "Microchip chiné" }, // Travis Mathew Heater Polo (MN-32)
  "#47536b": { en: "Indigo", fr: "Indigo" }, // Travis Mathew Heater Polo (MN-32)
  "#ca7988": { en: "Red", fr: "Rouge" }, // Travis Mathew Heater Polo (MN-32) — was "Heather Scooter"
  "#758073": { en: "Balsam Green", fr: "Vert Balsam" }, // Travis Mathew Heater Jersey Polo (MN-33)
  "#2a3a49": { en: "Total Eclipse", fr: "Éclipse totale" }, // Travis Mathew Heater Jersey Polo (MN-33)
  "#baa591": { en: "Roasted Cashew", fr: "Cajou torréfié" }, // Travis Mathew Heater Jersey Polo (MN-33)
  "#9caf88": { en: "Green Bay", fr: "Green Bay" }, // Travis Mathew Final Drive View Polo (MN-34)
  "#3b4657": { en: "Heather Navy", fr: "Marine chiné" }, // Travis Mathew Tour Ready 1/4 Zip (MN-35)
  "#7dd3fc": { en: "Light Blue", fr: "Bleu clair" },
  "#b8b8b8": { en: "Grey Heather", fr: "Gris chiné" },
  "#6b3fa0": { en: "Purple", fr: "Violet" },
  "#c0392b": { en: "Red", fr: "Rouge" },
  "#1e40af": { en: "Blue", fr: "Bleu" }, // UA polos royal -> shown as Blue (image files still "royal")
  "#8a5d3b": { en: "Carhartt Brown", fr: "Brun Carhartt" },
  "#00b5e2": { en: "Sky Blue", fr: "Bleu ciel" },
  "#0047ab": { en: "Cobalt", fr: "Cobalt" },
  "#0f52ba": { en: "Sapphire", fr: "Saphir" },
  "#1b2a41": { en: "Navy", fr: "Marine" },
  "#1e4d2b": { en: "Forest Green", fr: "Vert forêt" },
  "#1f6f6f": { en: "Teal", fr: "Sarcelle" },
  "#2b2b2b": { en: "Charcoal", fr: "Charbon" },
  "#2c5aa0": { en: "Royal Blue", fr: "Bleu royal" },
  "#333333": { en: "Charcoal", fr: "Charbon" },
  "#33425b": { en: "Slate Blue", fr: "Bleu ardoise" },
  "#383838": { en: "Charcoal", fr: "Charbon" },
  "#3a3a3a": { en: "Charcoal", fr: "Charbon" },
  "#3a5bbf": { en: "Royal Blue", fr: "Bleu royal" },
  "#3a8fb7": { en: "Blue", fr: "Bleu" },
  "#3758a9": { en: "Blue", fr: "Bleu" }, // Microfiber Waffle Towel (MN-29)
  "#3d4a63": { en: "Slate Blue", fr: "Bleu ardoise" },
  "#3f3f3f": { en: "Charcoal", fr: "Charbon" },
  "#4a2545": { en: "Plum", fr: "Prune" },
  "#4b5320": { en: "Olive", fr: "Olive" },
  "#4f6b45": { en: "Sage Green", fr: "Vert sauge" },
  "#585858": { en: "Grey", fr: "Gris" },
  "#5a2733": { en: "Maroon", fr: "Bordeaux" },
  "#5a5a5a": { en: "Grey", fr: "Gris" },
  "#5a6248": { en: "Olive", fr: "Olive" },
  "#5b6d7e": { en: "Slate", fr: "Ardoise" },
  "#5b7fa6": { en: "Steel Blue", fr: "Bleu acier" },
  "#5c1a2b": { en: "Maroon", fr: "Bordeaux" },
  "#5e2233": { en: "Maroon", fr: "Bordeaux" },
  "#6a6d70": { en: "Grey", fr: "Gris" },
  "#6b1f2a": { en: "Maroon", fr: "Bordeaux" },
  "#6b3f2a": { en: "Brown", fr: "Brun" },
  "#6b6a4a": { en: "Olive", fr: "Olive" },
  "#6b6f74": { en: "Grey", fr: "Gris" },
  "#6d2b3f": { en: "Maroon", fr: "Bordeaux" },
  "#6e7377": { en: "Grey", fr: "Gris" },
  "#6e8ca0": { en: "Steel Blue", fr: "Bleu acier" },
  "#7a3540": { en: "Maroon", fr: "Bordeaux" },
  "#7a7a7a": { en: "Grey", fr: "Gris" },
  "#7a8fa6": { en: "Steel Blue", fr: "Bleu acier" },
  "#7ba4d0": { en: "Light Blue", fr: "Bleu clair" },
  "#7c7a5e": { en: "Olive", fr: "Olive" },
  "#8a8a8a": { en: "Grey", fr: "Gris" },
  "#8c1d2c": { en: "Cardinal", fr: "Cardinal" },
  "#9b9b9b": { en: "Grey", fr: "Gris" },
  "#a0a0a0": { en: "Grey", fr: "Gris" },
  "#a6a6a6": { en: "Grey", fr: "Gris" },
  "#a8c4d8": { en: "Light Blue", fr: "Bleu clair" },
  "#a9682f": { en: "Brown", fr: "Brun" },
  "#b0b0b0": { en: "Grey", fr: "Gris" },
  "#b6e021": { en: "Safety Green", fr: "Vert sécurité" },
  "#b8ad97": { en: "Khaki", fr: "Kaki" },
  "#ab8f66": { en: "Khaki", fr: "Kaki" },
  "#b98b8b": { en: "Rose", fr: "Rose" },
  "#bf5700": { en: "Burnt Orange", fr: "Orange brûlé" },
  "#c2a878": { en: "Tan", fr: "Beige" },
  "#c2c2c2": { en: "Light Grey", fr: "Gris clair" },
  "#c3a984": { en: "Tan", fr: "Beige" },
  "#c65b52": { en: "Coral", fr: "Corail" },
  "#c9b79c": { en: "Tan", fr: "Beige" },
  "#c9ccc9": { en: "Light Grey", fr: "Gris clair" },
  "#e3c9c9": { en: "Pink", fr: "Rose" },
  "#e8863b": { en: "Orange", fr: "Orange" },
  "#f2efe6": { en: "Natural", fr: "Naturel" },
  "#ff6a13": { en: "Orange", fr: "Orange" },
  "#edecf1": { en: "White Glow", fr: "Blanc éclat" }, // Puma Golf (gift)
  "#1b1c1f": { en: "Puma Black", fr: "Noir Puma" }, // Puma Golf (gift)
  "#7c1c28": { en: "Dark Crimson", fr: "Cramoisi foncé" }, // Puma Golf (gift)
  "#134034": { en: "Dark Myrtle", fr: "Myrte foncé" }, // Puma Golf (gift)
  "#222838": { en: "Deep Navy", fr: "Marine profond" }, // Puma Golf (gift)
  "#1b3e97": { en: "Festive Royal", fr: "Bleu royal festif" }, // Puma Golf (gift)
  "#68686a": { en: "Slate Sky", fr: "Ciel ardoise" }, // Puma Golf (gift)
  "#a70e27": { en: "Strong Red", fr: "Rouge vif" }, // Puma Golf (gift)
  "#ede9e6": { en: "Warm White Heather", fr: "Blanc chaud chiné" }, // Puma Golf (gift)
  "#292627": { en: "Puma Black Heather", fr: "Noir Puma chiné" }, // Puma Golf (gift)
  "#2b313f": { en: "Deep Navy Heather", fr: "Marine profond chiné" }, // Puma Golf (gift)
  "#6e6d6e": { en: "Slate Sky Heather", fr: "Ciel ardoise chiné" }, // Puma Golf (gift)
  "#fa762a": { en: "Rickie Orange", fr: "Orange Rickie" }, // Puma Golf (gift)
  "#1a1a1e": { en: "Puma Black / Slate Sky", fr: "Noir Puma / Ciel ardoise" }, // Puma Golf (gift)
  "#791323": { en: "Dark Crimson / Slate Sky", fr: "Cramoisi foncé / Ciel ardoise" }, // Puma Golf (gift)
  "#103f33": { en: "Dark Myrtle / Slate Sky", fr: "Myrte foncé / Ciel ardoise" }, // Puma Golf (gift)
  "#242a39": { en: "Deep Navy / White Glow", fr: "Marine profond / Blanc éclat" }, // Puma Golf (gift)
  "#666668": { en: "Slate Sky / Ash Grey", fr: "Ciel ardoise / Gris cendré" }, // Puma Golf (gift)
  "#f5f5f7": { en: "Alumina", fr: "Alumine" }, // Adidas (gift)
  "#10484a": { en: "Aurora Ivy", fr: "Lierre aurore" }, // Adidas (gift)
  "#272629": { en: "Black", fr: "Noir" }, // Adidas (gift)
  "#7c7a7c": { en: "Black Heather", fr: "Noir chiné" }, // Adidas (gift)
  "#515153": { en: "Black Melange", fr: "Noir chiné" }, // Adidas (gift)
  "#313134": { en: "Black / Black", fr: "Noir / Noir" }, // Adidas (gift)
  "#212123": { en: "Black / Grey Two", fr: "Noir / Gris deux" }, // Adidas (gift)
  "#2b2a2f": { en: "Black / White", fr: "Noir / Blanc" }, // Adidas (gift)
  "#424347": { en: "Black / White / Grey Three", fr: "Noir / Blanc / Gris trois" }, // Adidas (gift)
  "#b1bed2": { en: "Blue Dawn Melange", fr: "Blue Dawn chiné" }, // Adidas (gift)
  "#e24847": { en: "Bright Red", fr: "Rouge vif" }, // Adidas (gift)
  "#3d60be": { en: "Bright Royal", fr: "Bleu royal vif" }, // Adidas (gift)
  "#bfdac9": { en: "Clear Mint", fr: "Menthe clair" }, // Adidas (gift)
  "#a2c1df": { en: "Clear Sky", fr: "Ciel clair" }, // Adidas (gift)
  "#144f42": { en: "Collegiate Green", fr: "Vert collégial" }, // Adidas (gift)
  "#222942": { en: "Collegiate Navy", fr: "Marine collégial" }, // Adidas (gift)
  "#676e81": { en: "Collegiate Navy Heather / Carbon", fr: "Marine collégial chiné / Carbone" }, // Adidas (gift)
  "#797e91": { en: "Collegiate Navy Melange", fr: "Marine collégial chiné" }, // Adidas (gift)
  "#23314c": { en: "Collegiate Navy / White", fr: "Marine collégial / Blanc" }, // Adidas (gift)
  "#d01b25": { en: "Collegiate Red", fr: "Rouge collégial" }, // Adidas (gift)
  "#df2a36": { en: "Collegiate Red / Black", fr: "Rouge collégial / Noir" }, // Adidas (gift)
  "#074297": { en: "Collegiate Royal", fr: "Bleu royal collégial" }, // Adidas (gift)
  "#738ec5": { en: "Collegiate Royal Melange", fr: "Bleu royal collégial chiné" }, // Adidas (gift)
  "#0f479a": { en: "Collegiate Royal / Grey Three", fr: "Bleu royal collégial / Gris trois" }, // Adidas (gift)
  "#ececec": { en: "Core White", fr: "Blanc essentiel" }, // Adidas (gift)
  "#00965f": { en: "Court Green", fr: "Vert court" }, // Adidas (gift)
  "#343b55": { en: "Crew Navy", fr: "Marine équipage" }, // Adidas (gift)
  "#c5d5e4": { en: "Crystal Sky", fr: "Ciel cristal" }, // Adidas (gift)
  "#282d4a": { en: "Dark Blue", fr: "Bleu foncé" }, // Adidas (gift)
  "#659dd3": { en: "Focus Blue Melange", fr: "Bleu focus chiné" }, // Adidas (gift)
  "#cde3f5": { en: "Glow Blue / White / Navy", fr: "Bleu éclat / Blanc / Marine" }, // Adidas (gift)
  "#69686d": { en: "Grey Five", fr: "Gris cinq" }, // Adidas (gift)
  "#6a686d": { en: "Grey Five / Black", fr: "Gris cinq / Noir" }, // Adidas (gift)
  "#cac9c8": { en: "Grey One Heather", fr: "Gris un chiné" }, // Adidas (gift)
  "#878589": { en: "Grey Three", fr: "Gris trois" }, // Adidas (gift)
  "#a3a4a6": { en: "Grey Three Melange", fr: "Gris trois chiné" }, // Adidas (gift)
  "#b1aeb0": { en: "Grey Three / White", fr: "Gris trois / Blanc" }, // Adidas (gift)
  "#b9babe": { en: "Grey Three / White / Navy", fr: "Gris trois / Blanc / Marine" }, // Adidas (gift)
  "#c9c8cd": { en: "Grey Two Melange", fr: "Gris deux chiné" }, // Adidas (gift)
  "#d2d9e1": { en: "Halo Blue", fr: "Bleu halo" }, // Adidas (gift)
  "#5a94ac": { en: "Hazy Blue", fr: "Bleu brume" }, // Adidas (gift)
  "#5c2538": { en: "Maroon", fr: "Bordeaux" }, // Adidas (gift)
  "#272b41": { en: "Navy", fr: "Marine" }, // Adidas (gift)
  "#374463": { en: "Navy Blue / White / Grey Three", fr: "Bleu marine / Blanc / Gris trois" }, // Adidas (gift)
  "#b40728": { en: "Power Red", fr: "Rouge puissance" }, // Adidas (gift)
  "#475067": { en: "Preloved Ink", fr: "Encre vécue" }, // Adidas (gift)
  "#a0978b": { en: "Putty Beige", fr: "Beige mastic" }, // Adidas (gift)
  "#dc2f32": { en: "Real Coral", fr: "Corail vrai" }, // Adidas (gift)
  "#a0998d": { en: "Silver Pebble", fr: "Galet argenté" }, // Adidas (gift)
  "#242527": { en: "Solid Black", fr: "Noir uni" }, // Adidas (gift)
  "#8fbbdb": { en: "Team Light Blue", fr: "Bleu clair équipe" }, // Adidas (gift)
  "#202946": { en: "Team Navy Blue", fr: "Bleu marine équipe" }, // Adidas (gift)
  "#22314d": { en: "Team Navy Blue / Grey Two", fr: "Bleu marine équipe / Gris deux" }, // Adidas (gift)
  "#1d2f6d": { en: "Team Royal Blue", fr: "Bleu royal équipe" }, // Adidas (gift)
  "#0d59af": { en: "Team Royal / Grey Two", fr: "Bleu royal équipe / Gris deux" }, // Adidas (gift)
  "#efeef1": { en: "White", fr: "Blanc" }, // Adidas (gift)
  "#f1f2f6": { en: "White / Black", fr: "Blanc / Noir" }, // Adidas (gift)
  "#1f2a48": { en: "Navy", fr: "Marine" }, // Trimark work shirts (gift)
  "#5e5c60": { en: "Grey Storm", fr: "Gris orage" }, // Trimark work shirts (gift)
  "#446093": { en: "Blue", fr: "Bleu" }, // Trimark work shirts (gift)
  "#b5d5f0": { en: "Frost Blue", fr: "Bleu givré" }, // Trimark work shirts (gift)
  "#baa48c": { en: "Desert Khaki", fr: "Kaki désert" }, // Trimark work shirts (gift)
  "#672e45": { en: "Maroon", fr: "Bordeaux" }, // Trimark work shirts (gift)
  "#382246": { en: "Dark Plum", fr: "Prune foncé" }, // Trimark work shirts (gift)
  "#bc2c3a": { en: "Team Red", fr: "Rouge équipe" }, // Trimark work shirts (gift)
  "#22304a": { en: "Classic Navy", fr: "Marine classique" }, // Core365 work shirts (gift)
  "#53565a": { en: "Carbon", fr: "Carbone" }, // Core365 work shirts (gift)
  "#9fa1a4": { en: "Sport Grey", fr: "Gris sport" }, // Gildan tees (gift)
  "#1c57a5": { en: "Royal", fr: "Bleu royal" }, // Gildan tees (gift)
  "#333f48": { en: "Anthracite", fr: "Anthracite" }, // gift lineup 2026-11-25
  "#707372": { en: "Cool Grey", fr: "Gris froid" }, // gift lineup 2026-11-25
  "#003594": { en: "Game Royal", fr: "Bleu royal match" }, // gift lineup 2026-11-25
  "#ba0c2f": { en: "University Red", fr: "Rouge universitaire" }, // gift lineup 2026-11-25
  "#7ba4db": { en: "Valor Blue", fr: "Bleu valeur" }, // gift lineup 2026-11-25
  "#9ea2a2": { en: "Dark Grey Heather", fr: "Gris foncé chiné" }, // gift lineup 2026-11-25
  "#051c2c": { en: "Midnight Navy", fr: "Marine minuit" }, // gift lineup 2026-11-25
  "#b5b9c4": { en: "Raven Crosshatch", fr: "Corbeau hachuré" }, // gift lineup 2026-11-25
  "#545859": { en: "Charcoal Heather", fr: "Charbon chiné" }, // gift lineup 2026-11-25
  "#2b5135": { en: "Gorge Green", fr: "Vert gorge" }, // gift lineup 2026-11-25
  "#1a191e": { en: "Black Tonal", fr: "Noir ton sur ton" }, // gift lineup 2026-11-25
  "#004976": { en: "Shady Blue", fr: "Bleu ombragé" }, // gift lineup 2026-11-25
  "#5f6062": { en: "Carbon Heather", fr: "Carbone chiné" }, // Carhartt (gift)
  "#5b5444": { en: "Tarmac", fr: "Asphalte" }, // Carhartt (gift)
  "#63666a": { en: "Smoked Pearl Grey", fr: "Gris perle fumé" }, // gift lineup 2026-11-25
  "#9d7951": { en: "Delta", fr: "Delta" }, // gift lineup 2026-11-25
};
export function colorName(hex: string, locale: Locale): string {
  return colorNames[hex]?.[locale] || hex;
}

export function categoryLabel(cat: string, locale: Locale): string {
  if (cat === "All") return t("apparel.all", locale);
  const key = \`cat.\${cat}\` as any;
  return t(key, locale);
}

export function expandSizes(sizes: string): string[] {
  if (sizes === "One Size") return ["One Size"];
  const order = ["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL", "6XL"];
  const match = sizes.match(/^(\\w+)\\s*-\\s*(\\w+)$/);
  if (!match) return [sizes];
  const start = order.indexOf(match[1]);
  const end = order.indexOf(match[2]);
  if (start === -1 || end === -1) return [sizes];
  return order.slice(start, end + 1);
}
`;

    writeFileSync("src/routes/apparel/products.ts", output);
    console.log(`Wrote ${products.length} products from database`);
  } catch (e: any) {
    console.error("Failed to fetch from database, keeping existing products.ts:", e.message);
    // Don't fail the build — keep the existing hardcoded file
  }
}

fetchAndWrite();
