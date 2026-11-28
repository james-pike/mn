import type { RequestHandler } from "@builder.io/qwik-city";

/**
 * The checkout page moved to /cart (the cart and checkout are one page, opened
 * from My Cart). Keep old links and bookmarks working. The Stripe return pages
 * (/checkout/success/, /checkout/cancelled/) stay where they are.
 */
export const onGet: RequestHandler = ({ redirect, url }) => {
  throw redirect(301, `/cart/${url.search}`);
};
