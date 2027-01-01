/*! Copyright (c) 2027 Tetrakis. SPDX-License-Identifier: MIT. Full text in the LICENSE file next to this one. */

/**
 * Unity baked lightmaps and reflections for three.js.
 * Reads files exported by the Tetrakis Lightmap Exporter ("three.js plugin" mode).
 *
 *   import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
 *   import { TetrakisLightmapPlugin } from './tetrakis-lightmap.js';
 *
 *   const loader = new GLTFLoader();
 *   loader.register( ( parser ) => new TetrakisLightmapPlugin( parser ) );
 */
import { ClampToEdgeWrapping, CubeReflectionMapping, CubeTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter,
	LinearMipmapNearestFilter, Matrix4, NoColorSpace, RGBFormat, ShaderChunk, SRGBColorSpace, UnsignedInt5999Type, Vector3 } from 'three';

const LIGHTMAP = 'TETRAKIS_lightmap';
const PROBE = 'TETRAKIS_reflection_probe';
const VERSION = 1; // only version of both extensions that this file can read
const TEXTURES = [ 'map', 'emissiveMap', 'metalnessMap', 'roughnessMap', 'normalMap', 'aoMap' ];

/**
 * GLTFLoader plugin for TETRAKIS_lightmap and TETRAKIS_reflection_probe.
 *
 * Computation reproduced (Unity's, in linear space):
 *   E     = rgb * a^exponent * range * intensity     (irradiance)
 *   color = albedo * ( 1 - metalness ) / PI * E      (Lambert diffuse)
 *
 * Unknown version or encoding: the model loads without its lightmaps, with one error in the console.
 * A missing light that is reported is better than a wrong one.
 */
export class TetrakisLightmapPlugin {

	constructor( parser ) {

		this.parser = parser;
		this.name = LIGHTMAP;
		this.refusals = new Set(); // one error per reason, even with a hundred materials

	}

	extendMaterialParams( materialIndex, materialParams ) {

		const extension = this.parser.json.materials[ materialIndex ].extensions?.[ LIGHTMAP ];
		if ( ! extension ) return Promise.resolve();

		const refusal = refuseLightmap( extension );
		if ( refusal ) {

			if ( ! this.refusals.has( refusal ) ) console.error( `${ LIGHTMAP }: ${ refusal }. Lightmaps ignored.` );
			this.refusals.add( refusal );
			return Promise.resolve();

		}

		// Same convention on both sides: three.js also divides the irradiance by PI.
		materialParams.lightMapIntensity = extension.intensity ?? 1;

		// SRGBColorSpace: the GPU converts rgb from sRGB to linear and leaves a untouched, as in Unity.
		// assignTexture copies the texture and sets texture.channel = texCoord (1, hence the "uv1" attribute).
		return this.parser.assignTexture( materialParams, 'lightMap', extension.lightmapTexture, SRGBColorSpace ).then( ( lightMap ) => {

			// Value used by Unity, which a glTF sampler cannot describe. three.js limits it to what the GPU accepts.
			lightMap.anisotropy = extension.anisotropy ?? 1;
			lightMap.userData.rgbm = { range: extension.range, exponent: extension.exponent };
			lightMap.userData.baseColorAnisotropy = extension.baseColorAnisotropy ?? 1;

		} );

	}

