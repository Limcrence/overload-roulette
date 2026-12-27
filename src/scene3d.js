import * as THREE from '../vendor/three.module.js';
import { ITEMS } from './gameData.js';

function lerp(a, b, t) {
  return a + (b - a) * t;
}

export class RouletteScene3D {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.cb = callbacks;
    this.clock = new THREE.Clock();
    this.elapsed = 0;

    // Interaction state
    this.mouseNDC = new THREE.Vector2(0, 0);
    this.mouseScreen = { x: 0, y: 0 };
    this.raycaster = new THREE.Raycaster();
    this.playerItemMeshes = [];
    this.dealerItemMeshes = [];
    this.hoveredItem = null; // { owner, index, id }
    this.hoveredTarget = null; // 'dealer' | null
    this.canInteract = false;
    this.hijackMode = false;

    // Camera choreography
    this.camPos = new THREE.Vector3(0, 3.1, 5.25);
    this.camTarget = new THREE.Vector3(0, 0.72, -0.55);
    this.camDesiredPos = this.camPos.clone();
    this.camDesiredTarget = this.camTarget.clone();
    this.shakeIntensity = 0;

    // Gun choreography
    this.gunPose = 'table'; // 'table' | 'load' | 'aimDealer' | 'aimSelf' | 'dealerAimPlayer' | 'dealerAimSelf'
    this.gunRecoil = 0;
    this.cylinderSpinVel = 0;
    this.overclockVisual = false;

    // Dealer choreography
    this.dealerHitTimer = 0;
    this.dealerEmpLocked = false;
    this.dealerAggro = 0;

    // Dynamic FX pools
    this.particles = [];
    this.lightningBolts = [];
    this.displayShells = [];
    this.ejectedShells = [];

