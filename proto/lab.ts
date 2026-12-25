// Прототип направления «Лаборатория на весь экран»: гараж в изометрии, люди за столами, стойки, доска.
// Только для скрина направления, в игру не подключён.
import * as THREE from 'three';

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(2, devicePixelRatio));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.setClearColor('#3b4048');
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 200);
cam.position.set(13, 11.5, 14);
const target = new THREE.Vector3(0.2, 0.6, -0.6);
cam.lookAt(target);

scene.add(new THREE.HemisphereLight('#fdfaf3', '#8a7f70', 1.6));
const sun = new THREE.DirectionalLight('#fff4e2', 2.6);
sun.position.set(7, 12, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10 });
sun.shadow.bias = -0.0005;
scene.add(sun);

const mats = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: string, emissive = false): THREE.MeshStandardMaterial {
  const key = color + emissive;
  let m = mats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true, emissive: emissive ? color : '#000', emissiveIntensity: emissive ? 0.9 : 0 });
    mats.set(key, m);
  }
  return m;
}
function box(w: number, h: number, d: number, color: string, x: number, y: number, z: number, parent: THREE.Object3D = scene, emissive = false) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, emissive));
  m.position.set(x, y, z);
  m.castShadow = !emissive;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}
function cyl(r: number, h: number, color: string, x: number, y: number, z: number, parent: THREE.Object3D = scene, seg = 10) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}
function ball(r: number, color: string, x: number, y: number, z: number, parent: THREE.Object3D = scene, emissive = false) {
  const m = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 1), mat(color, emissive));
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

// Пол и стены гаража.
box(13.2, 0.5, 10.2, '#2c3036', 0, -0.35, 0);
box(12, 0.2, 9, '#bdb6aa', 0, -0.1, 0);
for (let i = -5; i <= 5; i += 2.5) box(0.02, 0.01, 9, '#aaa397', i, 0.005, 0);
box(12.2, 3.2, 0.2, '#e9e3d7', -0.1, 1.6, -4.6);
box(0.2, 3.2, 9, '#ddd5c6', -6.1, 1.6, 0);
box(12.2, 0.25, 0.22, '#c9c1b2', -0.1, 0.12, -4.48);
// Подъёмные ворота гаража на левой стене.
box(0.08, 2.7, 3.8, '#9aa4ae', -5.96, 1.35, 1.9);
for (let i = 0; i < 7; i++) box(0.1, 0.04, 3.8, '#848e98', -5.92, 0.25 + i * 0.38, 1.9);
// Окно на задней стене.
box(2.2, 1.3, 0.06, '#8f8a80', 2.4, 2.0, -4.48);
box(2.0, 1.1, 0.04, '#a9cde9', 2.4, 2.0, -4.44, scene, true).material = new THREE.MeshBasicMaterial({ color: '#b9d8ef' });
box(0.05, 1.1, 0.06, '#8f8a80', 2.4, 2.0, -4.42);
// Доска с формулами.
box(2.4, 1.3, 0.05, '#f7f7f5', -3.0, 1.75, -4.47);
const ink = ['#2f80e4', '#d64545', '#2e9b4f', '#1f2023'];
for (let i = 0; i < 9; i++) box(0.3 + ((i * 37) % 7) / 10, 0.035, 0.01, ink[i % 4], -3.8 + ((i * 53) % 13) / 10, 2.25 - i * 0.12, -4.44);
box(0.9, 0.55, 0.01, '#fff5b8', -2.1, 1.5, -4.43).rotation.z = 0.04;
// Полка с моделями на левой стене.
box(0.35, 0.05, 1.6, '#8a6a4f', -5.82, 1.9, -2.6);
box(0.28, 0.32, 0.28, '#2f80e4', -5.82, 2.09, -3.0);
box(0.28, 0.22, 0.28, '#c3c6cb', -5.82, 2.04, -2.5);
box(0.28, 0.22, 0.28, '#c3c6cb', -5.82, 2.04, -2.1);

// Столы с мониторами.
const screens: THREE.Mesh[] = [];
function desk(x: number, z: number, screenColor: string) {
  box(1.7, 0.07, 0.85, '#b88a5e', x, 0.76, z);
  for (const [dx, dz] of [[-0.78, -0.36], [0.78, -0.36], [-0.78, 0.36], [0.78, 0.36]]) box(0.06, 0.74, 0.06, '#5d4836', x + dx, 0.37, z + dz);
  box(0.78, 0.48, 0.05, '#25282d', x - 0.15, 1.16, z - 0.28);
  screens.push(box(0.7, 0.4, 0.01, screenColor, x - 0.15, 1.16, z - 0.25, scene, true));
  box(0.08, 0.2, 0.08, '#25282d', x - 0.15, 0.88, z - 0.3);
  box(0.5, 0.03, 0.18, '#d9dbdf', x - 0.15, 0.81, z + 0.05);
  box(0.42, 0.3, 0.05, '#25282d', x + 0.5, 1.03, z - 0.26).rotation.y = -0.5;
  cyl(0.06, 0.12, '#d64545', x + 0.62, 0.86, z + 0.12);
}
desk(-0.9, -3.2, '#3a7bd5');
desk(1.3, -3.2, '#2e9b4f');

