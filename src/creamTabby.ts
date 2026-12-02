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

function eyes(blink: number, gaze: number, vertical: number) {
  if (!eyePixels) return;
  if (blink >= .76) return closedEyes ??= makeClosedEyes(eyePixels);
  const close = Math.round(Math.min(1,Math.max(0,blink))*12)/12;
  const shift = Math.round(gaze*4), rise = Math.round(vertical*2);
  const pose = [close,shift,rise].join('/');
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
        sx-=shift*weight; sy-=rise*weight;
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
      const fade = ctx.createLinearGradient(0, 0, 0, canvas.height * .32);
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
export const creamShoulder = {left: {x: -.11,y: .44}, right: {x: .32,y: .41}};
export function drawCreamBody(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, blink=0, gaze=0, vertical=0, ears=0) {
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
  if (blink || gaze || vertical) {
    const patch=eyes(blink,gaze,vertical);
    if(patch) ctx.drawImage(patch,left+370*scale,y-h+193*scale,207*scale,76*scale);
  }
}
export function drawCreamLeg(
  ctx: CanvasRenderingContext2D, side: 'left' | 'right', x: number, y: number,
  h: number, tipX: number, tipY: number, pressure = 0,
) {
  if (!loaded) return;
  const img = loaded[side];
  const shoulder = creamShoulder[side];
  const sign = side === 'left' ? -1 : 1;
  // Let the shoulder blade follow a long reach underneath the chest fur.
  const rootX = x + shoulder.x * h;
  const rootY = y - shoulder.y * h;
  const dx = tipX - rootX;
  const dy = tipY - rootY;
  const slide = Math.min(.15, Math.max(0, Math.hypot(dx, dy) / h - .49) * .33);
  const reachX = dx * (1 - slide);
  const reachY = dy * (1 - slide);
  const reach = Math.max(1, Math.hypot(reachX, reachY));
  const angle = Math.atan2(-reachX, reachY);
  // Keep the pads facing the desk even when the forearm reaches sideways.
  const wristAngle = angle - .44 * Math.sin(angle);
  const sin = Math.sin(wristAngle), cos = Math.cos(wristAngle);
  const startX = -reachX * cos - reachY * sin;
  const startY = reachX * sin - reachY * cos;
  const press = Math.min(1, Math.max(0, pressure));
  const pawLength = Math.min(h * (.122 - .02 * press), -startY * .45);
  const wristY = -pawLength;
  const width = h * .19;
  const forearmRows = Math.floor(img.height * .79);
  const padWidth = width * (1 + .06 * press);
  const bend = sign * h * .085 * Math.max(.14, 1 - reach / h);
  const sections = 16;

  ctx.save();
  ctx.translate(tipX, tipY);
  ctx.rotate(wristAngle);
  let lastX = startX, lastY = startY;
  for (let i = 1; i <= sections; i++) {
    const t = i / sections, u = 1 - t;
    const cx = u * u * startX + 2 * u * t * (startX * .64 + bend);
    const cy = startY + (wristY - startY) * t;
    // Shear along the centerline with shared transverse edges. The fur
    // remains continuous across sections as the elbow folds.
    const span = Math.max(.001, cy - lastY);
    ctx.save();
    ctx.transform(1, 0, (cx - lastX) / span, 1, lastX, lastY);
    ctx.drawImage(img, 0, forearmRows * (i - 1) / sections, img.width, forearmRows / sections,
      -padWidth / 2, 0, padWidth, span + .35);
    ctx.restore();
    lastX = cx; lastY = cy;
  }
  // The toes form one piece. Reaching for distant keys lengthens the
  // forearm projection without stretching the pads or splitting the claws.
  ctx.drawImage(img, 0, forearmRows, img.width, img.height - forearmRows,
    -padWidth / 2, wristY, padWidth, pawLength);
  ctx.restore();
}
