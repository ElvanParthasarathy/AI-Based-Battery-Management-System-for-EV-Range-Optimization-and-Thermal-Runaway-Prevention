importDynamic();
async function importDynamic(){
 const path=await import('node:path');
 const {pathToFileURL}=await import('node:url');
 const deps=path.resolve(process.env.BMS_DEPS||'node_modules');
 const {build}=await import(pathToFileURL(path.join(deps,'vite/dist/node/index.js')).href);
 const alias=Object.fromEntries(['react-dom','react','lucide-react'].map(id=>[id,path.join(deps,id).replaceAll('\\','/')]));
 await build({configFile:false,resolve:{alias},esbuild:{jsx:'automatic'},build:{target:'es2020',sourcemap:false}});
}

