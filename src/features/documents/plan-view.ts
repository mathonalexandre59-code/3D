/**
 * La géométrie de la visionneuse : où se trouve la page à l'écran, et à quelle échelle.
 * Fonctions pures, en pixels d'écran.
 */
export interface Size {
  width: number;
  height: number;
}
export interface Point {
  x: number;
  y: number;
}
/** Position du coin haut gauche de la page dans le cadre, et échelle (1 = 100 %). */
export interface PlanView extends Point {
  zoom: number;
}
export type Rotation = 0 | 90 | 180 | 270;

const MARGIN = 20;

export const turn = (rotation: Rotation) => ((rotation + 90) % 360) as Rotation;
/** Une page tournée d'un quart de tour échange sa largeur et sa hauteur. */
export const rotatedSize = ({ width, height }: Size, rotation: Rotation): Size =>
  rotation % 180 === 0 ? { width, height } : { width: height, height: width };

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** L'échelle qui montre toute la page. On ne dézoome pas au-delà. */
export const fitZoom = (page: Size, frame: Size) =>
  Math.max(0.01, Math.min((frame.width - 2 * MARGIN) / page.width, (frame.height - 2 * MARGIN) / page.height));
/** De quoi lire les plus petites cotes d'un très grand plan. */
export const maxZoom = (page: Size, frame: Size) => Math.max(8, fitZoom(page, frame) * 8);

/** L'endroit de la page qui se trouve sous un point de l'écran, en unités de la page. */
export const pagePointAt = (view: PlanView, page: Size, at: Point): Point => ({
  x: clamp((at.x - view.x) / view.zoom, 0, page.width),
  y: clamp((at.y - view.y) / view.zoom, 0, page.height),
});

/** Ramène une vue dans les limites : la page ne peut pas sortir du cadre. */
export function placeView(view: PlanView, page: Size, frame: Size): PlanView {
  const zoom = clamp(view.zoom, fitZoom(page, frame), maxZoom(page, frame));
  const place = (position: number, length: number, available: number) =>
    Math.round(
      length <= available ? (available - length) / 2 : clamp(position, available - length - MARGIN, MARGIN),
    );
  return {
    zoom,
    x: place(view.x, page.width * zoom, frame.width),
    y: place(view.y, page.height * zoom, frame.height),
  };
}

export const fitView = (page: Size, frame: Size) =>
  placeView({ x: 0, y: 0, zoom: fitZoom(page, frame) }, page, frame);

/** Change l'échelle en gardant sous le pointeur le même endroit du plan. */
export function zoomAt(view: PlanView, factor: number, at: Point, page: Size, frame: Size): PlanView {
  const zoom = clamp(view.zoom * factor, fitZoom(page, frame), maxZoom(page, frame));
  const ratio = zoom / view.zoom;
  return placeView({ zoom, x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio }, page, frame);
}

export const moveBy = (view: PlanView, dx: number, dy: number, page: Size, frame: Size) =>
  placeView({ ...view, x: view.x + dx, y: view.y + dy }, page, frame);

/** La partie de la page visible dans le cadre, en pixels d'écran depuis le coin de la page. */
export function visibleRegion(view: PlanView, page: Size, frame: Size): Point & Size {
  const x = Math.max(0, -view.x);
  const y = Math.max(0, -view.y);
  return {
    x,
    y,
    width: Math.max(0, Math.min(page.width * view.zoom, frame.width - view.x) - x),
    height: Math.max(0, Math.min(page.height * view.zoom, frame.height - view.y) - y),
  };
}
