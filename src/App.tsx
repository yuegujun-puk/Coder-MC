import { useEffect, useRef, useState } from 'react';
import { VoxelGame, type HudState } from './game/engine';
import { HOTBAR, BLOCK_DEFS, getBlockIcons } from './game/blocks';

type Screen = 'title' | 'playing' | 'paused';

const initialHud: HudState = {
  x: 0,
  y: 0,
  z: 0,
  fps: 0,
  flying: false,
  underwater: false,
  slot: 0,
  dayFactor: 1,
};

const CONTROLS: [string, string][] = [
  ['W A S D', '移动'],
  ['鼠标', '转动视角'],
  ['左键', '挖掘方块'],
  ['右键', '放置方块'],
  ['双击空格', '起飞 / 降落'],
  ['空格', '跳跃 / 上升'],
  ['Shift', '下潜 / 慢行'],
  ['1-0 / 滚轮', '切换方块'],
  ['Esc', '暂停'],
];

function SunIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" className="text-amber-300">
      <circle cx="12" cy="12" r="5" fill="currentColor" />
      <path
        d="M12 2v3M12 19v3M2 12h3M19 12h3M4.5 4.5l2 2M17.5 17.5l2 2M19.5 4.5l-2 2M6.5 17.5l-2 2"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" className="text-slate-300">
      <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" />
    </svg>
  );
}

function WingIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
      <path d="M3 14c4-1 6-4 7-8 2 3 3 6 3 9M10 17c3 0 7-1 11-4-2 5-6 8-11 8-3 0-5-1-7-3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<VoxelGame | null>(null);
  const screenRef = useRef<Screen>('title');
  const [screen, setScreenState] = useState<Screen>('title');
  const [hud, setHud] = useState<HudState>(initialHud);
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [icons] = useState(() => getBlockIcons());

  const setScreen = (s: Screen) => {
    screenRef.current = s;
    setScreenState(s);
  };

  useEffect(() => {
    if (!canvasRef.current) return;
    const game = new VoxelGame(canvasRef.current, {
      onHud: setHud,
      onLock: (locked) => {
        if (locked) setScreen('playing');
        else if (screenRef.current === 'playing') setScreen('paused');
      },
      onToast: (text) => setToast({ id: Date.now() + Math.random(), text }),
    });
    gameRef.current = game;
    return () => {
      game.dispose();
      gameRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const enter = () => gameRef.current?.enterWorld();
  const newWorldEnter = () => {
    gameRef.current?.newWorld();
    gameRef.current?.enterWorld();
  };
  const backToTitle = () => {
    setScreen('title');
    gameRef.current?.toTitle();
  };

  const isDay = hud.dayFactor > 0.45;

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0b0f1a] font-body text-white select-none">
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />

      {/* 水下滤镜 */}
      <div
        className="pointer-events-none absolute inset-0 bg-[#1a4fd0]/45 transition-opacity duration-300"
        style={{ opacity: hud.underwater ? 1 : 0 }}
      />
      {/* 暗角 */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{ background: 'radial-gradient(ellipse at center, transparent 58%, rgba(4,6,12,0.5) 100%)' }}
      />

      {/* ============ 游戏内 HUD ============ */}
      {screen === 'playing' && (
        <>
          <div className="crosshair pointer-events-none absolute inset-0" />

          {/* 左上角状态 */}
          <div className="mc-panel fade-up absolute top-4 left-4 flex items-center gap-3 rounded-sm px-3 py-2 text-[12px]">
            <span className="flex items-center gap-1.5">{isDay ? <SunIcon /> : <MoonIcon />}</span>
            <span className="font-medium tracking-wide text-white/85">
              XYZ <span className="font-mono text-emerald-300">{hud.x}</span>
              <span className="text-white/40"> / </span>
              <span className="font-mono text-emerald-300">{hud.y}</span>
              <span className="text-white/40"> / </span>
              <span className="font-mono text-emerald-300">{hud.z}</span>
            </span>
            <span className="h-3 w-px bg-white/20" />
            <span className="font-mono text-white/60">{hud.fps} FPS</span>
          </div>

          {/* 飞行状态 */}
          {hud.flying && (
            <div className="fade-up absolute top-4 right-4 flex items-center gap-2 rounded-sm border-2 border-black/80 bg-sky-500/85 px-3 py-1.5 shadow-lg">
              <WingIcon />
              <span className="font-disp text-sm tracking-widest">飞行中</span>
            </div>
          )}

          {/* 选中方块 Toast */}
          {toast && (
            <div
              key={toast.id}
              className="toast-anim font-disp pointer-events-none absolute bottom-32 left-1/2 rounded-sm border-2 border-black/70 bg-black/60 px-4 py-1.5 text-lg tracking-widest text-white"
            >
              {toast.text}
            </div>
          )}

          {/* 右下角操作提示 */}
          <div className="pointer-events-none absolute right-4 bottom-4 hidden text-right text-[11px] leading-5 text-white/55 md:block">
            <div>左键挖掘 · 右键放置</div>
            <div className="text-sky-300/80">双击空格 → 起飞/降落</div>
          </div>
        </>
      )}

      {/* ============ 快捷栏(playing / paused 都显示) ============ */}
      {screen !== 'title' && (
        <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-end gap-[3px] rounded-sm border-2 border-black/80 bg-black/45 p-[3px] backdrop-blur-[2px]">
          {HOTBAR.map((type, i) => (
            <button
              key={type}
              onClick={() => gameRef.current?.selectSlot(i)}
              className={`slot relative h-[50px] w-[50px] rounded-[3px] border-2 bg-[#1a1e28]/70 ${
                hud.slot === i
                  ? 'z-10 -translate-y-[5px] scale-110 border-white bg-[#2a3140]/90 shadow-[0_6px_16px_rgba(0,0,0,0.55)]'
                  : 'border-[#3a4150]/80 hover:border-white/50'
              }`}
              title={BLOCK_DEFS[type].name}
            >
              <img src={icons[type]} alt={BLOCK_DEFS[type].name} className="pixelated mx-auto h-9 w-9" draggable={false} />
              <span className="absolute top-0 left-1 text-[9px] font-bold text-white/60">{(i + 1) % 10}</span>
            </button>
          ))}
        </div>
      )}

      {/* ============ 标题屏幕 ============ */}
      {screen === 'title' && (
        <div className="absolute inset-0 flex flex-col items-center bg-gradient-to-b from-[#0b0f1a]/70 via-transparent to-[#0b0f1a]/85">
          {/* Logo */}
          <div className="relative mt-[11vh]">
            <h1 className="logo-text fade-up text-[64px] leading-none tracking-wide sm:text-[86px]">方块世界</h1>
            <p className="fade-up-1 font-disp mt-3 text-center text-sm tracking-[0.55em] text-white/70">VOXEL SANDBOX</p>
            <span className="splash absolute -right-24 top-1/2 hidden text-xl sm:block">双击空格起飞!</span>
          </div>

          {/* 菜单按钮 */}
          <div className="fade-up-2 mt-[7vh] flex w-[300px] flex-col gap-3">
            <button onClick={enter} className="mc-btn mc-btn--grass h-[52px] text-[22px]">
              进入世界
            </button>
            <button onClick={newWorldEnter} className="mc-btn h-[46px] text-lg">
              随机新世界
            </button>
          </div>

          {/* 操作说明 */}
          <div className="mc-panel fade-up-3 absolute bottom-5 left-5 hidden w-[280px] rounded-sm p-4 md:block">
            <h3 className="font-disp mb-2.5 text-base tracking-[0.3em] text-emerald-300">操作说明</h3>
            <ul className="space-y-1.5">
              {CONTROLS.map(([k, v]) => (
                <li key={k} className="flex items-center justify-between text-[12px] text-white/80">
                  <span className="flex gap-1">
                    {k.split(' ').map((part) =>
                      part.length <= 4 && /[A-Za-z0-9-]/.test(part) ? (
                        <kbd key={part} className="kbd">
                          {part}
                        </kbd>
                      ) : (
                        <span key={part} className="text-sky-200/90">
                          {part}
                        </span>
                      )
                    )}
                  </span>
                  <span className="text-white/55">{v}</span>
                </li>
              ))}
            </ul>
          </div>

          <p className="absolute bottom-5 right-6 text-[11px] tracking-wider text-white/40">
            v1.0 · 体素沙盒 · 需要键盘与鼠标
          </p>
        </div>
      )}

      {/* ============ 暂停菜单 ============ */}
      {screen === 'paused' && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#070a12]/60 backdrop-blur-[3px]">
          <div className="mc-panel fade-up w-[320px] rounded-sm p-6">
            <h2 className="font-disp mb-1 text-center text-3xl tracking-[0.25em] text-white">游戏暂停</h2>
            <p className="mb-5 text-center text-[12px] text-white/45">世界已为你冻结</p>
            <div className="flex flex-col gap-3">
              <button onClick={enter} className="mc-btn mc-btn--grass h-[48px] text-xl">
                继续游戏
              </button>
              <button onClick={newWorldEnter} className="mc-btn h-[44px] text-base">
                生成新世界
              </button>
              <button onClick={backToTitle} className="mc-btn h-[44px] text-base">
                回到标题
              </button>
            </div>
            <div className="mt-5 border-t-2 border-white/10 pt-4 text-center text-[11px] leading-5 text-white/50">
              <span className="text-sky-300/90">双击空格</span> 切换飞行 · <span className="text-sky-300/90">F</span> 也可切换
              <br />
              左键挖掘 · 右键放置 · 滚轮换方块
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
