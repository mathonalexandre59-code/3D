import { FURNITURE, type FurnitureType } from "@/domain/interior";

const LINE = "#51617a";
const line = { stroke: LINE, strokeWidth: 0.014, fill: "none", strokeLinejoin: "round" as const, strokeLinecap: "round" as const };
const body = { ...line, fill: "#ffffff" };
const soft = { ...line, fill: "#eef2f7" };

/** Rectangle donné par son coin haut gauche, en mètres. */
const Box = ({ x, y, w, h, r = 0.02, style = body }: { x: number; y: number; w: number; h: number; r?: number; style?: object }) => (
  <rect x={x} y={y} width={w} height={h} rx={Math.min(r, w / 2, h / 2)} {...style} />
);

function Seat({ w, d, places }: { w: number; d: number; places: number }) {
  const arm = 0.16;
  const back = 0.22;
  const seat = (w - 2 * arm) / places;
  return (
    <>
      <Box x={-w / 2} y={-d / 2} w={w} h={d} r={0.1} />
      <Box x={-w / 2} y={-d / 2} w={w} h={back} r={0.08} style={soft} />
      {Array.from({ length: places }, (_, i) => (
        <Box key={i} x={-w / 2 + arm + i * seat + 0.01} y={-d / 2 + back} w={seat - 0.02} h={d - back - 0.04} r={0.06} style={soft} />
      ))}
    </>
  );
}

function Bed({ w, d, pillows }: { w: number; d: number; pillows: number }) {
  const pillow = (w - 0.16) / pillows;
  return (
    <>
      <Box x={-w / 2} y={-d / 2} w={w} h={d} r={0.05} />
      {Array.from({ length: pillows }, (_, i) => (
        <Box key={i} x={-w / 2 + 0.08 + i * pillow + 0.03} y={-d / 2 + 0.14} w={pillow - 0.06} h={0.36} r={0.08} style={soft} />
      ))}
      <path d={`M${-w / 2} ${-d / 2 + 0.62} H${w / 2} M${-w / 2} ${-d / 2 + 0.78} H${w / 2}`} {...line} />
    </>
  );
}

function Dining({ w, perSide }: { w: number; perSide: number }) {
  const top = perSide === 1 ? 0.7 : 0.82;
  const step = w / perSide;
  return (
    <>
      {[-1, 1].flatMap((side) =>
        Array.from({ length: perSide }, (_, i) => {
          const x = -w / 2 + step * (i + 0.5) - 0.21;
          return <Box key={`${side}${i}`} x={x} y={side < 0 ? -top / 2 - 0.34 : top / 2 - 0.08} w={0.42} h={0.42} r={0.1} style={soft} />;
        }),
      )}
      <Box x={-w / 2} y={-top / 2} w={w} h={top} r={0.05} />
    </>
  );
}

function Kitchen({ w, d }: { w: number; d: number }) {
  const hob = w / 2 - 0.42;
  return (
    <>
      <Box x={-w / 2} y={-d / 2} w={w} h={d} />
      <path d={Array.from({ length: Math.round(w / 0.6) - 1 }, (_, i) => `M${-w / 2 + (i + 1) * 0.6} ${d / 2 - 0.06} V${d / 2}`).join(" ")} {...line} />
      <Box x={-w / 2 + 0.16} y={-0.2} w={0.5} h={0.38} r={0.05} style={soft} />
      <circle cx={-w / 2 + 0.41} cy={-0.01} r={0.03} {...line} />
      <Box x={hob - 0.28} y={-0.23} w={0.56} h={0.46} style={soft} />
      {[-0.13, 0.13].flatMap((dx) => [-0.11, 0.11].map((dy) => <circle key={`${dx}${dy}`} cx={hob + dx} cy={dy} r={0.08} {...line} />))}
    </>
  );
}

const Doors = ({ w, d, count }: { w: number; d: number; count: number }) => (
  <>
    <Box x={-w / 2} y={-d / 2} w={w} h={d} />
    <path
      d={
        `M${-w / 2} ${d / 2 - 0.05} H${w / 2} ` +
        Array.from({ length: count - 1 }, (_, i) => `M${-w / 2 + ((i + 1) * w) / count} ${d / 2 - 0.05} V${d / 2}`).join(" ")
      }
      {...line}
    />
  </>
);

