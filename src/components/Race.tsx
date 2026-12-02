import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  Flag,
  Gauge,
  Hand,
  LayoutDashboard,
  Pause,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import {
  createEngine,
  type Engine,
  type Input,
  type Telemetry,
  type GameEvent,
} from "../hotline/arenas/nyc-street/game/engine";
import { RaceFlag } from "./Brand";
import { ArcadeHud } from "./ArcadeHud";
import { LoadingScreen } from "./LoadingScreen";
import { MenuDialog } from "./MenuDialog";
import type { Car, Preferences } from "../catalog";

const time = (s: number) =>
  `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
export default function Race({
  car,
  prefs,
  onExit,
  onPreferences,
}: {
  car: Car;
  prefs: Preferences;
  onExit: () => void;
  onPreferences: (p: Preferences) => void;
}) {
  const host = useRef<HTMLDivElement>(null),
    engine = useRef<Engine | undefined>(undefined);
  const initial = useRef(prefs),
    livePrefs = useRef(prefs);
  livePrefs.current = prefs;
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);
  const [progress, setProgress] = useState({
    label: "Membuka jalanan Manhattan...",
    pct: 0,
  });
  const [ready, setReady] = useState(false),
    [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const heldKeys = useRef(new Set<string>());
  const [message, setMessage] = useState(""),
    [running, setRunning] = useState(true);
  const eventTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hand = useRef<"wheel" | "window">("wheel");
  const lastCrash = useRef({ n: 0, at: 0 });
  const announce = useCallback((label: string) => {
    if (eventTimer.current) clearTimeout(eventTimer.current);
    setMessage(label);
    eventTimer.current = setTimeout(() => setMessage(""), 1900);
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    const options = initial.current;
    const onEvent = (e: GameEvent) => {
      if (abort.signal.aborted) return;
      if (e.type === "nearMiss") announce(`NEAR MISS  +${e.points}`);
      if (e.type === "vip")
        announce(
          e.success ? "KONTRAK VIP SELESAI  +2500" : "KONTRAK VIP GAGAL",
        );
      if (e.type === "crash") announce(`TABRAKAN  -${Math.round(e.damage)} HP`);
      if (e.type === "drift")
        announce(e.lost ? "DRIFT TERPUTUS" : `DRIFT  +${e.points}`);
      if (e.type === "milestone")
        announce(`${(e.distance / 1000).toFixed(1)} KM  +150`);
    };
    const el = host.current!;
    createEngine(
      el,
      {
        onTelemetry: (t) => {
          if (!abort.signal.aborted) {
            setTelemetry(t);
            setRunning(t.phase === "running" || t.phase === "ready");
          }
        },
        onProgress: (label, pct) => {
          if (!abort.signal.aborted) setProgress({ label, pct });
        },
        onEvent,
      },
      abort.signal,
      {
        body: options.originalBody ? undefined : car.id,
        sound: options.sound,
        volume: options.volume,
        camera: options.camera,
        mood: options.mood,
        sky: options.sky,
        traffic: options.traffic,
        headlights: options.mood !== "day",
        handPose: "wheel",
        curveWorld: options.scenery === "highway" ? "off" : "normal",
        scenery: options.scenery,
        cockpit: options.cockpit,
        performance: { quality: options.quality, adaptive: true, lock60: true },
      },
    )
      .then((e) => {
        if (!e) return;
        if (abort.signal.aborted) {
          e.dispose();
          return;
        }
        engine.current = e;
        e.start();
        setReady(true);
      })
      .catch((err) => {
        if (!abort.signal.aborted) {
          console.error("NYC engine load:", err);
          const reason = err instanceof Error ? err.message : String(err);
          setError(
            /webgl|context/i.test(reason)
              ? "Aktifkan akselerasi grafis atau gunakan browser yang mendukung WebGL 2 untuk bermain."
              : /Aset lokal tidak tersedia|Aset tidak lengkap/i.test(reason)
                ? `Berkas arena hilang: ${reason}. Muat ulang halaman setelah aset diperbarui.`
              : "Aset arena belum dapat dimuat. Kembali ke menu, lalu coba lagi.",
          );
        }
      });
    const lost = (e: Event) => {
      if (!abort.signal.aborted) {
        e.preventDefault();
        engine.current?.pause(true);
        setError(
          "Koneksi grafis terputus. Kembali ke menu untuk memuat ulang arena.",
        );
      }
    };
    el.addEventListener("webglcontextlost", lost, true);
    return () => {
      abort.abort();
      el.removeEventListener("webglcontextlost", lost, true);
      if (eventTimer.current) clearTimeout(eventTimer.current);
      engine.current?.dispose();
      engine.current = undefined;
    };
  }, [car.id, attempt, announce]);
  useEffect(() => {
    engine.current?.cockpit(prefs.cockpit);
  }, [prefs.cockpit]);
  useEffect(() => {
    engine.current?.sky(prefs.sky);
  }, [prefs.sky]);
  const restart = useCallback(() => {
    if (!engine.current) return;
    heldKeys.current.clear();
    engine.current.restart();
    setRunning(true);
    announce("BALAPAN DIULANG");
  }, [announce]);

  const switchCamera = useCallback(() => {
    const camera = engine.current?.cycleCamera();
    if (camera) {
      onPreferences({ ...livePrefs.current, camera });
      announce(
        `KAMERA ${{ chase: "BELAKANG", cockpit: "KOKPIT APEX", hood: "KAP", far: "JAUH" }[camera]}`,
      );
    }
  }, [onPreferences, announce]);
  const changeHand = useCallback(() => {
    hand.current = hand.current === "wheel" ? "window" : "wheel";
    engine.current?.handPose(hand.current);
    announce(
      hand.current === "wheel"
        ? "DUA TANGAN DI SETIR"
        : "TANGAN KIRI DI JENDELA",
    );
  }, [announce]);
  const toggleHud = useCallback(() => {
    const hud = livePrefs.current.hud === "arcade" ? "classic" : "arcade";
    onPreferences({ ...livePrefs.current, hud });
    announce(hud === "arcade" ? "UI ARCADE" : "UI KLASIK");
  }, [onPreferences, announce]);
  const toggleSound = useCallback(() => {
    const sound = !livePrefs.current.sound;
    engine.current?.sound(sound);
    if (sound) engine.current?.unlockAudio();
    onPreferences({ ...livePrefs.current, sound });
  }, [onPreferences]);
  const pause = useCallback((value: boolean) => {
    engine.current?.setInput({
      steer: 0,
      power: false,
      brake: false,
      handbrake: false,
      nitro: false,
    });
    engine.current?.pause(value);
    setRunning(!value);
  }, []);
  useEffect(() => {
    const keys = heldKeys.current;
    const inputs = () =>
      engine.current?.setInput({
        steer:
          Number(keys.has("KeyA") || keys.has("ArrowLeft")) -
          Number(keys.has("KeyD") || keys.has("ArrowRight")),
        power: keys.has("KeyW") || keys.has("ArrowUp"),
        brake: keys.has("KeyS") || keys.has("ArrowDown"),
        nitro:
          keys.has("ShiftLeft") || keys.has("ShiftRight") || keys.has("KeyN"),
        handbrake: keys.has("Space"),
      });
    const down = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (e.code === "F2") {
        e.preventDefault();
        onExit();
        return;
      }
      if (e.code === "KeyR" && ready) {
        e.preventDefault();
        if (!e.repeat) restart();
        return;
      }
      if (!ready || document.querySelector("dialog[open]")) return;
      if (
        ["ArrowUp", "ArrowLeft", "ArrowRight", "ArrowDown", "Space"].includes(
          e.code,
        )
      )
        e.preventDefault();
      if (e.repeat) return;
      if (e.code === "Escape" || e.code === "KeyP") {
        e.preventDefault();
        pause(running);
        return;
      }
      if (e.code === "KeyC") switchCamera();
      if (e.code === "KeyB") changeHand();
      if (e.code === "KeyM") toggleSound();
      if (e.code === "KeyH") toggleHud();
      if (e.code === "KeyT") {
        const mood = engine.current?.cycleMood();
        if (mood) onPreferences({ ...livePrefs.current, mood });
      }
      keys.add(e.code);
      inputs();
      if (livePrefs.current.sound) engine.current?.unlockAudio();
    };
    const up = (e: KeyboardEvent) => {
      keys.delete(e.code);
      inputs();
    };
    const blur = () => {
      keys.clear();
      inputs();
      if (ready && running) pause(true);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [
    ready,
    restart,
    running,
    pause,
    onExit,
    onPreferences,
    switchCamera,
    toggleSound,
    toggleHud,
    changeHand,
  ]);
  const touch = (patch: Partial<Input>, release: Partial<Input>) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      engine.current?.unlockAudio();
      engine.current?.setInput(patch);
    },
    onPointerUp: () => engine.current?.setInput(release),
    onPointerCancel: () => engine.current?.setInput(release),
    onLostPointerCapture: () => engine.current?.setInput(release),
  });
  const t = telemetry,
    ended = t?.phase === "wrecked";
  if (t) {
    const c = lastCrash.current;
    if (t.time < c.at || t.crashes < c.n) lastCrash.current = { n: t.crashes, at: 0 };
    else if (t.crashes > c.n) lastCrash.current = { n: t.crashes, at: t.time };
  }
  const clean = t ? t.time - lastCrash.current.at : 0;
  return (
    <main
      className="race-screen"
      data-phase={ready ? t?.phase || "running" : "loading"}
      data-hud={prefs.hud}
    >
      <div className="race-canvas" ref={host} />
      {(!ready || error) && (
        <LoadingScreen
          onExit={onExit}
          progress={progress}
          error={error}
          onRetry={() => {
            setError("");
            setReady(false);
            setTelemetry(null);
            setProgress({ label: "Menyiapkan ulang arena...", pct: 0 });
            setAttempt((n) => n + 1);
          }}
        />
      )}
      {ready && !error && (
        <>
          <div className="race-topbar">
            <div className="race-identity">
              <RaceFlag />
              <span>
                SUPERGT<small>NYC STREET KINGS</small>
              </span>
            </div>
            <div className="race-tools">
              <button
                className="classic-only"
                aria-label="Ganti kamera"
                title="Ganti kamera (C)"
                onClick={switchCamera}
              >
                <Camera size={17} />
              </button>
              <button
                aria-label="Ubah pose tangan"
                title="Pose tangan APEX (B)"
                onClick={changeHand}
              >
                <Hand size={17} />
              </button>
              <button
                aria-label={
                  prefs.sound ? "Matikan audio game" : "Aktifkan audio game"
                }
                onClick={toggleSound}
              >
                {prefs.sound ? <Volume2 size={17} /> : <VolumeX size={17} />}
              </button>
              <button
                aria-label="Ubah tampilan UI"
                title="Ganti UI arcade / klasik (H)"
                onClick={toggleHud}
              >
                <LayoutDashboard size={17} />
              </button>
              <button
                className="classic-only"
                aria-label="Jeda balapan"
                onClick={() => pause(true)}
              >
                <Pause size={17} />
              </button>
            </div>
          </div>
          {prefs.hud === "arcade" && (
            <ArcadeHud
              t={t}
              clean={clean}
              onPause={() => pause(true)}
              onCamera={switchCamera}
            />
          )}
          <div className="score-hud">
            <small>SKOR</small>
            <strong>{Math.floor(t?.score || 0).toLocaleString("id-ID")}</strong>
            <span>
              {((t?.distance || 0) / 1000).toFixed(2)} KM <i />{" "}
              {time(t?.time || 0)}
            </span>
            {t && t.vip !== "inactive" && (
              <div className="vip-objective">
                <small>KONTRAK VIP</small>
                <b>
                  {t.vip === "active"
                    ? `${Math.min(1000, Math.floor(t.distance))} / 1.000 M`
                    : t.vip === "complete"
                      ? "SELESAI  +2500"
                      : "GAGAL: TABRAKAN"}
                </b>
                <p>
                  {t.vip === "active"
                    ? "Antar penumpang tanpa tabrakan."
                    : t.vip === "complete"
                      ? "Penumpang tiba dengan aman."
                      : "Ulangi balapan untuk mencoba lagi."}
                </p>
              </div>
            )}
          </div>
          {message && (
            <div className="race-callout" role="status">
              {message}
            </div>
          )}
          <div className="car-health">
            <span>
              <Gauge size={13} />
              KONDISI <b>{Math.round(t?.health ?? 100)}%</b>
            </span>
            <div>
              <i style={{ width: `${t?.health ?? 100}%` }} />
            </div>
            <span>
              <Zap size={13} />
              NITRO <b>{Math.round(t?.nitro ?? 55)}%</b>
            </span>
            <div className="nitro">
              <i style={{ width: `${t?.nitro ?? 55}%` }} />
            </div>
          </div>
          <div className="speed-hud">
            <div className="gear">{t?.gear || "1"}</div>
            <b>{Math.round(t?.kmh || 0)}</b>
            <span>KM/H</span>
            <small>
              {prefs.originalBody
                ? "APEX RALLY GROUP B"
                : `${car.make} ${car.model}`}
            </small>
            <div className="rpm-strip">
              <i style={{ width: `${(t?.rpm || 0.1) * 100}%` }} />
            </div>
          </div>
          <div className="touch-driving">
            <div>
              <button
                aria-label="Belok kiri"
                {...touch({ steer: 1 }, { steer: 0 })}
              >
                <ArrowLeft />
              </button>
              <button
                aria-label="Belok kanan"
                {...touch({ steer: -1 }, { steer: 0 })}
              >
                <ArrowRight />
              </button>
            </div>
            <div>
              <button
                aria-label="Nitro"
                {...touch({ nitro: true }, { nitro: false })}
              >
                <Zap size={17} />
              </button>
              <button
                aria-label="Rem tangan"
                {...touch({ handbrake: true }, { handbrake: false })}
              >
                DRIFT
              </button>
              <button
                aria-label="Rem"
                {...touch({ brake: true }, { brake: false })}
              >
                <ArrowDown />
              </button>
              <button
                className="gas"
                aria-label="Gas"
                {...touch({ power: true }, { power: false })}
              >
                <ArrowUp />
              </button>
            </div>
          </div>
          {(!running || ended) && (
            <MenuDialog
              title={ended ? "BALAPAN SELESAI" : "BALAPAN DIJEDA"}
              label="NYC STREET KINGS"
              onClose={() => (ended ? restart() : pause(false))}
            >
              <p className="dialog-desc">
                {ended
                  ? "Ulangi dari garis start, atau kembali ke showroom."
                  : "Mesin masih menyala. Siap kembali ke jalanan?"}
              </p>
              <div className="session-results">
                <div>
                  <Flag size={16} />
                  <small>JARAK</small>
                  <b>{((t?.distance || 0) / 1000).toFixed(2)} km</b>
                </div>
                <div>
                  <Gauge size={16} />
                  <small>TOP SPEED</small>
                  <b>{Math.round(t?.topSpeed || 0)} km/h</b>
                </div>
                <div>
                  <RaceFlag />
                  <small>SKOR</small>
                  <b>{Math.floor(t?.score || 0)}</b>
                </div>
              </div>
              {!ended && (
                <button
                  className="action-button wide"
                  onClick={() => pause(false)}
                >
                  <Play size={14} fill="currentColor" />
                  Lanjutkan balapan
                </button>
              )}
              <button
                className={
                  ended
                    ? "action-button wide"
                    : "secondary-button wide pause-restart"
                }
                onClick={restart}
              >
                <RotateCcw size={15} />
                Ulangi balapan
              </button>
              <button className="race-menu-exit" onClick={onExit}>
                <ArrowLeft size={13} />
                Keluar ke menu utama
              </button>
            </MenuDialog>
          )}
        </>
      )}
    </main>
  );
}
