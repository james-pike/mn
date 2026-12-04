import { component$, useSignal, useComputed$, useContext, $, useTask$, useVisibleTask$, useOnDocument, Slot, type QRL } from "@builder.io/qwik";
import { useLocation, useNavigate } from "@builder.io/qwik-city";
import { LocaleContext, t } from "../../i18n";
import { allProducts, categoryLabel, colorName } from "../../routes/apparel/products";
import { CLOTHING_CATEGORIES, CATEGORY_ICONS } from "../../lib/categories";
import type { Product } from "../../routes/apparel/products";
import { sizeGroups, sortColorsWhiteLast } from "../../routes/apparel/utils";
import { stickyTop, LoginTypeContext } from "../../routes/layout";
import { GiftBalanceCheck } from "../gift-balance/gift-balance";
import { SecondaryBarContext } from "../../context/secondary-bar";
import { getLogoConfig } from "../../data/logo-placements";

// Category list + glyphs live in a shared leaf module so the shell's menu drawer
// uses the exact same source (see src/lib/categories.ts). Re-exported here for
// any consumer that still imports them from the catalog.

// Card titles are fitted once per (product, card width, price gap, layout) and
// the result is remembered for the session, so re-showing a card — e.g. switching
// categories in the sidebar — applies the exact final size immediately instead
// of re-measuring (which could make titles visibly re-settle).
type TitleFit = { fs: string; ls: string; ws: string; ov: string; long: boolean; wide: boolean; lines: string | null };
const TITLE_FIT_CACHE = new Map<string, TitleFit>();

export { CLOTHING_CATEGORIES, CATEGORY_ICONS };

// FIT (gender) sidebar facet — shown on the desktop sidebar for the base template.
const SHOW_FIT_FACET = true;

// Card colour preview: resolve a colour to the gallery image that depicts it,
// using the same name→filename rule the PDP applies (see product-detail's
// imgNorm), so multi-image-per-colour SKUs — e.g. the FootJoy / Travis Mathew
// polos that carry front + side + back per colour — pick the right photo rather
// than a positional imgs[i] guess. Falls back to the primary image.
const CARD_IMG_NAME_ALIAS: Record<string, string> = {
  "#ca7988": "heatherscooter",
  "#1e40af": "royal",
};
const cardImgNorm = (color: string) =>
  (CARD_IMG_NAME_ALIAS[color.toLowerCase()] ?? colorName(color, "en"))
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
// True when image `src` depicts the colour with normalised name `norm`. Plain
// substring match, except an image that belongs to a LONGER sibling colour whose
// name contains this one ("Black" vs "Black Heather") is not claimed by the
// shorter name.
export function imgMatchesColor(src: string, norm: string, allNorms: string[]): boolean {
  const n = src.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!n.includes(norm)) return false;
  return !allNorms.some((o) => o.length > norm.length && o.includes(norm) && n.includes(o));
}
export function imageForColor(item: Product, color: string): string {
  const imgs = (item.imgs && item.imgs.length ? item.imgs : [item.img]) as string[];
  const norm = cardImgNorm(color);
  if (norm) {
    const allNorms = item.colors.map(cardImgNorm);
    const hit = imgs.find((src) => imgMatchesColor(src, norm, allNorms));
    if (hit) return hit;
  }
  return item.img;
}

// Canonical swatch DISPLAY order, independent of which colour is the default
// image: neutrals first (black, navy, greys), then blues, greens, warm/unique
// colours, and white always last. Keeps the swatch row consistent even when a
// product defaults to a less-common colour (e.g. Roasted Cashew) — the default
// only drives the card image, never the swatch order.
const SWATCH_PRIORITY = [
  "black",
  "navy",
  "charcoal", "graphite", "storm", "microchip", "grey", "gray", "silver",
  "indigo", "eclipse", "copen", "royal", "cobalt", "sapphire", "teal", "sky", "blue",
  "forest", "balsam", "olive", "sage", "green",
  "khaki", "sand", "tan", "brown", "cashew", "camel",
  "cardinal", "scooter", "red", "orange", "pink", "mauve", "purple", "yellow", "gold",
];
function swatchRank(color: string): number {
  const name = (color.startsWith("#") ? colorName(color, "en") : color).toLowerCase();
  if (name.includes("white")) return 9999;
  for (let i = 0; i < SWATCH_PRIORITY.length; i++) {
    if (name.includes(SWATCH_PRIORITY[i])) return i;
  }
  return SWATCH_PRIORITY.length; // unknown colours: after the knowns, before white
}
export function swatchOrder(colors: readonly string[]): string[] {
  return [...colors]
    .map((c, i) => [c, i] as const)
    .sort((a, b) => swatchRank(a[0]) - swatchRank(b[0]) || a[1] - b[1])
    .map(([c]) => c);
}

// Login lineups (Electrical SKUs, isSkuInLineup) live in lib/lineup.ts and the
// HVAC rule in lib/hvac.ts, shared with the layout's menu drawer.
export { ELECTRICAL_SKUS, isSkuInLineup } from "../../lib/lineup";
import { ELECTRICAL_SKUS, ELECTRICAL_SKU_SET, hidesPrices, isGiftOnly, portalCatKey, giftNamed } from "../../lib/lineup";
import { KitBuilder, ElectricalBrandPanel } from "../kit-panel/kit-panel";
export { SAFETY_CATEGORIES, SAFETY_SKU_ORDER, isSafetyProduct } from "../../lib/hvac";
import { isSafetyProduct, SAFETY_CATEGORIES, SAFETY_SKU_ORDER } from "../../lib/hvac";

// Colors hidden from catalog-card swatches (still visible on product detail page).
const CARD_HIDDEN_COLORS = new Set(["#c0392b", "#1e40af", "#6b3fa0"]);
// SKUs exempt from CARD_HIDDEN_COLORS: products where a normally-decluttered
// accent colour (e.g. red) is a first-class option and must show on the card.
// MN-33 offers Black / Red / White, so its red swatch stays.
const CARD_SHOW_ALL_COLORS = new Set(["MN-33"]);
const EMPTY_COLOR_SET = new Set<string>();

// Longer category names shown ONLY in the desktop sidebar column; mobile/tablet
// tabs keep the short cat.* labels (see the --short/--full spans + CSS).
export const FULL_CAT_KEYS: Record<string, string> = {};

// Search matcher for name/sku/category, with a simple plural fallback so
// "boots" still hits "Safety Boot" (names are singular, and the footwear
// categories are remapped to "Footwear" in the clothing catalog).
function matchesQuery(p: Product, q: string): boolean {
  const hay = `${p.name} ${p.sku} ${p.category}`.toLowerCase();
  if (hay.includes(q)) return true;
  return q.length > 3 && q.endsWith("s") && hay.includes(q.slice(0, -1));
}

// Return the category of the FIRST product that matches the search, so its tab
// can be highlighted as active. "All" if nothing
// matches or the query is empty.
function categoryForQuery(query: string, products: Product[]): string {
  const q = query.trim().toLowerCase();
  if (!q) return "All";
  const match = products.find((p) => matchesQuery(p, q));
  return match ? match.category : "All";
}

