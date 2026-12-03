import faceUrl from './assets/cream-face.webp';
import bodyUrl from './assets/cream-body.webp';
import leftUrl from './assets/cream-left.webp';
import rightUrl from './assets/cream-right.webp';

export type CreamPart = 'body' | 'left' | 'right';
type Parts = Record<CreamPart, HTMLCanvasElement>;
let ready: Promise<Parts> | undefined;
let loaded: Parts | undefined;
let eyePixels: ImageData | undefined;
let eyePatch: HTMLCanvasElement | undefined;
let lastEyePose = '';
let closedEyes: HTMLCanvasElement | undefined;

// Use neighboring brow fur for both closed lids. The final pose contains no
// samples from the iris, even when the gaze was off-center before the blink.
function makeClosedEyes(pixels: ImageData) {
  const canvas = document.createElement('canvas');
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  const ctx = canvas.getContext('2d')!;
  const frame = new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height);
  for (const [cx, cy, tilt] of [[34, 38, 5], [161, 35, -5]]) {
    for (let y = 0; y < frame.height; y++) for (let x = 0; x < frame.width; x++) {
      const u = (x - cx) / 38;
      const v = (y - cy - tilt * u) / 26;
      const blend = Math.min(1, Math.max(0, (1.2 - Math.hypot(u, v)) * 7));
      if (!blend) continue;
      const browY = Math.max(0, Math.round(cy - 32 + 5 * v + tilt * u));
      const src = (browY * frame.width + x) * 4;
      const dst = (y * frame.width + x) * 4;
      for (let k = 0; k < 3; k++) {
        frame.data[dst+k] += (pixels.data[src+k] - frame.data[dst+k]) * blend;
      }
    }
  }
  ctx.putImageData(frame, 0, 0);
  for (const [cx,cy,tilt] of [[34,38,5],[161,35,-5]]) {
    ctx.beginPath();
    ctx.moveTo(cx-30,cy-tilt-1);
    ctx.quadraticCurveTo(cx,cy+11,cx+30,cy+tilt-1);
    ctx.quadraticCurveTo(cx,cy+17,cx-30,cy-tilt-1);
    ctx.fillStyle = '#6a5041';
    ctx.fill();
  }
  return canvas;
}

export class CreamEarMotion {
  private start = -Infinity;
  private held = false;

  amount(petting: boolean, now: number) {
    if (petting && (!this.held || now - this.start > 1.25)) this.start = now;
    this.held = petting;
    const t = Math.min(1, (now - this.start) / .44);
    return t < 1 ? Math.sin(t * Math.PI) ** 2 : 0;
  }
}

// Warp only the ear tips, tapering displacement to zero at each ear base.
// Replace the entire top strip during a twitch so the resting tips never ghost.
const earFrames = new Map<number, HTMLCanvasElement>();
function earFrame(body: HTMLCanvasElement, pose: number) {
  const cached = earFrames.get(pose);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = body.width;
  canvas.height = 175;
  const ctx = canvas.getContext('2d')!;
  const source = body.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
  const out = ctx.createImageData(source.width, source.height);
  for (let y = 0; y < out.height; y++) for (let x = 0; x < out.width; x++) {
    const left = x < 465;
    const lateral = Math.max(0, 1 - ((x - (left ? 302 : 632)) / 124) ** 2);
    const height = Math.min(1, Math.max(0, (168-y)/141));
    const strength = lateral * height * height * pose / 12;
    const sx = Math.min(out.width-1, Math.max(0, Math.round(x - (left ? -23 : 16) * strength)));
    const sy = Math.max(0, Math.round(y - 13 * strength));
    const src = (sy*out.width+sx)*4, dst = (y*out.width+x)*4;
    for (let k=0;k<4;k++) out.data[dst+k]=source.data[src+k];
  }
  ctx.putImageData(out,0,0);
  earFrames.set(pose,canvas);
  return canvas;
}

