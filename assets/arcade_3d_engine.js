/**
 * STREET CLASSICS — TOP-25 APP (MONOPOLY GO! STYLE) 100% 3D ICONIC CITYSCAPE & BOARD ENGINE
 * Zero mixed 2D/3D flatness: WebGL renders the full 3D iconic street block, landmark architecture,
 * animated 3D cruisers, elevated trains, palm trees, water towers, hydrant geysers, and 3D tokens.
 * The 2D overlay canvas is 100% transparent outside the chalk board decals & slingshot aim lines.
 */
(function () {
  if (typeof THREE === 'undefined') {
    console.warn('[Asphalt3D] Three.js not found.');
    return;
  }

  const wrap = document.querySelector('.canvas-wrap');
  const canvas2d = document.getElementById('arcadeCanvas') || document.getElementById('skullyCanvas');
  if (!wrap || !canvas2d) return;

  // Enable transparency on the 2D overlay canvas so the 3D WebGL world shines through 100%!
  window.__ASPHALT_3D_ACTIVE = true;

  // Create primary WebGL 3D Viewport Canvas underneath the transparent 2D HUD/chalk layer
  const webglCanvas = document.createElement('canvas');
  webglCanvas.id = 'skully3dCanvas';
  webglCanvas.style.cssText = [
    'position:absolute',
    'inset:0',
    'width:100%',
    'height:100%',
    'display:block',
    'pointer-events:none',
    'z-index:1',
    'border-radius:14px'
  ].join(';');

  canvas2d.style.position = 'relative';
  canvas2d.style.zIndex = '2';
  canvas2d.style.background = 'transparent';
  wrap.insertBefore(webglCanvas, canvas2d);

  const W = 720, H = 448;
  const renderer = new THREE.WebGLRenderer({
    canvas: webglCanvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance'
  });
  renderer.setSize(W, H, false);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  if ('outputColorSpace' in renderer) {
    renderer.outputColorSpace = THREE.SRGBColorSpace;
  }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xFF7B39);
  scene.fog = new THREE.FogExp2(0xFF8C42, 0.00055);

  // Monopoly GO! / Toy-Box Diorama Camera: frames both the foreground playfield AND the iconic 3D street block behind it!
  const camera = new THREE.PerspectiveCamera(36, W / H, 1, 3500);
  const CAM_BASE = { x: 360, y: -275, z: 395 };
  const CAM_LOOK = new THREE.Vector3(360, 225, 42);
  camera.up.set(0, 0, 1);
  camera.position.set(CAM_BASE.x, CAM_BASE.y, CAM_BASE.z);
  camera.lookAt(CAM_LOOK);

  // Vivid Golden-Hour & Arcade Studio Lighting
  const hemiLight = new THREE.HemisphereLight(0xFFF3C4, 0x3D2352, 1.15);
  hemiLight.position.set(360, 250, 500);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xFFD166, 1.55);
  sunLight.position.set(110, -240, 520);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.width = 2048;
  sunLight.shadow.mapSize.height = 2048;
  sunLight.shadow.camera.near = 50;
  sunLight.shadow.camera.far = 1600;
  const d = 580;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);

  const rimLight = new THREE.DirectionalLight(0x00F5D4, 0.55);
  rimLight.position.set(680, 480, 260);
  scene.add(rimLight);

  const warmBounce = new THREE.PointLight(0xFF5400, 0.85, 900);
  warmBounce.position.set(360, 320, 95);
  scene.add(warmBounce);

  const to3D = (x2d, y2d) => ({ x: x2d, y: H - y2d });

  // Procedural noise bump/roughness texture for tactile stone & asphalt
  function makeAsphaltBumpTexture() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#363238';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 4000; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const v = 40 + Math.floor(Math.random() * 95);
      g.fillStyle = `rgb(${v},${v},${v})`;
      g.fillRect(x, y, 2, 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(10, 8);
    return tex;
  }
  const bumpTex = makeAsphaltBumpTexture();

  // Procedural vivid window grid texture for distant 3D skyline towers
  function makeSkylineWindowTex(bgHex, litHex1, litHex2) {
    const c = document.createElement('canvas');
    c.width = 128; c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = bgHex;
    g.fillRect(0, 0, 128, 256);
    for (let r = 0; r < 16; r++) {
      for (let col = 0; col < 6; col++) {
        const lit = ((r * 7 + col * 13) % 5) !== 0;
        g.fillStyle = lit ? ((r + col) % 2 === 0 ? litHex1 : litHex2) : '#1E1B2E';
        g.fillRect(10 + col * 18, 12 + r * 15, 11, 9);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }
  const skylineTex1 = makeSkylineWindowTex('#3B2D54', '#FFD166', '#FF9F1C');
  const skylineTex2 = makeSkylineWindowTex('#2B3A67', '#00F5D4', '#FFE066');

  // 3D Vintage Enamel Storefront & Landmark Sign Texture Helper
  function makeSignTexture(text, subtext, bgHex, borderHex, textHex) {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = bgHex;
    g.fillRect(0, 0, 512, 128);
    g.strokeStyle = borderHex;
    g.lineWidth = 10;
    g.strokeRect(6, 6, 500, 116);
    g.strokeStyle = '#1C1613';
    g.lineWidth = 3;
    g.strokeRect(14, 14, 484, 100);
    g.fillStyle = textHex;
    g.font = '900 42px "Fraunces", Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 256, subtext ? 48 : 64);
    if (subtext) {
      g.fillStyle = '#FFFDF9';
      g.font = '800 22px "Plus Jakarta Sans", sans-serif';
      g.fillText(subtext, 256, 94);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  function makeStoopBannerTex() {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 96;
    const g = c.getContext('2d');
    g.fillStyle = '#1E4329';
    g.fillRect(0, 0, 512, 96);
    g.strokeStyle = '#F4C430';
    g.lineWidth = 8;
    g.strokeRect(4, 4, 504, 88);
    g.fillStyle = '#FFFDF9';
    g.font = '900 30px "Fraunces", Georgia, serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('★ #228 BROWNSTONE STOOP ★', 256, 36);
    g.fillStyle = '#FDE694';
    g.font = '800 19px "Plus Jakarta Sans", sans-serif';
    g.fillText('WHIP AT 45° STEP NOSING FOR 3-SEWER HOME RUN', 256, 70);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }

  // =========================================================================
  // 1. FOREGROUND PLAYFIELD SLAB & 3D CURBSTONES
  // =========================================================================
  const worldGroup = new THREE.Group();
  scene.add(worldGroup);

  // Vivid Sunset Sky Backdrop Dome / Horizon Plane
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 512; skyCanvas.height = 512;
  const skyCtx = skyCanvas.getContext('2d');
  function updateSkyTexture(hoodKey) {
    const grad = skyCtx.createLinearGradient(0, 0, 0, 512);
    if (hoodKey === 'chicago') {
      grad.addColorStop(0, '#1D2B64');
      grad.addColorStop(0.45, '#F8CDDA');
      grad.addColorStop(0.75, '#FF6B6B');
      grad.addColorStop(1, '#FFD166');
    } else if (hoodKey === 'la') {
      grad.addColorStop(0, '#7B2CBF');
      grad.addColorStop(0.4, '#FF007F');
      grad.addColorStop(0.75, '#FF7B00');
      grad.addColorStop(1, '#FFEA00');
    } else if (hoodKey === 'pueblo') {
      grad.addColorStop(0, '#0077B6');
      grad.addColorStop(0.45, '#00B4D8');
      grad.addColorStop(0.78, '#FF9E00');
      grad.addColorStop(1, '#FFD166');
    } else {
      // Brooklyn '84 Block Party Golden Sunset
      grad.addColorStop(0, '#240046');
      grad.addColorStop(0.38, '#7B2CBF');
      grad.addColorStop(0.7, '#FF5400');
      grad.addColorStop(1, '#FFBD00');
    }
    skyCtx.fillStyle = grad;
    skyCtx.fillRect(0, 0, 512, 512);
    // Glowing Golden Sun Disc in upper sky
    const sunG = skyCtx.createRadialGradient(256, 320, 10, 256, 320, 150);
    sunG.addColorStop(0, 'rgba(255, 255, 220, 1)');
    sunG.addColorStop(0.35, 'rgba(255, 209, 102, 0.85)');
    sunG.addColorStop(1, 'rgba(255, 84, 0, 0)');
    skyCtx.fillStyle = sunG;
    skyCtx.fillRect(0, 0, 512, 512);
  }
  updateSkyTexture('brooklyn');
  const skyTex = new THREE.CanvasTexture(skyCanvas);
  const skyGeo = new THREE.PlaneGeometry(2600, 1100);
  const skyMat = new THREE.MeshBasicMaterial({ map: skyTex, depthWrite: false });
  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.rotation.x = Math.PI / 2;
  skyMesh.position.set(360, 880, 420);
  worldGroup.add(skyMesh);

  // Main Asphalt Playfield Slab (y: -40 to 395 in 3D space -> 2D y: 105 to 540)
  const asphaltGeo = new THREE.BoxGeometry(1400, 450, 18);
  const asphaltMat = new THREE.MeshStandardMaterial({
    color: 0x34323E,
    roughness: 0.78,
    metalness: 0.08,
    bumpMap: bumpTex,
    bumpScale: 1.6
  });
  const asphaltMesh = new THREE.Mesh(asphaltGeo, asphaltMat);
  asphaltMesh.position.set(360, 185, -9);
  asphaltMesh.receiveShadow = true;
  worldGroup.add(asphaltMesh);

  // TRUE 3D PERSPECTIVE CHALK COURT & PLAYFIELD PLANE (Eliminates 2D floating overlay!)
  const courtCanvas = document.createElement('canvas');
  courtCanvas.width = 720;
  courtCanvas.height = 448;
  const courtCtx = courtCanvas.getContext('2d');
  const courtTex = new THREE.CanvasTexture(courtCanvas);
  courtTex.anisotropy = 4;
  const courtPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(720, 448),
    new THREE.MeshStandardMaterial({
      map: courtTex,
      transparent: true,
      roughness: 0.68,
      metalness: 0.05,
      depthWrite: false
    })
  );
  courtPlane.position.set(360, 224, 0.6);
  courtPlane.receiveShadow = true;
  worldGroup.add(courtPlane);

  // 3D Cast-Iron Sewer Manhole Discs for Stoop Ball Mode (Embedded in the 3D Street!)
  const manholeGroup = new THREE.Group();
  worldGroup.add(manholeGroup);
  const sewerSpecs = [
    { x: 325, y: 388, col: 0x4A423D, rim: 0xC89D54 },
    { x: 445, y: 388, col: 0x5C3A21, rim: 0xF4C430 },
    { x: 565, y: 388, col: 0x8B261D, rim: 0xF4C430 }
  ];
  sewerSpecs.forEach(s => {
    const p3 = to3D(s.x, s.y);
    const mg = new THREE.Group();
    const outer = new THREE.Mesh(
      new THREE.CylinderGeometry(44, 46, 3.5, 28),
      new THREE.MeshStandardMaterial({ color: s.rim, metalness: 0.8, roughness: 0.25 })
    );
    outer.rotation.x = Math.PI / 2;
    outer.position.z = 1.8;
    const inner = new THREE.Mesh(
      new THREE.CylinderGeometry(37, 37, 4.2, 28),
      new THREE.MeshStandardMaterial({ color: s.col, roughness: 0.4, metalness: 0.4 })
    );
    inner.rotation.x = Math.PI / 2;
    inner.position.z = 2.2;
    mg.add(outer, inner);
    mg.position.set(p3.x, p3.y, 0);
    manholeGroup.add(mg);
  });

  function update3DCourtTexture(mode, t) {
    courtCtx.clearRect(0, 0, 720, 448);
    if (mode === 'skully' && typeof skullyBoxes !== 'undefined') {
      // Recessed 3D Chalk Court Apron baked onto the 3D street plane
      courtCtx.fillStyle = 'rgba(28, 22, 19, 0.38)';
      courtCtx.fillRect(38, 114, 720 - 76, 448 - 126);
      courtCtx.strokeStyle = '#FFFDF7';
      courtCtx.lineWidth = 5;
      courtCtx.strokeRect(42, 118, 720 - 84, 448 - 134);
      courtCtx.strokeStyle = '#F4C430';
      courtCtx.lineWidth = 2.2;
      courtCtx.strokeRect(48, 124, 720 - 96, 448 - 146);

      // Diagonal chalk struts
      courtCtx.strokeStyle = 'rgba(255, 253, 247, 0.82)';
      courtCtx.lineWidth = 3;
      courtCtx.beginPath();
      courtCtx.moveTo(42, 118); courtCtx.lineTo(720 - 42, 448 - 16);
      courtCtx.moveTo(720 - 42, 118); courtCtx.lineTo(42, 448 - 16);
      courtCtx.stroke();

      courtCtx.save();
      courtCtx.setLineDash([8, 6]);
      courtCtx.strokeStyle = '#FDE694';
      courtCtx.lineWidth = 2.8;
      courtCtx.strokeRect(205, 202, 310, 148);
      courtCtx.restore();

      const tgtNum = (typeof skullyCap !== 'undefined') ? skullyCap.target : 1;
      skullyBoxes.forEach(b => {
        const isTarget = (b.num === tgtNum);
        const isSkull = (b.num === 13);
        courtCtx.fillStyle = isTarget
          ? 'rgba(244, 196, 48, 0.62)'
          : (isSkull ? 'rgba(217, 56, 30, 0.58)' : 'rgba(28, 22, 19, 0.78)');
        courtCtx.strokeStyle = isTarget ? '#FFFDF9' : (isSkull ? '#F4C430' : '#FFFDF7');
        courtCtx.lineWidth = isTarget ? 4.5 : 3;
        courtCtx.fillRect(b.x - 24, b.y - 22, 48, 44);
        courtCtx.strokeRect(b.x - 24, b.y - 22, 48, 44);

        if (isTarget) {
          const pulse = 29 + Math.sin(t * 8) * 4;
          courtCtx.strokeStyle = '#D9381E';
          courtCtx.lineWidth = 3.5;
          courtCtx.strokeRect(b.x - pulse, b.y - pulse + 2, pulse * 2, (pulse - 2) * 2);
        }

        courtCtx.fillStyle = isTarget ? '#1C1613' : '#FFFDF9';
        courtCtx.font = '800 16px "JetBrains Mono", monospace';
        courtCtx.textAlign = 'center';
        courtCtx.textBaseline = 'middle';
        courtCtx.fillText(isSkull ? '☠13' : String(b.num), b.x, b.y + 1);
      });
    } else if (mode === 'foursquare') {
      const midX = 360, midY = 276;
      courtCtx.fillStyle = 'rgba(27, 138, 90, 0.34)';
      courtCtx.fillRect(68, 122, midX - 68, midY - 122);
      courtCtx.fillStyle = 'rgba(244, 196, 48, 0.42)';
      courtCtx.fillRect(midX, 122, midX - 68, midY - 122);
      courtCtx.fillStyle = 'rgba(217, 56, 30, 0.36)';
      courtCtx.fillRect(68, midY, midX - 68, 430 - midY);
      courtCtx.fillStyle = 'rgba(43, 108, 176, 0.34)';
      courtCtx.fillRect(midX, midY, midX - 68, 430 - midY);

      courtCtx.strokeStyle = '#FFFDF7';
      courtCtx.lineWidth = 5.5;
      courtCtx.strokeRect(68, 122, 720 - 136, 308);
      courtCtx.beginPath();
      courtCtx.moveTo(midX, 122); courtCtx.lineTo(midX, 430);
      courtCtx.moveTo(68, midY); courtCtx.lineTo(720 - 68, midY);
      courtCtx.stroke();

      courtCtx.beginPath();
      courtCtx.moveTo(midX, midY - 26);
      courtCtx.lineTo(midX + 26, midY);
      courtCtx.lineTo(midX, midY + 26);
      courtCtx.lineTo(midX - 26, midY);
      courtCtx.closePath();
      courtCtx.fillStyle = '#F4C430';
      courtCtx.fill();
      courtCtx.strokeStyle = '#1C1613';
      courtCtx.lineWidth = 3;
      courtCtx.stroke();

      courtCtx.font = '800 15px "Fraunces", Georgia, serif';
      courtCtx.fillStyle = '#FFFDF9';
      courtCtx.textAlign = 'center';
      courtCtx.fillText('ACE #2 (CREW)', 214, 150);
      courtCtx.fillText('👑 KING #1', 506, 150);
      courtCtx.fillText('★ YOU (PLAYER)', 214, 412);
      courtCtx.fillText('QUEEN #3 (CREW)', 506, 412);
    } else if (mode === 'stoopball') {
      // Sidewalk Pitcher's Chalk Box directly in front of Brownstone #228 Home Stoop
      courtCtx.save();
      courtCtx.fillStyle = 'rgba(28, 22, 19, 0.92)';
      courtCtx.fillRect(154, 264, 148, 54);
      courtCtx.strokeStyle = '#F4C430';
      courtCtx.lineWidth = 3;
      courtCtx.strokeRect(154, 264, 148, 54);
      courtCtx.fillStyle = '#FDE694';
      courtCtx.font = '800 11.5px "Plus Jakarta Sans", sans-serif';
      courtCtx.textAlign = 'center';
      courtCtx.fillText('PITCHER CHALK BOX', 228, 282);
      courtCtx.fillStyle = '#FFFDF9';
      courtCtx.font = '800 10px "Plus Jakarta Sans", sans-serif';
      courtCtx.fillText('TAP TO WHIP AT STOOP ▲', 228, 306);
      courtCtx.restore();

      // High-contrast 3D street-baked distance rings & vintage enamel callout plaques for the 3 Sewers
      const labels = [
        { x: 325, t1: '1 SEWER • SINGLE', t2: '+100 PTS', col: '#FDE694' },
        { x: 445, t1: '2 SEWERS • DOUBLE', t2: '+250 PTS', col: '#F4C430' },
        { x: 565, t1: '3 SEWERS • HOMER', t2: '+500 PTS', col: '#FF9F1C' }
      ];
      labels.forEach(l => {
        courtCtx.beginPath();
        courtCtx.arc(l.x, 388, 36, 0, Math.PI * 2);
        courtCtx.strokeStyle = l.col;
        courtCtx.lineWidth = 3.5;
        courtCtx.setLineDash([8, 6]);
        courtCtx.stroke();
        courtCtx.setLineDash([]);

        courtCtx.fillStyle = 'rgba(28, 22, 19, 0.96)';
        courtCtx.fillRect(l.x - 56, 316, 112, 36);
        courtCtx.strokeStyle = l.col;
        courtCtx.lineWidth = 2.5;
        courtCtx.strokeRect(l.x - 56, 316, 112, 36);
        courtCtx.fillStyle = '#FFFDF9';
        courtCtx.font = '800 10.5px "Plus Jakarta Sans", sans-serif';
        courtCtx.textAlign = 'center';
        courtCtx.fillText(l.t1, l.x, 330);
        courtCtx.fillStyle = l.col;
        courtCtx.font = '800 12px "JetBrains Mono", monospace';
        courtCtx.fillText(l.t2, l.x, 346);
      });
    } else if (mode === 'marbles' && typeof MARBLE_RING !== 'undefined') {
      const rg = courtCtx.createRadialGradient(MARBLE_RING.cx, MARBLE_RING.cy, 10, MARBLE_RING.cx, MARBLE_RING.cy, MARBLE_RING.r);
      rg.addColorStop(0, 'rgba(62, 44, 32, 0.48)');
      rg.addColorStop(0.75, 'rgba(28, 22, 19, 0.65)');
      rg.addColorStop(1, 'rgba(244, 196, 48, 0.35)');
      courtCtx.beginPath();
      courtCtx.arc(MARBLE_RING.cx, MARBLE_RING.cy, MARBLE_RING.r, 0, Math.PI * 2);
      courtCtx.fillStyle = rg;
      courtCtx.fill();

      courtCtx.strokeStyle = 'rgba(244, 196, 48, 0.45)';
      courtCtx.lineWidth = 3;
      courtCtx.beginPath();
      courtCtx.moveTo(MARBLE_RING.cx - 52, MARBLE_RING.cy);
      courtCtx.lineTo(MARBLE_RING.cx + 52, MARBLE_RING.cy);
      courtCtx.moveTo(MARBLE_RING.cx, MARBLE_RING.cy - 52);
      courtCtx.lineTo(MARBLE_RING.cx, MARBLE_RING.cy + 52);
      courtCtx.stroke();

      courtCtx.save();
      courtCtx.setLineDash([14, 6]);
      courtCtx.strokeStyle = '#FDE694';
      courtCtx.lineWidth = 5;
      courtCtx.beginPath();
      courtCtx.arc(MARBLE_RING.cx, MARBLE_RING.cy, MARBLE_RING.r, 0, Math.PI * 2);
      courtCtx.stroke();
      courtCtx.restore();

      courtCtx.strokeStyle = '#F4C430';
      courtCtx.lineWidth = 4;
      courtCtx.beginPath();
      courtCtx.moveTo(240, 422);
      courtCtx.lineTo(480, 422);
      courtCtx.stroke();
    } else if (mode === 'jacks') {
      courtCtx.fillStyle = 'rgba(92, 58, 33, 0.42)';
      courtCtx.fillRect(110, 128, 500, 298);
      courtCtx.strokeStyle = '#FDE694';
      courtCtx.lineWidth = 4.5;
      courtCtx.strokeRect(110, 128, 500, 298);
      courtCtx.strokeStyle = '#F4C430';
      courtCtx.lineWidth = 2;
      courtCtx.strokeRect(116, 134, 488, 286);
    }
    courtTex.needsUpdate = true;
  }

  // Double Yellow Center Avenue Striping on the Avenue Roadway (behind the play board at y3d = 382)
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xFFD166 });
  const stripe1 = new THREE.Mesh(new THREE.BoxGeometry(1200, 3.5, 0.8), stripeMat);
  stripe1.position.set(360, 384, 0.5);
  const stripe2 = new THREE.Mesh(new THREE.BoxGeometry(1200, 3.5, 0.8), stripeMat);
  stripe2.position.set(360, 390, 0.5);
  worldGroup.add(stripe1, stripe2);

  // White Crosswalk Zebra Bars on Left & Right Ends of the Block
  const zebraMat = new THREE.MeshStandardMaterial({ color: 0xFFFDF7, roughness: 0.5 });
  for (let i = 0; i < 5; i++) {
    const zl = new THREE.Mesh(new THREE.BoxGeometry(26, 8, 0.9), zebraMat);
    zl.position.set(38, 355 + i * 14, 0.5);
    const zr = new THREE.Mesh(new THREE.BoxGeometry(26, 8, 0.9), zebraMat);
    zr.position.set(682, 355 + i * 14, 0.5);
    worldGroup.add(zl, zr);
  }

  // 3D Raised Bluestone Sidewalk Promenade & Red/Yellow Painted Curb at y3d = 415..520
  const curbGeo = new THREE.BoxGeometry(1400, 95, 16);
  const curbMat = new THREE.MeshStandardMaterial({
    color: 0xD8CFC2,
    roughness: 0.62,
    metalness: 0.05
  });
  const curbMesh = new THREE.Mesh(curbGeo, curbMat);
  curbMesh.position.set(360, 455, 6);
  curbMesh.receiveShadow = true;
  curbMesh.castShadow = true;
  worldGroup.add(curbMesh);

  // Iconic NYC/Arcade Yellow Fire-Zone Curb Nose Trim
  const curbTrim = new THREE.Mesh(
    new THREE.BoxGeometry(1400, 6, 16.5),
    new THREE.MeshStandardMaterial({ color: 0xFFB703, roughness: 0.4 })
  );
  curbTrim.position.set(360, 409, 6.2);
  worldGroup.add(curbTrim);

  // Sidewalk Tree Pits & Lush 3D Street Trees
  function createStreetTree(x, y) {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(4, 6, 48, 10),
      new THREE.MeshStandardMaterial({ color: 0x5C3A21, roughness: 0.85 })
    );
    trunk.rotation.x = Math.PI / 2;
    trunk.position.set(0, 0, 28);
    trunk.castShadow = true;
    g.add(trunk);

    const foliageCols = [0x2EC4B6, 0x38B000, 0x70E000];
    const offsets = [[0, 0, 58, 24], [-14, -6, 48, 18], [15, 4, 50, 19], [0, 10, 68, 17]];
    offsets.forEach(([ox, oy, oz, rad], idx) => {
      const leaf = new THREE.Mesh(
        new THREE.DodecahedronGeometry(rad, 1),
        new THREE.MeshStandardMaterial({ color: foliageCols[idx % foliageCols.length], roughness: 0.55 })
      );
      leaf.position.set(ox, oy, oz);
      leaf.castShadow = true;
      g.add(leaf);
    });
    g.position.set(x, y, 8);
    return g;
  }

  // 3D Vintage Cast-Iron Streetlights with Glowing Warm Bulbs
  function createStreetLamp(x, y) {
    const g = new THREE.Group();
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x1B263B, metalness: 0.75, roughness: 0.3 });
    const post = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 4, 88, 10), poleMat);
    post.rotation.x = Math.PI / 2;
    post.position.set(0, 0, 48);
    g.add(post);

    const arm = new THREE.Mesh(new THREE.BoxGeometry(4, 22, 3), poleMat);
    arm.position.set(0, -9, 90);
    g.add(arm);

    const globe = new THREE.Mesh(
      new THREE.SphereGeometry(7.5, 14, 14),
      new THREE.MeshStandardMaterial({ color: 0xFFF3B0, emissive: 0xFFB703, emissiveIntensity: 1.4 })
    );
    globe.position.set(0, -18, 86);
    g.add(globe);
    g.position.set(x, y, 8);
    return g;
  }

  worldGroup.add(createStreetLamp(75, 416));
  worldGroup.add(createStreetLamp(360, 416));
  worldGroup.add(createStreetLamp(645, 416));

  // Vintage 1970s/80s Green Enamel Intersecting Street Blades on Corner Lamp Post
  const streetBladeTex = makeSignTexture('FULTON ST', 'ONE WAY  ➔', '#1E4329', '#FFFDF9', '#FFFDF9');
  const streetBlade = new THREE.Mesh(
    new THREE.BoxGeometry(46, 3, 12),
    new THREE.MeshStandardMaterial({ map: streetBladeTex, roughness: 0.35 })
  );
  streetBlade.position.set(75, 414, 72);
  worldGroup.add(streetBlade);

  // 3D Johnny-Pump Fire Hydrant + Animated Water Spray Geyser on the Sidewalk Curb
  const hydrantGroup = new THREE.Group();
  const hydBody = new THREE.Mesh(
    new THREE.CylinderGeometry(7, 8.5, 28, 12),
    new THREE.MeshStandardMaterial({ color: 0xE63946, roughness: 0.35, metalness: 0.25 })
  );
  hydBody.rotation.x = Math.PI / 2;
  hydBody.position.set(0, 0, 22);
  const hydCap = new THREE.Mesh(
    new THREE.SphereGeometry(7.5, 12, 12),
    new THREE.MeshStandardMaterial({ color: 0xFFB703, roughness: 0.3, metalness: 0.5 })
  );
  hydCap.position.set(0, 0, 36);
  hydrantGroup.add(hydBody, hydCap);
  hydrantGroup.position.set(575, 414, 4);
  worldGroup.add(hydrantGroup);

  // Animated 3D Water Droplets spraying out of the Johnny Pump
  const sprayDrops = [];
  const dropGeo = new THREE.SphereGeometry(2.4, 8, 8);
  const dropMat = new THREE.MeshStandardMaterial({
    color: 0x90E0EF,
    emissive: 0x00B4D8,
    emissiveIntensity: 0.45,
    transparent: true,
    opacity: 0.82
  });
  for (let i = 0; i < 18; i++) {
    const dm = new THREE.Mesh(dropGeo, dropMat);
    hydrantGroup.add(dm);
    sprayDrops.push({ mesh: dm, phase: i / 18 });
  }

  // 3D Animated Boombox on the Stoop with Pulsing Woofer Cones
  const boomboxGroup = new THREE.Group();
  const bbCase = new THREE.Mesh(
    new THREE.BoxGeometry(34, 12, 20),
    new THREE.MeshStandardMaterial({ color: 0xE63946, roughness: 0.35, metalness: 0.3 })
  );
  bbCase.position.set(0, 0, 10);
  const wooferMat = new THREE.MeshStandardMaterial({ color: 0x1D1E2C, metalness: 0.6, roughness: 0.25 });
  const wL = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 6.5, 2, 14), wooferMat);
  wL.position.set(-9, -6, 10);
  const wR = new THREE.Mesh(new THREE.CylinderGeometry(6.5, 6.5, 2, 14), wooferMat);
  wR.position.set(9, -6, 10);
  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(8, 2, 7),
    new THREE.MeshStandardMaterial({ color: 0xFFD166, emissive: 0xFFB703, emissiveIntensity: 0.4 })
  );
  deck.position.set(0, -6, 11);
  boomboxGroup.add(bbCase, wL, wR, deck);
  boomboxGroup.position.set(225, 425, 14);
  worldGroup.add(boomboxGroup);

  // =========================================================================
  // 2. ICONIC 3D NEIGHBORHOOD DIORAMA BUILDERS (BROOKLYN, CHICAGO, LA, PUEBLO)
  // =========================================================================
  const hoodGroup = new THREE.Group();
  worldGroup.add(hoodGroup);
  let activeHoodKey = '';
  let dynamicLandmarks = [];
  // NOSTALGIA-HOOK-MARKER (board/prop builders are defined below)

  // Helper: Build a detailed 3D Building with Cornice, 3D Windows, Stoop, or Bodega Awning
  function createDetailedBuilding(opts) {
    const bGroup = new THREE.Group();
    const { x, y, w, d, h, wallHex, trimHex, rows, cols, hasStoop, awningText, awningSub, awningHex, fireEscape } = opts;

    const wallMat = new THREE.MeshStandardMaterial({ color: wallHex, roughness: 0.58, metalness: 0.06 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, d, h), wallMat);
    body.position.set(0, 0, h / 2);
    body.castShadow = true;
    body.receiveShadow = true;
    bGroup.add(body);

    // Ornate 3D Bracketed Roof Cornice
    const corniceMat = new THREE.MeshStandardMaterial({ color: trimHex, roughness: 0.42, metalness: 0.15 });
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(w + 8, d + 10, 9), corniceMat);
    cornice.position.set(0, -3, h + 4.5);
    cornice.castShadow = true;
    bGroup.add(cornice);

    // Corbels along cornice
    for (let i = -Math.floor(w / 2) + 10; i <= Math.floor(w / 2) - 10; i += 18) {
      const corbel = new THREE.Mesh(new THREE.BoxGeometry(4, 6, 7), corniceMat);
      corbel.position.set(i, -d / 2 - 3, h - 2);
      bGroup.add(corbel);
    }

    // 3D Recessed Glowing Windows with Sandstone Lintels & Sills
    const startZ = hasStoop || awningText ? 52 : 28;
    const availH = h - startZ - 14;
    const rowStep = rows > 1 ? availH / rows : availH;
    const colStep = w / (cols + 1);

    for (let r = 0; r < rows; r++) {
      for (let c = 1; c <= cols; c++) {
        const wx = -w / 2 + c * colStep;
        const wz = startZ + r * rowStep + 10;
        const isLit = ((r * 5 + c * 3 + Math.floor(x)) % 4) !== 0;

        const frame = new THREE.Mesh(new THREE.BoxGeometry(15, 4, 21), corniceMat);
        frame.position.set(wx, -d / 2 - 1, wz);
        bGroup.add(frame);

        const pane = new THREE.Mesh(
          new THREE.BoxGeometry(11, 2.5, 17),
          new THREE.MeshStandardMaterial({
            color: isLit ? 0xFFE66D : 0x2B2D42,
            emissive: isLit ? 0xFF9F1C : 0x000000,
            emissiveIntensity: isLit ? 0.65 : 0,
            roughness: 0.2,
            metalness: 0.4
          })
        );
        pane.position.set(wx, -d / 2 - 2.2, wz);
        bGroup.add(pane);
      }
    }

    // Iconic Brownstone Front Stoop Staircase + Iron Railings + Recessed Arch Doorway
    if (hasStoop) {
      const stoopMat = new THREE.MeshStandardMaterial({ color: trimHex, roughness: 0.65 });
      for (let s = 0; s < 5; s++) {
        const step = new THREE.Mesh(new THREE.BoxGeometry(34, 8, (5 - s) * 5.5), stoopMat);
        step.position.set(0, -d / 2 - 6 - s * 6, ((5 - s) * 5.5) / 2);
        step.castShadow = true;
        bGroup.add(step);
      }
      const railMat = new THREE.MeshStandardMaterial({ color: 0x1D1E2C, metalness: 0.7, roughness: 0.3 });
      [-16, 16].forEach(rx => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(2.5, 34, 18), railMat);
        rail.position.set(rx, -d / 2 - 18, 14);
        bGroup.add(rail);
      });
      const door = new THREE.Mesh(
        new THREE.BoxGeometry(18, 4, 30),
        new THREE.MeshStandardMaterial({ color: 0x5C2C16, roughness: 0.4 })
      );
      door.position.set(0, -d / 2 - 1.5, 38);
      bGroup.add(door);
    }

    // Iconic Bodega / Corner Store Striped 3D Awning & Illuminated Signboard
    if (awningText) {
      const signTex = makeSignTexture(awningText, awningSub || '', '#' + (awningHex || 0xE63946).toString(16).padStart(6, '0'), '#FFD166', '#FFFDF7');
      const signBoard = new THREE.Mesh(
        new THREE.BoxGeometry(w - 8, 4, 24),
        new THREE.MeshStandardMaterial({ map: signTex, emissive: 0x331100, emissiveIntensity: 0.4, roughness: 0.3 })
      );
      signBoard.position.set(0, -d / 2 - 3, 42);
      bGroup.add(signBoard);

      const canopy = new THREE.Mesh(
        new THREE.BoxGeometry(w - 6, 26, 5),
        new THREE.MeshStandardMaterial({ color: awningHex || 0xE63946, roughness: 0.45 })
      );
      canopy.rotation.x = 0.32;
      canopy.position.set(0, -d / 2 - 14, 28);
      canopy.castShadow = true;
      bGroup.add(canopy);

      const shopWin = new THREE.Mesh(
        new THREE.BoxGeometry(w - 22, 3, 22),
        new THREE.MeshStandardMaterial({ color: 0xFFF3B0, emissive: 0xFFB703, emissiveIntensity: 0.75 })
      );
      shopWin.position.set(0, -d / 2 - 1.5, 14);
      bGroup.add(shopWin);
    }

    // 3D Iron Fire Escape Zig-Zag Balconies & Ladders
    if (fireEscape) {
      const feMat = new THREE.MeshStandardMaterial({ color: 0x1B263B, metalness: 0.75, roughness: 0.35 });
      for (let f = 1; f < rows; f++) {
        const bz = startZ + f * rowStep;
        const balcony = new THREE.Mesh(new THREE.BoxGeometry(36, 14, 3), feMat);
        balcony.position.set(0, -d / 2 - 8, bz);
        bGroup.add(balcony);
        const rail = new THREE.Mesh(new THREE.BoxGeometry(36, 1.5, 10), feMat);
        rail.position.set(0, -d / 2 - 14, bz + 5);
        bGroup.add(rail);
        const ladder = new THREE.Mesh(new THREE.BoxGeometry(2.5, 2.5, rowStep + 6), feMat);
        ladder.rotation.y = (f % 2 === 0 ? 0.45 : -0.45);
        ladder.position.set(0, -d / 2 - 11, bz - rowStep / 2);
        bGroup.add(ladder);
      }
    }

    bGroup.position.set(x, y, 14);
    return bGroup;
  }

  function createRooftopWaterTower(x, y, zBase) {
    const wt = new THREE.Group();
    const legMat = new THREE.MeshStandardMaterial({ color: 0x2B2D42, metalness: 0.7, roughness: 0.4 });
    [[-10, -10], [10, -10], [-10, 10], [10, 10]].forEach(([lx, ly]) => {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2, 28, 8), legMat);
      leg.rotation.x = Math.PI / 2;
      leg.position.set(lx, ly, 14);
      wt.add(leg);
    });
    const barrel = new THREE.Mesh(
      new THREE.CylinderGeometry(16, 16, 32, 16),
      new THREE.MeshStandardMaterial({ color: 0x9C6644, roughness: 0.7 })
    );
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0, 42);
    barrel.castShadow = true;
    wt.add(barrel);

    const roof = new THREE.Mesh(
      new THREE.ConeGeometry(18, 16, 16),
      new THREE.MeshStandardMaterial({ color: 0x3D405B, roughness: 0.5 })
    );
    roof.rotation.x = Math.PI / 2;
    roof.position.set(0, 0, 66);
    wt.add(roof);

    wt.position.set(x, y, zBase);
    return wt;
  }

  function createPalmTree(x, y) {
    const pg = new THREE.Group();
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8D5B4C, roughness: 0.8 });
    for (let i = 0; i < 8; i++) {
      const seg = new THREE.Mesh(new THREE.CylinderGeometry(4.5 - i * 0.3, 5 - i * 0.3, 16, 10), trunkMat);
      seg.rotation.x = Math.PI / 2;
      seg.position.set(Math.sin(i * 0.25) * 6, 0, 8 + i * 14);
      seg.castShadow = true;
      pg.add(seg);
    }
    const frondMat = new THREE.MeshStandardMaterial({ color: 0x38B000, roughness: 0.45 });
    for (let a = 0; a < 7; a++) {
      const ang = (a / 7) * Math.PI * 2;
      const frond = new THREE.Mesh(new THREE.BoxGeometry(38, 8, 2.5), frondMat);
      frond.position.set(6 + Math.cos(ang) * 18, Math.sin(ang) * 18, 120);
      frond.rotation.z = ang;
      frond.rotation.y = 0.35;
      pg.add(frond);
    }
    pg.position.set(x, y, 12);
    return pg;
  }

  // =========================================================================
  // 1b. NOSTALGIA BILLBOARDS & ERA PROPS (driven by window.AsphaltNostalgia)
  // Every board is procedural — a CanvasTexture painted at build time — and is
  // pinned to a real facade (x / front-face / height read off the building that
  // owns it), so a board can never float in the sky or drift off its wall.
  // =========================================================================
  function nostApi() {
    return (typeof window !== 'undefined' && window.AsphaltNostalgia) ? window.AsphaltNostalgia : null;
  }

  const FALLBACK_BOARDS = {
    brooklyn: [
      { id: 'fb1', text: 'COLD SODA · NO CREDIT', brand: "Papi's Bodega", colors: ['#1f6b3a', '#f4e6b8'], tilt_deg: 2 },
      { id: 'fb2', text: '90-MINUTE TAPES · TWO FOR FIVE', brand: 'Fulton Tapes', colors: ['#20242b', '#e8c547'], tilt_deg: -3 },
      { id: 'fb3', text: 'RUN THE COURT · ALL SIZES', brand: 'Sneaker Rack', colors: ['#1c3f74', '#f2f0e6'], tilt_deg: 0 },
      { id: 'fb4', text: 'NOW SHOWING · ONE WEEK ONLY', brand: 'Fulton Theater', colors: ['#4d1220', '#e9d59a'], tilt_deg: 0 }
    ],
    chicago: [
      { id: 'fc1', text: 'SOUL ALL DAY · 1450 ON YOUR DIAL', brand: 'Soul Radio', colors: ['#c8102e', '#f2e3c4'], tilt_deg: 0 },
      { id: 'fc2', text: '45s · LPS · CUTOUT BIN · 99 CENTS', brand: 'Record Bin', colors: ['#2b1b4d', '#f2d34a'], tilt_deg: 3 },
      { id: 'fc3', text: 'RIB TIPS · MILD SAUCE · TILL TWO', brand: 'South Side Pit', colors: ['#6b1f12', '#f0c46a'], tilt_deg: 0 },
      { id: 'fc4', text: 'GYM SHOES · LAYAWAY OK', brand: 'Shoe Rack', colors: ['#1b4d3e', '#f4f1e6'], tilt_deg: -4 }
    ],
    la: [
      { id: 'fl1', text: 'DAYTON WIRE · HYDRAULICS', brand: 'Crenshaw Custom', colors: ['#111827', '#ffd166'], tilt_deg: 0 },
      { id: 'fl2', text: 'ROLLER RINK · BOOGIE NIGHTS · $3', brand: 'Slauson Skate', colors: ['#44107a', '#ffe066'], tilt_deg: -3 },
      { id: 'fl3', text: 'TACOS & DONUTS · OPEN 24 HRS', brand: 'Corner Stand', colors: ['#fb8500', '#2b2118'], tilt_deg: 2 },
      { id: 'fl4', text: 'NOW SHOWING · ONE WEEK ONLY', brand: 'Vision Theater', colors: ['#4d1220', '#e9d59a'], tilt_deg: 0 }
    ],
    pueblo: [
      { id: 'fp1', text: 'ROASTED GREEN CHILE · PUEBLO GROWN', brand: 'Sloper Diner', colors: ['#38b000', '#fefae0'], tilt_deg: 0 },
      { id: 'fp2', text: 'STEEL CITY PRIDE · UNION MADE', brand: 'Bessemer Club', colors: ['#0077b6', '#ffd166'], tilt_deg: -2 },
      { id: 'fp3', text: 'DEPOT CAFE · PIE BY THE SLICE', brand: 'Union Ave Depot', colors: ['#d90429', '#f2e8cf'], tilt_deg: 0 },
      { id: 'fp4', text: 'HIGH DESERT SUN · SWIM ALL DAY', brand: 'City Pool', colors: ['#0096c7', '#ffe066'], tilt_deg: 3 }
    ]
  };

  const billboardGroup = new THREE.Group();
  const eraPropGroup = new THREE.Group();
  let facadeAnchors = [];
  let billboardsBuiltFor = '';
  let billboardsStamp = -1;
  let propsBuiltFor = '';
  let propsStamp = -1;

  /**
   * Reads the real facade of every building just placed: the front wall plane is
   * (building y - depth/2), and the board seat is up near the cornice. Anchors
   * come from the buildings themselves, never from a hand-typed table, so boards
   * always sit ON a wall.
   */
  function collectFacade(bDefs) {
    facadeAnchors = (Array.isArray(bDefs) ? bDefs : []).map((b) => {
      const h = b.h || 175;
      return {
        x: b.x,
        yFront: b.y - (b.d || 82) / 2,
        w: b.w || 120,
        h,
        z: Math.max(92, Math.min(h - 40, h * 0.72))
      };
    }).filter((a) => a.w > 0 && a.h > 90);
  }

  let billboardSig = '';
  // True once the boards were built from the pack layer's own content. The engine
  // boots before assets/nostalgia.js exists, so its very first build uses its own
  // hard-coded fallback — that build must not be mistaken for "already correct".
  let billboardsBuiltFromApi = false;
  let propSig = '';

  /** Cheap identity of the current board/prop content, so boards rebuild only
   *  when the block or the pack behind it actually changes (not on every drop). */
  function boardSignature(api) {
    if (!api || typeof api.billboardSet !== 'function') return 'fallback';
    const set = api.billboardSet();
    const first = set[0] ? set[0].id : '';
    const last = set[set.length - 1] ? set[set.length - 1].id : '';
    return [api.current, set.length, first, last].join('|');
  }

  function propSignature(api) {
    if (!api || typeof api.currentProps !== 'function') return 'fallback';
    const list = api.currentProps();
    return [api.current, list.length, list[0] ? list[0].id : ''].join('|');
  }

  const capParts = new Map();
  const capTint = new Map();

  /** Recolors an existing cap token in place (outfit locker → street token). */
  function tintCap(id, fill, rim) {
    const parts = capParts.get(id);
    if (!parts) return;
    const key = String(fill) + '|' + String(rim);
    if (capTint.get(id) === key) return;
    capTint.set(id, key);
    try {
      if (parts.wax && parts.wax.material) parts.wax.material.color.set(fill);
      if (parts.skirt && parts.skirt.material) parts.skirt.material.color.set(rim);
    } catch (e) { /* a bad hex just leaves the token colored as it was */ }
  }

  let paletteKey = '';
  const scratchColor = new THREE.Color();

  /** Paints the pack palette onto the world: sky wash + asphalt base. */
  function applyNostalgiaPalette(api) {
    const pal = (api && typeof api.palette === 'function') ? api.palette() : null;
    if (!pal) return;
    const key = [pal.asphalt, pal.sky, pal.accent].join('|');
    if (key === paletteKey) return;
    paletteKey = key;
    asphaltTint = /^#[0-9a-f]{3,8}$/i.test(pal.asphalt) ? pal.asphalt : '';
    if (/^#[0-9a-f]{3,8}$/i.test(pal.sky)) {
      scratchColor.set(0xffffff).lerp(new THREE.Color(pal.sky), 0.42);
      skyMat.color.copy(scratchColor);
    }
  }

  let asphaltTint = '';

  function hashStr(s) {
    let h = 2166136261;
    const str = String(s);
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  // Stable-per-seed noise so a board's wear pattern never re-rolls between frames.
  function seededRand(seed) {
    let x = seed || 1;
    return () => {
      x ^= x << 13; x >>>= 0;
      x ^= x >> 17;
      x ^= x << 5; x >>>= 0;
      return (x % 10000) / 10000;
    };
  }

  function drawTrackedText(g, text, cx, y, tracking) {
    let total = 0;
    for (let i = 0; i < text.length; i++) total += g.measureText(text[i]).width + tracking;
    let x = cx - (total - tracking) / 2;
    for (let i = 0; i < text.length; i++) {
      const w = g.measureText(text[i]).width;
      g.fillText(text[i], x + w / 2, y);
      x += w + tracking;
    }
  }

  function wrapBoardText(g, text, maxWidth, maxLines) {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    const lines = [];
    let line = '';
    for (const w of words) {
      const next = line ? line + ' ' + w : w;
      if (g.measureText(next).width > maxWidth && line) {
        lines.push(line);
        line = w;
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);
    return lines.slice(0, maxLines);
  }

  /**
   * Paints one period billboard: enamel ground, accent lettering in an era face,
   * bulbs and a double rule, plus honest wear (faded paint, chips, rust, staples)
   * so it reads as street stock rather than a flat decal.
   */
  function makeBillboardTexture(bb, era) {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 220;
    const g = c.getContext('2d');
    const cols = (bb.colors && bb.colors.length > 1) ? bb.colors : ['#20242b', '#e8c547'];
    const bg = /^#[0-9a-f]{3,8}$/i.test(cols[0]) ? cols[0] : '#20242b';
    const ink = /^#[0-9a-f]{3,8}$/i.test(cols[1]) ? cols[1] : '#e8c547';
    const rnd = seededRand(hashStr(bb.id || bb.text || 'board'));

    g.fillStyle = bg;
    g.fillRect(0, 0, 512, 220);

    const sheen = g.createLinearGradient(0, 0, 0, 220);
    sheen.addColorStop(0, 'rgba(255,246,214,0.20)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,0.02)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.30)');
    g.fillStyle = sheen;
    g.fillRect(0, 0, 512, 220);

    g.strokeStyle = ink;
    g.globalAlpha = 0.88;
    g.lineWidth = 5;
    g.strokeRect(9, 9, 494, 202);
    g.globalAlpha = 0.4;
    g.lineWidth = 1.5;
    g.strokeRect(18, 18, 476, 184);
    g.globalAlpha = 1;

    // Era faces: pre-'80s boards got a heavy slab serif, '80s boards a tight grotesque.
    const serif = era < 1980;
    const text = String(bb.text || '').toUpperCase();
    let size = 46;
    let lines = [];
    for (;;) {
      g.font = (serif ? '900 ' : '800 ') + size + 'px ' +
        (serif ? '"Fraunces", Georgia, serif' : '"Plus Jakarta Sans", "Arial Black", sans-serif');
      lines = wrapBoardText(g, text, 444, 3);
      if (lines.length <= 2 || size <= 24) break;
      size -= 4;
    }
    g.fillStyle = ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const tracking = serif ? 1.2 : 2.6;
    const lineH = size * 0.98;
    const startY = 104 - ((lines.length - 1) * lineH) / 2;
    lines.forEach((ln, i) => drawTrackedText(g, ln, 256, startY + i * lineH, tracking));

    if (bb.brand) {
      g.font = '700 17px "Plus Jakarta Sans", Arial, sans-serif';
      g.globalAlpha = 0.82;
      drawTrackedText(g, String(bb.brand).toUpperCase(), 256, 184, 1.4);
      g.globalAlpha = 1;
    }

    // Bulb row along the top rail, one bulb always burnt out.
    for (let i = 0; i < 13; i++) {
      const on = ((i * 7 + Math.floor(rnd() * 13)) % 6) !== 0;
      g.beginPath();
      g.arc(26 + i * 38, 15, 3.4, 0, Math.PI * 2);
      g.fillStyle = on ? ink : 'rgba(0,0,0,0.45)';
      g.fill();
    }

    // Wear: chipped paint, rust bleed, staples, a scuff or two.
    for (let i = 0; i < 46; i++) {
      g.fillStyle = rnd() > 0.55 ? 'rgba(0,0,0,0.16)' : 'rgba(255,250,235,0.13)';
      g.fillRect(rnd() * 512, 12 + rnd() * 196, 1 + rnd() * 7, 1 + rnd() * 3);
    }
    for (let i = 0; i < 5; i++) {
      const rx = rnd() * 512;
      const ry = 8 + rnd() * 20;
      const rr = 4 + rnd() * 10;
      const rust = g.createRadialGradient(rx, ry, 1, rx, ry, rr);
      rust.addColorStop(0, 'rgba(120,58,22,0.55)');
      rust.addColorStop(1, 'rgba(120,58,22,0)');
      g.fillStyle = rust;
      g.fillRect(rx - rr, ry - rr, rr * 2, rr * 2);
    }
    g.strokeStyle = 'rgba(20,16,14,0.35)';
    g.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const sx = 20 + rnd() * 470;
      const sy = 30 + rnd() * 150;
      g.beginPath();
      g.moveTo(sx, sy);
      g.lineTo(sx + 18 + rnd() * 24, sy + 4 + rnd() * 8);
      g.stroke();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.anisotropy = 2;
    // Boards are flat signage: no mip chain needed, which keeps the texture upload
    // cheap on software renderers and the pixels crisp at this size.
    tex.generateMipmaps = false;
    tex.minFilter = THREE.LinearFilter;
    tex.magFilter = THREE.LinearFilter;
    return tex;
  }

  const boardBracketMat = new THREE.MeshStandardMaterial({ color: 0x23282c, metalness: 0.7, roughness: 0.4 });
  const boardSlabMat = new THREE.MeshStandardMaterial({ color: 0x191512, roughness: 0.9 });

  /** One board, mounted flush on the facade it belongs to. */
  function makeBillboardMesh(bb, anchor, era) {
    const w = Math.max(52, Math.min(anchor.w - 26, 116));
    const h = Math.round(w * 0.43);
    const g = new THREE.Group();

    const face = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({
        map: makeBillboardTexture(bb, era)
      })
    );
    face.rotation.x = Math.PI / 2;
    face.position.y = -0.9;
    face.userData.label = bb.text || '';
    g.add(face);

    // Backing slab + iron arms pin the board to the wall (nothing floats).
    const slab = new THREE.Mesh(new THREE.BoxGeometry(w + 5, 2.6, h + 5), boardSlabMat);
    slab.position.set(0, 0.9, 0);
    g.add(slab);

    [-w / 3, w / 3].forEach((bx) => {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(2.6, 7.6, 2.6), boardBracketMat);
      arm.position.set(bx, 4.4, h * 0.24);
      g.add(arm);
      const plate = new THREE.Mesh(new THREE.BoxGeometry(9, 1.4, 5), boardBracketMat);
      plate.position.set(bx, 7.6, h * 0.24);
      g.add(plate);
    });

    g.position.set(anchor.x, anchor.yFront - 2.6, anchor.z);
    g.rotation.z = Math.max(-0.35, Math.min(0.35, ((bb.tilt_deg || 0) * Math.PI) / 180));
    return g;
  }

  function disposeGroup(group) {
    while (group.children.length) {
      const child = group.children.pop();
      child.traverse((o) => {
        if (o.isMesh) {
          if (o.geometry) o.geometry.dispose();
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => {
            if (!m) return;
            if (m.map && m.map.dispose) m.map.dispose();
            m.dispose();
          });
        }
      });
    }
  }

  /** Pick `n` anchors spread across the block so boards ring the whole street. */
  function spreadAnchors(anchors, n) {
    const sorted = anchors.slice().sort((a, b) => a.x - b.x);
    if (n >= sorted.length) return sorted.slice(0, n);
    const out = [];
    for (let i = 0; i < n; i++) {
      out.push(sorted[Math.round((i * (sorted.length - 1)) / Math.max(1, n - 1))]);
    }
    return out;
  }

  function buildBillboards(hoodKey) {
    const api = nostApi();
    const pack = (api && typeof api.currentPack === 'function') ? api.currentPack() : null;
    const era = (pack && pack.era) || 1984;
    const fromPack = (api && typeof api.billboardSet === 'function') ? api.billboardSet() : [];
    const list = (Array.isArray(fromPack) && fromPack.length
      ? fromPack
      : (FALLBACK_BOARDS[hoodKey] || FALLBACK_BOARDS.brooklyn)).slice(0, 6);
    disposeGroup(billboardGroup);
    billboardsBuiltFor = hoodKey;
    billboardsStamp = api ? api.version : -1;
    billboardSig = boardSignature(api);
    billboardsBuiltFromApi = Array.isArray(fromPack) && fromPack.length > 0;
    if (!list.length || !facadeAnchors.length) return;

    // Boards only go on fronts wide enough to carry one, spread across the block.
    const wide = facadeAnchors.filter((a) => a.w >= 90);
    const pool = wide.length >= 2 ? wide : facadeAnchors;
    const anchors = spreadAnchors(pool, Math.min(list.length, pool.length));
    list.slice(0, anchors.length).forEach((bb, i) => {
      billboardGroup.add(makeBillboardMesh(bb, anchors[i], era));
    });
  }

  // ------------------------------------------------------------- era props
  function accentColor(fallback) {
    const api = nostApi();
    const pal = (api && typeof api.palette === 'function') ? api.palette() : null;
    return new THREE.Color((pal && pal.accent) || fallback);
  }

  function makeCrateProp() {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x2f6f4f, roughness: 0.65 });
    const mk = (w, h, d, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      return m;
    };
    g.add(mk(28, 3, 21, 0, 9.5, 10.5));
    g.add(mk(3, 20, 21, -12.5, 0, 10.5));
    g.add(mk(3, 20, 21, 12.5, 0, 10.5));
    const bucket = new THREE.Mesh(
      new THREE.CylinderGeometry(8, 7, 9, 14),
      new THREE.MeshStandardMaterial({ color: 0xd9c9a3, roughness: 0.55 })
    );
    bucket.rotation.x = Math.PI / 2;
    bucket.position.set(-2, 4.5, 4);
    g.add(bucket);
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(22, 1.6, 22),
      new THREE.MeshStandardMaterial({ color: 0x1d1a17, roughness: 0.8 })
    );
    board.rotation.x = 0.04;
    board.position.set(0, 10.4, 10.5);
    g.add(board);
    return g;
  }

  function makeBoomboxProp(accent) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(28, 10, 16),
      new THREE.MeshStandardMaterial({ color: accent.clone().offsetHSL(0, 0.05, -0.05), roughness: 0.4, metalness: 0.25 })
    );
    body.position.set(0, 0, 8);
    body.castShadow = true;
    g.add(body);
    [-8, 8].forEach((x) => {
      const w = new THREE.Mesh(
        new THREE.CylinderGeometry(5.2, 5.2, 2, 14),
        new THREE.MeshStandardMaterial({ color: 0x161311, metalness: 0.6, roughness: 0.3 })
      );
      w.rotation.x = Math.PI / 2;
      w.position.set(x, 0, 8.4);
      g.add(w);
    });
    const handle = new THREE.Mesh(new THREE.TorusGeometry(6, 1.1, 6, 14, Math.PI), boardBracketMat);
    handle.position.set(0, 0, 18);
    g.add(handle);
    return g;
  }

  function makePhoneProp() {
    const g = new THREE.Group();
    const post = new THREE.Mesh(new THREE.BoxGeometry(4, 4, 30), boardBracketMat);
    post.position.set(0, 0, 15);
    g.add(post);
    const boxM = new THREE.Mesh(
      new THREE.BoxGeometry(15, 8, 24),
      new THREE.MeshStandardMaterial({ color: 0x2b3a44, roughness: 0.5, metalness: 0.35 })
    );
    boxM.position.set(0, 0, 38);
    boxM.castShadow = true;
    g.add(boxM);
    const handset = new THREE.Mesh(
      new THREE.BoxGeometry(4, 3, 15),
      new THREE.MeshStandardMaterial({ color: 0x14181c, roughness: 0.6 })
    );
    handset.position.set(-5.5, -5, 40);
    g.add(handset);
    return g;
  }

  function makeChairProp() {
    const g = new THREE.Group();
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x8c9a3b, roughness: 0.7 });
    const seat = new THREE.Mesh(new THREE.BoxGeometry(18, 16, 2), seatMat);
    seat.position.set(0, 0, 18);
    g.add(seat);
    const back = new THREE.Mesh(new THREE.BoxGeometry(18, 2, 15), seatMat);
    back.position.set(0, 7, 27);
    g.add(back);
    [[-7, -7], [7, -7], [-7, 7], [7, 7]].forEach(([x, y]) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 18), boardBracketMat);
      leg.position.set(x, y, 9);
      g.add(leg);
    });
    return g;
  }

  function makeGrillProp(accent) {
    const g = new THREE.Group();
    const bowl = new THREE.Mesh(
      new THREE.CylinderGeometry(13, 10, 12, 16),
      new THREE.MeshStandardMaterial({ color: 0x1f2224, roughness: 0.45, metalness: 0.55 })
    );
    bowl.rotation.x = Math.PI / 2;
    bowl.position.set(0, 0, 12);
    bowl.castShadow = true;
    g.add(bowl);
    const lid = new THREE.Mesh(
      new THREE.SphereGeometry(12.5, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: accent.clone().offsetHSL(0, 0, -0.1), roughness: 0.4, metalness: 0.5 })
    );
    lid.rotation.x = -Math.PI / 2;
    lid.position.set(0, 0, 18);
    g.add(lid);
    [[-8, -8], [8, -8], [-8, 8], [8, 8]].forEach(([x, y]) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 8), boardBracketMat);
      leg.position.set(x, y, 4);
      g.add(leg);
    });
    return g;
  }

  function makeEraProp(name, accent) {
    const n = String(name || '').toLowerCase();
    if (n.indexOf('boombox') !== -1 || n.indexOf('radio') !== -1) return makeBoomboxProp(accent);
    if (n.indexOf('phone') !== -1) return makePhoneProp();
    if (n.indexOf('chair') !== -1) return makeChairProp();
    if (n.indexOf('grill') !== -1 || n.indexOf('charcoal') !== -1) return makeGrillProp(accent);
    return makeCrateProp();
  }

  function buildEraProps(hoodKey) {
    const api = nostApi();
    const list = (api && typeof api.currentProps === 'function') ? api.currentProps() : [];
    disposeGroup(eraPropGroup);
    propsBuiltFor = hoodKey;
    propsStamp = api ? api.version : -1;
    propSig = propSignature(api);
    if (!Array.isArray(list) || !list.length) return;
    const accent = accentColor(0xd94f30);
    const slots = [{ x: 150, y: 412 }, { x: 300, y: 410 }, { x: 468, y: 410 }];
    list.slice(0, 3).forEach((prop, i) => {
      const mesh = makeEraProp(prop.name, accent);
      mesh.position.set(slots[i].x, slots[i].y, 4);
      mesh.rotation.z = (i % 2 === 0 ? 0.05 : -0.04);
      eraPropGroup.add(mesh);
    });
  }

  // Debug surface for the release / UI gates: what got hung, and exactly where.
  window.__asphalt3d = {
    boards: () => billboardGroup.children.map((g) => {
      const face = g.children.find((c) => c.isMesh && c.material && c.material.map);
      const box = new THREE.Box3().setFromObject(face || g);
      const size = new THREE.Vector3();
      box.getSize(size);
      return {
        text: (face && face.userData && face.userData.label) || '',
        x: Math.round(g.position.x * 10) / 10,
        y: Math.round(g.position.y * 10) / 10,
        z: Math.round(g.position.z * 10) / 10,
        w: Math.round(size.x),
        h: Math.round(size.z),
        tiltDeg: Math.round((g.rotation.z * 180) / Math.PI)
      };
    }),
    boardCount: () => billboardGroup.children.length,
    propCount: () => eraPropGroup.children.length,
    // Live colors of the 3D player token, so a test can prove the outfit locker
    // actually repaints the cap on the street (not just the DOM).
    playerToken: () => {
      const parts = capParts.get('player_cap');
      if (!parts || !parts.wax || !parts.skirt) return null;
      return {
        fill: '#' + parts.wax.material.color.getHexString(),
        rim: '#' + parts.skirt.material.color.getHexString()
      };
    },
    anchors: () => facadeAnchors.slice(),
    setBoardsVisible: (v) => { billboardGroup.visible = !!v; },
    refreshFromNostalgia: () => refreshFromNostalgia(),
    // Reads the actual framebuffer at every board's projected center, so a test
    // can prove the boards paint pixels (and that they vanish when hidden).
    sampleBoardCenters: () => {
      renderer.render(scene, camera);
      const gl = renderer.getContext();
      const bw = gl.drawingBufferWidth;
      const bh = gl.drawingBufferHeight;
      return billboardGroup.children.map((g) => {
        const v = new THREE.Vector3(g.position.x, g.position.y, g.position.z).project(camera);
        const px = Math.max(0, Math.min(bw - 1, Math.round((v.x * 0.5 + 0.5) * bw)));
        const py = Math.max(0, Math.min(bh - 1, Math.round((v.y * 0.5 + 0.5) * bh)));
        const buf = new Uint8Array(4);
        gl.readPixels(px, py, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, buf);
        return { onScreen: v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1, rgb: [buf[0], buf[1], buf[2]] };
      });
    }
  };

  /** Bring the 3D world in line with the pack layer right now.
   *
   * Not every environment delivers frames on schedule: a background tab, a phone
   * under memory pressure and a software renderer can all starve requestAnimationFrame
   * for seconds at a time (measured here: a control rAF loop froze alongside the
   * engine's). Anything the player can see must therefore also be refreshed from the
   * pack layer's own notifications, so a reload never leaves the token wearing the
   * pre-pack colour or the boards showing another block.
   */
  function refreshFromNostalgia() {
    const api = nostApi();
    if (!api) return false;
    const hoodKey = (typeof currentHood !== 'undefined') ? currentHood : 'brooklyn';
    if (hoodKey !== activeHoodKey) {
      activeHoodKey = hoodKey;
      rebuildHoodDiorama(hoodKey);
    }
    if (!billboardsBuiltFromApi || boardSignature(api) !== billboardSig || billboardGroup.children.length === 0) {
      buildBillboards(hoodKey);
    }
    if (propSignature(api) !== propSig) buildEraProps(hoodKey);
    applyNostalgiaPalette(api);
    const fit = (typeof api.capColors === 'function') ? api.capColors() : null;
    if (fit && fit.fill) getOrCreateCapMesh('player_cap', fit.fill, fit.stroke);
    return true;
  }

  // The pack layer settles asynchronously (fetch) and announces itself through this
  // callback plus an 'asphalt:outfit' event; both are hooked so the 3D world catches
  // up without waiting for a frame.
  try {
    const priorAfterPacks = (typeof window !== 'undefined') ? window.__asphaltAfterPacks : null;
    if (typeof window !== 'undefined') {
      window.__asphaltAfterPacks = function () {
        if (typeof priorAfterPacks === 'function') { try { priorAfterPacks(); } catch (e) {} }
        try { refreshFromNostalgia(); } catch (e) {}
      };
      window.addEventListener('asphalt:outfit', function () {
        try { refreshFromNostalgia(); } catch (e) {}
      });
      window.addEventListener('asphalt:block', function () {
        try { refreshFromNostalgia(); } catch (e) {}
      });
    }
  } catch (e) { /* a missing hook must not stop the engine from booting */ }

  function rebuildHoodDiorama(hoodKey) {
    // NOSTALGIA_DIORAMA_ENTRY
    while (hoodGroup.children.length > 0) {
      hoodGroup.remove(hoodGroup.children[0]);
    }
    dynamicLandmarks = [];
    // Boards + era props live inside the diorama group so a rebuild clears them too.
    hoodGroup.add(billboardGroup, eraPropGroup);

    updateSkyTexture(hoodKey);
    skyTex.needsUpdate = true;

    const towerSpecs = [
      [-120, 690, 95, 70, 290], [40, 710, 110, 80, 340], [210, 700, 90, 70, 260],
      [510, 710, 105, 80, 350], [670, 695, 95, 70, 310], [830, 705, 110, 75, 280]
    ];
    towerSpecs.forEach(([tx, ty, tw, td, th], idx) => {
      const tMesh = new THREE.Mesh(
        new THREE.BoxGeometry(tw, td, th),
        new THREE.MeshStandardMaterial({
          map: idx % 2 === 0 ? skylineTex1 : skylineTex2,
          roughness: 0.65
        })
      );
      tMesh.position.set(tx, ty, th / 2);
      hoodGroup.add(tMesh);
    });

    if (hoodKey === 'brooklyn') {
      const bridgeGroup = new THREE.Group();
      const stoneMat = new THREE.MeshStandardMaterial({ color: 0xC9B79C, roughness: 0.65 });
      const leftPillar = new THREE.Mesh(new THREE.BoxGeometry(26, 36, 310), stoneMat);
      leftPillar.position.set(-34, 0, 155);
      const rightPillar = new THREE.Mesh(new THREE.BoxGeometry(26, 36, 310), stoneMat);
      rightPillar.position.set(34, 0, 155);
      const centerPier = new THREE.Mesh(new THREE.BoxGeometry(22, 36, 310), stoneMat);
      centerPier.position.set(0, 0, 155);
      const topLint = new THREE.Mesh(new THREE.BoxGeometry(102, 42, 36), stoneMat);
      topLint.position.set(0, 0, 295);
      const midDeck = new THREE.Mesh(new THREE.BoxGeometry(520, 28, 12), stoneMat);
      midDeck.position.set(0, 0, 135);
      bridgeGroup.add(leftPillar, rightPillar, centerPier, topLint, midDeck);

      const cableMat = new THREE.MeshBasicMaterial({ color: 0xFFF3B0 });
      for (let c = -4; c <= 4; c++) {
        if (c === 0) continue;
        const cable = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 220, 6), cableMat);
        cable.position.set(c * 45, -10, 215);
        cable.rotation.z = c * 0.18;
        bridgeGroup.add(cable);
      }
      bridgeGroup.position.set(360, 640, 0);
      hoodGroup.add(bridgeGroup);

      const bDefs = [
        { x: -35, y: 505, w: 115, d: 80, h: 175, wallHex: 0xB24C34, trimHex: 0xE6CCB2, rows: 3, cols: 3, hasStoop: true, fireEscape: false },
        { x: 92,  y: 505, w: 125, d: 84, h: 195, wallHex: 0xC85A32, trimHex: 0xF4A261, rows: 3, cols: 3, awningText: "PAPI'S BODEGA", awningSub: "HEROES • 25¢ SODAS • SPALDEENS", awningHex: 0xE63946, fireEscape: true },
        { x: 228, y: 505, w: 125, d: 82, h: 185, wallHex: 0x8F3B2B, trimHex: 0xDDB892, rows: 3, cols: 3, hasStoop: true, fireEscape: true },
        { x: 364, y: 505, w: 125, d: 84, h: 205, wallHex: 0xD96B27, trimHex: 0xFFF3B0, rows: 4, cols: 3, awningText: "FULTON RECORDS", awningSub: "84 FUNK • BOOMBOXES • TAPES", awningHex: 0x00B4D8, fireEscape: false },
        { x: 500, y: 505, w: 125, d: 82, h: 188, wallHex: 0xA4422D, trimHex: 0xE6CCB2, rows: 3, cols: 3, hasStoop: true, fireEscape: true },
        { x: 636, y: 505, w: 125, d: 84, h: 198, wallHex: 0xBC4749, trimHex: 0xF2E8CF, rows: 3, cols: 3, awningText: "SAL'S SLICE", awningSub: "HOT SICILIAN • ITALIAN ICES", awningHex: 0x2EC4B6, fireEscape: false },
        { x: 765, y: 505, w: 115, d: 80, h: 175, wallHex: 0x9E3F29, trimHex: 0xDDB892, rows: 3, cols: 3, hasStoop: true, fireEscape: false }
      ];
      bDefs.forEach(b => hoodGroup.add(createDetailedBuilding(b)));
      collectFacade(bDefs);
      hoodGroup.add(createRooftopWaterTower(228, 505, 198));
      hoodGroup.add(createRooftopWaterTower(500, 505, 200));
      hoodGroup.add(createStreetTree(160, 418));
      hoodGroup.add(createStreetTree(435, 418));

    } else if (hoodKey === 'chicago') {
      const elViaduct = new THREE.Group();
      const steelMat = new THREE.MeshStandardMaterial({ color: 0x2B2D42, metalness: 0.8, roughness: 0.35 });
      const girder = new THREE.Mesh(new THREE.BoxGeometry(1100, 36, 14), steelMat);
      girder.position.set(360, 465, 96);
      elViaduct.add(girder);
      for (let px = -40; px <= 760; px += 130) {
        const col = new THREE.Mesh(new THREE.BoxGeometry(14, 14, 115), steelMat);
        col.position.set(px, 442, 58);
        elViaduct.add(col);
      }
      hoodGroup.add(elViaduct);

      const trainGroup = new THREE.Group();
      for (let c = 0; c < 4; c++) {
        const car = new THREE.Mesh(
          new THREE.BoxGeometry(92, 26, 28),
          new THREE.MeshStandardMaterial({ color: 0xCED4DA, metalness: 0.75, roughness: 0.25 })
        );
        car.position.set(c * 98, 0, 118);
        const stripe = new THREE.Mesh(
          new THREE.BoxGeometry(93, 27, 6),
          new THREE.MeshStandardMaterial({ color: 0xE63946, emissive: 0xE63946, emissiveIntensity: 0.3 })
        );
        stripe.position.set(c * 98, 0, 114);
        const winRow = new THREE.Mesh(
          new THREE.BoxGeometry(82, 28, 10),
          new THREE.MeshStandardMaterial({ color: 0xFFE66D, emissive: 0xFFB703, emissiveIntensity: 0.9 })
        );
        winRow.position.set(c * 98, 0, 122);
        trainGroup.add(car, stripe, winRow);
      }
      trainGroup.position.set(120, 455, 0);
      hoodGroup.add(trainGroup);
      dynamicLandmarks.push({ type: 'train', group: trainGroup });

      const bDefs = [
        { x: 40,  y: 520, w: 140, d: 82, h: 195, wallHex: 0x6C757D, trimHex: 0xE9ECEF, rows: 3, cols: 3, hasStoop: true, fireEscape: true },
        { x: 195, y: 520, w: 145, d: 84, h: 215, wallHex: 0xB5442E, trimHex: 0xFFD166, rows: 4, cols: 3, awningText: "BRONZEVILLE JAZZ", awningSub: "SOUTH SIDE SOUL • LIVE HORNS", awningHex: 0x7209B7, fireEscape: false },
        { x: 360, y: 520, w: 150, d: 84, h: 230, wallHex: 0x495057, trimHex: 0xF8F9FA, rows: 4, cols: 4, awningText: "HAROLD'S SHACK", awningSub: "MILD SAUCE • HOT WINGS", awningHex: 0xE63946, fireEscape: true },
        { x: 525, y: 520, w: 145, d: 82, h: 205, wallHex: 0x8D3B29, trimHex: 0xE6CCB2, rows: 3, cols: 3, hasStoop: true, fireEscape: true },
        { x: 680, y: 520, w: 140, d: 82, h: 195, wallHex: 0x5C677D, trimHex: 0xDEE2E6, rows: 3, cols: 3, awningText: "SOUTH SIDE BARBER", awningSub: "FADES • RECORD SHOP", awningHex: 0x00B4D8, fireEscape: false }
      ];
      bDefs.forEach(b => hoodGroup.add(createDetailedBuilding(b)));
      collectFacade(bDefs);
      hoodGroup.add(createRooftopWaterTower(360, 520, 240));

    } else if (hoodKey === 'la') {
      const bDefs = [
        { x: 55,  y: 510, w: 155, d: 84, h: 155, wallHex: 0xF4A261, trimHex: 0xFFF3B0, rows: 2, cols: 3, awningText: "CRENSHAW VIP", awningSub: "DAYTON WIRE WHEELS • HYDRAULICS", awningHex: 0xFF007F, fireEscape: false },
        { x: 230, y: 510, w: 165, d: 84, h: 165, wallHex: 0x2EC4B6, trimHex: 0xFFE66D, rows: 2, cols: 4, awningText: "SLASOUL SKATE", awningSub: "BOOGIE ROLLER RINK • 88 BEATS", awningHex: 0x7209B7, fireEscape: false },
        { x: 405, y: 510, w: 160, d: 88, h: 225, wallHex: 0xFF9F1C, trimHex: 0x00F5D4, rows: 3, cols: 3, awningText: "VISION THEATER", awningSub: "LEIMERT PARK ART DECO LANDMARK", awningHex: 0xE63946, fireEscape: false },
        { x: 585, y: 510, w: 165, d: 84, h: 158, wallHex: 0xE76F51, trimHex: 0xFFF3B0, rows: 2, cols: 3, awningText: "TACOS & DONUTS", awningSub: "24 HR DRIVE-IN • ORANGE BANG", awningHex: 0xFB8500, fireEscape: false }
      ];
      bDefs.forEach(b => hoodGroup.add(createDetailedBuilding(b)));
      collectFacade(bDefs);
      const spire = new THREE.Mesh(
        new THREE.CylinderGeometry(6, 12, 85, 12),
        new THREE.MeshStandardMaterial({ color: 0x00F5D4, emissive: 0x00F5D4, emissiveIntensity: 0.7 })
      );
      spire.rotation.x = Math.PI / 2;
      spire.position.set(405, 480, 270);
      hoodGroup.add(spire);

      [20, 145, 315, 495, 675].forEach(px => hoodGroup.add(createPalmTree(px, 418)));

    } else if (hoodKey === 'pueblo') {
      const mtnMat = new THREE.MeshStandardMaterial({ color: 0x4A4E69, roughness: 0.85 });
      const snowMat = new THREE.MeshStandardMaterial({ color: 0xFFFDF7, emissive: 0xFFD166, emissiveIntensity: 0.25 });
      [[140, 680, 260, 320], [380, 700, 310, 370], [610, 680, 270, 310]].forEach(([mx, my, mr, mh]) => {
        const peak = new THREE.Mesh(new THREE.ConeGeometry(mr, mh, 7), mtnMat);
        peak.rotation.x = Math.PI / 2;
        peak.position.set(mx, my, mh / 2);
        const cap = new THREE.Mesh(new THREE.ConeGeometry(mr * 0.36, mh * 0.36, 7), snowMat);
        cap.rotation.x = Math.PI / 2;
        cap.position.set(mx, my - 2, mh * 0.84);
        hoodGroup.add(peak, cap);
      });

      const bDefs = [
        { x: 65,  y: 510, w: 160, d: 84, h: 175, wallHex: 0xBC4749, trimHex: 0xF2E8CF, rows: 3, cols: 3, awningText: "UNION AVE DEPOT", awningSub: "PUEBLO HISTORIC DISTRICT '86", awningHex: 0xD90429, fireEscape: false },
        { x: 245, y: 510, w: 165, d: 84, h: 185, wallHex: 0xD4A373, trimHex: 0xFEFAE0, rows: 3, cols: 3, awningText: "SLOPPER DINER", awningSub: "ROASTED PUEBLO GREEN CHILE", awningHex: 0x38B000, fireEscape: false },
        { x: 430, y: 510, w: 165, d: 84, h: 195, wallHex: 0x9E2A2B, trimHex: 0xFFD166, rows: 3, cols: 4, awningText: "BESSEMER PRIDE", awningSub: "STEEL CITY NEIGHBORHOOD CLUB", awningHex: 0x0077B6, fireEscape: true },
        { x: 615, y: 510, w: 160, d: 84, h: 175, wallHex: 0xB56576, trimHex: 0xF2E8CF, rows: 3, cols: 3, hasStoop: true, fireEscape: false }
      ];
      bDefs.forEach(b => hoodGroup.add(createDetailedBuilding(b)));
      collectFacade(bDefs);
      hoodGroup.add(createStreetTree(155, 418));
      hoodGroup.add(createStreetTree(525, 418));
    }

    // Boards + props hang off the freshly built facades.
    buildBillboards(hoodKey);
    buildEraProps(hoodKey);
  }

  rebuildHoodDiorama('brooklyn');
  activeHoodKey = 'brooklyn';

  // =========================================================================
  // 3. 3D MODE SPECIFIC ARCHITECTURAL PROPS (HOME STOOP ATTACHED ON SIDEWALK)
  // =========================================================================
  const stoopStepsGroup = new THREE.Group();
  worldGroup.add(stoopStepsGroup);
  // Attached directly to the front facade of Brownstone #228 (x=228, front wall y3d=464)
  // and stepping forward onto the raised bluestone sidewalk (y3d=420..464, z=14+).
  const homeStoopX = 228;
  const frontWallY = 464;
  // Grand Brownstone Front Doorway Frame & Archway attached to the home wall
  const doorArch = new THREE.Mesh(
    new THREE.BoxGeometry(44, 8, 52),
    new THREE.MeshStandardMaterial({ color: 0xE6CCB2, roughness: 0.42 })
  );
  doorArch.position.set(homeStoopX, frontWallY - 1, 56);
  stoopStepsGroup.add(doorArch);

  const oakDoor = new THREE.Mesh(
    new THREE.BoxGeometry(30, 6, 42),
    new THREE.MeshStandardMaterial({ color: 0x5C2C16, roughness: 0.35 })
  );
  oakDoor.position.set(homeStoopX, frontWallY - 3, 52);
  stoopStepsGroup.add(oakDoor);

  // Illuminated "#228 HOME STOOP TARGET" plaque above the doorway
  const stoopSignMesh = new THREE.Mesh(
    new THREE.BoxGeometry(118, 4, 22),
    new THREE.MeshStandardMaterial({ map: makeStoopBannerTex(), emissive: 0x221100, emissiveIntensity: 0.35, roughness: 0.25 })
  );
  stoopSignMesh.position.set(homeStoopX, frontWallY - 4, 92);
  stoopStepsGroup.add(stoopSignMesh);

  // 4 Grand Brownstone Stoop Steps descending from the front door onto the sidewalk
  const stoopTargetDots = [];
  for (let idx = 0; idx < 4; idx++) {
    const stepY = frontWallY - 7 - idx * 9.5; // 457, 447.5, 438, 428.5 (all on the sidewalk!)
    const zTop = 44 - idx * 7.5;             // 44, 36.5, 29, 21.5 above sidewalk
    const stepH = Math.max(8, zTop - 12);
    const stepW = 68 + idx * 4;
    const stepMesh = new THREE.Mesh(
      new THREE.BoxGeometry(stepW, 9.5, stepH),
      new THREE.MeshStandardMaterial({ color: idx % 2 === 0 ? 0xD95338 : 0xB84028, roughness: 0.45 })
    );
    stepMesh.position.set(homeStoopX, stepY, 12 + stepH / 2);
    stepMesh.castShadow = true;
    stepMesh.receiveShadow = true;
    stoopStepsGroup.add(stepMesh);

    // Sandstone 45-degree bullnose lip on each step riser
    const bullnose = new THREE.Mesh(
      new THREE.BoxGeometry(stepW + 4, 10.5, 3.2),
      new THREE.MeshStandardMaterial({ color: 0xFFE6A7, roughness: 0.3 })
    );
    bullnose.position.set(homeStoopX, stepY - 0.5, zTop + 1.2);
    stoopStepsGroup.add(bullnose);

    // Glowing Gold 45-degree corner sweet-spot target beacon on the step edge
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(4.2, 16, 16),
      new THREE.MeshStandardMaterial({ color: 0xFFD166, emissive: 0xFF9F1C, emissiveIntensity: 0.9, metalness: 0.4, roughness: 0.15 })
    );
    beacon.position.set(homeStoopX - 18 + idx * 10, stepY - 4.8, zTop + 2.5);
    stoopStepsGroup.add(beacon);
    stoopTargetDots.push(beacon);
  }

  // Wrought-iron brownstone stoop cheek walls & handrails anchored to the sidewalk
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x1D1E2C, metalness: 0.78, roughness: 0.25 });
  [-36, 36].forEach(dx => {
    const balustrade = new THREE.Mesh(
      new THREE.BoxGeometry(4.5, 42, 26),
      new THREE.MeshStandardMaterial({ color: 0xC86D51, roughness: 0.55 })
    );
    balustrade.position.set(homeStoopX + dx, frontWallY - 21, 25);
    stoopStepsGroup.add(balustrade);

    const railBar = new THREE.Mesh(new THREE.BoxGeometry(3, 44, 3.5), ironMat);
    railBar.position.set(homeStoopX + dx, frontWallY - 21, 41);
    railBar.rotation.x = 0.42;
    stoopStepsGroup.add(railBar);

    const newelPost = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.8, 28, 12), ironMat);
    newelPost.rotation.x = Math.PI / 2;
    newelPost.position.set(homeStoopX + dx, frontWallY - 41, 26);
    stoopStepsGroup.add(newelPost);
  });

  // =========================================================================
  // 4. REAL 3D DYNAMIC ACTORS: ERA-AUTHENTIC 1978 CHECKER CAB & BROUGHAM CRUISER
  // =========================================================================
  function makeCheckerBeltTex() {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 32;
    const g = c.getContext('2d');
    for (let r = 0; r < 2; r++) {
      for (let col = 0; col < 16; col++) {
        g.fillStyle = (r + col) % 2 === 0 ? '#1C1613' : '#FFFDF9';
        g.fillRect(col * 16, r * 16, 16, 16);
      }
    }
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    return tex;
  }
  const checkerBeltTex = makeCheckerBeltTex();

  function create3DCruiser(bodyHex, roofHex, isTaxi) {
    const car = new THREE.Group();
    const paintMat = new THREE.MeshPhysicalMaterial({
      color: bodyHex,
      metalness: 0.48,
      roughness: 0.2,
      clearcoat: 1.0,
      clearcoatRoughness: 0.12
    });
    const roofMat = new THREE.MeshStandardMaterial({ color: roofHex, roughness: 0.32, metalness: 0.2 });
    const chromeMat = new THREE.MeshStandardMaterial({ color: 0xF8F9FA, metalness: 0.96, roughness: 0.08 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x1D3557,
      emissive: 0x3D5A80,
      emissiveIntensity: 0.18,
      metalness: 0.18,
      roughness: 0.08,
      transmission: 0.35,
      transparent: true,
      opacity: 0.88
    });

    // Lower sculpted 1978 Checker Marathon / Brougham body
    const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(118, 36, 12.5), paintMat);
    lowerBody.position.set(58, 0, 11.2);
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    car.add(lowerBody);

    // Sculpted upper hood & rear decklid bevel with classic center hood crease
    const hoodDeck = new THREE.Mesh(new THREE.BoxGeometry(114, 33.5, 4.2), paintMat);
    hoodDeck.position.set(58, 0, 18.2);
    hoodDeck.castShadow = true;
    car.add(hoodDeck);

    const hoodCrease = new THREE.Mesh(new THREE.BoxGeometry(34, 2.2, 1.4), chromeMat);
    hoodCrease.position.set(98, 0, 20.4);
    car.add(hoodCrease);

    // Era-authentic side beltline: Black/White Checker Stripe for NYC Cab, or Woodgrain/Chrome Brougham Trim
    [-18.4, 18.4].forEach(sy => {
      if (isTaxi) {
        const checkerStrip = new THREE.Mesh(
          new THREE.BoxGeometry(112, 1.1, 3.6),
          new THREE.MeshBasicMaterial({ map: checkerBeltTex })
        );
        checkerStrip.position.set(58, sy, 15.2);
        car.add(checkerStrip);
      } else {
        const woodPanel = new THREE.Mesh(
          new THREE.BoxGeometry(108, 1.0, 4.2),
          new THREE.MeshStandardMaterial({ color: 0x7F4F24, roughness: 0.45 })
        );
        woodPanel.position.set(58, sy, 14.2);
        car.add(woodPanel);
      }
      const trim = new THREE.Mesh(new THREE.BoxGeometry(112, 1.3, 1.8), chromeMat);
      trim.position.set(58, sy, 11.8);
      car.add(trim);
    });

    // Classic Greenhouse Cabin + Chrome A/B/C Pillars + Sloped Windshield & Rear Glass
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(56, 30.5, 12.5), roofMat);
    cabin.position.set(56, 0, 25.5);
    cabin.castShadow = true;
    car.add(cabin);

    const windshield = new THREE.Mesh(new THREE.BoxGeometry(16, 28.5, 11.2), glassMat);
    windshield.position.set(85, 0, 24);
    windshield.rotation.y = 0.38;
    car.add(windshield);

    const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(14, 28.5, 11.2), glassMat);
    rearGlass.position.set(27, 0, 24);
    rearGlass.rotation.y = -0.35;
    car.add(rearGlass);

    const sideWindows = new THREE.Mesh(new THREE.BoxGeometry(49, 31.6, 8.8), glassMat);
    sideWindows.position.set(56, 0, 24.6);
    car.add(sideWindows);

    // Chrome Side Mirrors
    [-19.5, 19.5].forEach(my => {
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(3.5, 4.2, 2.8), chromeMat);
      mirror.position.set(78, my, 20.5);
      car.add(mirror);
    });

    // Iconic NYC Medallion Taxi Roof Light Box (for yellow Checker cab)
    if (isTaxi) {
      const domeBase = new THREE.Mesh(new THREE.BoxGeometry(20, 14, 1.8), chromeMat);
      domeBase.position.set(60, 0, 32.2);
      const dome = new THREE.Mesh(
        new THREE.BoxGeometry(17, 11.5, 5.5),
        new THREE.MeshStandardMaterial({ color: 0xFFF3B0, emissive: 0xFFB703, emissiveIntensity: 1.0 })
      );
      dome.position.set(60, 0, 35.2);
      car.add(domeBase, dome);
    }

    // Chrome Front Vertical-Slat Grille + Heavy 1970s Bumpers + Empire Gold License Plates
    const grille = new THREE.Mesh(new THREE.BoxGeometry(3.2, 25, 8.4), chromeMat);
    grille.position.set(117.2, 0, 12.2);
    const fBumper = new THREE.Mesh(new THREE.BoxGeometry(6.5, 39, 5.8), chromeMat);
    fBumper.position.set(119, 0, 8.6);
    const rBumper = new THREE.Mesh(new THREE.BoxGeometry(6.5, 39, 5.8), chromeMat);
    rBumper.position.set(-3, 0, 8.6);
    car.add(grille, fBumper, rBumper);

    const plateMat = new THREE.MeshStandardMaterial({ color: 0xF4C430, roughness: 0.35 });
    const fPlate = new THREE.Mesh(new THREE.BoxGeometry(1.2, 9, 4.2), plateMat);
    fPlate.position.set(122.2, 0, 8.2);
    const rPlate = new THREE.Mesh(new THREE.BoxGeometry(1.2, 9, 4.2), plateMat);
    rPlate.position.set(-6.2, 0, 8.2);
    car.add(fPlate, rPlate);

    // Dual Quad-Bezel Halogen Headlights & Ruby Taillights
    const headMat = new THREE.MeshStandardMaterial({ color: 0xFFFDF7, emissive: 0xFFE066, emissiveIntensity: 1.4 });
    const tailMat = new THREE.MeshStandardMaterial({ color: 0xD9381E, emissive: 0xE63946, emissiveIntensity: 1.15 });
    [-12.2, 12.2].forEach(ly => {
      const hl = new THREE.Mesh(new THREE.BoxGeometry(2.8, 7.2, 4.4), headMat);
      hl.position.set(117.8, ly, 13.8);
      const tl = new THREE.Mesh(new THREE.BoxGeometry(2.8, 8.0, 4.4), tailMat);
      tl.position.set(-1.2, ly, 13.8);
      car.add(hl, tl);
    });

    // Properly oriented Cylindrical Wheels with Chrome Hubcaps & Classic Whitewalls
    const tireGeo = new THREE.CylinderGeometry(10.8, 10.8, 7.8, 24);
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x141218, roughness: 0.72 });
    const whitewallGeo = new THREE.CylinderGeometry(8.2, 8.2, 8.1, 20);
    const whitewallMat = new THREE.MeshStandardMaterial({ color: 0xF8F9FA, roughness: 0.38 });
    const rimGeo = new THREE.CylinderGeometry(5.5, 5.5, 8.5, 16);
    [[24, -18.6], [92, -18.6], [24, 18.6], [92, 18.6]].forEach(([wx, wy]) => {
      const wheelGroup = new THREE.Group();
      const wheel = new THREE.Mesh(tireGeo, tireMat);
      const ww = new THREE.Mesh(whitewallGeo, whitewallMat);
      const rim = new THREE.Mesh(rimGeo, chromeMat);
      wheelGroup.add(wheel, ww, rim);
      wheelGroup.position.set(wx, wy, 10.8);
      car.add(wheelGroup);
    });
    return car;
  }

  const cruiserA = create3DCruiser(0xFFB703, 0x1C1613, true);  // Classic 80s NYC Yellow Medallion Cab
  const cruiserB = create3DCruiser(0xE63946, 0xFFFDF8, false); // Cherry Red Two-Tone Brougham Cruiser
  scene.add(cruiserA, cruiserB);

  const capMeshes = new Map();
  function getOrCreateCapMesh(id, waxColor, rimColor) {
    if (capMeshes.has(id)) {
      // Colours belong to the player, not to the moment the mesh happened to be
      // built. The first frame after a load can run before the nostalgia layer
      // exists; re-applying here means the token is never left wearing that
      // frame's fallback until some later frame happens to arrive.
      const have = capParts.get(id);
      try {
        if (have && have.wax && have.wax.material) have.wax.material.color.set(waxColor || 0xE63946);
        if (have && have.skirt && have.skirt.material) have.skirt.material.color.set(rimColor || 0xFFD166);
      } catch (e) { /* an unparseable colour leaves the token as it was */ }
      return capMeshes.get(id);
    }
    const g = new THREE.Group();
    const skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(15, 17.5, 8.5, 20),
      new THREE.MeshStandardMaterial({ color: rimColor || 0xFFD166, metalness: 0.82, roughness: 0.22 })
    );
    skirt.rotation.x = Math.PI / 2;
    skirt.position.z = 4.25;
    skirt.castShadow = true;
    g.add(skirt);

    const wax = new THREE.Mesh(
      new THREE.CylinderGeometry(13.2, 13.2, 7.2, 24),
      new THREE.MeshStandardMaterial({ color: waxColor || 0xE63946, roughness: 0.25, metalness: 0.1 })
    );
    wax.rotation.x = Math.PI / 2;
    wax.position.z = 5.2;
    g.add(wax);

    const penny = new THREE.Mesh(
      new THREE.CylinderGeometry(7.8, 7.8, 7.8, 20),
      new THREE.MeshStandardMaterial({ color: 0xD97736, metalness: 0.88, roughness: 0.2 })
    );
    penny.rotation.x = Math.PI / 2;
    penny.position.z = 5.6;
    g.add(penny);

    scene.add(g);
    capMeshes.set(id, g);
    capParts.set(id, { skirt, wax, penny });
    return g;
  }

  const marbleMeshes = new Map();
  function getOrCreateMarbleMesh(id, colHex, radius) {
    if (marbleMeshes.has(id)) return marbleMeshes.get(id);
    const g = new THREE.Group();
    const r = (radius || 11) * 1.3;
    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(r, 24, 24),
      new THREE.MeshPhysicalMaterial({
        color: colHex || 0x00F5D4,
        metalness: 0.05,
        roughness: 0.06,
        transmission: 0.62,
        transparent: true,
        opacity: 0.94,
        clearcoat: 1.0
      })
    );
    sphere.castShadow = true;
    g.add(sphere);

    const ribbon = new THREE.Mesh(
      new THREE.TorusKnotGeometry(r * 0.42, r * 0.13, 32, 8),
      new THREE.MeshStandardMaterial({ color: 0xFFFFFF, emissive: colHex || 0xFFD166, emissiveIntensity: 0.45 })
    );
    g.add(ribbon);
    scene.add(g);
    marbleMeshes.set(id, { group: g, r });
    return marbleMeshes.get(id);
  }

  const spaldeenMesh = new THREE.Mesh(
    new THREE.SphereGeometry(15.5, 28, 28),
    new THREE.MeshStandardMaterial({
      color: 0xFF4D8D,
      emissive: 0xFF0055,
      emissiveIntensity: 0.2,
      roughness: 0.32,
      metalness: 0.08
    })
  );
  spaldeenMesh.castShadow = true;
  scene.add(spaldeenMesh);

  const fsPuckMeshes = [];
  const puckColors = [0x00B4D8, 0xFFB703, 0x38B000, 0xFF0055];
  for (let i = 0; i < 4; i++) {
    const pg = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(20, 22, 9, 24),
      new THREE.MeshStandardMaterial({ color: 0xFFFDF8, roughness: 0.3 })
    );
    base.rotation.x = Math.PI / 2;
    base.position.z = 4.5;
    base.castShadow = true;
    const top = new THREE.Mesh(
      new THREE.CylinderGeometry(16, 16, 11, 24),
      new THREE.MeshStandardMaterial({ color: puckColors[i], metalness: 0.35, roughness: 0.25 })
    );
    top.rotation.x = Math.PI / 2;
    top.position.z = 6;
    pg.add(base, top);
    scene.add(pg);
    fsPuckMeshes.push(pg);
  }

  const jackMeshes = [];
  function create3DJack() {
    const jg = new THREE.Group();
    const metalMat = new THREE.MeshStandardMaterial({ color: 0xFFD166, metalness: 0.88, roughness: 0.18 });
    const tipMat = new THREE.MeshStandardMaterial({ color: 0xFF0055, metalness: 0.5, roughness: 0.25 });
    const cylGeo = new THREE.CylinderGeometry(2.4, 2.4, 32, 10);
    const a1 = new THREE.Mesh(cylGeo, metalMat);
    const a2 = new THREE.Mesh(cylGeo, metalMat);
    a2.rotation.z = Math.PI / 2;
    const a3 = new THREE.Mesh(cylGeo, metalMat);
    a3.rotation.x = Math.PI / 2;
    jg.add(a1, a2, a3);
    const tipGeo = new THREE.SphereGeometry(4.2, 12, 12);
    [[-16, 0, 0], [16, 0, 0], [0, -16, 0], [0, 16, 0]].forEach(([tx, ty, tz]) => {
      const tip = new THREE.Mesh(tipGeo, tipMat);
      tip.position.set(tx, ty, tz);
      jg.add(tip);
    });
    jg.traverse(o => { if (o.isMesh) o.castShadow = true; });
    scene.add(jg);
    return jg;
  }
  for (let i = 0; i < 12; i++) jackMeshes.push(create3DJack());

  const surfaceColors = {
    asphalt: 0x34323E,
    cement:  0x8D99AE,
    gravel:  0x7F6A54,
    tennis:  0x1B7A43,
    gym:     0xC97A3E,
    marble:  0xE2ECE9
  };

  function syncAndRender3D() {
    requestAnimationFrame(syncAndRender3D);
    const t = performance.now() * 0.001;

    camera.position.x = CAM_BASE.x + Math.sin(t * 0.45) * 8;
    camera.position.z = CAM_BASE.z + Math.cos(t * 0.35) * 4;
    camera.lookAt(CAM_LOOK);

    const hoodKey = (typeof currentHood !== 'undefined') ? currentHood : 'brooklyn';
    if (hoodKey !== activeHoodKey) {
      activeHoodKey = hoodKey;
      rebuildHoodDiorama(hoodKey);
    }

    // Content packs can land after boot (fetch) and the player can swap blocks:
    // refresh boards, era props and palette only when the content really changed.
    const nost = nostApi();
    if (nost) {
      const bSig = boardSignature(nost);
      if (!billboardsBuiltFromApi || bSig !== billboardSig || billboardGroup.children.length === 0) {
        buildBillboards(hoodKey);
      }
      const pSig = propSignature(nost);
      if (pSig !== propSig) buildEraProps(hoodKey);
      applyNostalgiaPalette(nost);
    }

    if (typeof currentSurface !== 'undefined' && surfaceColors[currentSurface]) {
      asphaltMat.color.setHex(surfaceColors[currentSurface]);
      // The block's palette owns the asphalt tone (era-true tar, sun-bleached, etc).
      if (currentSurface === 'asphalt' && asphaltTint) {
        asphaltMat.color.lerp(scratchColor.set(asphaltTint), 0.6);
      }
      asphaltMat.roughness = currentSurface === 'marble' ? 0.18 : (currentSurface === 'gym' ? 0.3 : 0.76);
    }

    sprayDrops.forEach(d => {
      const p = (t * 1.6 + d.phase) % 1;
      d.mesh.position.set(-p * 68, -p * 32, 26 + Math.sin(p * Math.PI) * 28);
      d.mesh.scale.setScalar(1 - p * 0.4);
    });

    const beatScale = 1 + Math.sin(t * 14) * 0.14;
    wL.scale.set(beatScale, 1, beatScale);
    wR.scale.set(beatScale, 1, beatScale);

    dynamicLandmarks.forEach(lm => {
      if (lm.type === 'train') {
        lm.group.position.x = ((t * 85) % 1100) - 350;
      }
    });

    // Separate eastbound (south side of yellow line) and westbound (north side of yellow line) lanes so cars NEVER collide!
    const c1x = ((Date.now() * 0.042) % 1080) - 220;
    const c2x = 920 - ((Date.now() * 0.033) % 1080);
    cruiserA.position.set(c1x, 360, 0);
    cruiserB.position.set(c2x, 405, 0);
    cruiserB.rotation.z = Math.PI;

    const mode = (typeof currentMode !== 'undefined') ? currentMode : 'skully';
    stoopStepsGroup.visible = (mode === 'stoopball');
    manholeGroup.visible = (mode === 'stoopball');
    if (mode === 'stoopball' && typeof stoopTargetDots !== 'undefined') {
      const activeIdx = (typeof stoopMeter !== 'undefined')
        ? (stoopMeter > 0.72 ? 0 : (stoopMeter > 0.52 ? 1 : (stoopMeter > 0.30 ? 2 : 3)))
        : 1;
      stoopTargetDots.forEach((dot, idx) => {
        const s = idx === activeIdx ? (1.35 + Math.sin(t * 12) * 0.25) : 0.85;
        dot.scale.setScalar(s);
      });
    }
    update3DCourtTexture(mode, t);

    capMeshes.forEach(m => { m.visible = false; });
    marbleMeshes.forEach(m => { m.group.visible = false; });
    spaldeenMesh.visible = false;
    fsPuckMeshes.forEach(m => { m.visible = false; });
    jackMeshes.forEach(m => { m.visible = false; });

    if (mode === 'skully' && typeof skullyCap !== 'undefined') {
      const fit = (nost && typeof nost.capColors === 'function') ? nost.capColors() : null;
      // Prefer the pack's colour, then the 2D skin the player is already looking at.
      // The old constant (#FF2A54) existed nowhere else in the app, so a frame that
      // ran before the pack layer was ready painted the token a colour of its own
      // invention.
      const fitFill = (fit && fit.fill) || (typeof skinFill !== 'undefined' ? skinFill : '#F4C430');
      const fitRim = (fit && fit.stroke) || (typeof skinStroke !== 'undefined' ? skinStroke : '#D94E28');
      const playerCap = getOrCreateCapMesh('player_cap', fitFill, fitRim);
      if (fit) tintCap('player_cap', fit.fill, fit.stroke);
      playerCap.visible = true;
      const p3 = to3D(skullyCap.x, skullyCap.y);
      playerCap.position.set(p3.x, p3.y, 1);
      const speed = Math.hypot(skullyCap.vx || 0, skullyCap.vy || 0);
      if (speed > 0.2) playerCap.rotation.z += speed * 0.05;

      if (typeof rivalCaps !== 'undefined') {
        rivalCaps.forEach((rc, idx) => {
          const rm = getOrCreateCapMesh('rival_' + idx, rc.wax, rc.rim);
          rm.visible = true;
          const rp = to3D(rc.x, rc.y);
          rm.position.set(rp.x, rp.y, 1);
        });
      }
    } else if (mode === 'marbles' && typeof marbleTargets !== 'undefined') {
      marbleTargets.forEach((m, idx) => {
        if (m.out) return;
        const mm = getOrCreateMarbleMesh('m_' + idx, m.hue, m.r);
        mm.group.visible = true;
        const p3 = to3D(m.x, m.y);
        mm.group.position.set(p3.x, p3.y, mm.r);
        mm.group.rotation.x += (m.vy || 0) * 0.08 + 0.01;
        mm.group.rotation.y += (m.vx || 0) * 0.08 + 0.01;
      });
      if (typeof marbleTaw !== 'undefined') {
        const sm = getOrCreateMarbleMesh('shooter_taw', '#00F5D4', marbleTaw.r + 2);
        sm.group.visible = true;
        const p3 = to3D(marbleTaw.x, marbleTaw.y);
        sm.group.position.set(p3.x, p3.y, sm.r);
      }
    } else if (mode === 'foursquare' && typeof fsBall !== 'undefined') {
      spaldeenMesh.visible = true;
      const p3 = to3D(fsBall.x, fsBall.y);
      const bounceZ = 16 + Math.abs(Math.sin(t * 7.5)) * 26;
      spaldeenMesh.position.set(p3.x, p3.y, bounceZ);

      const tNow = Date.now() * 0.004;
      const aiPositions = [
        { x: 214 + Math.sin(tNow) * 52 + (fsBall.x - 360) * 0.12, y: 192 + Math.cos(tNow * 1.3) * 18 },
        { x: 506 + Math.cos(tNow) * 52 + (fsBall.x - 360) * 0.14, y: 192 + Math.sin(tNow * 1.1) * 18 },
        { x: 506 + Math.sin(tNow * 1.2) * 52 + (fsBall.x - 360) * 0.12, y: 348 + Math.cos(tNow) * 18 }
      ];
      aiPositions.forEach((pos, idx) => {
        const pm = fsPuckMeshes[idx];
        pm.visible = true;
        const pp = to3D(pos.x, pos.y);
        pm.position.set(pp.x, pp.y, 1);
      });
      if (typeof fsPlayerPad !== 'undefined') {
        const youM = fsPuckMeshes[3];
        youM.visible = true;
        const yp = to3D(fsPlayerPad.x, fsPlayerPad.y);
        youM.position.set(yp.x, yp.y, 1);
      }
    } else if (mode === 'stoopball' && typeof stoopBall !== 'undefined') {
      spaldeenMesh.visible = true;
      const p3 = to3D(stoopBall.x, stoopBall.y);
      const zPos = (typeof stoopBall.z === 'number')
        ? stoopBall.z
        : (stoopBall.inFlight ? 34 + Math.max(0, (360 - stoopBall.y) * 0.45) : 22);
      spaldeenMesh.position.set(p3.x, p3.y, Math.max(15, zPos));
    } else if (mode === 'jacks' && typeof jacksList !== 'undefined') {
      jacksList.forEach((j, idx) => {
        if (idx >= jackMeshes.length) return;
        const jm = jackMeshes[idx];
        jm.visible = !j.picked;
        const p3 = to3D(j.x, j.y);
        jm.position.set(p3.x, p3.y, 13);
        jm.rotation.z = idx * 0.7 + t * 0.6;
        jm.rotation.x = 0.4;
      });
      if (typeof jacksBall !== 'undefined') {
        spaldeenMesh.visible = true;
        const bp = to3D(jacksBall.x, jacksBall.y);
        const hZ = Math.max(15, 16 + (jacksBall.z || 0) * 1.1);
        spaldeenMesh.position.set(bp.x, bp.y, hZ);
      }
    }

    renderer.render(scene, camera);
  }

  syncAndRender3D();
})();
