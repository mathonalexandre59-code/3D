/*
 * Ce que les matières du bâtiment ont de plus que celles de three.js : une image à l'échelle sur
 * n'importe quelle boîte, la lumière du ciel calculée pour ce bâtiment, et des vitres habitées.
 */

/** Le ciel que reflètent les vitres, et la ligne d'arbres à l'horizon. */
const SKY = /* glsl */ `
vec3 skyAt( const in vec3 way ) {
	float rise = max( way.y, 0.0 );
	vec3 sky = mix( vec3( 0.93, 0.95, 0.96 ), vec3( 0.42, 0.58, 0.8 ), pow( rise, 0.62 ) );
	float turn = atan( way.z, way.x );
	float line = 0.07 + 0.022 * sin( turn * 7.0 ) + 0.014 * sin( turn * 17.0 + 1.3 ) + 0.009 * sin( turn * 41.0 );
	vec3 ground = mix( vec3( 0.2, 0.23, 0.18 ), vec3( 0.34, 0.36, 0.3 ), smoothstep( 0.0, -0.5, way.y ) );
	return mix( ground, sky, smoothstep( line - 0.02, line + 0.02, way.y ) );
}
`;

/**
 * La lumière du ciel à un endroit : `SkyLight` la calcule sur une grille de points autour du bâtiment.
 * Chaque point garde la clarté moyenne et le côté d'où elle vient. Loin du bâtiment, rien ne cache le ciel.
 */
const SKYLIGHT = /* glsl */ `
uniform sampler2D skyMap;
uniform vec3 skyMin;
uniform vec3 skyCell;
uniform vec3 skyCount;
uniform vec2 skyTiles;
uniform float skyReady;
uniform float skyStrength;
vec4 skyLayer( const in vec2 cell, const in float layer ) {
	vec2 tile = vec2( mod( layer, skyTiles.x ), floor( layer / skyTiles.x ) );
	return texture2D( skyMap, ( tile * skyCount.xz + cell ) / ( skyTiles * skyCount.xz ) );
}
vec3 skyIrradiance( const in vec3 spot, const in vec3 normal ) {
	// Ciel dégagé : plus clair à l'horizon qu'au zénith, et un sol clair en dessous.
	vec4 open = vec4( 0.675, 0.0, 0.49, 0.0 );
	vec4 light = open;
	// Sans carte graphique, le ciel éclaire partout pareil.
	#ifndef PLAIN
	if ( skyReady > 0.5 ) {
		// Un pas devant la surface : les points pris dans le mur n'assombrissent pas la façade.
		vec3 at = ( spot + normal * skyCell * 1.05 - skyMin ) / skyCell;
		vec2 flat_ = clamp( at.xz, vec2( 0.5 ), skyCount.xz - 0.5 );
		float level = clamp( at.y - 0.5, 0.0, skyCount.y - 1.0 );
		float low = floor( level );
		light = mix( skyLayer( flat_, low ), skyLayer( flat_, min( low + 1.0, skyCount.y - 1.0 ) ), level - low );
		vec2 beyond = max( max( - at.xz, at.xz - skyCount.xz ), 0.0 ) * skyCell.xz;
		light = mix( light, open, clamp( max( beyond.x, beyond.y ) / 6.0, 0.0, 1.0 ) );
	}
	#endif
	float amount = max( 0.02, light.x + 0.667 * dot( light.yzw, normal ) );
	// Ce qui regarde en l'air reçoit le bleu du ciel ; ce qui regarde en bas, la teinte chaude du sol.
	vec3 tint = mix( vec3( 1.06, 1.0, 0.9 ), vec3( 0.93, 0.985, 1.08 ), smoothstep( - 0.8, 0.6, normal.y ) );
	return tint * ( amount * skyStrength * PI );
}
`;

const NOISE = /* glsl */ `
float chance( const in vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
float cloud( const in vec3 p ) {
	vec3 i = floor( p );
	vec3 f = fract( p );
	f = f * f * ( 3.0 - 2.0 * f );
	return mix(
		mix( mix( chance( i ), chance( i + vec3( 1, 0, 0 ) ), f.x ), mix( chance( i + vec3( 0, 1, 0 ) ), chance( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
		mix( mix( chance( i + vec3( 0, 0, 1 ) ), chance( i + vec3( 1, 0, 1 ) ), f.x ), mix( chance( i + vec3( 0, 1, 1 ) ), chance( i + vec3( 1, 1, 1 ) ), f.x ), f.y ),
		f.z );
}
`;