function eyes(blink: number, gaze: number, vertical: number, convergence = 0) {
  if (!eyePixels) return;
  if (blink >= .76) return closedEyes ??= makeClosedEyes(eyePixels);
  const close = Math.round(Math.min(1,Math.max(0,blink))*12)/12;
  const shift = Math.round(gaze*4), rise = Math.round(vertical*2);
  const inward = Math.round(convergence * 14);
  const pose = [close,shift,rise,inward].join('/');
  if (pose === lastEyePose) return eyePatch;
  eyePatch ??= document.createElement('canvas');
  eyePatch.width=207; eyePatch.height=76;
  const ctx=eyePatch.getContext('2d')!;
  const frame=ctx.createImageData(207,76);
  for (let y=0;y<76;y++) for (let x=0;x<207;x++) {
    const right=x>94;
    const dx=(x-(right?161:34))/31;
    const cy=(right?35:38)+(right?-1:1)*5*dx;
    const extent=Math.sqrt(Math.max(0,1-dx*dx));
    const r=21*extent;
    const dy=y-cy;
    const lid=Math.max(.045,1-close);
    let sy=y, sx=x;
    if (r>0 && Math.abs(dy)<r+6) {
      if (Math.abs(dy)<r*lid) {
        sy=cy+dy/lid;
        const weight=extent*Math.max(0,1-Math.abs(dy)/(r*lid));
        sx-=(shift + (right ? -inward : inward))*weight; sy-=rise*weight;
      } else {
        // Pull neighboring lid fur towards the lash line.
        sy=cy+Math.sign(dy)*(r+(Math.abs(dy)-r*lid)*6/(r+6-r*lid));
      }
    }
    const source=4*(Math.max(0,Math.min(75,Math.round(sy)))*207+Math.max(0,Math.min(206,Math.round(sx))));
    const dst=4*(y*207+x);
    for(let k=0;k<4;k++) frame.data[dst+k]=eyePixels.data[source+k];
  }
  ctx.putImageData(frame,0,0);
  lastEyePose=pose;
  return eyePatch;
}

export function creamParts() { return loaded; }
export function loadCreamParts(): Promise<Parts> {
  return ready ??= Promise.all([bodyUrl, leftUrl, rightUrl].map(async (url, index) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    if (index === 0) {
      // Register the original portrait by its eye centers. Feather only the
      // boundary of the patch, keeping the actual eyes, nose and muzzle intact.
      const face = new Image();
      face.src = faceUrl;
      await face.decode();
      const patch = document.createElement('canvas');
      patch.width = 300;
      patch.height = 258;
      const g = patch.getContext('2d')!;
      g.drawImage(face, 0, 0, 300, 258);
      g.translate(150, 129);
      g.scale(150, 129);
      const mask = g.createRadialGradient(0,0,.67,0,0,1);
      mask.addColorStop(0,'black');
      mask.addColorStop(1,'transparent');
      g.globalCompositeOperation = 'destination-in';
      g.fillStyle = mask;
      g.fillRect(-1,-1,2,2);
      ctx.drawImage(patch,318,141);
      eyePixels = ctx.getImageData(370,193,207,76);
    }
    if (index > 0) {
      const fade = ctx.createLinearGradient(0, 0, 0, canvas.height * .18);
      fade.addColorStop(0, 'transparent');
      fade.addColorStop(1, 'black');
      ctx.globalCompositeOperation = 'destination-in';
      ctx.fillStyle = fade;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    return canvas;
  })).then(([body,left,right]) => loaded = {body,left,right}).catch(error => {
    ready = undefined;
    throw error;
  });
}

// Positions are normalized to the torso's height, measured from its bottom center.
export const creamShoulder = {left: {x: -.095,y: .415}, right: {x: .30,y: .335}};
function paintPortrait(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, blink: number, gaze: number, vertical: number, ears: number, convergence = 0) {
  if (!loaded) return;
  const scale=h/loaded.body.height, left=x-loaded.body.width*scale/2;
  const pose = Math.round(ears * 12);
  if (pose > 0) {
    const top = earFrame(loaded.body, pose);
    const split = top.height, rest = loaded.body.height - split;
    ctx.drawImage(top,left,y-h,top.width*scale,split*scale);
    ctx.drawImage(loaded.body,0,split,top.width,rest,left,y-h+split*scale,top.width*scale,rest*scale);
  } else {
    ctx.drawImage(loaded.body,left,y-h,loaded.body.width*scale,h);
  }
  if (blink || gaze || vertical || convergence) {
    const patch=eyes(blink,gaze,vertical,convergence);
    if(patch) ctx.drawImage(patch,left+370*scale,y-h+193*scale,207*scale,76*scale);
  }
}

interface CreamAction {
  yawn: number; stretch: number; scruff: number; swing: number; chin: number;
  groom: number; side: number; washPhase: number; groomLick: number;
  treatLick: number; boop: number; dizzy: number; dizzyPhase: number;
}

