// Cinematic single-pass grade adapted from Anchor's anchor_post shader, without its
// hand-drawn outlines and posterising: a late-night fluorescent look — teal shadows, cold
// highlights, a soft S-curve, a faint chromatic fringe, a cold vignette and fine grain,
// after a soft high-threshold bloom that only catches tubes, screens, LEDs and alarm lights.
import * as THREE from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'

export type Quality = 'cinematic' | 'performance'

export const CinematicGradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uGrain: { value: 0.026 },
    uAberration: { value: 0.001 },
    uVignette: { value: 0.38 },
    uFlash: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime, uGrain, uAberration, uVignette, uFlash;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 d = vUv - 0.5;
      float r2 = dot(d, d);
      vec2 shift = d * uAberration * (1.0 + r2 * 4.0);
      vec3 c = vec3(texture2D(tDiffuse, vUv + shift).r, texture2D(tDiffuse, vUv).g,
                    texture2D(tDiffuse, vUv - shift).b);
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // Split-tone: deep teal-blue shadows, faintly green-cyan fluorescent highlights.
      vec3 shadowTint = vec3(0.84, 0.96, 1.12);
      vec3 lightTint = vec3(0.97, 1.03, 1.03);
      c *= mix(shadowTint, lightTint, smoothstep(0.06, 0.6, luma));
      // Gentle S-curve: deeper blacks, crisper falloff at the edge of each light pool.
      c = clamp(c, 0.0, 1.0);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.2);
      c = max(c, vec3(0.006, 0.009, 0.014));
      c += vec3(0.55, 0.65, 0.85) * uFlash * 0.18;
      float vig = smoothstep(0.92, 0.25, sqrt(r2) * (1.0 + uVignette));
      c *= mix(vec3(0.52, 0.6, 0.68), vec3(1.0), vig);
      c += (hash(vUv * 917.0 + uTime) - 0.5) * uGrain;
      gl_FragColor = vec4(c, 1.0);
    }
  `,
}

export interface PostPipeline {
  render(time: number, flash: number): void
  setSize(width: number, height: number): void
  dispose(): void
}

export function createPostPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  quality: Quality,
  reducedMotion: boolean,
): PostPipeline {
  if (quality === 'performance') {
    return {
      render: () => renderer.render(scene, camera),
      setSize: () => undefined,
      dispose: () => undefined,
    }
  }
  const size = renderer.getSize(new THREE.Vector2())
  size.set(Math.max(1, size.x), Math.max(1, size.y))
  const composer = new EffectComposer(renderer)
  const renderPass = new RenderPass(scene, camera)
  composer.addPass(renderPass)
  // High threshold so only true emissive screens, LEDs and alarm lamps bloom cleanly.
  const bloom = new UnrealBloomPass(size, 0.28, 0.42, 1.15)
  composer.addPass(bloom)
  const output = new OutputPass()
  composer.addPass(output)
  const grade = new ShaderPass(CinematicGradeShader)
  composer.addPass(grade)
  return {
    render(time, flash) {
      // Reduced motion keeps a still grain instead of a crawling one.
      grade.uniforms.uTime.value = reducedMotion ? 0 : time % 100
      grade.uniforms.uFlash.value = flash
      composer.render()
    },
    setSize: (w, h) => composer.setSize(Math.max(1, w), Math.max(1, h)),
    dispose() {
      bloom.dispose()
      output.dispose()
      grade.dispose()
      renderPass.dispose()
      composer.dispose()
    },
  }
}
