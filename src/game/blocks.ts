import * as THREE from 'three';
import { mulberry32 } from './noise';

export type BlockType =
  | 'grass'
  | 'dirt'
  | 'stone'
  | 'sand'
  | 'cobble'
  | 'log'
  | 'planks'
  | 'leaves'
  | 'glass'
  | 'brick'
  | 'bedrock'
  | 'water';

export interface BlockDef {
  name: string;
  particle: string; // 粒子颜色
  pitch: number; // 音效音高系数
  solid: boolean;
}

export const BLOCK_DEFS: Record<BlockType, BlockDef> = {
  grass: { name: '草方块', particle: '#6da84f', pitch: 1.0, solid: true },
  dirt: { name: '泥土', particle: '#8a5a34', pitch: 0.95, solid: true },
  stone: { name: '石头', particle: '#8d8d8d', pitch: 0.7, solid: true },
  sand: { name: '沙子', particle: '#d9cf9a', pitch: 1.15, solid: true },
  cobble: { name: '圆石', particle: '#7a7a7a', pitch: 0.75, solid: true },
  log: { name: '原木', particle: '#6b4a26', pitch: 0.85, solid: true },
  planks: { name: '木板', particle: '#b08a4f', pitch: 0.9, solid: true },
  leaves: { name: '树叶', particle: '#3f7a24', pitch: 1.3, solid: true },
  glass: { name: '玻璃', particle: '#c8e8f0', pitch: 1.5, solid: true },
  brick: { name: '砖块', particle: '#9c4f3a', pitch: 0.8, solid: true },
  bedrock: { name: '基岩', particle: '#3a3a3a', pitch: 0.5, solid: true },
  water: { name: '水', particle: '#3a6fd8', pitch: 1.2, solid: false },
};

/** 快捷栏顺序 */
export const HOTBAR: BlockType[] = [
  'grass',
  'dirt',
  'stone',
  'sand',
  'cobble',
  'log',
  'planks',
  'leaves',
  'glass',
  'brick',
];

export const SIZE = 16;

function cv(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = SIZE;
  c.height = SIZE;
  return [c, c.getContext('2d')!];
}

/** 在 16x16 上铺底色 + 随机噪点 */
function speckle(
  ctx: CanvasRenderingContext2D,
  base: string,
  spots: string[],
  density: number,
  seed: number
) {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, SIZE, SIZE);
  const rnd = mulberry32(seed);
  const n = Math.floor(SIZE * SIZE * density);
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = spots[Math.floor(rnd() * spots.length)];
    ctx.fillRect(Math.floor(rnd() * SIZE), Math.floor(rnd() * SIZE), 1, 1);
  }
}

/* ---------------- 各贴图 ---------------- */

function texGrassTop(): HTMLCanvasElement {
  const [c, ctx] = cv();
  speckle(ctx, '#67a83e', ['#5d9c37', '#74b84a', '#558f31', '#7fc253'], 0.5, 11);
  return c;
}

