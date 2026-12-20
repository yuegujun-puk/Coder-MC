import * as THREE from 'three';
import { BlockType, BLOCK_DEFS, HOTBAR, getBlockMaterials } from './blocks';
import { ValueNoise, mulberry32 } from './noise';

export interface HudState {
  x: number;
  y: number;
  z: number;
  fps: number;
  flying: boolean;
  underwater: boolean;
  slot: number;
  dayFactor: number; // 0 = 深夜, 1 = 正午
}

export interface EngineCallbacks {
  onHud: (h: HudState) => void;
  onLock: (locked: boolean) => void;
  onToast: (text: string) => void;
}

export const WORLD = 64; // x/z 尺寸
const MAX_Y = 48;
const SEA = 7; // 海平面
const DAY_LENGTH = 260; // 秒

const key = (x: number, y: number, z: number) => (x & 0xff) | ((z & 0xff) << 8) | ((y & 0xff) << 16);

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

export class VoxelGame {
  private canvas: HTMLCanvasElement;
  private cb: EngineCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private sky = new THREE.Color('#82b4ff');

  private world = new Map<number, BlockType>();
  private meshes: THREE.InstancedMesh[] = [];
  private boxGeo = new THREE.BoxGeometry(1, 1, 1);
  private seed = Math.floor(Math.random() * 1e9);

  // 玩家
  private pos = new THREE.Vector3(WORLD / 2, 30, WORLD / 2);
  private vel = new THREE.Vector3();
  private yaw = Math.PI * 0.25;
  private pitch = -0.15;
  private onGround = false;
  private flying = false;
  private slot = 0;
  private spawnPoint = new THREE.Vector3();

  // 输入
  private keys = new Set<string>();
  private lastSpace = 0;
  private mouseHeld = -1;
  private mineTimer = 0;

  // 环境
  private sunLight!: THREE.DirectionalLight;
  private hemi!: THREE.HemisphereLight;
  private stars!: THREE.Points;
  private sunMesh!: THREE.Mesh;
  private moonMesh!: THREE.Mesh;
  private clouds: THREE.Mesh[] = [];
  private cloudMat!: THREE.MeshBasicMaterial;
  private highlight!: THREE.LineSegments;
  private particles: Particle[] = [];
  private particleGeo = new THREE.BoxGeometry(0.13, 0.13, 0.13);

  private dayT = 0.3;
  private mode: 'orbit' | 'play' = 'orbit';
  private raf = 0;
  private clock = new THREE.Clock();
  private elapsed = 0;
  private hudTimer = 0;
  private fpsFrames = 0;
  private fpsTime = 0;
  private fps = 60;
  private underwater = false;
  private disposed = false;

  // 音频
  private audio: AudioContext | null = null;
  private noiseBuf: AudioBuffer | null = null;

  constructor(canvas: HTMLCanvasElement, cb: EngineCallbacks) {
    this.canvas = canvas;
    this.cb = cb;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.camera = new THREE.PerspectiveCamera(74, window.innerWidth / window.innerHeight, 0.1, 600);
    this.camera.rotation.order = 'YXZ';

    this.scene.background = this.sky;
    this.scene.fog = new THREE.Fog(this.sky, 42, 130);

    this.setupLights();
    this.setupSky();
    this.generateWorld();
    this.rebuildMeshes();
    this.setupHighlight();
    this.bindEvents();
    this.clock.start();
    this.loop();
  }

  /* ---------------- 灯光与天空 ---------------- */