/** Le dessin d'un meuble vu de dessus, centré sur l'origine, le dos en haut. Unités : mètres. */
export function FurnitureSymbol({ type }: { type: FurnitureType }) {
  const { width: w, depth: d } = FURNITURE[type];
  switch (type) {
    case "sofa":
      return <Seat w={w} d={d} places={3} />;
    case "sofa_small":
      return <Seat w={w} d={d} places={2} />;
    case "armchair":
      return <Seat w={w} d={d} places={1} />;
    case "coffee_table":
      return (
        <>
          <Box x={-w / 2} y={-d / 2} w={w} h={d} r={0.12} />
          <Box x={-w / 2 + 0.06} y={-d / 2 + 0.06} w={w - 0.12} h={d - 0.12} r={0.08} style={line} />
        </>
      );
    case "tv":
      return (
        <>
          <Box x={-w / 2} y={-d / 2} w={w} h={d} />
          <rect x={-0.6} y={-0.08} width={1.2} height={0.05} fill={LINE} />
        </>
      );
    case "rug":
      return (
        <>
          <rect x={-w / 2} y={-d / 2} width={w} height={d} rx={0.03} fill="#d9e2ee" stroke="#a9b8cc" strokeWidth={0.014} />
          <rect x={-w / 2 + 0.12} y={-d / 2 + 0.12} width={w - 0.24} height={d - 0.24} fill="none" stroke="#a9b8cc" strokeWidth={0.014} />
        </>
      );
    case "bookshelf":
    case "shelf":
      return (
        <>
          <Box x={-w / 2} y={-d / 2} w={w} h={d} />
          <path d={[-0.25, 0, 0.25].map((f) => `M${f * w} ${-d / 2} V${d / 2}`).join(" ")} {...line} />
        </>
      );
    case "plant":
      return (
        <>
          {[0, 60, 120, 180, 240, 300].map((a) => (
            <ellipse key={a} cx={0} cy={-0.13} rx={0.07} ry={0.12} transform={`rotate(${a})`} {...line} fill="#dcead9" stroke="#5b7f62" />
          ))}
          <circle r={0.06} {...line} fill="#ffffff" stroke="#5b7f62" />
        </>
      );
    case "lamp":
      return (
        <>
          <circle r={w / 2} {...line} fill="#fff6d8" />
          <circle r={0.05} {...line} />
        </>
      );
    case "dining_2":
      return <Dining w={w} perSide={1} />;
    case "dining_4":
      return <Dining w={w} perSide={2} />;
    case "dining_6":
      return <Dining w={w} perSide={3} />;
    case "kitchen_large":
    case "kitchen":
    case "kitchen_small":
      return <Kitchen w={w} d={d} />;
    case "fridge":
      return (
        <>
          <Box x={-w / 2} y={-d / 2} w={w} h={d} />
          <path d={`M${-w / 2} ${-d / 2} L${w / 2} ${d / 2} M${w / 2} ${-d / 2} L${-w / 2} ${d / 2}`} {...line} strokeWidth={0.008} />
        </>
      );
    case "island":
      return (
        <>
          <Box x={-w / 2} y={-d / 2} w={w} h={d} r={0.04} />
          <Box x={-w / 2 + 0.06} y={-d / 2 + 0.06} w={w - 0.12} h={d - 0.12} r={0.03} style={line} />
        </>
      );
    case "bed_double":
      return <Bed w={w} d={d} pillows={2} />;
    case "bed_single":
      return <Bed w={w} d={d} pillows={1} />;
    case "bunk_bed":
      return (
        <>
          <Bed w={w} d={d} pillows={1} />
          <path d={`M${w / 2 - 0.12} ${0.1} V${0.6} ${[0.15, 0.28, 0.41, 0.54].map((y) => `M${w / 2 - 0.12} ${y} H${w / 2}`).join(" ")}`} {...line} />
        </>
      );
    case "crib":
      return (
        <>
          <Box x={-w / 2} y={-d / 2} w={w} h={d} r={0.04} />
          <Box x={-w / 2 + 0.06} y={-d / 2 + 0.06} w={w - 0.12} h={d - 0.12} r={0.05} style={soft} />
        </>
      );
    case "nightstand":
      return (
        <>
          <Box x={-w / 2} y={-d / 2} w={w} h={d} />
          <circle r={0.1} {...line} fill="#fff6d8" />
        </>
      );
    case "wardrobe":
      return <Doors w={w} d={d} count={3} />;
    case "wardrobe_small":
      return <Doors w={w} d={d} count={2} />;
    case "dresser":
    case "console":
      return <Doors w={w} d={d} count={2} />;
    case "desk":
      return (
        <>
          <Box x={-0.23} y={0.02} w={0.46} h={0.46} r={0.14} style={soft} />
          <Box x={-w / 2} y={-d / 2} w={w} h={0.6} />
          <Box x={-0.2} y={-d / 2 + 0.16} w={0.4} h={0.05} style={{ ...line, fill: LINE }} />
        </>
      );
    case "bathtub":
      return (
        <>
          <Box x={-w / 2} y={-d / 2} w={w} h={d} r={0.05} />
          <Box x={-w / 2 + 0.07} y={-d / 2 + 0.07} w={w - 0.14} h={d - 0.14} r={0.26} style={soft} />
          <circle cx={-w / 2 + 0.3} r={0.03} {...line} />
        </>
      );
    case "shower":
      return (
        <>
          <Box x={-w / 2} y={-d / 2} w={w} h={d} r={0.03} style={soft} />
          <path d={`M${-w / 2} ${-d / 2} L${w / 2} ${d / 2} M${w / 2} ${-d / 2} L${-w / 2} ${d / 2}`} {...line} strokeWidth={0.008} />
          <circle r={0.05} {...body} />
        </>
      );
    case "washbasin":
      return (
        <>
          <Box x={-w / 2} y={-d / 2} w={w} h={d} />
          <ellipse cx={0} cy={0.03} rx={0.24} ry={0.14} {...soft} />
          <circle cx={0} cy={-0.16} r={0.02} {...line} />
        </>
      );
    case "toilet":
      return (
        <>
          <Box x={-w / 2} y={-d / 2} w={w} h={0.18} />
          <ellipse cx={0} cy={0.08} rx={0.17} ry={0.24} {...body} />
          <ellipse cx={0} cy={0.09} rx={0.11} ry={0.17} {...soft} />
        </>
      );
    case "washer":
      return (
        <>
          <Box x={-w / 2} y={-d / 2} w={w} h={d} />
          <circle r={0.2} {...soft} />
          <path d={`M${-w / 2} ${-d / 2 + 0.1} H${w / 2}`} {...line} />
        </>
      );
  }
}

/** Vignette d'un meuble, pour le catalogue. */
export function FurnitureIcon({ type, className }: { type: FurnitureType; className?: string }) {
  const { width, depth } = FURNITURE[type];
  // Une même échelle pour les petits meubles entre eux, sans que les grands débordent.
  const half = Math.max(width, depth, 0.9) / 2 + 0.08;
  return (
    <svg viewBox={`${-half} ${-half} ${2 * half} ${2 * half}`} className={className} aria-hidden>
      <FurnitureSymbol type={type} />
    </svg>
  );
}
