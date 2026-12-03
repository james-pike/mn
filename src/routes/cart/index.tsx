/**
 * Checkout page. This is the "details" step that used to live inside the cart
 * drawer, lifted onto its own route so it's a real, linkable URL (the standard
 * ecommerce mini-cart → checkout-page flow). The design is unchanged: it reuses
 * the exact drawer markup and classes (.drawer.cart-drawer / .checkout-modal__*
 * / .cart-drawer__*), so it renders pixel-identical to the old drawer step.
 *
 * The cart itself stays a slide-in drawer in the layout; its "Checkout" button
 * now navigates here. Payment is purchase-order only (no Stripe / gift card),
 * matching the rest of mn2.
 */
import { component$, useSignal, useStore, useComputed$, useContext, useVisibleTask$, useTask$, $ } from "@builder.io/qwik";
import { Link, useNavigate, useLocation } from "@builder.io/qwik-city";
import type { DocumentHead } from "@builder.io/qwik-city";
import { Modal, Collapsible } from "@qwik-ui/headless";
import { LocaleContext, t } from "../../i18n";
import { colorName } from "../apparel/products";
import { LoginTypeContext, useSubmitOrder, checkGiftCardBalance, useAuthCheck } from "../layout";
import { hidesPrices, poOptional, kitMissing, fixedQtyFor, ELECTRICAL_SHIP_TO, ELECTRICAL_SUMMARY_ORDER } from "../../lib/lineup";
import { ElectricalBrandPanel } from "../../components/kit-panel/kit-panel";

// Provincial tax rates — mirrors the layout's table so the checkout total can
// update live as soon as a province is picked (the server re-derives it too).
const PROVINCE_TAX: Record<string, number> = {
  AB: 0.05, BC: 0.12, MB: 0.12, NB: 0.15, NL: 0.15,
  NS: 0.14, ON: 0.13, PE: 0.15, QC: 0.14975, SK: 0.11,
};
const taxRateFor = (code: string): number | undefined => PROVINCE_TAX[code];

function stripColorSuffix(name: string): string {
  const i = name.lastIndexOf(" - ");
  return i > -1 ? name.slice(0, i) : name;
}

interface CartItem {
  name: string;
  sku: string;
  category: string;
  size: string;
  color: string;
  quantity: number;
  price: number;
  img: string;
  waist?: string;
  length?: string;
  variant?: string;
  code?: string;
}