// Coordinates in the 680 x 670 registered photograph. Below the chest,
// displacement falls to zero before the curled tail.
export function creamFrame(x: number, y: number, h: number, action: CreamAction) {
  const {yawn, stretch, scruff, swing, chin, groom, side, groomLick, treatLick, boop, dizzy, dizzyPhase} = action;
  const nod = groom * 20 + groomLick * 13 + treatLick * 6;
  const sway = dizzy * Math.sin(dizzyPhase) * 18;
  const lean = side * groom * 24 + stretch * 38 + sway;
  return {x, y: y - Math.min(1, scruff) * .085 * h, h, action,
    crownX: lean + scruff * swing * 6, neckX: lean * .48 - scruff * swing * 22,
    crownY: -yawn * 20 + stretch * 55 - scruff * 46 - chin * 18 + nod - boop * 12,
    neckY: -yawn * 15 + stretch * 36 - scruff * 20 - chin * 43 + nod - boop * 5,
  };
}
type CreamFrame = ReturnType<typeof creamFrame>;

export function creamPoint(frame: CreamFrame, px: number, py: number) {
  const crown = Math.max(0, 1 - py / 375);
  const neck = py < 375 ? 1 - crown : Math.max(0, (555 - py) / 180);
  const scale = frame.h / 670;
  return {
    x: frame.x + (px - 340 + frame.crownX * crown + frame.neckX * neck) * scale,
    y: frame.y + (py - 670 + frame.crownY * crown + frame.neckY * neck) * scale,
  };
}

export function creamZones(frame: CreamFrame) {
  const zone = (x: number, y: number, rx: number, ry: number) =>
    ({...creamPoint(frame, x, y), rx: rx * frame.h / 670, ry: ry * frame.h / 670});
  return {
    nose: zone(465, 300, 46, 28), chin: zone(465, 364, 66, 33),
    head: zone(465, 198, 189, 178), body: zone(320, 442, 278, 175),
  };
}

let chinFur: HTMLCanvasElement | undefined;
function paintMouth(ctx: CanvasRenderingContext2D, action: CreamAction) {
  const lick = Math.max(action.treatLick, action.groomLick);
  const open = Math.max(action.yawn, lick * .23);
  if (open < .015) return;
  ctx.save();
  ctx.translate(465, 328);
  const width = 12 + open * 19, depth = open * 47;
  if (action.yawn > .04 && loaded) {
    if (!chinFur) {
      chinFur = document.createElement('canvas');
      chinFur.width = 110;
      chinFur.height = 54;
      const fur = chinFur.getContext('2d')!;
      fur.drawImage(loaded.body, 410, 326, 110, 54, 0, 0, 110, 54);
      fur.scale(55, 27);
      const edge = fur.createRadialGradient(1, 1, .45, 1, 1, 1);
      edge.addColorStop(0, 'black');
      edge.addColorStop(1, 'transparent');
      fur.globalCompositeOperation = 'destination-in';
      fur.fillStyle = edge;
      fur.fillRect(0, 0, 2, 2);
    }
    ctx.drawImage(chinFur, -55, -2 + depth * .64);
  }
  const shade = ctx.createLinearGradient(0, -2, 0, depth);
  shade.addColorStop(0, '#38231f');
  shade.addColorStop(.55, '#542f32');
  shade.addColorStop(1, '#a46a6e');
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.moveTo(-width, -2);
  ctx.quadraticCurveTo(-width * .52, 3, 0, 0);
  ctx.quadraticCurveTo(width * .46, 3, width, -2);
  ctx.bezierCurveTo(width * .8, depth * 1.27, -width * .8, depth * 1.27, -width, -2);
  ctx.fill();
  if (action.yawn > .4) {
    ctx.fillStyle = '#cbb6a2';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * width * .84, 0);
      ctx.quadraticCurveTo(side * width * .82, depth * .23, side * width * .63, 1);
      ctx.fill();
    }
  }
  const tongue = Math.max(lick, action.yawn * .72);
  const dx = action.side * action.groomLick * 15;
  const base = depth * .56, end = depth * .88 + lick * 22;
  const pink = ctx.createLinearGradient(0, base, 0, end);
  pink.addColorStop(0, '#99565d');
  pink.addColorStop(1, '#d99291');
  ctx.fillStyle = pink;
  ctx.beginPath();
  ctx.moveTo(-width * .54 * tongue, base);
  ctx.quadraticCurveTo(dx * .4, base - 4 * tongue, width * .54 * tongue, base);
  ctx.bezierCurveTo(dx + 15 * tongue, end, dx - 13 * tongue, end + 3 * tongue, -width * .54 * tongue, base);
  ctx.fill();
  ctx.restore();
}

