// Renderer + post chain: RenderPass -> UnrealBloom (high only) -> grain/vignette -> OutputPass.
import {
  WebGLRenderer, ACESFilmicToneMapping, SRGBColorSpace, PCFShadowMap, PMREMGenerator,
  Vector2, HalfFloatType, WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export function qualitySettings(quality) {
  const high = quality === 'high';
  return {
    quality,
    high,
    maxPixelRatio: high ? 2 : 1.5,
    shadowMapSize: high ? 2048 : 1024,
    bloom: high,
    antialias: high,
  };
}

// Film look: time-animated grain (static when reducedMotion) and a soft vignette, applied in linear
// light before OutputPass tone-maps. Grain scales with luminance so deep shadows are not lifted.
const FilmShader = {
  name: 'DeskFilm',
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    grain: { value: 0.05 },
    vignette: { value: 0.55 },
    resolution: { value: new Vector2(1, 1) },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform float grain;
    uniform float vignette;
    uniform vec2 resolution;
    varying vec2 vUv;
    float hash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 px = floor(vUv * resolution / 1.5);
      float n = hash(px + fract(time * 0.37) * 713.0) + hash(px.yx * 1.7 + fract(time * 0.61) * 291.0) - 1.0;
      float lum = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      c.rgb += n * grain * (0.05 + sqrt(max(lum, 0.0)) * 0.9);
      vec2 d = (vUv - 0.5) * vec2(1.0, 0.85);
      float v = smoothstep(0.78, 0.15, length(d));
      c.rgb *= mix(1.0 - vignette, 1.0, v);
      gl_FragColor = c;
    }`,
};

export function createRenderer({ container, q, reducedMotion }) {
  const renderer = new WebGLRenderer({ antialias: false, /* the composer's 4x MSAA target does the AA; canvas MSAA is redundant */ powerPreference: 'high-performance' });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false; // shadows are re-rendered on demand: renderer.shadowMap.needsUpdate (see index.js)
  renderer.shadowMap.type = PCFShadowMap; // r187 removed PCFSoftShadowMap; PCF is soft, softness via light.shadow.radius
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%';
  renderer.domElement.className = 'desk-canvas';
  container.appendChild(renderer.domElement);

  // Night image-based light: the room is generated, PMREM-filtered, then the helper scene is freed.
  let envRT = null;
  function makeEnv() {
    envRT?.dispose();
    const pmrem = new PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    envRT = pmrem.fromScene(room, 0.04);
    room.dispose();
    pmrem.dispose();
    return envRT.texture;
  }
  const env = makeEnv();

  let composer = null, bloom = null, film = null;
  const state = { width: 1, height: 1, pixelRatio: 1 };

  function build(scene, camera) {
    const rt = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples: q.high ? 4 : 0 });
    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    if (q.bloom) {
      bloom = new UnrealBloomPass(new Vector2(1, 1), 0.32, 0.55, 0.92);
      composer.addPass(bloom);
    }
    film = new ShaderPass(FilmShader);
    film.uniforms.grain.value = reducedMotion ? 0.045 : 0.06;
    composer.addPass(film);
    composer.addPass(new OutputPass());
    resize();
  }

  function resize() {
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    const pr = Math.min(window.devicePixelRatio || 1, q.maxPixelRatio);
    state.width = w; state.height = h; state.pixelRatio = pr;
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    if (composer) {
      composer.setPixelRatio(pr);
      composer.setSize(w, h);
      film.uniforms.resolution.value.set(w * pr, h * pr);
    }
    return state;
  }

  return {
    renderer,
    env,
    makeEnv, // call again after a context restore: the PMREM target contents are lost
    state,
    build,
    resize,
    get composer() { return composer; },
    render(time) {
      film.uniforms.time.value = reducedMotion ? 0 : time;
      composer.render();
    },
    dispose() {
      if (composer) { for (const p of composer.passes) p.dispose?.(); composer.dispose(); }
      envRT?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
