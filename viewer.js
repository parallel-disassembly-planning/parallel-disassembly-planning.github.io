import * as THREE from "./assets/vendor/three.module.min.js";
import {createStudioLighting} from "./viewer-lighting.js";
import {createDisplayGeometry} from "./viewer-geometry.js";

const viewer = document.querySelector("#viewer");
const stage = document.querySelector("#viewer-stage");
const message = document.querySelector("#viewer-message");
const timeline = document.querySelector("#time-range");
const rotationToggle = document.querySelector("#rotation-toggle");
const timeButton = document.querySelector("#time-play");
const strip = document.querySelector("#assembly-strip");
const thumbnails = [...strip.querySelectorAll("[data-model]")];
const previousModel = document.querySelector("#previous-model");
const nextModel = document.querySelector("#next-model");
const speed = document.querySelector("#playback-speed");
const reset = document.querySelector("#reset-view");
const explodeButton = document.querySelector("#explode-view");
const status = document.querySelector("#part-status");
const fallback = document.querySelector("#viewer-fallback");
const controls = [timeline, rotationToggle, timeButton, reset, explodeButton];

function fail(error) {
  viewer.dataset.state = "error";
  message.textContent = "The interactive model could not load on this device. Try another assembly or reload the page in a browser with WebGL enabled.";
  controls.forEach(control => { control.disabled = true; });
  console.warn("PDP viewer:", error.message || error);
}