	// Shaders are modified at the end of loading: GLTFLoader may clone a material on the way, and a clone loses onBeforeCompile.
	async afterRoot( gltf ) {

		const probes = await this.loadProbes();
		for ( const scene of gltf.scenes ) {

			const tracker = trackModel( scene );
			scene.traverse( ( object ) => {

				const material = object.material;
				if ( ! material ) return;

				const rgbm = material.lightMap?.userData.rgbm;
				const settings = this.parser.json.materials?.[ this.parser.associations.get( material )?.materials ]?.extensions?.[ PROBE ];
				const probe = ! probes || ! settings ? undefined : settings.color ? uniformProbe( settings.color ) : settings.blend ? probes[ settings.blend.probes[ 0 ] ] : probes[ settings.probe ];
				const blend = probe && settings.blend ? { second: probes[ settings.blend.probes[ 1 ] ], environment: probes[ settings.blend.environment ] } : null;

				if ( rgbm ) for ( const name of TEXTURES ) if ( material[ name ] ) material[ name ].anisotropy = material.lightMap.userData.baseColorAnisotropy;
				if ( probe ) object.onBeforeRender = tracker.onBeforeRender;
				if ( ! rgbm && ! probe ) return;

				material.onBeforeCompile = ( shader ) => {

					const problem = rgbm && addLightmap( shader, rgbm );
					if ( problem && ! this.refusals.has( problem ) ) console.error( `${ LIGHTMAP }: ${ problem }` );
					if ( problem ) this.refusals.add( problem );
					if ( probe && ! addReflections( shader, probe, blend, settings, tracker.fromWorld ) ) console.error( `${ PROBE }: insertion point not found in the shader of this three.js version. Reflections ignored.` );

				};
				// three.js shares a compiled shader between materials with the same key: the key tells what was added.
				material.customProgramCacheKey = () => `tetrakis ${ Boolean( rgbm ) } ${ Boolean( probe ) } ${ Boolean( blend ) }`;

			} );

		}

	}

	/** All the probes of the file. null if there are none or if their format is unknown: three.js keeps its own reflections. */
	async loadProbes() {

		const root = this.parser.json.extensions?.[ PROBE ];
		if ( ! root ) return null;

		const refusal = refuseProbes( root );
		if ( refusal ) {

			console.error( `${ PROBE }: ${ refusal }. Reflections ignored.` );
			return null;

		}

		return Promise.all( root.probes.map( ( description ) => loadProbe( this.parser, description ) ) );

	}

}

// ------------------------------------------------------------ Format checks

function refuseVersion( extension ) {

	return extension.version === VERSION ? null : `format version ${ extension.version ?? 'missing' }, this plugin reads version ${ VERSION }`;

}

/** Reason not to read a lightmap, or null. */
function refuseLightmap( extension ) {

	if ( refuseVersion( extension ) ) return refuseVersion( extension );
	if ( extension.encoding !== 'RGBM' ) return `unknown encoding "${ extension.encoding }"`;
	if ( extension.lightmapTexture?.index === undefined ) return 'lightmapTexture.index is missing';
	return null;

}

/** Reason not to read the probes, or null. */
function refuseProbes( root ) {

	if ( refuseVersion( root ) ) return refuseVersion( root );
	const unknown = root.probes.find( ( p ) => p.encoding !== 'RGB9E5' || p.compression !== 'deflate-raw' );
	if ( unknown ) return `unknown encoding "${ unknown.encoding }, ${ unknown.compression }"`;
	if ( typeof DecompressionStream === 'undefined' ) return 'this browser is too old (DecompressionStream is missing)';
	return null;

}

// ------------------------------------------------------------ Lightmaps

const LIGHTMAP_READ = 'vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );';
const LIGHTS_MAPS = '#include <lights_fragment_maps>';
const AFTER_LIGHTS = '#include <aomap_fragment>'; // all light is summed, ambient occlusion is known
// Diffuse light of the environment. The variable on the left depends on the three.js version.
const ENVIRONMENT_DIFFUSE = /\w+ \+= getIBLIrradiance\( geometryNormal \);/;

// Unity's diffuse formula, written in full. three.js 0.188 removes the share of light reflected by the surface
// and brightens ambient occlusion; Unity and three.js 0.179 do neither.
// Same order of products as three.js 0.179, to keep rounding differences to a minimum.
// irradiance: lightmap, plus the ambient and hemisphere lights of the page if any.
const BAKED_DIFFUSE = /* glsl */`
#ifdef STANDARD
	reflectedLight.indirectDiffuse = irradiance * ( RECIPROCAL_PI * ( diffuseColor.rgb * ( 1.0 - metalnessFactor ) ) );
	#ifdef USE_AOMAP
		reflectedLight.indirectDiffuse *= ambientOcclusion;
	#endif
#endif
`;

