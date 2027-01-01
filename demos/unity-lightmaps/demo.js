import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TetrakisLightmapPlugin } from './plugin/tetrakis-lightmap.js';

// bytes: known in advance, because a compressed response does not announce its real size.
// difference: mean difference with the Unity capture, for camera 1 and camera 2.
const FILES = {
	plugin: { url: 'scenes/interior.glb', bytes: 3311492, difference: [ '0.91', '0.95' ] },
	universal: { url: 'scenes/interior-universal.glb', bytes: 1688248, difference: [ '3.13', '2.19' ] },
};
const CAPTURES = [ 'unity/camera-1.png', 'unity/camera-2.png' ];
const CAPTURE_HEIGHT = 720;

const $ = ( id ) => document.getElementById( id );
const canvas = $( 'view' ), stage = $( 'stage' ), compare = $( 'compare' ), unity = $( 'unity' ), split = $( 'split' );
const buttons = ( name ) => [ ...document.querySelectorAll( `[data-${ name }]` ) ];
const megabytes = ( bytes ) => ( bytes / 1e6 ).toFixed( 2 );

const mouse = matchMedia( '(hover: hover)' ).matches;
const HELP = mouse ? 'Drag to look around. Click the scene, then scroll to move closer.' : 'Drag with one finger to look around. Pinch to move closer.';

const state = { mode: 'explore', camera: 0, file: 'plugin', lightmaps: true, touched: false };
let wanted = 'plugin'; // file being loaded, or that failed to load
let current; // the glTF on screen
let dirty = true; // something changed: draw one more frame

// ------------------------------------------------------------ Messages

function showMessage( text, { progress = null, retry = false } = {} ) {

	$( 'message' ).hidden = ! text;
	if ( $( 'message-text' ).textContent !== text ) $( 'message-text' ).textContent = text;
	$( 'progress' ).hidden = progress === null;
	$( 'progress' ).value = progress ?? 0;
	$( 'retry' ).hidden = ! retry;

}

function showInfo() {

	const { mode, file, camera } = state;
	const size = `${ megabytes( FILES[ file ].bytes ) } MB`;
	$( 'info' ).textContent = mode === 'compare'
		? `Drag the divider. Measured on the full frame of this camera: ${ FILES[ file ].difference[ camera ] } mean difference out of 255.`
		: ! state.lightmaps ? 'All the light in this scene is baked. Without its lightmaps, only glowing objects and baked reflections remain.'
			: ! state.touched ? HELP
				: file === 'plugin' ? `${ size }. HDR lightmaps, and reflections that follow the camera.`
					: `${ size }. Readable by any glTF viewer. The light is part of the colors, so it cannot be turned off.`;

}

// ------------------------------------------------------------ Renderer

let renderer;
try {

	renderer = new THREE.WebGLRenderer( { canvas, antialias: true } );

} catch {

	showMessage( 'The 3D view needs WebGL 2, which is missing or turned off in this browser. Try a recent browser, or turn on hardware acceleration in its settings.' );
	for ( const control of document.querySelectorAll( 'button' ) ) control.disabled = true;
	$( 'info' ).textContent = '';
	throw new Error( 'WebGL 2 is not available' );

}

// No tone mapping and no light: what you see is the content of the file.
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera( 60, 1, 0.05, 100 );
const controls = new OrbitControls( camera, canvas );
controls.enableDamping = true;
controls.enablePan = false;
controls.minDistance = 0.4;
controls.maxDistance = 6;
const room = new THREE.Box3();

canvas.addEventListener( 'webglcontextlost', () => showMessage( 'The browser stopped the 3D view. Reload the page to start it again.' ) );
canvas.addEventListener( 'webglcontextrestored', () => { showMessage( '' ); dirty = true; } );

// ------------------------------------------------------------ Loading

