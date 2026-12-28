import { BONES, JOINTS, mix, project, type Joints, type Rig, type Vec } from './rig';

type Context = CanvasRenderingContext2D;
const orange = '#ff702e';
const ink = '#18191c';
const wrist = (i: number) => i === 15 || i === 16;
const dot = (ctx: Context, p: Vec, r: number) => {
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, 2 * Math.PI);
  ctx.fill();
};
const line = (ctx: Context, a: Vec, b: Vec) => {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.stroke();
};
const center = (a: Vec | null, b: Vec | null) => (a && b ? mix(a, b, 0.5) : null);

export function drawOverlay(
  ctx: Context,
  pose: Joints,
  w: number,
  h: number,
  aspect: number,
  viewport?: { left: number; top: number; width: number; height: number },
  trail: Joints[] = [],
) {
  const width = viewport?.width ?? Math.min(w, h * aspect),
    height = viewport?.height ?? width / aspect;
  const left = viewport?.left ?? (w - width) / 2,
    top = viewport?.top ?? (h - height) / 2;
  ctx.save();
  ctx.translate(left, top);
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();
  const points = pose.map((p) => p && { x: p.x * width, y: p.y * height, z: p.z });
  const size = Math.max(1.45, Math.min(2.6, Math.min(w, h) * 0.0055));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const id of [15, 16]) {
    let last = points[id];
    for (let k = 0; k < trail.length; k++) {
      const joint = trail[k][id];
      if (!last || !joint) break;
      const next = { x: joint.x * width, y: joint.y * height, z: 0 };
      ctx.globalAlpha = 0.95 * (1 - k / trail.length);
      ctx.lineWidth = size * 1.5;
      ctx.strokeStyle = '#ff873e';
      line(ctx, last, next);
      last = next;
    }
  }
  ctx.globalAlpha = 1;
  const paths = new Path2D();
  for (const [i, j] of BONES) {
    const a = points[i],
      b = points[j];
    if (!a || !b) continue;
    paths.moveTo(a.x, a.y);
    paths.lineTo(b.x, b.y);
  }
  ctx.lineWidth = size + 2.25;
  ctx.strokeStyle = '#12121299';
  ctx.stroke(paths);
  ctx.lineWidth = size;
  ctx.strokeStyle = '#fff';
  ctx.stroke(paths);
  ctx.strokeStyle = '#141414';
  ctx.lineWidth = 1.2;
  for (const i of JOINTS) {
    const p = points[i];
    if (!p) continue;
    ctx.fillStyle = wrist(i) ? orange : '#fff';
    dot(ctx, p, size * (wrist(i) ? 2.15 : i >= 29 && i <= 32 ? 1.14 : 1.45));
    ctx.stroke();
    if (wrist(i)) {
      ctx.fillStyle = '#fff';
      dot(ctx, p, size * 0.64);
    }
  }
  ctx.restore();
  return points.map((p) =>
    p && p.x >= 0 && p.x <= width && p.y >= 0 && p.y <= height ? { ...p, x: p.x + left, y: p.y + top } : null,
  );
}

function bone(ctx: Context, a: Vec, b: Vec, width: number) {
  const dx = b.x - a.x,
    dy = b.y - a.y;
  const r = width / (2 * Math.hypot(dx, dy) || 1);
  const nx = -dy * r,
    ny = dx * r;
  const gradient = ctx.createLinearGradient(a.x - nx, a.y - ny, a.x + nx, a.y + ny);
  gradient.addColorStop(0, '#151619');
  gradient.addColorStop(0.3, '#525458');
  gradient.addColorStop(0.55, '#303134');
  gradient.addColorStop(1, '#101114');
  ctx.lineWidth = width;
  ctx.strokeStyle = gradient;
  line(ctx, a, b);
}

function sphere(ctx: Context, p: Vec, radius: number, accent = false) {
  const lightX = p.x - radius * 0.31,
    lightY = p.y - radius * 0.42;
  const gradient = ctx.createRadialGradient(lightX, lightY, radius * 0.06, lightX, lightY, radius * 1.6);
  gradient.addColorStop(0, accent ? '#ffb785' : 'white');
  gradient.addColorStop(0.46, accent ? orange : '#f7f7f7');
  gradient.addColorStop(1, accent ? '#cc3b04' : '#aaaeb3');
  ctx.fillStyle = ink;
  dot(ctx, p, radius * 1.22);
  ctx.fillStyle = gradient;
  dot(ctx, p, radius);
}