// Decoding happens in the shader, after bilinear filtering, exactly as in Unity.
// Returns what is wrong, or null.
function addLightmap( shader, { range, exponent } ) {

	shader.uniforms.rgbmRange = { value: range };
	shader.uniforms.rgbmExponent = { value: exponent };

	// Standard material: the read is in an included chunk. Basic material: it is written in full.
	const isStandard = shader.fragmentShader.includes( LIGHTS_MAPS );
	const source = shader.fragmentShader.replace( LIGHTS_MAPS, ShaderChunk.lights_fragment_maps );
	if ( ! source.includes( LIGHTMAP_READ ) ) return 'lightmap code not found in the shader of this three.js version. Lightmaps are wrong.';

	shader.fragmentShader = 'uniform float rgbmRange;\nuniform float rgbmExponent;\n' + source
		.replace( LIGHTMAP_READ, LIGHTMAP_READ + '\n\t\tlightMapTexel.rgb *= pow( lightMapTexel.a, rgbmExponent ) * rgbmRange;' )
		// The lightmap already holds all the light of the surroundings. The diffuse part of an environment
		// provided by the page (scene.environment) would add to it and light the surface twice.
		.replace( ENVIRONMENT_DIFFUSE, '' )
		.replace( AFTER_LIGHTS, AFTER_LIGHTS + BAKED_DIFFUSE );
	if ( isStandard && ! source.includes( AFTER_LIGHTS ) ) return 'insertion point not found in the shader of this three.js version. Baked light may be too dark or too bright.';
	if ( isStandard && ! ENVIRONMENT_DIFFUSE.test( source ) ) return 'environment light code not found in the shader of this three.js version. With scene.environment, lightmapped objects are lit twice.';
	return null;

}

// ------------------------------------------------------------ Reflections
//
// File root   { version, probes: [ { bufferView, byteLength, encoding, compression, size, levels, trilinear, position, boxMin, boxMax, influenceMin, influenceMax, blendDistance } ] }
// Material    { probe | blend | color, specularColor?, preserveSpecular? }
//             "blend": { probes: [ main, second? ], environment? }, weighed for each pixel as URP does
//             "color": uniform reflection, when Unity uses no probe (black if it shows none)
//
// A probe is an HDR cubemap where each mipmap level stands for a roughness, already filtered by Unity.
// position, boxMin and boxMax are present only if Unity projects the reflections on a box.

/** A probe of the file -> { texture, position, boxMin, boxMax, levels }. */
async function loadProbe( parser, description ) {

	const bytes = await parser.getDependency( 'bufferView', description.bufferView );
	const stream = new Blob( [ new Uint8Array( bytes, 0, description.byteLength ) ] ).stream().pipeThrough( new DecompressionStream( 'deflate-raw' ) );
	const texels = new Uint32Array( await new Response( stream ).arrayBuffer() );

	// One RGB9E5 integer per texel, a format the GPU can read and filter. Order: level, face, row.
	const levels = [];
	let start = 0;
	for ( let level = 0; level < description.levels; level ++ ) {

		const size = Math.max( 1, description.size >> level );
		levels.push( Array.from( { length: 6 }, () => {

			const face = new DataTexture( texels.subarray( start, start += size * size ), size, size, RGBFormat, UnsignedInt5999Type );
			face.needsUpdate = true;
			return face;

		} ) );

	}

	const texture = new CubeTexture( levels[ 0 ], CubeReflectionMapping, ClampToEdgeWrapping, ClampToEdgeWrapping, LinearFilter,
		description.trilinear ? LinearMipmapLinearFilter : LinearMipmapNearestFilter, RGBFormat, UnsignedInt5999Type, 1, NoColorSpace );
	texture.name = description.name ?? '';
	texture.mipmaps = levels.slice( 1 ).map( ( image ) => ( { image } ) );
	texture.generateMipmaps = false;
	texture.needsUpdate = true;

	const vector = ( v ) => new Vector3().fromArray( v ?? [ 0, 0, 0 ] );
	return {
		texture,
		levels: description.levels,
		hasBox: description.boxMin !== undefined,
		position: vector( description.position ),
		boxMin: vector( description.boxMin ),
		boxMax: vector( description.boxMax ),
		influenceMin: vector( description.influenceMin ),
		influenceMax: vector( description.influenceMax ),
		blendDistance: Math.max( description.blendDistance ?? 0, 1e-5 ),
	};

}