    this._initRenderer();
    this._initScene();
    this._initLights();
    this._buildRoomAndTable();
    this._buildDealer();
    this._buildGun();
    this._buildDust();
    this._bindEvents();
    this._onResize();
    this._animate();
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
  }

  _initScene() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x04060c);
    this.scene.fog = new THREE.FogExp2(0x04060c, 0.058);

    this.camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.1, 50);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camTarget);
  }

  _initLights() {
    const hemi = new THREE.HemisphereLight(0x284868, 0x090c14, 0.55);
    this.scene.add(hemi);

    // Swaying overhead lamp group
    this.lampGroup = new THREE.Group();
    this.lampGroup.position.set(0, 6.2, -0.3);
    this.scene.add(this.lampGroup);

    const cord = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, 1.5, 8),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 })
    );
    cord.position.y = -0.75;
    this.lampGroup.add(cord);

    const shade = new THREE.Mesh(
      new THREE.ConeGeometry(0.7, 0.42, 16, 1, true),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.85, roughness: 0.3, side: THREE.DoubleSide })
    );
    shade.position.y = -1.55;
    this.lampGroup.add(shade);

    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xe0f7ff })
    );
    bulb.position.y = -1.68;
    this.lampGroup.add(bulb);

    this.spotLight = new THREE.SpotLight(0xdaf4ff, 68, 22, Math.PI / 3.4, 0.62, 1.5);
    this.spotLight.position.set(0, -1.7, 0);
    this.spotLight.target.position.set(0, 0, -0.25);
    this.spotLight.castShadow = true;
    this.spotLight.shadow.mapSize.set(1024, 1024);
    this.spotLight.shadow.bias = -0.0005;
    this.lampGroup.add(this.spotLight);
    this.lampGroup.add(this.spotLight.target);

    // Subtle volumetric cone
    const volMat = new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.042,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const volCone = new THREE.Mesh(new THREE.ConeGeometry(2.65, 5.4, 24, 1, true), volMat);
    volCone.position.set(0, -4.35, 0);
    this.lampGroup.add(volCone);

    // Rim lights + dedicated Face & Table Key lights so metallic armor & gun gleam clearly
    this.cyanRim = new THREE.PointLight(0x38bdf8, 22, 16, 1.6);
    this.cyanRim.position.set(-3.8, 2.5, 2.0);
    this.scene.add(this.cyanRim);

    this.redRim = new THREE.PointLight(0xff2a55, 26, 16, 1.6);
    this.redRim.position.set(3.4, 2.6, -3.2);
    this.scene.add(this.redRim);

    // Front fill light aimed softly at Dealer mask & Pulse Cannon
    this.dealerKeyLight = new THREE.PointLight(0xcbe8ff, 16, 10, 1.5);
    this.dealerKeyLight.position.set(0, 2.35, 0.85);
    this.scene.add(this.dealerKeyLight);

    // Table gun accent light
    this.tableKeyLight = new THREE.PointLight(0x7dd3fc, 10, 8, 1.6);
    this.tableKeyLight.position.set(0, 1.5, 2.4);
    this.scene.add(this.tableKeyLight);

    // Muzzle / electric flash light
    this.flashLight = new THREE.PointLight(0xff4d6d, 0, 12, 1.5);
    this.flashLight.position.set(0, 1.3, 0);
    this.scene.add(this.flashLight);
  }

  _buildRoomAndTable() {
    // Dark tiled floor & industrial back wall
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(26, 26),
      new THREE.MeshStandardMaterial({ color: 0x070a12, roughness: 0.85, metalness: 0.25 })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.6;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x0a0f1c, roughness: 0.82, metalness: 0.3 });
    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(20, 12), wallMat);
    backWall.position.set(0, 3.6, -5.8);
    this.scene.add(backWall);

    // Industrial pillars in background
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x111827, metalness: 0.7, roughness: 0.45 });
    [-4.8, 4.8].forEach((px) => {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.65, 9, 0.8), pillarMat);
      p.position.set(px, 2.5, -4.6);
      this.scene.add(p);
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 6.5, 0.08),
        new THREE.MeshBasicMaterial({ color: px < 0 ? 0x0ea5e9 : 0xff2a55 })
      );
      strip.position.set(px + (px < 0 ? 0.34 : -0.34), 2.5, -4.18);
      this.scene.add(strip);
    });

    // Main Tactical Steel Table
    this.tableGroup = new THREE.Group();
    this.scene.add(this.tableGroup);

    const tableBase = new THREE.Mesh(
      new THREE.BoxGeometry(5.6, 0.28, 3.5),
      new THREE.MeshStandardMaterial({ color: 0x131b2b, metalness: 0.78, roughness: 0.35 })
    );
    tableBase.position.set(0, -0.14, 0);
    tableBase.receiveShadow = true;
    tableBase.castShadow = true;
    this.tableGroup.add(tableBase);

    // Inner obsidian emerald felt/glass play mat
    const matSurface = new THREE.Mesh(
      new THREE.BoxGeometry(5.1, 0.03, 3.0),
      new THREE.MeshStandardMaterial({ color: 0x0a1c22, metalness: 0.32, roughness: 0.48 })
    );
    matSurface.position.set(0, 0.016, 0);
    matSurface.receiveShadow = true;
    this.tableGroup.add(matSurface);

    // Subtle geometric grid lines on table
    const gridHelper = new THREE.GridHelper(4.8, 12, 0x164e63, 0x0e2c3a);
    gridHelper.position.set(0, 0.034, 0);
    gridHelper.scale.set(1, 1, 0.6);
    this.tableGroup.add(gridHelper);

    // Neon edge rails (react to turn color)
    this.railMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    const frontRail = new THREE.Mesh(new THREE.BoxGeometry(5.35, 0.045, 0.05), this.railMat);
    frontRail.position.set(0, 0.025, 1.56);
    const backRail = new THREE.Mesh(new THREE.BoxGeometry(5.35, 0.045, 0.05), this.railMat);
    backRail.position.set(0, 0.025, -1.56);
    this.tableGroup.add(frontRail, backRail);

    // Central recessed pedestal ring for the Pulse Cannon
    const padRing = new THREE.Mesh(
      new THREE.RingGeometry(0.62, 0.74, 32),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide, transparent: true, opacity: 0.45 })
    );
    padRing.rotation.x = -Math.PI / 2;
    padRing.position.set(0, 0.036, 0.05);
    this.tableGroup.add(padRing);
    this.padRing = padRing;

    // 8 recessed glowing pads for Player items (front) and Dealer items (back)
    this.playerSlotPositions = this._computeSlotPositions(1.06);
    this.dealerSlotPositions = this._computeSlotPositions(-1.02);

    const slotGeo = new THREE.RingGeometry(0.18, 0.22, 6);
    const pSlotMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.25, side: THREE.DoubleSide });
    const dSlotMat = new THREE.MeshBasicMaterial({ color: 0xff3b5c, transparent: true, opacity: 0.22, side: THREE.DoubleSide });
    this.playerSlotPositions.forEach((pos) => {
      const m = new THREE.Mesh(slotGeo, pSlotMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(pos.x, 0.035, pos.z);
      this.tableGroup.add(m);
    });
    this.dealerSlotPositions.forEach((pos) => {
      const m = new THREE.Mesh(slotGeo, dSlotMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(pos.x, 0.035, pos.z);
      this.tableGroup.add(m);
    });

    // Hover ring highlight
    this.hoverRing = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.3, 24),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9, side: THREE.DoubleSide })
    );
    this.hoverRing.rotation.x = -Math.PI / 2;
    this.hoverRing.position.y = 0.04;
    this.hoverRing.visible = false;
    this.scene.add(this.hoverRing);

    // Table legs
    const legGeo = new THREE.BoxGeometry(0.28, 1.5, 0.28);
    const legMat = new THREE.MeshStandardMaterial({ color: 0x0b1120, metalness: 0.8, roughness: 0.4 });
    [[-2.4, -1.4], [2.4, -1.4], [-2.4, 1.4], [2.4, 1.4]].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(legGeo, legMat);
      leg.position.set(lx, -0.9, lz);
      this.tableGroup.add(leg);
    });
  }

  _computeSlotPositions(z) {
    // 8 slots arranged cleanly across the table (4 left, 4 right with slight curve)
    const xs = [-2.18, -1.62, -1.06, -0.5, 0.5, 1.06, 1.62, 2.18];
    return xs.map((x) => new THREE.Vector3(x, 0.04, z));
  }

  _buildDealer() {
    this.dealerGroup = new THREE.Group();
    this.dealerGroup.position.set(0, -0.42, -2.55);
    this.scene.add(this.dealerGroup);

    const darkChrome = new THREE.MeshStandardMaterial({ color: 0x2c3a52, metalness: 0.58, roughness: 0.32 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a03c, metalness: 0.72, roughness: 0.28, emissive: 0x3b2608, emissiveIntensity: 0.45 });
    const armorMat = new THREE.MeshStandardMaterial({ color: 0x1d2738, metalness: 0.52, roughness: 0.38 });
    const trimGlowMat = new THREE.MeshStandardMaterial({ color: 0xff3b5c, emissive: 0xff3b5c, emissiveIntensity: 1.8, roughness: 0.2 });

    // Torso & shoulders
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.88, 1.65, 8), armorMat);
    torso.position.set(0, 0.78, 0);
    torso.castShadow = true;
    this.dealerGroup.add(torso);

    // Armored collar plate
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.075, 8, 16), brassMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, 1.52, 0.05);
    this.dealerGroup.add(collar);

    // Chest reactor core
    this.dealerCoreMat = new THREE.MeshStandardMaterial({
      color: 0xff2a55,
      emissive: 0xff2a55,
      emissiveIntensity: 2.3,
      roughness: 0.2,
    });
    const chestCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), this.dealerCoreMat);
    chestCore.position.set(0, 1.05, 0.68);
    this.dealerGroup.add(chestCore);
    this.dealerChestCore = chestCore;

    // Shoulders with emissive edge accent
    [-0.95, 0.95].forEach((sx) => {
      const shoulder = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.4, 0.64), darkChrome);
      shoulder.position.set(sx, 1.38, 0.06);
      shoulder.rotation.z = sx < 0 ? 0.24 : -0.24;
      shoulder.castShadow = true;
      this.dealerGroup.add(shoulder);

      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 0.66), brassMat);
      trim.position.set(sx, 1.58, 0.06);
      trim.rotation.z = sx < 0 ? 0.24 : -0.24;
      this.dealerGroup.add(trim);

      const led = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.035, 0.05), trimGlowMat);
      led.position.set(sx, 1.4, 0.39);
      led.rotation.z = sx < 0 ? 0.24 : -0.24;
      this.dealerGroup.add(led);
    });

    // Neck
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.28, 0.35, 10), darkChrome);
    neck.position.set(0, 1.68, 0.05);
    this.dealerGroup.add(neck);

    // Articulated Head + Geometric Cyber Mask
    this.dealerHead = new THREE.Group();
    this.dealerHead.position.set(0, 2.08, 0.14);
    this.dealerGroup.add(this.dealerHead);

    const skull = new THREE.Mesh(new THREE.DodecahedronGeometry(0.52, 0), darkChrome);
    skull.scale.set(0.95, 1.12, 0.98);
    skull.castShadow = true;
    this.dealerHead.add(skull);

    // Sculpted Geometric Obsidian-Titanium Faceplate
    const mask = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.88, 0.34), armorMat);
    mask.position.set(0, -0.02, 0.34);
    this.dealerHead.add(mask);

    // Brass geometric crest + side horns on helmet
    const crest = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.36, 4), brassMat);
    crest.position.set(0, 0.48, 0.45);
    crest.rotation.y = Math.PI / 4;
    this.dealerHead.add(crest);

    [-0.44, 0.44].forEach((hx) => {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.48, 0.28), brassMat);
      fin.position.set(hx, 0.18, 0.28);
      fin.rotation.z = hx < 0 ? 0.22 : -0.22;
      this.dealerHead.add(fin);
    });

    // Illuminated cyber jaw grille
    for (let j = 0; j < 3; j++) {
      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.32 - j * 0.06, 0.032, 0.04), brassMat);
      vent.position.set(0, -0.2 - j * 0.075, 0.52);
      this.dealerHead.add(vent);
    }

    // Visor slit
    const visor = new THREE.Mesh(
      new THREE.BoxGeometry(0.7, 0.22, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x05070c, metalness: 0.95, roughness: 0.08 })
    );
    visor.position.set(0, 0.09, 0.5);
    this.dealerHead.add(visor);

    // Glowing Optical Eyes
    this.eyeMat = new THREE.MeshStandardMaterial({
      color: 0xff2a55,
      emissive: 0xff2a55,
      emissiveIntensity: 3.6,
      roughness: 0.1,
    });
    this.leftEye = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.085, 0.06), this.eyeMat);
    this.leftEye.position.set(-0.18, 0.09, 0.54);
    this.rightEye = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.085, 0.06), this.eyeMat);
    this.rightEye.position.set(0.18, 0.09, 0.54);
    this.dealerHead.add(this.leftEye, this.rightEye);

    // Floating counter-rotating cyber halos behind head
    this.halo1 = new THREE.Mesh(
      new THREE.TorusGeometry(0.86, 0.028, 8, 36),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xd97706, emissiveIntensity: 1.4, metalness: 0.8, roughness: 0.2 })
    );
    this.halo1.position.set(0, 0.08, -0.22);
    this.dealerHead.add(this.halo1);

    this.halo2 = new THREE.Mesh(
      new THREE.TorusGeometry(1.04, 0.022, 6, 6),
      new THREE.MeshStandardMaterial({ color: 0xff3b5c, emissive: 0xff3b5c, emissiveIntensity: 1.7 })
    );
    this.halo2.position.set(0, 0.08, -0.32);
    this.dealerHead.add(this.halo2);

    // EMP lock shackles visual (hidden unless Dealer is EMP-locked)
    this.empRingsGroup = new THREE.Group();
    this.empRingsGroup.position.set(0, 1.35, 0.15);
    this.empRingsGroup.visible = false;
    const empMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.85, wireframe: false });
    const er1 = new THREE.Mesh(new THREE.TorusGeometry(1.18, 0.032, 8, 24), empMat);
    er1.rotation.x = Math.PI / 2.2;
    const er2 = new THREE.Mesh(new THREE.TorusGeometry(1.12, 0.025, 8, 24), empMat);
    er2.rotation.x = Math.PI / 1.75;
    er2.rotation.y = 0.4;
    this.empRingsGroup.add(er1, er2);
    this.dealerGroup.add(this.empRingsGroup);

    // Invisible big hitbox for clicking Dealer to aim/fire
    this.dealerHitbox = new THREE.Mesh(
      new THREE.BoxGeometry(2.3, 2.7, 1.5),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    this.dealerHitbox.position.set(0, 1.45, 0.1);
    this.dealerHitbox.userData = { target: 'dealer' };
    this.dealerGroup.add(this.dealerHitbox);
  }

  _buildGun() {
    this.gunPivot = new THREE.Group();
    this.gunPivot.position.set(0, 0.24, 0.06);
    this.scene.add(this.gunPivot);

    this.gunMesh = new THREE.Group();
    this.gunPivot.add(this.gunMesh);

    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.65, roughness: 0.28 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.82, roughness: 0.2 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xf0b443, metalness: 0.72, roughness: 0.26, emissive: 0x3d2605, emissiveIntensity: 0.35 });
    this.gunGlowMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x22d3ee,
      emissiveIntensity: 2.2,
      roughness: 0.15,
    });

    // Forward direction of gun is -Z (pointing toward Dealer at z = -2.55)
    // Receiver body
    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.72), bodyMat);
    receiver.castShadow = true;
    this.gunMesh.add(receiver);

    // Twin heavy railgun barrels
    [-0.07, 0.07].forEach((bx) => {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.11, 0.95), chromeMat);
      rail.position.set(bx, 0.04, -0.76);
      rail.castShadow = true;
      this.gunMesh.add(rail);
    });

    // Inner glowing energy core conduit between rails
    const conduit = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.92, 12), this.gunGlowMat);
    conduit.rotation.x = Math.PI / 2;
    conduit.position.set(0, 0.04, -0.76);
    this.gunMesh.add(conduit);

    // Cooling fins along barrel
    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.16, 0.035), bodyMat);
      fin.position.set(0, 0.04, -0.45 - i * 0.18);
      this.gunMesh.add(fin);
    }

    // Rotating 6-chamber cylinder
    this.cylinderGroup = new THREE.Group();
    this.cylinderGroup.position.set(0, 0.03, -0.05);
    const cylCore = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.34, 18), brassMat);
    cylCore.rotation.x = Math.PI / 2;
    this.cylinderGroup.add(cylCore);
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const slot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.035, 0.36, 10),
        new THREE.MeshStandardMaterial({ color: 0x090d16, metalness: 0.7, roughness: 0.4 })
      );
      slot.rotation.x = Math.PI / 2;
      slot.position.set(Math.cos(ang) * 0.088, Math.sin(ang) * 0.088, 0);
      this.cylinderGroup.add(slot);
    }
    this.gunMesh.add(this.cylinderGroup);

    // Ergonomic angled grip
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.42, 0.2), bodyMat);
    grip.position.set(0, -0.24, 0.28);
    grip.rotation.x = 0.28;
    grip.castShadow = true;
    this.gunMesh.add(grip);

    // Muzzle tip ring
    const muzzle = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.022, 8, 18), this.gunGlowMat);
    muzzle.position.set(0, 0.04, -1.24);
    this.gunMesh.add(muzzle);

    // Overclock amber rings (visible when overclocked!)
    this.overclockGroup = new THREE.Group();
    this.overclockGroup.visible = false;
    const ocMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.9 });
    for (let i = 0; i < 3; i++) {
      const r = new THREE.Mesh(new THREE.TorusGeometry(0.18 + i * 0.025, 0.015, 6, 20), ocMat);
      r.position.set(0, 0.04, -0.52 - i * 0.28);
      this.overclockGroup.add(r);
    }
    this.gunMesh.add(this.overclockGroup);

    // Laser sight beam
    const laserGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0.04, -1.24),
      new THREE.Vector3(0, 0.04, -4.6),
    ]);
    this.laserLine = new THREE.Line(
      laserGeo,
      new THREE.LineBasicMaterial({ color: 0xff2a55, transparent: true, opacity: 0.65 })
    );
    this.laserLine.visible = false;
    this.gunMesh.add(this.laserLine);
  }

  _buildDust() {
    const count = 110;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 9;
      positions[i * 3 + 1] = Math.random() * 5.2;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 8;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: 0x93c5fd,
      size: 0.045,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(geo, mat);
    this.scene.add(this.dustPoints);
  }

  // Distinct procedural 3D item meshes
  _createItemMesh(itemId) {
    const g = new THREE.Group();
    const def = ITEMS[itemId];
    const col = def ? def.color : 0x38bdf8;
    const glowMat = new THREE.MeshStandardMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: 1.35,
      roughness: 0.22,
      metalness: 0.45,
    });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.88, roughness: 0.26 });
    const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a348, metalness: 0.85, roughness: 0.28 });

    if (itemId === 'scanner') {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.028, 10, 20), brassMat);
      ring.position.y = 0.19;
      const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.125, 0.03, 18), glowMat);
      lens.rotation.x = Math.PI / 2;
      lens.position.y = 0.19;
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.14, 10), metalMat);
      handle.position.y = 0.06;
      g.add(ring, lens, handle);
    } else if (itemId === 'overclock') {
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.3, 12), glowMat);
      core.position.y = 0.17;
      for (let i = 0; i < 3; i++) {
        const coil = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.02, 8, 18), brassMat);
        coil.rotation.x = Math.PI / 2;
        coil.position.y = 0.08 + i * 0.09;
        g.add(coil);
      }
      g.add(core);
    } else if (itemId === 'ejector') {
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.16), metalMat);
      base.position.y = 0.07;
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.2, 10), glowMat);
      rod.position.y = 0.2;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.14), brassMat);
      cap.position.y = 0.31;
      g.add(base, rod, cap);
    } else if (itemId === 'emp') {
      const r1 = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.026, 8, 18), glowMat);
      r1.rotation.x = Math.PI / 2;
      r1.position.set(-0.08, 0.09, 0);
      const r2 = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.026, 8, 18), glowMat);
      r2.rotation.x = Math.PI / 2;
      r2.position.set(0.08, 0.15, 0);
      const link = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.03, 0.05), metalMat);
      link.position.set(0, 0.12, 0);
      g.add(r1, r2, link);
    } else if (itemId === 'coolant') {
      const vial = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.26, 14), glowMat);
      vial.position.y = 0.16;
      const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.108, 0.108, 0.055, 14), metalMat);
      capTop.position.y = 0.31;
      const capBot = new THREE.Mesh(new THREE.CylinderGeometry(0.108, 0.108, 0.05, 14), metalMat);
      capBot.position.y = 0.03;
      g.add(vial, capTop, capBot);
    } else if (itemId === 'inverter') {
      const prism = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), glowMat);
      prism.position.y = 0.2;
      const frame = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.018, 8, 16), brassMat);
      frame.position.y = 0.2;
      frame.rotation.y = Math.PI / 4;
      const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.05, 8), metalMat);
      stand.position.y = 0.03;
      g.add(prism, frame, stand);
    } else if (itemId === 'hijack') {
      const palm = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.08, 8), metalMat);
      palm.position.y = 0.06;
      for (let i = 0; i < 3; i++) {
        const ang = (i / 3) * Math.PI * 2;
        const claw = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.24, 6), glowMat);
        claw.position.set(Math.cos(ang) * 0.08, 0.2, Math.sin(ang) * 0.08);
        claw.rotation.z = -Math.cos(ang) * 0.32;
        claw.rotation.x = Math.sin(ang) * 0.32;
        g.add(claw);
      }
      g.add(palm);
    } else {
      // gambleChip
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.05, 8), brassMat);
      disc.position.y = 0.16;
      disc.rotation.x = Math.PI / 2.6;
      const inlay = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.062, 8), glowMat);
      inlay.position.y = 0.16;
      inlay.rotation.x = Math.PI / 2.6;
      g.add(disc, inlay);
    }

    // Generous invisible click sphere
    const hit = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 8, 8),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hit.position.y = 0.16;
    g.add(hit);
    return g;
  }

  syncItems(playerItems, dealerItems) {
    // Clear existing
    this.playerItemMeshes.forEach((m) => this.scene.remove(m));
    this.dealerItemMeshes.forEach((m) => this.scene.remove(m));
    this.playerItemMeshes = [];
    this.dealerItemMeshes = [];

    playerItems.forEach((id, idx) => {
      if (idx >= this.playerSlotPositions.length) return;
      const mesh = this._createItemMesh(id);
      const pos = this.playerSlotPositions[idx];
      mesh.position.copy(pos);
      mesh.userData = { owner: 'player', index: idx, id, baseY: pos.y };
      mesh.traverse((child) => {
        child.userData = mesh.userData;
      });
      this.scene.add(mesh);
      this.playerItemMeshes.push(mesh);
    });

    dealerItems.forEach((id, idx) => {
      if (idx >= this.dealerSlotPositions.length) return;
      const mesh = this._createItemMesh(id);
      const pos = this.dealerSlotPositions[idx];
      mesh.position.copy(pos);
      mesh.userData = { owner: 'dealer', index: idx, id, baseY: pos.y };
      mesh.traverse((child) => {
        child.userData = mesh.userData;
      });
      this.scene.add(mesh);
      this.dealerItemMeshes.push(mesh);
    });
  }

  highlightPlayerSlot(index) {
    if (index === null || index === undefined) {
      if (this.hoveredItem && this.hoveredItem.owner === 'player') {
        this.hoveredItem = null;
      }
      return;
    }
    const mesh = this.playerItemMeshes[index];
    if (mesh) {
      this.hoveredItem = mesh.userData;
    }
  }

  setTurnTheme(isPlayerTurn) {
    const col = this.overclockVisual ? 0xf59e0b : (isPlayerTurn ? 0x22d3ee : 0xff3b5c);
    this.railMat.color.setHex(col);
    this.railMat.emissive.setHex(col);
    this.padRing.material.color.setHex(col);
    this.dealerAggro = isPlayerTurn ? 0 : 1;
  }

  setOverclock(active) {
    this.overclockVisual = !!active;
    this.overclockGroup.visible = this.overclockVisual;
    const c = this.overclockVisual ? 0xf59e0b : 0x22d3ee;
    this.gunGlowMat.color.setHex(c);
    this.gunGlowMat.emissive.setHex(c);
  }

  setDealerEmpLocked(locked) {
    this.dealerEmpLocked = !!locked;
    this.empRingsGroup.visible = this.dealerEmpLocked;
    const ec = this.dealerEmpLocked ? 0x22d3ee : 0xff2a55;
    this.eyeMat.color.setHex(ec);
    this.eyeMat.emissive.setHex(ec);
  }

  setGunPose(pose) {
    this.gunPose = pose;
    this.laserLine.visible = (pose === 'aimDealer' || pose === 'dealerAimPlayer');
    if (pose === 'aimDealer') {
      this.camDesiredPos.set(0.25, 2.75, 4.7);
      this.camDesiredTarget.set(0, 1.35, -1.7);
    } else if (pose === 'aimSelf') {
      this.camDesiredPos.set(0, 2.55, 4.35);
      this.camDesiredTarget.set(0, 1.15, 0.9);
    } else if (pose === 'dealerAimPlayer') {
      this.camDesiredPos.set(0, 2.68, 4.65);
      this.camDesiredTarget.set(0, 1.4, -1.4);
    } else if (pose === 'dealerAimSelf') {
      this.camDesiredPos.set(-0.25, 2.85, 4.95);
      this.camDesiredTarget.set(0, 1.55, -2.1);
    } else if (pose === 'load') {
      this.camDesiredPos.set(0, 3.4, 4.65);
      this.camDesiredTarget.set(0, 0.35, -0.1);
    } else {
      this._resetBaseCamera();
    }
  }

  _resetBaseCamera() {
    const aspect = window.innerWidth / Math.max(1, window.innerHeight);
    if (aspect < 0.85) {
      // Portrait mobile framing: keeps Dealer mask clearly below top HUD + all tabletop items visible
      this.camDesiredPos.set(0, 3.85, 7.25);
      this.camDesiredTarget.set(0, 0.95, -0.6);
    } else if (aspect < 1.2) {
      this.camDesiredPos.set(0, 3.25, 6.05);
      this.camDesiredTarget.set(0, 0.98, -0.65);
    } else {
      this.camDesiredPos.set(0, 2.85, 5.55);
      this.camDesiredTarget.set(0, 1.02, -0.75);
    }
  }

  // Visual 3D Energy Cores drop onto table during load, then fly into cannon!
  showLoadShells(liveCount, blankCount) {
    this.clearDisplayShells();
    const total = liveCount + blankCount;
    const types = [];
    for (let i = 0; i < liveCount; i++) types.push(true);
    for (let i = 0; i < blankCount; i++) types.push(false);
    const spacing = Math.min(0.42, 2.6 / Math.max(1, total));
    const startX = -((total - 1) * spacing) / 2;

    types.forEach((isLive, idx) => {
      const shell = this._createShellMesh(isLive);
      shell.position.set(startX + idx * spacing, 1.4 + idx * 0.12, 0.56);
      shell.userData = {
        targetX: startX + idx * spacing,
        targetY: 0.14,
        targetZ: 0.56,
        phase: 'drop',
        delay: idx * 0.08,
        timer: 0,
      };
      this.scene.add(shell);
      this.displayShells.push(shell);
    });
  }

  vacuumLoadShellsIntoGun() {
    this.cylinderSpinVel = 16;
    this.displayShells.forEach((s, idx) => {
      s.userData.phase = 'load';
      s.userData.delay = idx * 0.05;
      s.userData.timer = 0;
    });
  }

  clearDisplayShells() {
    this.displayShells.forEach((s) => this.scene.remove(s));
    this.displayShells = [];
  }

  _createShellMesh(isLive) {
    const g = new THREE.Group();
    const col = isLive ? 0xff2a55 : 0x22d3ee;
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.072, 0.072, 0.25, 14),
      new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 1.85,
        roughness: 0.2,
        metalness: 0.3,
      })
    );
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(0.078, 0.078, 0.06, 14),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.92, roughness: 0.2 })
    );
    cap.position.y = -0.12;
    g.add(body, cap);
    g.rotation.z = Math.PI / 2;
    return g;
  }

  spawnEjectedShell(isLive) {
    const s = this._createShellMesh(isLive);
    s.position.copy(this.gunPivot.position).add(new THREE.Vector3(0.25, 0.15, 0));
    s.userData = {
      vx: 1.8 + Math.random() * 1.1,
      vy: 2.3 + Math.random() * 0.7,
      vz: (Math.random() - 0.5) * 1.4,
      rx: Math.random() * 10,
      rz: Math.random() * 10,
      life: 1.6,
    };
    this.scene.add(s);
    this.ejectedShells.push(s);
  }

  triggerFireEffect(target, isLive, isOverclocked = false) {
    this.gunRecoil = isLive ? (isOverclocked ? 0.55 : 0.36) : 0.12;
    this.cylinderSpinVel = 9;

    const muzzleWorld = new THREE.Vector3(0, 0.04, -1.25).applyMatrix4(this.gunMesh.matrixWorld);
    const hitPos = target === 'dealer'
      ? new THREE.Vector3(0, 1.7, -2.1)
      : new THREE.Vector3(0, 2.35, 3.4);

    if (isLive) {
      this.shakeIntensity = isOverclocked ? 0.42 : 0.26;
      this.flashLight.color.setHex(isOverclocked ? 0xf59e0b : 0xff3b5c);
      this.flashLight.position.copy(muzzleWorld);
      this.flashLight.intensity = isOverclocked ? 85 : 55;
      if (target === 'dealer') {
        this.dealerHitTimer = 0.55;
      }
      // Jagged 3D lightning arcs
      const strands = isOverclocked ? 5 : 3;
      for (let i = 0; i < strands; i++) {
        this._spawnLightning(muzzleWorld, hitPos, isOverclocked ? 0xfbbf24 : 0xff4d6d);
      }
      this._spawnParticles(hitPos, isOverclocked ? 52 : 34, isOverclocked ? 0xfbbf24 : 0xff3b5c, 4.8);
      this._spawnParticles(muzzleWorld, 16, 0x38bdf8, 3.2);
    } else {
      this.shakeIntensity = 0.04;
      this._spawnParticles(muzzleWorld, 16, 0x67e8f9, 1.4);
    }
  }

  triggerPulseBurst(colorHex = 0x22d3ee, origin = null) {
    const pos = origin || this.gunPivot.position.clone().add(new THREE.Vector3(0, 0.25, 0));
    this._spawnParticles(pos, 22, colorHex, 2.6);
    this.flashLight.color.setHex(colorHex);
    this.flashLight.position.copy(pos);
    this.flashLight.intensity = 28;
  }

  _spawnLightning(from, to, colorHex) {
    const segs = 9;
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const p = new THREE.Vector3().lerpVectors(from, to, t);
      if (i > 0 && i < segs) {
        p.x += (Math.random() - 0.5) * 0.42;
        p.y += (Math.random() - 0.5) * 0.42;
        p.z += (Math.random() - 0.5) * 0.3;
      }
      pts.push(p);
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const mat = new THREE.LineBasicMaterial({ color: colorHex, transparent: true, opacity: 1 });
    const line = new THREE.Line(geo, mat);
    line.userData = { life: 0.22, maxLife: 0.22 };
    this.scene.add(line);
    this.lightningBolts.push(line);
  }

  _spawnParticles(origin, count, colorHex, speed) {
    const geo = new THREE.BoxGeometry(0.055, 0.055, 0.055);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 1 });
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(origin);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI;
      const spd = (0.35 + Math.random() * 0.85) * speed;
      m.userData = {
        vx: Math.sin(phi) * Math.cos(theta) * spd,
        vy: Math.abs(Math.cos(phi)) * spd * 0.8 + 0.8,
        vz: Math.sin(phi) * Math.sin(theta) * spd,
        life: 0.45 + Math.random() * 0.45,
        maxLife: 0.9,
      };
      this.scene.add(m);
      this.particles.push(m);
    }
  }

  _bindEvents() {
    window.addEventListener('resize', () => this._onResize());

    this.canvas.addEventListener('pointermove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.mouseScreen.x = e.clientX;
      this.mouseScreen.y = e.clientY;
      this.mouseNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.mouseNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this._updateRaycast();
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      this.mouseScreen.x = e.clientX;
      this.mouseScreen.y = e.clientY;
      this.mouseNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.mouseNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this._updateRaycast();

      if (!this.canInteract) return;
      if (this.hijackMode) {
        if (this.hoveredItem && this.hoveredItem.owner === 'dealer') {
          this.cb.onClickDealerItem?.(this.hoveredItem.index);
        }
        return;
      }
      if (this.hoveredItem && this.hoveredItem.owner === 'player') {
        this.cb.onClickPlayerItem?.(this.hoveredItem.index);
      } else if (this.hoveredTarget === 'dealer') {
        this.cb.onClickDealerTarget?.();
      }
    });
  }

  _updateRaycast() {
    this.raycaster.setFromCamera(this.mouseNDC, this.camera);
    const prevKey = this.hoveredItem ? `${this.hoveredItem.owner}_${this.hoveredItem.index}` : null;

    let foundItem = null;
    let foundTarget = null;

    if (this.hijackMode) {
      const hits = this.raycaster.intersectObjects(this.dealerItemMeshes, true);
      if (hits.length > 0 && hits[0].object.userData?.owner === 'dealer') {
        foundItem = hits[0].object.userData;
      }
    } else if (this.canInteract) {
      const pHits = this.raycaster.intersectObjects(this.playerItemMeshes, true);
      if (pHits.length > 0 && pHits[0].object.userData?.owner === 'player') {
        foundItem = pHits[0].object.userData;
      } else {
        const dItemHits = this.raycaster.intersectObjects(this.dealerItemMeshes, true);
        if (dItemHits.length > 0 && dItemHits[0].object.userData?.owner === 'dealer') {
          foundItem = dItemHits[0].object.userData;
        } else {
          const dHits = this.raycaster.intersectObject(this.dealerHitbox, false);
          if (dHits.length > 0) foundTarget = 'dealer';
        }
      }
    }

    this.hoveredItem = foundItem;
    this.hoveredTarget = foundTarget;
    this.canvas.style.cursor = (foundItem && (foundItem.owner === 'player' || this.hijackMode)) || foundTarget === 'dealer'
      ? 'pointer'
      : 'default';

    const nextKey = foundItem ? `${foundItem.owner}_${foundItem.index}` : null;
    if (nextKey !== prevKey || foundItem) {
      this.cb.onHoverChange?.(foundItem, this.mouseScreen, nextKey !== prevKey);
    }
  }

  _onResize() {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    if (this.gunPose === 'table') this._resetBaseCamera();
  }

  _animate() {
    requestAnimationFrame(() => this._animate());
    const dt = Math.min(0.05, this.clock.getDelta());
    this.elapsed += dt;
    const t = this.elapsed;

    // 1. Swaying overhead lamp
    this.lampGroup.rotation.z = Math.sin(t * 0.72) * 0.045;
    this.lampGroup.rotation.x = Math.cos(t * 0.53) * 0.028;

    // 2. Cyber Dealer breathing, eye tracking, halos & hit snap
    this.dealerGroup.position.y = -0.42 + Math.sin(t * 1.9) * 0.035;
    this.dealerChestCore.rotation.y += dt * 1.4;
    this.halo1.rotation.z += dt * (this.dealerAggro ? 2.2 : 0.75);
    this.halo2.rotation.z -= dt * (this.dealerAggro ? 2.8 : 0.55);

    if (this.dealerEmpLocked) {
      this.empRingsGroup.rotation.y += dt * 2.4;
    }

    let headYaw = this.mouseNDC.x * 0.34;
    let headPitch = -this.mouseNDC.y * 0.16 + 0.08;
    if (this.dealerHitTimer > 0) {
      this.dealerHitTimer = Math.max(0, this.dealerHitTimer - dt);
      headPitch -= Math.sin(this.dealerHitTimer * 18) * 0.45;
      headYaw += (Math.random() - 0.5) * 0.25;
      this.eyeMat.emissiveIntensity = Math.random() > 0.4 ? 5.0 : 0.3;
    } else {
      this.eyeMat.emissiveIntensity = 2.6 + Math.sin(t * 5) * 0.5 + (this.hoveredTarget === 'dealer' ? 1.8 : 0);
    }
    this.dealerHead.rotation.y = lerp(this.dealerHead.rotation.y, headYaw, dt * 6);
    this.dealerHead.rotation.x = lerp(this.dealerHead.rotation.x, headPitch, dt * 6);

    // 3. Pulse Cannon pose & recoil choreography
    const targetGunPos = new THREE.Vector3(0, 0.24, 0.06);
    const targetGunRot = new THREE.Euler(0, 0.25, 0);

    if (this.gunPose === 'table') {
      targetGunPos.set(0, 0.25 + Math.sin(t * 2.1) * 0.03, 0.06);
      targetGunRot.set(0, Math.sin(t * 0.55) * 0.22 + 0.28, 0);
    } else if (this.gunPose === 'load') {
      targetGunPos.set(0, 0.62, 0.0);
      targetGunRot.set(0.18, 0.55, 0.1);
    } else if (this.gunPose === 'aimDealer') {
      targetGunPos.set(0, 1.05, 1.25);
      targetGunRot.set(0.18, 0, 0);
    } else if (this.gunPose === 'aimSelf') {
      targetGunPos.set(0, 1.38, 2.15);
      targetGunRot.set(-0.12, Math.PI, 0);
    } else if (this.gunPose === 'dealerAimPlayer') {
      targetGunPos.set(0, 1.32, -0.75);
      targetGunRot.set(-0.08, Math.PI, 0);
    } else if (this.gunPose === 'dealerAimSelf') {
      targetGunPos.set(0, 1.55, -1.05);
      targetGunRot.set(0.18, 0, 0);
    }

    this.gunPivot.position.lerp(targetGunPos, dt * 7.5);
    this.gunPivot.rotation.x = lerp(this.gunPivot.rotation.x, targetGunRot.x, dt * 8);
    this.gunPivot.rotation.y = lerp(this.gunPivot.rotation.y, targetGunRot.y, dt * 8);
    this.gunPivot.rotation.z = lerp(this.gunPivot.rotation.z, targetGunRot.z, dt * 8);

    // Recoil kick along local +Z
    this.gunRecoil = lerp(this.gunRecoil, 0, dt * 10);
    this.gunMesh.position.z = this.gunRecoil;
    this.gunMesh.rotation.x = this.gunRecoil * 0.55;

    if (this.cylinderSpinVel > 0.05) {
      this.cylinderGroup.rotation.z += this.cylinderSpinVel * dt;
      this.cylinderSpinVel = lerp(this.cylinderSpinVel, 0, dt * 4);
    }
    if (this.overclockVisual) {
      this.overclockGroup.rotation.z += dt * 4.5;
    }

    // 4. Tabletop 3D Item animations & hover glow
    let showHoverRing = false;
    this.playerItemMeshes.forEach((m) => {
      const isHov = this.hoveredItem && this.hoveredItem.owner === 'player' && this.hoveredItem.index === m.userData.index;
      const goalY = m.userData.baseY + (isHov ? 0.17 : 0);
      m.position.y = lerp(m.position.y, goalY, dt * 12);
      m.rotation.y += dt * (isHov ? 2.6 : 0.45);
      if (isHov) {
        this.hoverRing.position.set(m.position.x, 0.042, m.position.z);
        this.hoverRing.material.color.setHex(0x38bdf8);
        showHoverRing = true;
      }
    });

    this.dealerItemMeshes.forEach((m) => {
      const isHov = this.hoveredItem && this.hoveredItem.owner === 'dealer' && this.hoveredItem.index === m.userData.index;
      const lift = this.hijackMode ? 0.12 + Math.sin(t * 6 + m.userData.index) * 0.04 : 0;
      m.position.y = lerp(m.position.y, m.userData.baseY + lift + (isHov ? 0.14 : 0), dt * 11);
      m.rotation.y += dt * (this.hijackMode ? 2.4 : 0.35);
      if (isHov) {
        this.hoverRing.position.set(m.position.x, 0.042, m.position.z);
        this.hoverRing.material.color.setHex(this.hijackMode ? 0xe879f9 : 0xff3b5c);
        showHoverRing = true;
      }
    });
    this.hoverRing.visible = showHoverRing;

    // 5. Loading shells animation
    for (let i = this.displayShells.length - 1; i >= 0; i--) {
      const s = this.displayShells[i];
      const u = s.userData;
      u.timer += dt;
      if (u.timer < u.delay) continue;
      if (u.phase === 'drop') {
        s.position.y = lerp(s.position.y, u.targetY, dt * 11);
        s.rotation.y += dt * 2;
      } else if (u.phase === 'load') {
        s.position.lerp(this.gunPivot.position, dt * 12);
        s.scale.multiplyScalar(0.88);
        if (s.position.distanceTo(this.gunPivot.position) < 0.2 || s.scale.x < 0.12) {
          this.scene.remove(s);
          this.displayShells.splice(i, 1);
        }
      }
    }

    // 6. Ejected shells physics
    for (let i = this.ejectedShells.length - 1; i >= 0; i--) {
      const s = this.ejectedShells[i];
      const u = s.userData;
      u.vy -= 9.5 * dt;
      s.position.x += u.vx * dt;
      s.position.y += u.vy * dt;
      s.position.z += u.vz * dt;
      s.rotation.x += u.rx * dt;
      s.rotation.z += u.rz * dt;
      if (s.position.y < 0.1) {
        s.position.y = 0.1;
        u.vy *= -0.45;
        u.vx *= 0.72;
        u.vz *= 0.72;
      }
      u.life -= dt;
      if (u.life <= 0) {
        this.scene.remove(s);
        this.ejectedShells.splice(i, 1);
      }
    }

    // 7. Sparks & Lightning
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      const u = p.userData;
      u.vy -= 7.8 * dt;
      p.position.x += u.vx * dt;
      p.position.y += u.vy * dt;
      p.position.z += u.vz * dt;
      u.life -= dt;
      p.material.opacity = Math.max(0, u.life / u.maxLife);
      p.scale.setScalar(Math.max(0.1, u.life / u.maxLife));
      if (u.life <= 0) {
        this.scene.remove(p);
        p.material.dispose();
        this.particles.splice(i, 1);
      }
    }

    for (let i = this.lightningBolts.length - 1; i >= 0; i--) {
      const b = this.lightningBolts[i];
      b.userData.life -= dt;
      b.material.opacity = Math.max(0, b.userData.life / b.userData.maxLife);
      if (b.userData.life <= 0) {
        this.scene.remove(b);
        b.geometry.dispose();
        b.material.dispose();
        this.lightningBolts.splice(i, 1);
      }
    }

    // Flash light decay
    if (this.flashLight.intensity > 0.1) {
      this.flashLight.intensity = lerp(this.flashLight.intensity, 0, dt * 14);
    } else {
      this.flashLight.intensity = 0;
    }

    // Drifting dust
    this.dustPoints.rotation.y = t * 0.03;

    // 8. Smooth Camera + subtle mouse parallax + trauma shake
    const parallaxX = this.mouseNDC.x * 0.18;
    const parallaxY = this.mouseNDC.y * 0.09;
    this.camPos.lerp(
      new THREE.Vector3(
        this.camDesiredPos.x + parallaxX,
        this.camDesiredPos.y + parallaxY,
        this.camDesiredPos.z
      ),
      dt * 5.2
    );
    this.camTarget.lerp(this.camDesiredTarget, dt * 6);

    let sx = 0, sy = 0;
    if (this.shakeIntensity > 0.005) {
      sx = (Math.random() - 0.5) * this.shakeIntensity;
      sy = (Math.random() - 0.5) * this.shakeIntensity;
      this.shakeIntensity = lerp(this.shakeIntensity, 0, dt * 11);
    } else {
      this.shakeIntensity = 0;
    }
    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    this.camera.lookAt(this.camTarget);

    this.renderer.render(this.scene, this.camera);
  }
}
