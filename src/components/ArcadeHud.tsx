import { memo } from "react";
import { Car, Pause, TriangleAlert, Trophy, Video } from "lucide-react";
import type { Telemetry } from "../hotline/arenas/nyc-street/game/engine";

const pad = (n: number, w = 2) => String(Math.floor(n)).padStart(w, "0");
const clock = (s: number) =>
  `${Math.floor(s / 60)}:${pad(s % 60)}.${Math.floor((s * 10) % 10)}`;

/** Point on a circle, angle in degrees measured clockwise from 12 o'clock. */
const polar = (cx: number, cy: number, r: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return [cx + r * Math.sin(a), cy - r * Math.cos(a)] as const;
};
const arc = (cx: number, cy: number, r: number, from: number, to: number) => {
  const [x1, y1] = polar(cx, cy, r, from),
    [x2, y2] = polar(cx, cy, r, to);
  return `M${x1.toFixed(2)} ${y1.toFixed(2)} A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
};

function Dial({ t }: { t: Telemetry | null }) {
  const rpm = Math.min(1, Math.max(0, t?.rpm ?? 0)),
    nitro = Math.min(100, Math.max(0, t?.nitro ?? 0));
  const START = -125,
    SPAN = 250,
    cx = 130,
    cy = 130;
  const needle = polar(cx, cy, 86, START + rpm * SPAN);
  const gear = String(t?.gear ?? "N");
  return (
    <svg className="dial" viewBox="0 0 260 260" aria-label="Speedometer">
      <path
        d={arc(cx, cy, 108, START, START + SPAN)}
        className="dial-track"
        strokeLinecap="round"
      />
      <path
        d={arc(cx, cy, 124, START + 8, START + SPAN - 6)}
        className="dial-rim"
        strokeLinecap="round"
      />
      <path
        d={arc(cx, cy, 124, START + 8, START + 8 + (SPAN - 14) * rpm + 0.01)}
        className="dial-rpm"
        strokeLinecap="round"
      />
      {Array.from({ length: 7 }, (_, i) => {
        const [x, y] = polar(cx, cy, 96, START + 8 + ((SPAN - 16) / 6) * i);
        return (
          <text key={i} x={x} y={y} className="dial-num">
            {i}
          </text>
        );
      })}
      <line
        x1={cx}
        y1={cy}
        x2={needle[0]}
        y2={needle[1]}
        className="dial-needle"
      />
      <circle cx={cx} cy={cy} r="6" fill="#ff9a1f" />
      <text x={cx - 18} y={cy - 6} className="dial-gear">
        S{gear}
      </text>
      <text x={cx} y={cy + 52} className="dial-speed">
        {Math.round(t?.kmh ?? 0)}
      </text>
      <text x={cx} y={cy + 72} className="dial-unit">
        KMH
      </text>
      <g transform="translate(176 66)">
        <path
          className="bottle-bg"
          d="M7 0h10v7l5 7v28a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V14l5-7z"
        />
        <clipPath id="bottle-clip">
          <rect x="0" y={48 - (nitro / 100) * 48} width="26" height="48" />
        </clipPath>
        <path
          className={`bottle-fill${t?.nitroActive ? " on" : ""}`}
          clipPath="url(#bottle-clip)"
          d="M7 0h10v7l5 7v28a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V14l5-7z"
        />
        <text x="12" y="30" className="bottle-label">
          NOS
        </text>
      </g>
    </svg>
  );
}

export const ArcadeHud = memo(function ArcadeHud({
  t,
  clean,
  onPause,
  onCamera,
}: {
  t: Telemetry | null;
  clean: number;
  onPause: () => void;
  onCamera: () => void;
}) {
  const distance = t?.distance ?? 0;
  const km = distance / 1000;
  return (
    <div className="arcade-hud">
      <div className="ah-left">
        <div className="ah-panel ah-score">
          <Trophy size={30} fill="currentColor" />
          <b>{Math.floor(t?.score ?? 0)}</b>
          <i className={t && t.combo > 0 ? "on" : ""} />
        </div>
        <div className="ah-panel ah-row">
          <TriangleAlert size={30} />
          <b>
            {pad(km)}.{pad((km * 100) % 100)}
          </b>
          <small>KM</small>
        </div>
        <div className="ah-panel ah-row">
          <Car size={32} />
          <b>
            {pad(clean)}.{Math.floor((clean * 10) % 10)}
          </b>
          <small>s</small>
        </div>
        <div className="ah-panel ah-row ah-gap">
          <TriangleAlert size={30} />
          <b>
            {pad(t?.nearMisses ?? 0)}.{pad(Math.min(99, (t?.combo ?? 0) * 5))}
          </b>
          <small>NM</small>
        </div>
        <div className="ah-buttons">
          <button aria-label="Jeda balapan" onClick={onPause}>
            <Pause size={44} fill="currentColor" />
          </button>
          <button aria-label="Ganti kamera" onClick={onCamera}>
            <Video size={44} fill="currentColor" />
          </button>
        </div>
      </div>
      <div className="ah-right">
        <div className="ah-timer">
          <b>{clock(t?.time ?? 0)}</b>
          <span>
            <small>KM</small>
            {pad(km)}:{pad((km * 100) % 100)}
          </span>
          <i style={{ width: `${t?.health ?? 100}%` }} />
        </div>
        <Dial t={t} />
      </div>
    </div>
  );
});