export default component$(() => {
  const nav = useNavigate();
  const locale = useContext(LocaleContext);
  const loginType = useContext(LoginTypeContext);
  const orderAction = useSubmitOrder();

  const cart = useStore<{ items: CartItem[] }>({ items: [] });
  const cartHydrated = useSignal(false);

  const summaryOpen = useSignal(true);
  // Phones + tablets: two steps on two routes — /cart (the cart, with a
  // Checkout button) and /checkout (the form, summary collapsed above it).
  // Desktop shows both side by side on either route. Same page component.
  // (Stripe's /checkout/success and /checkout/cancelled are separate pages.)
  const loc = useLocation();
  const onCheckoutRoute = useComputed$(() => /^\/checkout\/?$/.test(loc.url.pathname));
  // The order summary is open — except on the phone / tablet checkout step,
  // where it collapses above the form. Follows the route (no reload between).
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track }) => {
    const onCheckout = track(() => onCheckoutRoute.value);
    summaryOpen.value = !(onCheckout && window.innerWidth < 1000);
  });
  const formError = useSignal("");
  // Per-field validation messages, shown on each field's label line (not one
  // message at the bottom). Keys: firstName lastName email phone address city
  // province postal po. Cleared as the field is edited.
  const fe = useStore<Record<string, string>>({});
  const formTouched = useSignal(false);
  const submitting = useSignal(false);
  const orderSubmitted = useSignal(false);
  const orderNum = useSignal("");
  // Server/submission failure (DB, network) shown in a prominent modal — as
  // visible as the success modal — separate from inline field-validation.
  const serverError = useSignal("");
  const showError = useSignal(false);
  // One stable idempotency key per checkout visit — shared across all retries
  // so a re-submit can never create a duplicate order (server dedupes on it).
  const idempotencyKey = useSignal("");

  const empFirstName = useSignal("");
  const empLastName = useSignal("");
  const empEmail = useSignal("");
  const empPhone = useSignal("");
  const empDept = useSignal("");
  // Electrical ships every order to one fixed address (lib/lineup.ts).
  const fixedShip = loginType.value === "electrical" ? ELECTRICAL_SHIP_TO : null;
  const empProvince = useSignal(fixedShip?.province ?? "");
  const empAddress1 = useSignal(fixedShip?.address1 ?? "");
  const empCity = useSignal(fixedShip?.city ?? "");
  const empPostal = useSignal(fixedShip?.postal ?? "");
  const empPO = useSignal("");

  // Gift login: a sister site-style payment — gift card, gift card + credit card
  // (Stripe covers the balance), credit card, or PO. Other logins stay PO-only.
  const isGift = loginType.value === "gift";
  const payMethod = useSignal<"po" | "giftcard" | "giftcard_card" | "card">(isGift ? "giftcard" : "po");
  const giftCode = useSignal("");
  const giftBalance = useSignal<number | null>(null); // null = not yet checked
  const giftChecking = useSignal(false);
  const giftError = useSignal("");
  // Gift portal: the applied card has a holder name on file (name fields hidden).
  const giftHolder = useSignal(false);
  const usesGift = useComputed$(() => payMethod.value === "giftcard" || payMethod.value === "giftcard_card");
  const checkGiftCard = $(async () => {
    giftError.value = "";
    if (!giftCode.value.trim()) { giftError.value = t("pay.gift.enter", locale.value); return; }
    giftChecking.value = true;
    try {
      const v = await checkGiftCardBalance(giftCode.value.trim());
      if (v?.valid) {
        giftBalance.value = Number(v.balance) || 0;
        try { sessionStorage.setItem("mn_gift_code", giftCode.value.trim()); } catch { /* ignore */ }
        // The card carries its holder's name — fill it in (no name fields then).
        giftHolder.value = !!(v.firstName || v.lastName);
        empFirstName.value = v.firstName || "";
        empLastName.value = v.lastName || "";
      }
      else { giftBalance.value = null; giftError.value = t("pay.gift.invalid", locale.value); }
    } catch {
      giftBalance.value = null; giftError.value = t("pay.gift.invalid", locale.value);
    } finally { giftChecking.value = false; }
  });
  // Gift portal: a code already checked in the sidebar (this tab) is filled in and
  // applied, so the holder's name and balance are ready without retyping.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(() => {
    if (!isGift || giftCode.value) return;
    let saved = "";
    try { saved = sessionStorage.getItem("mn_gift_code") || ""; } catch { /* ignore */ }
    if (!saved) return;
    giftCode.value = saved;
    checkGiftCard();
  });

  const cartCount = useComputed$(() => cart.items.reduce((sum, i) => sum + i.quantity, 0));
  const subtotal = useComputed$(() => cart.items.reduce((sum, i) => sum + (Number(i.price) || 0) * i.quantity, 0));
  const taxRate = useComputed$(() => taxRateFor(empProvince.value));
  const taxAmount = useComputed$(() => (taxRate.value === undefined ? undefined : subtotal.value * taxRate.value));
  const orderTotal = useComputed$(() => subtotal.value + (taxAmount.value ?? 0));
  // Gift card: how much it covers, what's left for a credit card, and what
  // stays on the card afterwards.
  const giftCovers = useComputed$(() => (giftBalance.value == null ? 0 : Math.min(giftBalance.value, orderTotal.value)));
  const giftRemaining = useComputed$(() => Math.max(0, +(orderTotal.value - giftCovers.value).toFixed(2)));
  const giftLeftover = useComputed$(() => Math.max(0, +((giftBalance.value ?? 0) - giftCovers.value).toFixed(2)));
  // Gift portal payment: gift card only, plus "gift card + credit card" ONLY once
  // an applied card falls short of the total (no credit-card-only option). Keep
  // the selection valid as the balance / total (province tax) changes: short →
  // gift + card, covered → gift card.
  const giftShort = useComputed$(() => giftBalance.value != null && giftRemaining.value > 0);
  useTask$(({ track }) => {
    const short = track(() => giftShort.value);
    if (!isGift) return;
    payMethod.value = short ? "giftcard_card" : "giftcard";
  });
  const goesToCard = useComputed$(() => payMethod.value === "card" || (payMethod.value === "giftcard_card" && giftRemaining.value > 0));
  const taxLabel = useComputed$(() => {
    if (taxRate.value === undefined) return t("cart.invoice.tax", locale.value);
    const pct = +(taxRate.value * 100).toFixed(3);
    return `${t("cart.invoice.tax", locale.value)} (${empProvince.value} ${pct}%)`;
  });
  // Every required field filled IN CORRECTLY (email / phone / postal format too)
  // — drives the grey Place Order button; it turns green once this is true.
  const emailBad = useComputed$(() => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(empEmail.value.trim()));
  const phoneBad = useComputed$(() => {
    const pd = empPhone.value.replace(/[^\d]/g, "");
    return pd.length < 10 || pd.length > 15 || !/^[\d\s+()\-.]+$/.test(empPhone.value.trim());
  });
  const postalBad = useComputed$(() => !fixedShip && !/^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/.test(empPostal.value.trim()));
  const canPlaceOrder = useComputed$(() => {
    if (emailBad.value || phoneBad.value || postalBad.value) return false;
    if (!empFirstName.value.trim() || !empLastName.value.trim() || !empEmail.value.trim()
        || !empPhone.value.trim() || !empProvince.value) return false;
    if (!empAddress1.value.trim() || !empCity.value.trim() || (!empPostal.value.trim() && !fixedShip)) return false;
    if (payMethod.value === "po" && !empPO.value.trim() && !poOptional(loginType.value)) return false;
    if ((usesGift.value || isGift) && giftBalance.value == null) return false; // card not applied yet (gift: it's the employee's ID)
    if (payMethod.value === "giftcard" && giftRemaining.value > 0) return false; // gift doesn't cover it
    if (kitMissing(loginType.value, cart.items.map((i: any) => i.sku)).length) return false; // Electrical: full kit only
    return true;
  });
  // The order button is clickable whenever the only things missing are form
  // fields — clicking then flags each blank/invalid field right on the field
  // (submitOrder's checks). Non-field blockers still disable it.
  const canTryOrder = useComputed$(() => {
    if ((usesGift.value || isGift) && giftBalance.value == null) return false;
    if (payMethod.value === "giftcard" && giftRemaining.value > 0) return false;
    if (kitMissing(loginType.value, cart.items.map((i: any) => i.sku)).length) return false;
    return true;
  });

  // Load the cart from localStorage (the drawer writes it there) and stay in
  // sync with add/remove events fired elsewhere in the app.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    const loadCart = () => {
      try {
        const saved = localStorage.getItem(`ce_cart_mn_${loginType.value || "clothing"}`);
        cart.items = saved ? (JSON.parse(saved) as CartItem[]) : [];
        // Electrical: kit lines always carry the current fixed quantities.
        for (const it of cart.items as any[]) { const fq = fixedQtyFor(loginType.value, it.sku); if (fq) it.quantity = fq; }
      } catch {
        cart.items = [];
      }
      cartHydrated.value = true;
    };
    loadCart();
    // The order summary is the cart, so it starts open on every screen size.
    window.addEventListener("cart-updated", loadCart);
    cleanup(() => window.removeEventListener("cart-updated", loadCart));
  });

  // The cart and checkout are one page — the order summary is the cart (change
  // quantity / remove), so there's no separate cart drawer step. (Electrical's
  // fixed kit isn't editable.)
  // Writes the same localStorage cart the layout reads, then tells it to reload.
  const updateQty = $((index: number, delta: number) => {
    const items = cart.items.slice();
    const it = items[index];
    if (!it) return;
    const q = it.quantity + delta;
    const next = q < 1 ? items.filter((_, i) => i !== index) : items.map((x, i) => (i === index ? { ...x, quantity: q } : x));
    cart.items = next;
    try {
      localStorage.setItem(`ce_cart_mn_${loginType.value || "clothing"}`, JSON.stringify(next));
      document.cookie = `ce_cart_count=${next.reduce((n, x) => n + x.quantity, 0)};path=/;max-age=31536000`;
    } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent("cart-updated"));
  });

  // Mint one idempotency key for this checkout visit (client-side only, so SSR
  // and client agree). Retries reuse it; a fresh visit gets a fresh key.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(() => {
    if (idempotencyKey.value) return;
    try {
      idempotencyKey.value = crypto.randomUUID();
    } catch {
      idempotencyKey.value = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    }
  });

  const submitOrder = $(async () => {
    if (!canTryOrder.value || submitting.value) return;
    // TEST-SELF typed in the PO or Email box: fill every empty field with working
    // test data, send the confirmation to the tester, and mark the order TEST-SELF
    // (the server then leaves staff off the email) — a test order in one step.
    if ([empPO.value, empEmail.value].some((v) => v.trim().toUpperCase() === "TEST-SELF")) {
      if (!empFirstName.value.trim()) empFirstName.value = "Test";
      if (!empLastName.value.trim()) empLastName.value = "Self";
      if (!empEmail.value.trim() || empEmail.value.trim().toUpperCase() === "TEST-SELF") empEmail.value = "jamesandrewpike@gmail.com";
      if (!empPhone.value.trim()) empPhone.value = "613-555-0100";
      if (!empAddress1.value.trim()) empAddress1.value = "123 Test Street";
      if (!empCity.value.trim()) empCity.value = "Ottawa";
      if (!empProvince.value) empProvince.value = "ON";
      if (!empPostal.value.trim()) empPostal.value = "K1A 0B1";
      empPO.value = "TEST-SELF";
      // Let the derived "all fields valid" check catch up with the filled values.
      for (let i = 0; i < 20 && !canPlaceOrder.value; i++) await new Promise((r) => setTimeout(r, 25));
    }
    formTouched.value = true;
    // Check every field and report each problem ON that field (red, with a short
    // note), plus "Please enter required fields" by the button.
    const fr = locale.value === "fr";
    const req = fr ? "Obligatoire" : "Required";
    const errs: Record<string, string> = {};
    if (!empFirstName.value.trim()) errs.firstName = req;
    if (!empLastName.value.trim()) errs.lastName = req;
    if (!fixedShip) {
      if (!empAddress1.value.trim()) errs.address = req;
      if (!empCity.value.trim()) errs.city = req;
      if (!empProvince.value) errs.province = req;
      if (!empPostal.value.trim()) errs.postal = req;
      else if (!/^[A-Za-z]\d[A-Za-z][ -]?\d[A-Za-z]\d$/.test(empPostal.value.trim())) errs.postal = fr ? "Format : A1A 1A1" : "Use format A1A 1A1";
    }
    if (!empEmail.value.trim()) errs.email = req;
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(empEmail.value.trim())) errs.email = fr ? "Courriel invalide" : "Enter a valid email";
    const phoneDigits = empPhone.value.replace(/[^\d]/g, "");
    if (!empPhone.value.trim()) errs.phone = req;
    else if (phoneDigits.length < 10 || phoneDigits.length > 15 || !/^[\d\s+()\-.]+$/.test(empPhone.value.trim())) errs.phone = fr ? "Numéro invalide" : "Enter a valid phone number";
    if (payMethod.value === "po" && !empPO.value && !poOptional(loginType.value)) errs.po = req;
    for (const k of Object.keys(fe)) delete fe[k];
    Object.assign(fe, errs);
    if (Object.keys(errs).length) {
      formError.value = t("cart.error.required", locale.value);
      // Bring the first problem into view.
      requestAnimationFrame(() => document.querySelector(".checkout-modal__field--error")?.scrollIntoView({ behavior: "smooth", block: "center" }));
      return;
    }
    formError.value = "";

    // Guarantee a key even if the mount task hasn't run yet.
    if (!idempotencyKey.value) {
      try {
        idempotencyKey.value = crypto.randomUUID();
      } catch {
        idempotencyKey.value = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      }
    }

    const device: "mobile" | "tablet" | "desktop" = window.innerWidth <= 600 ? "mobile" : window.innerWidth <= 1024 ? "tablet" : "desktop";
    const orderData = {
      paymentMethod: payMethod.value,
      ...(usesGift.value || isGift ? { giftCardCode: giftCode.value.trim() } : {}),
      device,
      employee: {
        name: `${empFirstName.value} ${empLastName.value}`,
        email: empEmail.value,
        phone: empPhone.value,
        department: empDept.value,
        province: empProvince.value,
        address1: empAddress1.value,
        city: empCity.value,
        postal: empPostal.value,
        po: empPO.value,
      },
      items: cart.items.map((i: any) => ({
        name: i.name || "",
        sku: i.sku || "",
        color: i.color || "",
        size: i.size || "",
        quantity: Number(i.quantity) || 1,
        price: Number(i.price) || 0,
        ...(i.waist ? { waist: i.waist } : {}),
        ...(i.length ? { length: i.length } : {}),
        ...(i.variant ? { variant: i.variant } : {}),
        ...(i.logoPosition ? { logoPosition: i.logoPosition } : {}),
        ...(i.logoStyle ? { logoStyle: i.logoStyle } : {}),
        ...(i.code ? { code: i.code } : {}),
      })),
      date: new Date().toLocaleDateString("en-CA"),
      // Stable per-checkout key so retries can't create a duplicate order.
      idempotencyKey: idempotencyKey.value,
    };

    submitting.value = true;

    // Auto-retry until the order is confirmed placed, then surface a failure.
    // Both transient network drops and server-reported failures are retried —
    // safe because the idempotency key means a re-submit that already saved
    // just returns the same order rather than creating a second one. This
    // covers Turso cold starts and blips transparently while the spinner spins.
    const MAX_TRIES = 3;
    let v: any = null;
    let lastNetworkErr: any = null;
    for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
      try {
        const result = await orderAction.submit(orderData);
        v = result?.value ?? null;
        lastNetworkErr = null;
      } catch (err) {
        lastNetworkErr = err;
        v = null;
        console.error(`Order submit threw (attempt ${attempt}/${MAX_TRIES}):`, err);
      }
      // A card order answers with a Stripe link instead of success — also final.
      if (v?.success === true || v?.redirectUrl) break;
      console.error(`Order not confirmed (attempt ${attempt}/${MAX_TRIES}):`, v ?? lastNetworkErr);
      if (attempt < MAX_TRIES) await new Promise((r) => setTimeout(r, 1500 * attempt));
    }

    if (v?.success !== true && !v?.redirectUrl) {
      let msg = "";
      if (lastNetworkErr) {
        msg = (lastNetworkErr as Error)?.message || t("cart.error.network", locale.value);
      } else {
        msg = v?.message;
        if (!msg && v?.fieldErrors) {
          const flat: string[] = [];
          const walk = (obj: any) => {
            if (Array.isArray(obj)) flat.push(...obj.map(String));
            else if (obj && typeof obj === "object") Object.values(obj).forEach(walk);
          };
          walk(v.fieldErrors);
          msg = flat.join(", ");
        }
        if (!msg && v?.formErrors?.length) msg = v.formErrors.join(", ");
        msg = msg || t("cart.error.unconfirmed", locale.value);
      }
      serverError.value = msg;
      showError.value = true;
      console.error("Order submission failed after retries.");
      submitting.value = false;
      return;
    }

    // Card / gift + card (Gift login): the server created a Stripe Checkout
    // session — hand off to Stripe. The cart is cleared on return (success page).
    if (v?.redirectUrl) {
      window.location.href = v.redirectUrl;
      return;
    }

    // Order saved. Clear the cart, tell the rest of the app, and show the
    // confirmation.
    orderNum.value = v?.orderNumber || "";
    try {
      localStorage.removeItem(`ce_cart_mn_${loginType.value || "clothing"}`);
      document.cookie = "ce_cart_count=0;path=/;max-age=31536000";
    } catch { /* ignore */ }
    cart.items = [];
    window.dispatchEvent(new CustomEvent("cart-updated"));
    orderSubmitted.value = true;
    submitting.value = false;
  });

  const isEmpty = cartHydrated.value && cart.items.length === 0;

  // Desktop (every portal): when the checkout card's content is taller than the
  // card (short or zoomed-in windows), shrink the card's contents just enough to
  // fit — no scrolling. Uses CSS zoom on the card's children (the card keeps its
  // own size/position); never below 55%. Re-fits on resize and whenever the
  // content changes (gift card applied, errors shown, items added/removed).
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    let raf = 0;
    const fit = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const dr = document.querySelector(".checkout-page .drawer.cart-drawer") as HTMLElement | null;
        if (!dr) return;
        const kids = [...dr.children] as HTMLElement[];
        kids.forEach((k) => { k.style.removeProperty("zoom"); });
        if (window.innerWidth < 1000 || dr.querySelector(":scope > .cart-drawer__empty")) return;
        // Shrinking re-flows the text, so re-measure and tighten a few times.
        let z = 1;
        for (let i = 0; i < 8; i++) {
          const avail = dr.clientHeight, need = dr.scrollHeight;
          if (need <= avail + 1) break;
          z = Math.max(0.55, Math.floor(z * (avail / need) * 1000) / 1000 - 0.004);
          kids.forEach((k) => { k.style.setProperty("zoom", String(z)); });
          if (z <= 0.55) break;
        }
      });
    };
    fit();
    const ro = new ResizeObserver(fit);
    const watch = () => {
      ro.disconnect();
      const dr = document.querySelector(".checkout-page .drawer.cart-drawer");
      if (dr) { ro.observe(dr); [...dr.children].forEach((k) => ro.observe(k)); }
    };
    watch();
    const mo = new MutationObserver(() => { watch(); fit(); });
    const root = document.querySelector(".checkout-page");
    if (root) mo.observe(root, { childList: true, subtree: true });
    window.addEventListener("resize", fit);
    cleanup(() => { ro.disconnect(); mo.disconnect(); cancelAnimationFrame(raf); window.removeEventListener("resize", fit); });
  });

  // Electrical, tablets + phones: the checkout starts exactly where the header
  // ends (the header height differs by device), so nothing hides under it.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ cleanup }) => {
    if (loginType.value !== "electrical") return;
    const set = () => {
      const h = document.querySelector(".site-header") as HTMLElement | null;
      if (h) document.documentElement.style.setProperty("--mn-co-top", `${Math.round(h.getBoundingClientRect().bottom)}px`);
    };
    set();
    const ro = new ResizeObserver(set);
    const h = document.querySelector(".site-header");
    if (h) ro.observe(h);
    window.addEventListener("resize", set);
    cleanup(() => { ro.disconnect(); window.removeEventListener("resize", set); });
  });

  // Empty cart: clicking (or tapping) anywhere outside the "Your cart is empty"
  // box goes back to the shop, like the old cart drawer's click-away. The header
  // (its own buttons) is left alone.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    const empty = track(() => cartHydrated.value && cart.items.length === 0);
    track(() => orderSubmitted.value);
    if (!empty || orderSubmitted.value) return;
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest(".checkout-page") || t.closest(".cart-drawer__empty") || t.closest(".site-header")) return;
      nav("/");
    };
    window.addEventListener("click", onClick, true);
    cleanup(() => window.removeEventListener("click", onClick, true));
  });

  // Every portal: clicking (or tapping) anywhere outside the order-success card
  // closes it — the same as Home (back to the shop, with the now-empty cart).
  // A capture-phase window listener, because the modal stops click
  // propagation on its own (full-screen) dialog element.
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(({ track, cleanup }) => {
    track(() => orderSubmitted.value);
    if (!orderSubmitted.value) return;
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest("dialog") || t.closest(".order-confirm")) return;
      window.location.href = "/";
    };
    window.addEventListener("click", onClick, true);
    cleanup(() => window.removeEventListener("click", onClick, true));
  });

  return (
    <div class={`modal-overlay checkout-page checkout-page--${loginType.value || "service"} ${onCheckoutRoute.value || isGift ? "checkout-page--step-details" : "checkout-page--step-cart"}${isGift && !onCheckoutRoute.value ? " checkout-page--combined" : ""}`}>
      {/* Electrical (desktop): the branding panel stays on the left here too. */}
      {loginType.value === "electrical" && (
        <div class="home-catalog--electrical mn-checkout-panel">
          <ElectricalBrandPanel />
        </div>
      )}
      <div class="drawer cart-drawer">
        <div class="cart-drawer__site-header">
          <Link href="/" class="site-header__logo">
            <img src="/logo.png" alt="Modern Niagara" class="site-header__logo-img" width="200" height="200" loading="eager" decoding="sync" />
          </Link>
          <nav class="site-header__nav">
            <button class="cart-btn" onClick$={() => nav("/")}>
              <span class="cart-btn__label">{t("cart.mycart", locale.value)}</span>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6L6 18"/><path d="M6 6l12 12"/></svg>
            </button>
          </nav>
        </div>
        <div class="cart-drawer__header">
          <h2 class="cart-drawer__title">{t("cart.title", locale.value)} <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 002 1.61h9.72a2 2 0 002-1.61L23 6H6"/></svg></h2>
          <Link href="/" class="modal__close cart-drawer__close-desktop">x</Link>
        </div>
        {isEmpty ? (
          <div class="cart-drawer__empty">
            <p>{t("cart.empty", locale.value)}</p>
            <Link href="/" class="cart-drawer__back-link">{isGift ? (locale.value === "fr" ? "Retour aux récompenses" : "Back to Awards") : t(loginType.value === "electrical" ? "cart.backtokit" : "cart.backtoapparel", locale.value)}</Link>
          </div>
        ) : (
          <>
            {/* Gift portal: until a gift card is applied, only the code field shows —
                the address/contact fields and payment section stay hidden (CSS). */}
            <div class={`cart-drawer__details-step${isGift && giftBalance.value == null ? " cart-drawer__details-step--gift-locked" : ""}`}>
              {/* Electrical: "Back to FR Kit" above the order summary (no cart, so
                  no "Back to Cart"). */}
              {loginType.value === "electrical" && (
                <Link href="/" class="checkout-back-kit">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>
                  <span>{t("cart.backtokit", locale.value)}</span>
                </Link>
              )}
              {/* Electrical has no cart (no cart buttons anywhere), so no "Back to Cart". */}
              {isGift && (
                <Link href="/" class="cart-drawer__back-btn cart-drawer__back-btn--shop">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/></svg>
                  {locale.value === "fr" ? "Retour aux récompenses" : "Back to Awards"}
                </Link>
              )}
              {loginType.value !== "electrical" && !isGift && (
              <Link href="/" class="cart-drawer__back-btn cart-drawer__back-btn--shop">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/></svg>
                {locale.value === "fr" ? "Retour" : "Back"}
              </Link>
              )}
              {/* Phones + tablets, checkout step: back to the cart step (not Electrical:
                  its kit has no cart step). */}
              {loginType.value !== "electrical" && (
              <Link href="/cart/" class="cart-drawer__back-btn cart-drawer__back-btn--cart">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/></svg>
                {t("cart.backtocart", locale.value)}
              </Link>
              )}
              <Collapsible.Root class="cart-drawer__summary" bind:open={summaryOpen}>
                <Collapsible.Trigger class="cart-drawer__checkout-title">
                  {t("cart.ordersummary", locale.value)}{loginType.value !== "electrical" && <> — {cartCount.value} {cartCount.value !== 1 ? t("cart.items", locale.value) : t("cart.item", locale.value)}</>}
                </Collapsible.Trigger>
                <Collapsible.Content>
                  <div class="cart-drawer__summary-list">
                    {(loginType.value === "electrical"
                      ? [...cart.items].sort((a: any, b: any) => ELECTRICAL_SUMMARY_ORDER.indexOf(a.sku) - ELECTRICAL_SUMMARY_ORDER.indexOf(b.sku))
                      : cart.items).map((item, i) => loginType.value !== "electrical" ? (
                      <div key={`${item.name}-${item.size}-${item.color}`} class="cart-drawer__summary-item gift-line">
                        <Link href={item.sku ? `/${item.sku}/` : "/"} class="gift-line__img"><img src={item.img} alt="" width="56" height="56" /></Link>
                        <div class="gift-line__main">
                          <Link href={item.sku ? `/${item.sku}/` : "/"} class="gift-line__name">{stripColorSuffix(item.name)}</Link>
                          <div class="gift-line__meta">
                            {item.color && item.color.startsWith("#") && <span class="cart-drawer__summary-swatch" style={{ background: item.color }} aria-hidden="true" />}
                            {[item.color ? (item.color.startsWith("#") ? colorName(item.color, locale.value) : item.color) : "", item.size || ""].filter(Boolean).join(" / ")}
                          </div>
                        </div>
                        <div class="cart-table__qty-controls gift-line__qty">
                          <button type="button" class="cart-table__qty-btn" aria-label={`Decrease quantity of ${item.name}`} onClick$={() => updateQty(i, -1)}>-</button>
                          <span>{`${item.quantity}`}</span>
                          <button type="button" class="cart-table__qty-btn" aria-label={`Increase quantity of ${item.name}`} onClick$={() => updateQty(i, 1)}>+</button>
                        </div>
                        <span class="gift-line__price">{hidesPrices(loginType.value) ? "" : `$${(((Number(item.price) || 0) * item.quantity)).toFixed(2)}`}</span>
                        <button type="button" class="gift-line__remove" aria-label={`Remove ${item.name}`} title={locale.value === "fr" ? "Retirer" : "Remove"} onClick$={() => updateQty(i, -item.quantity)}>×</button>
                      </div>
                    ) : (
                      /* Electrical: the fixed kit — photo, name, colour / size and the
                         set quantity (not editable, no remove, no prices). */
                      <div key={`${item.name}-${item.size}`} class="cart-drawer__summary-item gift-line gift-line--fixed">
                        <span class="gift-line__img"><img src={item.img} alt="" width="56" height="56" /></span>
                        <div class="gift-line__main">
                          <span class="gift-line__name">{stripColorSuffix(item.name)}</span>
                          <div class="gift-line__meta">
                            {item.color && item.color.startsWith("#") && <span class="cart-drawer__summary-swatch" style={{ background: item.color }} aria-hidden="true" />}
                            {[item.color ? (item.color.startsWith("#") ? colorName(item.color, "en") : item.color) : "", item.size || ""].filter(Boolean).join(" / ")}
                          </div>
                        </div>
                        <span class="gift-line__fixed-qty">× {item.quantity}</span>
                      </div>
                    ))}
                    {!hidesPrices(loginType.value) && (
                      <>
                        <div class="cart-drawer__summary-item cart-drawer__summary-total">
                          <span>{t("cart.invoice.subtotal", locale.value)}</span>
                          <span>${subtotal.value.toFixed(2)}</span>
                        </div>
                        {empProvince.value ? (
                          <>
                            <div class="cart-drawer__summary-item">
                              <span>{taxLabel.value}</span>
                              <span>${(taxAmount.value ?? 0).toFixed(2)}</span>
                            </div>
                            <div class="cart-drawer__summary-item cart-drawer__summary-total">
                              <span>{t("cart.invoice.total", locale.value)}</span>
                              <span>${orderTotal.value.toFixed(2)}</span>
                            </div>
                          </>
                        ) : (
                          <div class="cart-drawer__summary-item">
                            <span>+ {t("cart.invoice.tax", locale.value)}</span>
                            <span>—</span>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </Collapsible.Content>
              </Collapsible.Root>
              <div class="checkout-modal__form">
                <h3 class="checkout-modal__form-title">{t("cart.orderdetails", locale.value)}</h3>
                {isGift && (
                  /* Gift portal: the gift card # comes first — applying it fills in
                     the employee's name from the card. */
                  <div class="checkout-modal__gift checkout-modal__gift--top">
                    <div class="checkout-modal__gift-row">
                      <div class={`checkout-modal__field ${giftError.value ? "checkout-modal__field--error" : ""}`}>
                        <label>{t("pay.gift.label", locale.value)}</label>
                        <input
                          type="text"
                          spellcheck={false}
                          autoComplete="off"
                          autoCorrect="off"
                          autoCapitalize="characters"
                          value={giftCode.value}
                          onInput$={(_, el) => { giftCode.value = el.value; giftBalance.value = null; giftError.value = ""; }}
                        />
                      </div>
                      <button type="button" class="btn checkout-modal__gift-apply" onClick$={checkGiftCard} disabled={giftChecking.value}>
                        {giftChecking.value ? "…" : t("pay.gift.apply", locale.value)}
                      </button>
                    </div>
                    {/* Balance up top, in the right half beside the code row, once applied. */}
                    {giftBalance.value != null && (
                      <div class="checkout-modal__gift-bal">
                        {giftHolder.value && (empFirstName.value || empLastName.value) && (
                          <span class="checkout-modal__gift-bal-name">{`${empFirstName.value} ${empLastName.value}`.trim()}</span>
                        )}
                        {/* "BALANCE $200.00": label first. */}
                        <span class="checkout-modal__gift-bal-figure">
                          <span class="checkout-modal__gift-bal-label">{locale.value === "fr" ? "solde" : "balance"}</span>
                          <span class="checkout-modal__gift-bal-amt">${giftBalance.value.toFixed(2)}</span>
                        </span>
                      </div>
                    )}
                    {giftError.value && <div class="checkout-modal__gift-msg checkout-modal__gift-msg--err">{giftError.value}</div>}
                  </div>
                )}
                {/* Gift portal: once the card is applied, First/Last Name come filled in
                    from the card — read-only when the card carries a name, since the
                    order always uses the card holder's name (server side). */}
                {(!isGift || giftBalance.value != null) && (
                <div class="checkout-modal__row">
                  <div class={`checkout-modal__field ${fe.firstName ? "checkout-modal__field--error" : ""}`}>
                    <label>{t("cart.firstname", locale.value)}</label>
                    {fe.firstName && <span class="checkout-modal__field-msg" role="alert">{fe.firstName}</span>}
                    <input type="text" value={empFirstName.value} readOnly={isGift && giftHolder.value} class={isGift && giftHolder.value ? "checkout-modal__input--locked" : ""} onInput$={(_, el) => { empFirstName.value = el.value; formError.value = ""; delete fe.firstName; }} />
                  </div>
                  <div class={`checkout-modal__field ${fe.lastName ? "checkout-modal__field--error" : ""}`}>
                    <label>{t("cart.lastname", locale.value)}</label>
                    {fe.lastName && <span class="checkout-modal__field-msg" role="alert">{fe.lastName}</span>}
                    <input type="text" value={empLastName.value} readOnly={isGift && giftHolder.value} class={isGift && giftHolder.value ? "checkout-modal__input--locked" : ""} onInput$={(_, el) => { empLastName.value = el.value; formError.value = ""; delete fe.lastName; }} />
                  </div>
                </div>
                )}
                {fixedShip ? (
                  /* Electrical: email + phone first, then the one fixed ship-to
                     address (not editable). */
                  <>
                {/* Email + Phone share a row. */}
                <div class="checkout-modal__row">
                <div class={`checkout-modal__field ${fe.email ? "checkout-modal__field--error" : ""}`}>
                  <label>{t("cart.email", locale.value)}</label>
                    {fe.email && <span class="checkout-modal__field-msg" role="alert">{fe.email}</span>}
                  <input type="email" onKeyDown$={(e, el) => { if (e.key === "Enter" && el.value.trim().toUpperCase() === "TEST-SELF") submitOrder(); }} value={empEmail.value} onInput$={(_, el) => { empEmail.value = el.value; formError.value = ""; delete fe.email; }} />
                </div>
                <div class={`checkout-modal__field ${fe.phone ? "checkout-modal__field--error" : ""}`}>
                  <label>{t("cart.phone", locale.value)}</label>
                    {fe.phone && <span class="checkout-modal__field-msg" role="alert">{fe.phone}</span>}
                  <input type="tel" value={empPhone.value} onInput$={(_, el) => { empPhone.value = el.value; formError.value = ""; delete fe.phone; }} />
                </div>
                </div>
                {/* "Please enter required fields": a small line under Email/Phone (the
                    fields themselves are outlined red), not a banner at the bottom. */}
                {formError.value === t("cart.error.required", locale.value) && (
                  <div class="checkout-modal__req-msg" role="alert">{formError.value}</div>
                )}
                  <div class="checkout-modal__field checkout-modal__field--shipto">
                    <label>{locale.value === "fr" ? "Livrer à" : "Ship to"}</label>
                    <div class="checkout-modal__shipto">
                      <span class="checkout-modal__shipto-name">{fixedShip.label}</span>
                      <span>{fixedShip.attn}</span>
                      <span>{fixedShip.street}</span>
                      <span>{fixedShip.city}, {fixedShip.province} {fixedShip.postal}</span>
                    </div>
                  </div>
                  </>
                ) : (
                <>
                {/* Full shipping address — all required. */}
                <div class={`checkout-modal__field ${fe.address ? "checkout-modal__field--error" : ""}`}>
                  <label>{t("cart.address", locale.value)}</label>
                    {fe.address && <span class="checkout-modal__field-msg" role="alert">{fe.address}</span>}
                  <input type="text" autoComplete="street-address" value={empAddress1.value} onInput$={(_, el) => { empAddress1.value = el.value; formError.value = ""; delete fe.address; }} />
                </div>
                <div class={`checkout-modal__field ${fe.city ? "checkout-modal__field--error" : ""}`}>
                  <label>{t("cart.city", locale.value)}</label>
                    {fe.city && <span class="checkout-modal__field-msg" role="alert">{fe.city}</span>}
                  <input type="text" autoComplete="address-level2" value={empCity.value} onInput$={(_, el) => { empCity.value = el.value; formError.value = ""; delete fe.city; }} />
                </div>
                {/* Province + Postal share a row (neither needs full width).
                    Province sits high so the tax line in the summary updates as
                    soon as possible. */}
                <div class="checkout-modal__row">
                <div class={`checkout-modal__field ${fe.province ? "checkout-modal__field--error" : ""}`}>
                  <label>{t("cart.province", locale.value)}</label>
                    {fe.province && <span class="checkout-modal__field-msg" role="alert">{fe.province}</span>}
                  <select required value={empProvince.value} onChange$={(_, el) => { empProvince.value = el.value; formError.value = ""; delete fe.province; }}>
                    {/* Shown (selected) while no province is picked — a hidden placeholder
                        made the browser display Alberta though nothing was chosen. */}
                    <option value="" disabled selected={!empProvince.value}>{locale.value === "fr" ? "Sélectionner…" : "Select…"}</option>
                    <option value="AB">{t("prov.AB", locale.value)}</option>
                    <option value="BC">{t("prov.BC", locale.value)}</option>
                    <option value="MB">{t("prov.MB", locale.value)}</option>
                    <option value="NB">{t("prov.NB", locale.value)}</option>
                    <option value="NL">{t("prov.NL", locale.value)}</option>
                    <option value="NS">{t("prov.NS", locale.value)}</option>
                    <option value="ON">{t("prov.ON", locale.value)}</option>
                    <option value="PE">{t("prov.PE", locale.value)}</option>
                    <option value="QC">{t("prov.QC", locale.value)}</option>
                    <option value="SK">{t("prov.SK", locale.value)}</option>
                  </select>
                </div>
                <div class={`checkout-modal__field ${fe.postal ? "checkout-modal__field--error" : ""}`}>
                  <label>{t("cart.postal", locale.value)}</label>
                    {fe.postal && <span class="checkout-modal__field-msg" role="alert">{fe.postal}</span>}
                  <input type="text" autoComplete="postal-code" value={empPostal.value} onInput$={(_, el) => { empPostal.value = el.value; formError.value = ""; delete fe.postal; }} />
                </div>
                </div>
                </>
                )}
                {!fixedShip && (
                <>
                {/* Email + Phone share a row. */}
                <div class="checkout-modal__row">
                <div class={`checkout-modal__field ${fe.email ? "checkout-modal__field--error" : ""}`}>
                  <label>{t("cart.email", locale.value)}</label>
                    {fe.email && <span class="checkout-modal__field-msg" role="alert">{fe.email}</span>}
                  <input type="email" onKeyDown$={(e, el) => { if (e.key === "Enter" && el.value.trim().toUpperCase() === "TEST-SELF") submitOrder(); }} value={empEmail.value} onInput$={(_, el) => { empEmail.value = el.value; formError.value = ""; delete fe.email; }} />
                </div>
                <div class={`checkout-modal__field ${fe.phone ? "checkout-modal__field--error" : ""}`}>
                  <label>{t("cart.phone", locale.value)}</label>
                    {fe.phone && <span class="checkout-modal__field-msg" role="alert">{fe.phone}</span>}
                  <input type="tel" value={empPhone.value} onInput$={(_, el) => { empPhone.value = el.value; formError.value = ""; delete fe.phone; }} />
                </div>
                </div>
                {/* "Please enter required fields": a small line under Email/Phone (the
                    fields themselves are outlined red), not a banner at the bottom. */}
                {formError.value === t("cart.error.required", locale.value) && (
                  <div class="checkout-modal__req-msg" role="alert">{formError.value}</div>
                )}
                </>
                )}
              </div>

              {/* ---- Payment method ---- (Electrical checks out without a PO) */}
              {isGift ? (
                <>
              <div class="checkout-modal__pay">
                <h3 class="checkout-modal__form-title">{t("pay.title", locale.value)}</h3>
                <div class="checkout-modal__pay-options">
                  {([
                    // Gift (Milestone Awards): no PO, no credit-card-only. Gift card
                    // when it covers the order; gift card + credit card only when the
                    // applied balance falls short (gift card alone can't pay then).
                    giftShort.value
                      ? { key: "giftcard_card" as const, label: t("pay.giftcard_card", locale.value) }
                      : { key: "giftcard" as const, label: t("pay.giftcard", locale.value) },
                  ]).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      class={`checkout-modal__pay-opt ${payMethod.value === opt.key ? "active" : ""}`}
                      onClick$={() => { payMethod.value = opt.key; formError.value = ""; }}
                    >
                      <span class="checkout-modal__pay-radio" />
                      {opt.label}
                    </button>
                  ))}
                </div>


                {/* Gift card balance — for the gift methods (the code itself is
                    entered at the top of Order details). */}
                {usesGift.value && giftBalance.value != null && (
                  <div class="checkout-modal__gift">
                    {!giftError.value && (
                      <div class="checkout-modal__gift-summary">
                        <div><span>{t("pay.gift.balance", locale.value)}</span><span>${giftBalance.value.toFixed(2)}</span></div>
                        <div><span>{t("pay.gift.applied", locale.value)}</span><span>-${giftCovers.value.toFixed(2)}</span></div>
                        <div class="checkout-modal__gift-remaining">
                          {giftRemaining.value > 0 ? (
                            <>
                              <span>{t("pay.gift.balance.due", locale.value)}</span>
                              <span>${giftRemaining.value.toFixed(2)}</span>
                            </>
                          ) : (
                            <>
                              <span>{t("pay.gift.card.remaining", locale.value)}</span>
                              <span>${giftLeftover.value.toFixed(2)}</span>
                            </>
                          )}
                        </div>
                        {giftRemaining.value > 0 && payMethod.value === "giftcard" && (
                          <div class="checkout-modal__gift-msg checkout-modal__gift-msg--err">{t("pay.gift.short", locale.value)}</div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
                </>
              ) : (
              !poOptional(loginType.value) && (
              <div class="checkout-modal__pay">
                <h3 class="checkout-modal__form-title">{t("pay.title", locale.value)}</h3>
                {/* MN accepts purchase-order checkout only — no gift card or
                    credit-card options. */}
                <div class={`checkout-modal__field ${fe.po ? "checkout-modal__field--error" : ""}`}>
                  <label>{t("cart.po", locale.value)}</label>
                    {fe.po && <span class="checkout-modal__field-msg" role="alert">{fe.po}</span>}
                  <input type="text" onKeyDown$={(e, el) => { if (e.key === "Enter" && el.value.trim().toUpperCase() === "TEST-SELF") submitOrder(); }} value={empPO.value} onInput$={(_, el) => { empPO.value = el.value; delete fe.po; }} />
                </div>
              </div>
              )
              )}
            </div>
            {formError.value && formError.value !== t("cart.error.required", locale.value) && (
              <div class="cart-drawer__error" role="alert">{formError.value}</div>
            )}
            {kitMissing(loginType.value, cart.items.map((i: any) => i.sku)).length > 0 && (
              <div class="cart-drawer__error cart-drawer__kit-note" role="status">
                {locale.value === "fr" ? "Chaque commande comprend l’ensemble complet (3 shirts, 4 pants, 2 hoodies, 1 cap). Il manque : " : "Every order is the full kit (3 shirts, 4 pants, 2 hoodies, 1 cap). Still to add: "}{kitMissing(loginType.value, cart.items.map((i: any) => i.sku)).join(", ")}.
              </div>
            )}
            <div class="cart-drawer__footer">
              {/* Electrical: no item count (the kit is fixed). */}
              {loginType.value === "electrical" ? <span class="cart-drawer__total" /> : (
              <span class="cart-drawer__total">
                {cartCount.value} {cartCount.value !== 1 ? t("cart.items", locale.value) : t("cart.item", locale.value)}{!hidesPrices(loginType.value) && (empProvince.value ? ` — $${orderTotal.value.toFixed(2)}` : ` — $${subtotal.value.toFixed(2)} + ${t("cart.invoice.tax", locale.value).toLowerCase()}`)}
              </span>
              )}
              {/* Phones + tablets, cart step: go on to the checkout step. */}
              <Link href="/checkout/" class="btn btn--primary cart-drawer__to-checkout">
                {t("cart.checkout", locale.value)}
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="M12 5l7 7-7 7"/></svg>
              </Link>
              {/* Milestone Awards: no Place Order button until a gift card is applied. */}
              {!(isGift && giftBalance.value == null) && (
              <button
                class={`btn btn--primary cart-drawer__order-btn ${!canPlaceOrder.value ? "cart-drawer__order-btn--disabled" : ""}`}
                disabled={!canTryOrder.value || submitting.value}
                aria-disabled={!canPlaceOrder.value}
                onClick$={submitOrder}
              >
                {submitting.value ? (
                  <>
                    {t("cart.placing", locale.value)}
                    <span class="order-mark order-mark--busy" aria-hidden="true">
                      <svg class="order-mark__pinwheel" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
                        <polygon points="50,50 50,0 100,0" />
                        <polygon points="50,50 100,0 100,50" />
                        <polygon points="50,50 100,50 100,100" />
                        <polygon points="50,50 100,100 50,100" />
                        <polygon points="50,50 50,100 0,100" />
                        <polygon points="50,50 0,100 0,50" />
                        <polygon points="50,50 0,50 0,0" />
                        <polygon points="50,50 0,0 50,0" />
                      </svg>
                      <svg class="order-mark__glyph" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
                    </span>
                  </>
                ) : (
                  <>
                    {isGift && goesToCard.value ? t("cart.continuepayment", locale.value) : t("cart.createorder", locale.value)}
                    {/* Modern Niagara diamond: the brand colours fill in and the square
                        turns into a diamond on hover / press (moved here from Add to Cart). */}
                    <span class="order-mark" aria-hidden="true">
                      <svg class="order-mark__pinwheel" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
                        <polygon points="50,50 50,0 100,0" />
                        <polygon points="50,50 100,0 100,50" />
                        <polygon points="50,50 100,50 100,100" />
                        <polygon points="50,50 100,100 50,100" />
                        <polygon points="50,50 50,100 0,100" />
                        <polygon points="50,50 0,100 0,50" />
                        <polygon points="50,50 0,50 0,0" />
                        <polygon points="50,50 0,0 50,0" />
                      </svg>
                      <svg class="order-mark__glyph" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
                    </span>
                  </>
                )}
              </button>
              )}
            </div>
          </>
        )}
      </div>

      {/* Order confirmation — same design as the old in-layout modal. */}
      <Modal.Root bind:show={orderSubmitted}>
        <Modal.Panel class="modal-overlay order-confirm-panel">
          <div class={`modal order-confirm${isGift ? " order-confirm--gift" : ""}`}>
            {/* Milestone Awards: three beats — the MN diamond assembles and gets
                its check, slides aside as a gold trophy pops up, then a burst of
                brand-colour sparkles. */}
            {isGift ? (
            <div class="mo-anim" aria-hidden="true">
              <div class="mo-diamond">
                <svg class="mo-diamond__pin" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
                  <polygon points="50,50 50,0 100,0" fill="#ffe2a6" />
                  <polygon points="50,50 100,0 100,50" fill="#ae1f2a" />
                  <polygon points="50,50 100,50 100,100" fill="#d43950" />
                  <polygon points="50,50 100,100 50,100" fill="#9ec069" />
                  <polygon points="50,50 50,100 0,100" fill="#7fa244" />
                  <polygon points="50,50 0,100 0,50" fill="#4689b3" />
                  <polygon points="50,50 0,50 0,0" fill="#31759c" />
                  <polygon points="50,50 0,0 50,0" fill="#ffd25b" />
                </svg>
                <svg class="mo-diamond__check" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
              </div>
              {/* Hand-drawn trophy, sketched in white inside the diamond: a main
                  pen line plus a lighter, slightly offset second pass. */}
              <svg class="mo-sketch" viewBox="0 0 48 48" fill="none" stroke="url(#mo-sketch-silver)" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <defs>
                  <linearGradient id="mo-sketch-silver" x1="0" y1="0" x2="0.6" y2="1">
                    <stop offset="0" stop-color="#ffffff" />
                    <stop offset="0.45" stop-color="#dfe3e7" />
                    <stop offset="1" stop-color="#a7aeb5" />
                  </linearGradient>
                </defs>
                <g class="mo-sketch__main" stroke-width="2.4">
                  <path pathLength="1" d="M14.5 9.2c6.2-.4 12.6-.5 19 .1-.2 6.4-.9 11.6-3.4 14.9-1.9 2.6-4.1 3.9-6.3 4-2.4-.1-4.6-1.4-6.5-4.1-2.3-3.3-2.9-8.6-2.8-14.9Z" />
                  <path pathLength="1" d="M14.6 12.4c-3-.4-5.3.4-5.5 2.8-.2 3 2.6 5.6 6.8 6.4" />
                  <path pathLength="1" d="M33.4 12.4c3-.3 5.2.5 5.4 2.9.1 3-2.7 5.5-6.9 6.3" />
                  <path pathLength="1" d="M22 28.4c.1 2.4-.2 4.6-.7 6.3M26.1 28.3c-.1 2.5.2 4.7.8 6.4" />
                  <path pathLength="1" d="M17.6 35.1c4.3-.5 8.6-.5 12.9.1M16.4 39.6c5.1-.4 10.1-.3 15.2.2" />
                </g>
                <g class="mo-sketch__ghost" stroke-width="1.1" opacity="0.55">
                  <path pathLength="1" d="M15.3 9.9c5.9-.2 11.7-.2 17.6.3-.4 5.6-1.2 10.4-3.7 13.4" />
                  <path pathLength="1" d="M17.1 40.3c4.6.2 9.2.2 13.8-.3" />
                </g>
              </svg>
              <span class="mo-spark mo-spark--1" /><span class="mo-spark mo-spark--2" /><span class="mo-spark mo-spark--3" />
              <span class="mo-spark mo-spark--4" /><span class="mo-spark mo-spark--5" /><span class="mo-spark mo-spark--6" />
            </div>
            ) : (
            <div class="order-confirm__badge" aria-hidden="true">
              <svg class="order-confirm__pinwheel" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg">
                <polygon points="50,50 50,0 100,0" fill="#ffe2a6" />
                <polygon points="50,50 100,0 100,50" fill="#ae1f2a" />
                <polygon points="50,50 100,50 100,100" fill="#d43950" />
                <polygon points="50,50 100,100 50,100" fill="#9ec069" />
                <polygon points="50,50 50,100 0,100" fill="#7fa244" />
                <polygon points="50,50 0,100 0,50" fill="#4689b3" />
                <polygon points="50,50 0,50 0,0" fill="#31759c" />
                <polygon points="50,50 0,0 50,0" fill="#ffd25b" />
              </svg>
              <svg class="order-confirm__check" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.75" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>
            </div>
            )}
            {/* As CM: the order number as the title ("Order #MN-12"), then one
                sentence — every portal. */}
            {isGift ? (
              <>
                <h2 class="order-confirm__title">{locale.value === "fr" ? "Commande réussie !" : "Order Success!"}</h2>
                {/* The order number sits in the sentence, right after "Your Milestone Award". */}
                <p class="order-confirm__text order-confirm__text--gift">
                  {locale.value === "fr" ? "Votre récompense d’étape" : "Your Milestone Award"}
                  {orderNum.value && <> <strong class="order-confirm__num">#{orderNum.value}</strong></>}
                  {locale.value === "fr"
                    ? " est en traitement et vous recevrez un courriel de confirmation de commande."
                    : " is processing and you will receive an order confirmation email."}
                </p>
              </>
            ) : (
              <>
                <h2 class="order-confirm__title">
                  {orderNum.value ? `${locale.value === "fr" ? "Commande" : "Order"} #${orderNum.value}` : t("order.title.electrical", locale.value)}
                </h2>
                <p class="order-confirm__text">{t("order.text.electrical", locale.value)}</p>
              </>
            )}
            {/* Plain <a> (full page load) so the app re-mounts and every signal
                (cart, this modal flag) resets cleanly. */}
            <a href="/" class="btn btn--primary order-confirm__btn">{t("order.continue", locale.value)}</a>
          </div>
        </Modal.Panel>
      </Modal.Root>

      {/* Order failure — as prominent as the success modal, instead of a hidden
          inline error. Retrying reuses the same idempotency key, so a resend
          can't create a duplicate order. */}
      <Modal.Root bind:show={showError}>
        <Modal.Panel class="modal-overlay">
          <div class="modal order-confirm order-confirm--error">
            <h2 class="order-confirm__title">{t("order.fail.title", locale.value)}</h2>
            <p class="order-confirm__text">{t("order.fail.text", locale.value)}</p>
            <div class="order-confirm__actions">
              <button
                type="button"
                class="btn btn--primary"
                onClick$={() => { showError.value = false; submitOrder(); }}
              >
                {t("order.fail.retry", locale.value)}
              </button>
            </div>
          </div>
        </Modal.Panel>
      </Modal.Root>
    </div>
  );
});

export const head: DocumentHead = ({ resolveValue }) => ({
  title: resolveValue(useAuthCheck).loginType === "gift" ? "Checkout - Milestone Awards" : "Checkout — Modern Niagara Building Services Apparel",
  meta: [{ name: "robots", content: "noindex" }],
});
