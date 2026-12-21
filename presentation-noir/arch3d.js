import * as THREE from '../frontend/node_modules/three/build/three.module.js';

/**
 * Three.js WebGL 4-Layer Architecture Visualizer
 * - Sleeps when offscreen (0% CPU/GPU during video & other slides)
 * - Auto-falls back to an interactive Canvas 2D isometric diagram if WebGL is unavailable
 */
export function createArch3D(hostEl) {
  let width = hostEl.clientWidth || 680;
  let height = hostEl.clientHeight || 420;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch {
    return createFallback2D(hostEl);
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(width, height);
  renderer.setClearColor(0x000000, 0);
  hostEl.innerHTML = '';
  hostEl.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, width / height, 0.1, 100);
  camera.position.set(5.4, 4.0, 7.6);
  camera.lookAt(0, 0.1, 0);

  scene.add(new THREE.AmbientLight(0xe6dac0, 0.78));
  const keyLight = new THREE.DirectionalLight(0xf6d598, 1.45);
  keyLight.position.set(6, 9, 6);
  scene.add(keyLight);
  const rimLight = new THREE.PointLight(0x8aa8ba, 1.6, 22);
  rimLight.position.set(-5, 3, -4);
  scene.add(rimLight);
  const coreLight = new THREE.PointLight(0xe8b86d, 2.8, 11);
  coreLight.position.set(0, -1.5, 0);
  scene.add(coreLight);

  const root = new THREE.Group();
  scene.add(root);

  const floorGrid = new THREE.GridHelper(11, 14, 0x3b352a, 0x1a1e24);
  floorGrid.position.y = -2.45;
  root.add(floorGrid);

  function makeLayerTexture(title, subtitle, accentHex) {
    const c = document.createElement('canvas');
    c.width = 768;
    c.height = 460;
    const ctx = c.getContext('2d');

    ctx.fillStyle = 'rgba(13, 17, 23, 0.9)';
    ctx.fillRect(0, 0, c.width, c.height);

    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 10;
    ctx.strokeRect(12, 12, c.width - 24, c.height - 24);

    ctx.fillStyle = accentHex;
    ctx.fillRect(42, 64, 14, 130);

    ctx.fillStyle = '#f6ead4';
    ctx.font = 'bold 66px "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
    ctx.fillText(title, 82, 132);

    ctx.fillStyle = accentHex;
    ctx.font = '500 36px "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
    ctx.fillText(subtitle, 82, 194);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  const layerConfigs = [
    { name: '对外接口层', sub: '承接网页请求与错误提示', color: 0x8ea9bd, hex: '#9bb5c7', compactY: 0.72, explodedY: 2.02, size: [3.85, 0.14, 2.35] },
    { name: '业务流程层', sub: '统筹查案、审讯与 AI 调度', color: 0xb6a991, hex: '#cfc1a7', compactY: 0.24, explodedY: 0.84, size: [3.7, 0.14, 2.25] },
    { name: '数据与模型层', sub: '读写存档 · 统一对外连模型', color: 0x9c8b78, hex: '#c4b199', compactY: -0.24, explodedY: -0.34, size: [3.55, 0.14, 2.15] },
    { name: '核心规则层', sub: '纯逻辑裁决 · 零外部依赖', color: 0xe8b86d, hex: '#e8b86d', compactY: -0.78, explodedY: -1.68, size: [3.2, 0.22, 1.98] },
  ];

  const layers = layerConfigs.map((cfg) => {
    const group = new THREE.Group();
    const geom = new THREE.BoxGeometry(...cfg.size);
    const tex = makeLayerTexture(cfg.name, cfg.sub, cfg.hex);
    const sideMat = new THREE.MeshStandardMaterial({ color: cfg.color, transparent: true, opacity: 0.28, metalness: 0.35, roughness: 0.28 });
    const topMat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity: 0.94, roughness: 0.38, metalness: 0.15 });
    const mesh = new THREE.Mesh(geom, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
    group.add(mesh);

    const edges = new THREE.EdgesGeometry(geom);
    group.add(new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: cfg.color, transparent: true, opacity: 0.9 })));

    group.position.y = cfg.compactY;
    root.add(group);
    return { group, cfg, targetY: cfg.compactY };
  });

  const crystalGroup = new THREE.Group();
  const crystalMesh = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.45, 0),
    new THREE.MeshStandardMaterial({ color: 0xe8b86d, emissive: 0xd98a2b, emissiveIntensity: 0.9, metalness: 0.4, roughness: 0.16, transparent: true, opacity: 0.92 })
  );
  const crystalWire = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.OctahedronGeometry(0.58, 0)),
    new THREE.LineBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.85 })
  );
  crystalGroup.add(crystalMesh, crystalWire);
  crystalGroup.position.set(0, -1.05, 0);
  root.add(crystalGroup);

  const pillarMat = new THREE.MeshBasicMaterial({ color: 0xe8b86d, transparent: true, opacity: 0.26 });
  const pillars = [[-1.38, -0.74], [1.38, -0.74], [-1.38, 0.74], [1.38, 0.74]].map(([px, pz]) => {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 3.55, 8), pillarMat);
    p.position.set(px, 0.2, pz);
    p.scale.y = 0.01;
    root.add(p);
    return p;
  });

  const shieldCanvas = document.createElement('canvas');
  shieldCanvas.width = 512;
  shieldCanvas.height = 512;
  const sctx = shieldCanvas.getContext('2d');
  sctx.strokeStyle = '#e8b86d';
  sctx.lineWidth = 3;
  const r = 28;
  const dx = r * 1.5;
  const dy = r * Math.sqrt(3);
  for (let row = -1; row < 12; row++) {
    for (let col = -1; col < 14; col++) {
      const cx = col * dx;
      const cy = row * dy + (col % 2 ? dy / 2 : 0);
      sctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const ang = (Math.PI / 3) * i;
        const x = cx + r * Math.cos(ang);
        const y = cy + r * Math.sin(ang);
        if (i === 0) sctx.moveTo(x, y);
        else sctx.lineTo(x, y);
      }
      sctx.closePath();
      sctx.stroke();
    }
  }
  const shieldMat = new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(shieldCanvas),
    color: 0xe8b86d,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const shieldPlane = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 2.9), shieldMat);
  shieldPlane.rotation.x = -Math.PI / 2;
  shieldPlane.position.y = -1.0;
  root.add(shieldPlane);

  const rayMat = new THREE.MeshBasicMaterial({ color: 0xe12d39, transparent: true, opacity: 0 });
  const illegalRay = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.0, 10), rayMat);
  illegalRay.position.set(0.65, -1.35, 0.25);
  root.add(illegalRay);

  const SPARK_COUNT = 64;
  const sparkPositions = new Float32Array(SPARK_COUNT * 3);
  const sparkVelocities = [];
  for (let i = 0; i < SPARK_COUNT; i++) {
    sparkPositions[i * 3 + 1] = -99;
    sparkVelocities.push(new THREE.Vector3());
  }
  const sparkGeom = new THREE.BufferGeometry();
  sparkGeom.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  const sparkMat = new THREE.PointsMaterial({ color: 0xf6c46c, size: 0.14, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  root.add(new THREE.Points(sparkGeom, sparkMat));

  let isDragging = false;
  let lastX = 0;
  let lastY = 0;
  let targetRotY = -0.35;
  let targetRotX = 0.08;
  let exploded = false;
  let shieldFlash = 0;
  let sparkLife = 0;
  let rayAnim = 0;
  let active = true;
  let fallbackApi = null;

  renderer.domElement.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    if (!fallbackApi) {
      fallbackApi = createFallback2D(hostEl);
      fallbackApi.setExploded(exploded);
    }
  });

  hostEl.addEventListener('pointerdown', (e) => {
    if (fallbackApi) return;
    isDragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    hostEl.setPointerCapture?.(e.pointerId);
  });
  hostEl.addEventListener('pointermove', (e) => {
    if (!isDragging || fallbackApi) return;
    targetRotY += (e.clientX - lastX) * 0.008;
    targetRotX = Math.max(-0.45, Math.min(0.55, targetRotX + (e.clientY - lastY) * 0.006));
    lastX = e.clientX;
    lastY = e.clientY;
  });
  const endDrag = () => { isDragging = false; };
  hostEl.addEventListener('pointerup', endDrag);
  hostEl.addEventListener('pointercancel', endDrag);

  function setExploded(flag) {
    exploded = Boolean(flag);
    if (fallbackApi) { fallbackApi.setExploded(exploded); return; }
    layers.forEach((l) => { l.targetY = exploded ? l.cfg.explodedY : l.cfg.compactY; });
    renderer.render(scene, camera);
  }

  function fireAstViolation() {
    setExploded(true);
    if (fallbackApi) { fallbackApi.fireAstViolation(); return; }
    shieldFlash = 1.0;
    rayAnim = 1.0;
    sparkLife = 1.0;
    for (let i = 0; i < SPARK_COUNT; i++) {
      sparkPositions[i * 3] = 0.65;
      sparkPositions[i * 3 + 1] = -1.0;
      sparkPositions[i * 3 + 2] = 0.25;
      const theta = Math.random() * Math.PI * 2;
      const spd = 0.05 + Math.random() * 0.14;
      sparkVelocities[i].set(Math.cos(theta) * spd, (Math.random() - 0.15) * 0.12, Math.sin(theta) * spd);
    }
    sparkGeom.attributes.position.needsUpdate = true;
  }

  function setActive(flag) {
    active = Boolean(flag);
    if (fallbackApi) fallbackApi.setActive?.(active);
    if (active && !fallbackApi) {
      clock.getDelta();
      renderer.render(scene, camera);
    }
  }

  function resize() {
    if (fallbackApi) return;
    width = hostEl.clientWidth || 680;
    height = hostEl.clientHeight || 420;
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    renderer.render(scene, camera);
  }

  if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(resize).observe(hostEl);
  }

  const clock = new THREE.Clock();
  // Render one crisp initial frame for panorama previews
  renderer.render(scene, camera);

  function animate() {
    requestAnimationFrame(animate);
    if (!active || fallbackApi) return;

    const dt = Math.min(clock.getDelta(), 0.05);
    const t = clock.elapsedTime;

    if (!isDragging) targetRotY += dt * 0.12;
    root.rotation.y += (targetRotY - root.rotation.y) * 0.08;
    root.rotation.x += (targetRotX - root.rotation.x) * 0.08;

    layers.forEach((l, idx) => {
      const floatY = exploded ? Math.sin(t * 1.4 + idx * 0.9) * 0.035 : 0;
      l.group.position.y += (l.targetY + floatY - l.group.position.y) * 0.1;
    });

    const targetPillarScale = exploded ? 1 : 0.01;
    pillars.forEach((p) => { p.scale.y += (targetPillarScale - p.scale.y) * 0.1; });

    const domY = layers[3].group.position.y;
    crystalGroup.position.y = domY + 0.62 + Math.sin(t * 2.2) * 0.07;
    crystalMesh.rotation.y = t * 1.0;
    crystalWire.rotation.y = -t * 0.65;
    coreLight.position.y = crystalGroup.position.y;

    shieldPlane.position.y = (layers[2].group.position.y + layers[3].group.position.y) * 0.5;
    if (shieldFlash > 0) {
      shieldFlash = Math.max(0, shieldFlash - dt * 1.25);
      shieldMat.opacity = 0.16 + shieldFlash * 0.84;
      shieldMat.color.setHex(shieldFlash > 0.55 ? 0xef4444 : 0xe8b86d);
    } else {
      shieldMat.opacity = exploded ? 0.2 + Math.sin(t * 2.5) * 0.04 : 0.05;
      shieldMat.color.setHex(0xe8b86d);
    }

    if (rayAnim > 0) {
      rayAnim = Math.max(0, rayAnim - dt * 1.6);
      rayMat.opacity = rayAnim;
      illegalRay.position.y = domY + 0.35;
      illegalRay.rotation.z = (1 - rayAnim) * 0.55;
    } else {
      rayMat.opacity = 0;
    }

    if (sparkLife > 0) {
      sparkLife = Math.max(0, sparkLife - dt * 1.1);
      sparkMat.opacity = sparkLife;
      for (let i = 0; i < SPARK_COUNT; i++) {
        sparkPositions[i * 3] += sparkVelocities[i].x;
        sparkPositions[i * 3 + 1] += sparkVelocities[i].y;
        sparkPositions[i * 3 + 2] += sparkVelocities[i].z;
        sparkVelocities[i].y -= 0.004;
      }
      sparkGeom.attributes.position.needsUpdate = true;
    }

    renderer.render(scene, camera);
  }
  animate();

  return {
    setExploded,
    toggleExploded: () => setExploded(!exploded),
    fireAstViolation,
    setActive,
    isExploded: () => exploded,
  };
}

