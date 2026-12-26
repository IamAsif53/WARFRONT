import { World, emptyInput } from "../src/sim/world";
import { getLevel } from "../src/sim/levels";
import { raySphere } from "../src/sim/math";

const DT = 1 / 60;
const w = new World(getLevel(1), 0, 1);
w.phase = "playing";
w.held = false;
w.player.x = 0;
w.player.z = 0;
w.player.y = 0;
w.player.armor = 0;
w.player.hp = 100;
w.enemies = [];
const e = w.spawnEnemy("rifleman", { x: 0, z: -10 });
if (!e) throw new Error("spawn failed");
e.yaw = 0;
e.cooldown = 0;

const origin = { x: 0, y: 1.4, z: -10 };
const chest = { x: 0, y: w.player.height * 0.6, z: 0 };
const head = { x: w.player.x, y: w.player.y + w.player.height - 0.2, z: w.player.z };
const dir = {
  x: chest.x - origin.x,
  y: chest.y - origin.y,
  z: chest.z - origin.z,
};
const len = Math.hypot(dir.x, dir.y, dir.z);
dir.x /= len;
dir.y /= len;
dir.z /= len;
const hit = raySphere(origin, dir, head, 0.4, 20);
console.log(JSON.stringify({ height: w.player.height, chestY: chest.y, headY: head.y, aimedChestHitSphere: hit }, null, 2));

for (let i = 0; i < 180; i++) {
  e.cooldown = 0;
  e.telegraph = 0;
  e.burstLeft = 3;
  w.step(DT, emptyInput());
}
console.log(JSON.stringify({ hpAfterBurst: w.player.hp, bullets: w.bullets.length }, null, 2));