async function start() {
  if (location.protocol === "file:") return;
  const renderer = new THREE.WebGLRenderer({antialias: true, alpha: true, powerPreference: "high-performance"});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0xffffff, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.domElement.tabIndex = 0;
  renderer.domElement.setAttribute("role", "img");
  renderer.domElement.setAttribute("aria-label", "Interactive assembly. Use the assembly playback controls below, or drag to orbit and scroll to zoom.");
  stage.prepend(renderer.domElement);
  const scene = new THREE.Scene();
  const lighting = createStudioLighting(renderer, scene);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.01, 1000);
  camera.up.set(0, 0, 1);
  const root = new THREE.Group();
  scene.add(root);
  const palette = [0x8264bd, 0x2a9297, 0x4e7db9, 0xb06187, 0x719b51, 0x9a86c4];
  const materials = palette.map(color => new THREE.MeshStandardMaterial({color, metalness: .48, roughness: .3}));
  const activeMaterial = new THREE.MeshStandardMaterial({color: 0xe7a431, metalness: .55, roughness: .26});
  let model = null, parts = [], motions = [], removalRank = [];
  let explosionStages = [], exploded = false, explosionCertified = false, assemblyProgress = 0, assemblyZoom = 1;
  let displayBounds = null;
  let turn = 0, progress = 0, elevation = .45, zoom = 1;
  let rotating = true, playing = false, dirty = true, onScreen = true;
  let baseRadius = 20, currentLoad = 0, selectedIndex = 0, controller;
  const matrixA = new THREE.Matrix4(), matrixB = new THREE.Matrix4();
  const positionA = new THREE.Vector3(), positionB = new THREE.Vector3();
  const rotationA = new THREE.Quaternion(), rotationB = new THREE.Quaternion();
  const scaleA = new THREE.Vector3(), scaleB = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const centroid = new THREE.Vector3();
  const sceneBounds = new THREE.Box3(), partBounds = new THREE.Box3();
  const viewDirection = new THREE.Vector3(), viewRight = new THREE.Vector3(), viewUp = new THREE.Vector3(), fitPoint = new THREE.Vector3();

  function updateRotationToggle() {
    rotationToggle.setAttribute("aria-checked", String(rotating));
    rotationToggle.querySelector(".rotation-state").textContent = rotating ? "On" : "Off";
  }
  function updatePlaybackButton() {
    const subject = exploded ? "explosion" : "assembly";
    timeButton.setAttribute("aria-pressed", String(playing));
    timeButton.setAttribute("aria-label", `${playing ? "Pause" : "Play"} ${subject}`);
    timeButton.querySelector(".play-label").textContent = `${playing ? "Pause" : "Play"} ${subject}`;
    timeButton.querySelector(".play-icon").textContent = playing ? "Ⅱ" : "▷";
    timeButton.disabled = false;
    if (progress >= 100) {
      timeButton.querySelector(".play-label").textContent = `Replay ${subject}`;
      timeButton.setAttribute("aria-label", `Replay ${subject} from the beginning`);
    }
  }
  function updateCamera() {
    const angle = THREE.MathUtils.degToRad(turn - 53);
    viewDirection.set(Math.cos(elevation) * Math.cos(angle), Math.cos(elevation) * Math.sin(angle), Math.sin(elevation));
    let radius = baseRadius * zoom;
    if (parts.length) {
      // Fit projected corners, with a fixed envelope while assembling so the
      // camera does not jump as parts appear. Exploded parts use their poses.
      viewRight.crossVectors(camera.up, viewDirection).normalize();
      viewUp.crossVectors(viewDirection, viewRight).normalize();
      const vertical = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const horizontal = vertical * camera.aspect;
      let fitted = 0;
      for (const part of parts) {
        const box = part.geometry.boundingBox;
        for (let corner = 0; corner < 8; corner++) {
          fitPoint.set(corner & 1 ? box.max.x : box.min.x, corner & 2 ? box.max.y : box.min.y, corner & 4 ? box.max.z : box.min.z);
          if (exploded) fitPoint.applyMatrix4(part.matrix);
          fitPoint.add(root.position);
          fitted = Math.max(fitted, fitPoint.dot(viewDirection) + Math.max(Math.abs(fitPoint.dot(viewRight)) / horizontal, Math.abs(fitPoint.dot(viewUp)) / vertical));
        }
      }
      radius = fitted * 1.12 * zoom;
    }
    camera.position.copy(viewDirection).multiplyScalar(radius);
    camera.lookAt(0, 0, 0);
    viewer.dataset.rotation = turn.toFixed(2);
  }
  function updateSequence() {
    if (!model) return;
    if (exploded) return updateExplosion();
    // Reverse the saved removals: begin with the base, finish fully assembled.
    const fraction = 1 - progress / 100;
    const scaled = Math.max(0, Math.min(motions.length, fraction * motions.length));
    const completed = Math.min(motions.length, Math.floor(scaled));
    const motion = progress > 0 && progress < 100 ? motions[completed] : null;
    for (let index = 0; index < parts.length; index++) {
      const mesh = parts[index];
      mesh.visible = removalRank[index] >= completed;
      mesh.matrix.identity();
      mesh.material = motion?.part === index ? activeMaterial : materials[index % materials.length];
      mesh.matrixWorldNeedsUpdate = true;
    }
    if (motion) {
      const pose = (scaled - completed) * (motion.poses - 1);
      const low = Math.floor(pose), high = Math.min(low + 1, motion.poses - 1);
      // Saved transforms are row-major; Three.js stores matrices column-major.
      matrixA.fromArray(motion.values, low * 16).transpose();
      matrixB.fromArray(motion.values, high * 16).transpose();
      matrixA.decompose(positionA, rotationA, scaleA);
      matrixB.decompose(positionB, rotationB, scaleB);
      positionA.lerp(positionB, pose - low);
      rotationA.slerp(rotationB, pose - low);
      parts[motion.part].matrix.compose(positionA, rotationA, one);
    }
    timeline.value = String(progress);
    document.querySelector("#time-value").textContent = `${Math.round(progress)}%`;
    const remaining = model.partCount - completed;
    const label = progress >= 100 ? `${model.partCount} parts assembled` : `${remaining} of ${model.partCount} parts present`;
    status.textContent = label;
    timeline.setAttribute("aria-valuetext", `${Math.round(progress)} percent; ${label}`);
    // Expose only presentation state for assistive tools and regression checks.
    viewer.dataset.visibleParts = String(remaining);
    viewer.dataset.activePart = motion ? String(motion.part) : "none";
    viewer.dataset.progress = progress.toFixed(2);
    lighting.updateShadows(displayBounds);
    updatePlaybackButton();
  }
  function extractionMatrix(stage, fraction, target) {
    const pose = fraction * (stage.poses - 1);
    const low = Math.floor(pose), high = Math.min(low + 1, stage.poses - 1);
    positionA.fromArray(stage.values, low * 7);
    positionB.fromArray(stage.values, high * 7);
    rotationA.fromArray(stage.values, low * 7 + 3).normalize();
    rotationB.fromArray(stage.values, high * 7 + 3).normalize();
    positionA.lerp(positionB, pose - low);
    rotationA.slerp(rotationB, pose - low);
    // Match the source replay: linear vertex-centroid motion and SLERP.
    positionA.sub(centroid.fromArray(stage.centroid).applyQuaternion(rotationA));
    target.compose(positionA, rotationA, one);
  }
  function updateExplosion() {
    const scaled = progress / 100 * explosionStages.length;
    const completed = Math.min(explosionStages.length, Math.floor(scaled));
    const active = explosionStages[completed];
    for (let i = 0; i < parts.length; i++) {
      parts[i].visible = true;
      parts[i].matrix.identity();
      parts[i].material = active?.part === i ? activeMaterial : materials[i % materials.length];
      parts[i].matrixWorldNeedsUpdate = true;
    }
    for (let i = 0; i < completed; i++) {
      parts[explosionStages[i].part].matrix.copy(explosionStages[i].parkedMatrix);
    }
    if (active) {
      const fraction = scaled - completed;
      const transform = parts[active.part].matrix;
      extractionMatrix(active, Math.min(1, fraction / .7), transform);
      if (fraction > .7) {
        const distance = (fraction - .7) / .3 * active.transferDistances.at(-1);
        let next = 1;
        while (next < active.transferDistances.length - 1 && active.transferDistances[next] < distance) next++;
        const portion = (distance - active.transferDistances[next - 1]) / (active.transferDistances[next] - active.transferDistances[next - 1]);
        for (let axis = 0; axis < 3; axis++) {
          transform.elements[12 + axis] += THREE.MathUtils.lerp(active.parkingWaypoints[next - 1][axis], active.parkingWaypoints[next][axis], portion);
        }
      }
    }
    sceneBounds.makeEmpty();
    for (const part of parts) sceneBounds.union(partBounds.copy(part.geometry.boundingBox).applyMatrix4(part.matrix));
    displayBounds = [sceneBounds.min.toArray(), sceneBounds.max.toArray()];
    centerView();
    fitCamera();
    timeline.value = String(progress);
    document.querySelector("#time-value").textContent = `${Math.round(progress)}%`;
    status.textContent = progress >= 100 ? `${model.partCount} parts visible · Exploded view` : `${completed} of ${explosionStages.length} extracted · All ${model.partCount} parts visible`;
    timeline.setAttribute("aria-valuetext", `${Math.round(progress)} percent; ${status.textContent}`);
    viewer.dataset.visibleParts = String(model.partCount);
    viewer.dataset.activePart = active ? String(active.part) : "none";
    viewer.dataset.progress = progress.toFixed(2);
    viewer.dataset.parkedParts = String(completed);
    lighting.updateShadows(displayBounds);
    updatePlaybackButton();
  }
  function centerView() {
    root.position.set(...displayBounds[0].map((value, axis) => -(value + displayBounds[1][axis]) / 2));
  }
  function fitCamera() {
    if (!displayBounds) return;
    const low = new THREE.Vector3(...displayBounds[0]);
    const high = new THREE.Vector3(...displayBounds[1]);
    const sphereRadius = high.sub(low).length() / 2;
    const halfFov = THREE.MathUtils.degToRad(camera.fov / 2);
    const horizontalFov = Math.atan(Math.tan(halfFov) * camera.aspect);
    baseRadius = sphereRadius / Math.sin(Math.min(halfFov, horizontalFov)) * (camera.aspect < 1.5 ? 1.4 : 1.08);
    camera.near = Math.max(.001, sphereRadius / 1000);
    camera.far = baseRadius * 30;
    camera.updateProjectionMatrix();
  }
  function updateModeControls() {
    viewer.dataset.mode = exploded ? "exploded" : "assembly";
    explodeButton.setAttribute("aria-pressed", String(exploded));
    explodeButton.textContent = !explosionCertified ? "Exploded view unavailable" : exploded ? "Assembly view" : "Explode assembly";
    document.querySelector('label[for="time-range"]').textContent = exploded ? "Disassembly progress" : "Assembly progress";
    reset.setAttribute("aria-label", `Restart ${exploded ? "explosion" : "assembly"} from the beginning`);
    document.querySelector("#stationary-label").textContent = exploded ? "Other parts" : "Assembled parts";
    explodeButton.disabled = !explosionCertified;
    explodeButton.title = explosionCertified ? "" : "A fully collision-checked exploded sequence is not available for this assembly.";
  }
  function resize() {
    const width = stage.clientWidth, height = stage.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    fitCamera();
    dirty = true;
  }
  async function fetchFile(url, type, signal) {
    const response = await fetch(url, {signal});
    if (!response.ok) throw new Error(`Model asset unavailable (${response.status})`);
    return type === "json" ? response.json() : response.arrayBuffer();
  }
  async function load(slug) {
    const request = ++currentLoad;
    controller?.abort();
    controller = new AbortController();
    playing = false;
    updatePlaybackButton();
    viewer.dataset.state = "loading";
    delete viewer.dataset.rendered;
    message.textContent = "Loading the interactive model…";
    const selected = thumbnails[selectedIndex];
    fallback.src = selected.querySelector("img").src;
    fallback.alt = selected.dataset.title;
    controls.forEach(control => { control.disabled = true; });
    try {
      const base = new URL("./assets/models/", import.meta.url);
      const spec = await fetchFile(new URL(`${slug}.json`, base), "json", controller.signal);
      const explosionBase = new URL("./assets/explosions/", import.meta.url);
      const [meshBuffer, motionBuffer, explosionSpec] = await Promise.all([
        fetchFile(new URL(spec.geometry, base), "binary", controller.signal),
        fetchFile(new URL(spec.trajectory, base), "binary", controller.signal),
        fetchFile(new URL(`${slug}.json`, explosionBase), "json", controller.signal),
      ]);
      const explosionBuffer = explosionSpec.available === false ? null : await fetchFile(new URL(explosionSpec.trajectory, explosionBase), "binary", controller.signal);
      if (request !== currentLoad) return;
      explosionCertified = explosionSpec.available !== false && explosionSpec.verification.extractionCertificate?.extractions === explosionSpec.stages.length;
      for (const part of parts) { root.remove(part); part.geometry.dispose(); }
      parts = spec.parts.map((part, index) => {
        const source = new THREE.BufferGeometry();
        source.setAttribute("position", new THREE.BufferAttribute(new Float32Array(meshBuffer, part.offset, part.vertices * 3), 3));
        source.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(meshBuffer, part.offset + part.vertices * 12, part.vertices * 3), 3));
        source.setIndex(new THREE.BufferAttribute(new Uint32Array(meshBuffer, part.offset + part.vertices * 24, part.indices), 1));
        const geometry = createDisplayGeometry(source);
        source.dispose();
        geometry.computeBoundingSphere();
        geometry.computeBoundingBox();
        const mesh = new THREE.Mesh(geometry, materials[index % materials.length]);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        root.add(mesh);
        return mesh;
      });
      motions = spec.motions.map(motion => ({...motion, values: new Float32Array(motionBuffer, motion.offset, motion.poses * 16)}));
      explosionStages = (explosionSpec.stages || []).map(stage => {
        const result = {...stage, values: new Float64Array(explosionBuffer, stage.offset, stage.poses * 7), parkedMatrix: new THREE.Matrix4(), transferDistances: [0]};
        for (let i = 1; i < stage.parkingWaypoints.length; i++) {
          const a = stage.parkingWaypoints[i - 1], b = stage.parkingWaypoints[i];
          result.transferDistances.push(result.transferDistances.at(-1) + Math.hypot(...a.map((v, axis) => b[axis] - v)));
        }
        extractionMatrix(result, 1, result.parkedMatrix);
        for (let axis = 0; axis < 3; axis++) result.parkedMatrix.elements[12 + axis] += stage.parkingTranslation[axis];
        return result;
      });
      removalRank = Array(parts.length).fill(Infinity);
      motions.forEach((motion, index) => { removalRank[motion.part] = index; });
      model = spec;
      exploded = false;
      displayBounds = spec.bounds;
      updateModeControls();
      centerView();
      turn = progress = 0;
      elevation = .45;
      zoom = 1;
      resize();
      updateSequence();
      updateCamera();
      viewer.dataset.state = "ready";
      viewer.dataset.model = slug;
      controls.forEach(control => { control.disabled = false; });
      updateModeControls();
      updatePlaybackButton();
      dirty = true;
    } catch (error) {
      if (error.name !== "AbortError" && request === currentLoad) fail(error);
    }
  }

  function selectModel(index, scroll = true) {
    selectedIndex = Math.max(0, Math.min(thumbnails.length - 1, index));
    const selected = thumbnails[selectedIndex];
    thumbnails.forEach(item => item.setAttribute("aria-pressed", String(item === selected)));
    document.querySelector("#model-title").textContent = selected.dataset.title;
    document.querySelector("#gallery-position").textContent = `${selectedIndex + 1} of ${thumbnails.length}`;
    previousModel.disabled = selectedIndex === 0;
    nextModel.disabled = selectedIndex === thumbnails.length - 1;
    if (scroll) {
      const offset = selected.getBoundingClientRect().left - strip.getBoundingClientRect().left;
      strip.scrollTo({left: strip.scrollLeft + offset - (strip.clientWidth - selected.offsetWidth) / 2,
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth"});
    }
    load(selected.dataset.model);
  }
  thumbnails.forEach((item, index) => item.addEventListener("click", () => {
    if (index !== selectedIndex || viewer.dataset.state === "error") selectModel(index);
  }));
  previousModel.addEventListener("click", () => selectModel(selectedIndex - 1));
  nextModel.addEventListener("click", () => selectModel(selectedIndex + 1));
  strip.addEventListener("keydown", event => {
    const focused = thumbnails.indexOf(event.target.closest("[data-model]"));
    if (focused < 0) return;
    const next = {ArrowLeft: focused - 1, ArrowRight: focused + 1, Home: 0, End: thumbnails.length - 1}[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const index = Math.max(0, Math.min(thumbnails.length - 1, next));
    thumbnails[index].focus({preventScroll: true});
    selectModel(index);
  });
  rotationToggle.addEventListener("click", () => {
    rotating = !rotating;
    updateRotationToggle();
    dirty = true;
  });
  explodeButton.addEventListener("click", () => {
    if (!explosionCertified) return;
    if (exploded) {
      exploded = false;
      progress = assemblyProgress;
      zoom = assemblyZoom;
      displayBounds = model.bounds;
      centerView();
      fitCamera();
      playing = false;
    } else {
      assemblyProgress = progress;
      assemblyZoom = zoom;
      exploded = true;
      progress = 0;
      zoom = 1;
      playing = true;
    }
    updateModeControls();
    updateSequence();
    dirty = true;
  });
  timeButton.addEventListener("click", () => {
    if (progress >= 100) {
      progress = 0;
      updateSequence();
    }
    playing = !playing;
    updatePlaybackButton();
    dirty = true;
  });
  timeline.addEventListener("input", () => {
    playing = false;
    progress = Number(timeline.value);
    updateSequence();
    dirty = true;
  });
  reset.addEventListener("click", () => {
    playing = true;
    progress = 0;
    updateSequence();
    dirty = true;
  });
  const pointers = new Map();
  const canvas = renderer.domElement;
  canvas.addEventListener("pointerdown", event => {
    pointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    if (pointers.size === 1) {
      turn = (turn - (event.clientX - previous.x) * .35 + 360) % 360;
      elevation = THREE.MathUtils.clamp(elevation + (event.clientY - previous.y) * .006, -.8, 1.45);
    } else if (pointers.size === 2) {
      const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)[1];
      const oldDistance = Math.hypot(previous.x - other.x, previous.y - other.y);
      const newDistance = Math.hypot(event.clientX - other.x, event.clientY - other.y);
      if (oldDistance > 0 && newDistance > 0) zoom = THREE.MathUtils.clamp(zoom * oldDistance / newDistance, .35, 5);
    }
    pointers.set(event.pointerId, {x: event.clientX, y: event.clientY});
    dirty = true;
  });
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) canvas.addEventListener(event, event => pointers.delete(event.pointerId));
  canvas.addEventListener("wheel", event => {
    event.preventDefault();
    zoom = THREE.MathUtils.clamp(zoom * Math.exp(event.deltaY * .001), .35, 5);
    dirty = true;
  }, {passive: false});
  canvas.addEventListener("webglcontextlost", event => {
    event.preventDefault();
    playing = false;
    updatePlaybackButton();
    fail(new Error("WebGL context unavailable"));
  });
  canvas.addEventListener("webglcontextrestored", () => {
    if (!model) return;
    lighting.rebuildEnvironment();
    lighting.updateShadows(displayBounds);
    viewer.dataset.state = "ready";
    delete viewer.dataset.rendered;
    controls.forEach(control => { control.disabled = false; });
    updateModeControls();
    updatePlaybackButton();
    dirty = true;
  });
  new ResizeObserver(resize).observe(stage);
  new IntersectionObserver(entries => { onScreen = entries[0].isIntersecting; dirty = true; }).observe(stage);
  let last = 0;
  renderer.setAnimationLoop(now => {
    const elapsed = Math.min((now - last) / 1000, .08);
    last = now;
    if (!model || document.hidden || viewer.dataset.state !== "ready") return;
    if (!onScreen && viewer.dataset.rendered === "true") return;
    if (rotating) { turn = (turn + elapsed * 14) % 360; dirty = true; }
    if (playing) {
      const duration = exploded ? Math.max(12, Math.min(160, motions.length * 1.2)) : Math.max(10, Math.min(100, motions.length * .9));
      progress = Math.min(100, progress + elapsed * Number(speed.value) / duration * 100);
      if (progress >= 100) playing = false;
      updateSequence();
      dirty = true;
    }
    if (dirty && !renderer.getContext().isContextLost()) {
      updateCamera();
      renderer.render(scene, camera);
      viewer.dataset.rendered = "true";
      dirty = false;
    }
  });
  updateRotationToggle();
  await load(thumbnails[selectedIndex].dataset.model);
}

start().catch(fail);