// Люди: туловище, голова, волосы. Сидят на стульях или стоят у доски.
const heads: { m: THREE.Object3D; base: number; phase: number }[] = [];
function person(x: number, y: number, z: number, shirt: string, hair: string, seated: boolean, rotY = Math.PI) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = rotY;
  if (seated) {
    box(0.55, 0.07, 0.55, '#3b3f46', 0, 0.48, 0, g);
    box(0.55, 0.55, 0.07, '#3b3f46', 0, 0.8, 0.26, g);
    cyl(0.04, 0.45, '#555a62', 0, 0.24, 0, g);
    box(0.36, 0.14, 0.42, '#3d4a5e', 0, 0.58, -0.12, g);
  } else {
    box(0.13, 0.75, 0.15, '#3d4a5e', -0.1, 0.38, 0, g);
    box(0.13, 0.75, 0.15, '#3d4a5e', 0.1, 0.38, 0, g);
  }
  const torsoY = seated ? 0.92 : 1.05;
  const torso = cyl(0.21, 0.6, shirt, 0, torsoY, 0, g);
  torso.scale.z = 0.75;
  const head = new THREE.Group();
  head.position.set(0, torsoY + 0.48, 0);
  ball(0.17, '#e7bf9b', 0, 0, 0, head);
  const cap = ball(0.18, hair, 0, 0.05, 0.03, head);
  cap.scale.set(1, 0.75, 1);
  g.add(head);
  heads.push({ m: head, base: head.position.y, phase: Math.random() * 6 });
  scene.add(g);
  return g;
}
person(-1.05, 0, -2.35, '#d9822b', '#3b2a1e', true);
person(1.15, 0, -2.35, '#2f80e4', '#1f1f22', true);
person(-3.0, 0, -3.6, '#7b5cd6', '#8a5a2b', false, Math.PI * 0.95 + Math.PI);

// Серверная в правом углу: стойки с огоньками.
const ledsOn = mat('#7dd87f', true);
const ledsAmber = mat('#e8c34a', true);
const ledsOff = mat('#3c4148');
const leds: THREE.Mesh[] = [];
function rack(x: number, z: number, filled: number) {
  box(0.8, 2.1, 0.95, '#2a2d33', x, 1.05, z);
  box(0.82, 0.06, 0.97, '#3a3e45', x, 2.12, z);
  for (let s = 0; s < 8; s++) {
    const y = 0.3 + s * 0.23;
    const on = s < filled;
    box(0.7, 0.17, 0.02, on ? '#3a3f47' : '#30343a', x, y, z + 0.48);
    if (!on) continue;
    for (let l = 0; l < 5; l++) {
      const led = box(0.05, 0.04, 0.02, '#3c4148', x - 0.25 + l * 0.06, y, z + 0.5);
      led.castShadow = false;
      leds.push(led);
    }
  }
}
rack(4.2, -3.75, 8);
rack(5.1, -3.75, 6);
rack(5.1, -2.6, 2);
box(1.9, 0.08, 0.2, '#4a4f57', 4.65, 2.3, -4.2);

