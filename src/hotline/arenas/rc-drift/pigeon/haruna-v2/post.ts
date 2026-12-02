import * as THREE from 'three';
import {
  BloomEffect, BrightnessContrastEffect, Effect, EffectComposer, EffectPass, GodRaysEffect,
  HueSaturationEffect, KernelSize, RenderPass, SMAAEffect, ToneMappingEffect, ToneMappingMode,
} from 'postprocessing';
import type { HarunaV2Lighting } from './lighting';
import type { GroundAt } from '../pigeon-world/suspension';
import { VolumetricLightEffect } from './volumetric';
import { NIGHT_CONFIG } from '../../../nyc-street/game/lighting';

class MicroSharpenEffect extends Effect {
  constructor(amount = 0.28) {
    super(
      'MicroSharpenEffect',
      /* glsl */ `
        uniform float uAmount;
        void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
          vec2 px = texelSize;
          vec3 cN = texture2D(inputBuffer, uv + vec2(0.0, px.y)).rgb;
          vec3 cS = texture2D(inputBuffer, uv - vec2(0.0, px.y)).rgb;
          vec3 cE = texture2D(inputBuffer, uv + vec2(px.x, 0.0)).rgb;
          vec3 cW = texture2D(inputBuffer, uv - vec2(px.x, 0.0)).rgb;
          vec3 blur = (cN + cS + cE + cW) * 0.25;
          vec3 diff = inputColor.rgb - blur;
          float contrast = max(max(abs(diff.r), abs(diff.g)), abs(diff.b));
          float weight = uAmount * smoothstep(0.004, 0.06, contrast) * (1.0 - smoothstep(0.28, 0.65, contrast));
          outputColor = vec4(max(vec3(0.0), inputColor.rgb + diff * weight), inputColor.a);
        }
      `,
      { uniforms: new Map([['uAmount', new THREE.Uniform(amount)]]) },
    );
  }
}

/**
 * Collision post effect: a neutral dark vignette at the screen edges. It only multiplies brightness, so it never shifts
 * colour (no chromatic split, no tint). uDark is the strength, 0..1. At 0 it is an exact pass-through, so Day, Night and
 * the other arena look unchanged.
 */
class ImpactFxEffect extends Effect {
  constructor() {
    super(
      'ImpactFxEffect',
      /* glsl */ `
        uniform float uDark;
        void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
          vec3 col = inputColor.rgb;
          if (uDark > 0.001) {
            vec2 c = uv - 0.5;
            float r = length(c * vec2(1.25, 1.0));
            float edge = smoothstep(0.30, 0.74, r) * uDark;
            col *= 1.0 - edge;
          }
          outputColor = vec4(col, inputColor.a);
        }
      `,
      { uniforms: new Map([['uDark', new THREE.Uniform(0)]]) },
    );
  }

  setAmounts(dark: number) {
    this.uniforms.get('uDark')!.value = dark;
  }
}

/**
 * Speed motion blur: radial streaks that grow with distance from the vanishing point (slightly above centre,
 * where the road converges), so the left and right edges smear while the car (bottom-centre) stays readable.
 *
 * The kernel is symmetric (samples on both sides of the pixel, cosine weighted) and the effect is applied in two
 * stacked passes; the convolution of the two small kernels reads as one wide smooth streak with no banding.
 * uAmount is driven (already time-smoothed) from the game speed: 0 at low speed, 1 near top speed. At 0 it is
 * a pass-through.
 */
class SpeedBlurEffect extends Effect {
  constructor() {
    super(
      'SpeedBlurEffect',
      /* glsl */ `
        uniform float uAmount;
        uniform vec2 uCenter;
        uniform float uGlassMask;
        uniform float uDead;
        void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
          if (uAmount < 0.002) {
            outputColor = inputColor;
            return;
          }
          vec2 c = uv - uCenter;
          float dist = length(c * vec2(1.12, 1.0));
          vec2 dir = c / max(length(c), 1e-5);
          // Radial weight around the vanishing point: the middle of the view stays clean, only the
          // surroundings smear. uDead is 0.20 in chase/hood (protects the car) and 0.12 in the cockpit.
          float radial = smoothstep(uDead, 0.55, dist);
          // Cockpit only: the cabin fills the bottom of the frame, so the blur is additionally gated by
          // the glass zone (above the dashboard line) and the interior never smears.
          float glass = 1.0 - smoothstep(0.46, 0.56, 1.0 - uv.y);
          float w = mix(radial, radial * glass, uGlassMask) * uAmount;
          float maxOff = 0.05 * w;
          vec3 col = inputColor.rgb;
          float total = 1.0;
          for (int i = 1; i <= 4; i++) {
            float k = float(i) * 0.25;
            float weight = 0.6 + 0.4 * cos(k * 1.5707963);
            col += weight * texture2D(inputBuffer, uv + dir * maxOff * k).rgb;
            col += weight * texture2D(inputBuffer, uv - dir * maxOff * k).rgb;
            total += 2.0 * weight;
          }
          outputColor = vec4(col / total, inputColor.a);
        }
      `,
      {
        uniforms: new Map([
          ['uAmount', new THREE.Uniform(0)],
          ['uCenter', new THREE.Uniform(new THREE.Vector2(0.5, 0.46))],
          ['uGlassMask', new THREE.Uniform(0)],
          ['uDead', new THREE.Uniform(0.2)],
        ] as [string, THREE.Uniform<number | THREE.Vector2>][]),
      },
    );
  }

