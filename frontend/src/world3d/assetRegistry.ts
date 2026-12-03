// .glb replacement slots. Each prop, person and key furniture piece is built procedurally;
// setting a slot's url (a file under public/models/) swaps in a real model with no other
// code change. Unset slots never fetch, so a missing model costs no 404.
import * as THREE from 'three'
import { PROPS, type Vec3 } from './floorplan'

export interface ModelSlot {
  /** e.g. `${import.meta.env.BASE_URL}models/prop_A01.glb`; unset keeps the procedural mesh. */
  url?: string
  /** Height the model is scaled to, in metres. */
  targetHeight: number
}

const props = Object.fromEntries(
  PROPS.map((p) => [`prop_${p.actionId}`, { targetHeight: p.size.y }]),
)
const npcs = Object.fromEntries(
  Array.from({ length: 4 }, (_, i) => [
    `npc_NPC${String(i + 1).padStart(2, '0')}`,
    { targetHeight: 1.74 },
  ]),
)

export const MODEL_SLOTS: Record<string, ModelSlot> = {
  ...props,
  ...npcs,
  furn_desk: { targetHeight: 0.76 },
  furn_cabinet: { targetHeight: 1.9 },
  furn_sofa: { targetHeight: 0.8 },
  furn_rack: { targetHeight: 2.1 },
  furn_copier: { targetHeight: 1.2 },
}

/** Scales a loaded model to the slot height, stands it on y = 0 and centres it on x/z. */
export function normalizeModel(model: THREE.Object3D, targetHeight: number) {
  const box = new THREE.Box3().setFromObject(model)
  const size = box.getSize(new THREE.Vector3())
  if (size.y > 0) model.scale.multiplyScalar(targetHeight / size.y)
  box.setFromObject(model)
  const center = box.getCenter(new THREE.Vector3())
  model.position.x -= center.x
  model.position.z -= center.z
  model.position.y -= box.min.y
}

/** After Anchor's imported_material_fixup: shadows on, no mirror-like or fully black parts. */
function fixMaterials(model: THREE.Object3D) {
  model.traverse((node) => {
    const mesh = node as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = true
    mesh.receiveShadow = true
    for (const m of [mesh.material].flat() as THREE.MeshStandardMaterial[]) {
      if ('roughness' in m) m.roughness = Math.max(0.25, m.roughness)
    }
  })
}

function disposeObject(root: THREE.Object3D) {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh
    mesh.geometry?.dispose()
    for (const m of [mesh.material ?? []].flat()) m.dispose()
  })
}

/** Loads the slot's model into `holder` (optionally placed at `anchor`) and hides the entire
 *  `placeholder` group once it arrives. Aborts cleanly if `isDisposed()` becomes true. */
export async function fillSlot(
  slotId: string,
  holder: THREE.Object3D,
  placeholder: THREE.Object3D,
  interactableId?: string,
  anchor?: Vec3,
  isDisposed?: () => boolean,
): Promise<boolean> {
  const slot = MODEL_SLOTS[slotId]
  if (!slot?.url) return false
  try {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js')
    const gltf = await new GLTFLoader().loadAsync(slot.url)
    const model = gltf.scene
    if (isDisposed?.()) {
      disposeObject(model)
      return false
    }
    normalizeModel(model, slot.targetHeight)
    if (anchor) {
      model.position.x += anchor.x
      model.position.y += anchor.y
      model.position.z += anchor.z
    }
    fixMaterials(model)
    if (interactableId) model.traverse((n) => (n.userData.interactableId = interactableId))
    holder.add(model)
    placeholder.visible = false
    return true
  } catch {
    return false
  }
}