/**
 * Interactive Canvas 2D Isometric Fallback for PCs without WebGL support
 */
function createFallback2D(hostEl) {
  const c = document.createElement('canvas');
  c.style.width = '100%';
  c.style.height = '100%';
  c.style.display = 'block';
  hostEl.innerHTML = '';
  hostEl.appendChild(c);
  const ctx = c.getContext('2d');

  const items = [
    { name: '对外接口层', sub: '承接网页请求与错误提示', color: '#9bb5c7' },
    { name: '业务流程层', sub: '统筹查案、审讯与 AI 调度', color: '#cfc1a7' },
    { name: '数据与模型层', sub: '读写存档 · 统一对外连模型', color: '#c4b199' },
    { name: '核心规则层', sub: '纯逻辑裁决 · 零外部依赖', color: '#e8b86d' },
  ];

  let exploded = false;
  let spread = 0;
  let flash = 0;
  let sparks = [];
  let active = true;

  function draw() {
    requestAnimationFrame(draw);
    if (!active) return;
    const w = (c.width = hostEl.clientWidth || 680);
    const h = (c.height = hostEl.clientHeight || 420);
    spread += ((exploded ? 1 : 0) - spread) * 0.12;
    flash = Math.max(0, flash - 0.03);

    ctx.clearRect(0, 0, w, h);
    const cx = w / 2;
    const baseY = h * 0.52;
    const gap = 30 + spread * 46;

    items.forEach((it, idx) => {
      const y = baseY + (idx - 1.5) * gap;
      const rw = 200 - idx * 8;
      const rh = 44;

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(cx, y - rh);
      ctx.lineTo(cx + rw, y);
      ctx.lineTo(cx, y + rh);
      ctx.lineTo(cx - rw, y);
      ctx.closePath();
      ctx.fillStyle = 'rgba(14, 19, 25, 0.9)';
      ctx.fill();
      ctx.lineWidth = idx === 3 ? 3 : 2;
      ctx.strokeStyle = it.color;
      ctx.stroke();

      ctx.fillStyle = '#f6ead4';
      ctx.font = 'bold 17px "Microsoft YaHei", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(it.name, cx, y + 6);
      ctx.restore();
    });

    if (flash > 0) {
      const sy = baseY + gap * 1.0;
      ctx.strokeStyle = `rgba(239, 68, 68, ${flash})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(cx - 180, sy);
      ctx.lineTo(cx + 180, sy);
      ctx.stroke();
    }

    sparks = sparks.filter((p) => {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.15;
      p.life -= 0.03;
      if (p.life <= 0) return false;
      ctx.fillStyle = `rgba(246, 196, 108, ${p.life})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx.fill();
      return true;
    });
  }
  draw();

  return {
    setExploded: (f) => { exploded = Boolean(f); },
    toggleExploded: () => { exploded = !exploded; },
    setActive: (f) => { active = Boolean(f); },
    fireAstViolation: () => {
      exploded = true;
      flash = 1;
      const cx = (hostEl.clientWidth || 680) / 2;
      const cy = (hostEl.clientHeight || 420) * 0.66;
      for (let i = 0; i < 36; i++) {
        const a = Math.random() * Math.PI * 2;
        const s = 2 + Math.random() * 5;
        sparks.push({ x: cx, y: cy, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1 });
      }
    },
    isExploded: () => exploded,
  };
}