  private setupLights() {
    this.hemi = new THREE.HemisphereLight('#bcd7ff', '#5c4a33', 0.55);
    this.scene.add(this.hemi);
    this.sunLight = new THREE.DirectionalLight('#ffffff', 1.1);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    const cam = this.sunLight.shadow.camera;
    cam.left = -46;
    cam.right = 46;
    cam.top = 46;
    cam.bottom = -46;
    cam.near = 1;
    cam.far = 200;
    this.sunLight.shadow.bias = -0.0006;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);
  }

  private setupSky() {
    // 星星
    const starGeo = new THREE.BufferGeometry();
    const n = 500;
    const arr = new Float32Array(n * 3);
    const rnd = mulberry32(777);
    for (let i = 0; i < n; i++) {
      const theta = rnd() * Math.PI * 2;
      const phi = Math.acos(rnd() * 2 - 1);
      const r = 280;
      arr[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      arr[i * 3 + 1] = Math.abs(r * Math.cos(phi)) * 0.9 + 8;
      arr[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    this.stars = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({ color: '#ffffff', size: 1.6, transparent: true, opacity: 0, fog: false, sizeAttenuation: false })
    );
    this.scene.add(this.stars);

    // 太阳 / 月亮
    this.sunMesh = new THREE.Mesh(
      new THREE.CircleGeometry(16, 24),
      new THREE.MeshBasicMaterial({ color: '#fff2b8', fog: false })
    );
    this.moonMesh = new THREE.Mesh(
      new THREE.CircleGeometry(10, 24),
      new THREE.MeshBasicMaterial({ color: '#e6ecff', fog: false })
    );
    this.scene.add(this.sunMesh, this.moonMesh);

    // 云
    this.cloudMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.78, depthWrite: false });
    const rnd2 = mulberry32(2024);
    const geo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 16; i++) {
      const group = new THREE.Mesh(geo, this.cloudMat);
      group.scale.set(8 + rnd2() * 12, 1.1, 6 + rnd2() * 10);
      group.position.set(rnd2() * (WORLD + 80) - 40, 38 + rnd2() * 7, rnd2() * (WORLD + 80) - 40);
      group.userData.speed = 0.7 + rnd2() * 1.1;
      this.clouds.push(group);
      this.scene.add(group);
    }
  }

  /* ---------------- 世界生成 ---------------- */

  private generateWorld() {
    this.world.clear();
    const n1 = new ValueNoise(this.seed);
    const n2 = new ValueNoise(this.seed ^ 0x5f356495);
    const treeRnd = new ValueNoise(this.seed ^ 0x1b873d2a);

    const heights: number[] = new Array(WORLD * WORLD);
    for (let x = 0; x < WORLD; x++) {
      for (let z = 0; z < WORLD; z++) {
        const base = n1.fbmC(x * 0.034, z * 0.034, 4) * 7.5;
        const detail = n2.fbmC(x * 0.11 + 40, z * 0.11 + 40, 3) * 2.6;
        const h = Math.max(2, Math.min(24, Math.round(11.5 + base + detail)));
        heights[x * WORLD + z] = h;
        this.setBlock(x, 0, z, 'bedrock');
        const stoneH = Math.max(1, h - 3);
        for (let y = 1; y < stoneH; y++) this.setBlock(x, y, z, 'stone');
        const beach = h <= SEA + 1;
        for (let y = stoneH; y < h; y++) this.setBlock(x, y, z, beach ? 'sand' : 'dirt');
        this.setBlock(x, h, z, beach ? 'sand' : 'grass');
        for (let y = h + 1; y <= SEA; y++) this.setBlock(x, y, z, 'water');
      }
    }

    // 树
    for (let x = 3; x < WORLD - 3; x++) {
      for (let z = 3; z < WORLD - 3; z++) {
        const h = heights[x * WORLD + z];
        if (h <= SEA + 1) continue;
        if (treeRnd.noise2(x * 1.37, z * 1.37) > 0.962 && this.neighborClear(x, z, heights)) {
          this.plantTree(x, h, z);
        }
      }
    }

    // 出生点
    const cx = WORLD >> 1;
    const cz = WORLD >> 1;
    this.spawnPoint.set(cx + 0.5, heights[cx * WORLD + cz] + 2, cz + 0.5);
    this.respawnPlayer();
  }

  private neighborClear(x: number, z: number, heights: number[]): boolean {
    for (let dx = -2; dx <= 2; dx++)
      for (let dz = -2; dz <= 2; dz++) {
        const nx = x + dx;
        const nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= WORLD || nz >= WORLD) continue;
        if (Math.abs(heights[nx * WORLD + nz] - heights[x * WORLD + z]) > 2) return false;
        if (this.getBlock(nx, heights[nx * WORLD + nz], nz) === 'log') return false;
      }
    return true;
  }

  private plantTree(x: number, h: number, z: number) {
    const rnd = mulberry32(key(x, h, z));
    const trunk = 4 + Math.floor(rnd() * 2);
    for (let y = h + 1; y <= h + trunk; y++) this.setBlock(x, y, z, 'log');
    const top = h + trunk;
    for (let ly = top - 1; ly <= top + 1; ly++) {
      const r = ly <= top ? 2 : 1;
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (Math.abs(dx) === r && Math.abs(dz) === r && rnd() > 0.45) continue;
          if (dx === 0 && dz === 0 && ly <= top) continue;
          const bx = x + dx;
          const bz = z + dz;
          if (bx < 0 || bz < 0 || bx >= WORLD || bz >= WORLD) continue;
          if (!this.getBlock(bx, ly, bz)) this.setBlock(bx, ly, bz, 'leaves');
        }
      }
    }
    this.setBlock(x, top + 2, z, 'leaves');
  }

  getBlock(x: number, y: number, z: number): BlockType | undefined {
    if (x < 0 || z < 0 || x >= WORLD || z >= WORLD || y < 0 || y >= MAX_Y) return undefined;
    return this.world.get(key(x, y, z));
  }

  private setBlock(x: number, y: number, z: number, t: BlockType) {
    this.world.set(key(x, y, z), t);
  }

  private isSolid(x: number, y: number, z: number): boolean {
    const t = this.getBlock(x, y, z);
    return !!t && BLOCK_DEFS[t].solid;
  }

  /* ---------------- 网格重建 ---------------- */

  private static TRANSPARENT: Set<BlockType> = new Set(['water', 'leaves', 'glass']);

  private rebuildMeshes() {
    for (const m of this.meshes) {
      this.scene.remove(m);
      m.dispose();
    }
    this.meshes = [];
    const byType = new Map<BlockType, number[]>();
    const transparent = VoxelGame.TRANSPARENT;

    this.world.forEach((type, k) => {
      const x = k & 0xff;
      const z = (k >> 8) & 0xff;
      const y = (k >> 16) & 0xff;
      let exposed = false;
      const ns: [number, number, number][] = [
        [x + 1, y, z],
        [x - 1, y, z],
        [x, y + 1, z],
        [x, y - 1, z],
        [x, y, z + 1],
        [x, y, z - 1],
      ];
      for (const [nx, ny, nz] of ns) {
        const n = this.getBlock(nx, ny, nz);
        if (!n || (transparent.has(n) && n !== type)) {
          exposed = true;
          break;
        }
      }
      if (!exposed) return;
      let arr = byType.get(type);
      if (!arr) byType.set(type, (arr = []));
      arr.push(x, y, z);
    });

    const mats = getBlockMaterials();
    const mat4 = new THREE.Matrix4();
    byType.forEach((arr, type) => {
      const count = arr.length / 3;
      const mesh = new THREE.InstancedMesh(this.boxGeo, mats[type], count);
      for (let i = 0; i < count; i++) {
        mat4.makeTranslation(arr[i * 3] + 0.5, arr[i * 3 + 1] + 0.5, arr[i * 3 + 2] + 0.5);
        mesh.setMatrixAt(i, mat4);
      }
      mesh.instanceMatrix.needsUpdate = true;
      const isWater = type === 'water';
      mesh.castShadow = !isWater && type !== 'glass';
      mesh.receiveShadow = !isWater;
      if (isWater) mesh.renderOrder = 2;
      this.scene.add(mesh);
      this.meshes.push(mesh);
    });
  }

  private setupHighlight() {
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.002, 1.002, 1.002));
    this.highlight = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: '#0c0e12', transparent: true, opacity: 0.62 })
    );
    this.highlight.visible = false;
    this.scene.add(this.highlight);
  }

  /* ---------------- 输入 ---------------- */

  private onKeyDown = (e: KeyboardEvent) => {
    if (this.mode !== 'play') return;
    if (e.code === 'Space') e.preventDefault();
    this.keys.add(e.code);
    if (e.code === 'Space' && !e.repeat) {
      const now = performance.now();
      if (now - this.lastSpace <= 320) {
        this.toggleFlight();
        this.lastSpace = 0;
      } else {
        this.lastSpace = now;
        if (this.onGround && !this.flying) {
          this.vel.y = 8.8;
          this.onGround = false;
          this.playJump();
        }
      }
    }
    if (e.code === 'KeyF' && !e.repeat) this.toggleFlight();
    const digit = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0'].indexOf(e.code);
    if (digit >= 0 && digit < HOTBAR.length) this.setSlot(digit);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private onMouseMove = (e: MouseEvent) => {
    if (document.pointerLockElement !== this.canvas || this.mode !== 'play') return;
    this.yaw -= e.movementX * 0.0023;
    this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - e.movementY * 0.0023));
  };

  private onMouseDown = (e: MouseEvent) => {
    if (this.mode !== 'play') return;
    this.ensureAudio();
    if (document.pointerLockElement !== this.canvas) return;
    if (e.button === 0) {
      this.mouseHeld = 0;
      this.mineTimer = 0.24;
      this.tryBreak();
    } else if (e.button === 2) {
      this.mouseHeld = 2;
      this.mineTimer = 0.24;
      this.tryPlace();
    }
  };

  private onMouseUp = () => {
    this.mouseHeld = -1;
  };

  private onWheel = (e: WheelEvent) => {
    if (this.mode !== 'play' || document.pointerLockElement !== this.canvas) return;
    const d = e.deltaY > 0 ? 1 : -1;
    this.setSlot((this.slot + d + HOTBAR.length) % HOTBAR.length);
  };

  private onLockChange = () => {
    const locked = document.pointerLockElement === this.canvas;
    this.cb.onLock(locked);
    if (!locked) {
      this.keys.clear();
      this.mouseHeld = -1;
    }
  };

  private onResize = () => {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  };

  private onContext = (e: Event) => e.preventDefault();

  private bindEvents() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('mousemove', this.onMouseMove);
    this.canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: true });
    document.addEventListener('pointerlockchange', this.onLockChange);
    window.addEventListener('resize', this.onResize);
    this.canvas.addEventListener('contextmenu', this.onContext);
  }

  /* ---------------- 玩家操作 ---------------- */

  enterWorld() {
    this.mode = 'play';
    this.ensureAudio();
    try {
      const p = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch {
      /* 忽略浏览器冷却期拒绝 */
    }
  }

  toTitle() {
    this.mode = 'orbit';
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  newWorld() {
    this.seed = Math.floor(Math.random() * 1e9);
    this.generateWorld();
    this.rebuildMeshes();
    this.cb.onToast('已生成新世界');
  }

  respawnPlayer() {
    this.pos.copy(this.spawnPoint);
    this.vel.set(0, 0, 0);
    this.flying = false;
    this.onGround = false;
  }

  private setSlot(i: number) {
    if (i === this.slot) return;
    this.slot = i;
    this.cb.onToast(BLOCK_DEFS[HOTBAR[i]].name);
    this.emitHud();
  }

  selectSlot(i: number) {
    if (i >= 0 && i < HOTBAR.length) this.setSlot(i);
  }

  private toggleFlight() {
    this.flying = !this.flying;
    this.vel.set(0, 0, 0);
    this.cb.onToast(this.flying ? '飞行模式 · 开' : '飞行模式 · 关');
    this.playFly(this.flying);
    this.emitHud();
  }

  /* ---------------- 方块交互 ---------------- */

  private aimVoxel(): { x: number; y: number; z: number; nx: number; ny: number; nz: number } | null {
    const origin = new THREE.Vector3(this.pos.x, this.pos.y + 1.62, this.pos.z);
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    return this.raycastVoxel(origin, dir, 6.5);
  }

  private raycastVoxel(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number) {
    let x = Math.floor(origin.x);
    let y = Math.floor(origin.y);
    let z = Math.floor(origin.z);
    const stepX = dir.x > 0 ? 1 : -1;
    const stepY = dir.y > 0 ? 1 : -1;
    const stepZ = dir.z > 0 ? 1 : -1;
    const tDeltaX = Math.abs(1 / dir.x);
    const tDeltaY = Math.abs(1 / dir.y);
    const tDeltaZ = Math.abs(1 / dir.z);
    let tMaxX = dir.x !== 0 ? (dir.x > 0 ? (x + 1 - origin.x) / dir.x : (x - origin.x) / dir.x) : Infinity;
    let tMaxY = dir.y !== 0 ? (dir.y > 0 ? (y + 1 - origin.y) / dir.y : (y - origin.y) / dir.y) : Infinity;
    let tMaxZ = dir.z !== 0 ? (dir.z > 0 ? (z + 1 - origin.z) / dir.z : (z - origin.z) / dir.z) : Infinity;
    let nx = 0,
      ny = 0,
      nz = 0;
    let t = 0;
    while (t <= maxDist) {
      const type = this.getBlock(x, y, z);
      if (type && type !== 'water') return { x, y, z, nx, ny, nz };
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        x += stepX;
        t = tMaxX;
        tMaxX += tDeltaX;
        nx = -stepX;
        ny = 0;
        nz = 0;
      } else if (tMaxY < tMaxZ) {
        y += stepY;
        t = tMaxY;
        tMaxY += tDeltaY;
        nx = 0;
        ny = -stepY;
        nz = 0;
      } else {
        z += stepZ;
        t = tMaxZ;
        tMaxZ += tDeltaZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
    }
    return null;
  }

  private tryBreak() {
    const hit = this.aimVoxel();
    if (!hit) return;
    const type = this.getBlock(hit.x, hit.y, hit.z);
    if (!type || type === 'bedrock') {
      this.playDenied();
      return;
    }
    this.world.delete(key(hit.x, hit.y, hit.z));
    this.spawnParticles(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5, BLOCK_DEFS[type].particle);
    this.playBreak(BLOCK_DEFS[type].pitch);
    this.rebuildMeshes();
  }

  private tryPlace() {
    const hit = this.aimVoxel();
    if (!hit) return;
    const px = hit.x + hit.nx;
    const py = hit.y + hit.ny;
    const pz = hit.z + hit.nz;
    if (px < 0 || pz < 0 || px >= WORLD || pz >= WORLD || py < 1 || py >= MAX_Y) return;
    const existing = this.getBlock(px, py, pz);
    if (existing && existing !== 'water') return;
    // 不与玩家重叠
    const minX = this.pos.x - 0.3,
      maxX = this.pos.x + 0.3;
    const minY = this.pos.y,
      maxY = this.pos.y + 1.8;
    const minZ = this.pos.z - 0.3,
      maxZ = this.pos.z + 0.3;
    if (px + 1 > minX && px < maxX && py + 1 > minY && py < maxY && pz + 1 > minZ && pz < maxZ) return;
    this.setBlock(px, py, pz, HOTBAR[this.slot]);
    this.playPlace();
    this.rebuildMeshes();
  }

  /* ---------------- 粒子 ---------------- */

  private spawnParticles(x: number, y: number, z: number, color: string) {
    const rnd = Math.random;
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({ color });
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.position.set(x + (rnd() - 0.5) * 0.6, y + (rnd() - 0.5) * 0.6, z + (rnd() - 0.5) * 0.6);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vel: new THREE.Vector3((rnd() - 0.5) * 4, rnd() * 4.5 + 1, (rnd() - 0.5) * 4),
        life: 0,
        maxLife: 0.55 + rnd() * 0.3,
      });
    }
  }

  private updateParticles(dt: number) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.scene.remove(p.mesh);
        (p.mesh.material as THREE.Material).dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.vel.y -= 16 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      const s = 1 - p.life / p.maxLife;
      p.mesh.scale.setScalar(Math.max(0.05, s));
    }
  }

  /* ---------------- 音频 ---------------- */

  private ensureAudio() {
    if (this.audio) {
      if (this.audio.state === 'suspended') this.audio.resume();
      return;
    }
    try {
      this.audio = new AudioContext();
      const len = Math.floor(this.audio.sampleRate * 0.2);
      this.noiseBuf = this.audio.createBuffer(1, len, this.audio.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    } catch {
      this.audio = null;
    }
  }

  private playBreak(pitch: number) {
    if (!this.audio || !this.noiseBuf) return;
    const t = this.audio.currentTime;
    const src = this.audio.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = this.audio.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(620 * pitch, t);
    bp.frequency.exponentialRampToValueAtTime(160 * pitch, t + 0.1);
    bp.Q.value = 0.9;
    const g = this.audio.createGain();
    g.gain.setValueAtTime(0.4, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    src.connect(bp).connect(g).connect(this.audio.destination);
    src.start(t);
    src.stop(t + 0.14);
  }

  private playPlace() {
    if (!this.audio) return;
    const t = this.audio.currentTime;
    const osc = this.audio.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, t);
    osc.frequency.exponentialRampToValueAtTime(170, t + 0.07);
    const g = this.audio.createGain();
    g.gain.setValueAtTime(0.22, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(g).connect(this.audio.destination);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  private playJump() {
    if (!this.audio) return;
    const t = this.audio.currentTime;
    const osc = this.audio.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, t);
    osc.frequency.exponentialRampToValueAtTime(330, t + 0.06);
    const g = this.audio.createGain();
    g.gain.setValueAtTime(0.07, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    osc.connect(g).connect(this.audio.destination);
    osc.start(t);
    osc.stop(t + 0.09);
  }

  private playFly(on: boolean) {
    if (!this.audio || !this.noiseBuf) return;
    const t = this.audio.currentTime;
    const src = this.audio.createBufferSource();
    src.buffer = this.noiseBuf;
    const bp = this.audio.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.4;
    bp.frequency.setValueAtTime(on ? 220 : 700, t);
    bp.frequency.exponentialRampToValueAtTime(on ? 900 : 180, t + 0.28);
    const g = this.audio.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    src.connect(bp).connect(g).connect(this.audio.destination);
    src.start(t);
    src.stop(t + 0.3);
  }

  private playDenied() {
    if (!this.audio) return;
    const t = this.audio.currentTime;
    const osc = this.audio.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(110, t);
    const g = this.audio.createGain();
    g.gain.setValueAtTime(0.06, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(g).connect(this.audio.destination);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  /* ---------------- 物理与更新 ---------------- */

  private collidesAxis(axis: 'x' | 'y' | 'z', delta: number): boolean {
    const hw = 0.3;
    const h = 1.8;
    const minX = Math.floor(this.pos.x - hw);
    const maxX = Math.floor(this.pos.x + hw);
    const minY = Math.floor(this.pos.y);
    const maxY = Math.floor(this.pos.y + h);
    const minZ = Math.floor(this.pos.z - hw);
    const maxZ = Math.floor(this.pos.z + hw);
    let hit = false;
    for (let bx = minX; bx <= maxX; bx++)
      for (let by = minY; by <= maxY; by++)
        for (let bz = minZ; bz <= maxZ; bz++) {
          if (!this.isSolid(bx, by, bz)) continue;
          hit = true;
          if (axis === 'x') this.pos.x = delta > 0 ? bx - hw - 0.001 : bx + 1 + hw + 0.001;
          else if (axis === 'y') this.pos.y = delta > 0 ? by - h - 0.001 : by + 1 + 0.001;
          else this.pos.z = delta > 0 ? bz - hw - 0.001 : bz + 1 + hw + 0.001;
        }
    return hit;
  }

  private updatePlayer(dt: number) {
    const k = this.keys;
    let inX = 0;
    let inZ = 0;
    if (k.has('KeyW') || k.has('ArrowUp')) inZ += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) inZ -= 1;
    if (k.has('KeyD') || k.has('ArrowRight')) inX += 1;
    if (k.has('KeyA') || k.has('ArrowLeft')) inX -= 1;
    const len = Math.hypot(inX, inZ) || 1;
    inX /= len;
    inZ /= len;

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    // 前进方向（水平投影）
    const fx = -sinY;
    const fz = -cosY;
    const rx = cosY;
    const rz = -sinY;
    const wishX = fx * inZ + rx * inX;
    const wishZ = fz * inZ + rz * inX;

    const feetBlock = this.getBlock(Math.floor(this.pos.x), Math.floor(this.pos.y + 0.2), Math.floor(this.pos.z));
    const headBlock = this.getBlock(Math.floor(this.pos.x), Math.floor(this.pos.y + 1.5), Math.floor(this.pos.z));
    const inWater = feetBlock === 'water' || headBlock === 'water';

    if (this.flying) {
      const speed = 11.5;
      const damp = 1 - Math.exp(-9 * dt);
      this.vel.x += (wishX * speed - this.vel.x) * damp;
      this.vel.z += (wishZ * speed - this.vel.z) * damp;
      let vy = 0;
      if (k.has('Space')) vy += 9;
      if (k.has('ShiftLeft') || k.has('ShiftRight')) vy -= 9;
      this.vel.y += (vy - this.vel.y) * damp;
    } else {
      const sneak = k.has('ShiftLeft') || k.has('ShiftRight');
      const speed = inWater ? 3 : sneak ? 2 : 4.6;
      const damp = 1 - Math.exp(-(this.onGround ? 14 : 5) * dt);
      this.vel.x += (wishX * speed - this.vel.x) * damp;
      this.vel.z += (wishZ * speed - this.vel.z) * damp;
      if (inWater) {
        this.vel.y -= 7 * dt;
        this.vel.y *= 1 - Math.min(1, 3.2 * dt);
        if (k.has('Space')) this.vel.y += 22 * dt;
        this.vel.y = Math.max(-4, Math.min(3.6, this.vel.y));
      } else {
        this.vel.y -= 24 * dt;
        this.vel.y = Math.max(-40, this.vel.y);
      }
    }

    // 逐轴位移 + 碰撞
    this.pos.x += this.vel.x * dt;
    if (this.collidesAxis('x', this.vel.x)) this.vel.x = 0;
    this.pos.z += this.vel.z * dt;
    if (this.collidesAxis('z', this.vel.z)) this.vel.z = 0;
    this.pos.y += this.vel.y * dt;
    const yHit = this.collidesAxis('y', this.vel.y);
    if (yHit) {
      if (this.vel.y <= 0) this.onGround = true;
      this.vel.y = 0;
    } else {
      this.onGround = this.vel.y <= 0.01 && this.standProbe();
    }

    // 世界边界
    const hw = 0.31;
    this.pos.x = Math.max(hw + 0.01, Math.min(WORLD - hw - 0.01, this.pos.x));
    this.pos.z = Math.max(hw + 0.01, Math.min(WORLD - hw - 0.01, this.pos.z));
    if (this.pos.y > MAX_Y + 20) {
      this.pos.y = MAX_Y + 20;
      this.vel.y = 0;
    }
  }

  private standProbe(): boolean {
    const hw = 0.3;
    const y = this.pos.y - 0.06;
    const by = Math.floor(y);
    for (const bx of [Math.floor(this.pos.x - hw), Math.floor(this.pos.x + hw)])
      for (const bz of [Math.floor(this.pos.z - hw), Math.floor(this.pos.z + hw)])
        if (this.isSolid(bx, by, bz)) return true;
    return false;
  }

  /* ---------------- 环境更新 ---------------- */

  private static C_DAY = new THREE.Color('#7fb2f5');
  private static C_NIGHT = new THREE.Color('#0a102c');
  private static C_DUSK = new THREE.Color('#ff9a4e');
  private static C_SUNSET_LIGHT = new THREE.Color('#ffd9a0');
  private static C_CLOUD_DAY = new THREE.Color('#ffffff');
  private static C_CLOUD_NIGHT = new THREE.Color('#39415e');
  private static C_WHITE = new THREE.Color('#ffffff');

  private updateEnvironment(dt: number) {
    this.dayT = (this.dayT + dt / DAY_LENGTH) % 1;
    const ang = this.dayT * Math.PI * 2;
    const elev = Math.sin(ang);
    const light = Math.max(0, Math.min(1, (elev + 0.14) * 2.4));
    const dusk = Math.max(0, 1 - Math.abs(elev) * 3.2);

    this.sky.copy(VoxelGame.C_NIGHT).lerp(VoxelGame.C_DAY, light);
    this.sky.lerp(VoxelGame.C_DUSK, dusk * 0.42);

    const sunDir = new THREE.Vector3(Math.cos(ang), Math.sin(ang), 0.42).normalize();
    this.sunLight.position.copy(this.pos).addScaledVector(sunDir, 80);
    this.sunLight.target.position.copy(this.pos);
    this.sunLight.intensity = 0.08 + light * 1.15;
    this.sunLight.color.copy(VoxelGame.C_SUNSET_LIGHT).lerp(VoxelGame.C_WHITE, 1 - dusk * 0.8);
    this.hemi.intensity = 0.28 + light * 0.4;

    // 星空
    (this.stars.material as THREE.PointsMaterial).opacity = Math.max(0, Math.min(1, -elev * 2.4 + 0.1));
    this.stars.position.set(this.pos.x, 0, this.pos.z);

    // 日月
    this.sunMesh.position.copy(this.camera.position).addScaledVector(sunDir, 300);
    this.sunMesh.lookAt(this.camera.position);
    this.sunMesh.visible = elev > -0.12;
    this.moonMesh.position.copy(this.camera.position).addScaledVector(sunDir, -300);
    this.moonMesh.lookAt(this.camera.position);
    this.moonMesh.visible = elev < 0.12;

    // 云
    this.cloudMat.color.copy(VoxelGame.C_CLOUD_NIGHT).lerp(VoxelGame.C_CLOUD_DAY, Math.max(0.15, light));
    for (const c of this.clouds) {
      c.position.x += c.userData.speed * dt;
      if (c.position.x > WORLD + 50) c.position.x = -50;
    }

    this.updateEnvironmentHud = light;
  }

  private updateEnvironmentHud = 1;

  /* ---------------- 主循环 ---------------- */

  private emitHud() {
    const eye = this.pos.y + 1.62;
    this.cb.onHud({
      x: Math.round(this.pos.x),
      y: Math.round(this.pos.y),
      z: Math.round(this.pos.z),
      fps: this.fps,
      flying: this.flying,
      underwater: this.underwater,
      slot: this.slot,
      dayFactor: this.updateEnvironmentHud,
    });
  }

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += dt;

    // fps
    this.fpsFrames++;
    this.fpsTime += dt;
    if (this.fpsTime >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsTime);
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }

    if (this.mode === 'play') {
      this.updatePlayer(dt);
      this.camera.position.set(this.pos.x, this.pos.y + 1.62, this.pos.z);
      this.camera.rotation.set(this.pitch, this.yaw, 0);

      // 长按连续操作
      if (this.mouseHeld >= 0) {
        this.mineTimer -= dt;
        if (this.mineTimer <= 0) {
          this.mineTimer = 0.24;
          if (this.mouseHeld === 0) this.tryBreak();
          else this.tryPlace();
        }
      }

      // 高亮目标方块
      const hit = this.aimVoxel();
      if (hit) {
        this.highlight.visible = true;
        this.highlight.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
      } else {
        this.highlight.visible = false;
      }

      const eyeType = this.getBlock(Math.floor(this.pos.x), Math.floor(this.pos.y + 1.62), Math.floor(this.pos.z));
      const uw = eyeType === 'water';
      if (uw !== this.underwater) {
        this.underwater = uw;
        this.emitHud();
      }
    } else {
      // 标题轨道视角
      const t = this.elapsed * 0.07;
      const cx = this.spawnPoint.x;
      const cz = this.spawnPoint.z;
      this.camera.position.set(cx + Math.cos(t) * 26, this.spawnPoint.y + 10 + Math.sin(this.elapsed * 0.23) * 2.5, cz + Math.sin(t) * 26);
      this.camera.lookAt(cx, this.spawnPoint.y + 1.5, cz);
      this.highlight.visible = false;
      if (this.underwater) {
        this.underwater = false;
        this.emitHud();
      }
    }

    this.updateEnvironment(dt);
    this.updateParticles(dt);

    // HUD 节流
    this.hudTimer += dt;
    if (this.hudTimer >= 0.18) {
      this.hudTimer = 0;
      this.emitHud();
    }

    this.renderer.render(this.scene, this.camera);
  };

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('mousemove', this.onMouseMove);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    document.removeEventListener('pointerlockchange', this.onLockChange);
    window.removeEventListener('resize', this.onResize);
    this.canvas.removeEventListener('contextmenu', this.onContext);
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = (mesh as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else if (mat) mat.dispose();
    });
    this.renderer.dispose();
    if (this.audio) this.audio.close();
  }
}
