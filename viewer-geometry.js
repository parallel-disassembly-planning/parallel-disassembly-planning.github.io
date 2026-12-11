import * as THREE from "./assets/vendor/three.module.min.js";

// Split shading at sharp CAD edges while preserving every source triangle.
// Angle weighting keeps triangulation diagonals from distorting flat surfaces.
export function createDisplayGeometry(source, creaseAngle = Math.PI / 4) {
  const positions = source.getAttribute("position");
  const indices = source.index.array;
  const cornerCount = indices.length;
  // Some CAD meshes duplicate vertices at seams. Share only their normals;
  // the output positions remain bit-for-bit identical to the source mesh.
  source.computeBoundingBox();
  const bounds = source.boundingBox;
  const extent = bounds.getSize(new THREE.Vector3());
  const precision = 1 / Math.max(extent.x, extent.y, extent.z, 1e-6) * 1e7;
  const shared = new Int32Array(positions.count);
  const locations = new Map();
  for (let vertex = 0; vertex < positions.count; vertex++) {
    const key = `${Math.round((positions.getX(vertex) - bounds.min.x) * precision)},${Math.round((positions.getY(vertex) - bounds.min.y) * precision)},${Math.round((positions.getZ(vertex) - bounds.min.z) * precision)}`;
    if (!locations.has(key)) locations.set(key, vertex);
    shared[vertex] = locations.get(key);
  }
  const faces = new Float32Array(cornerCount);
  const angles = new Float32Array(cornerCount);
  const first = new Int32Array(positions.count).fill(-1);
  const next = new Int32Array(cornerCount);
  const vertices = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const edgeA = new THREE.Vector3(), edgeB = new THREE.Vector3(), normal = new THREE.Vector3();
  for (let face = 0; face < cornerCount; face += 3) {
    for (let corner = 0; corner < 3; corner++) vertices[corner].fromBufferAttribute(positions, indices[face + corner]);
    edgeA.subVectors(vertices[1], vertices[0]);
    edgeB.subVectors(vertices[2], vertices[0]);
    normal.crossVectors(edgeA, edgeB).normalize().toArray(faces, face);
    for (let corner = 0; corner < 3; corner++) {
      const index = face + corner, vertex = shared[indices[index]];
      next[index] = first[vertex];
      first[vertex] = index;
      edgeA.subVectors(vertices[(corner + 1) % 3], vertices[corner]);
      edgeB.subVectors(vertices[(corner + 2) % 3], vertices[corner]);
      angles[index] = Math.atan2(normal.crossVectors(edgeA, edgeB).length(), edgeA.dot(edgeB));
    }
  }
  const geometry = source.toNonIndexed();
  const normals = geometry.getAttribute("normal");
  const threshold = Math.cos(creaseAngle);
  for (let corner = 0; corner < cornerCount; corner++) {
    const face = corner - corner % 3;
    const x = faces[face], y = faces[face + 1], z = faces[face + 2];
    let nx = 0, ny = 0, nz = 0;
    for (let adjacent = first[shared[indices[corner]]]; adjacent !== -1; adjacent = next[adjacent]) {
      const other = adjacent - adjacent % 3;
      if (x * faces[other] + y * faces[other + 1] + z * faces[other + 2] < threshold) continue;
      const weight = angles[adjacent];
      nx += faces[other] * weight;
      ny += faces[other + 1] * weight;
      nz += faces[other + 2] * weight;
    }
    normal.set(nx, ny, nz).normalize();
    normals.setXYZ(corner, normal.x, normal.y, normal.z);
  }
  return geometry;
}
