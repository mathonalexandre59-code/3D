import {
  AddEquation,
  Color,
  CustomBlending,
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NearestFilter,
  OneFactor,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  UnsignedIntType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type Box3,
  type WebGLRenderer,
} from "three";
import type { SkyUniforms } from "./matters";

/*
 * La lumière du ciel autour du bâtiment : plus faible sous un balcon, au pied d'un mur ou entre deux
 * immeubles. On photographie la maquette depuis une soixantaine de points du ciel ; pour chaque point
 * d'une grille, on additionne les morceaux de ciel qu'il voit. Refait seulement quand la maquette change.
 */

/** Les objets vus depuis le ciel : ceux qui arrêtent la lumière. */
export const OCCLUDES = 1;

const DIRECTIONS = 72;
const PHOTO = 768;
const MOST_POINTS = 260_000;
const FINEST = 0.5;
/** Part de la lumière du ciel que renvoient les volumes qui le cachent, et le sol. */
const [BOUNCE, GROUND] = [0.3, 0.35];

/** Des directions régulièrement réparties sur la moitié haute d'une sphère. */
const fromSky = Array.from({ length: DIRECTIONS }, (_, i) => {
  const y = (i + 0.5) / DIRECTIONS;
  const turn = i * Math.PI * (3 - Math.sqrt(5));
  const flat = Math.sqrt(1 - y * y);
  return new Vector3(Math.cos(turn) * flat, y, Math.sin(turn) * flat);
});

export class SkyLight {
  private readonly photo = new WebGLRenderTarget(PHOTO, PHOTO, { depthTexture: new DepthTexture(PHOTO, PHOTO, UnsignedIntType), minFilter: NearestFilter, magFilter: NearestFilter });
  private readonly camera = new OrthographicCamera();
  private readonly solid = new MeshBasicMaterial({ colorWrite: false });
  private readonly sheet = new Scene();
  private readonly sum: ShaderMaterial;
  private target: WebGLRenderTarget | null = null;

