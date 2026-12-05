// usage: TOOLS=<dir with node_modules> node compress.cjs in.glb out.glb
// Meshopt (EXT_meshopt_compression + KHR_mesh_quantization) like the source upload; KTX2 images kept as they are.
const T = process.env.TOOLS;
const { NodeIO } = require(T + '/node_modules/@gltf-transform/core');
const { ALL_EXTENSIONS } = require(T + '/node_modules/@gltf-transform/extensions');
const { dedup, prune, meshopt } = require(T + '/node_modules/@gltf-transform/functions');
const { MeshoptEncoder, MeshoptDecoder } = require(T + '/node_modules/meshoptimizer');
(async () => {
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(process.argv[2]);
  doc.getRoot().getAsset().generator = 'glTF-Transform v4 (Sin relic rebuild)';
  await doc.transform(dedup({ textures: false }), prune(),
    meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 16, quantizeTexcoord: 16, quantizeColor: 16 }));
  await io.write(process.argv[3], doc);
  const r = await io.read(process.argv[3]);
  console.log('ok', process.argv[3], r.getRoot().listMeshes().length, 'meshes', r.getRoot().listTextures().length, 'textures',
    r.getRoot().listExtensionsUsed().map(e => e.extensionName).join(','));
})().catch(e => { console.error(e); process.exit(1); });