  setAmount(v: number) {
    this.uniforms.get('uAmount')!.value = v;
  }

  /** 0 = chase/hood (car-safe radial), 1 = cockpit (glass-zone radial: outside blurs, interior stays sharp). */
  setGlassMask(v: number) {
    this.uniforms.get('uGlassMask')!.value = v;
    (this.uniforms.get('uCenter')!.value as THREE.Vector2).set(0.5, v > 0.5 ? 0.58 : 0.46);
    this.uniforms.get('uDead')!.value = v > 0.5 ? 0.12 : 0.2;
  }
}

export function createHarunaV2Post(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  lighting: HarunaV2Lighting,
  groundAt: GroundAt,
  lowPower: boolean,
  hdCrisp = false,
  initialQuality: 'ultra' | 'high' | 'balanced' = 'high',
) {
  const hdr = renderer.extensions.has('EXT_color_buffer_float');
  const initialAutoClear = renderer.autoClear;
  // MSAA is the most expensive full-screen multiplier. HIGH keeps 2 samples,
  // BALANCED relies on SMAA so it can run on integrated GPUs at 60 fps.
  const msaa = hdr && !lowPower && initialQuality !== 'balanced'
    ? Math.min(initialQuality === 'ultra' ? 4 : 2, renderer.capabilities.maxSamples)
    : 0;
  const composer = new EffectComposer(renderer, {
    frameBufferType: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
    multisampling: msaa,
  });
  renderer.autoClear = initialAutoClear;

  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);

  // Speed blur runs on the HDR frame, before tonemapping. Two stacked passes convolve into one wide, smooth kernel.
  const speedBlurA = new SpeedBlurEffect();
  const speedBlurB = new SpeedBlurEffect();
  composer.addPass(new EffectPass(camera, speedBlurA));
  composer.addPass(new EffectPass(camera, speedBlurB));

  const vol = new VolumetricLightEffect();
  const volPass = new EffectPass(camera, vol);
  let activePersp = camera as THREE.PerspectiveCamera;
  let activeElapsed = 0;
  const origVolRender = volPass.render.bind(volPass);
  volPass.render = (r, inputBuffer, outputBuffer, deltaTime, stencilTest) => {
    vol.sync(activePersp, lighting.dir, lighting.sunDirection, activeElapsed);
    origVolRender(r, inputBuffer, outputBuffer, deltaTime, stencilTest);
  };
  composer.addPass(volPass);

  const godRays = new GodRaysEffect(camera, lighting.sunMesh, {
    height: hdCrisp ? 600 : 480,
    kernelSize: KernelSize.SMALL,
    density: 0.97,
    decay: 0.93,
    weight: 0.42,
    exposure: 0.62,
    samples: 72,
    clampMax: 1,
    blur: true,
  });
  const godPass = new EffectPass(camera, godRays);
  composer.addPass(godPass);

  const bloom = new BloomEffect({
    intensity: hdCrisp ? 0.16 : 0.62,
    luminanceThreshold: hdCrisp ? 1.05 : 0.84,
    luminanceSmoothing: 0.22,
    mipmapBlur: true,
    radius: hdCrisp ? 0.36 : 0.68,
  });
  composer.addPass(new EffectPass(camera, bloom));

  const tone = new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC });
  const hue = new HueSaturationEffect({ saturation: hdCrisp ? 0.08 : 0.22, hue: 0 });
  const bc = new BrightnessContrastEffect({ brightness: hdCrisp ? 0.0 : 0.01, contrast: hdCrisp ? 0.07 : 0.11 });
  const sharpen = hdCrisp ? new MicroSharpenEffect(0.24) : null;
  // Collision edge darkening is the first step of this pass. At zero it passes the colour through unchanged.
  const impactFx = new ImpactFxEffect();
  composer.addPass(new EffectPass(camera, impactFx, tone, hue, bc, ...(sharpen ? [sharpen] : [])));

  if (!msaa) {
    composer.addPass(new EffectPass(camera, new SMAAEffect()));
  }

  let mainScene = scene;
  let mainCamera = camera;
  const size = new THREE.Vector2();
  const cssSize = new THREE.Vector2();
  const lastSize = new THREE.Vector2();

  // Live effect budget. Geometry/textures are untouched: the HD PBR maps,
  // skyline and car paint stay identical. Only the most pixel-hungry passes
  // are switched off when a weaker GPU needs headroom.
  let quality = initialQuality;
  let nightMix = 0;
  function setQuality(next: 'ultra' | 'high' | 'balanced') {
    quality = next;
    volPass.enabled = next === 'ultra';
    godPass.enabled = next === 'ultra';
    const dayBloom = next === 'ultra' ? (hdCrisp ? 0.18 : 0.56) : next === 'high' ? (hdCrisp ? 0.16 : 0.3) : (hdCrisp ? 0.12 : 0.18);
    bloom.intensity = THREE.MathUtils.lerp(dayBloom, next === 'balanced' ? 0.34 : NIGHT_CONFIG.bloom.strength, nightMix);
    const sharpenAmount = sharpen?.uniforms.get('uAmount');
    if (sharpenAmount) sharpenAmount.value = next === 'balanced' ? 0.18 : next === 'high' ? 0.24 : 0.28;
  }
  setQuality(initialQuality);

  return {
    setQuality,
    /** Collision feel: neutral edge darkening (0..1). Zero is a pass-through. */
    setImpactFx(dark: number) {
      impactFx.setAmounts(dark);
    },
    /** Speed motion blur amount (0..1, driven from the game speed). `glassMask` switches the
     *  interior-safe vertical mask used by the cockpit camera (1) vs the radial car-safe mask (0). */
    setSpeedBlur(v: number, glassMask: number) {
      speedBlurA.setAmount(v);
      speedBlurB.setAmount(v);
      speedBlurA.setGlassMask(glassMask);
      speedBlurB.setGlassMask(glassMask);
    },
    setNightMix(mix: number) {
      nightMix = mix;
      const dayBloom = quality === 'ultra' ? (hdCrisp ? 0.18 : 0.56) : quality === 'high' ? (hdCrisp ? 0.16 : 0.3) : (hdCrisp ? 0.12 : 0.18);
      bloom.intensity = THREE.MathUtils.lerp(dayBloom, quality === 'balanced' ? 0.34 : NIGHT_CONFIG.bloom.strength, mix);
      bloom.luminanceMaterial.threshold = THREE.MathUtils.lerp(hdCrisp ? 1.05 : 0.84, NIGHT_CONFIG.bloom.threshold, mix);
    },
    get quality() { return quality; },
    render(nextScene: THREE.Scene, nextCamera: THREE.Camera, dt: number, elapsedTime: number) {
      if (mainScene !== nextScene) composer.setMainScene((mainScene = nextScene));
      if (mainCamera !== nextCamera) composer.setMainCamera((mainCamera = nextCamera));

      renderer.getDrawingBufferSize(size);
      if (!size.equals(lastSize)) {
        renderer.getSize(cssSize);
        composer.setSize(cssSize.x, cssSize.y, false);
        lastSize.copy(size);
      }

      const persp = nextCamera as THREE.PerspectiveCamera;
      activePersp = persp;
      activeElapsed = elapsedTime;
      vol.sync(persp, lighting.dir, lighting.sunDirection, elapsedTime);
      vol.uniforms.get('uIntensity')!.value = lighting.godRaysStrength;
      vol.uniforms.get('uDensity')!.value = lighting.volDensity;
      (vol.uniforms.get('uSunColor')!.value as THREE.Color).copy(lighting.sunColor).multiplyScalar(0.95);
      vol.uniforms.get('uExposure')!.value = lighting.exposure;
      (vol.uniforms.get('uAmbient')!.value as THREE.Color).copy(lighting.fog.color);
      const ground = groundAt(nextCamera.position.x, nextCamera.position.z);
      vol.uniforms.get('uGroundY')!.value = Number.isFinite(ground.y) && ground.y > -150 ? ground.y : nextCamera.position.y - 2;
      vol.uniforms.get('uMaxDist')!.value = 110;

      godRays.godRaysMaterial.uniforms.weight.value = 0.42 * lighting.godRaysStrength;

      const toneMapping = renderer.toneMapping;
      const autoClear = renderer.autoClear;
      const previousTarget = renderer.getRenderTarget();
      renderer.toneMapping = THREE.NoToneMapping;
      renderer.autoClear = true;
      try {
        composer.render(dt);
      } finally {
        renderer.toneMapping = toneMapping;
        renderer.autoClear = autoClear;
        renderer.setRenderTarget(previousTarget);
      }
    },
    dispose() {
      composer.dispose();
    },
  };
}