type Camera = { yaw: number; pitch: number };
function ground(ctx: Context, floor: number, scale: number, camera: Camera, pose: Joints | null) {
  const tilt = Math.sin(camera.pitch);
  ctx.save();
  ctx.translate(0, floor * scale * Math.cos(camera.pitch));
  ctx.scale(scale, -scale * tilt);
  ctx.rotate(camera.yaw);
  const grid = ctx.createRadialGradient(0, 0, 0.15, 0, 0, 2.8);
  grid.addColorStop(0, '#91959865');
  grid.addColorStop(1, '#91959800');
  ctx.strokeStyle = grid;
  ctx.lineWidth = 1 / scale;
  ctx.beginPath();
  for (let i = -11; i <= 11; i++) {
    ctx.moveTo(i * 0.25, -2.8);
    ctx.lineTo(i * 0.25, 2.8);
    ctx.moveTo(-2.8, i * 0.25);
    ctx.lineTo(2.8, i * 0.25);
  }
  ctx.stroke();
  ctx.strokeStyle = '#9b9c9f8c';
  ctx.lineWidth = 1.5 / scale;
  ctx.beginPath();
  ctx.arc(0, 0, 0.85, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = orange;
  ctx.fillRect(-0.018, -0.94, 0.036, 0.18);
  const shadow = (x: number, z: number, size: number, color: string) => {
    const g = ctx.createRadialGradient(x, z, 0, x, z, size);
    g.addColorStop(0, color);
    g.addColorStop(1, '#14141900');
    ctx.fillStyle = g;
    ctx.fillRect(x - size, z - size, size * 2, size * 2);
  };
  if (pose) {
    shadow(0, 0, 0.76, '#13151624');
    for (const i of [29, 30, 31, 32]) {
      const p = pose[i];
      if (p) {
        ctx.globalAlpha = Math.max(0, Math.min(1, 1 - (floor - p.y) * 3));
        shadow(p.x, p.z, 0.21, '#12131642');
      }
    }
  }
  ctx.restore();
}

export function drawWorld(ctx: Context, pose: Joints | null, rig: Rig, w: number, h: number, camera: Camera) {
  const { yaw, pitch } = camera;
  const { floor, top, radius } = rig;
  const span = (floor - top) * Math.cos(pitch) + Math.sin(pitch) * (radius + 0.86);
  const scale = Math.min((h * 0.9) / span, (w * 0.85) / (radius * 2));
  ctx.save();
  const originY = h / 2 - (((floor + top) * Math.cos(pitch) + (0.86 - radius) * Math.sin(pitch)) * scale) / 2;
  ctx.translate(w / 2, originY);
  ctx.lineCap = 'round';
  ground(ctx, floor, scale, camera, pose);
  if (!pose) {
    ctx.restore();
    return;
  }

  const projectPoint = (p: Vec) => {
    const q = project(p, yaw, pitch);
    return { x: q.x * scale, y: q.y * scale, z: q.z };
  };
  const points = pose.map((p) => p && projectPoint(p));
  for (const i of [15, 16]) if (!points[i - 2]) points[i] = null;
  for (const i of [29, 30, 31, 32]) if (!points[27 + (i % 2 === 0 ? 1 : 0)]) points[i] = null;
  const parts: { depth: number; draw: () => void }[] = [];
  const link = (a: Vec | null, b: Vec | null, width: number) => {
    if (!a || !b) return;
    // Divide receding segments for correct joint occlusion at either end.
    const count = Math.min(10, Math.max(1, Math.ceil(Math.abs(a.z - b.z) / 0.075)));
    for (let i = 0; i < count; i++) {
      const start = mix(a, b, i / count),
        end = mix(a, b, (i + 1) / count);
      parts.push({ depth: (start.z + end.z) / 2, draw: () => bone(ctx, start, end, scale * width) });
    }
  };
  const shoulder = center(points[11], points[12]),
    hip = points[33];
  // Connect the shoulder and hip girdles through a central articulated spine.
  link(shoulder, hip, 0.071);
  if (shoulder && hip) {
    const ribs = mix(shoulder, hip, 0.36);
    link(points[11], ribs, 0.031);
    link(points[12], ribs, 0.031);
    const pelvis = mix(shoulder, hip, 0.75);
    link(pelvis, points[23], 0.036);
    link(pelvis, points[24], 0.036);
  }
  for (const [i, j] of BONES) {
    if (shoulder && hip && ((i === 11 && j === 23) || (i === 12 && j === 24))) continue;
    const width =
      j === 12 || j === 24 || j === 33
        ? 0.065
        : j === 25 || j === 26
          ? 0.083
          : j === 27 || j === 28
            ? 0.066
            : j >= 29
              ? 0.032
              : 0.056;
    link(points[i], points[j], width);
  }
  for (const i of JOINTS) {
    const p = points[i];
    if (!p) continue;
    const radius = i >= 29 && i <= 32 ? 0.025 : i >= 23 ? 0.041 : 0.035;
    parts.push({ depth: p.z - 0.058, draw: () => sphere(ctx, p, radius * scale, wrist(i)) });
  }
  parts.sort((a, b) => b.depth - a.depth).forEach((part) => part.draw());
  ctx.restore();
  return points.map((p) => p && { ...p, x: p.x + w / 2, y: p.y + originY });
}

/** Work in CSS pixels after applying both the camera and the letterbox transform. */
export function drawSelection(
  ctx: Context,
  points: Joints,
  index: number,
  w: number,
  h: number,
  world: boolean,
  tag: HTMLElement | null,
) {
  if (!JOINTS.includes(index)) return null;
  const joint = points[index];
  if (!joint || joint.x < 0 || joint.x > w || joint.y < 0 || joint.y > h) return null;
  const r = Math.min(11, Math.max(6, Math.min(w, h) * 0.022));
  const pin = { x: joint.x, y: joint.y, z: 0 };
  let best: { x: number; y: number; cost: number } | undefined;
  ctx.save();
  if (tag) {
    const width = tag.offsetWidth,
      height = tag.offsetHeight;
    const gap = Math.max(24, Math.min(w * 0.11, 64));
    const padding = 10;
    const clamp = (n: number, max: number) => Math.max(padding, Math.min(n, max - padding));
    // Prefer the outer side of the body, then avoid limbs and the camera controls.
    const torso = [11, 12, 23, 24].map((i) => points[i]?.x).filter((x): x is number => x != null);
    const centerX = torso.length ? torso.reduce((sum, x) => sum + x, 0) / torso.length : w / 2;
    const side = pin.x > centerX ? 1 : -1;
    for (const dir of [side, -side])
      for (const offset of [-0.42, 0.42, -1.3, 1.3, 0]) {
        const x = clamp(pin.x + (dir > 0 ? gap : -gap - width), w - width);
        const y = clamp(pin.y + offset * gap - height / 2, h - height);
        const near = (p: Vec) =>
          p.x > x - 12 && p.x < x + width + 12 && p.y > y - 12 && p.y < y + height + 12;
        let cost = (dir === side ? 0 : 8) + (offset === -0.42 ? 0 : offset === 0.42 ? 1 : 3);
        if (world && ((x + width > w - 62 && y + height > h - 62) || (x < 78 && y + height > h - 42)))
          cost += 150;
        if (near(pin)) cost += 300;
        for (const p of points) if (p && near(p)) cost += 30;
        for (const [i, j] of BONES) {
          const a = points[i],
            b = points[j];
          if (a && b && near(mix(a, b, 0.5))) cost += 20;
        }
        if (!best || cost < best.cost) best = { x, y, cost };
      }
    if (best && best.cost < 150 && width + 2 * padding <= w && height + 2 * padding <= h) {
      const end = { x: best.x + width / 2, y: best.y + height / 2, z: 0 };
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = world ? '#ffffffdc' : '#131313b3';
      line(ctx, pin, end);
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = orange;
      line(ctx, pin, end);
    } else best = undefined;
  }
  ctx.fillStyle = '#151515';
  dot(ctx, pin, r + 1.4);
  ctx.fillStyle = 'white';
  dot(ctx, pin, r);
  ctx.fillStyle = orange;
  dot(ctx, pin, r - 1.7);
  ctx.restore();
  return best;
}
