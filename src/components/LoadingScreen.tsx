import { ArrowLeft, RotateCcw } from "lucide-react";
export const LOADING_ART = "/images/supergt_300kb.jpg";
let warmArt: HTMLImageElement | undefined;
export function warmLoadingArtwork() {
  if (warmArt) return;
  warmArt = new Image();
  warmArt.src = LOADING_ART;
  void warmArt.decode().catch(() => {
    warmArt = undefined;
  });
}
export function LoadingScreen({
  onExit,
  onRetry,
  error,
  progress = { label: "Menyiapkan arena...", pct: 0 },
}: {
  onExit: () => void;
  onRetry?: () => void;
  error?: string;
  progress?: { label: string; pct: number };
}) {
  const percent = Math.min(100, Math.max(0, Math.round(progress.pct * 100)));
  return (
    <section
      className="sg-loading-screen"
      aria-label="Memuat balapan"
      aria-busy={!error}
    >
      <img
        className="loading-art"
        src={LOADING_ART}
        alt="SUPERGT, mobil sport merah di lintasan basah"
        fetchPriority="high"
      />
      <div className="loading-scrim" />
      <div className="loading-detail">
        <div className="system-label">
          <span className="red-line" />
          SUPERGT / MODE SOLO
        </div>
        <h1>{error ? "ARENA BELUM SIAP" : "NYC STREET KINGS"}</h1>
        {error ? (
          <>
            <p role="alert">{error}</p>
            <div className="loading-errors">
              {onRetry && (
                <button className="sg-primary" onClick={onRetry}>
                  <RotateCcw size={14} />
                  Coba lagi
                </button>
              )}
              <button className="back-label" onClick={onExit}>
                <ArrowLeft size={14} />
                Kembali ke menu
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="loading-line">
              <span>{progress.label}</span>
              <b>{percent}%</b>
            </div>
            <div
              className="loading-progress"
              role="progressbar"
              aria-label="Progres pemuatan"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
            >
              <i style={{ width: `${percent}%` }} />
            </div>
            <button className="loading-cancel" onClick={onExit}>
              <ArrowLeft size={12} />
              Batalkan
            </button>
          </>
        )}
      </div>
    </section>
  );
}
