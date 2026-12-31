/** Les fonds de carte de l'IGN : un service public, gratuit et sans clé. */
const address = (layer: string, format: string) =>
  `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${layer}&STYLE=normal&FORMAT=${format}&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}`;
export type Background = "plan" | "photo";
export const BACKGROUNDS: Record<Background, { name: string; url: string }> = {
  plan: { name: "Plan", url: address("GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2", "image/png") },
  photo: { name: "Photo aérienne", url: address("ORTHOIMAGERY.ORTHOPHOTOS", "image/jpeg") },
};
export const photoUrl = ({ z, x, y }: { z: number; x: number; y: number }) => BACKGROUNDS.photo.url.replace("{z}", String(z)).replace("{x}", String(x)).replace("{y}", String(y));
