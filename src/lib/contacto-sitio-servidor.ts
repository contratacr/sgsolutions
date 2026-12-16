import 'server-only';
import {leerContenidoRapido} from './contenido-servidor';
import {enlaceWhatsApp as whatsapp,enlaceCorreo as correo} from './empresa';
export async function contactoSitio(){const {contacto,imagenes}=await leerContenidoRapido();return {empresa:contacto,imagenes,enlaceWhatsApp:(mensaje:string)=>whatsapp(mensaje,contacto),enlaceCorreo:(asunto='',cuerpo='')=>correo(asunto,cuerpo,contacto)};}