/** Uniform reflection: a probe without image. */
function uniformProbe( color ) {

	return { texture: null, levels: 1, hasBox: false, uniform: new Vector3().fromArray( color ), position: new Vector3(), boxMin: new Vector3(), boxMax: new Vector3() };

}

/**
 * From three.js world space to the space of the file, where the box is defined: the page may move or rotate the model.
 * Computed once per rendered frame, shared by all materials.
 */
function trackModel( model ) {

	const fromWorld = new Matrix4();
	let lastFrame = - 1;
	return {
		fromWorld,
		onBeforeRender( renderer ) {

			if ( renderer.info.render.frame === lastFrame ) return;
			lastFrame = renderer.info.render.frame;
			fromWorld.copy( model.matrixWorld ).invert();

		},
	};

}

/** Adds the computation to the shader of a MeshStandardMaterial. */
function addReflections( shader, probe, blend, settings, fromWorld ) {

	const specular = settings.specularColor;
	const none = new Vector3();
	const slots = [ probe, blend?.second, blend?.environment ];
	Object.assign( shader.uniforms, {
		probeCube: { value: probe.texture },
		probeIsUniform: { value: probe.uniform !== undefined },
		probeUniform: { value: probe.uniform ?? new Vector3() },
		// [ main, second, environment ]
		probeMaxLevel: { value: slots.map( ( p ) => p ? p.levels - 1 : 0 ) },
		probeHasBox: { value: slots.map( ( p ) => p?.hasBox ? 1 : 0 ) },
		probePosition: { value: slots.map( ( p ) => p?.position ?? none ) },
		probeBoxMin: { value: slots.map( ( p ) => p?.boxMin ?? none ) },
		probeBoxMax: { value: slots.map( ( p ) => p?.boxMax ?? none ) },
		probeFromWorld: { value: fromWorld },
		probeHasSpecular: { value: specular !== undefined },
		probeSpecular: { value: new Vector3().fromArray( specular ?? [ 0, 0, 0 ] ) },
		probeKeepsSpecular: { value: settings.preserveSpecular === true },
	} );

	if ( blend ) Object.assign( shader.uniforms, {
		probeCube2: { value: blend.second?.texture ?? null },
		probeEnvironment: { value: blend.environment?.texture ?? null },
		probePresent: { value: slots.map( ( p ) => p ? 1 : 0 ) },
		probeInfluenceMin: { value: slots.map( ( p ) => p?.influenceMin ?? none ) },
		probeInfluenceMax: { value: slots.map( ( p ) => p?.influenceMax ?? none ) },
		probeBlendDistance: { value: slots.map( ( p ) => p?.blendDistance ?? 1 ) },
	} );

	if ( ! shader.fragmentShader.includes( AFTER_LIGHTS ) ) return false;
	shader.fragmentShader = ( blend ? '#define PROBE_BLEND\n' : '' ) + DECLARATIONS + shader.fragmentShader.replace( AFTER_LIGHTS, AFTER_LIGHTS + REFLECTION );
	return true;

}

