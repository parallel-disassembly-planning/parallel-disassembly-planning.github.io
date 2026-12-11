import * as THREE from "./assets/vendor/three.module.min.js";

// A small procedural photo studio: broad panels give metal readable highlights
// without an HDR download or any geometry in the assembly's viewing space.
export function createStudioLighting(renderer, scene) {
  let environment;
  function rebuildEnvironment() {
    const studio = new THREE.Scene();
    studio.background = new THREE.Color().setRGB(.16, .18, .23);
    const geometry = new THREE.PlaneGeometry(1, 1);
    const panels = [
      {position: [-5, -5, 7], size: [7, 5], brightness: 5},
      {position: [6, 1, 5], size: [3, 8], brightness: 3},
      {position: [1, 6, 1], size: [5, 5], brightness: 2},
      {position: [-2, 0, -6], size: [8, 6], brightness: .45},
    ];
    for (const panel of panels) {
      const material = new THREE.MeshBasicMaterial({
        color: new THREE.Color().setRGB(panel.brightness, panel.brightness, panel.brightness),
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(...panel.position);
      mesh.scale.set(...panel.size, 1);
      mesh.lookAt(0, 0, 0);
      studio.add(mesh);
    }
    const generator = new THREE.PMREMGenerator(renderer);
    const next = generator.fromScene(studio, .06);
    scene.environment = next.texture;
    environment?.dispose();
    environment = next;
    generator.dispose();
    geometry.dispose();
    for (const panel of studio.children) panel.material.dispose();
  }
  rebuildEnvironment();
  scene.environmentIntensity = .85;

  const ambient = new THREE.HemisphereLight(0xeef4ff, 0x626b82, .35);
  ambient.position.set(0, 0, 1);
  scene.add(ambient);
  const key = new THREE.DirectionalLight(0xfff7eb, 3.1);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -.00008;
  key.shadow.intensity = .8;
  scene.add(key, key.target);
  const fill = new THREE.DirectionalLight(0xe8efff, .7);
  fill.position.set(7, 2, 4);
  scene.add(fill);
  const rim = new THREE.DirectionalLight(0xffffff, 1.4);
  rim.position.set(1, 7, 5);
  scene.add(rim);
  const direction = new THREE.Vector3(-3, -4, 7).normalize();

  // Geometry stays still during orbiting, so reuse its shadow map. Only a new
  // pose (or changed layout) needs another shadow pass through all the parts.
  function updateShadows(bounds) {
    const radius = Math.max(.01, Math.hypot(...bounds[0].map((v, axis) => bounds[1][axis] - v)) / 2);
    key.position.copy(direction).multiplyScalar(radius * 3);
    const camera = key.shadow.camera;
    camera.left = camera.bottom = -radius * 1.08;
    camera.right = camera.top = radius * 1.08;
    camera.near = radius;
    camera.far = radius * 5;
    camera.updateProjectionMatrix();
    key.shadow.normalBias = radius * .0015;
    renderer.shadowMap.needsUpdate = true;
  }
  return {updateShadows, rebuildEnvironment};
}
