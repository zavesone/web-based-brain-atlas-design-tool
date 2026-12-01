import test from "node:test";
import assert from "node:assert/strict";
import { createMapTransform } from "../src/flatmap-transform.ts";
import { OrthographicCamera, Vector3 } from "three";

const bounds = { minX:-3, maxX:3, minY:-1, maxY:1 };
const close = (a,b) => assert.ok(Math.abs(a-b)<1e-10, `${a} differs from ${b}`);

test("WebGL camera agrees with overlay and picking throughout rotation", () => {
  for (const angle of [0,Math.PI/7,Math.PI/2,Math.PI,Math.PI*1.7]) {
    const t=createMapTransform(bounds,900,500,1.4,31,-25,angle);
    const camera=new OrthographicCamera(-450/t.scale,450/t.scale,250/t.scale,-250/t.scale,-10,10);
    camera.position.set(t.cx,t.cy,1);
    camera.up.set(-Math.sin(angle),Math.cos(angle),0);
    camera.lookAt(t.cx,t.cy,0);
    camera.updateMatrixWorld();
    const projected=new Vector3(-1.3,.7,0).project(camera);
    const screen=t.toCanvas(-1.3,.7);
    close((projected.x+1)*450,screen[0]);
    close((1-projected.y)*250,screen[1]);
  }
});

test("rotated picking inverts the displayed map with zoom and pan", () => {
  for (const angle of [0,Math.PI/7,Math.PI/2,Math.PI,Math.PI*1.7]) {
    const t=createMapTransform(bounds,900,500,2.3,71,-29,angle);
    for (const point of [[-2,.4],[2,-.3],[0,0]]) {
      const picked=t.fromCanvas(...t.toCanvas(...point));
      close(picked[0],point[0]); close(picked[1],point[1]);
    }
  }
});

test("the full map fits the viewport throughout a complete rotation", () => {
  for(let step=0;step<72;step++) {
    const t=createMapTransform(bounds,900,500,1,0,0,step*Math.PI/36);
    for(const x of [-3,3]) for(const y of [-1,1]) {
      const [px,py]=t.toCanvas(x,y);
      assert.ok(px>=0&&px<=900&&py>=0&&py<=500);
    }
  }
});

test("quarter turn rotates clockwise on screen and Reset angle restores orientation", () => {
  const upright=createMapTransform(bounds,900,500,1,0,0,0);
  const rotated=createMapTransform(bounds,900,500,1,0,0,Math.PI/2);
  const [x,y]=rotated.toCanvas(0,1);
  assert.ok(x>450); close(y,250);
  close(upright.toCanvas(0,1)[0],450);
  assert.ok(upright.toCanvas(0,1)[1]<250);
});