async function load( name ) {

	const { url, bytes } = FILES[ name ];
	const progress = ( received ) => showMessage( `Loading the scene… ${ megabytes( received ) } of ${ megabytes( bytes ) } MB`, { progress: received / bytes } );
	progress( 0 );
	const loader = new GLTFLoader();
	loader.register( ( parser ) => new TetrakisLightmapPlugin( parser ) );
	const gltf = await loader.loadAsync( url, ( event ) => progress( Math.min( event.loaded, bytes ) ) );
	gltf.scene.updateMatrixWorld( true );
	gltf.scene.traverse( ( { material } ) => {

		// Keeps floor textures sharp at grazing angles in the Universal file, which cannot carry this setting.
		if ( material?.isMeshBasicMaterial && material.map ) material.map.anisotropy = 9;

	} );
	return gltf;

}

/** Frees the GPU memory of the file that leaves the screen: a phone should not hold both. */
function release( gltf ) {

	scene.remove( gltf.scene );
	gltf.scene.traverse( ( { geometry, material } ) => {

		geometry?.dispose();
		if ( ! material ) return;
		for ( const value of Object.values( material ) ) if ( value?.isTexture ) value.dispose();
		material.dispose();

	} );

}

async function showFile( name ) {

	wanted = name;
	for ( const button of buttons( 'file' ) ) button.disabled = true;
	try {

		const gltf = await load( name );
		if ( current ) release( current );
		const first = ! current;
		current = gltf;
		state.file = name;
		scene.add( gltf.scene );
		if ( first ) room.setFromObject( gltf.scene ).expandByScalar( - 0.3 );
		showMessage( '' );
		update( { moveCamera: first } );

	} catch ( error ) {

		console.error( error );
		showMessage( 'The scene could not be loaded. Check your connection.', { retry: true } );

	} finally {

		for ( const button of buttons( 'file' ) ) button.disabled = false;

	}

}

// ------------------------------------------------------------ State to page

function update( { moveCamera = false } = {} ) {

	// The Unity captures have their lightmaps, and the Universal file has its light inside the colors: nothing to turn off.
	const comparing = state.mode === 'compare', locked = comparing || state.file === 'universal';
	if ( locked ) state.lightmaps = true;
	for ( const button of buttons( 'lightmaps' ) ) button.disabled = locked;
	for ( const name of [ 'mode', 'camera', 'file', 'lightmaps' ] ) for ( const button of buttons( name ) ) button.setAttribute( 'aria-pressed', button.dataset[ name ] === String( state[ name ] ) );
	current?.scene.traverse( ( { material } ) => {

		if ( ! material?.lightMap ) return;
		material.userData.intensity ??= material.lightMapIntensity;
		material.lightMapIntensity = state.lightmaps ? material.userData.intensity : 0;

	} );

	compare.hidden = ! comparing;
	controls.enabled = ! comparing;
	if ( comparing && unity.getAttribute( 'src' ) !== CAPTURES[ state.camera ] ) unity.src = CAPTURES[ state.camera ];
	if ( moveCamera && current ) goToCamera();
	resize();
	showInfo();

}

/** Places the view exactly on a camera exported from Unity. */
function goToCamera() {

	const source = current.cameras[ state.camera ];
	// Ends a movement in progress: it would push the view away from the camera.
	controls.enableDamping = false;
	controls.update();
	controls.enableDamping = true;
	source.matrixWorld.decompose( camera.position, camera.quaternion, new THREE.Vector3() );
	camera.userData.fov = source.fov;
	controls.target.set( 0, 0, - 2.5 ).applyQuaternion( camera.quaternion ).add( camera.position );

}

function resize() {

	const { clientWidth, clientHeight } = stage;
	const fov = camera.userData.fov ?? 60;
	camera.aspect = clientWidth / clientHeight;
	if ( state.mode === 'compare' ) {

		// Same number of pixels as the Unity capture, so that neither side looks sharper.
		// On a narrow screen both are cropped the same way: "object-fit: cover" for the image, same vertical angle here.
		renderer.setPixelRatio( 1 );
		renderer.setSize( Math.round( CAPTURE_HEIGHT * camera.aspect ), CAPTURE_HEIGHT, false );
		camera.fov = fov;

	} else {

		renderer.setPixelRatio( Math.min( devicePixelRatio, 2 ) );
		renderer.setSize( clientWidth, clientHeight, false );
		// On a narrow screen, open the angle so that the room stays readable.
		camera.fov = camera.aspect >= 1.2 ? fov : 2 * THREE.MathUtils.radToDeg( Math.atan( Math.tan( THREE.MathUtils.degToRad( fov / 2 ) ) * 1.2 / camera.aspect ) );

	}

	camera.updateProjectionMatrix();
	draw(); // at once: resizing clears the canvas

}

