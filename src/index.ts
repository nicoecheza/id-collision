import { engine, Transform, MeshRenderer, Material } from '@dcl/sdk/ecs'
import { Color4, Vector3 } from '@dcl/sdk/math'

//
// ========================================================
//  BUG REPRODUCTION: Entity ID Collision
// ========================================================
//
// The composite (main.composite) defines two entities:
//   - Entity 512: "composite_entity_A" — GltfContainer (redCube.glb) at position (8, 1, 8)
//   - Entity 513: "composite_entity_B" — GltfContainer (blueSphere.glb) at position (4, 1, 8)
//
// These are baked into main.crdt at build time and sent to the renderer at startup.
// The ECS engine's entityCounter also starts at 512.
//
// engine.addEntity() at MODULE TOP LEVEL executes during module evaluation,
// which happens BEFORE onStart() queues CRDT and BEFORE engine.update()
// processes them. So usedEntities is empty → entity IDs 512, 513 are allocated.
//
// CRDT conflict resolution (LWW):
//   - Code's Transform.create() sets data but timestamp is undefined
//   - CRDT message arrives with timestamp=1 → undefined < 1 → CRDT wins
//   - Code's transform data (2,1,2) is silently overwritten by composite's (8,1,8)
//   - The code entity effectively doesn't exist as a separate object
//
// EXPECTED: 4 separate objects visible
// ACTUAL:   Only 2 — the two code entities are merged into the composite entities
//

// *** TOP-LEVEL — runs during module import, BEFORE onStart/CRDT ***

// These get entity IDs 512 and 513 — same as the composite entities
const codeEntity1 = engine.addEntity()
Transform.create(codeEntity1, {
  position: Vector3.create(2, 1, 2),
  scale: Vector3.create(0.5, 0.5, 0.5)
})
MeshRenderer.setBox(codeEntity1)
Material.setPbrMaterial(codeEntity1, { albedoColor: Color4.Red() })

const codeEntity2 = engine.addEntity()
Transform.create(codeEntity2, {
  position: Vector3.create(14, 1, 2),
  scale: Vector3.create(0.5, 0.5, 0.5)
})
MeshRenderer.setBox(codeEntity2)
Material.setPbrMaterial(codeEntity2, { albedoColor: Color4.Blue() })

// This entity should get ID 514 — NO collision, always works correctly
const codeEntity3 = engine.addEntity()
Transform.create(codeEntity3, {
  position: Vector3.create(8, 1, 14),
  scale: Vector3.create(0.75, 0.75, 0.75)
})
MeshRenderer.setBox(codeEntity3)
Material.setPbrMaterial(codeEntity3, { albedoColor: Color4.Green() })

export function main() {
  console.log(' ')
  console.log('=== ENTITY ID COLLISION REPRO ===')
  console.log(`codeEntity1 ID: ${codeEntity1}`)
  console.log(`codeEntity2 ID: ${codeEntity2}`)
  console.log(`codeEntity3 ID: ${codeEntity3}`)
  console.log('=================================')
  console.log('')

  // Run verification on second tick (after receiveMessages + sendMessages have both run)
  let tickCount = 0
  engine.addSystem(function verifyCollision() {
    tickCount++
    if (tickCount < 2) return
    engine.removeSystem('verifyCollision')

    console.log('')
    console.log('=== COLLISION VERIFICATION (tick 2) ===')

    // Check entity 512
    const t1 = Transform.getOrNull(512 as any)
    if (t1) {
      const p = t1.position!
      console.log(`Entity 512 Transform.position: (${p.x}, ${p.y}, ${p.z})`)
      console.log(`  Code set it to:      (2, 1, 2) with scale (0.5, 0.5, 0.5)`)
      console.log(`  Composite set it to: (8, 1, 8) with scale (1, 1, 1)`)
      if (Math.abs(p.x - 2) < 0.01) {
        console.log(`  RESULT: Code data survived → composite entity LOST`)
      } else if (Math.abs(p.x - 8) < 0.01) {
        console.log(`  RESULT: Composite data survived → code entity LOST`)
      }
    }

    // Check entity 513
    const t2 = Transform.getOrNull(513 as any)
    if (t2) {
      const p = t2.position!
      console.log(`Entity 513 Transform.position: (${p.x}, ${p.y}, ${p.z})`)
      console.log(`  Code set it to:      (14, 1, 2) with scale (0.5, 0.5, 0.5)`)
      console.log(`  Composite set it to: (4, 1, 8) with scale (1, 1, 1)`)
      if (Math.abs(p.x - 14) < 0.01) {
        console.log(`  RESULT: Code data survived → composite entity LOST`)
      } else if (Math.abs(p.x - 4) < 0.01) {
        console.log(`  RESULT: Composite data survived → code entity LOST`)
      }
    }

    // Check entity 514 (control — should always be correct)
    const t3 = Transform.getOrNull(codeEntity3)
    if (t3) {
      const p = t3.position!
      console.log(`Entity ${codeEntity3} (control) Transform.position: (${p.x}, ${p.y}, ${p.z})`)
      if (Math.abs(p.x - 8) < 0.01 && Math.abs(p.z - 14) < 0.01) {
        console.log(`  RESULT: Control entity OK — no collision for this ID`)
      } else {
        console.log(`  RESULT: Control entity WRONG — unexpected position!`)
      }
    }

    // Count total entities with transforms
    let entityCount = 0
    for (const [entity] of engine.getEntitiesWith(Transform)) {
      if (entity >= 512) {
        entityCount++
      }
    }

    console.log('')
    console.log(`Total entities with Transform (ID >= 512): ${entityCount}`)
    console.log(`Expected: 5 (2 composite + 3 code = 5 unique entities)`)
    console.log(`If only 3: BUG CONFIRMED — 2 code entities collided with 2 composite entities`)
    console.log('')

    if (entityCount < 5) {
      console.log('VERDICT: ENTITY ID COLLISION BUG')
      console.log('  engine.addEntity() at module top level runs before CRDT processing.')
      console.log('  entityCounter starts at 512, same as composite entities.')
      console.log('  Result: code entities get the same IDs as composite entities.')
      console.log('  The two sets of data fight over the same entity IDs via CRDT.')
      console.log('  One side loses its data silently.')
    } else {
      console.log('VERDICT: NO COLLISION (bug not reproduced)')
    }
    console.log('========================================')
  }, undefined, 'verifyCollision')
}
