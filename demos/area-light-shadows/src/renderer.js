import * as THREE from 'three';

// WebGPURenderer, or its WebGL 2 fallback when ?backend=webgl or WebGPU is unavailable.
export async function createRenderer(canvas, width, height) {
  const params = new URLSearchParams(location.search);
  const forceWebGL = params.get('backend') === 'webgl';
  const renderer = new THREE.WebGPURenderer({
    canvas, antialias: false, forceWebGL, powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  await renderer.init();
  const backend = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
  let adapter = '';
  try {
    if (renderer.backend.isWebGPUBackend) {
      const info = renderer.backend.device?.adapterInfo;
      if (info) adapter = [info.vendor, info.architecture, info.description].filter(Boolean).join(' / ');
    } else {
      const gl = renderer.backend.gl;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      adapter = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    }
  } catch { /* adapter info is optional */ }
  return { renderer, backend, adapter, revision: THREE.REVISION };
}