let movingPortrait: CanvasRenderingContext2D | undefined;
export function drawCreamBody(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, blink=0, gaze=0, vertical=0, ears=0, frame?: CreamFrame) {
  if (!loaded) return;
  const a = frame?.action;
  if (!frame || !a || Math.max(a.yawn, a.stretch, a.scruff, a.chin, a.groom, a.treatLick, a.groomLick, a.boop, a.dizzy) < .005) {
    paintPortrait(ctx, x, y, h, blink, gaze, vertical, ears);
    return;
  }
  if (!movingPortrait) {
    const canvas = document.createElement('canvas');
    canvas.width = 680;
    canvas.height = 670;
    movingPortrait = canvas.getContext('2d')!;
  }
  const g = movingPortrait;
  g.clearRect(0, 0, 680, 670);
  const close = Math.max(blink, a.yawn, a.chin * .90, a.stretch * .70, a.groom * .43);
  const look = gaze * (1 - a.boop) + a.dizzy * Math.cos(a.dizzyPhase) * 2.8;
  const up = vertical + a.boop * 2 + a.dizzy * Math.sin(a.dizzyPhase) * 4;
  paintPortrait(g, 340, 670, 670, close, look, up, ears, a.boop);
  paintMouth(g, a);
  const scale = h / 670;
  for (const [start, end] of [[0, 375], [375, 555], [555, 670]]) {
    const top = creamPoint(frame, 0, start), bottom = creamPoint(frame, 0, end);
    ctx.save();
    ctx.transform(scale, 0, (bottom.x-top.x)/(end-start), (bottom.y-top.y)/(end-start), top.x, top.y);
    // Overlap by a display pixel to avoid transparent seams at fractional zoom.
    const rows = Math.min(670 - start, end - start + 1 / scale);
    ctx.drawImage(g.canvas, 0, start, 680, rows, 0, 0, 680, rows);
    ctx.restore();
  }
}

// The portrait's face sits to the right of its shoulders. Tilt the back
// away from the bezel on both sides, keeping the eyes inside the window.
export function creamPeek(frame: CreamFrame, left: boolean, hover: number) {
  const head = creamPoint(frame, 465, 210);
  return {head, inset: frame.h * (.18 + .065 * hover), tilt: left ? 1.08 : 2.06};
}

export function creamPeekTip(frame: CreamFrame, side: 'left' | 'right', tip: {x:number; y:number}, amount: number) {
  if (amount <= 0) return tip;
  const grip = side === 'left' ? creamPoint(frame, 236, 144) : creamPoint(frame, 684, 382);
  const t = Math.min(1, amount / .8);
  const blend = t * t * (3 - 2 * t);
  return { x: tip.x + (grip.x - tip.x) * blend, y: tip.y + (grip.y - tip.y) * blend };
}

