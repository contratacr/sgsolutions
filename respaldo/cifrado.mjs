// Formato: "SGR1" | largo (2 bytes) | llave AES envuelta con RSA-OAEP | IV (12) | AES-256-GCM(gzip(datos))
const RSA={name:'RSA-OAEP',hash:'SHA-256'};
export const desdeBase64=texto=>Uint8Array.from(atob(texto),c=>c.charCodeAt(0));
export async function cifrar(datos,spki){
  const publica=await crypto.subtle.importKey('spki',desdeBase64(spki),RSA,false,['encrypt']);
  const aes=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt']);
  const envuelta=new Uint8Array(await crypto.subtle.encrypt(RSA,publica,await crypto.subtle.exportKey('raw',aes)));
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const comprimido=await new Response(new Blob([datos]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  const cuerpo=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv},aes,comprimido));
  const salida=new Uint8Array(6+envuelta.length+12+cuerpo.length);
  salida.set([83,71,82,49,envuelta.length>>8,envuelta.length&255]);
  salida.set(envuelta,6);salida.set(iv,6+envuelta.length);salida.set(cuerpo,18+envuelta.length);
  return salida;
}
