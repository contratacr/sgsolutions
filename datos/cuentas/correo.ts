// Convierte las plantillas de scripts/plantillas-cuenta.mjs (generadas en cuenta-vistas.json) en correos listos, en un solo idioma.
import vistas from '../../src/lib/email/cuenta-vistas.json';
import asuntos from '../../supabase/templates/asuntos.json';
export type PlantillaCuenta='confirmation'|'recovery'|'invite'|'email_change'|'password_changed_notification'|'email_changed_notification'|'identity_linked_notification'|'mfa_factor_enrolled_notification'|'mfa_factor_unenrolled_notification';
export type CorreoCuenta={destinatario:string;asunto:string;html:string;texto:string};
const escapar=(v:string)=>v.replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const entidades:Record<string,string>={amp:'&',lt:'<',gt:'>',quot:'"'};
export function correoCuenta(plantilla:PlantillaCuenta,destinatario:string,idioma:'es'|'en',datos:{codigo?:string;enlace?:string;sitio:string}):CorreoCuenta{
 const valores:Record<string,string|undefined>={Token:datos.codigo,ConfirmationURL:datos.enlace,SiteURL:datos.sitio};
 const html=vistas.find(v=>v.id===plantilla)!.html
  .replace(/\{\{ if \.RedirectTo \}\}.*?\{\{ end \}\}/gs,'{{ .ConfirmationURL }}')
  .replace(/\{\{ if eq \.Data\.idioma "en" \}\}(.*?)\{\{ else \}\}(.*?)\{\{ end \}\}/gs,(_,en:string,es:string)=>idioma==='en'?en:es)
  .replace(/\{\{ \.(\w+) \}\}/g,(_,k:string)=>{const v=valores[k];if(v===undefined)throw new Error(`PLANTILLA_SIN_DATO_${k}`);return escapar(v);});
 if(html.includes('{{'))throw new Error('PLANTILLA_INCOMPLETA');
 const texto=html.replace(/^[\s\S]*?<\/title>|<style>[\s\S]*?<\/style>|<!--[\s\S]*?-->|<div style="display:none[\s\S]*?<\/div>/g,'').replace(/<a [^>]*?href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g,(_,url:string,t:string)=>{const limpio=t.replace(/<[^>]+>/g,'').trim();return !limpio||limpio===url?url:`${limpio}: ${url}`;})
  .replace(/<br>|<\/(p|h1|tr)>/g,'\n').replace(/<[^>]+>/g,'').replace(/&#(\d+);/g,(_,n:string)=>String.fromCharCode(+n)).replace(/&(amp|lt|gt|quot);/g,(_,n:string)=>entidades[n]).replace(/[ \t]+/g,' ').replace(/\s*\n\s*/g,'\n').trim();
 const partes=(asuntos as Record<string,string>)[plantilla].replace(' | SG Solutions','').split(' / ');
 return {destinatario,asunto:`${partes[idioma==='en'?1:0]} | SG Solutions`,html,texto};
}