export function creamPawTip(frame: CreamFrame, side: 'left' | 'right', tipX: number, tipY: number) {
  const a = frame.action, sign = side === 'left' ? -1 : 1;
  if (a.scruff > .005) {
    const weight = Math.min(1, a.scruff);
    const target = creamPoint(frame, side === 'left' ? 243 : 543, 704 + sign * a.swing * 9);
    return {x: tipX + (target.x + a.swing * frame.h * .035 - tipX) * weight, y: tipY + (target.y-tipY) * weight};
  }
  if (!a.groom || a.side !== sign) return {x: tipX, y: tipY};
  const phase = Math.max(0, Math.min(2, (a.washPhase - .44) / .2));
  const wipe = Math.sin(Math.PI * (phase % 1)) ** 2;
  const target = creamPoint(frame, 465 + sign * (12 + wipe * 112), 352 - wipe * 162);
  return {x: tipX + (target.x-tipX) * a.groom, y: tipY + (target.y-tipY) * a.groom};
}
export function drawCreamLeg(
  ctx: CanvasRenderingContext2D, side: 'left' | 'right', x: number, y: number,
  h: number, tipX: number, tipY: number, pressure = 0, wristRoll = 0, frame?: CreamFrame,
) {
  if (!loaded) return;
  const img = loaded[side];
  const shoulder = creamShoulder[side];
  const sign = side === 'left' ? -1 : 1;
  const root = frame && creamPoint(frame, 340 + shoulder.x * 670, 670 * (1 - shoulder.y));
  const rootX = root?.x ?? x + shoulder.x * h;
  const rootY = root?.y ?? y - shoulder.y * h;
  const dx = tipX - rootX, dy = tipY - rootY;
  const press = Math.min(1, Math.max(0, pressure));
  const reach = Math.hypot(dx, dy) / h;
  const tuck = Math.max(0, Math.min(1, (.56 - reach) / .36));
  const raised = Math.max(0, Math.min(1, (.18 - dy / h) / .22));
  const pieces = legPieces(img);

  // The elbow tracks outside the line of the paw. Keep room for the wrist
  // when it passes the chest so a short reach cannot invert the forearm.
  const outward = sign * dx;
  const deskOffset = .42 * outward + h * (.018 + .105 * tuck);
  const cheekOffset = .28 * outward + .024 * h;
  const elbowX = rootX + sign * (deskOffset + (cheekOffset - deskOffset) * raised);
  const elbowY = rootY + Math.max(.105 * h, .46 * dy) + .035 * h * raised;
  const upperLength = Math.hypot(elbowX - rootX, elbowY - rootY);
  const foreX = tipX - elbowX, foreY = tipY - elbowY;
  const foreLength = Math.hypot(foreX, foreY);
  const joint = h * (.071 - .018 * raised);
  // The first rows of shoulder fur feather into the chest. Keep this fringe
  // behind the anchor even for a long diagonal reach to the opposite side.
  const shoulderOverlap = Math.max(joint, (upperLength + joint) * .23);
  const width = h * (.222 + .014 * tuck - .032 * raised);

  // At near-zero projected forearm length the wrist direction is undefined.
  // The rounded paw hides the elbow as it passes in front of it.
  const overlap = Math.max(0, Math.min(1, (.14 * h - foreLength) / (.09 * h)));
  const aimX = foreX - sign * overlap * .14 * h;
  const aimY = foreY + overlap * .05 * h;

  ctx.save();
  ctx.translate(rootX, rootY);
  ctx.rotate(Math.atan2(rootX - elbowX, elbowY - rootY));
  ctx.drawImage(pieces.upper, -width / 2, -shoulderOverlap, width, upperLength + shoulderOverlap + joint);
  ctx.restore();

  // Keep the striped forearm and toes on one axis. Foreshortening affects
  // the sleeve, while the pads retain their shape even during a face wash.
  const padHeight = h * (.117 - .015 * press - .038 * overlap);
  const padWidth = h * (.218 + .009 * press - .014 * Math.abs(wristRoll));
  const cuff = Math.max(joint, foreLength * .23);
  const cut = Math.floor(img.height * .79);
  ctx.save();
  ctx.translate(tipX, tipY);
  ctx.rotate(Math.atan2(-aimX, aimY));
  const length = Math.max(foreLength + cuff, padHeight + joint);
  ctx.drawImage(pieces.lower, -padWidth / 2, -length, padWidth, length - padHeight + .7);
  ctx.drawImage(img, 0, cut, img.width, img.height - cut, -padWidth / 2, -padHeight, padWidth, padHeight);
  ctx.restore();
}

const legCache = new WeakMap<HTMLCanvasElement, {upper: HTMLCanvasElement; lower: HTMLCanvasElement}>();

// Feather the two overlapping fur cuffs once, keeping the elbow opaque at
// every angle. Source rows are shared across the joint to match the stripes.
function legPieces(img: HTMLCanvasElement) {
  const cached = legCache.get(img);
  if (cached) return cached;
  function piece(from: number, to: number, upper: boolean) {
    const canvas = document.createElement('canvas');
    const start = Math.floor(img.height * from);
    canvas.width = img.width;
    canvas.height = Math.floor(img.height * to) - start;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, -start);
    // Round the overlapping ends so a folded elbow has no square cut edge.
    ctx.translate(canvas.width / 2, canvas.height * (upper ? .79 : .21));
    ctx.scale(canvas.width * .53, canvas.height * (upper ? .21 : -.21));
    const mask = ctx.createRadialGradient(0, 0, .73, 0, 0, 1);
    mask.addColorStop(0, 'black');
    mask.addColorStop(1, 'transparent');
    // Limit destination-in to the cuff; the rest of the limb must stay opaque.
    ctx.beginPath();
    ctx.rect(-1, 0, 2, 1);
    ctx.clip();
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = mask;
    ctx.fillRect(-1, 0, 2, 1);
    return canvas;
  }
  const parts = {upper: piece(0, .56, true), lower: piece(.33, .79, false)};
  legCache.set(img, parts);
  return parts;
}
