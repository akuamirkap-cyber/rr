import {
  Component,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  LayoutDashboard,
  Mountain,
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  CarFront,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Gamepad2,
  Info,
  Keyboard,
  Layers3,
  Maximize,
  Minimize,
  Moon,
  Pencil,
  Play,
  Rotate3D,
  Route,
  Sun,
  UserRound,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { ModelGallery, ModelView } from "./components/ModelGallery";
import { Controls, MenuDialog, Settings } from "./components/MenuDialog";
import { GTMark, Wordmark, RaceFlag } from "./components/Brand";
import { LoadingScreen, warmLoadingArtwork } from "./components/LoadingScreen";
import {
  assetPath,
  cars,
  menuClick,
  number,
  readCar,
  readPreferences,
  store,
  type Category,
  type Preferences,
} from "./catalog";
import { downloadModel } from "./game/localAssets";

const Race = lazy(async () => {
  try {
    return await import("./components/Race");
  } catch (err) {
    if (import.meta.env.DEV) {
      await new Promise((r) => setTimeout(r, 250));
      return await import(/* @vite-ignore */ `${window.location.origin}/src/components/Race.tsx?t=${Date.now()}`);
    }
    throw err;
  }
});

class RaceErrorBoundary extends Component<
  { onExit: () => void; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("Race module load error:", error);
  }
  render() {
    if (this.state.failed) {
      return (
        <LoadingScreen
          onExit={this.props.onExit}
          progress={{ label: "Gagal memuat arena balap.", pct: 0 }}
          error="Modul balapan gagal dimuat karena koneksi atau pembaruan sesi. Muat ulang halaman atau coba lagi."
          onRetry={() => window.location.reload()}
        />
      );
    }
    return this.props.children;
  }
}
type Page = "menu" | "garage" | "race";
type Dialog = "solo" | "settings" | "controls" | "profile" | "about" | null;
const menuItems = [
  ["Solo", "Masuk ke lintasan"],
  ["Garasi", "Koleksi kendaraan"],
  ["Pengaturan", "Sesuaikan pengalamanmu"],
] as const;
const playable = cars.filter((c) => c.category !== "Traffic");
function driverName() {
  try {
    return (
      String(
        JSON.parse(localStorage.getItem("hotline.driver") || '"0xDRIFTER"'),
      )
        .trim()
        .slice(0, 16) || "0xDRIFTER"
    );
  } catch {
    return "0xDRIFTER";
  }
}
function carTitle(car: (typeof cars)[number]) {
  return car.id === "skyline"
    ? "Skyline GT-R R34"
    : car.id === "supra"
      ? "Toyota Supra MK4"
      : car.id === "ferrari"
        ? "Ferrari F40"
        : `${car.name} ${car.model}`;
}

