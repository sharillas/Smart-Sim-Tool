// Leitura de modelos 3D (glTF/GLB, FBX, STL, PLY, Collada) para triângulos soltos, com as transformações da cena aplicadas.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js';
import type { ModelFormat } from '../core/mesh';

export interface Triangles { positions: number[]; index: number[] }

/** Junta todas as malhas de uma cena num só conjunto de triângulos, no espaço do mundo. */
function flatten(root: THREE.Object3D): Triangles {
  root.updateMatrixWorld(true);
  const positions: number[] = [], index: number[] = [];
  const p = new THREE.Vector3();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry?.attributes.position) return;
    const pos = m.geometry.attributes.position, base = positions.length / 3;
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      positions.push(p.x, p.y, p.z);
    }
    const ix = m.geometry.index;
    if (ix) for (let i = 0; i < ix.count; i++) index.push(base + ix.getX(i));
    else for (let i = 0; i < pos.count; i++) index.push(base + i);
  });
  return { positions, index };
}

const geometryScene = (g: THREE.BufferGeometry): THREE.Object3D => new THREE.Mesh(g);

/** Lê o ficheiro com o carregador do formato. O OBJ tem o seu próprio leitor e não passa por aqui. */
export async function readModel(file: File, format: Exclude<ModelFormat, 'obj'>): Promise<Triangles> {
  if (format === 'dae') {
    const dae = new ColladaLoader().parse(await file.text(), '');
    if (!dae) throw new Error('O ficheiro Collada não tem uma cena legível.');
    return flatten(dae.scene);
  }
  const buf = await file.arrayBuffer();
  if (format === 'gltf') {
    try {
      return flatten((await new GLTFLoader().parseAsync(buf, '')).scene);
    } catch (e) {
      throw new Error(`glTF: ${e instanceof Error ? e.message : String(e)}. Um .gltf com ficheiros externos (.bin, texturas) não abre aqui — exporta-o como .glb.`);
    }
  }
  if (format === 'fbx') return flatten(new FBXLoader().parse(buf, ''));
  if (format === 'stl') return flatten(geometryScene(new STLLoader().parse(buf)));
  return flatten(geometryScene(new PLYLoader().parse(buf)));
}
