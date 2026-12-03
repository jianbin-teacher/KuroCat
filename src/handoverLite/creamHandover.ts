import sheetUrl from '../assets/cream-handover.webp';
import { drawCreamBody, drawCreamLeg, loadCreamParts } from '../creamTabby';
import { castContact, type CastId } from './cast';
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

export async function prepareCreamActor(incoming: boolean, guest?: CastId) {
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

    function walking(x: number, distance: number, phase = 0) {
      const step = ((Math.floor(distance / 47 + phase) % 4) + 4) % 4;
      cel(step, x);
    }

    function seated(opacity: number, turn = 0) {
      if (opacity <= 0) return;
      ctx.save();
      ctx.globalAlpha *= opacity;
      drawCreamBody(ctx, seatX, 528, 440, 0, -turn, 0, turn * (1 - turn) * 3);
      drawCreamLeg(ctx, 'left', seatX, 528, 440, seatX - 55, floor);
      drawCreamLeg(ctx, 'right', seatX, 528, 440, seatX + 60, floor);
      ctx.restore();
    }

    // The seated portrait and profile photographs have their heads on opposite
    // sides of the frame. Register their eyes as the weight shifts over the feet.
    function turnAtSeat(progress: number) {
      const crouch = Math.sin(Math.PI * progress);
      const eyeX = seatX + 84 - 302 * progress;
      const eyeHeight = 321 - 57 * progress - 79 * crouch;
      const toCrouch = ease(progress, .29, .37);
      const toStand = ease(progress, .70, .78);

      if (toCrouch < 1) {
        ctx.save();
        ctx.translate(eyeX, floor);
        ctx.scale(1 - .22 * crouch, eyeHeight / 321);
        ctx.translate(-seatX - 84, -floor);
        seated(1 - toCrouch, ease(progress, 0, .32));
        ctx.restore();
      }
      function profile(index: number, eyeOffset: number, photoEyeHeight: number, opacity: number) {
        if (!opacity) return;
        ctx.save();
        ctx.translate(eyeX, floor);
        ctx.scale(1 - .14 * crouch, eyeHeight / photoEyeHeight);
        ctx.translate(-eyeOffset, -floor);
        cel(index, 0, opacity);
        ctx.restore();
      }
      profile(5, -145, 213, toCrouch * (1 - toStand));
      profile(1, -218, 264, toStand);
    }

    function depart() {
      // Face the guest throughout. The atlas includes a crouch, a raised
      // foreleg and a full standing reach with the other three paws planted.
      const rise = ease(t, .05, .55);
      if (t < .18) {
        ctx.save();
        ctx.translate(seatX, floor);
        ctx.scale(1, 1 - .14 * ease(t, .05, .18));
        ctx.translate(-seatX, -floor);
        seated(1, -rise);
        ctx.restore();
        return;
      }

      const forward = ease(t, .90, 1.32);
      const back = 930 * ease(t, 1.76, 4.17);
      const lean = forward * (1 - ease(t, 1.70, 1.99));
      const press = lean * (1 + .10 * Math.sin((t - 1.32) * 11));
      const tapX = 505 - 18 * (1 - ease(t, .48, castContact));
      const headX = guest === 'black' ? 605 : 614;
      const x = tapX - 51 * (1 - rise) + (headX - 505) * forward - back;
      if (x < -305) return;

      ctx.save();
      ctx.translate(x, floor);
      ctx.transform(-1, 0, -.078 * press, 1 + .08 * lean + .012 * press, 0, 0);
      ctx.translate(0, -floor);
      if (t < .34) cel(5, 0);
      else if (t < .51) cel(3, 0);
      else if (t < .87) cel(4, 0);
      else if (t < 1.02) cel(3, 0);
      else walking(0, -back, 2.5);
      ctx.restore();
    }

    if (incoming) {
      if (t < .48) {
        const travel = 457 * ease(t, -.18, .48);
        walking(contactX + 490 - travel, travel);
      } else if (t < 1.05) {
        const x = contactX + 33 * (1 - ease(t, .48, castContact)) + 17 * ease(t, .78, 1.05);
        cel(4, x);
      } else if (t < 3.72) {
        // Take one short recovery step while the resident clears the seat.
        const distance = contactX + 17 - seatX;
        const travel = 68 * ease(t, 1.05, 2.32) + (distance - 68) * ease(t, 1.96, 3.72);
        const remaining = distance - travel;
        walking(seatX + remaining, -remaining, 1.5);
      } else {
        turnAtSeat(1 - ease(t, 3.72, 4.48));
      }
    } else {
      depart();
    }
    return undefined;
  };
}
