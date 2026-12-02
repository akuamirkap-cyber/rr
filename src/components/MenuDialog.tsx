import { useEffect, useRef, type ReactNode } from "react";
import {
  X,
  Keyboard,
  Volume2,
  Monitor,
  Camera,
  Moon,
  RotateCcw,
  Check,
  SlidersHorizontal,
} from "lucide-react";
import {
  calcHorizontalFovDeg,
  calcSimFovDeg,
  DEFAULT_COCKPIT,
  defaults,
  type CockpitSettings,
  type Preferences,
} from "../catalog";

export function MenuDialog({
  title,
  label,
  onClose,
  children,
}: {
  title: string;
  label: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const previous = document.activeElement as HTMLElement | null;
    dialog.showModal();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      dialog.close();
      document.body.style.overflow = overflow;
      previous?.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      className="menu-dialog"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) {
          const r = ref.current!.getBoundingClientRect();
          if (
            e.clientX < r.left ||
            e.clientX > r.right ||
            e.clientY < r.top ||
            e.clientY > r.bottom
          )
            onClose();
        }
      }}
      aria-labelledby="dialog-title"
    >
      <div className="dialog-top">
        <span className="eyebrow">
          <i />
          {label}
        </span>
        <button
          className="icon-btn"
          onClick={onClose}
          aria-label="Tutup dialog"
        >
          <X size={19} />
        </button>
      </div>
      <h2 id="dialog-title">{title}</h2>
      {children}
    </dialog>
  );
}
const commands = [
  ["Gas", ["W", "↑"]],
  ["Rem / mundur", ["S", "↓"]],
  ["Belok kiri / kanan", ["A", "D"]],
  ["Rem tangan", ["Space"]],
  ["Nitro", ["Shift"]],
  ["Ganti kamera", ["C"]],
  ["Pose tangan", ["B"]],
  ["Jeda / lanjut", ["Esc"]],
  ["Ulangi langsung di arena", ["R"]],
  ["Keluar ke menu utama", ["F2"]],
] as const;
export function Controls({ onClose }: { onClose: () => void }) {
  return (
    <MenuDialog title="KONTROL BALAP" label="DRIVER HANDBOOK" onClose={onClose}>
      <p className="dialog-desc">Kenali kendalimu sebelum turun ke jalan.</p>
      <div className="control-list">
        {commands.map(([label, keys]) => (
          <div key={label}>
            <span>{label}</span>
            <span className="key-group">
              {keys.map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}
            </span>
          </div>
        ))}
      </div>
      <p className="touch-note">
        <Keyboard size={15} /> Tombol sentuh tersedia saat bermain di ponsel.
      </p>
      <button className="action-button wide" onClick={onClose}>
        SIAP BERMAIN <Check size={17} />
      </button>
    </MenuDialog>
  );
}
function Segments<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: [T, string][];
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map(([id, text]) => (
        <button
          key={id}
          aria-pressed={value === id}
          className={value === id ? "active" : ""}
          onClick={() => onChange(id)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
export function Settings({
  value,
  onChange,
  onClose,
}: {
  value: Preferences;
  onChange: (p: Preferences) => void;
  onClose: () => void;
}) {
  const patch = (p: Partial<Preferences>) => onChange({ ...value, ...p });
  const patchCockpit = (c: Partial<CockpitSettings>) =>
    onChange({ ...value, cockpit: { ...value.cockpit, ...c } });
  const aspect =
    typeof window !== "undefined" && window.innerHeight > 0
      ? window.innerWidth / window.innerHeight
      : 16 / 9;
  const vFov = calcSimFovDeg(value.cockpit, aspect);
  const hFov = calcHorizontalFovDeg(vFov, aspect);
  return (
    <MenuDialog
      title="PENGATURAN"
      label="SYSTEM CONFIGURATION"
      onClose={onClose}
    >
      <p className="dialog-desc">Sesuaikan pengalaman berkendaramu.</p>
      <div className="setting-block">
        <div className="setting-title">
          <Volume2 size={16} />
          <label htmlFor="master-volume">Volume master</label>
          <b>{Math.round(value.volume * 100)}%</b>
        </div>
        <input
          id="master-volume"
          type="range"
          min="0"
          max="100"
          value={Math.round(value.volume * 100)}
          onChange={(e) =>
            patch({
              volume: Number(e.target.value) / 100,
              sound: Number(e.target.value) > 0,
            })
          }
        />
        <button
          className="sound-switch"
          role="switch"
          aria-checked={value.sound}
          onClick={() => patch({ sound: !value.sound })}
        >
          <span>Audio game</span>
          <i className={value.sound ? "on" : ""} />
        </button>
      </div>
      <div className="setting-block">
        <div className="setting-title">
          <Monitor size={16} />
          Kualitas grafis
        </div>
        <Segments
          label="Kualitas grafis"
          value={value.quality}
          options={[
            ["balanced", "Seimbang"],
            ["high", "Tinggi"],
            ["ultra", "Ultra"],
          ]}
          onChange={(quality) => patch({ quality })}
        />
      </div>
      <div className="setting-block">
        <div className="setting-title">
          <Camera size={16} />
          Kamera awal
        </div>
        <Segments
          label="Kamera awal"
          value={value.camera}
          options={[
            ["chase", "Chase dekat"],
            ["cockpit", "Kokpit"],
            ["hood", "Kap"],
            ["far", "Jauh"],
          ]}
          onChange={(camera) => patch({ camera })}
        />
      </div>
      <div className="setting-block cockpit-block">
        <div className="setting-title">
          <SlidersHorizontal size={16} />
          <span>Kamera Kokpit &amp; Kalkulator FOV</span>
          <b className="cockpit-fov-badge">
            {vFov}° vFOV · {hFov}° hFOV
          </b>
        </div>
        <div className="cockpit-grid">
          <div className="cockpit-row">
            <div className="cockpit-row-head">
              <label htmlFor="ck-screen">Ukuran layar</label>
              <b>{value.cockpit.screenInch}&quot;</b>
            </div>
            <input
              id="ck-screen"
              type="range"
              min="15"
              max="65"
              step="1"
              value={value.cockpit.screenInch}
              onChange={(e) => patchCockpit({ screenInch: Number(e.target.value) })}
            />
          </div>
          <div className="cockpit-row">
            <div className="cockpit-row-head">
              <label htmlFor="ck-dist">Jarak duduk</label>
              <b>{value.cockpit.viewDistanceCm} cm</b>
            </div>
            <input
              id="ck-dist"
              type="range"
              min="35"
              max="130"
              step="1"
              value={value.cockpit.viewDistanceCm}
              onChange={(e) => patchCockpit({ viewDistanceCm: Number(e.target.value) })}
            />
          </div>
          <div className="cockpit-row">
            <div className="cockpit-row-head">
              <label htmlFor="ck-seat">Posisi kursi (maju/mundur)</label>
              <b>{value.cockpit.seatOffset >= 0 ? "+" : ""}{Math.round(value.cockpit.seatOffset * 100)} cm</b>
            </div>
            <input
              id="ck-seat"
              type="range"
              min="-22"
              max="28"
              step="1"
              value={Math.round(value.cockpit.seatOffset * 100)}
              onChange={(e) => patchCockpit({ seatOffset: Number(e.target.value) / 100 })}
            />
          </div>
          <div className="cockpit-row">
            <div className="cockpit-row-head">
              <label htmlFor="ck-height">Tinggi mata</label>
              <b>{value.cockpit.seatHeight >= 0 ? "+" : ""}{Math.round(value.cockpit.seatHeight * 100)} cm</b>
            </div>
            <input
              id="ck-height"
              type="range"
              min="-8"
              max="10"
              step="1"
              value={Math.round(value.cockpit.seatHeight * 100)}
              onChange={(e) => patchCockpit({ seatHeight: Number(e.target.value) / 100 })}
            />
          </div>
          <div className="cockpit-row">
            <div className="cockpit-row-head">
              <label htmlFor="ck-pitch">Sudut kemiringan (Pitch)</label>
              <b>{value.cockpit.pitchDeg.toFixed(1)}°</b>
            </div>
            <input
              id="ck-pitch"
              type="range"
              min="-8"
              max="2"
              step="0.5"
              value={value.cockpit.pitchDeg}
              onChange={(e) => patchCockpit({ pitchDeg: Number(e.target.value) })}
            />
          </div>
          <div className="cockpit-row">
            <div className="cockpit-row-head">
              <label htmlFor="ck-apex">Look to Apex (yaw 5°–15°)</label>
              <b>{value.cockpit.lookToApex}%</b>
            </div>
            <input
              id="ck-apex"
              type="range"
              min="0"
              max="100"
              step="5"
              value={value.cockpit.lookToApex}
              onChange={(e) => patchCockpit({ lookToApex: Number(e.target.value) })}
            />
          </div>
          <div className="cockpit-row">
            <div className="cockpit-row-head">
              <label htmlFor="ck-horizon">Lock to Horizon (blend 30–50%)</label>
              <b>{value.cockpit.lockToHorizon}%</b>
            </div>
            <input
              id="ck-horizon"
              type="range"
              min="0"
              max="100"
              step="5"
              value={value.cockpit.lockToHorizon}
              onChange={(e) => patchCockpit({ lockToHorizon: Number(e.target.value) })}
            />
          </div>
          <div className="cockpit-row">
            <div className="cockpit-row-head">
              <label htmlFor="ck-gforce">G-Force / Gerak kepala</label>
              <b>{value.cockpit.gForce}%</b>
            </div>
            <input
              id="ck-gforce"
              type="range"
              min="0"
              max="100"
              step="5"
              value={value.cockpit.gForce}
              onChange={(e) => patchCockpit({ gForce: Number(e.target.value) })}
            />
          </div>
          <div className="cockpit-row">
            <div className="cockpit-row-head">
              <label htmlFor="ck-surface">Getaran Jalan &amp; Kerb</label>
              <b>{value.cockpit.surfaceShake}%</b>
            </div>
            <input
              id="ck-surface"
              type="range"
              min="0"
              max="100"
              step="5"
              value={value.cockpit.surfaceShake}
              onChange={(e) => patchCockpit({ surfaceShake: Number(e.target.value) })}
            />
          </div>
          <div className="cockpit-row">
            <div className="cockpit-row-head">
              <label htmlFor="ck-motion">Intensitas Gerak Kamera</label>
              <b>{value.cockpit.motionScale}%</b>
            </div>
            <input
              id="ck-motion"
              type="range"
              min="0"
              max="100"
              step="5"
              value={value.cockpit.motionScale}
              onChange={(e) => patchCockpit({ motionScale: Number(e.target.value) })}
            />
          </div>
          <div className="cockpit-row">
            <div className="cockpit-row-head">
              <label htmlFor="ck-impact">Efek Benturan (hentakan &amp; visual)</label>
              <b>{value.cockpit.impactScale}%</b>
            </div>
            <input
              id="ck-impact"
              type="range"
              min="0"
              max="100"
              step="5"
              value={value.cockpit.impactScale}
              onChange={(e) => patchCockpit({ impactScale: Number(e.target.value) })}
            />
          </div>
        </div>
        <div className="cockpit-note-bar">
          <span>Standar: Kursi -2 cm, Pitch -4.5°, Apex 100%, Horizon 40%, G-Force 50%, Getaran 60%, Gerak 100%, Benturan 100%. Turunkan Gerak atau Benturan jika mudah pusing.</span>
          <button
            type="button"
            className="text-button"
            onClick={() => patchCockpit({ ...DEFAULT_COCKPIT })}
          >
            Standar
          </button>
        </div>
      </div>
      <div className="setting-block">
        <div className="setting-title">
          <Moon size={16} />
          Suasana arena
        </div>
        <Segments
          label="Suasana arena"
          value={value.mood}
          options={[
            ["day", "Siang"],
            ["dusk", "Senja"],
            ["night", "Malam"],
          ]}
          onChange={(mood) => patch({ mood })}
        />
        <Segments
          label="Langit siang"
          value={value.sky}
          options={[
            ["blue", "Biru Berawan"],
            ["classic", "Klasik"],
          ]}
          onChange={(sky) => patch({ sky })}
        />
      </div>
      <details className="advanced-settings">
        <summary>Setelan tambahan</summary>
        <label>
          <input
            type="checkbox"
            checked={value.originalBody}
            onChange={(e) => patch({ originalBody: e.target.checked })}
          />{" "}
          Gunakan bodi Rally Group B asli
        </label>
        <p>Nonaktifkan untuk memakai mobil dari koleksi garasi.</p>
      </details>
      <div className="settings-bottom">
        <button
          className="text-button"
          onClick={() => onChange({ ...defaults, cockpit: { ...DEFAULT_COCKPIT } })}
        >
          <RotateCcw size={13} /> Reset default
        </button>
        <span>
          <Check size={13} /> Tersimpan otomatis
        </span>
      </div>
    </MenuDialog>
  );
}
