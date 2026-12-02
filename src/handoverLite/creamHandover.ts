import sheetUrl from '../assets/cream-handover.webp';
import { drawCreamBody, drawCreamLeg, loadCreamParts } from '../creamTabby';
import { castContact } from './cast';
import { loadHandoverImage } from './imageLoader';

// Cells are registered to a common floor and trunk center. The reaching paw
// crosses the nominal cell boundary, so sample its full photographed extent.
const poses = [
  [8, 78, 502, 366, 267, 435],
  [538, 75, 473, 362, 777, 429],
  [1027, 85, 506, 359, 1280, 436],
  [32, 557, 458, 388, 270, 934],
  [490, 552, 529, 391, 770, 934],
  [1057, 612, 453, 309, 1284, 911],
] as const;
const floor = 560;
const seatX = 503;
const scale = 1.10;
// Paw tip of the reach photograph meets the recorded contact at (806, 391).
const contactX = 806 + (770 - 495) * scale;

function ease(t: number, start: number, end: number) {
  const u = Math.max(0, Math.min(1, (t - start) / (end - start)));
  return u * u * (3 - 2 * u);
}

export async function prepareCreamActor(incoming: boolean) {
  const [sheet] = await Promise.all([loadHandoverImage('cream-handover.webp', sheetUrl), loadCreamParts()]);
  return (ctx: CanvasRenderingContext2D, t: number) => {
    function cel(index: number, x: number, opacity = 1, dy = 0) {
      if (opacity <= 0) return;
      const [sx, sy, w, h, pivot, sole] = poses[index];
      ctx.save();
      ctx.globalAlpha *= opacity;
      ctx.drawImage(sheet, sx, sy, w, h, x + (sx - pivot) * scale,
        floor + dy + (sy - sole) * scale, w * scale, h * scale);
      ctx.restore();
    }

    function walking(x: number, distance: number) {
      const step = Math.floor(Math.abs(distance) / 47) % 4;
      cel(step, x);
    }

    function seated(opacity: number, reaction = 0) {
      if (opacity <= 0) return;
      ctx.save();
      ctx.globalAlpha *= opacity;
      const x = seatX - 18 * reaction;
      const y = 528 + 8 * reaction;
      drawCreamBody(ctx, x, y, 440, reaction * .86, reaction);
      drawCreamLeg(ctx, 'left', x, y, 440, seatX - 55, floor);
      // The native guest reaches in from the right. Lift the near paw to
      // meet it, then put weight back on the forefeet before getting up.
      const greet = incoming ? 0 : ease(t, .30, castContact) * (1 - ease(t, .78, 1.16));
      drawCreamLeg(ctx, 'right', x, y, 440, seatX + 60 + greet * 242, floor - greet * 169);
      ctx.restore();
    }

    if (incoming) {
      if (t < .48) {
        const travel = 462 * ease(t, -.18, .52);
        walking(contactX + 490 - travel, travel);
      } else if (t < 1.05) {
        const x = contactX + 33 * (1 - ease(t, .48, castContact)) + 17 * ease(t, .78, 1.05);
        cel(4, x);
      } else if (t < 2.32) {
        cel(1, contactX + 17, 1, 2 * Math.sin((t - 1.05) * 4));
      } else if (t < 3.94) {
        const travel = (contactX + 17 - seatX) * ease(t, 2.32, 3.94);
        walking(contactX + 17 - travel, travel);
      } else {
        const settle = ease(t, 4.06, 4.37);
        cel(5, seatX, 1 - settle);
        seated(settle);
      }
    } else if (t < 1.18) {
      seated(1, ease(t, castContact, .86) * (1 - ease(t, .88, 1.18)));
    } else if (t < 1.48) {
      const turn = ease(t, 1.18, 1.39);
      seated(1 - turn);
      cel(5, seatX, turn);
    } else {
      const travel = 830 * ease(t, 1.48, 4.42);
      if (travel < 820) walking(seatX - travel, travel);
    }
    return undefined;
  };
}
