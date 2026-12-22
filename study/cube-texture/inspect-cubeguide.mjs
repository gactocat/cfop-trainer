// Captures cubeguide.app's three.js scene and renderer through three's devtools hook and lists what draws the cube.
import { chromium } from 'playwright';
const url = process.argv[2] ?? 'https://cubeguide.app/ja/solver/';
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
await page.addInitScript(() => {
  window.__seen = [];
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe', (e) => window.__seen.push(e.detail));
});
await page.goto(url, { waitUntil: 'networkidle' });
await page.waitForTimeout(2500);
const out = await page.evaluate(() => {
  const res = { objects: [] };
  for (const o of window.__seen) {
    if (o.isWebGLRenderer) {
      res.renderer = { pixelRatio: o.getPixelRatio(), toneMapping: o.toneMapping, toneMappingExposure: o.toneMappingExposure, outputColorSpace: o.outputColorSpace, shadowMap: { enabled: o.shadowMap.enabled, type: o.shadowMap.type }, info: { render: { ...o.info.render }, memory: { ...o.info.memory }, programs: o.info.programs?.length } };
    } else if (o.isScene) {
      const mats = new Map(); const geos = new Map(); const lights = []; let meshes = 0;
      o.traverse((n) => {
        if (n.isLight) lights.push({ type: n.type, color: n.color?.getHexString(), intensity: n.intensity, pos: n.position.toArray().map((v) => +v.toFixed(2)), castShadow: n.castShadow, parent: n.parent?.type });
        if (n.isMesh || n.isInstancedMesh) {
          meshes++;
          for (const m of [n.material].flat()) {
            const k = m.uuid;
            if (!mats.has(k)) mats.set(k, { type: m.type, name: m.name, color: m.color?.getHexString(), roughness: m.roughness, metalness: m.metalness, clearcoat: m.clearcoat, clearcoatRoughness: m.clearcoatRoughness, sheen: m.sheen, envMapIntensity: m.envMapIntensity, envMap: !!m.envMap, map: m.map ? `${m.map.image?.width}x${m.map.image?.height}` : null, normalMap: !!m.normalMap, roughnessMap: !!m.roughnessMap, emissive: m.emissive?.getHexString(), emissiveIntensity: m.emissiveIntensity, transparent: m.transparent, uses: 0 });
            mats.get(k).uses++;
          }
          const g = n.geometry; const gk = g.uuid;
          if (!geos.has(gk)) geos.set(gk, { type: g.type, params: g.parameters ? JSON.stringify(g.parameters) : null, verts: g.attributes.position.count, index: g.index?.count ?? null, uses: 0 });
          geos.get(gk).uses++;
          if (n.castShadow || n.receiveShadow) res.shadowMeshes = (res.shadowMeshes ?? 0) + 1;
        }
      });
      res.objects.push({ scene: true, background: o.background ? (o.background.isColor ? o.background.getHexString() : o.background.constructor.name) : null, environment: o.environment ? `${o.environment.constructor.name} ${o.environment.image?.width ?? ''}x${o.environment.image?.height ?? ''} mapping=${o.environment.mapping}` : null, envIntensity: o.environmentIntensity, meshes, lights, materials: [...mats.values()], geometries: [...geos.values()] });
    }
  }
  return res;
});
console.log(JSON.stringify(out, null, 1));
await browser.close();
