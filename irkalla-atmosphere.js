/* Irkalla — the kingdom's sky and test-free cinematic light, shared by every Irkalla area.
   ---------------------------------------------------------------------------------------------
   • assets/irkalla/sky.ktx2: equirectangular panorama (seam-blended, poles settled; tools/irkalla-u2/
     build-textures.py), loaded ONCE per Irkalla session and kept while any Irkalla area is shown.
     It is the scene background (infinitely far: it never moves with Sîn) and, prefiltered once (PMREM),
     the scene environment (image-based ambient for the PBR surfaces).
   • assets/irkalla/sky.json: the sun's place in the picture and the sky colours measured from it. The key
     light is placed exactly where the sun shines through the clouds, with its copper colour; the hemisphere
     fill takes the cold zenith; the fog takes the dusty horizon (aerial perspective, depth).
   • One KTX2 loader for the whole kingdom (districts reuse it), transcoding in workers.
   Classic script; reads window.THREE when called. */
(function (root) {
  'use strict';
  const SKY = 'assets/irkalla/sky.ktx2', META = 'assets/irkalla/sky.json', TRANSCODER = 'vendor/basis/';
  let loaderPromise = null, loader = null;

  function ktx2(T, renderer) {
    if (!loaderPromise) loaderPromise = T.loadKTX2Loader().then(({ KTX2Loader }) => {
      loader = new KTX2Loader().setTranscoderPath(TRANSCODER).setWorkerLimit(2).detectSupport(renderer);
      return loader;
    });
    return loaderPromise;
  }
  const url = path => root.__sinAsset ? root.__sinAsset(path) : path;

  // Direction (world, y up) of a point of the equirectangular picture (u right, v from the TOP of the image),
  // the inverse of three.js' equirect lookup: u = atan(dir.z, dir.x) / 2π + 0.5, v = asin(dir.y) / π + 0.5.
  function directionOf(T, u, vTop) {
    const phi = (u - 0.5) * Math.PI * 2, theta = (0.5 - vTop) * Math.PI;
    return new T.Vector3(Math.cos(phi) * Math.cos(theta), Math.sin(theta), Math.sin(phi) * Math.cos(theta));
  }

  async function load(T, renderer) {
    const [K, meta] = await Promise.all([ktx2(T, renderer), fetch(url(META)).then(r => r.json())]);
    const texture = await K.loadAsync(url(SKY));
    const turn = new T.Matrix4().makeRotationY(SKY_ROTATION_Y);
    texture.mapping = T.EquirectangularReflectionMapping;
    texture.colorSpace = T.SRGBColorSpace;
    texture.name = 'IRK_Sky';
    const pmrem = new T.PMREMGenerator(renderer);
    const env = pmrem.fromEquirectangular(texture);
    pmrem.dispose();
    return { texture, env, meta, sun: directionOf(T, meta.sunUV[0], meta.sunUV[1]).applyMatrix4(turn), rotationY: SKY_ROTATION_Y };
  }

  // The untextured greybox (areas not yet in production) keeps the exposure it had under the chapter's test
  // lights: the sky's copper key and image-based fill are ~1.6× brighter on a rough surface.
  const GREYBOX_EXPOSURE = 0.62;
  // The kingdom sky's orientation: turned about the vertical so its sun break stands above the Returnless
  // Road's valley, ahead and to the right of the view down to the Hubur, as in the approved plate. The key
  // light, its shadows and the image-based light follow the same turn.
  const SKY_ROTATION_Y = 1.537;
  // Apply to the scene and retune the chapter envelope's two lights (no light is added). The grade follows the
  // reference plate: a low copper sun raking the ground, cool blue-grey shade and distance, dust in the air.
  function apply(T, scene, envelope, sky) {
    const c = (a, k = 1) => new T.Color(a[0] * k, a[1] * k, a[2] * k);
    scene.background = sky.texture;
    scene.backgroundIntensity = 0.85;
    scene.backgroundRotation.set(0, sky.rotationY, 0);
    scene.environment = sky.env.texture;
    scene.environmentRotation.set(0, sky.rotationY, 0);
    scene.environmentIntensity = 0.55;                 // image-based fill kept low: the shade stays readable, not flat
    // aerial perspective: warm dust cooling to grey with distance (the plate's far ranges)
    const fog = c(sky.meta.horizon).lerp(c(sky.meta.zenith), 0.35).lerp(new T.Color(0.55, 0.49, 0.42), 0.45);
    // three's "linear" fog is a smoothstep between near and far: a near limit behind the eye gives the
    // plate's dust from the mid-ground on (≈ 20 % at 100 m, 60 % at 600 m, the far ranges faint)
    scene.fog = new T.Fog(fog, -350, 1700);
    for (const o of envelope.children) {
      if (o.isHemisphereLight) {
        o.color.setRGB(0.52, 0.58, 0.70);                // cool sky in the shade
        o.groundColor.copy(c(sky.meta.horizon, 0.75));     // warm bounce off the ground
        o.intensity = 1.35;
      }
      if (o.isDirectionalLight) {
        // the sun's colour, slightly desaturated: warm copper, never orange
        o.color.copy(c(sky.meta.sun)).lerp(new T.Color(1, 0.93, 0.84), 0.18);
        o.intensity = 2.9;
        o.position.copy(sky.sun).multiplyScalar(400);
        if (!o.target.parent) envelope.add(o.target);
        o.target.position.set(0, 0, 0);
      }
    }
    return { fog: '#' + fog.getHexString(), greybox: GREYBOX_EXPOSURE };
  }

  // Sun shadows for the chapter: one map that follows the focus (Sîn), snapped to its texels (no shimmer while
  // walking). Returns a controller; restore() gives the renderer back its previous shadow state.
  function shadows(T, renderer, envelope, sky) {
    const light = envelope.children.find(o => o.isDirectionalLight);
    if (!light || !renderer?.shadowMap) return null;
    const prev = { enabled: renderer.shadowMap.enabled, type: renderer.shadowMap.type, cast: light.castShadow };
    const gfx = root.SinGfx?.status?.();
    const size = gfx && gfx.shadowPolicy === false ? 1024 : 2048, half = 75;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap;
    light.castShadow = true;
    light.shadow.mapSize.set(size, size);
    if (light.shadow.map) { light.shadow.map.dispose(); light.shadow.map = null; }
    const cam = light.shadow.camera;
    cam.left = cam.bottom = -half; cam.right = cam.top = half; cam.near = 20; cam.far = 900; cam.updateProjectionMatrix();
    light.shadow.bias = -0.00035; light.shadow.normalBias = 0.45;
    const texel = 2 * half / size, sun = sky.sun.clone().normalize(), f = new T.Vector3();
    return {
      size, half,
      setDirection(direction) { sun.copy(direction); },
      follow(x, y, z) {                               // envelope-local focus
        f.set(Math.round(x / texel) * texel, Math.round(y / texel) * texel, Math.round(z / texel) * texel);
        light.target.position.copy(f); light.position.copy(f).addScaledVector(sun, 400);
        light.target.updateMatrixWorld(); light.updateMatrixWorld();
      },
      restore() {
        light.castShadow = prev.cast;
        if (light.shadow.map) { light.shadow.map.dispose(); light.shadow.map = null; }
        renderer.shadowMap.enabled = prev.enabled; renderer.shadowMap.type = prev.type;
      }
    };
  }

  // Reorient the existing sky and key around the U2 lookout without another
  // texture, light or shadow map. A zero weight gives the chapter look back.
  function valleyLook(T, scene, envelope, sky, heading, shadow, profile) {
    const sunsetLook = profile === 'u4';
    const key = envelope.children.find(o => o.isDirectionalLight);
    const fill = envelope.children.find(o => o.isHemisphereLight);
    const baseRotation = new T.Quaternion().setFromEuler(scene.backgroundRotation);
    const targetSun = new T.Vector3(heading.x - heading.z * .39, sunsetLook ? .22 : .49, heading.z + heading.x * .39).normalize();
    const turn = new T.Quaternion().setFromUnitVectors(sky.sun, targetSun);
    const reflectingLight = new T.Vector3(-heading.x - heading.z * .65, .68, -heading.z + heading.x * .65).normalize();
    const rotation = new T.Quaternion(), swing = new T.Quaternion(), sun = new T.Vector3(), bounce = new T.Vector3();
    const fog = scene.fog, baseFog = fog.color.clone(), dust = new T.Color(sunsetLook ? 0x8d7468 : 0x686570);
    const base = { sky: scene.backgroundIntensity, environment: scene.environmentIntensity, near: fog.near, far: fog.far,
      fill: fill?.intensity, key: key?.intensity };
    const uniforms = { panorama: { value: sky.texture }, toPanorama: { value: new T.Matrix3() },
      sunDirection: { value: sun }, valleyWeight: { value: 0 }, sunset: { value: sunsetLook ? 1 : 0 }, skyExposure: { value: base.sky } };
    const clouds = new T.Mesh(new T.BoxGeometry(1, 1, 1), new T.ShaderMaterial({
      uniforms, fog: false, side: T.BackSide, depthTest: false, depthWrite: false, toneMapped: false,
      vertexShader: `varying vec3 direction;
        void main() {
          direction = position;
          gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
          gl_Position.z = gl_Position.w;
        }`,
      fragmentShader: `uniform sampler2D panorama;
        uniform mat3 toPanorama;
        uniform vec3 sunDirection;
        uniform float valleyWeight, skyExposure, sunset;
        varying vec3 direction;
        void main() {
          vec3 ray = normalize(direction), d = normalize(toPanorama * ray);
          vec2 uv = vec2(atan(d.z, d.x) * 0.159154943 + 0.5, asin(clamp(d.y, -1.0, 1.0)) * 0.318309886 + 0.5);
          vec3 original = texture2D(panorama, uv).rgb;
          float lum = dot(original, vec3(0.2126, 0.7152, 0.0722));
          vec3 overcast = vec3(.71, .83, .98) * (0.021 + pow(lum, 1.18) * 0.49);
          float lit = smoothstep(.87, .985, dot(ray, sunDirection)) * smoothstep(.12, .59, lum);
          vec3 opening = mix(vec3(lum), original, .7) * 1.1;
          vec3 redDusk = mix(vec3(.61,.44,.50) * (0.026 + lum * .48), original * vec3(.89,.69,.61), .59);
          vec3 glow = vec3(.75,.24,.11) * pow(max(0.,dot(ray,sunDirection)),34.) * .28;
          gl_FragColor = vec4(mix(original * skyExposure, mix(mix(overcast, opening, lit), redDusk + glow, sunset), valleyWeight),1.0);
          #include <colorspace_fragment>
        }`
    }));
    clouds.name = sunsetLook ? 'U4_Sunset' : 'U2_CloudOpening';
    clouds.visible = false;
    clouds.frustumCulled = false;
    clouds.renderOrder = -100000;
    scene.add(clouds);
    const matrix = new T.Matrix4();
    let last = 0;
    function set(weight) {
      if (weight === last || (weight > 0 && weight < 1 && Math.abs(weight - last) < .008)) return;
      last = weight;
      if (scene.background !== sky.texture && !(clouds.visible && scene.background === null)) {
        clouds.visible = false;
        return;
      }
      clouds.visible = weight > 0;
      scene.background = weight > 0 ? null : sky.texture;
      swing.identity().slerp(turn, weight);
      rotation.multiplyQuaternions(swing, baseRotation);
      uniforms.toPanorama.value.setFromMatrix4(matrix.makeRotationFromQuaternion(rotation)).transpose();
      uniforms.valleyWeight.value = weight;
      sun.copy(sky.sun).applyQuaternion(swing);
      scene.backgroundRotation.setFromQuaternion(rotation);
      scene.environmentRotation.copy(scene.backgroundRotation);
      scene.backgroundIntensity = T.MathUtils.lerp(base.sky, .54, weight);
      scene.environmentIntensity = T.MathUtils.lerp(base.environment, sunsetLook ? .74 : .44, weight);
      if (scene.fog === fog) {
        fog.color.copy(baseFog).lerp(dust, weight);
        fog.near = T.MathUtils.lerp(base.near, sunsetLook ? 16 : -135, weight);
        fog.far = T.MathUtils.lerp(base.far, sunsetLook ? 505 : 1770, weight);
      }
      if (fill) fill.intensity = T.MathUtils.lerp(base.fill, sunsetLook ? 1.78 : 1.14, weight);
      if (key) {
        key.intensity = T.MathUtils.lerp(base.key, sunsetLook ? 3.55 : 3.12, weight);
        const direction = sunsetLook ? bounce.copy(sky.sun).lerp(reflectingLight,weight).normalize() : sun;
        if (shadow) shadow.setDirection(direction);
        else key.position.copy(key.target.position).addScaledVector(direction, 400);
      }
    }
    return { set, dispose() { set(0); clouds.removeFromParent(); clouds.geometry.dispose(); clouds.material.dispose(); } };
  }

  function dispose(sky) {
    if (!sky) return;
    sky.texture.dispose(); sky.env.dispose();
  }
  function disposeLoader() { loader?.dispose(); loader = null; loaderPromise = null; }

  root.SinIrkallaAtmosphere = { GREYBOX_EXPOSURE, load, apply, shadows, valleyLook, dispose, ktx2, disposeLoader, directionOf };
})(typeof window !== 'undefined' ? window : globalThis);
