/**
 * Shared order helpers used by BOTH the checkout action (PO / gift-card-only
 * paths) and the Stripe webhook (card paths, which finalize after payment).
 *
 * The confirmation email is built here from a fully-computed order object so it
 * can be sent from either place. Customer email/phone are passed in per-call and
 * are never stored in our DB — for card orders they ride through Stripe
 * metadata to the webhook (a third-party processor), consistent with the
 * privacy policy.
 */
import { Resend } from "resend";
import { colorName as colorLabel, colorNames } from "../routes/apparel/products";

export type PaymentMethod = "po" | "giftcard" | "giftcard_card" | "card";

export interface OrderItem {
  name: string;
  sku?: string | null;
  code?: string | null;
  color?: string | null; // hex like "#1a1a18" or a plain name
  size?: string | null;
  quantity: number;
  price: number;
  /** Logo-feature products (golf polos): the customer's chosen placement +
   *  style, shown on the confirmation email and kept in the order items JSON. */
  logoPosition?: string | null;
  logoStyle?: string | null;
}

export interface OrderEmailData {
  orderNumber: string;
  date: string;
  /** Absolute URL to the logo image shown in the email banner (e.g.
   *  https://site/favicon-512.png). Emails can't render the header's inline
   *  SVG, so we point at a hosted raster. Falls back to text if absent. */
  logoUrl?: string;
  employee: {
    name: string;
    email?: string;
    phone?: string;
    department?: string;
    provinceName: string;
    provinceCode: string;
    address1?: string;
    city?: string;
    postal?: string;
    po?: string;
  };
  items: OrderItem[];
  /** Milestone Awards (gift portal) order: Milestone Awards subject and inbox
   *  preview line (the banner is the same as the other portals). */
  milestone?: boolean;
  /** Price-free email (Electrical portal): no per-line totals, subtotal, tax or total. */
  hidePrices?: boolean;
  subtotal: number;
  taxPct: number;
  tax: number;
  total: number;
  payment: {
    method: PaymentMethod;
    giftCardCode?: string;
    giftAmount: number;
    cardAmount: number;
  };
}

