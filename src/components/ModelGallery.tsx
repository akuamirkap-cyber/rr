import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Box, Rotate3D } from "lucide-react";
import { MenuRenderer } from "../game/menuRenderer";
import { assetPath, type Car, type Preferences } from "../catalog";

const Context = createContext<MenuRenderer | null>(null);
export function ModelGallery({ children }: { children: ReactNode }) {
  const [hub, setHub] = useState<MenuRenderer | null>(null),
    host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let created: MenuRenderer | undefined;
    const el = host.current!;
    const request = requestAnimationFrame(() => {
      const canvas = document.createElement("canvas");
      canvas.setAttribute("aria-hidden", "true");
      el.append(canvas);
      created = new MenuRenderer(canvas);
      setHub(created);
    });
    return () => {
      cancelAnimationFrame(request);
      created?.dispose();
      el.replaceChildren();
    };
  }, []);
  return (
    <Context.Provider value={hub}>
      {children}
      <div ref={host} className="model-wall" aria-hidden="true" />
    </Context.Provider>
  );
}

export function ModelView({
  car,
  kind,
  mood = "day",
}: {
  car: Car;
  kind: "hero" | "tile" | "garage";
  mood?: Preferences["mood"];
}) {
  const hub = useContext(Context),
    el = useRef<HTMLDivElement>(null),
    port = useRef<ReturnType<MenuRenderer["add"]> | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading"),
    [retry, setRetry] = useState(0);
  const pointer = useRef<{ x: number; y: number; total: number } | null>(null),
    wasDragged = useRef(false);
  useEffect(() => {
    if (!hub || !el.current) return;
    setState("loading");
    const view = hub.add(el.current, car.id, kind, mood, setState);
    port.current = view;
    return () => {
      view.remove();
      port.current = null;
    };
  }, [hub, car.id, kind, retry]);
  useEffect(() => {
    port.current?.light(mood);
  }, [mood]);
  useEffect(() => {
    const element = el.current;
    if (!element || kind === "tile") return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      port.current?.zoom(e.deltaY > 0 ? 1.06 : 0.94);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [kind]);
  return (
    <div
      ref={el}
      className={`glb-view glb-${kind}`}
      data-glb={assetPath(car.id)}
      data-model-state={state}
      role="img"
      aria-label={`Pratinjau 3D ${car.name} ${car.model}. Seret untuk memutar.`}
      tabIndex={kind === "tile" ? -1 : 0}
      onPointerDown={(e) => {
        if (state === "error") {
          setRetry((n) => n + 1);
          return;
        }
        pointer.current = { x: e.clientX, y: e.clientY, total: 0 };
        wasDragged.current = false;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const p = pointer.current;
        if (!p) return;
        const dx = e.clientX - p.x,
          dy = e.clientY - p.y;
        p.total += Math.abs(dx) + Math.abs(dy);
        p.x = e.clientX;
        p.y = e.clientY;
        if (p.total > 3) {
          wasDragged.current = true;
          port.current?.rotate(dx, dy);
        }
      }}
      onPointerUp={() => {
        pointer.current = null;
      }}
      onPointerCancel={() => {
        pointer.current = null;
      }}
      onLostPointerCapture={() => {
        pointer.current = null;
      }}
      onClick={(e) => {
        if (wasDragged.current) {
          e.stopPropagation();
          e.preventDefault();
          wasDragged.current = false;
        }
      }}
      onDoubleClick={() => port.current?.reset()}
      onKeyDown={(e) => {
        if (kind === "tile") return;
        if (
          [
            "ArrowLeft",
            "ArrowRight",
            "ArrowUp",
            "ArrowDown",
            "Home",
            "+",
            "-",
          ].includes(e.key)
        ) {
          e.preventDefault();
          e.stopPropagation();
          if (e.key === "Home") port.current?.reset();
          else if (e.key === "+" || e.key === "-")
            port.current?.zoom(e.key === "+" ? 0.91 : 1.1);
          else
            port.current?.rotate(
              e.key === "ArrowLeft" ? -15 : e.key === "ArrowRight" ? 15 : 0,
              e.key === "ArrowUp" ? 9 : e.key === "ArrowDown" ? -9 : 0,
            );
        }
      }}
    >
      {state !== "ready" && (
        <span className="model-loading">
          {state === "error" ? <Rotate3D size={15} /> : <Box size={16} />}
          <span>
            {state === "error" ? "Ketuk untuk memuat ulang" : "Memuat GLB"}
          </span>
        </span>
      )}
    </div>
  );
}