  constructor() {
    this.camera.layers.set(OCCLUDES);
    this.sum = new ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: OneFactor,
      blendDst: OneFactor,
      uniforms: {
        photo: { value: this.photo.depthTexture },
        toPhoto: { value: new Matrix4() },
        toward: { value: new Vector3() },
        low: { value: new Vector3() },
        cell: { value: new Vector3() },
        count: { value: new Vector3() },
        tiles: { value: new Vector2() },
        slack: { value: 0 },
        base: { value: new Vector4() },
        share: { value: 0 },
      },
      vertexShader: "varying vec2 at; void main() { at = uv; gl_Position = vec4( position.xy * 2.0, 0.0, 1.0 ); }",
      fragmentShader: /* glsl */ `
        varying vec2 at;
        uniform sampler2D photo;
        uniform mat4 toPhoto;
        uniform vec3 toward;
        uniform vec3 low;
        uniform vec3 cell;
        uniform vec3 count;
        uniform vec2 tiles;
        uniform float slack;
        uniform vec4 base;
        uniform float share;
        void main() {
          vec2 place = at * tiles * count.xz;
          vec2 tile = floor( place / count.xz );
          vec2 own = place - tile * count.xz;
          vec3 spot = low + vec3( own.x, tile.y * tiles.x + tile.x + 0.5, own.y ) * cell;
          vec3 seen = ( toPhoto * vec4( spot, 1.0 ) ).xyz;
          float free = texture2D( photo, seen.xy ).r > seen.z - slack ? 1.0 : 0.0;
          float light = mix( ${BOUNCE}, 1.12 - 0.24 * toward.y, free ) * share;
          gl_FragColor = vec4( light, light * 3.0 * toward ) + base;
        }`,
    });
    const sheet = new Mesh(new PlaneGeometry(), this.sum);
    sheet.frustumCulled = false;
    sheet.layers.set(OCCLUDES);
    this.sheet.add(sheet);
  }

  /** `zone` : ce que couvre la grille. `model` : tout ce qui peut cacher le ciel. */
  measure(gl: WebGLRenderer, scene: Scene, zone: Box3, model: Box3, sky: SkyUniforms) {
    const size = zone.getSize(new Vector3());
    const step = Math.max(FINEST, Math.cbrt((size.x * size.y * size.z) / MOST_POINTS));
    const count = new Vector3(...size.toArray().map((side) => Math.max(2, Math.ceil(side / step))));
    const cell = size.clone().divide(count);
    const tiles = new Vector2(Math.max(1, Math.min(count.y, Math.ceil(Math.sqrt((count.y * count.z) / count.x)))), 1);
    tiles.y = Math.ceil(count.y / tiles.x);

    const [width, height] = [tiles.x * count.x, tiles.y * count.z];
    if (this.target?.width !== width || this.target.height !== height) {
      this.target?.dispose();
      this.target = new WebGLRenderTarget(width, height, { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
    }

    const middle = model.getCenter(new Vector3());
    const reach = model.getSize(new Vector3()).length() / 2 + 1;
    const { camera } = this;
    Object.assign(camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0, far: reach * 2 });
    camera.updateProjectionMatrix();
    const { uniforms } = this.sum;
    uniforms.low.value.copy(zone.min);
    uniforms.cell.value.copy(cell);
    uniforms.count.value.copy(count);
    uniforms.tiles.value.copy(tiles);
    // De quoi ne pas prendre une surface pour son propre obstacle.
    uniforms.slack.value = 0.12 / (reach * 2);
    uniforms.share.value = 1 / (2 * DIRECTIONS);
    // Le sol éclaire par en dessous, partout pareil.
    uniforms.base.value.set(GROUND / 2, 0, -0.75 * GROUND, 0).divideScalar(DIRECTIONS);

    const before = { color: gl.getClearColor(new Color()), alpha: gl.getClearAlpha(), target: gl.getRenderTarget(), override: scene.overrideMaterial, background: scene.background, autoClear: gl.autoClear, autoShadow: gl.shadowMap.autoUpdate, needsShadow: gl.shadowMap.needsUpdate };
    const toUnit = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = false;
    gl.autoClear = false;
    scene.background = null;
    // La somme part de zéro, y compris sur la quatrième valeur, d'ordinaire opaque.
    gl.setClearColor(0x000000, 0);
    gl.setRenderTarget(this.target);
    gl.clear();
    for (const toward of fromSky) {
      camera.position.copy(middle).addScaledVector(toward, reach);
      camera.lookAt(middle);
      camera.updateMatrixWorld();
      scene.overrideMaterial = this.solid;
      gl.setRenderTarget(this.photo);
      gl.clear();
      gl.render(scene, camera);
      uniforms.toPhoto.value.copy(toUnit).multiply(camera.projectionMatrix).multiply(camera.matrixWorldInverse);
      uniforms.toward.value.copy(toward);
      gl.setRenderTarget(this.target);
      gl.render(this.sheet, camera);
    }
    scene.overrideMaterial = before.override;
    scene.background = before.background;
    gl.setClearColor(before.color, before.alpha);
    gl.autoClear = before.autoClear;
    gl.shadowMap.autoUpdate = before.autoShadow;
    gl.shadowMap.needsUpdate = before.needsShadow;
    gl.setRenderTarget(before.target);

    sky.skyMap.value = this.target.texture;
    sky.skyMin.value.copy(zone.min);
    sky.skyCell.value.copy(cell);
    sky.skyCount.value.copy(count);
    sky.skyTiles.value.copy(tiles);
    sky.skyReady.value = 1;
  }

  dispose() {
    this.photo.depthTexture?.dispose();
    this.photo.dispose();
    this.target?.dispose();
    this.solid.dispose();
    this.sum.dispose();
  }
}