// Use the app's authoritative colour map (the same one the storefront/cart use)
// so every hex resolves to its label — e.g. "#ab8f66" -> "Khaki" — instead
// of leaking a raw hex code into the email. English labels for the email.
// Robust: case-insensitive, and an unknown hex (a colour added without a name)
// falls back to the NEAREST named colour — the email never shows a raw "#4689b3".
const NAMED = Object.keys(colorNames).filter((k) => /^#[0-9a-f]{6}$/i.test(k)).map((k) => ({ k, rgb: [1, 3, 5].map((i) => parseInt(k.slice(i, i + 2), 16)) }));
const colorName = (hex: string) => {
  const h = String(hex || "").trim().toLowerCase();
  const direct = colorLabel(h, "en");
  if (!direct.startsWith("#")) return direct;
  if (!/^#[0-9a-f]{6}$/.test(h) || !NAMED.length) return direct;
  const rgb = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  let best = NAMED[0], bestD = Infinity;
  for (const c of NAMED) {
    const d = (c.rgb[0] - rgb[0]) ** 2 * 0.3 + (c.rgb[1] - rgb[1]) ** 2 * 0.59 + (c.rgb[2] - rgb[2]) ** 2 * 0.11;
    if (d < bestD) { bestD = d; best = c; }
  }
  return colorLabel(best.k, "en");
};

export function esc(s: string | undefined | null): string {
  if (s == null) return "";
  return String(s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

// Product names carry their colour as a suffix ("… T-Shirt - Navy"); the
// Details column already shows the colour, so drop the suffix from the name.
function nameWithoutColor(name: string, colorLabel: string): string {
  const m = name.match(/^(.*\S)\s+[-–]\s+([^-–]+)$/);
  if (!m || !colorLabel) return name;
  // Loose match: the suffix and the colour label can differ slightly
  // ("Dark Khaki" vs "Khaki", "Brown" vs "Carhartt Brown").
  const suffix = m[2].trim().toLowerCase();
  const label = colorLabel.trim().toLowerCase();
  return suffix.includes(label) || label.includes(suffix) ? m[1] : name;
}

export function buildOrderEmailHtml(o: OrderEmailData): string {
  const itemRows = o.items.map((i) => {
    const colorLabelText = i.color ? (i.color.startsWith("#") ? colorName(i.color) : i.color) : "";
    return `<tr>
      <td style="padding:6px 12px;border-bottom:1px solid #eee">${esc(nameWithoutColor(i.name, colorLabelText))}${i.code ? ` <span style="color:#000;font-weight:550;font-size:16px;white-space:nowrap">${esc(i.code)}</span>` : i.sku ? ` <span style="color:#000;font-weight:550;font-size:16px;white-space:nowrap">(${esc(i.sku)})</span>` : ""}${i.logoPosition ? `<br><span style="color:#999;font-size:12px">Logo: ${esc(i.logoPosition)}${i.logoStyle ? ` · ${esc(i.logoStyle)}` : ""}</span>` : ""}</td>
      <td style="padding:6px 12px;border-bottom:1px solid #eee">${colorLabelText ? esc(colorLabelText) + " / " : ""}${esc(i.size)}</td>
      <td style="padding:6px 12px;border-bottom:1px solid #eee;text-align:center">${i.quantity}</td>
      ${o.hidePrices ? "" : `<td style="padding:6px 12px;border-bottom:1px solid #eee;text-align:right">$${(((Number(i.price) || 0) * i.quantity)).toFixed(2)}</td>`}
    </tr>`;
  }).join("");

  // Payment split rows (gift card / card), shown only when relevant.
  const payRows: string[] = [];
  if (o.payment.giftAmount > 0) {
    payRows.push(`<tr>
      <td colspan="3" style="padding:6px 12px;text-align:right">Gift card</td>
      <td style="padding:6px 12px;text-align:right">-$${o.payment.giftAmount.toFixed(2)}</td>
    </tr>`);
  }
  if (o.payment.cardAmount > 0) {
    payRows.push(`<tr>
      <td colspan="3" style="padding:6px 12px;text-align:right">Paid by card</td>
      <td style="padding:6px 12px;text-align:right">$${o.payment.cardAmount.toFixed(2)}</td>
    </tr>`);
  }

  // Inbox preview line (Gmail's grey snippet after the subject): a short line
  // of its own, then invisible spacers so the inbox doesn't pull in the banner
  // and order details (which just repeated the subject).
  const preview = o.milestone
    ? "Thank you for your order!"
    : "Thank you for your order. Your items and shipping details are inside.";
  const preheader = `<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all">${esc(preview)}${"&#847;&zwnj;&nbsp;".repeat(90)}</div>`;

  return `
    ${preheader}
    <div style="font-family:sans-serif;max-width:600px;margin:0 auto">
      <!-- Banner follows Tamarack's format: an Outlook-safe bgcolor <table> with
           the logo lockup on the left and the Order # inline on the right. -->
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#39627c" style="background-color:#39627c;border-radius:8px 8px 0 0;-webkit-print-color-adjust:exact;print-color-adjust:exact">
        <tr>
          <td bgcolor="#39627c" style="background-color:#39627c;padding:18px 24px;-webkit-print-color-adjust:exact;print-color-adjust:exact">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
              <td style="vertical-align:middle">
                ${o.logoUrl
                  ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
                      <td style="vertical-align:middle;padding-right:12px"><img src="${o.logoUrl}" width="46" height="46" alt="Modern Niagara" style="display:block;width:46px;height:46px;border:0" /></td>
                      <td style="vertical-align:middle;font-family:sans-serif">
                        <div style="color:#fff;font-size:15px;font-weight:700;letter-spacing:0.02em;line-height:1.15">MODERN NIAGARA</div>
                        <div style="color:#fff;font-size:15px;font-weight:600;letter-spacing:0.02em;line-height:1.15">BUILDING SERVICES</div>
                        <div style="color:#cfe0ec;font-size:15px;font-weight:500;letter-spacing:0.16em;line-height:1.15">APPAREL</div>
                      </td>
                    </tr></table>`
                  : `<h1 style="color:#fff;margin:0;font-size:20px">Modern Niagara Building Services Apparel</h1>`}
              </td>
              ${o.orderNumber ? `<td align="right" style="vertical-align:middle;text-align:right;white-space:nowrap;padding-left:12px">
                ${o.milestone ? `<p style="color:#cfe0ec;margin:0 0 3px;font-size:15px;font-weight:600;letter-spacing:0.08em;text-transform:uppercase">Milestone Awards</p>` : ""}
                <p style="color:#ffffff;margin:0;font-size:19px;font-weight:600;letter-spacing:0.03em">Order #${esc(o.orderNumber)}</p>
              </td>` : ""}
            </tr></table>
          </td>
        </tr>
      </table>
      <div style="padding:24px;border:1px solid #e5e7eb;border-top:none;border-radius:0 0 8px 8px">
        <p style="margin:0 0 16px;font-size:16px">Thank you for your order!</p>
        <p style="margin:0 0 4px"><strong>Date:</strong> ${esc(o.date)}</p>
        <p style="margin:0 0 4px"><strong>Name:</strong> ${esc(o.employee.name)}</p>
        ${o.employee.email ? `<p style="margin:0 0 4px"><strong>Email:</strong> <a href="mailto:${esc(o.employee.email)}">${esc(o.employee.email)}</a></p>` : ""}
        ${o.employee.phone ? `<p style="margin:0 0 4px"><strong>Phone:</strong> ${esc(o.employee.phone)}</p>` : ""}
        ${o.employee.address1 ? `<p style="margin:0 0 4px"><strong>Street:</strong> ${esc(o.employee.address1)}</p>` : ""}
        ${o.employee.city ? `<p style="margin:0 0 4px"><strong>City:</strong> ${esc(o.employee.city)}</p>` : ""}
        <p style="margin:0 0 4px"><strong>Province:</strong> ${esc(o.employee.provinceName)}</p>
        ${o.employee.postal ? `<p style="margin:0 0 4px"><strong>Postal Code:</strong> ${esc(o.employee.postal)}</p>` : ""}
        ${o.employee.po ? `<p style="margin:0 0 4px"><strong>PO #:</strong> ${esc(o.employee.po)}</p>` : ""}
        <hr style="border:none;border-top:1px solid #e5e7eb;margin:16px 0">
        <table style="width:100%;border-collapse:collapse;font-size:16px">
          <thead>
            <tr style="background:#f9fafb">
              <th style="padding:8px 12px;text-align:left">Product</th>
              <th style="padding:8px 12px;text-align:left">Details</th>
              <th style="padding:8px 12px;text-align:center">Qty</th>
              ${o.hidePrices ? "" : `<th style="padding:8px 12px;text-align:right">Total</th>`}
            </tr>
          </thead>
          <tbody>${itemRows}</tbody>
          ${o.hidePrices ? "" : `<tfoot>
            <tr>
              <td colspan="3" style="padding:6px 12px;text-align:right">Subtotal</td>
              <td style="padding:6px 12px;text-align:right">$${o.subtotal.toFixed(2)}</td>
            </tr>
            <tr>
              <td colspan="3" style="padding:6px 12px;text-align:right">Tax (${esc(o.employee.provinceCode)} ${o.taxPct}%)</td>
              <td style="padding:6px 12px;text-align:right">$${o.tax.toFixed(2)}</td>
            </tr>
            <tr>
              <td colspan="3" style="padding:10px 12px;text-align:right;font-weight:700">Total</td>
              <td style="padding:10px 12px;text-align:right;font-weight:700;color:#39627c">$${o.total.toFixed(2)}</td>
            </tr>
            ${payRows.join("")}
          </tfoot>`}
        </table>
      </div>
    </div>
  `;
}

export interface SendEmailConfig {
  apiKey: string;
  from: string;
  staffAddresses: string[];
  /** Resend idempotency key, unique per order and stable across retries (the
   *  checkout's idempotency key, else the DB order id). Resend drops a repeat
   *  send with the same key for 24h, so a retried submit (e.g. a response lost
   *  mid-deploy) or a redelivered Stripe webhook can't email the order twice. */
  dedupeKey?: string;
}

/**
 * Send the order confirmation. The customer is the visible recipient (To) and
 * staff is BCC'd; if there's no customer email, send To staff so the order
 * still arrives. Never throws — a failed email must not fail a paid order.
 */
export async function sendConfirmationEmail(cfg: SendEmailConfig, o: OrderEmailData): Promise<void> {
  const customerEmail = (o.employee.email || "").trim();
  const toAddresses = customerEmail ? [customerEmail] : cfg.staffAddresses;
  const bccAddresses = customerEmail ? cfg.staffAddresses : [];
  try {
    const resend = new Resend(cfg.apiKey);
    await resend.emails.send({
      from: cfg.from,
      to: toAddresses,
      ...(bccAddresses.length ? { bcc: bccAddresses } : {}),
      subject: o.milestone
        ? `${o.orderNumber ? `Order #${o.orderNumber} — ` : ""}Milestone Awards — ${o.employee.name} — ${o.date}`
        : `${o.orderNumber ? `#${o.orderNumber} — ` : ""}MNBS Apparel Order — ${o.employee.name} — ${o.date}`,
      html: buildOrderEmailHtml(o),
    }, cfg.dedupeKey ? { idempotencyKey: `order-confirmation/${cfg.dedupeKey}` } : undefined);
  } catch (err) {
    console.error("Failed to send order email:", err);
  }
}

/**
 * Assign a Milestone Awards order its number (MS-<n>) — ONCE, when the order is
 * actually paid: at checkout when the gift card covers it, otherwise when the
 * card payment lands (Stripe webhook / success page). Guarded by
 * `order_no IS NULL` so retries never reassign, and MAX(order_no)+1 (not a row
 * count) so an abandoned card checkout never uses up a number. Same scheme as
 * the Synergy store. Returns "" if the order has no number.
 */
export async function assignMilestoneOrderNumber(
  db: { execute: (q: { sql: string; args: any[] }) => Promise<{ rows: any[] }> },
  orderId: number | bigint | string,
): Promise<string> {
  await db.execute({
    sql: `UPDATE orders
          SET order_no = (SELECT COALESCE(MAX(order_no), 0) + 1 FROM orders WHERE vendor = 'modernniagara-gift')
          WHERE id = ? AND vendor = 'modernniagara-gift' AND order_no IS NULL`,
    args: [orderId as any],
  });
  const r = await db.execute({ sql: "SELECT order_no FROM orders WHERE id = ? AND vendor = 'modernniagara-gift'", args: [orderId as any] });
  const n = Number((r.rows[0] as any)?.order_no) || 0;
  return n ? `MS-${n}` : "";
}
