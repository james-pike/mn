/**
 * Card-payment return page. Stripe redirects here with ?session_id=... after a
 * successful Checkout. The webhook is what actually finalizes the order; this
 * page just confirms to the customer and clears their cart.
 */
import { component$, useVisibleTask$, useContext } from "@builder.io/qwik";
import { routeLoader$, Link } from "@builder.io/qwik-city";
import type { DocumentHead } from "@builder.io/qwik-city";
import { createClient } from "@libsql/client";
import { retrieveCheckoutSession } from "../../../lib/stripe";
import { assignMilestoneOrderNumber } from "../../../lib/orders";
import { LoginTypeContext } from "../../layout";
import { LocaleContext } from "../../../i18n";
import { MilestoneBadge } from "../../../components/milestone-badge/milestone-badge";

export const useSession = routeLoader$(async ({ query, env }) => {
  const sessionId = query.get("session_id") || "";
  const stripeKey = env.get("STRIPE_SECRET_KEY");
  // Milestone Awards TEST-SELF dry run: no Stripe session — show what a paid
  // return looks like, with the simulated card amount.
  if (query.get("test") === "1") {
    const card = Number(query.get("card") || "0");
    return { ok: true as const, orderNumber: (query.get("order") || "").slice(0, 20), paid: true, testCard: card > 0 ? card : 0 };
  }
  if (!sessionId || !stripeKey) return { ok: false as const, orderNumber: "", paid: false };
  try {
    const s = await retrieveCheckoutSession(stripeKey, sessionId);
    const paid = s.payment_status === "paid";
    let orderNumber = s.metadata?.order_number || "";
    // Milestone Awards orders are numbered at payment, so the number isn't in
    // the session metadata. Stripe has confirmed payment here, so assign it
    // (once — the webhook's own call then just reads it back). Best-effort:
    // a DB hiccup must never break the confirmation page.
    if (paid && !orderNumber && s.metadata?.order_id) {
      try {
        const tursoUrl = env.get("TURSO_URL") || env.get("VITE_TURSO_URL");
        const tursoToken = env.get("TURSO_AUTH_TOKEN") || env.get("VITE_TURSO_AUTH_TOKEN");
        if (tursoUrl) {
          const db = createClient({ url: tursoUrl, authToken: tursoToken || undefined });
          orderNumber = await assignMilestoneOrderNumber(db, s.metadata.order_id);
        }
      } catch { /* shown without a number; the email carries it */ }
    }
    return { ok: true as const, orderNumber, paid };
  } catch {
    return { ok: false as const, orderNumber: "", paid: false };
  }
});

export default component$(() => {
  const session = useSession();

  // Clear the cart on a confirmed return (payment happened before this page).
  // eslint-disable-next-line qwik/no-use-visible-task
  useVisibleTask$(() => {
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (k && k.startsWith("ce_cart_mn_")) localStorage.removeItem(k);
      }
      document.cookie = "ce_cart_count=0;path=/;max-age=31536000";
      window.dispatchEvent(new CustomEvent("cart-updated"));
    } catch { /* ignore */ }
  });

  const loginType = useContext(LoginTypeContext);
  const locale = useContext(LocaleContext);
  const fr = locale.value === "fr";

  // Milestone Awards: the same card as the order success window — diamond +
  // sketched trophy, "Order #MN-…" with a green check, the message, Home.
  if (loginType.value === "gift") {
    return (
      <div class="checkout-result checkout-result--gift">
        <div class="modal order-confirm order-confirm--gift checkout-result__card">
          <MilestoneBadge />
          <h1 class="order-confirm__title">{fr ? "Commande réussie !" : "Order Success!"}</h1>
          {/* The order number sits in the sentence, right after "Your Milestone Award". */}
          <p class="order-confirm__text order-confirm__text--gift">
            {fr ? "Votre récompense d’étape" : "Your Milestone Award"}
            {session.value.orderNumber && <> <strong class="order-confirm__num">#{session.value.orderNumber}</strong></>}
            {fr ? " est en traitement et vous recevrez un courriel de confirmation de commande." : " is processing and you will receive an order confirmation email."}
          </p>
          <a href="/" class="btn btn--primary order-confirm__btn">{fr ? "Accueil" : "Home"}</a>
        </div>
      </div>
    );
  }

  return (
    <div class="checkout-result">
      <div class="checkout-result__card">
        <div class="checkout-result__icon checkout-result__icon--ok">
          <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5" /></svg>
        </div>
        <h1 class="checkout-result__title">Thank you for your order!</h1>
        <p class="checkout-result__text">
          {session.value.orderNumber
            ? `Order ${session.value.orderNumber} has been confirmed and sent for processing.`
            : "It has been confirmed and sent for processing."}
        </p>
        <a href="/" class="btn btn--primary order-confirm__btn">Continue</a>
      </div>
    </div>
  );
});

export const head: DocumentHead = {
  title: "Order confirmed — Modern Niagara Building Services Apparel",
};