// Угол отдыха: диван, столик с пиццей, кофемашина, растение, лампы.
box(2.2, 0.42, 0.95, '#6f5646', -4.3, 0.21, 2.6);
box(2.2, 0.6, 0.25, '#654e40', -4.3, 0.62, 3.0);
box(0.25, 0.55, 0.95, '#654e40', -5.35, 0.42, 2.6);
box(0.25, 0.55, 0.95, '#654e40', -3.25, 0.42, 2.6);
box(0.9, 0.12, 0.95, '#7d6253', -4.75, 0.48, 2.5);
box(1.1, 0.4, 0.6, '#8a6a4f', -4.2, 0.2, 1.3);
box(0.55, 0.05, 0.55, '#e3d3b4', -4.35, 0.43, 1.3).rotation.y = 0.3;
box(0.6, 0.9, 0.5, '#c3c6cb', -5.6, 0.45, -1.0);
box(0.3, 0.35, 0.3, '#25282d', -5.6, 1.08, -1.0);
cyl(0.07, 0.1, '#f7f7f5', -5.45, 0.95, -0.82);
cyl(0.22, 0.4, '#b5654a', 2.9, 0.2, -3.9);
ball(0.42, '#4f8a4a', 2.9, 0.75, -3.9).scale.y = 1.3;
ball(0.3, '#5d9a55', 2.75, 1.15, -3.8);
box(3.0, 0.03, 1.8, '#6b7f99', -4.2, 0.01, 2.1).castShadow = false;
for (const x of [-2.5, 0.2, 2.9]) {
  box(0.02, 0.8, 0.02, '#25282d', x, 2.8, -1.5);
  ball(0.12, '#ffe6a8', x, 2.35, -1.5, scene, true);
}
// Коробки и кабели — гараж.
box(0.6, 0.45, 0.5, '#c79f6b', 4.6, 0.22, 2.9);
box(0.5, 0.35, 0.45, '#b8905e', 4.7, 0.62, 2.9).rotation.y = 0.2;
box(0.7, 0.4, 0.5, '#c79f6b', 5.3, 0.2, 3.4);

// Свободные места: контур стола и стула - сюда сядет следующий нанятый.
const ghost = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.22, depthWrite: false });
for (const x of [-0.9, 1.3]) {
  const d = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.07, 0.85), ghost);
  d.position.set(x, 0.76, -0.6);
  scene.add(d);
  const e = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.7, 0.76, 0.85)), new THREE.LineBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.55 }));
  e.position.set(x, 0.38, -0.6);
  scene.add(e);
}
box(4.6, 0.02, 2.0, '#a39b8e', 0.2, 0.01, -0.6).castShadow = false;

// Подписи над местами в комнате.
type Tag = { el: HTMLElement; at: THREE.Vector3 };
const tags: Tag[] = [];
const host = document.getElementById('tags')!;
function tag(html: string, at: [number, number, number], cls = 'tag') {
  const el = document.createElement('div');
  el.className = cls;
  el.innerHTML = html;
  host.appendChild(el);
  tags.push({ el, at: new THREE.Vector3(...at) });
}
const bar = (pct: number, c: string) => `<div class="pb"><i style="width:${pct}%;background:${c}"></i></div>`;
tag(`<b>Исследование · 64 %</b><span>Механизм внимания</span>${bar(64, '#7b5cd6')}`, [-3.0, 2.75, -4.4]);
tag(`<b>Обучение · 38 %</b><span>Нейрон-2, Эло ~1080–1140</span>${bar(38, '#2f80e4')}`, [0.2, 1.75, -3.4]);
tag(`<b>Серверная · 75 % занято</b><span>12 H100e, $31 тыс./мес.</span>${bar(75, '#d9822b')}`, [4.65, 2.45, -3.7]);
tag(`<b>Витрина</b><span>Нейрон-1 · 1012</span>`, [-5.85, 2.35, -2.6]);
tag(`<b>Свободно 2 места</b><span>Нанять сотрудника</span>`, [0.2, 1.1, -0.6]);
tag('+опыт', [1.15, 2.05, -2.35], 'pop');
tag('идея', [-3.0, 2.0, -3.6], 'pop idea');

function resize() {
  const w = innerWidth;
  const h = innerHeight;
  renderer.setSize(w, h);
  const view = 12.2;
  const aspect = w / h;
  cam.left = (-view * aspect) / 2;
  cam.right = (view * aspect) / 2;
  cam.top = view / 2 + 0.6;
  cam.bottom = -view / 2 + 0.6;
  cam.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

const v = new THREE.Vector3();
let last = 0;
let ledTick = 0;
function frame(t: number) {
  requestAnimationFrame(frame);
  if (t - last < 33) return;
  last = t;
  for (const h of heads) h.m.position.y = h.base + Math.sin(t / 380 + h.phase) * 0.015;
  if (t - ledTick > 140) {
    ledTick = t;
    for (const l of leds) {
      const r = Math.random();
      l.material = r < 0.62 ? ledsOn : r < 0.68 ? ledsAmber : ledsOff;
    }
  }
  for (const [i, s] of screens.entries()) (s.material as THREE.MeshStandardMaterial).emissiveIntensity = 0.75 + Math.sin(t / 700 + i) * 0.1;
  renderer.render(scene, cam);
  for (const tg of tags) {
    v.copy(tg.at).project(cam);
    tg.el.style.left = `${((v.x + 1) / 2) * innerWidth}px`;
    tg.el.style.top = `${((1 - v.y) / 2) * innerHeight}px`;
  }
}
requestAnimationFrame(frame);
