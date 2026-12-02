import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Gauge, Play, Sparkles } from "lucide-react";
import SuperGtApp from "./SuperGtApp";

type GameId = "horizon" | "supergt" | null;

function readInitialGame(): GameId {
  const q = new URLSearchParams(window.location.search).get("game");
  if (q === "horizon" || q === "supergt") return q;
  return null;
}

export default function App() {
  const [game, setGame] = useState<GameId>(readInitialGame);
  const [focused, setFocused] = useState<"horizon" | "supergt">("horizon");
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  const launch = (next: Exclude<GameId, null>) => {
    setGame(next);
  };

  const backToLauncher = () => {
    setGame(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("game");
    window.history.replaceState({}, "", url.toString());
  };

  useEffect(() => {
    if (game !== null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "1") {
        e.preventDefault();
        launch("horizon");
      } else if (e.key === "2") {
        e.preventDefault();
        launch("supergt");
      } else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
        e.preventDefault();
        setFocused((prev) => (prev === "horizon" ? "supergt" : "horizon"));
      } else if (
        e.key === "Enter" &&
        !(e.target as HTMLElement | null)?.closest("button")
      ) {
        e.preventDefault();
        launch(focused);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [game, focused]);

  if (game === "horizon") {
    return (
      <div className="gd-game-host">
        <button
          type="button"
          className="gd-switcher"
          onClick={backToLauncher}
          aria-label="Kembali ke pilihan game"
        >
          <ArrowLeft size={13} />
          <span>Pilih Game</span>
        </button>
        <iframe
          ref={iframeRef}
          className="gd-iframe"
          src="/horizon-drive.html"
          title="Horizon Drive"
          allow="autoplay; fullscreen"
          onLoad={() => iframeRef.current?.focus()}
        />
      </div>
    );
  }

  if (game === "supergt") {
    return (
      <>
        <button
          type="button"
          className="gd-switcher"
          onClick={backToLauncher}
          aria-label="Kembali ke pilihan game"
        >
          <ArrowLeft size={13} />
          <span>Pilih Game</span>
        </button>
        <SuperGtApp />
      </>
    );
  }

  return (
    <main className="gd-stage">
      <div className="gd-inner">
        <header className="gd-header">
          <div>
            <div className="gd-kicker">
              <i aria-hidden="true" />
              <span>Dual Driving Collection</span>
            </div>
            <h1 className="gd-title">Pilih Game Mengemudi</h1>
          </div>
          <p className="gd-subtitle">
            Pilih simulator yang ingin dimainkan. Kamu bisa berpindah game kapan
            saja lewat tombol Pilih Game di bagian atas layar.
          </p>
        </header>

        <section className="gd-grid" aria-label="Daftar game">
          <button
            type="button"
            className={`gd-card gd-card--horizon ${focused === "horizon" ? "is-focused" : ""}`}
            onMouseEnter={() => setFocused("horizon")}
            onFocus={() => setFocused("horizon")}
            onClick={() => launch("horizon")}
          >
            <div className="gd-art gd-art--horizon">
              <svg
                className="gd-horizon-svg"
                viewBox="0 0 800 320"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  d="M0 220 L110 155 L210 190 L330 120 L450 178 L590 112 L710 165 L800 138 L800 320 L0 320 Z"
                  fill="rgba(16, 22, 34, 0.72)"
                />
                <path
                  d="M0 250 L150 198 L280 230 L420 182 L560 226 L690 186 L800 218 L800 320 L0 320 Z"
                  fill="rgba(10, 14, 22, 0.92)"
                />
                <path
                  d="M352 320 L394 218 L406 218 L448 320 Z"
                  fill="#1f2532"
                />
                <path
                  d="M398 320 L399.5 224 L400.5 224 L402 320 Z"
                  fill="#ffb866"
                  opacity="0.88"
                />
              </svg>
              <div className="gd-art-scrim" />
              <div className="gd-art-top">
                <span className="gd-badge gd-badge--amber">
                  <Gauge size={12} />
                  <span>Default Low · HD FPS</span>
                </span>
                <span className="gd-key-hint">1</span>
              </div>
              <div className="gd-art-title">
                <small>Alpine Valley · Endless Simulator</small>
                <h2>Horizon Drive</h2>
              </div>
            </div>

            <div className="gd-body">
              <p className="gd-desc">
                Berkendara bebas menyusuri jalanan pegunungan Alpine tanpa batas
                dengan cuaca dinamis, siklus siang–malam, autopilot, dan lalu
                lintas.
              </p>
              <div className="gd-specs">
                <span className="gd-spec">Preset Default: Low</span>
                <span className="gd-spec">Resolusi: 1:1 HD</span>
                <span className="gd-spec">Mode Foto &amp; Autopilot</span>
              </div>
              <div className="gd-cta gd-cta--horizon">
                <span>Mainkan Horizon Drive</span>
                <Play size={16} fill="currentColor" />
              </div>
            </div>
          </button>

          <button
            type="button"
            className={`gd-card gd-card--supergt ${focused === "supergt" ? "is-focused" : ""}`}
            onMouseEnter={() => setFocused("supergt")}
            onFocus={() => setFocused("supergt")}
            onClick={() => launch("supergt")}
          >
            <div className="gd-art">
              <img
                src="/images/nyc-expressway.jpg"
                alt="SUPERGT NYC Street Kings"
              />
              <div className="gd-art-scrim" />
              <div className="gd-art-top">
                <span className="gd-badge gd-badge--red">
                  <Sparkles size={12} />
                  <span>halo (20).zip</span>
                </span>
                <span className="gd-key-hint">2</span>
              </div>
              <div className="gd-art-title">
                <small>Atelier 01 Showroom · Manhattan</small>
                <h2>SUPERGT | NYC Street Kings</h2>
              </div>
            </div>

            <div className="gd-body">
              <p className="gd-desc">
                Showroom 3D interaktif dan balapan jalanan NYC Expressway serta
                Avenue Manhattan dengan pilihan mobil sport, garasi, dan kokpit
                APEX.
              </p>
              <div className="gd-specs">
                <span className="gd-spec">Showroom 3D + Garasi</span>
                <span className="gd-spec">NYC Expressway HDRI</span>
                <span className="gd-spec">HUD Arcade &amp; Klasik</span>
              </div>
              <div className="gd-cta gd-cta--supergt">
                <span>Mainkan SUPERGT</span>
                <ArrowRight size={17} />
              </div>
            </div>
          </button>
        </section>

        <footer className="gd-footer">
          <span>Tekan 1 atau 2 untuk memilih langsung dengan keyboard</span>
          <span>Switch game kapan saja dari bar atas</span>
        </footer>
      </div>
    </main>
  );
}
