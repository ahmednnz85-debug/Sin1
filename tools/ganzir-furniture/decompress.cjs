// usage: TOOLS=<dir with node_modules> node decompress.cjs in.glb out.glb  (Meshopt + quantization removed, KTX2 kept)
const T=process.env.TOOLS;
const { NodeIO } = require(T+'/node_modules/@gltf-transform/core');
const { ALL_EXTENSIONS } = require(T+'/node_modules/@gltf-transform/extensions');
const { dequantize } = require(T+'/node_modules/@gltf-transform/functions');
const { MeshoptDecoder } = require(T+'/node_modules/meshoptimizer');
(async()=>{
  await MeshoptDecoder.ready;
  const io=new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({'meshopt.decoder':MeshoptDecoder});
  const doc=await io.read(process.argv[2]);
  await doc.transform(dequantize());
  for (const e of doc.getRoot().listExtensionsUsed()) if (['EXT_meshopt_compression','KHR_mesh_quantization'].includes(e.extensionName)) e.dispose();
  await io.write(process.argv[3],doc);
})();
