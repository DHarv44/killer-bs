import { Group, Mesh, type Scene } from 'three';
import { buildStageMesh } from '../render/stageMesh';
import { buildProps, buildRocks, buildTrees, buildWalls } from '../render/sceneryMesh';
import { buildStage, type Stage } from '../stage/stage';
import type { StageSpec } from '../stage/spec';

/** Builds a stage and its meshes, and frees the previous one's GPU memory. */
export class StageView {
  stage: Stage | null = null;
  private group: Group | null = null;

  constructor(private scene: Scene) {}

  load(spec: number | StageSpec): Stage {
    this.unload();
    const stage = buildStage(spec);
    const g = new Group();
    g.add(buildStageMesh(stage), buildTrees(stage), buildRocks(stage), buildProps(stage));
    const walls = buildWalls(stage);
    if (walls) g.add(walls);
    this.scene.add(g);
    this.group = g;
    this.stage = stage;
    return stage;
  }

  unload(): void {
    if (!this.group) return;
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.dispose();
        const m = o.material;
        (Array.isArray(m) ? m : [m]).forEach((x) => x.dispose());
      }
    });
    this.group = null;
  }
}