const DECLARATIONS = /* glsl */`
uniform highp samplerCube probeCube;
uniform bool probeIsUniform;
uniform vec3 probeUniform;
uniform float probeMaxLevel[ 3 ], probeHasBox[ 3 ];
uniform vec3 probePosition[ 3 ], probeBoxMin[ 3 ], probeBoxMax[ 3 ];
uniform mat4 probeFromWorld;
uniform bool probeHasSpecular;
uniform vec3 probeSpecular;
uniform bool probeKeepsSpecular;

vec3 probeLight( highp samplerCube cube, const int i, vec3 point, vec3 direction, float rough ) {

	// Box projection: where does the ray hit the box, seen from the center of the probe?
	if ( probeHasBox[ i ] > 0.5 ) {

		vec3 planes = mix( probeBoxMin[ i ], probeBoxMax[ i ], vec3( greaterThan( direction, vec3( 0.0 ) ) ) );
		vec3 distances = mix( ( planes - point ) / direction, vec3( 65504.0 ), vec3( equal( direction, vec3( 0.0 ) ) ) );
		direction = point - probePosition[ i ] + direction * min( min( distances.x, distances.y ), distances.z );

	}

	float level = min( rough * ( 1.7 - 0.7 * rough ) * 6.0, probeMaxLevel[ i ] );
	// Cubemap in Unity space, x flipped compared to glTF.
	return textureLod( cube, direction * vec3( - 1.0, 1.0, 1.0 ), level ).rgb;

}

#ifdef PROBE_BLEND
uniform highp samplerCube probeCube2, probeEnvironment;
uniform float probePresent[ 3 ], probeBlendDistance[ 3 ];
uniform vec3 probeInfluenceMin[ 3 ], probeInfluenceMax[ 3 ];

// 0 on the edge of the probe's zone, 1 from the blend distance inwards.
float probeWeight( const int i, vec3 point ) {

	vec3 d = min( point - probeInfluenceMin[ i ], probeInfluenceMax[ i ] - point ) / probeBlendDistance[ i ];
	return probePresent[ i ] * clamp( min( d.x, min( d.y, d.z ) ), 0.0, 1.0 );

}
#endif
`;

// Same result as URP's environment reflection. It replaces the three.js one, which differs in its Fresnel effect
// (power 5 instead of 4) and in how roughness maps to mipmap levels.
const REFLECTION = /* glsl */`
{
	// A double-sided material keeps the same normal on both sides in URP; three.js flips it on the back.
	vec3 n = normal;
	#ifdef DOUBLE_SIDED
		n *= faceDirection;
	#elif defined( FLIP_SIDED )
		n = - n; // transparent double-sided material: three.js first draws the back alone
	#endif

	// ( v * viewMatrix ): product by the transpose, hence rotation from camera to world.
	vec3 toCamera = geometryViewDir;
	vec3 direction = ( vec4( reflect( - toCamera, n ), 0.0 ) * viewMatrix ).xyz;
	vec3 point = cameraPosition + ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz;
	direction = normalize( mat3( probeFromWorld ) * direction );
	point = ( probeFromWorld * vec4( point, 1.0 ) ).xyz;

	float rough = clamp( roughnessFactor, 0.0, 1.0 );
	#ifdef PROBE_BLEND
		// The main probe first, then the second one, then the scene's environment for the rest.
		float w0 = probeWeight( 0, point );
		float w1 = min( probeWeight( 1, point ), 1.0 - w0 );
		vec3 light = w0 * probeLight( probeCube, 0, point, direction, rough );
		if ( w1 > 0.0 ) light += w1 * probeLight( probeCube2, 1, point, direction, rough );
		if ( probePresent[ 2 ] > 0.5 ) light += ( 1.0 - w0 - w1 ) * probeLight( probeEnvironment, 2, point, direction, rough );
	#else
		vec3 light = probeLight( probeCube, 0, point, direction, rough );
	#endif
	if ( probeIsUniform ) light = probeUniform;

	vec3 f0 = probeHasSpecular ? probeSpecular : mix( vec3( 0.04 ), diffuseColor.rgb, metalnessFactor );
	float reflectivity = probeHasSpecular ? max( f0.r, max( f0.g, f0.b ) ) : mix( 0.04, 1.0, metalnessFactor );
	float grazing = clamp( 1.0 - rough + reflectivity, 0.0, 1.0 );
	float fresnel = pow( 1.0 - clamp( dot( n, toCamera ), 0.0, 1.0 ), 4.0 );
	float r2 = max( rough * rough, 0.0078125 );
	vec3 specular = light * mix( f0, vec3( grazing ), fresnel ) / ( r2 * r2 + 1.0 );

	#ifdef USE_AOMAP
		specular *= ambientOcclusion; // URP applies occlusion to all indirect light
	#endif
	// Opacity does not dim this reflection in URP; canvas blending will, so compensate in advance.
	if ( probeKeepsSpecular ) specular /= max( diffuseColor.a, 1.0 / 255.0 );

	reflectedLight.indirectSpecular = specular; // replaces an environment provided by the page, if any
}
`;
