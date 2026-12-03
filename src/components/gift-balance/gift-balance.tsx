import { component$, useSignal, useContext, $ } from "@builder.io/qwik";
import { LocaleContext } from "../../i18n";
import { checkGiftCardBalance } from "../../routes/layout";

/**
 * Milestone Awards: check a gift card's balance before shopping. Used in the
 * desktop / tablet-wide sidebar and (tablet narrow, which has no sidebar or
 * menu) in the footer. A valid code is remembered for the checkout.
 */
export const GiftBalanceCheck = component$(() => {
  const locale = useContext(LocaleContext);
  const code = useSignal("");
  const busy = useSignal(false);
  const result = useSignal<{ ok: boolean; balance?: number; name?: string } | null>(null);
  const fr = locale.value === "fr";
  const check = $(async () => {
    const c = code.value.trim();
    if (!c) { result.value = { ok: false }; return; }
    busy.value = true;
    try {
      const v = await checkGiftCardBalance(c);
      result.value = v?.valid
        ? { ok: true, balance: Number(v.balance) || 0, name: `${v.firstName || ""} ${v.lastName || ""}`.trim() }
        : { ok: false };
      // Remember a valid code for this browser tab so the checkout can fill it in.
      try { if (v?.valid) sessionStorage.setItem("mn_gift_code", c); } catch { /* ignore */ }
    } catch {
      result.value = { ok: false };
    } finally { busy.value = false; }
  });
  return (
    <div class="gift-balance">
      <div class="home-catalog__filter-title">{fr ? "Vérifier le solde" : "Check Balance"}</div>
      <form class="gift-balance__row" preventdefault:submit onSubmit$={check}>
        <input
          type="text"
          class="gift-balance__input"
          spellcheck={false}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="characters"
          value={code.value}
          placeholder={fr ? "N° de carte-cadeau" : "Gift Card #"}
          aria-label={fr ? "Code de la carte-cadeau" : "Gift card code"}
          onInput$={(_, el) => { code.value = el.value; result.value = null; }}
        />
        <button type="submit" class="gift-balance__btn" disabled={busy.value}>
          {busy.value ? "…" : (fr ? "Vérifier" : "Check")}
        </button>
      </form>
      {result.value && (result.value.ok ? (
        <div class="gift-balance__result">
          <span class="gift-balance__amount">${(result.value.balance ?? 0).toFixed(2)}</span>
          {/* The card holder's name (one line); "available" only for a card with no name. */}
          <span class="gift-balance__label" title={result.value.name || undefined}>{result.value.name || (fr ? "disponible" : "available")}</span>
        </div>
      ) : (
        <div class="gift-balance__error">{fr ? "Carte introuvable ou inactive." : "Card not found or inactive."}</div>
      ))}
    </div>
  );
});