export const VERTEX = {
  head: /* glsl */ `
#include <common>
varying vec3 vSpot;
varying vec3 vOut;
uniform float meters;
#ifdef PAINTED
	attribute vec4 paint;
	varying vec4 vPaint;
#endif
#ifdef CAPPED
	varying vec3 vFront;
	centroid varying vec2 vDeep;
#endif
#ifdef PANE
	varying vec3 vOwn;
	varying vec3 vFace;
	varying vec3 vWay;
	varying vec4 vPane;
	varying float vSeed;
#endif
`,
  body: /* glsl */ `
#include <project_vertex>
	vec4 own = vec4( transformed, 1.0 );
	vec3 faced = objectNormal;
	#ifdef USE_INSTANCING
		own = instanceMatrix * own;
		faced = normalize( mat3( instanceMatrix ) * ( objectNormal / max( vec3( 1e-6 ), vec3( dot( instanceMatrix[ 0 ].xyz, instanceMatrix[ 0 ].xyz ), dot( instanceMatrix[ 1 ].xyz, instanceMatrix[ 1 ].xyz ), dot( instanceMatrix[ 2 ].xyz, instanceMatrix[ 2 ].xyz ) ) ) ) );
	#endif
	vSpot = ( modelMatrix * own ).xyz;
	vOut = normalize( mat3( modelMatrix ) * faced );
	#ifdef TO_SCALE
		vec3 side = abs( faced );
		vec2 laid = ( side.y > 0.6 ? vec2( own.x, - own.z ) : side.x > 0.6 ? own.zy : own.xy ) / meters;
		#ifdef USE_MAP
			vMapUv = laid;
		#endif
		#ifdef USE_NORMALMAP
			vNormalMapUv = laid;
		#endif
	#endif
	#ifdef PAINTED
		vPaint = paint;
	#endif
	#ifdef CAPPED
		vec3 sides = vec3( length( instanceMatrix[ 0 ].xyz ), 0.0, length( instanceMatrix[ 2 ].xyz ) );
		bool thinX = sides.x < sides.z;
		vFront = normalize( mat3( modelMatrix ) * ( thinX ? instanceMatrix[ 0 ].xyz : instanceMatrix[ 2 ].xyz ) );
		vDeep = vec2( thinX ? position.x : position.z, 0.5 ) * min( sides.x, sides.z );
	#endif
	#ifdef PANE
		vec3 wide = vec3( length( instanceMatrix[ 0 ].xyz ), length( instanceMatrix[ 1 ].xyz ), length( instanceMatrix[ 2 ].xyz ) );
		vFace = faced;
		vOwn = own.xyz;
		vWay = own.xyz - ( inverse( modelMatrix ) * vec4( cameraPosition, 1.0 ) ).xyz;
		vPane = abs( faced.x ) > 0.6 ? vec4( position.z, position.y, wide.z, wide.y ) : vec4( position.x, position.y, wide.x, wide.y );
		vSeed = fract( sin( dot( instanceMatrix[ 3 ].xyz, vec3( 12.9898, 78.233, 37.719 ) ) ) * 43758.5453 );
	#endif
`,
};

