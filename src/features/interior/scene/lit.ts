import { Color, ShaderChunk, Vector3, type WebGLProgramParametersWithUniforms } from "three";

/*
 * Ce que la lumière calculée change dans les matières : la lumière ambiante vient du calcul, et non
 * plus de l'image d'ambiance, qui ne sert qu'aux reflets. Ces reflets sont ceux de la pièce : ils
 * suivent ses murs, et s'éteignent dans les recoins sombres.
 */

/** Partagé par toutes les matières : la pièce où l'image des reflets a été prise. */
export const mirrored = {
  roomMin: { value: new Vector3(-1e4, -1e4, -1e4) },
  roomMax: { value: new Vector3(1e4, 1e4, 1e4) },
  roomEye: { value: new Vector3() },
  /** L'inverse de l'éclairement moyen à cet endroit. */
  roomDim: { value: 1 },
  /** Le logement ; au-delà, balcon et façade reçoivent la lumière du ciel. */
  homeMin: { value: new Vector3(-1e4, -1e4, -1e4) },
  homeMax: { value: new Vector3(1e4, 1e4, 1e4) },
  skyLight: { value: new Color(0, 0, 0) },
};

const REFLECTION = /* glsl */ `
uniform vec3 homeMin;
uniform vec3 homeMax;
uniform vec3 skyLight;
#ifdef USE_ENVMAP
uniform vec3 roomMin;
uniform vec3 roomMax;
uniform vec3 roomEye;
uniform float roomDim;
vec3 roomRadiance( const in vec3 viewDir, const in vec3 normal, const in float roughness, const in vec3 viewPosition ) {
	#ifdef ENVMAP_TYPE_PMREM
		vec3 way = reflect( - viewDir, normal );
		way = normalize( mix( way, normal, pow4( roughness ) ) );
		way = transformDirectionByInverseViewMatrix( way, viewMatrix );
		vec3 at = ( ( vec4( viewPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz;
		if ( all( greaterThan( at, roomMin - 0.05 ) ) && all( lessThan( at, roomMax + 0.05 ) ) ) {
			vec3 far = max( ( roomMax - at ) / way, ( roomMin - at ) / way );
			way = at + way * max( min( min( far.x, far.y ), far.z ), 0.0 ) - roomEye;
		}
		return textureLod( envMap, envMapRotation * way, roughnessToMip( roughness ) ).rgb * envMapIntensity;
	#else
		return vec3( 0.0 );
	#endif
}
#endif
`;

const maps = (baked: boolean) =>
  (baked
    ? "#if defined( RE_IndirectDiffuse )\n irradiance = vec3( 0.0 );\n#endif\n"
    : `#if defined( RE_IndirectDiffuse )
	vec3 spot = ( ( vec4( geometryPosition, 1.0 ) - viewMatrix[ 3 ] ) * viewMatrix ).xyz;
	if ( any( lessThan( spot, homeMin ) ) || any( greaterThan( spot, homeMax ) ) )
		irradiance = skyLight * ( 0.72 + 0.28 * transformDirectionByInverseViewMatrix( geometryNormal, viewMatrix ).y );
#endif
`) +
  ShaderChunk.lights_fragment_maps
    .replace("irradiance += getIBLIrradiance( geometryNormal );", "")
    .replace(
      "iblRadiance = getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );",
      `iblRadiance = roomRadiance( geometryViewDir, geometryNormal, material.roughness, geometryPosition );
		#if defined( RE_IndirectDiffuse )
			float shade = clamp( dot( irradiance, vec3( 0.2126, 0.7152, 0.0722 ) ) * roomDim, 0.0, 1.3 );
			iblRadiance *= mix( 1.0, shade, smoothstep( 0.06, 0.4, material.roughness ) );
		#endif`,
    );

/**
 * La courbe d'un film photo : hautes lumières douces près des fenêtres, noirs francs. C'est la
 * courbe AgX de three.js, avec un peu plus de contraste et de couleur.
 */
ShaderChunk.tonemapping_pars_fragment = ShaderChunk.tonemapping_pars_fragment.replace(
  "vec3 CustomToneMapping( vec3 color ) { return color; }",
  ShaderChunk.tonemapping_pars_fragment
    .slice(ShaderChunk.tonemapping_pars_fragment.indexOf("vec3 AgXToneMapping"), ShaderChunk.tonemapping_pars_fragment.indexOf("vec3 NeutralToneMapping"))
    .replace("AgXToneMapping", "CustomToneMapping")
    .replace("color = AgXOutsetMatrix * color;", "color = pow( color, vec3( 1.22 ) );\n\tcolor = mix( vec3( dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ) ), color, 1.22 );\n\tcolor = AgXOutsetMatrix * color;"),
);

/** À donner à une matière éclairée par le calcul. `baked` : sa lumière est dans l'image plaquée. */
const variant = (baked: boolean) => ({
  onBeforeCompile: (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, mirrored);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <envmap_physical_pars_fragment>", `#include <envmap_physical_pars_fragment>\n${REFLECTION}`)
      .replace("#include <lights_fragment_maps>", maps(baked));
  },
  customProgramCacheKey: () => (baked ? "eclaire-image" : "eclaire-grille"),
});
export const LIT = variant(false);
export const LIT_BY_MAP = variant(true);
