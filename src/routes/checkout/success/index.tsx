/**
 * Card-payment return page. Stripe redirects here with ?session_id=... after a
 * successful Checkout. The webhook is what actually finalizes the order; this
 * page just confirms to the customer and clears their cart.
 */
import { component$, useVisibleTask$ } from "@builder.io/qwik";
import { routeLoader$, Link } from "@builder.io/qwik-city";
import type { DocumentHead } from "@builder.io/qwik-city";
import { retrieveCheckoutSession } from "../../../lib/stripe";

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
    return {
      ok: true as const,
      orderNumber: s.metadata?.order_number || "",
      paid: s.payment_status === "paid",
    };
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
        {"testCard" in session.value && session.value.testCard ? (
          <p class="checkout-result__text" style="font-size:0.9rem;color:#6b7280;">
            Test order (TEST-SELF): card payment of ${session.value.testCard.toFixed(2)} simulated — nothing was charged or saved.
          </p>
        ) : null}
        <Link href="/" class="btn btn--primary">Continue</Link>
      </div>
    </div>
  );
});

export const head: DocumentHead = {
  title: "Order confirmed — Modern Niagara Building Services Apparel",
};