export const FRAGMENT = {
  head: /* glsl */ `
#include <common>
varying vec3 vSpot;
varying vec3 vOut;
uniform float patchy;
#ifdef PAINTED
	varying vec4 vPaint;
#endif
#ifdef CAPPED
	varying vec3 vFront;
	centroid varying vec2 vDeep;
#endif
vec3 outward;
${NOISE}
${SKYLIGHT}
#if defined( PANE ) || defined( CLEAR_GLASS )
	${SKY}
#endif
#ifdef PANE
	varying vec3 vOwn;
	varying vec3 vFace;
	varying vec3 vWay;
	varying vec4 vPane;
	varying float vSeed;
	/** Une pièce derrière la vitre : plafond, murs et sol, de plus en plus sombres vers le fond. */
	vec3 roomBehind( const in vec2 at, const in vec3 way ) {
		vec3 reach = vec3( vPane.z * 0.5 + 0.7, 1.35, 4.2 );
		float middle = 1.35 - ( vPane.w > 1.8 ? 1.14 : vPane.w > 1.2 ? 1.53 : 1.75 );
		vec3 from = vec3( at.x, at.y - middle, 0.0 );
		vec3 far = ( sign( way ) * reach - from ) / ( way + vec3( 1e-5 ) );
		far.z = reach.z / max( way.z, 1e-4 );
		float hit = min( min( far.x, far.y ), far.z );
		vec3 spot = from + way * hit;
		vec3 color = hit == far.z ? vec3( 0.72, 0.68, 0.61 ) : hit == far.x ? vec3( 0.66, 0.62, 0.56 ) : way.y > 0.0 ? vec3( 0.8, 0.78, 0.74 ) : vec3( 0.42, 0.31, 0.22 );
		return color * mix( 0.5, 0.1, clamp( spot.z / 4.2, 0.0, 1.0 ) ) * ( 0.75 + 0.5 * fract( vSeed * 17.0 ) );
	}
#endif
`,
  /** Après l'image de couleur : peinture, nuances, dessus des murs. */
  color: /* glsl */ `
#include <map_fragment>
	outward = vOut;
	#ifdef CAPPED
		// Une arête arrondie : là où deux morceaux de mur se touchent, leur tranche ne trace pas de trait.
		// « centroid » : sans lui, un bord vu de biais serait mesuré plus loin qu'il n'est.
		if ( abs( vDeep.x ) > vDeep.y - 0.016 ) outward = vFront * sign( vDeep.x );
		if ( outward.y > 0.9 ) diffuseColor.rgb = vec3( 0.56, 0.55, 0.53 );
	#endif
	#ifdef PATCHY
		diffuseColor.rgb *= 1.0 + patchy * ( 0.65 * cloud( vSpot * 0.23 ) + 0.35 * cloud( vSpot * 0.9 ) - 0.5 );
	#endif
	#ifdef PAINTED
		diffuseColor.rgb = mix( diffuseColor.rgb, vPaint.rgb, vPaint.a );
	#endif
`,
  light: /* glsl */ `
#include <lights_fragment_begin>
	#if defined( RE_IndirectDiffuse )
		irradiance = skyIrradiance( vSpot, transformDirectionByInverseViewMatrix( geometryNormal, viewMatrix ) );
	#endif
`,
  /** Une vitre : la pièce derrière, parfois un voilage, et le ciel par-dessus. */
  pane: /* glsl */ `
#include <emissivemap_fragment>
	{
		vec3 way = normalize( vWay );
		vec3 across = abs( vFace.x ) > 0.6 ? vec3( 0.0, 0.0, 1.0 ) : vec3( 1.0, 0.0, 0.0 );
		vec2 at = vPane.xy * vPane.zw;
		vec3 inside = roomBehind( at, vec3( dot( way, across ), way.y, max( 0.02, - dot( way, vFace ) ) ) );
		// Un voilage, plus ou moins tiré ; une fenêtre sur trois n'en a pas.
		float drawn = vSeed < 0.33 ? 0.0 : vSeed > 0.9 ? 1.0 : 0.16 + 0.34 * fract( vSeed * 7.0 );
		float veil = smoothstep( 0.5 - drawn * 0.5 - 0.015, 0.5 - drawn * 0.5, abs( vPane.x ) ) * step( 0.01, drawn );
		float fold = 0.84 + 0.16 * sin( at.x * 52.0 + 3.0 * sin( at.x * 9.0 + vSeed * 20.0 ) );
		float shade = dot( skyIrradiance( vSpot, vOut ), vec3( 0.333 ) ) / PI;
		inside = mix( inside, vec3( 0.66, 0.64, 0.6 ) * fold, veil * 0.86 ) * shade * 1.15;
		vec3 facing = normalize( vOut );
		vec3 look = normalize( vSpot - cameraPosition );
		float mirror = 0.13 + 0.87 * pow( 1.0 - clamp( - dot( look, facing ), 0.0, 1.0 ), 5.0 );
		diffuseColor.rgb = vec3( 0.0 );
		totalEmissiveRadiance = mix( inside, skyAt( reflect( look, facing ) ) * skyStrength * 1.25, mirror );
	}
`,
  clear: /* glsl */ `
#include <emissivemap_fragment>
	{
		vec3 facing = normalize( vOut );
		vec3 look = normalize( vSpot - cameraPosition );
		facing *= - sign( dot( look, facing ) );
		float mirror = 0.12 + 0.88 * pow( 1.0 - clamp( - dot( look, facing ), 0.0, 1.0 ), 5.0 );
		diffuseColor.rgb = vec3( 0.02, 0.03, 0.03 );
		totalEmissiveRadiance = skyAt( reflect( look, facing ) ) * skyStrength * 1.25 * mirror / max( 0.24, mirror );
		diffuseColor.a = max( 0.24, mirror );
	}
`,
  /** Un mur : son arête arrondie prend la lumière de la façade. */
  arris: /* glsl */ `
#include <normal_fragment_begin>
	normal = normalize( ( viewMatrix * vec4( outward, 0.0 ) ).xyz );
	nonPerturbedNormal = normal;
	#ifdef USE_NORMALMAP_TANGENTSPACE
		tbn = getTangentFrame( - vViewPosition, normal, vNormalMapUv );
	#endif
`,
  /** Le feuillage garde l'éclairage d'une couronne ronde, de face comme de dos, et laisse passer un peu de soleil. */
  leaf: /* glsl */ `
#include <normal_fragment_begin>
	normal = normalize( vNormal );
	nonPerturbedNormal = normal;
`,
};