function draw() {

	renderer.render( scene, camera );
	dirty = false;

}

// ------------------------------------------------------------ Controls

for ( const button of buttons( 'mode' ) ) button.addEventListener( 'click', () => {

	state.mode = button.dataset.mode;
	update( { moveCamera: true } );

} );
for ( const button of buttons( 'camera' ) ) button.addEventListener( 'click', () => {

	state.camera = Number( button.dataset.camera );
	update( { moveCamera: true } );

} );
for ( const button of buttons( 'file' ) ) button.addEventListener( 'click', () => {

	state.touched = true;
	stage.scrollIntoView( { block: 'center' } ); // these buttons are further down the page
	showFile( button.dataset.file );

} );
for ( const button of buttons( 'lightmaps' ) ) button.addEventListener( 'click', () => {

	state.lightmaps = button.dataset.lightmaps === 'true';
	update();

} );
$( 'retry' ).addEventListener( 'click', () => showFile( wanted ) );
unity.addEventListener( 'error', () => { $( 'info' ).textContent = 'The Unity capture could not be loaded.'; } );

// The wheel scrolls the page until the visitor clicks the scene, then moves closer or away until the pointer leaves it.
controls.enableZoom = ! mouse;
canvas.addEventListener( 'pointerdown', () => { controls.enableZoom = true; } );
canvas.addEventListener( 'pointerleave', () => { controls.enableZoom = ! mouse; } );
controls.addEventListener( 'end', () => { state.touched = true; showInfo(); } );

const KEYS = { ArrowLeft: [ 0.1, 0, 1 ], ArrowRight: [ - 0.1, 0, 1 ], ArrowUp: [ 0, 0.1, 1 ], ArrowDown: [ 0, - 0.1, 1 ], '+': [ 0, 0, 0.9 ], '=': [ 0, 0, 0.9 ], '-': [ 0, 0, 1.1 ] };
canvas.addEventListener( 'keydown', ( event ) => {

	const move = KEYS[ event.key ];
	if ( ! move || event.ctrlKey || event.metaKey || event.altKey || state.mode !== 'explore' ) return;
	event.preventDefault();
	const offset = new THREE.Spherical().setFromVector3( camera.position.clone().sub( controls.target ) );
	offset.theta += move[ 0 ];
	offset.phi += move[ 1 ];
	offset.radius *= move[ 2 ];
	camera.position.setFromSpherical( offset.makeSafe() ).add( controls.target );

} );

function setSplit( percent ) {

	split.value = percent;
	compare.style.setProperty( '--split', `${ percent }%` );

}

const followPointer = ( event ) => {

	const { left, width } = compare.getBoundingClientRect();
	setSplit( THREE.MathUtils.clamp( ( event.clientX - left ) / width * 100, 0, 100 ) );

};
compare.addEventListener( 'pointerdown', ( event ) => { compare.setPointerCapture( event.pointerId ); followPointer( event ); } );
compare.addEventListener( 'pointermove', ( event ) => { if ( compare.hasPointerCapture( event.pointerId ) ) followPointer( event ); } );
split.addEventListener( 'input', () => setSplit( split.value ) );

// ------------------------------------------------------------ Start

new ResizeObserver( resize ).observe( stage );
renderer.setAnimationLoop( () => {

	if ( ! current ) return;
	if ( state.mode === 'explore' ) {

		if ( controls.update() ) dirty = true;
		room.clampPoint( camera.position, camera.position ); // keeps the visitor inside the room

	}

	if ( dirty ) draw(); // nothing moves by itself: no need to use the battery

} );
showInfo();
showFile( 'plugin' );