export default function App() {
  const [page, setPage] = useState<Page>("menu"),
    [dialog, setDialog] = useState<Dialog>(null);
  const [selected, setSelected] = useState(readCar),
    [prefs, setPrefs] = useState(readPreferences);
  const [active, setActive] = useState(0),
    [name, setName] = useState(driverName),
    [draft, setDraft] = useState(name);
  const [photo, setPhoto] = useState(false),
    [full, setFull] = useState(false),
    [notice, setNotice] = useState("");
  const buttons = useRef<(HTMLButtonElement | null)[]>([]),
    lastDriverCar = useRef(selected);
  const car = cars[selected],
    group = cars.filter((c) => c.category === car.category),
    index = group.findIndex((c) => c.id === car.id);
  const save = useCallback((p: Preferences) => {
    setPrefs(p);
    store("preferences", p);
  }, []);
  useEffect(() => {
    warmLoadingArtwork();
  }, []);
  const select = useCallback(
    (i: number) => {
      const next = (i + cars.length) % cars.length;
      setSelected(next);
      if (cars[next].category !== "Traffic") {
        lastDriverCar.current = next;
        store("vehicle", cars[next].id);
      }
      if (prefs.originalBody) save({ ...prefs, originalBody: false });
      menuClick(prefs, 300 + next * 23);
    },
    [prefs, save],
  );
  const cycle = useCallback(
    (step: number) => {
      const items =
        page === "garage"
          ? cars.filter((c) => c.category === cars[selected].category)
          : playable;
      const i = items.findIndex((c) => c.id === cars[selected].id);
      select(cars.indexOf(items[(i + step + items.length) % items.length]));
    },
    [selected, page, select],
  );
  const goHome = useCallback(() => {
    setPage("menu");
    setDialog(null);
    setPhoto(false);
    setActive(0);
    setSelected(lastDriverCar.current);
    window.scrollTo(0, 0);
  }, []);
  const open = useCallback(
    (d: Dialog) => {
      menuClick(prefs);
      setDialog(d);
      if (d === "profile") setDraft(name);
    },
    [prefs, name],
  );
  const action = useCallback(
    (i: number) => {
      setActive(i);
      if (i === 0) open("solo");
      if (i === 1) {
        menuClick(prefs);
        setPhoto(false);
        setPage("garage");
      }
      if (i === 2) open("settings");
    },
    [open, prefs],
  );
  const start = useCallback(() => {
    if (car.category === "Traffic") return;
    menuClick(prefs, 610);
    setDialog(null);
    setPage("race");
  }, [car.category, prefs]);
  const fullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.documentElement.requestFullscreen)
        await document.documentElement.requestFullscreen();
      else setNotice("Gunakan layar penuh melalui menu browser.");
    } catch {
      setNotice("Layar penuh tidak tersedia di jendela ini.");
    }
  }, []);
  useEffect(() => {
    const change = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", change);
    return () => document.removeEventListener("fullscreenchange", change);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 3500);
    return () => clearTimeout(t);
  }, [notice]);
  useEffect(() => {
    if (page === "race" || dialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.repeat ||
        (e.target as HTMLElement)?.closest("input,select,textarea")
      )
        return;
      if (e.code === "Escape") {
        if (photo) setPhoto(false);
        else if (page === "garage") goHome();
        return;
      }
      if (e.code === "KeyF") {
        e.preventDefault();
        void fullscreen();
        return;
      }
      if (e.code === "KeyH") {
        e.preventDefault();
        setPhoto((v) => !v);
        return;
      }
      if (photo) return;
      if (page === "menu" && (e.code === "ArrowUp" || e.code === "ArrowDown")) {
        e.preventDefault();
        const i = (active + (e.code === "ArrowDown" ? 1 : -1) + 3) % 3;
        setActive(i);
        buttons.current[i]?.focus({ preventScroll: true });
        menuClick(prefs, 260 + i * 43);
      }
      if (e.code === "ArrowLeft" || e.code === "ArrowRight") {
        e.preventDefault();
        cycle(e.code === "ArrowLeft" ? -1 : 1);
      }
      if (
        e.code === "Enter" &&
        !(e.target as HTMLElement).closest("button,a")
      ) {
        e.preventDefault();
        if (page === "menu") action(active);
        else if (car.category !== "Traffic") open("solo");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    page,
    dialog,
    photo,
    active,
    cycle,
    action,
    open,
    car.category,
    prefs,
    goHome,
    fullscreen,
  ]);
  const close = () => setDialog(null);
  if (page === "race")
    return (
      <RaceErrorBoundary onExit={goHome}>
        <Suspense fallback={<LoadingScreen onExit={goHome} />}>
          <Race car={car} prefs={prefs} onPreferences={save} onExit={goHome} />
        </Suspense>
      </RaceErrorBoundary>
    );
  return (
    <ModelGallery>
      <main
        className={`menu-shell supergt-shell ${page === "garage" ? "sg-garage" : "sg-home"} ${photo ? "photo-mode" : ""}`}
      >
        <section className="sg-showroom" aria-label="Showroom 3D SuperGT">
          <div className="sg-room-backdrop" />
          {page === "menu" && (
            <picture
              key={`poster-${car.id}`}
              className="showroom-first-frame"
              aria-hidden="true"
            >
              {car.id === "ferrari" && (
                <source
                  media="(max-aspect-ratio: 9/10)"
                  srcSet="/images/showroom/ferrari-portrait.webp"
                />
              )}
              <img
                src={`/images/showroom/${car.id}.webp`}
                alt=""
                fetchPriority="high"
              />
            </picture>
          )}
          <ModelView
            key={`${page}-${car.id}`}
            car={car}
            kind="hero"
            mood="day"
          />
        </section>
        <div className="sg-shading" aria-hidden="true" />
        <header className="sg-topbar sg-chrome">
          <button
            className="studio-sign"
            onClick={goHome}
            aria-label="SUPERGT, menu utama"
          >
            <GTMark />
            <span className="sign-rule" />
            <span>CLASSIC EDITION</span>
          </button>
          <div className="driver-controls">
            <span className="local-status">
              <i />
              LOCAL SESSION
            </span>
            <button
              className="driver-profile"
              onClick={() => open("profile")}
              aria-label="Ubah profil pengemudi"
            >
              <span className="driver-icon">
                <UserRound size={18} />
              </span>
              <span>
                <small>DRIVER PROFILE</small>
                <b>{name}</b>
              </span>
              <ChevronDown size={13} />
            </button>
          </div>
        </header>
        {page === "menu" ? (
          <>
            <div className="sg-title-block sg-chrome">
              <h1 aria-label="SUPERGT">
                <Wordmark />
              </h1>
              <div className="sg-tagline">
                <i />
                CLASSIC RACING SIMULATOR
                <i />
              </div>
            </div>
            <nav className="classic-nav sg-chrome" aria-label="Menu utama">
              <div className="system-label">
                <span className="red-line" />
                MENU UTAMA
              </div>
              <div className="classic-options">
                {menuItems.map(([label, detail], i) => (
                  <button
                    key={label}
                    ref={(el) => {
                      buttons.current[i] = el;
                    }}
                    className={`classic-option ${active === i ? "is-active" : ""}`}
                    onPointerEnter={() => setActive(i)}
                    onFocus={() => setActive(i)}
                    onClick={() => action(i)}
                    aria-label={label}
                  >
                    <span className="option-index">{number(i + 1)}</span>
                    <span className="option-copy">
                      <strong>{label}</strong>
                      <small>{detail}</small>
                    </span>
                    <ChevronRight className="option-arrow" size={19} />
                  </button>
                ))}
              </div>
            </nav>
            <div className="showroom-tools sg-chrome">
              <span>
                <i />
                ATELIER <b>01</b>
              </span>
              <div className="tool-hairline" />
              <button
                onClick={() => setPhoto(true)}
                aria-label="Lihat showroom tanpa menu"
                title="Mode foto (H)"
              >
                <Camera size={16} />
              </button>
            </div>
            <section
              className="active-vehicle sg-chrome"
              aria-label="Kendaraan aktif"
            >
              <div className="vehicle-label">
                <span className="red-line" />
                KENDARAAN AKTIF
              </div>
              <div className="vehicle-heading">
                <h2 key={car.id}>{carTitle(car)}</h2>
                <div className="car-arrows">
                  <button
                    aria-label="Mobil sebelumnya"
                    onClick={() => cycle(-1)}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    aria-label="Mobil berikutnya"
                    onClick={() => cycle(1)}
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
              <div className="vehicle-finish">
                <i style={{ background: car.color }} />
                {car.finish}
                <span />
                Kelas {car.category}
              </div>
            </section>
          </>
        ) : (
          <>
            <div className="garage-toolbar sg-chrome">
              <button className="back-label" onClick={goHome}>
                <ArrowLeft size={15} />
                Menu utama
              </button>
              <span>/</span>
              <b>GARASI</b>
            </div>
            <section className="garage-summary sg-chrome">
              <div className="system-label">
                <span className="red-line" />
                {car.category.toUpperCase()} COLLECTION
              </div>
              <h1>{car.name}</h1>
              <h2>{car.model}</h2>
              <p className="garage-finish">
                <i style={{ background: car.color }} />
                {car.finish}
              </p>
              <p className="garage-about">{car.description}</p>
              <div className="garage-actions">
                {car.category !== "Traffic" && (
                  <button className="sg-primary" onClick={goHome}>
                    <Check size={15} />
                    Gunakan mobil
                  </button>
                )}
                <button
                  className="sg-download"
                  onClick={() =>
                    void downloadModel(assetPath(car.id), car.id).catch(() =>
                      setNotice("Unduhan belum berhasil. Silakan coba lagi."),
                    )
                  }
                >
                  <ArrowDownToLine size={15} />
                  Unduh GLB
                </button>
              </div>
            </section>
            <section
              className="garage-shelf sg-chrome"
              aria-label="Koleksi garasi"
            >
              <div className="shelf-head">
                <div className="shelf-title">
                  <span className="red-line" />
                  <h2>KOLEKSI MOBIL</h2>
                </div>
                <div
                  className="shelf-tabs"
                  role="group"
                  aria-label="Kategori kendaraan"
                >
                  {(["Street", "Prestige", "Traffic"] as Category[]).map(
                    (k) => (
                      <button
                        key={k}
                        className={k === car.category ? "selected" : ""}
                        aria-pressed={k === car.category}
                        onClick={() =>
                          select(cars.findIndex((c) => c.category === k))
                        }
                      >
                        {k}
                        <small>
                          {number(cars.filter((c) => c.category === k).length)}
                        </small>
                      </button>
                    ),
                  )}
                </div>
                <span className="shelf-count">
                  {number(index + 1)}
                  <i>/</i>
                  {number(group.length)}
                </span>
              </div>
              <div
                className={`car-grid sg-car-grid shelf-${car.category.toLowerCase()}`}
              >
                {group.map((c, i) => (
                  <button
                    key={c.id}
                    className={`car-tile sg-tile ${c.id === car.id ? "selected" : ""}`}
                    data-vehicle={c.id}
                    aria-label={`Pilih ${carTitle(c)}`}
                    aria-pressed={c.id === car.id}
                    onClick={() => select(cars.indexOf(c))}
                  >
                    <span className="tile-top">
                      <span className="tile-number">{number(i + 1)}</span>
                      {c.id === car.id && <Check size={12} />}
                    </span>
                    <ModelView car={c} kind="tile" />
                    <span className="car-caption">
                      <strong>{c.name}</strong>
                      <small>{c.model}</small>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          </>
        )}
        <footer className="sg-footer sg-chrome">
          <div className="footer-keys">
            <span>
              <kbd>
                <ArrowUp size={11} />
              </kbd>
              <kbd>
                <ArrowDown size={11} />
              </kbd>
              Navigasi
            </span>
            <span>
              <kbd>Enter</kbd>Pilih
            </span>
            <span className="rotate-tip">
              <Rotate3D size={15} />
              Seret untuk memutar
            </span>
          </div>
          <div className="footer-tools">
            <button
              onClick={() => {
                const p = { ...prefs, sound: !prefs.sound };
                save(p);
                menuClick(p);
              }}
              aria-label={prefs.sound ? "Matikan audio" : "Aktifkan audio"}
            >
              {prefs.sound ? <Volume2 size={15} /> : <VolumeX size={15} />}
              <span>Audio {prefs.sound ? "on" : "off"}</span>
            </button>
            <button
              onClick={() => open("controls")}
              aria-label="Panduan kontrol"
            >
              <Keyboard size={16} />
              <span>Kontrol</span>
            </button>
            <button
              onClick={() => void fullscreen()}
              aria-label={full ? "Keluar layar penuh" : "Layar penuh"}
            >
              {full ? <Minimize size={15} /> : <Maximize size={15} />}
            </button>
            <button
              className="about-button"
              onClick={() => open("about")}
              aria-label="Informasi dan kredit"
            >
              <Info size={15} />
            </button>
          </div>
        </footer>
        {photo && (
          <button className="exit-photo" onClick={() => setPhoto(false)}>
            <ArrowLeft size={15} />
            Kembali ke menu <kbd>Esc</kbd>
          </button>
        )}
        {dialog === "settings" && (
          <Settings value={prefs} onChange={save} onClose={close} />
        )}
        {dialog === "controls" && <Controls onClose={close} />}
        {dialog === "profile" && (
          <MenuDialog
            title="PROFIL PENGEMUDI"
            label="SUPERGT / DRIVER"
            onClose={close}
          >
            <p className="dialog-desc">
              Nama pengemudi disimpan di perangkat ini.
            </p>
            <form
              className="driver-form"
              onSubmit={(e) => {
                e.preventDefault();
                const next = draft.trim();
                if (!next) return;
                setName(next);
                store("driver", next);
                menuClick(prefs);
                close();
              }}
            >
              <label htmlFor="driver-name">
                <Pencil size={13} />
                Nama pengemudi
              </label>
              <input
                id="driver-name"
                value={draft}
                maxLength={16}
                required
                onChange={(e) => setDraft(e.target.value)}
                autoComplete="nickname"
              />
              <button className="sg-primary" disabled={!draft.trim()}>
                Simpan profil
                <Check size={15} />
              </button>
            </form>
          </MenuDialog>
        )}
        {dialog === "solo" && (
          <MenuDialog
            title="MODE SOLO"
            label="SUPERGT / RACE ENTRY"
            onClose={close}
          >
            <div className="solo-course">
              <img
                src="/images/nyc-expressway.jpg"
                alt="Lintasan Manhattan"
                style={
                  prefs.scenery === "avenue"
                    ? { filter: "grayscale(.7) brightness(.78) contrast(1.1)" }
                    : undefined
                }
              />
              <div>
                <span>
                  <RaceFlag />
                  STREET RACING
                </span>
                <h3>NYC STREET KINGS</h3>
                <p>Manhattan, New York</p>
              </div>
            </div>
            <div className="solo-vehicle">
              <CarFront size={18} />
              <span>
                <small>KENDARAAN</small>
                <b>{prefs.originalBody ? "Rally Group B" : carTitle(car)}</b>
              </span>
              <button
                onClick={() => {
                  close();
                  setPage("garage");
                }}
              >
                Ganti
                <ChevronRight size={12} />
              </button>
            </div>
            <div className="solo-config">
              <label>
                {prefs.mood === "night" ? <Moon /> : <Sun />}
                <span>Waktu arena</span>
                <select
                  aria-label="Waktu arena"
                  value={prefs.mood}
                  onChange={(e) =>
                    save({
                      ...prefs,
                      mood: e.target.value as Preferences["mood"],
                    })
                  }
                >
                  <option value="day">Siang hari</option>
                  <option value="dusk">Senja</option>
                  <option value="night">Malam hari</option>
                </select>
              </label>
              <label>
                <Mountain />
                <span>Mode jalan</span>
                <select
                  aria-label="Mode jalan"
                  value={prefs.scenery}
                  onChange={(e) =>
                    save({
                      ...prefs,
                      scenery: e.target.value as Preferences["scenery"],
                    })
                  }
                >
                  <option value="highway">New York Expressway (HDRI)</option>
                  <option value="avenue">Avenue Manhattan (klasik)</option>
                </select>
              </label>
              <label>
                <LayoutDashboard />
                <span>Tampilan UI</span>
                <select
                  aria-label="Tampilan UI"
                  value={prefs.hud}
                  onChange={(e) =>
                    save({
                      ...prefs,
                      hud: e.target.value as Preferences["hud"],
                    })
                  }
                >
                  <option value="arcade">Arcade (baru)</option>
                  <option value="classic">Klasik SUPERGT</option>
                </select>
              </label>
              <label>
                <Route />
                <span>Lalu lintas</span>
                <select
                  aria-label="Kepadatan lalu lintas"
                  value={prefs.traffic}
                  onChange={(e) =>
                    save({
                      ...prefs,
                      traffic: e.target.value as Preferences["traffic"],
                    })
                  }
                >
                  <option value="light">Ringan</option>
                  <option value="normal">Normal</option>
                  <option value="dense">Padat</option>
                </select>
              </label>
            </div>
            <button className="sg-primary start-race" onClick={start}>
              <Play size={13} fill="currentColor" />
              {car.id === "limousine" ? "Mulai tantangan" : "Mulai balapan"}
              <ArrowRight size={17} />
            </button>
          </MenuDialog>
        )}
        {dialog === "about" && (
          <MenuDialog
            title="SUPERGT"
            label="CLASSIC EDITION / 3.0"
            onClose={close}
          >
            <p className="dialog-desc">
              Menu klasik ProDrift, showroom interaktif, dan arena NYC Street
              Kings dengan kokpit APEX.
            </p>
            <div className="credit-links">
              <a
                href="/assets/showroom/CREDITS.txt"
                target="_blank"
                rel="noreferrer"
              >
                <Layers3 size={15} />
                Showroom & pencahayaan
                <ArrowRight size={14} />
              </a>
              <a
                href="/assets/racers/CREDITS.txt"
                target="_blank"
                rel="noreferrer"
              >
                <CarFront size={15} />
                Model kendaraan
                <ArrowRight size={14} />
              </a>
              <a
                href="/assets/traffic/TRANSIT-CREDITS.txt"
                target="_blank"
                rel="noreferrer"
              >
                <Route size={15} />
                Armada lalu lintas
                <ArrowRight size={14} />
              </a>
            </div>
            <p className="local-note">
              <Gamepad2 size={14} />
              Single player. Progres tersimpan lokal.
            </p>
          </MenuDialog>
        )}
        {notice && (
          <div className="system-notice" role="status">
            {notice}
            <button aria-label="Tutup pesan" onClick={() => setNotice("")}>
              <X size={14} />
            </button>
          </div>
        )}
      </main>
    </ModelGallery>
  );
}
