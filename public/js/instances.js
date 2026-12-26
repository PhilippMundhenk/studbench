// Drawing many parts cheaply (#41): every part and colour is drawn once per frame for all its
// copies. Faces are an InstancedMesh per mesh of the part; edge lines and conditional lines are
// LineSegments with an InstancedBufferGeometry and a copy of their material that reads the
// per-copy matrix (USE_INSTANCING). The editor keeps one light proxy per placed part (an empty
// group with an invisible box, for picking, frames and bounds); its matrix is the copy's matrix.

const INITIAL = 16;

/** A copy of a material that reads `instanceMatrix`; conditional lines get their shader patched. */
function instancedMaterial(material, cache) {
  if (Array.isArray(material)) return material.map((m) => instancedMaterial(m, cache));
  if (!cache.has(material)) {
    const copy = material.clone();
    copy.defines = { ...(copy.defines ?? {}), USE_INSTANCING: '' };
    if (copy.isShaderMaterial && copy.vertexShader) {
      copy.vertexShader = copy.vertexShader.replace(/modelViewMatrix \* vec4\(/g, 'modelViewMatrix * instanceMatrix * vec4(');
    }
    cache.set(material, copy);
  }
  return cache.get(material);
}

export function createInstancer(THREE, root) {
  const batches = new Map(); // key -> batch
  const where = new Map(); // part id -> { batch, slot }
  const materials = new Map();
  const matrix = new THREE.Matrix4();
  const hidden = new THREE.Matrix4().makeScale(0, 0, 0);

  /** The drawable pieces of a loaded part, with their place inside it. */
  function pieces(template) {
    template.updateMatrixWorld(true);
    const inverse = template.matrixWorld.clone().invert();
    const found = [];
    template.traverse((o) => {
      if (o.isMesh || o.isLineSegments) found.push({ source: o, local: inverse.clone().multiply(o.matrixWorld) });
    });
    return found;
  }

  function build(batch, capacity) {
    for (const piece of batch.pieces) {
      const old = piece.object;
      let object;
      if (piece.source.isMesh) {
        object = new THREE.InstancedMesh(piece.source.geometry, instancedMaterial(piece.source.material, materials), capacity);
        object.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        object.castShadow = true; // shadows of the nicer rendering (#48)
        object.receiveShadow = true;
        if (old) object.instanceMatrix.array.set(old.instanceMatrix.array.subarray(0, batch.ids.length * 16));
        object.count = batch.ids.length;
      } else {
        const source = piece.source.geometry;
        const geometry = new THREE.InstancedBufferGeometry();
        geometry.index = source.index;
        for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
        for (const group of source.groups) geometry.addGroup(group.start, group.count, group.materialIndex);
        const attribute = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 16), 16);
        attribute.setUsage(THREE.DynamicDrawUsage);
        if (old) attribute.array.set(old.geometry.attributes.instanceMatrix.array.subarray(0, batch.ids.length * 16));
        geometry.setAttribute('instanceMatrix', attribute);
        geometry.instanceCount = batch.ids.length;
        object = new THREE.LineSegments(geometry, instancedMaterial(piece.source.material, materials));
        if (piece.source.isConditionalLine) object.isConditionalLine = true;
      }
      object.frustumCulled = false; // the copies are everywhere; one bounding sphere would be wrong
      object.matrixAutoUpdate = false;
      object.name = `instances ${batch.key}`;
      if (old) root.remove(old);
      if (old?.isInstancedMesh) old.dispose();
      root.add(object);
      piece.object = object;
    }
    batch.capacity = capacity;
  }

  function write(batch, slot, m) {
    for (const piece of batch.pieces) {
      matrix.multiplyMatrices(m, piece.local);
      if (piece.object.isInstancedMesh) {
        piece.object.setMatrixAt(slot, matrix);
        piece.object.instanceMatrix.needsUpdate = true;
      } else {
        const attribute = piece.object.geometry.attributes.instanceMatrix;
        matrix.toArray(attribute.array, slot * 16);
        attribute.needsUpdate = true;
      }
    }
  }

  function setCount(batch) {
    for (const piece of batch.pieces) {
      if (piece.object.isInstancedMesh) piece.object.count = batch.ids.length;
      else piece.object.geometry.instanceCount = batch.ids.length;
    }
  }

  const proxyMatrix = (proxy) => {
    proxy.updateMatrix();
    // a part made see-through while aiming (#214) is drawn by its own see-through copy, but still picked
    return proxy.visible && !proxy.userData.seeThrough ? proxy.matrix : hidden;
  };

  return {
    /** Draws part `id` (key: part and colour) as a copy of `template`, placed like `proxy`. */
    add(id, key, template, proxy) {
      if (where.has(id)) this.remove(id);
      let batch = batches.get(key);
      if (!batch) {
        batch = { key, ids: [], pieces: pieces(template).map((p) => ({ ...p, object: null })), capacity: 0 };
        batches.set(key, batch);
        build(batch, INITIAL);
      }
      if (batch.ids.length === batch.capacity) build(batch, batch.capacity * 2);
      const slot = batch.ids.length;
      batch.ids.push(id);
      where.set(id, { batch, slot, proxy });
      setCount(batch);
      write(batch, slot, proxyMatrix(proxy));
    },
    /** Takes over the proxy's place, turn and visibility. */
    update(id) {
      const at = where.get(id);
      if (at) write(at.batch, at.slot, proxyMatrix(at.proxy));
    },
    remove(id) {
      const at = where.get(id);
      if (!at) return;
      where.delete(id);
      const { batch, slot } = at;
      const last = batch.ids.pop();
      if (last !== id) {
        // the last copy moves into the freed slot
        batch.ids[slot] = last;
        const moved = where.get(last);
        moved.slot = slot;
        write(batch, slot, proxyMatrix(moved.proxy));
      }
      setCount(batch);
    },
    clear() {
      for (const id of [...where.keys()]) this.remove(id);
    },
    /** Draw calls this needs: one per piece (and material group) of every part and colour in use. */
    get batches() {
      return [...batches.values()].filter((b) => b.ids.length > 0).length;
    },
    get size() {
      return where.size;
    },
  };
}