// ---- Filter-sidebar facets (desktop) ----
// The data has no explicit gender/fit field, so derive it from the name.
// Check "women"/"ladies" first: "women's" contains "men's" as a substring.
export function genderOf(p: Product): string {
  const n = p.name.toLowerCase();
  if (/\bwomen['’]?s?\b|ladies/.test(n)) return "Women";
  if (/\bmen['’]?s?\b/.test(n)) return "Men";
  return "Unisex";
}
const GENDER_ORDER = ["Men", "Women", "Unisex"];
// Letter sizes in range order; products store ranges like "S - 4XL".
const SIZE_ORDER = ["XS", "S", "M", "L", "XL", "2XL", "3XL", "4XL", "5XL"];
function sizeSpanOf(p: Product): string[] {
  const parts = p.sizes.split("-").map((s) => s.trim().toUpperCase().replace(/^(LADIES|UK)\s+/, ""));
  const a = SIZE_ORDER.indexOf(parts[0]);
  const b = SIZE_ORDER.indexOf(parts[1] ?? parts[0]);
  if (a !== -1 && b !== -1) return SIZE_ORDER.slice(a, b + 1);
  // Footwear ranges are numeric ("6 - 10", "UK 5 - 13"): enumerate whole sizes.
  // Suffixed ranges like "28 - 46 waist" parse as NaN and stay excluded.
  const lo = Number(parts[0]);
  const hi = Number(parts[1] ?? parts[0]);
  if (Number.isInteger(lo) && Number.isInteger(hi) && lo <= hi) {
    return Array.from({ length: hi - lo + 1 }, (_, i) => String(lo + i));
  }
  return [];
}
// Sizes for facets/filtering. Falls back to a "One Size" chip when the size
// string doesn't parse into a range — so one-size categories (hats, accessories)
// still show a Size filter group rather than an empty sidebar.
function sizesOf(p: Product): string[] {
  const s = sizeSpanOf(p);
  if (s.length) return s;
  return p.sizes === "One Size" ? ["One Size"] : [];
}
// Shorter titles shown on the catalog card only (product page = full DB name).
// Fuller card titles (real product names / features), shown on desktop only
// when they fit on one line at full size — otherwise the normal card title.
// Brand words are left out (the brand chip shows it).
const CARD_TITLE_LONG: Record<string, string> = {
  "MN-3": "Ultra Cotton SS T-Shirt",
  "MN-31": "Ultra Cotton LS T-Shirt",
  "MN-15": "Moisture-Wicking Tech Polo",
  "MN-16": "Moisture-Wicking Tech Polo",
  "MN-41": "Gilliam Water Resistant Jacket",
  "MN-20": "Everyday Soft Shell Jacket",
  "MN-19": "Everyday Soft Shell Jacket",
  "MN-2": "Heavyweight LS Pocket Tee",
  "MN-6": "Knit Cuffed Flip Toque",
  "MN-32": "Heater Performance Polo",
  "MN-11": "ProDry Speckle Print Polo",
  "MN-12": "ProDry Speckle Print Polo",
  "MN-14": "Tundra Hard Cooler",
  "MN-28": "Air Stand Golf Bag",
};
export const CARD_TITLE: Record<string, string> = {
  "MN-49": "Nike Club Fleece Sleeve Swoosh Hoodie", // Nike Club Fleece … Pullover Hoodie
};

// Gift portal cards: the brand is shown on its own small line above the title,
// so it's taken out of the card title ("Nike Club …" -> "Club …"). Matches the
// brand as written in the name ("North Face" for The North Face).
export function stripBrand(title: string, brand: string | null): string {
  if (!brand) return title;
  const names = [brand, brand.replace(/^The\s+/i, "")];
  for (const n of names) {
    const re = new RegExp(`(^|\\s)${n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|$)`, "i");
    if (re.test(title)) return title.replace(re, " ").replace(/\s+/g, " ").trim();
  }
  return title;
}

// Milestone Awards (gift login) category tabs, in sidebar order.
const GIFT_CATEGORIES = ["All", "Fleece", "Jackets", "Polos", "Bags"];

// Brands carried, in sidebar display order. A brand must be listed here to show
// up as a filter (the facet list is BRAND_LIST ∩ brands-present).
const BRAND_LIST = [
  // Clothing brands first...
  "Puma", "Adidas", "Atlas", "Carhartt", "Coal Harbour", "Columbia", "Core365", "Flexfit", "FootJoy", "Gildan",
  "Herschel", "Nike", "The North Face", "Travis Mathew", "Trimark", "Under Armour",
  // ...then non-clothing brands (bags, golf, towels, tech, headwear).
  "Nexgen", "Nomad", "Srixon", "Titleist", "Tranzip", "Cap America",
  // Yeti (drinkware/coolers) and 2 Buds (earbuds) pinned last per request.
  "Yeti", "2 Buds",
];
// Brand overrides for products whose brand isn't in the display name (identified
// from the product spec). Everything else is matched by name against BRAND_LIST.
const BRAND_BY_SKU: Record<string, string> = {
  "MN-3": "Gildan", // 6oz US cotton, 18 singles, no optical brighteners, tear-away label
  "MN-5": "Cap America", // Cap America supplier; Flexfit 110 trucker style

  "MN-11": "FootJoy", // Men's Speckle Print Polo
  "MN-12": "FootJoy", // Women's Speckle Print Polo
  "MN-29": "Nexgen",  // Microfiber Waffle Towel
  "MN-24": "2 Buds", // 2 Buds Pro Wireless ANC Earbuds (ANC = feature, not brand)
  "MN-54": "The North Face", // gift: titled "North Face AIM …" (no "The")
  "MN-55": "The North Face",
};
export function brandOf(p: Product): string | null {
  if (BRAND_BY_SKU[p.sku]) return BRAND_BY_SKU[p.sku];
  const n = p.name.toLowerCase();
  for (const b of BRAND_LIST) if (n.includes(b.toLowerCase())) return b;
  return null;
}
// Scroll the product grid up so it pins just below the sticky tab bar, so the
// first results aren't hidden under it. Used by the category tabs and by search
// (auto-position).
function scrollProductsBelowBar() {
  const isDesktop = window.innerWidth > 1024;
  const headerH = stickyTop();
  if (isDesktop) {
    const grid = document.querySelector('.home-catalog .apparel-grid');
    // The grid must clear BOTH sticky bars: the site header and the category
    // tab bar pinned beneath it. Offsetting only past the site header tucked
    // the first product row behind the tab bar on every tab switch.
    // MEASURED, not hardcoded: these heights are set in CSS and have changed
    // more than once. A stale constant here doesn't fail loudly — it just
    // parks the grid a few px under the tab bar, which reads as the bar
    // getting shorter on every tab switch.
    // Pin the grid to the tab bar's REAL pinned bottom = its own resolved `top`
    // plus its height. The bar pins at var(--wt-header-pin) - 1px on the home
    // route (a 1px seam overlap with the header), which is 1px ABOVE stickyTop()
    // (the header's bottom edge). Reconstructing barsBottom from stickyTop()
    // overshot by that 1px, landing the scroll a hair short of the pin — so the
    // bar un-stuck a fraction on every tab click (the visible desktop shift).
    // Reading the bar's own top absorbs the seam no matter how it's set.
    const bar = document.querySelector('.home-catalog__header') as HTMLElement | null;
    const barPin = bar ? (parseFloat(getComputedStyle(bar).top) || headerH) : headerH;
    const barsBottom = barPin + (bar?.offsetHeight ?? 50);
    const gridTop = grid ? grid.getBoundingClientRect().top + window.scrollY - barsBottom : 0;
    const needsScrollUp = gridTop < window.scrollY;
    window.scrollTo({ top: gridTop, behavior: needsScrollUp ? 'instant' : 'smooth' });
  } else {
    const catalog = document.querySelector('.home-catalog');
    const catalogTop = catalog ? catalog.getBoundingClientRect().top + window.scrollY : 0;
    // No extra offset — land exactly at the catalog's pinned top so there's no
    // few-px downward shift versus the initial (unscrolled) position.
    const stickyPos = catalogTop - headerH;
    window.scrollTo({ top: stickyPos, behavior: 'instant' });
  }
}

// Cards in the first visible rows are fetched eagerly so the first screen isn't
// waiting on the lazy loader (which, on a slower production network, makes those
// images visibly pop into their reserved squares one-by-one). 8 covers ~2 rows
// on the desktop grid and ~4 rows on a 2-up phone. Everything past this still
// lazy-loads on scroll — the "All" tab is 80+ products, and eager-loading all of
// them would mean 80+ requests / megabytes of photos on first paint.
const EAGER_CARDS = 8;

// Gift portal sidebar: check a gift card's balance before shopping (same lookup
// the checkout uses). Desktop sidebar only.

const ProductCard = component$<{ item: Product; sku: string; index: number }>(({ item, sku, index }) => {
  const locale = useContext(LocaleContext);
  const loginType = useContext(LoginTypeContext);
  // Price hidden on the card for logins that never see prices (Electrical).
  const isTech = hidesPrices(loginType.value);
  const eager = index < EAGER_CARDS;

  const nav = useNavigate();
  // Card-level colour preview: clicking a swatch swaps the card image to that
  // colour's photo (matched by name) without leaving the gallery, and the picked
  // colour rides along to the PDP via ?c= so it opens on the same colour.
  const activeImg = useSignal(item.img);
  const activeColor = useSignal("");
  // The colour actually SHOWN (base image + logo overlay), updated only after the
  // new image has decoded. `activeColor` flips immediately for the swatch
  // highlight, but for logo products the base image AND the CSS logo overlay both
  // derive from the shown colour, so gating them on decode keeps them in sync —
  // otherwise the logo jumps to the new position over a still-loading image.
  const shownColor = useSignal("");
  const goToPdp = $(() =>
    nav(`/${sku}/${activeColor.value ? `?c=${encodeURIComponent(activeColor.value)}` : ""}`),
  );
  // Logo-overlay products (FootJoy / Travis Mathew): the card shows the SAME live
  // chest-logo overlay as the PDP's front view, so the placement is visible on the
  // card too (the baked TM fronts are logo-free). Follows the shown colour.
  const logoCfg = getLogoConfig(sku);
  const cardLogoColor = useComputed$(() => {
    if (!logoCfg) return null;
    const key = (shownColor.value || sortColorsWhiteLast(item.colors || [])[0] || "").toLowerCase();
    return logoCfg.colors[key] ?? null;
  });
  // Warm the browser cache and fully decode a colour's photo BEFORE it's shown,
  // so the first swap doesn't flash a half-painted image (after that the HTTP
  // cache makes every swap instant). The <picture> serves the .webp sibling, so
  // that's what we preload. Called on hover to pre-warm, and awaited on click so
  // the visible image only changes once the new one is ready to paint.
  const preload = $((src: string) => {
    const im = new Image();
    im.src = src.replace(/\.(jpe?g|png)$/i, ".webp");
    return im.decode().catch(() => {});
  });

  // Fit-to-one-line: keep the title at its full size, but scale it down just
  // enough to avoid wrapping to a second line. If it still can't fit even at the
  // floor, fall back to wrapping rather than clipping.
  const nameRef = useSignal<HTMLElement>();
  // Phones + tablets: the swatches and the sizes line (Men's / Women's + range)
  // share one row. A long size range (e.g. "Men's XS - 6XL / LT - 4XLT") next to
  // the swatches could run past the card edge, so: shrink the sizes text a little
  // (down to 85%); if it still doesn't fit, put the sizes on their own line
  // under the swatches. Re-runs when the card resizes.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const card = nameRef.value?.closest(".product-card") as HTMLElement | null;
    if (!card) return;
    const fitRow = () => {
      // The price's width, for the title's first-line gap (CSS: the title spans
      // the card so its second line can run under the price).
      const pg = card.querySelector(".product-card__price-group") as HTMLElement | null;
      if (pg) {
        const pw = `${pg.getBoundingClientRect().width}px`;
        if (card.style.getPropertyValue("--pw") !== pw) {
          card.style.setProperty("--pw", pw);
          window.dispatchEvent(new CustomEvent("card-pw"));
        }
      }
      const row = card.querySelector(".product-card__color-size-row") as HTMLElement | null;
      if (!row) return;
      const parts = [...row.querySelectorAll(".product-card__sizes, .product-card__gender")] as HTMLElement[];
      row.classList.remove("product-card__color-size-row--wrap");
      parts.forEach((p) => { p.style.fontSize = ""; });
      if (!parts.length || !window.matchMedia("(max-width: 1024px)").matches) return;
      const over = () => {
        const right = row.getBoundingClientRect().right;
        return [...row.children].some((c) => {
          const el = c as HTMLElement;
          return el.offsetWidth > 0 && getComputedStyle(el).position !== "absolute" && el.getBoundingClientRect().right > right + 0.5;
        });
      };
      if (!over()) return;
      const base = parseFloat(getComputedStyle(parts[parts.length - 1]).fontSize);
      let px = base;
      let guard = 0;
      // Phones may shrink a bit further before wrapping.
      const floor = window.matchMedia("(max-width: 600px)").matches ? 0.7 : 0.85;
      while (over() && px > base * floor && guard++ < 30) {
        px -= 0.25;
        parts.forEach((p) => { p.style.fontSize = `${px}px`; });
      }
      if (over()) {
        parts.forEach((p) => { p.style.fontSize = ""; });
        row.classList.add("product-card__color-size-row--wrap");
        // Even on its own line, a very long range (e.g. "Women's XS - 4XL /
        // LT - 2XLT" on a 160px card) shrinks a little more until it fits.
        let px2 = base; let g2 = 0;
        while (over() && px2 > base * 0.72 && g2++ < 40) {
          px2 -= 0.25;
          parts.forEach((p) => { p.style.fontSize = `${px2}px`; });
        }
      }
    };
    fitRow();
    // Re-fit once web fonts / the page finish loading (text widths change), and
    // whenever the card or its row resizes.
    document.fonts?.ready.then(fitRow).catch(() => {});
    window.addEventListener("load", fitRow);
    const t1 = setTimeout(fitRow, 400);
    const t2 = setTimeout(fitRow, 1500);
    const ro = new ResizeObserver(() => fitRow());
    ro.observe(card);
    const row0 = card.querySelector(".product-card__color-size-row");
    if (row0) ro.observe(row0);
    cleanup(() => { ro.disconnect(); window.removeEventListener("load", fitRow); clearTimeout(t1); clearTimeout(t2); });
  });

  // Colour name shown while hovering a swatch (multi-colour cards) — mirrors the
  // single-colour name that shows permanently on one-swatch cards.
  const hoverColorName = useSignal("");
  // Gift portal: the clicked swatch's colour name stays shown (not only on hover).
  const pickedColorName = useSignal("");
  // When the hover colour name (an absolute overlay) is long enough to overflow
  // onto the gender prefix ("Men's"/"Women's") to its right, hide that prefix so
  // it doesn't show as a half-covered fragment. Measured after the overlay paints.
  const colorNameRef = useSignal<HTMLElement>();
  const genderRef = useSignal<HTMLElement>();
  const genderHidden = useSignal(false);
  // Measure AFTER the overlay text re-renders (track hoverColorName), not in the
  // hover handler — otherwise it measures the previous, shorter name's width.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    const name = track(() => hoverColorName.value || pickedColorName.value);
    if (!name) { genderHidden.value = false; return; }
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const ov = colorNameRef.value;
      const g = genderRef.value;
      genderHidden.value = !!(ov && g && ov.getBoundingClientRect().right > g.getBoundingClientRect().left - 2);
    }));
  });
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const el = nameRef.value;
    if (!el) return;
    const card = el.closest(".product-card") as HTMLElement | null;
    // The price's width sets the gap beside the title's first line (--pw). Set it
    // BEFORE measuring, so the first fit is already the final one.
    const setPw = () => {
      const pg = card?.querySelector(".product-card__price-group") as HTMLElement | null;
      if (!card || !pg) return "";
      const pw = `${pg.getBoundingClientRect().width}px`;
      if (card.style.getPropertyValue("--pw") !== pw) card.style.setProperty("--pw", pw);
      return pw;
    };
    const keyFor = (pw: string) => {
      const w = card ? Math.round(card.getBoundingClientRect().width * 2) / 2 : 0;
      const mode = window.innerWidth <= 400 ? "n" : window.innerWidth <= 600 ? "m" : window.innerWidth <= 999 ? "t" : "d";
      return `${sku}|${w}|${pw}|${mode}`;
    };
    const snapshot = (): TitleFit => ({
      fs: el.style.fontSize, ls: el.style.letterSpacing, ws: el.style.whiteSpace, ov: el.style.overflow,
      long: el.classList.contains("product-card__name--long"),
      wide: !!el.parentElement?.classList.contains("product-card__name-row--wide"),
      lines: el.dataset.lines ?? null,
    });
    const apply = (f: TitleFit) => {
      el.style.fontSize = f.fs; el.style.letterSpacing = f.ls; el.style.whiteSpace = f.ws; el.style.overflow = f.ov;
      el.classList.toggle("product-card__name--long", f.long);
      el.parentElement?.classList.toggle("product-card__name-row--wide", f.wide);
      if (f.lines) el.dataset.lines = f.lines; else delete el.dataset.lines;
      el.dataset.fitted = "1";
    };
    const fitCached = () => {
      const pw = setPw();
      const fontsReady = (document as any).fonts?.status === "loaded";
      const key = keyFor(pw);
      const hit = fontsReady ? TITLE_FIT_CACHE.get(key) : undefined;
      if (hit) { apply(hit); return; }
      fit();
      if (fontsReady && card && card.getBoundingClientRect().width > 0) TITLE_FIT_CACHE.set(key, snapshot());
    };
    const fit = () => {
      // Phones + tablet narrow (<=999px): titles wrap to (up to) two lines. One
      // that would spill onto a third line (and be cut off) shrinks a little
      // until it fits two — 82% at most on mobile wide, 88% on tablet narrow.
      // Mobile narrow keeps every title at full size: an overlong one ends in "…".
      if (window.matchMedia("(max-width: 999px)").matches) {
        el.classList.remove("product-card__name--long");
        el.style.fontSize = ""; el.style.letterSpacing = ""; el.style.whiteSpace = ""; el.style.overflow = "";
        const textEl = (el.querySelector(".product-card__name-text") as HTMLElement) || el;
        const base = parseFloat(getComputedStyle(el).fontSize);
        const min = base * (window.innerWidth <= 400 ? 0.88 : window.innerWidth <= 600 ? 0.82 : 0.88); // shrinks only a title that would be cut off
        // Shrink (down to `min`) until the title fits its two lines; true if it fits.
        const fitTwo = () => {
          el.style.fontSize = "";
          let px = base; let guard = 0;
          while (textEl.scrollHeight > textEl.clientHeight + 1 && px > min && guard++ < 60) {
            px -= 0.25;
            el.style.fontSize = `${px}px`;
          }
          return textEl.scrollHeight <= textEl.clientHeight + 1;
        };
        // The fuller title (e.g. "Ultra Cotton SS T-Shirt") when it fits the two
        // lines without being cut off; otherwise the shorter card title.
        if (el.querySelector(".product-card__name-long")) {
          el.classList.add("product-card__name--long");
          if (!fitTwo()) { el.classList.remove("product-card__name--long"); fitTwo(); }
        } else {
          fitTwo();
        }
        // How many lines the title runs to: a one-line title gets a one-line
        // price spacer (CSS), so no empty second line sits above the swatches.
        el.dataset.lines = "2";
        const rg = document.createRange(); rg.selectNodeContents(textEl);
        const tops = new Set([...rg.getClientRects()].map((r) => Math.round(r.top)));
        el.dataset.lines = tops.size <= 1 ? "1" : "2";
        el.dataset.fitted = "1"; // revealed only once sized (no full-size flash)
        return;
      }
      el.style.fontSize = "";
      el.style.letterSpacing = "";
      el.style.whiteSpace = "nowrap";
      el.style.overflow = "hidden";
      // Desktop: a longer card title (fuller product name) where one exists — used
      // only if it fits on one line at full size; otherwise the shorter title.
      el.classList.remove("product-card__name--long");
      if (el.querySelector(".product-card__name-long")) {
        el.classList.add("product-card__name--long");
        // Use the fuller title when it fits at 85%+ of full size (it's then
        // shrunk a little below, like any long title); otherwise the short one.
        if (el.scrollWidth > el.clientWidth + 0.5 && el.clientWidth / el.scrollWidth < 0.85) el.classList.remove("product-card__name--long");
      }
      // Gift portal: a title that doesn't fit at the normal width gets a slightly
      // wider row (into the card's side padding, evenly) before shrinking.
      const row = el.parentElement;
      row?.classList.remove("product-card__name-row--wide");
      if (el.scrollWidth > el.clientWidth + 0.5) row?.classList.add("product-card__name-row--wide");
      // Gift portal: tighten the letter spacing a little first (up to ~0.025em), and
      // only shrink the text if the title still doesn't fit.
      if (el.scrollWidth > el.clientWidth + 0.5) {
        const ls0 = parseFloat(getComputedStyle(el).letterSpacing) || 0;
        const floor = ls0 - parseFloat(getComputedStyle(el).fontSize) * 0.025;
        let ls = ls0;
        while (el.scrollWidth > el.clientWidth + 0.5 && ls > floor) {
          ls -= 0.1;
          el.style.letterSpacing = `${ls}px`;
        }
      }
      const base = parseFloat(getComputedStyle(el).fontSize);
      let px = base;
      const min = base * 0.62;
      let guard = 0;
      const step = 0.1; // fine steps, so the title ends right at the price
      while (el.scrollWidth > el.clientWidth + 0.5 && px > min && guard++ < 200) {
        px -= step;
        el.style.fontSize = `${px}px`;
      }
      // Gift portal: a title that needed fitting gets a touch smaller still, so
      // it doesn't run right up to the price.
      if (row?.classList.contains("product-card__name-row--wide")) {
        px = Math.max(min, parseFloat(getComputedStyle(el).fontSize) * 0.985);
        el.style.fontSize = `${px}px`;
      }
      if (el.scrollWidth > el.clientWidth + 0.5) {
        // Can't fit even at the floor: wrap instead. Explicit "normal" because the
        // CSS now starts titles on one line (see .product-card__name in global.css).
        el.style.whiteSpace = "normal";
        el.style.overflow = "";
        el.style.fontSize = "";
      }
      el.dataset.fitted = "1"; // revealed only once sized (no full-size flash)
    };
    // Measure only after the grid has laid out and web fonts have loaded —
    // measuring too early reports no overflow and the title stays wrapped.
    const run = () => requestAnimationFrame(() => requestAnimationFrame(fitCached));
    // Fonts already loaded (e.g. switching category): size the title right away,
    // before the new cards paint, so there's no full-size frame first.
    if ((document as any).fonts?.status === "loaded") fitCached();
    run();
    if ((document as any).fonts?.ready) (document as any).fonts.ready.then(run);
    window.addEventListener("resize", run);
    // Re-fit once the card has set the price-width gap on the title's first
    // line (--pw), which can push a long title onto a third line.
    window.addEventListener("card-pw", run);
    const t1 = setTimeout(run, 500);
    const t2 = setTimeout(run, 1600);
    cleanup(() => { window.removeEventListener("resize", run); window.removeEventListener("card-pw", run); clearTimeout(t1); clearTimeout(t2); });
  }, { strategy: "document-ready" }); // size every card on mount, not when scrolled into view

  // Effective hidden-colour set for THIS product — empty when the SKU is exempt
  // (so all its colours render), otherwise the global declutter set.
  const hiddenColors = CARD_SHOW_ALL_COLORS.has(sku) ? EMPTY_COLOR_SET : CARD_HIDDEN_COLORS;

  const allColors = item.colors || [];
  const shownColors = allColors.filter((c) => !hiddenColors.has(c));
  const visibleColors = sortColorsWhiteLast(shownColors.length ? shownColors : allColors);
  const singleColorName =
    visibleColors.length === 1
      ? (visibleColors[0].startsWith("#") ? colorName(visibleColors[0], locale.value) : visibleColors[0])
      : null;
  // The product name is authored in English, so strip the trailing "- Colour"
  // using the ENGLISH label — singleColorName may be localized (e.g. French),
  // which wouldn't match the English suffix and left the colour on the title.
  const singleColorEn =
    visibleColors.length === 1
      ? (visibleColors[0].startsWith("#") ? colorName(visibleColors[0], "en") : visibleColors[0])
      : null;
  // Title: drop the model code, the gender prefix, and — when there's a single
  // colour — the trailing "- Colour" (it's shown beside the swatch instead).
  let displayName = item.name.replace(/#\S+/g, "").replace(/^(men|women|ladies|unisex)['’]?s?\s+/i, "");
  if (singleColorEn) {
    displayName = displayName.replace(new RegExp(`\\s*[-–]\\s*${singleColorEn.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`, "i"), "");
  }
  displayName = displayName.trim();
  // Gift portal: shorter catalog-card titles for a few long names (the product
  // page keeps the full name).
  if (CARD_TITLE[item.sku]) displayName = CARD_TITLE[item.sku];
  const cardBrand = brandOf(item); // every portal: brand tab above the title
  if (cardBrand) displayName = stripBrand(displayName, cardBrand);
  // Fuller desktop title (when there's one and it isn't the same text).
  let cardLong: string | null = loginType.value !== "gift" && loginType.value !== "electrical" ? (CARD_TITLE_LONG[item.sku] ?? null) : null;
  if (cardLong === displayName) cardLong = null;
  // A very short last word (e.g. "Jac") never sits alone on a title's second
  // line: it's kept with the word before it ("Active Jac" wraps together).
  displayName = displayName.replace(/\s+(\S{1,4})$/, "\u00a0$1");
  // "Full Zip", "1/2 Zip", "1/4 Zip" … never split across the two lines.
  displayName = displayName.replace(/(\S)\s+(Zip\b)/g, "$1\u00a0$2");

  return (
    <div
      role="link"
      tabIndex={0}
      style={{ cursor: "pointer" }}
      class={`product-card product-card-link ${sku === "CAR-21" ? "product-card--cover" : ""}`}
      onClick$={goToPdp}
      onKeyDown$={(e) => { if (e.key === "Enter") goToPdp(); }}
    >
      <div class="product-card__image">
        {cardBrand && <span class="product-card__brand">{cardBrand}</span>}
        {cardLogoColor.value ? (() => {
          // Logo product: show the STATIC pre-baked card image (front with the
          // default chest logo already composited — scripts/bake-card-logos.ts),
          // not a live overlay. The logo is always on the garment and never pops
          // in after a colour switch. Keyed by src so a colour swap repaints the
          // already-decoded image in place (the swatch handler decodes first).
          const cardSrc = cardLogoColor.value.views.front.src.replace(/\.webp$/i, "-logo.webp");
          return (
            <picture key={cardSrc}>
              <img
                src={cardSrc}
                alt={item.name}
                width={440}
                height={440}
                loading={eager ? "eager" : "lazy"}
                fetchPriority={index < 4 ? "high" : "auto"}
                decoding="async"
              />
            </picture>
          );
        })() : (
          /* Bound to the activeImg signal so a swatch click swaps the src in
             place (a nested component wouldn't react to the signal change). */
          <picture>
            {activeImg.value.replace(/\.(jpe?g|png)$/i, ".webp") !== activeImg.value && (
              <source srcset={activeImg.value.replace(/\.(jpe?g|png)$/i, ".webp")} type="image/webp" />
            )}
            <img
              src={activeImg.value}
              alt={item.name}
              width={440}
              height={440}
              loading={eager ? "eager" : "lazy"}
              fetchPriority={index < 4 ? "high" : "auto"}
              decoding="async"
            />
          </picture>
        )}
      </div>
      <div class="product-card__info">
        <div class="product-card__name-row">
          <div class="product-card__name" ref={nameRef}>
            {(() => {
              const g = genderOf(item);
              // Desktop-only gender prefix on the title (CSS hides it below 1025
              // and hides the sizes-row gender span above it). Mobile/tablet keep
              // the gender in the sizes row exactly as before.
              return g === "Men" || g === "Women" ? (
                <span class="product-card__name-gender">{t(g === "Men" ? "gender.mens" : "gender.womens", locale.value)} </span>
              ) : null;
            })()}
            <span class="product-card__name-text">
              {cardLong ? (<><span class="product-card__name-short">{/* Phones: "Quarter-Zip" reads as "1/4 Zip" in the card title (CSS swaps
                  the two; the product page keeps the full name). */}
              {(() => {
                // Desktop only: a word left out of one card title (MN-48 "Club
                // Fleece Sleeve Swoosh Full Zip Hoodie" -> without "Fleece"); CSS
                // hides the word at >=1025px. Phones/tablets and the product page
                // keep the full name.
                if (sku === "MN-48") {
                  const w = displayName.match(/\s+Fleece(?=\s)/);
                  if (w && w.index != null) return (
                    <>
                      {displayName.slice(0, w.index)}
                      <span class="product-card__word--mobile-only">{w[0]}</span>
                      {displayName.slice(w.index + w[0].length)}
                    </>
                  );
                }
                const m = displayName.match(/quarter[-\s]zip/i);
                if (!m || m.index == null) return displayName;
                return (
                  <>
                    {displayName.slice(0, m.index)}
                    <span class="product-card__qz-full">{m[0]}</span>
                    <span class="product-card__qz-short">1/4 Zip</span>
                    {displayName.slice(m.index + m[0].length)}
                  </>
                );
              })()}</span><span class="product-card__name-long">{cardLong}</span></>) : (<>{/* Phones: "Quarter-Zip" reads as "1/4 Zip" in the card title (CSS swaps
                  the two; the product page keeps the full name). */}
              {(() => {
                // Desktop only: a word left out of one card title (MN-48 "Club
                // Fleece Sleeve Swoosh Full Zip Hoodie" -> without "Fleece"); CSS
                // hides the word at >=1025px. Phones/tablets and the product page
                // keep the full name.
                if (sku === "MN-48") {
                  const w = displayName.match(/\s+Fleece(?=\s)/);
                  if (w && w.index != null) return (
                    <>
                      {displayName.slice(0, w.index)}
                      <span class="product-card__word--mobile-only">{w[0]}</span>
                      {displayName.slice(w.index + w[0].length)}
                    </>
                  );
                }
                const m = displayName.match(/quarter[-\s]zip/i);
                if (!m || m.index == null) return displayName;
                return (
                  <>
                    {displayName.slice(0, m.index)}
                    <span class="product-card__qz-full">{m[0]}</span>
                    <span class="product-card__qz-short">1/4 Zip</span>
                    {displayName.slice(m.index + m[0].length)}
                  </>
                );
              })()}</>)}
            </span>
            <span class="product-card__name-code">{(item.name.match(/#\S+/) || [''])[0]}</span>
          </div>
          <div class="product-card__price-group">
            {!isTech && (() => {
              const p = Number(item.price) || 0;
              const dollars = Math.floor(p);
              const cents = Math.round((p - dollars) * 100).toString().padStart(2, "0");
              return (
                <div class="product-card__price">
                  ${dollars}
                  {cents !== "00" && (
                    <span class="product-card__price-cents">.{cents}</span>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
        {item.name === "New Hire Kit" ? (
          // The bundle: no colour/size, so use that gray text area to list the
          // kit's contents (same size/colour as the sizes text).
          <div class="product-card__color-size-row">
            <span class="product-card__sizes product-card__kit-items">
              {item.details.split(",").map((it, i) => (
                <span key={i}>{it.trim()}</span>
              ))}
            </span>
          </div>
        ) : (
          <div class="product-card__color-size-row">
            {(() => {
              const all = item.colors || [];
              // Show the SKU's actual colours as swatches (no declutter filter) so
              // a 7-colour SKU like the UA polo shows a full row, in the canonical
              // swatch order (neutrals first, white last) regardless of default.
              const visible = swatchOrder(all);
              // Cap the swatches at 5; beyond that a "+N" chip stands in for the
              // rest, so a product with many colours doesn't spill a long row of
              // dots across the card (e.g. UA polo → 5 dots + "+2").
              const MAX_DOTS = 5;
              let dots = visible.slice(0, MAX_DOTS);
              // Keep white visible: if the cap cut it off, show it as the last dot
              // (replacing the 5th other colour) instead of hiding it in the "+N".
              const white = visible.find((c) => c.toLowerCase() === "#ffffff");
              if (white && !dots.includes(white)) dots = [...visible.slice(0, MAX_DOTS - 1), white];
              const extra = all.length - dots.length;
              // Every portal on phones: only 3 dots (CSS hides the 4th + 5th), so
              // the "+" chip also shows when there are 4-5 colours there.
              const svc = true;
              return visible.length > 0 ? (
                <div class={`product-card__colors${svc ? " product-card__colors--svc" : ""}`}>
                  {dots.map((c) => (
                    <span
                      key={c}
                      class={`product-card__color-dot${c.toLowerCase() === "#ffffff" ? " product-card__color-dot--white" : ""}${activeColor.value === c ? " active" : ""}`}
                      style={{ background: c }}
                      role="button"
                      aria-label={c.startsWith("#") ? colorName(c, locale.value) : c}
                      // Declarative stop: Qwik runs onClick$ lazily/async, so an
                      // imperative e.stopPropagation() fires AFTER the native click
                      // has already bubbled to the card's goToPdp (navigates in the
                      // prod build). This attribute stops propagation synchronously
                      // during the native event, so the swatch only swaps the image.
                      stoppropagation:click
                      onMouseEnter$={() => {
                        hoverColorName.value = c.startsWith("#") ? colorName(c, locale.value) : c;
                        // Warm the image the card actually shows: the pre-baked logo
                        // card image for logo products, else the colour's catalog photo.
                        const cc = logoCfg?.colors[c.toLowerCase()];
                        preload(cc ? cc.views.front.src.replace(/\.webp$/i, "-logo.webp") : imageForColor(item, c));
                      }}
                      onMouseLeave$={() => { hoverColorName.value = ""; }}
                      onClick$={async (e) => {
                        e.stopPropagation();
                        const cc = logoCfg?.colors[c.toLowerCase()];
                        // The flat image shown for this colour: baked logo card image
                        // (logo products) or the plain colour photo.
                        const src = cc ? cc.views.front.src.replace(/\.webp$/i, "-logo.webp") : imageForColor(item, c);
                        activeColor.value = c; // immediate: swatch highlight
                        if (loginType.value === "gift") pickedColorName.value = c.startsWith("#") ? colorName(c, locale.value) : c;
                        // Decode before swapping so the (logo-baked) image paints at
                        // once. Capped so a slow/uncached decode can't block the swap.
                        await Promise.race([preload(src), new Promise((r) => setTimeout(r, 400))]);
                        shownColor.value = c; // drives the logo card image
                        activeImg.value = src;
                      }}
                    />
                  ))}
                  {(extra > 0 || (svc && all.length > 3)) && (
                    <span class={`product-card__color-more${extra > 0 ? "" : all.length > 4 ? " product-card__color-more--phone product-card__color-more--tab" : " product-card__color-more--phone"}`} aria-label="More colours">+</span>
                  )}
                  {(hoverColorName.value || singleColorName || pickedColorName.value) && (
                    <span ref={colorNameRef} class={`product-card__color-name${singleColorName ? "" : " product-card__color-name--overlay"}`}>{hoverColorName.value || singleColorName || pickedColorName.value}</span>
                  )}
                </div>
              ) : <span />;
            })()}
            {(() => {
              const g = genderOf(item);
              return g === "Men" || g === "Women" ? <span ref={genderRef} class={`product-card__gender${genderHidden.value ? " product-card__gender--hidden" : ""}`}>{t(g === "Men" ? "gender.mens" : "gender.womens", locale.value)}</span> : null;
            })()}
            {/* Fits shown beside each other on one line — regular plus any extra
                variant (Tall/Short) the SKU carries. The " / " separator between
                lines comes from CSS (.product-card__sizes-line + …::before). */}
            <span class="product-card__sizes">
              {(item.sizes === "One Size" ? [t("modal.onesize", locale.value)] : sizeGroups(item.sizes)).map((g) => (
                <span key={g} class="product-card__sizes-line">{g}</span>
              ))}
            </span>
            {/* Colour names as text. Hidden in every mode but desktop Catalog,
                where the wide horizontal card leaves the bottom-right corner
                empty and swatches would be lost against the small thumbnail. */}
            {(() => {
              const all = item.colors || [];
              const shown = all.filter((c) => !hiddenColors.has(c));
              const visible = sortColorsWhiteLast(shown.length ? shown : all);
              if (!visible.length) return null;
              // List up to 4 colour names; if there are more, a ", +N" indicator
              // stands in for the rest rather than a truncated run-on list.
              const MAX_NAMES = 4;
              const names = visible
                .slice(0, MAX_NAMES)
                .map((c) => (c.startsWith("#") ? colorName(c, locale.value) : c));
              const extra = visible.length - MAX_NAMES;
              return (
                <span class="product-card__colors-text">
                  {names.join(", ")}{extra > 0 ? `, +${extra}` : ""}
                </span>
              );
            })()}
            {/* Gift portal, desktop: the price sits in this row's bottom-right
                corner (CSS hides the title-row price there and shows this one). */}
            {loginType.value === "gift" && !isTech && (() => {
              const p = Number(item.price) || 0;
              const dollars = Math.floor(p);
              const cents = Math.round((p - dollars) * 100).toString().padStart(2, "0");
              return (
                <span class="product-card__price-bottom">
                  <span class="product-card__price">
                    ${dollars}
                    {cents !== "00" && <span class="product-card__price-cents">.{cents}</span>}
                  </span>
                </span>
              );
            })()}
          </div>
        )}
      </div>
    </div>
  );
});

export const ProductCatalog = component$<{ class?: string }>(({ "class": cls }) => {
  const locale = useContext(LocaleContext);
  const loc = useLocation();
  const nav = useNavigate();
  // Every width: the catalog grid reserves exactly TWO card rows, like
  // the base template — a 1-row category ends where a 2-row one would, 2 rows hug the
  // footer tightly, 3+ rows grow past it. Measured from a real card (so it fits
  // every width/portal) and re-measured when the grid or its cards change.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    let raf = 0;
    const fit = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const grid = document.querySelector<HTMLElement>(".home-catalog .apparel-grid");
        if (!grid) return;
        const card = grid.querySelector<HTMLElement>(":scope > .product-card");
        if (!card) return;
        const gap = parseFloat(getComputedStyle(grid).rowGap) || 0;
        const pad = parseFloat(getComputedStyle(grid).paddingTop) + parseFloat(getComputedStyle(grid).paddingBottom);
        const rowH = card.getBoundingClientRect().height;
        grid.style.setProperty("min-height", `${Math.ceil(rowH * 2 + gap + pad)}px`, "important");
      });
    };
    fit();
    const ro = new ResizeObserver(fit);
    const mo = new MutationObserver(() => { const g = document.querySelector(".home-catalog .apparel-grid"); if (g) { ro.disconnect(); ro.observe(g); const c = g.querySelector(":scope > .product-card"); if (c) ro.observe(c); } fit(); });
    const g0 = document.querySelector(".home-catalog .apparel-grid");
    if (g0) { ro.observe(g0); const c0 = g0.querySelector(":scope > .product-card"); if (c0) ro.observe(c0); }
    const host = document.querySelector(".home-catalog") || document.body;
    mo.observe(host, { childList: true, subtree: true });
    window.addEventListener("resize", fit);
    cleanup(() => { cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect(); window.removeEventListener("resize", fit); });
  });
  // On a product route (/<sku>/) the shared shell shows the routed product
  // detail (<Slot/>) in the main column instead of the grid. The catalog is "/";
  // any deeper path under this (shop) layout is a product page. The sidebar +
  // header stay mounted, so there is no shift between the catalog and PDP.
  const isPdp = useComputed$(() => loc.url.pathname.replace(/\/+$/, "") !== "");
  // On a product page, clicking the empty page margins / gutters around the detail
  // panel (any of the structural background layers, never the header/panel/links)
  // returns to the catalog. A document listener is used because a per-element
  // handler on the huge section doesn't fire reliably in Qwik's dev delegation.
  useOnDocument(
    "click",
    $((ev: Event) => {
      if (!isPdp.value) return;
      const tg = ev.target as HTMLElement | null;
      if (!tg || !tg.classList) return;
      const bg = ["home-catalog", "home-catalog__inner", "home-catalog__pdp-main", "apparel-catalog", "apparel-page", "dot-pattern"];
      if (bg.some((c) => tg.classList.contains(c))) nav("/");
    }),
  );
  const loginType = useContext(LoginTypeContext);
  const isTech = useComputed$(() => loginType.value === "tech");
  const isSafety = useComputed$(() => loginType.value === "hvac"); // HVAC login uses the Safety (FR) lineup
  const isElectrical = useComputed$(() => loginType.value === "electrical");
  const isSingleCat = useComputed$(() => isTech.value);
  // Tab/search state is owned by the shell (SecondaryBarContext) so the unified
  // secondary bar and this catalog stay in lockstep. These are the same signals,
  // just provided one level up — every read/write below is unchanged.
  const { activeCat, searchQuery, searchOpen, visibleCategories: publishedCats } = useContext(SecondaryBarContext);
  // Mobile tab strip: true once scrolled to the end (flips the chevron cue).
  const tabsAtEnd = useSignal(false);
  // Center the active category tab in the scrollable strip. The double rAF
  // waits out the render that applies the .active class after a signal change.
  const centerActiveTab = $(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      document
        .querySelector(".home-catalog__tabs .apparel-titlebar__tab.active")
        ?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
    }));
  });
  // searchOpen now comes from SecondaryBarContext (declared above).
  const tabletCols = useSignal<number | "list">(3);
  // Desktop grid density: false = default (5 per row), true = Catalog view (8 per
  // row). Toggled from the sidebar; ignored on mobile/tablet.
  const denseGrid = useSignal(false);
  // Persist the density choice (shared with the PDP sidebar's toggle) so it
  // survives navigation between the catalog and the product pages.
  const densityLoaded = useSignal(false);
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    const v = track(() => denseGrid.value);
    if (!densityLoaded.value) {
      densityLoaded.value = true;
      try { const s = localStorage.getItem("ce_grid_density"); if (s) denseGrid.value = s === "catalog"; } catch { /* ignore */ }
      return;
    }
    try { localStorage.setItem("ce_grid_density", v ? "catalog" : "standard"); } catch { /* ignore */ }
  });

  const HASH_TO_CAT: Record<string, string> = isSingleCat.value
    ? {}
    : isSafety.value
      ? { "shirts": "Shirts", "hats": "Hats", "fr": "Flame Resistant" }
      // Derive from the tab list so EVERY clothing category (Polos, Sweaters, …)
      // is reachable by hash — the old hardcoded map omitted Polos/Sweaters, so
      // the breadcrumb crumb (#polos) found no match and fell back to All. Keyed
      // exactly the way the crumb builds its hash: lower-case, spaces → hyphens.
      : {
          // "#all" (the product page's "Apparel" crumb): back to the All tab.
          all: "All",
          ...Object.fromEntries(
            [...CLOTHING_CATEGORIES, ...GIFT_CATEGORIES.filter((c) => !CLOTHING_CATEGORIES.includes(c))]
              .filter((c) => c !== "All")
              .map((c) => [c.toLowerCase().replace(/\s+/g, "-"), c])
          ),
        };

  const baseProducts = useComputed$(() => {
    if (isElectrical.value) {
      // Electrical membership is DB-driven (products.portals includes
      // "electrical"), falling back to the legacy hardcoded ELECTRICAL_SKUS so
      // nothing breaks until every row is backfilled. Order: legacy SKUs keep
      // their curated ELECTRICAL_SKUS order first; DB-only additions follow in
      // sort_order (their order in allProducts).
      const inElectrical = (p: (typeof allProducts)[number]) =>
        (p as { portals?: string[] }).portals?.includes("electrical") ||
        ELECTRICAL_SKU_SET.has(p.sku);
      const rank = (sku: string) => {
        const i = ELECTRICAL_SKUS.indexOf(sku);
        return i === -1 ? ELECTRICAL_SKUS.length : i;
      };
      return allProducts
        .filter(inElectrical)
        .slice()
        .sort((a, b) => rank(a.sku) - rank(b.sku));
    }
    if (loginType.value === "gift") {
      // Milestone Awards: only the DB products flagged portals ∋ "gift", grouped
      // by the gift tab order (Fleece, Jackets, Polos, Bags); within a category
      // the DB sort_order (the order the lineup was supplied in) is kept.
      const gift = allProducts.filter((p) => (p as { portals?: string[] }).portals?.includes("gift")).map((p) => giftNamed(p, "gift"));
      const rank = (c: string) => {
        const i = GIFT_CATEGORIES.indexOf(c);
        return i === -1 ? GIFT_CATEGORIES.length : i;
      };
      const ordered = gift.slice().sort((a, b) => rank(a.category) - rank(b.category));
      // For now: swap the green Club Fleece pullover hoodie (MN-49) with the
      // women's North Face AIM jacket (MN-55) in the "All" grid.
      const i = ordered.findIndex((p) => p.sku === "MN-49");
      const j = ordered.findIndex((p) => p.sku === "MN-55");
      if (i !== -1 && j !== -1) [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
      return ordered;
    }
    if (isTech.value) return allProducts.filter((p) => p.category === "Work Wear");
    if (isSafety.value) {
      const rank = (sku: string) => {
        const i = SAFETY_SKU_ORDER.indexOf(sku);
        return i === -1 ? SAFETY_SKU_ORDER.length : i;
      };
      return allProducts
        .filter((p) => isSafetyProduct(p.sku))
        .slice()
        .sort((a, b) => rank(a.sku) - rank(b.sku));
    }
    // Clothing catalog: group the footwear products (safety boots + shoes) under
    // the "Footwear" tab so they show when it's selected.
    const isFootwear = (c: string) => c === "Safety Boots" || c === "Safety Shoes" || c === "Footwear";
    const clothing = allProducts
      // Exclude FR items and the Electrical-only SKUs from the full (Service) catalog.
      .filter((p) => p.category !== "Flame Resistant" && !ELECTRICAL_SKU_SET.has(p.sku) && !isGiftOnly(p as { portals?: string[] }))
      .map((p) => (isFootwear(p.category) ? { ...p, category: "Footwear" } : p));
    // Order the "All" grid to follow the sidebar/tab category order, so the
    // display matches the sidebar. Stable sort keeps each category's products in
    // their existing (products.ts) order; unknown categories fall to the end.
    const catRank = (c: string) => {
      const i = CLOTHING_CATEGORIES.indexOf(c);
      return i === -1 ? CLOTHING_CATEGORIES.length : i;
    };
    const ordered = [...clothing].sort((a, b) => catRank(a.category) - catRank(b.category));
    // Single-SKU display exception: the Travis Mathew Tour Ready 1/4 zip (MN-35)
    // is categorised as a Jacket (so it filters under Jackets), but in the "All"
    // grid it's shown among the polos, immediately AFTER the Final Drive polo
    // (MN-34). This deliberately breaks the category-grouping order for MN-35.
    const i35 = ordered.findIndex((p) => p.sku === "MN-35");
    if (i35 !== -1) {
      const [m35] = ordered.splice(i35, 1);
      const at = ordered.findIndex((p) => p.sku === "MN-34");
      ordered.splice(at === -1 ? ordered.length : at + 1, 0, m35);
    }
    return ordered;
  });

  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const applyHash = () => {
      const hash = window.location.hash.replace("#", "");
      if (hash && HASH_TO_CAT[hash]) {
        activeCat.value = HASH_TO_CAT[hash];
        history.replaceState(null, "", window.location.pathname);
        centerActiveTab();
      }
    };
    const onSelectCategory = (e: Event) => {
      const cat = (e as CustomEvent).detail;
      if (cat) {
        activeCat.value = cat;
        searchQuery.value = "";
        centerActiveTab();
      }
    };
    // The phone search input lives in the site header (layout.tsx); it relays
    // keystrokes here via this event. Mirrors the desktop input: live filter +
    // highlight the tab of the first matching result.
    const onExternalSearch = (e: Event) => {
      const q = ((e as CustomEvent).detail ?? "") as string;
      searchQuery.value = q;
      activeCat.value = categoryForQuery(q, baseProducts.value);
      // Reposition the catalog under the tabs on every keystroke so results stay
      // at the right scroll height while search is active. Safe now that the
      // header is pinned to the visual viewport during search.
      if (q.trim()) scrollProductsBelowBar();
    };
    // Opening the search (header icon) scrolls the catalog up so the sticky tab
    // bar pins under the header and products sit right below the search bar —
    // important on the home/hero route where search may be opened from the
    // hero cover before the catalog has scrolled into its sticky position.
    const onSearchOpen = () => {
      // Only needed when search is opened from ABOVE the catalog (e.g. the hero
      // cover): scroll down so the sticky tab bar pins under the header. If the
      // catalog is already scrolled into its sticky position, do nothing —
      // re-scrolling while the keyboard opens leaves a gap above the tabs.
      const catalog = document.querySelector(".home-catalog") as HTMLElement | null;
      if (!catalog) return;
      const headerH = window.innerWidth < 601 ? 64 : window.innerWidth <= 1024 ? 67 : 66;
      const stickyPos = catalog.getBoundingClientRect().top + window.scrollY - headerH;
      // Only scroll for a MEANINGFUL gap (the hero case). The hardcoded headerH
      // drifts a few px from the catalog's real pinned top, so the old +2 fudge
      // and 1px threshold nudged the page ~5px on every open on /apparel/, where
      // the strip is already pinned. An 8px threshold absorbs that drift; the
      // genuine hero reposition is far larger and still fires.
      if (window.scrollY < stickyPos - 8) {
        requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo({ top: stickyPos, behavior: "instant" })));
      }
    };
    // Header search Enter: the committed query's tab may be off-screen in the
    // scrollable strip — center it now (live keystrokes deliberately don't).
    const onSearchCommit = () => { centerActiveTab(); };
    // A search relayed from another route (e.g. the header search on a product
    // page) arrives as ?q=. Apply it once on mount, then strip it from the URL
    // so a later refresh doesn't re-pin the filter.
    const applyQuery = () => {
      const q = new URLSearchParams(window.location.search).get("q");
      if (q) {
        searchQuery.value = q;
        activeCat.value = categoryForQuery(q, baseProducts.value);
        history.replaceState(null, "", window.location.pathname);
        centerActiveTab();
        scrollProductsBelowBar();
      }
    };
    applyHash();
    applyQuery();
    window.addEventListener("hashchange", applyHash);
    window.addEventListener("select-category", onSelectCategory);
    window.addEventListener("apparel-search", onExternalSearch);
    window.addEventListener("apparel-search-commit", onSearchCommit);
    window.addEventListener("apparel-search-open", onSearchOpen);
    cleanup(() => {
      window.removeEventListener("hashchange", applyHash);
      window.removeEventListener("select-category", onSelectCategory);
      window.removeEventListener("apparel-search", onExternalSearch);
      window.removeEventListener("apparel-search-commit", onSearchCommit);
      window.removeEventListener("apparel-search-open", onSearchOpen);
    });
  });

  // This component also renders the PDP route (see `isPdp`), so navigating back
  // from a product to /#<category> does NOT remount it: the mount-time applyHash()
  // above runs only once, and no `hashchange` fires on a path change — so the
  // breadcrumb's category was ignored and the grid stayed on "All" (with the
  // active pill stuck on the All tab). Apply the hash REACTIVELY by tracking the
  // location, so every SPA navigation that lands on the grid with a #category hash
  // selects and highlights exactly that category. Guarded to a #category hash, so
  // normal grid/search navigation never triggers it.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    const hash = track(() => loc.url.hash).replace("#", "");
    if (hash && HASH_TO_CAT[hash]) {
      activeCat.value = HASH_TO_CAT[hash];
      history.replaceState(null, "", loc.url.pathname);
      centerActiveTab();
    }
  });

  const doSearch = $(async (query: string) => {
    if (query.trim()) {
      activeCat.value = categoryForQuery(query, baseProducts.value);
      searchQuery.value = query.trim();
      // On a product page the grid isn't shown, so a committed search must go
      // back to the catalog to display results (otherwise it appears to hang).
      if (isPdp.value) {
        await nav("/");
        return;
      }
      scrollProductsBelowBar();
      // Committed search: bring the highlighted category's tab into view.
      centerActiveTab();
    } else {
      searchQuery.value = "";
    }
  });

  // "New Hire Kit" is always shown even before any products are tagged into it.
  const ALWAYS_SHOW = new Set(["All", "New Hire Kit"]);

  const visibleCategories = useComputed$(() => {
    if (isTech.value) return ["Work Wear"];
    // Electrical: show every category its products actually span (not limited to
    // the standard clothing tabs).
    if (isElectrical.value) {
      const order = ["Shirts", "Sweaters", "Pants", "Headwear", "Work Wear", "Jackets", "Polos", "Hats", "SWAG", "Flame Resistant"];
      const present = new Set(baseProducts.value.map((p) => p.category));
      const cats = order.filter((c) => present.has(c));
      for (const c of present) if (!cats.includes(c)) cats.push(c);
      return ["All", ...cats];
    }
    // Safety still hides empty categories; the clothing catalog shows its full
    // curated tab list regardless of current stock.
    if (isSafety.value) {
      const present = new Set(baseProducts.value.map((p) => p.category));
      return SAFETY_CATEGORIES.filter((c) => ALWAYS_SHOW.has(c) || present.has(c));
    }
    // Milestone Awards: no Office Welcome Kit tab.
    // Milestone Awards: no Office Welcome Kit tab; Sweaters (quarter-zips/hoodies)
    // gets its own tab right after Jackets.
    if (loginType.value === "gift") return GIFT_CATEGORIES;
    return CLOTHING_CATEGORIES;
  });

  // Publish the login-aware category list to the shell (SecondaryBarContext) so
  // the menu drawer's links stay in lockstep with the tab bar, with no second
  // hand-maintained list to fall out of sync.
  useTask$(({ track }) => {
    publishedCats.value = track(() => visibleCategories.value);
  });

  // SKU count per category (from the unfiltered base set) for the sidebar
  // count pills; "All" is the total.
  const categoryCounts = useComputed$(() => {
    const counts: Record<string, number> = { All: baseProducts.value.length };
    for (const p of baseProducts.value) counts[p.category] = (counts[p.category] ?? 0) + 1;
    return counts;
  });

  // Select a category from the desktop sidebar nav (no tab-strip centering — the
  // vertical list is always fully visible). Mirrors the horizontal tab onClick.
  const selectCat = $(async (cat: string) => {
    if (isSingleCat.value) return;
    window.dispatchEvent(new CustomEvent("apparel-search-clear"));
    searchOpen.value = false;
    searchQuery.value = "";
    if (isPdp.value) {
      // On a product page the grid isn't shown. Go to the catalog filtered to
      // this category — ProductCatalog stays mounted (shared shell), so setting
      // activeCat here carries the selection over to the grid.
      activeCat.value = cat;
      await nav("/");
      return;
    }
    if (activeCat.value === cat) { activeCat.value = "All"; scrollProductsBelowBar(); return; }
    activeCat.value = cat;
    scrollProductsBelowBar();
  });


  // Sidebar filters, tagged with the category they were set for — switching
  // category makes them stale (ignored) without needing a reset hook.
  const filters = useSignal<{ cat: string; genders: string[]; sizes: string[]; brands: string[] }>(
    { cat: "All", genders: [], sizes: [], brands: [] },
  );
  const effFilters = useComputed$(() =>
    filters.value.cat === activeCat.value
      ? filters.value
      : { cat: activeCat.value, genders: [], sizes: [], brands: [] },
  );
  // Facet options offered by the sidebar, from the selected category's
  // products (pre-filter, so picking one option doesn't hide its siblings).
  const facetOptions = useComputed$(() => {
    const inCat = activeCat.value === "All"
      ? baseProducts.value
      : baseProducts.value.filter((p) => p.category === activeCat.value);
    const genders = new Set(inCat.map(genderOf));
    const sizes = new Set(inCat.flatMap((p) => sizesOf(p)));
    const brands = new Set(inCat.map(brandOf).filter(Boolean) as string[]);
    // Letter sizes first (in range order), then numeric shoe sizes ascending.
    const shoeSizes = [...sizes]
      .filter((s) => !SIZE_ORDER.includes(s))
      .sort((x, y) => Number(x) - Number(y));
    // Headwear (Hats) and the Office/New Hire Kit have no gendered fit, so the
    // Fit facet is suppressed for those categories.
    const NO_FIT_CATS = new Set(["Hats", "New Hire Kit"]);
    return {
      // Gift and Service portals: no "Unisex" option under Fit (Men / Women only).
      genders: NO_FIT_CATS.has(activeCat.value) ? [] : GENDER_ORDER.filter((g) => genders.has(g) && !(g === "Unisex" && (loginType.value === "gift" || loginType.value === "service"))),
      sizes: [...SIZE_ORDER.filter((s) => sizes.has(s)), ...shoeSizes],
      // Gift portal: brands listed alphabetically (others keep BRAND_LIST order).
      brands: loginType.value === "gift"
        ? BRAND_LIST.filter((b) => brands.has(b)).sort((a, b) => a.localeCompare(b))
        : BRAND_LIST.filter((b) => brands.has(b)),
    };
  });

  const filtered = useComputed$(() => {
    const products = baseProducts.value;
    const f = effFilters.value;
    const applyFacets = (list: Product[]) => {
      let out = list;
      if (f.genders.length) out = out.filter((p) => f.genders.includes(genderOf(p)));
      if (f.sizes.length) out = out.filter((p) => sizesOf(p).some((s) => f.sizes.includes(s)));
      if (f.brands.length) out = out.filter((p) => f.brands.includes(brandOf(p) || ""));
      return out;
    };

    if (searchQuery.value) {
      const q = searchQuery.value.toLowerCase();
      return applyFacets(products.filter((p) => matchesQuery(p, q)));
    }

    if (activeCat.value !== "All") {
      return applyFacets(products.filter((p) => p.category === activeCat.value));
    }

    return applyFacets(products);
  });

  // Gift portal: right after a fresh login, a silver light travels once around
  // the MILESTONE AWARDS banner's frame (same sheen as the Add to Cart button).
  // Login sets the pending flag; it plays when the login overlay has gone (the
  // "gift-sheen" event), or on mount if the page loaded fresh after login.
  useVisibleTask$(({ cleanup }) => {
    if (loginType.value !== "gift") return;
    let tid: ReturnType<typeof setTimeout> | undefined;
    const play = () => {
      try {
        if (sessionStorage.getItem("gift-sheen-pending") !== "1") return;
        sessionStorage.removeItem("gift-sheen-pending");
      } catch { return; }
      const head = document.querySelector<HTMLElement>(".home-catalog__filters .home-catalog__catnav-head");
      if (!head) return;
      head.classList.remove("gift-sheen");
      void head.offsetWidth; // restart the animation
      head.classList.add("gift-sheen");
      tid = setTimeout(() => head.classList.remove("gift-sheen"), 3400); // 0.35s delay + 2.8s run
    };
    if (!document.querySelector(".login-modal__form")) tid = setTimeout(play, 350);
    window.addEventListener("gift-sheen", play);
    cleanup(() => { window.removeEventListener("gift-sheen", play); if (tid) clearTimeout(tid); });
  });

  // Gift portal, desktop: the sidebar sticks under the header at one screen
  // tall, but a sticky box can't run past the bottom of its grid row — so as the
  // footer came up (or on a short category) the whole sidebar, heading and all,
  // scrolled away. Instead, shrink it to end where the catalog ends: the
  // MILESTONE AWARDS heading stays pinned and only Check Balance rides up.
  useVisibleTask$(({ cleanup }) => {
    if (loginType.value !== "gift") return;
    // The sidebar's vertical spacing scales by --gk (1 = normal, down to K_MIN)
    // so its contents always fit the height available — on a short monitor, or
    // as the sidebar shortens when the footer comes in — with no scrollbar.
    // Content height is linear in --gk, so it's measured at k=0 and k=1 (only
    // when the contents or width change) and each fit is then just arithmetic.
    // Past the tightest spacing (short laptop screens), the sidebar's text and
    // icons scale down too, by --gf (1 down to F_MIN).
    const K_MIN = 0.25, F_MIN = 0.82;
    let h0 = 0, h1 = 0, hK = 0, hF = 0, measured = false;
    const measure = (aside: HTMLElement) => {
      aside.classList.add("gift-side--measure"); // natural height: no fixed height, no auto gap
      aside.style.setProperty("--gf", "1");
      aside.style.setProperty("--gk", "0"); h0 = aside.offsetHeight;
      aside.style.setProperty("--gk", "1"); h1 = aside.offsetHeight;
      aside.style.setProperty("--gk", String(K_MIN)); hK = aside.offsetHeight;
      aside.style.setProperty("--gf", String(F_MIN)); hF = aside.offsetHeight;
      aside.classList.remove("gift-side--measure");
      measured = true;
    };
    const fit = () => {
      const aside = document.querySelector<HTMLElement>(".home-catalog__filters");
      const inner = aside?.parentElement;
      if (!aside || !inner) return;
      if (window.innerWidth < 1000) {
        aside.style.removeProperty("--gift-side-h"); aside.style.removeProperty("--gk"); aside.style.removeProperty("--gf");
        aside.classList.remove("gift-side--overflow"); return;
      }
      if (!measured) measure(aside);
      const top = parseFloat(getComputedStyle(aside).top) || 72;
      const full = window.innerHeight - top;
      // End where the PRODUCT GRID ends (not the row, which this sidebar itself
      // props open): on a short category the footer then comes up to hug the
      // grid (it reserves two rows), and Check Balance rides up with it.
      const gridEl = inner.querySelector<HTMLElement>(":scope > .apparel-grid");
      const room = (gridEl ? gridEl.getBoundingClientRect().bottom : inner.getBoundingClientRect().bottom) - top;
      const h = Math.max(240, Math.min(full, room));
      aside.style.setProperty("--gift-side-h", `${h}px`);
      const k = h1 > h0 ? Math.min(1, (h - h0) / (h1 - h0)) : 1;
      aside.style.setProperty("--gk", `${Math.max(K_MIN, k).toFixed(3)}`);
      let f = 1;
      // (-4px: text height isn't perfectly linear in font size, so keep a small margin)
      if (k < K_MIN && hK > hF) f = Math.max(F_MIN, 1 - ((hK - (h - 4)) / (hK - hF)) * (1 - F_MIN));
      aside.style.setProperty("--gf", f.toFixed(3));
      // Only if even the smallest spacing and text can't fit, allow scrolling.
      aside.classList.toggle("gift-side--overflow", k < K_MIN && h < hF - 0.5);
    };
    const remeasure = () => { measured = false; fit(); };
    fit();
    window.addEventListener("scroll", fit, { passive: true });
    window.addEventListener("resize", remeasure);
    // Switching category/filters changes the grid's height without a scroll.
    const ro = new ResizeObserver(fit);
    const grid = document.querySelector(".home-catalog__inner");
    if (grid) ro.observe(grid);
    const pgrid = document.querySelector(".home-catalog .apparel-grid");
    if (pgrid) ro.observe(pgrid);
    // ...and the sidebar's own contents (brand list, balance result, Clear).
    const aside0 = document.querySelector(".home-catalog__filters");
    const mo = new MutationObserver(remeasure);
    if (aside0) mo.observe(aside0, { childList: true, subtree: true });
    if (document.fonts) document.fonts.ready.then(remeasure).catch(() => {});
    cleanup(() => {
      ro.disconnect(); mo.disconnect();
      window.removeEventListener("scroll", fit);
      window.removeEventListener("resize", remeasure);
    });
  });

  return (
    <section class={`home-catalog ${isElectrical.value ? "home-catalog--electrical" : ""} ${cls || ""}`}>
      <div
        class="home-catalog__inner"
        onClick$={(e) => {
          // Electrical product page: a click anywhere away from the product
          // itself (photo column or details panel) — the branding panel, the
          // grey space around/under the product — goes back to the kit. Links,
          // buttons and form controls keep their own behaviour.
          if (loginType.value !== "electrical" || !isPdp.value) return;
          const t = e.target as HTMLElement;
          if (t.closest("a, button, select, input, textarea, label, .product-image-row, .product-modal__details")) return;
          nav("/");
        }}
      >
        <div class={`home-catalog__header ${tabsAtEnd.value ? "home-catalog__header--tabs-end" : ""}`}>
          <h2 class="home-catalog__title">{t(loginType.value === "gift" ? "nav.milestone" : "nav.apparel", locale.value)}</h2>
          {/* Catalog/list view mode removed — the gallery grid only. */}
          <div class="home-catalog__sidebar-search">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>
            <input
              type="text"
              class="apparel-titlebar__search-input"
              placeholder=""
              aria-label="Search apparel"
              value={searchQuery.value}
              onInput$={(_, el) => { searchQuery.value = el.value; if (!isPdp.value) activeCat.value = categoryForQuery(el.value, baseProducts.value); }}
              onKeyDown$={(e) => { if (e.key === "Enter") doSearch(searchQuery.value); }}
              onBlur$={() => doSearch(searchQuery.value)}
            />
          </div>
          <div
            class="home-catalog__tabs"
            onScroll$={(_, el) => {
              tabsAtEnd.value = el.scrollLeft + el.clientWidth >= el.scrollWidth - 4;
            }}
          >
            {visibleCategories.value.map((cat) => (
              <button
                key={cat}
                class={`apparel-titlebar__tab ${isSingleCat.value || activeCat.value === cat ? "active" : ""}`}
                onClick$={(_, el) => {
                  if (isSingleCat.value) return;
                  // Center the tapped tab in the scrollable strip so an
                  // edge tap reveals the neighboring categories (no-op when
                  // the strip doesn't overflow, e.g. desktop).
                  el.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
                  // Changing category clears + exits the search (header + tab bar).
                  window.dispatchEvent(new CustomEvent("apparel-search-clear"));
                  searchOpen.value = false;
                  if (activeCat.value === cat) { activeCat.value = "All"; searchQuery.value = ""; scrollProductsBelowBar(); return; }
                  activeCat.value = cat;
                  searchQuery.value = "";
                  scrollProductsBelowBar();
                }}
              >
                <span class="apparel-titlebar__tab-icon" dangerouslySetInnerHTML={CATEGORY_ICONS[cat]} />
                {cat === "All" ? t("apparel.all", locale.value) : (
                  <>
                    <span class="apparel-titlebar__tab-short">{portalCatKey(loginType.value, cat) ? t(portalCatKey(loginType.value, cat) as any, locale.value) : categoryLabel(cat, locale.value)}</span>
                    {/* Tablet-only label: shorter for "New Hire Kit" (Office Kit)
                        so it fits the tablet tab row; same as short elsewhere. */}
                    <span class="apparel-titlebar__tab-tablet">{portalCatKey(loginType.value, cat) ? t(portalCatKey(loginType.value, cat) as any, locale.value) : categoryLabel(cat, locale.value)}</span>
                    <span class="apparel-titlebar__tab-full">{portalCatKey(loginType.value, cat) ? t(portalCatKey(loginType.value, cat) as any, locale.value) : FULL_CAT_KEYS[cat] ? t(FULL_CAT_KEYS[cat] as any, locale.value) : categoryLabel(cat, locale.value)}</span>
                  </>
                )}
              </button>
            ))}
          </div>
          <div class="home-catalog__right">
            <div class="apparel-titlebar__search home-catalog__search-desktop">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>
              <input
                type="text"
                class="apparel-titlebar__search-input"
                placeholder=""
                aria-label="Search apparel"
                value={searchQuery.value}
                onInput$={(_, el) => { searchQuery.value = el.value; if (!isPdp.value) activeCat.value = categoryForQuery(el.value, baseProducts.value); }}
                onKeyDown$={(e) => { if (e.key === "Enter") doSearch(searchQuery.value); }}
                onBlur$={() => doSearch(searchQuery.value)}
              />
            </div>
            {/* Tablet column-count toggle. The mobile/tablet search input now
                lives in the site header (see layout.tsx) so it no longer
                crowds the category tab strip. */}
            {/* Tablet list/catalog view toggle removed — gallery grid only. */}
            {/* Tablet: search icon opens a field over the tab bar, so search no
                longer needs a slot in the site header. */}
            <button class="apparel-titlebar__action apparel-titlebar__action--tabbar-search" aria-label="Search" onClick$={() => (searchOpen.value = true)}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>
            </button>
          </div>
          {searchOpen.value && (
            <div class="home-catalog__tabbar-search">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/></svg>
              <input
                type="text"
                class="apparel-titlebar__search-input"
                placeholder=""
                aria-label="Search apparel"
                value={searchQuery.value}
                onInput$={(_, el) => { searchQuery.value = el.value; if (!isPdp.value) activeCat.value = categoryForQuery(el.value, baseProducts.value); }}
                onKeyDown$={(e) => { if (e.key === "Enter") doSearch(searchQuery.value); if (e.key === "Escape") { searchQuery.value = ""; searchOpen.value = false; } }}
              />
              <button class="home-catalog__tabbar-search-close" aria-label="Close search" onClick$={() => { doSearch(searchQuery.value); searchOpen.value = false; }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6L6 18"/><path d="M6 6l12 12"/></svg>
              </button>
            </div>
          )}
          {/* Mobile/tablet: the white stroke cut across the sign at the tab
              bar's bottom edge, matching the one under the header bar. Both of
              this element's pseudos are taken by the scroll cue, so the stroke
              needs its own node. */}
          <span class="home-catalog__seam" aria-hidden="true" />
        </div>
        {/* Electrical (desktop + wide tablets): branding panel instead of the filter sidebar, on the gallery and product pages. */}
        {loginType.value === "electrical" && <ElectricalBrandPanel />}
        <aside
          class={`home-catalog__filters${isPdp.value ? " home-catalog__filters--pdp-back" : ""}`}
          aria-label="Filter products"
          onClick$={() => {
            // On a product page the sidebar has no grid to filter, so any click
            // in it returns to the catalog (SPA nav keeps the shell mounted).
            if (isPdp.value) nav("/");
          }}
        >
          {/* Desktop category nav — the collection titles moved out of the
              horizontal tab strip into a vertical sidebar list (sm-style), each
              with a SKU count pill. The tab strip stays for mobile/tablet. */}
          {!isSingleCat.value && (
            <nav class="home-catalog__catnav" aria-label="Collections">
              <div class={`home-catalog__catnav-head${loginType.value === "service" ? " home-catalog__catnav-head--service" : ""}`}>
                <div class="home-catalog__catnav-title">{isElectrical.value ? t("login.portal.electrical", locale.value) : loginType.value === "gift" ? (locale.value === "fr" ? "Récompenses d’étape" : "Milestone Awards") : loginType.value === "service" ? "Service" : isSafety.value ? `${t("filter.collections", locale.value)} - HVAC` : t("filter.collections", locale.value)}</div>
                {loginType.value === "gift" && (
                  <svg class="gift-side__trophy" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
                    <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
                    <path d="M4 22h16" />
                    <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
                    <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
                    <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
                  </svg>
                )}
              </div>
              {visibleCategories.value.map((cat) => (
                <button
                  key={cat}
                  class={`home-catalog__catnav-item ${activeCat.value === cat ? "active" : ""}`}
                  onClick$={() => selectCat(cat)}
                >
                  <span class="home-catalog__catnav-icon" dangerouslySetInnerHTML={CATEGORY_ICONS[cat]} />
                  <span class="home-catalog__catnav-label">
                    {cat === "All"
                      ? t("apparel.all", locale.value)
                      : (portalCatKey(loginType.value, cat) ? t(portalCatKey(loginType.value, cat) as any, locale.value) : FULL_CAT_KEYS[cat] ? t(FULL_CAT_KEYS[cat] as any, locale.value) : categoryLabel(cat, locale.value))}
                  </span>
                  <span class="home-catalog__catnav-count">{categoryCounts.value[cat] ?? 0}</span>
                </button>
              ))}
            </nav>
          )}
          {SHOW_FIT_FACET && !isPdp.value && !isElectrical.value && facetOptions.value.genders.length >= 1 && (
            <div class="home-catalog__filter-group">
              <div class="home-catalog__filter-title">{t("filter.fit", locale.value)}</div>
              {facetOptions.value.genders.map((g) => (
                <button
                  key={g}
                  class={`home-catalog__filter-opt ${effFilters.value.genders.includes(g) ? "active" : ""}`}
                  onClick$={() => {
                    const f = effFilters.value;
                    filters.value = {
                      ...f,
                      genders: f.genders.includes(g) ? f.genders.filter((x) => x !== g) : [...f.genders, g],
                    };
                    scrollProductsBelowBar();
                  }}
                >
                  <span class="home-catalog__filter-check" />
                  {t(`fit.${g.toLowerCase()}` as any, locale.value)}
                </button>
              ))}
            </div>
          )}
          {!isPdp.value && facetOptions.value.brands.length >= 1 && (
            <div class="home-catalog__filter-group">
              <div class="home-catalog__filter-title">{t("filter.brand", locale.value)}</div>
              {facetOptions.value.brands.map((b) => (
                <button
                  key={b}
                  class={`home-catalog__filter-opt ${effFilters.value.brands.includes(b) ? "active" : ""}`}
                  onClick$={() => {
                    const f = effFilters.value;
                    filters.value = {
                      ...f,
                      brands: f.brands.includes(b) ? f.brands.filter((x) => x !== b) : [...f.brands, b],
                    };
                    scrollProductsBelowBar();
                  }}
                >
                  <span class="home-catalog__filter-check" />
                  {b}
                </button>
              ))}
            </div>
          )}
          {!isPdp.value && (effFilters.value.genders.length > 0 || effFilters.value.sizes.length > 0 || effFilters.value.brands.length > 0) && (
            <button
              class="home-catalog__filter-clear"
              onClick$={() => {
                filters.value = { cat: activeCat.value, genders: [], sizes: [], brands: [] };
                scrollProductsBelowBar();
              }}
            >
              {t("filter.clear", locale.value)}
            </button>
          )}
          {loginType.value === "gift" && <GiftBalanceCheck />}
        </aside>
        {isPdp.value ? (
          <div
            class="home-catalog__pdp-main"
            onClick$={(e, el) => {
              // Clicking the empty gutter/margin around the detail panel returns
              // to the catalog. Only the structural containers' own areas count
              // (this column's gutter, or the .apparel-catalog padding/backdrop),
              // never the panel content, breadcrumb, or related-item links inside.
              const t = e.target as HTMLElement;
              if (t === el || t.classList.contains("apparel-catalog")) nav("/");
            }}
          >
            <Slot />
          </div>
        ) : (
          loginType.value === "electrical" ? (
            /* Electrical: the gallery is the kit order form (sizes on each card,
               inline details, one sticky Add Kit button). */
            <KitBuilder />
          ) : (
          <div class={`apparel-grid ${denseGrid.value ? "apparel-grid--dense" : ""} ${tabletCols.value === "list" ? "apparel-grid--list" : `apparel-grid--cols-${tabletCols.value}`}`}>
            {filtered.value.map((item, i) => (
              <ProductCard key={item.sku} item={item} sku={item.sku} index={i} />
            ))}
          </div>
          )
        )}
      </div>
    </section>
  );
});
