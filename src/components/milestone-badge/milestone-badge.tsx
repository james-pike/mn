import { component$ } from "@builder.io/qwik";

/**
 * Milestone Awards order-success badge: the MN diamond assembles, then a silver
 * hand-sketched trophy draws itself inside it, with a small sparkle burst
 * (CSS: .mo-anim / .mo-sketch / .mo-spark in global.css). Used by the order
 * success window and the card-payment success page.
 */
export const MilestoneBadge = component$(() => {
  return (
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
  );
});