function texGrassSide(): HTMLCanvasElement {
  const [c, ctx] = cv();
  speckle(ctx, '#8a5a34', ['#7c4f2c', '#96653c', '#6e4526', '#a07047'], 0.45, 22);
  // 顶部草皮，锯齿下缘
  const rnd = mulberry32(33);
  for (let x = 0; x < SIZE; x++) {
    const h = 3 + Math.floor(rnd() * 3);
    for (let y = 0; y < h; y++) {
      ctx.fillStyle = y === 0 ? '#7fc253' : ['#67a83e', '#5d9c37', '#74b84a'][Math.floor(rnd() * 3)];
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return c;
}

function texDirt(): HTMLCanvasElement {
  const [c, ctx] = cv();
  speckle(ctx, '#8a5a34', ['#7c4f2c', '#96653c', '#6e4526', '#a07047', '#5f3b20'], 0.5, 44);
  return c;
}

function texStone(): HTMLCanvasElement {
  const [c, ctx] = cv();
  speckle(ctx, '#8d8d8d', ['#828282', '#989898', '#787878', '#a2a2a2'], 0.45, 55);
  return c;
}

function texSand(): HTMLCanvasElement {
  const [c, ctx] = cv();
  speckle(ctx, '#dbd3a0', ['#cfc690', '#e6deaf', '#c4ba82', '#efe7bd'], 0.5, 66);
  return c;
}

function texCobble(): HTMLCanvasElement {
  const [c, ctx] = cv();
  speckle(ctx, '#7a7a7a', ['#6b6b6b', '#8a8a8a', '#5f5f5f'], 0.4, 77);
  const rnd = mulberry32(78);
  // 石块轮廓
  ctx.fillStyle = '#565656';
  for (let i = 0; i < 7; i++) {
    const x = Math.floor(rnd() * 13);
    const y = Math.floor(rnd() * 13);
    const w = 2 + Math.floor(rnd() * 3);
    const h = 1 + Math.floor(rnd() * 2);
    ctx.fillRect(x, y, w, 1);
    ctx.fillRect(x, y + h, w, 1);
    ctx.fillRect(x, y, 1, h);
    ctx.fillRect(x + w, y, 1, h);
  }
  return c;
}

function texLogSide(): HTMLCanvasElement {
  const [c, ctx] = cv();
  const cols = ['#6b4a26', '#5d3f1f', '#7a552c', '#553918', '#8a6236'];
  for (let x = 0; x < SIZE; x++) {
    ctx.fillStyle = cols[x % cols.length === 0 ? 0 : (x * 7) % cols.length];
    ctx.fillRect(x, 0, 1, SIZE);
  }
  const rnd = mulberry32(88);
  for (let i = 0; i < 30; i++) {
    ctx.fillStyle = rnd() > 0.5 ? '#4e3315' : '#8a6236';
    ctx.fillRect(Math.floor(rnd() * SIZE), Math.floor(rnd() * SIZE), 1, 2 + Math.floor(rnd() * 3));
  }
  return c;
}

function texLogTop(): HTMLCanvasElement {
  const [c, ctx] = cv();
  speckle(ctx, '#b08a4f', ['#a37e45', '#bd975b'], 0.3, 99);
  ctx.strokeStyle = '#6b4a26';
  ctx.lineWidth = 1;
  for (const r of [2.5, 5, 7.2]) {
    ctx.strokeRect(8 - r, 8 - r, r * 2, r * 2);
  }
  ctx.fillStyle = '#6b4a26';
  ctx.fillRect(0, 0, SIZE, 1);
  ctx.fillRect(0, SIZE - 1, SIZE, 1);
  ctx.fillRect(0, 0, 1, SIZE);
  ctx.fillRect(SIZE - 1, 0, 1, SIZE);
  return c;
}

function texPlanks(): HTMLCanvasElement {
  const [c, ctx] = cv();
  speckle(ctx, '#b08a4f', ['#a37e45', '#bd975b', '#987340'], 0.35, 111);
  ctx.fillStyle = '#7c5a2c';
  for (const y of [3, 7, 11, 15]) ctx.fillRect(0, y, SIZE, 1);
  ctx.fillRect(4, 0, 1, 3);
  ctx.fillRect(11, 4, 1, 3);
  ctx.fillRect(6, 8, 1, 3);
  ctx.fillRect(13, 12, 1, 3);
  return c;
}

function texLeaves(): HTMLCanvasElement {
  const [c, ctx] = cv();
  speckle(ctx, '#3f7a24', ['#356a1d', '#4a8a2c', '#2d5c17', '#57993a'], 0.6, 122);
  const rnd = mulberry32(123);
  ctx.clearRect(0, 0, SIZE, SIZE);
  // 重新绘制，保留透明孔洞
  speckle(ctx, '#3f7a24', ['#356a1d', '#4a8a2c', '#2d5c17', '#57993a'], 0.6, 122);
  for (let i = 0; i < 14; i++) {
    ctx.clearRect(Math.floor(rnd() * SIZE), Math.floor(rnd() * SIZE), 1, 1);
  }
  return c;
}

function texGlass(): HTMLCanvasElement {
  const [c, ctx] = cv();
  ctx.clearRect(0, 0, SIZE, SIZE);
  ctx.fillStyle = 'rgba(200,232,240,0.95)';
  ctx.fillRect(0, 0, SIZE, 1);
  ctx.fillRect(0, SIZE - 1, SIZE, 1);
  ctx.fillRect(0, 0, 1, SIZE);
  ctx.fillRect(SIZE - 1, 0, 1, SIZE);
  // 对角高光
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = 2; i < 6; i++) ctx.fillRect(i, 6 - i + 2, 1, 1);
  for (let i = 6; i < 12; i++) ctx.fillRect(i, 16 - i + 1, 1, 1);
  ctx.fillStyle = 'rgba(210,240,248,0.28)';
  ctx.fillRect(1, 1, SIZE - 2, SIZE - 2);
  return c;
}

function texBrick(): HTMLCanvasElement {
  const [c, ctx] = cv();
  speckle(ctx, '#9c4f3a', ['#8f4633', '#a95843', '#834030'], 0.3, 144);
  ctx.fillStyle = '#c9c0b4';
  for (const y of [0, 4, 8, 12]) ctx.fillRect(0, y, SIZE, 1);
  const offsets = [0, 4, 8, 12];
  offsets.forEach((y, row) => {
    const off = row % 2 === 0 ? 0 : 4;
    for (let x = off; x < SIZE; x += 8) ctx.fillRect(x, y, 1, 4);
  });
  return c;
}

function texBedrock(): HTMLCanvasElement {
  const [c, ctx] = cv();
  speckle(ctx, '#4a4a4a', ['#333333', '#5f5f5f', '#262626', '#6e6e6e'], 0.6, 155);
  return c;
}

function texWater(): HTMLCanvasElement {
  const [c, ctx] = cv();
  speckle(ctx, '#3a6fd8', ['#3567cc', '#4278e0', '#2f5cb8'], 0.35, 166);
  return c;
}

/* ---------------- 缓存 ---------------- */

export interface BlockCanvases {
  top: HTMLCanvasElement;
  side: HTMLCanvasElement;
  bottom: HTMLCanvasElement;
}

let canvasCache: Record<BlockType, BlockCanvases> | null = null;

export function getBlockCanvases(): Record<BlockType, BlockCanvases> {
  if (canvasCache) return canvasCache;
  const grassTop = texGrassTop();
  const grassSide = texGrassSide();
  const dirt = texDirt();
  const stone = texStone();
  const sand = texSand();
  const cobble = texCobble();
  const logSide = texLogSide();
  const logTop = texLogTop();
  const planks = texPlanks();
  const leaves = texLeaves();
  const glass = texGlass();
  const brick = texBrick();
  const bedrock = texBedrock();
  const water = texWater();
  canvasCache = {
    grass: { top: grassTop, side: grassSide, bottom: dirt },
    dirt: { top: dirt, side: dirt, bottom: dirt },
    stone: { top: stone, side: stone, bottom: stone },
    sand: { top: sand, side: sand, bottom: sand },
    cobble: { top: cobble, side: cobble, bottom: cobble },
    log: { top: logTop, side: logSide, bottom: logTop },
    planks: { top: planks, side: planks, bottom: planks },
    leaves: { top: leaves, side: leaves, bottom: leaves },
    glass: { top: glass, side: glass, bottom: glass },
    brick: { top: brick, side: brick, bottom: brick },
    bedrock: { top: bedrock, side: bedrock, bottom: bedrock },
    water: { top: water, side: water, bottom: water },
  };
  return canvasCache;
}

function toTexture(canvas: HTMLCanvasElement): THREE.Texture {
  const t = new THREE.CanvasTexture(canvas);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

let materialCache: Record<BlockType, THREE.Material | THREE.Material[]> | null = null;

export function getBlockMaterials(): Record<BlockType, THREE.Material | THREE.Material[]> {
  if (materialCache) return materialCache;
  const C = getBlockCanvases();
  const lam = (
    canvas: HTMLCanvasElement,
    opts: THREE.MeshLambertMaterialParameters = {}
  ) => new THREE.MeshLambertMaterial({ map: toTexture(canvas), ...opts });

  // BoxGeometry 面顺序: +x, -x, +y(上), -y(下), +z, -z
  const six = (type: BlockType, opts: THREE.MeshLambertMaterialParameters = {}) => {
    const c = C[type];
    return [
      lam(c.side, opts),
      lam(c.side, opts),
      lam(c.top, opts),
      lam(c.bottom, opts),
      lam(c.side, opts),
      lam(c.side, opts),
    ] as THREE.Material[];
  };

  const single = (type: BlockType, opts: THREE.MeshLambertMaterialParameters = {}) =>
    lam(C[type].side, opts);

  materialCache = {
    grass: six('grass'),
    dirt: single('dirt'),
    stone: single('stone'),
    sand: single('sand'),
    cobble: single('cobble'),
    log: six('log'),
    planks: single('planks'),
    leaves: six('leaves', { alphaTest: 0.5, side: THREE.DoubleSide }),
    glass: six('glass', { alphaTest: 0.12, side: THREE.DoubleSide }),
    brick: single('brick'),
    bedrock: single('bedrock'),
    water: single('water', { transparent: true, opacity: 0.62, depthWrite: false }),
  };
  return materialCache;
}

/* ---------------- 等距方块图标（用于快捷栏） ---------------- */

let iconCache: Record<string, string> | null = null;

export function getBlockIcons(): Record<BlockType, string> {
  if (iconCache) return iconCache as Record<BlockType, string>;
  const C = getBlockCanvases();
  const out = {} as Record<BlockType, string>;
  (Object.keys(C) as BlockType[]).forEach((type) => {
    const c = document.createElement('canvas');
    c.width = 44;
    c.height = 44;
    const ctx = c.getContext('2d')!;
    ctx.imageSmoothingEnabled = false;
    const s = 1.25; // 缩放
    const ox = 22;
    const oy = 4;
    const faces: {
      canvas: HTMLCanvasElement;
      m: [number, number, number, number, number, number];
      shade: number;
    }[] = [
      { canvas: C[type].side, m: [s, s * 0.5, 0, s, ox - 16 * s, oy + 8 * s], shade: 0.34 },
      { canvas: C[type].side, m: [s, -s * 0.5, 0, s, ox, oy + 16 * s], shade: 0.16 },
      { canvas: C[type].top, m: [s, -s * 0.5, s, s * 0.5, ox - 16 * s, oy + 8 * s], shade: 0 },
    ];
    for (const f of faces) {
      ctx.setTransform(f.m[0], f.m[1], f.m[2], f.m[3], f.m[4], f.m[5]);
      ctx.drawImage(f.canvas, 0, 0);
      if (f.shade > 0) {
        ctx.fillStyle = `rgba(10,12,18,${f.shade})`;
        ctx.fillRect(0, 0, SIZE, SIZE);
      }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    out[type] = c.toDataURL();
  });
  iconCache = out;
  return out;
}
